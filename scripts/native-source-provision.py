#!/usr/bin/env python3
"""Collect the exact native Cargo application and dependency sources for redistribution.

No build products or credentials are collected; no license is changed. The
bundle supports locked offline resolution and rebuilding, but does not by itself
determine all license obligations (especially generated assets and system SDKs).
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tomllib

TOKEN = "__TYLINA_VENDOR_DIRECTORY__"
TARGETS = ("x86_64-pc-windows-msvc", "aarch64-pc-windows-msvc", "x86_64-unknown-linux-gnu")
PROFILES = {
    "CARGO_PROFILE_RELEASE_CODEGEN_UNITS": "1",
    "CARGO_PROFILE_RELEASE_LTO": "thin",
    "CARGO_PROFILE_RELEASE_PANIC": "abort",
    "CARGO_PROFILE_RELEASE_STRIP": "symbols",
}

def run(root, *args, **kwargs):
    return subprocess.check_output(args, cwd=root, **kwargs)

def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()

def git(root, *args):
    return run(root, "git", *args).decode().strip()

def archive(root, destination):
    """Only committed files, not configuration/credentials in .git or home."""
    destination.mkdir(parents=True, exist_ok=True)
    with subprocess.Popen(["git", "-C", str(root), "archive", "HEAD"],
                          stdout=subprocess.PIPE) as process:
        with tarfile.open(fileobj=process.stdout, mode="r|") as tar:
            tar.extractall(destination, filter="data")
        if process.wait() != 0:
            raise RuntimeError(f"git archive failed for {root}")

def lock_packages(lock):
    return tomllib.loads(lock.read_text(encoding="utf-8"))["package"]

def validate_vendor(vendor, lock):
    entries = lock_packages(lock)
    registry = {(p["name"], p["version"], p["checksum"]) for p in entries
                if p.get("source", "").startswith("registry+")}
    expected = {(p["name"], p["version"]) for p in entries if p.get("source")}
    found = set()
    packages = files = 0
    for check in sorted(vendor.glob("*/.cargo-checksum.json")):
        record = json.loads(check.read_text(encoding="utf-8"))
        manifest = tomllib.loads((check.parent / "Cargo.toml").read_text(encoding="utf-8"))
        key = (manifest["package"]["name"], manifest["package"]["version"])
        package = record.get("package")
        if package is not None and (*key, package) not in registry:
            raise ValueError(f"Registry checksum not in lock: {key}")
        if key not in expected:
            raise ValueError(f"Package not in lock: {key}")
        found.add(key)
        packages += 1
        for relative, checksum in sorted(record["files"].items()):
            path = check.parent / relative
            if not path.resolve().is_relative_to(check.parent.resolve()):
                raise ValueError(f"Unexpected source path: {relative}")
            if not path.is_file() or digest(path) != checksum:
                raise ValueError(f"Vendored file checksum mismatch: {path}")
            files += 1
    if not packages or not files or found != expected:
        raise ValueError(f"Vendor set incomplete: {sorted(expected - found)}")
    return {"packages": packages, "files_checked": files}

def materialize_config(template, vendor, target):
    text = template.read_text(encoding="utf-8")
    if text.count(TOKEN) != 1:
        raise ValueError("Expected one relocatable vendored-source directory")
    target.write_text(text.replace(f'"{TOKEN}"', json.dumps(str(vendor.resolve()))), encoding="utf-8")
    return target

def collect(repo, output):
    repo = repo.resolve()
    output = output.resolve()
    if output.is_relative_to(repo):
        raise ValueError("Output must be a new directory outside the checkout")
    tinymist = repo / "vendor/tinymist"
    pin = git(repo, "ls-tree", "HEAD", "vendor/tinymist").split()[2]
    if git(tinymist, "rev-parse", "HEAD") != pin:
        raise ValueError("Tinymist submodule does not match the committed gitlink")
    roots = (("tylina", repo, "tylina"), ("tinymist", tinymist, "tylina/vendor/tinymist"))
    for name, root, _ in roots:
        if git(root, "status", "--porcelain", "--untracked-files=normal", "--", "Cargo.toml", "Cargo.lock", "crates"):
            raise ValueError(f"Dirty native source checkout: {name}")
        if (root / "Cargo.lock").read_bytes() != run(root, "git", "show", "HEAD:Cargo.lock"):
            raise ValueError(f"Lock differs from committed copy: {name}")
    output.mkdir(parents=True, exist_ok=False)
    for name, root, source in roots:
        archive(root, output / source)
    records = {}
    for name, root, source in roots:
        vendor = output / "cargo-vendor" / name
        vendor.parent.mkdir(exist_ok=True)
        config = run(root, "cargo", "vendor", "--locked", "--versioned-dirs", str(vendor)).decode()
        # Cargo emits an absolute directory for our absolute output path. Retain
        # its entire Git/registry source substitution config, replacing only that
        # path so recipients can extract the bundle anywhere.
        pattern = r'(?m)^directory = "[^"\r\n]+"[ \t]*$'
        template, count = re.subn(pattern, f'directory = "{TOKEN}"', config)
        if count != 1:
            raise ValueError(f"Unexpected Cargo vendor config for {name}")
        (output / f"{name}-cargo-config.toml.in").write_text(template, encoding="utf-8")
        lock = output / source / "Cargo.lock"
        if lock.read_bytes() != (root / "Cargo.lock").read_bytes():
            raise ValueError(f"Cargo modified lock: {name}")
        records[name] = {
            "source": source, "revision": git(root, "rev-parse", "HEAD"),
            "tree": git(root, "rev-parse", "HEAD^{tree}"),
            "lock_sha256": digest(lock),
            **validate_vendor(vendor, lock),
        }
    shutil.copyfile(repo / "scripts/native-source-provision.py", output / "native-source-provision.py")
    shutil.copyfile(repo / "docs/native-source-distribution.md", output / "README.md")
    manifest = {
        "schema": 1, "scope": "native Cargo application sources and both independent complete locked vendor graphs",
        "workspaces": records,
        "collection_rustc": run(repo, "rustc", "-vV").decode().strip(),
        "collection_cargo": run(repo, "cargo", "-V").decode().strip(),
        "profile": PROFILES,
    }
    (output / "source-manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(json.dumps(manifest, indent=2))

def verify(bundle, targets):
    bundle = bundle.resolve()
    manifest = json.loads((bundle / "source-manifest.json").read_text(encoding="utf-8"))
    if manifest.get("schema") != 1 or set(manifest["workspaces"]) != {"tylina", "tinymist"}:
        raise ValueError("Unexpected source manifest")
    for name, source in (("tylina", "tylina"), ("tinymist", "tylina/vendor/tinymist")):
        root = bundle / source
        record = manifest["workspaces"][name]
        lock = root / "Cargo.lock"
        if record["source"] != source or digest(lock) != record["lock_sha256"]:
            raise ValueError(f"Source lock mismatch: {name}")
        vendor = bundle / "cargo-vendor" / name
        actual = validate_vendor(vendor, lock)
        if any(record[key] != value for key, value in actual.items()):
            raise ValueError(f"Source manifest count mismatch: {name}")
        config = materialize_config(bundle / f"{name}-cargo-config.toml.in",
                                    vendor, bundle / f"{name}-cargo-config.toml")
        for target in targets:
            subprocess.run(["cargo", "--config", str(config), "metadata", "--locked", "--offline",
                            "--format-version", "1", "--filter-platform", target], cwd=root,
                           stdout=subprocess.DEVNULL, check=True)
        if digest(lock) != record["lock_sha256"]:
            raise ValueError(f"Cargo changed lock: {name}")
        print(f"{name}: {actual['packages']} vendored packages, {actual['files_checked']} file hashes; offline resolution passed")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="operation", required=True)
    make = sub.add_parser("collect")
    make.add_argument("repo", type=Path)
    make.add_argument("output", type=Path)
    check = sub.add_parser("verify")
    check.add_argument("bundle", type=Path)
    check.add_argument("--target", action="append")
    args = parser.parse_args()
    if args.operation == "collect":
        collect(args.repo, args.output)
    else:
        verify(args.bundle, args.target or TARGETS)

if __name__ == "__main__":
    main()
