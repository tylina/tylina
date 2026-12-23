#!/usr/bin/env python3
"""Collect the exact native Cargo application and dependency sources for redistribution.

No build products or credentials are collected; no license is changed. The
bundle supports locked offline resolution and rebuilding, but does not by itself
determine all license obligations (especially generated assets and system SDKs).
"""
import argparse
import base64
import tempfile
import urllib.request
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

PREVIEW_SOURCES = {
    "tinymist-preview": ("https://github.com/Myriad-Dreamin/tinymist", "8232e3e8c7261b40181e497ad09ba4b52d0108e6"),
    "typst-ts": ("https://github.com/Myriad-Dreamin/typst.ts", "e1974e566ba63dcf8ecdd6730cff25de26c7dbd2"),
    "idb": ("https://github.com/jakearchibald/idb", "30f75f901366147ed43520ecc58d1fdc3d25cbe2"),
    "rxjs": ("https://github.com/ReactiveX/rxjs", "e5351d02e225e275ac0e497c7b66eaa5f0c88791"),
    "tslib": ("https://github.com/microsoft/tslib", "d72d6f70b36286bc3f94a3dda1e64dcb568b1370"),
}
PREVIEW_WASM = "b6947e0293db377ada7b8e74f8ac756552a248c8d86c85927df1eff58ecd3f62"
PREVIEW_HTML = "f93f3fdd222375ad6bff70a4b349cdb866bbb58282994e6df138994057d7db6a"
PREVIEW_TOML = "4d6b1e52fe099d9a9c3aee5a7da26999cdeb0035608132a70180fd1076e6ce12"
# Runtime dependencies from the exact preview and linked typst-dom manifests,
# including the declared transitive idb/tslib. Keep their original npm archives
# and the matching upstream source snapshots.
PREVIEW_PACKAGES = {
    "typst-ts-renderer": ("@myriaddreamin/typst-ts-renderer", "0.8.0-rc3", "z4e5AXSnZcY00jyK3Jp/OLO1i3bbkJmEzC946KsFnIsd7PEjjttLOIrv4n+AEClQcd7trkU6d+RprioiTIsI6A=="),
    "typst-ts": ("@myriaddreamin/typst.ts", "0.8.0-rc3", "Z5SzwBRNV3a8Zz6BCdUBnAKRQj2khNM90dhwFpGkefIYiFJ5AUj/F02uoyDZmY2TvziDKEsJn0800BeF7J8mAw=="),
    "idb": ("idb", "7.1.1", "gchesWBzyvGHRO9W8tzUWFDycow5gwjvFKfyV9FF32Y7F50yZMp7mP+T2mJIWFx49zicqyC4uefHM17o6xKIVQ=="),
    "rxjs": ("rxjs", "7.8.2", "dhKf903U/PQZY6boNNtAGdWbG85WAbjT/1xYoZIC7FAY0yWapOBQVsVrDl58W86//e1VpMNBtRV4MaXfdMySFA=="),
    "tslib": ("tslib", "2.8.1", "oJFu94HQb+KVduSUQL7wnpmqnfmLsOA/nAh6b6EH0wCEoK0/mPeXU6c3wKDV83MkOuHPRHtSXKKU99IBazS/2w=="),
}

def generate_preview_notices(output):
    """Conservative all-locked renderer source notice inventory and exact copies."""
    destination = output / "preview-notices"
    (destination / "notices").mkdir(parents=True, exist_ok=False)
    vendor = output / "preview-sources/renderer-cargo-vendor"
    records = []
    for check in sorted(vendor.glob("*/.cargo-checksum.json")):
        directory = check.parent
        package = tomllib.loads((directory / "Cargo.toml").read_text(encoding="utf-8"))["package"]
        root = {"name": package["name"], "version": package["version"], "license": package.get("license"),
                "source_directory": directory.name, "notices": []}
        candidates = []
        for path in directory.rglob("*"):
            if not path.is_file() or path.is_symlink():
                continue
            rel = path.relative_to(directory)
            if re.match(r"(?i)^(licen[cs]e|copying|notice|copyright|unlicense)", path.name) or any(
                    re.match(r"(?i)^licenses?$", part) for part in rel.parts[:-1]):
                candidates.append(path)
        # Retain the crate's actual declared terms even if it has no separate
        # notice. The matching source archive remains available.
        manifest = directory / "Cargo.toml.orig"
        if not manifest.exists():
            manifest = directory / "Cargo.toml"
        candidates.append(manifest)
        for path in sorted(set(candidates)):
            if not path.resolve().is_relative_to(directory.resolve()):
                raise ValueError("Preview notice escaped locked package")
            checksum = digest(path)
            name = f"notices/{checksum}.txt"
            shutil.copyfile(path, destination / name)
            root["notices"].append({"path": path.relative_to(directory).as_posix(), "sha256": checksum, "file": name})
        records.append(root)
    index = destination / "dependencies.json"
    index.write_text(json.dumps({"scope":"all locked renderer Cargo sources, not an exact inlined-object graph",
                                 "packages":records}, indent=2,sort_keys=True)+"\n")
    return {"sha256": digest(index), "packages":len(records)}

def verify_preview_notices(output, record):
    destination = output / "preview-notices"
    index = destination / "dependencies.json"
    if digest(index) != record["sha256"]:
        raise ValueError("Preview notice inventory changed")
    packages = json.loads(index.read_text())["packages"]
    if len(packages) != record["packages"] or not packages:
        raise ValueError("Preview notice inventory count mismatch")
    for package in packages:
        for notice in package["notices"]:
            path = destination / notice["file"]
            if not path.resolve().is_relative_to(destination.resolve()) or digest(path) != notice["sha256"]:
                raise ValueError("Preview notice mismatch")

def collect_preview(output):
    preview = output / "preview-sources"
    preview.mkdir()
    snapshots = {}
    for name, (url, revision) in PREVIEW_SOURCES.items():
        with tempfile.TemporaryDirectory(prefix="tylina-preview-source-") as tmp:
            root = Path(tmp)
            subprocess.run(["git", "init", "-q", str(root)], check=True)
            subprocess.run(["git", "-C", str(root), "fetch", "--depth", "1", url, revision], check=True)
            subprocess.run(["git", "-C", str(root), "checkout", "--detach", "FETCH_HEAD"], check=True)
            if git(root, "rev-parse", "HEAD") != revision:
                raise ValueError(f"Wrong preview source revision: {name}")
            dest = preview / f"{name}.tar.gz"
            with dest.open("xb") as stream:
                subprocess.run(["git", "-C", str(root), "archive", "--format=tar.gz", "HEAD"], stdout=stream, check=True)
            snapshots[name] = {"repository": url, "revision": revision, "tree": git(root, "rev-parse", "HEAD^{tree}"),
                               "archive": dest.name, "sha256": digest(dest)}
            if name == "typst-ts":
                lock = root / "Cargo.lock"
                vendor = preview / "renderer-cargo-vendor"
                config = run(root, "cargo", "vendor", "--locked", "--versioned-dirs", str(vendor)).decode()
                template, count = re.subn(r'(?m)^directory = "[^"\r\n]+"[ \t]*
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
    preview = collect_preview(output)
    shutil.copyfile(repo / "scripts/native-source-provision.py", output / "native-source-provision.py")
    shutil.copyfile(repo / "docs/native-source-distribution.md", output / "README.md")
    manifest = {
        "schema": 1, "scope": "native Cargo application sources and both independent complete locked vendor graphs",
        "workspaces": records,
        "preview": preview,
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
    verify_preview(bundle, manifest['preview'])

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
, f'directory = "{TOKEN}"', config)
                if count != 1:
                    raise ValueError("Unexpected renderer Cargo vendor configuration")
                (preview / "renderer-cargo-config.toml.in").write_text(template, encoding="utf-8")
                snapshots[name]["lock_sha256"] = digest(lock)
                snapshots[name]["vendor"] = validate_vendor(vendor, lock)
    # The original preview yarn.lock identifies the exact published archives.
    with tarfile.open(preview / "tinymist-preview.tar.gz") as tar:
        yarn_lock = tar.extractfile("yarn.lock").read().decode()
    npm = {}
    for name, (package, version, integrity) in PREVIEW_PACKAGES.items():
        if "sha512-" + integrity not in yarn_lock:
            raise ValueError(f"Preview npm integrity absent from pinned lock: {package}")
        basename = package.split("/")[-1]
        url = f"https://registry.npmjs.org/{package}/-/{basename}-{version}.tgz"
        path = preview / f"{name}-{version}.tgz"
        request = urllib.request.Request(url, headers={"User-Agent": "Tylina corresponding preview source"})
        with urllib.request.urlopen(request, timeout=90) as response, path.open("xb") as stream:
            shutil.copyfileobj(response, stream)
        with path.open("rb") as stream:
            actual = base64.b64encode(hashlib.file_digest(stream, "sha512").digest()).decode()
        if actual != integrity:
            raise ValueError(f"Preview npm archive checksum changed: {package}")
        npm[name] = {"package": package, "version": version, "file": path.name, "sha512": integrity, "sha256": digest(path)}
        with tarfile.open(path) as tar:
            info = json.loads(tar.extractfile("package/package.json").read())
            if info.get("name") != package or info.get("version") != version:
                raise ValueError(f"Preview package identity mismatch: {package}")
            if name == "typst-ts-renderer":
                wasm = tar.extractfile("package/pkg/typst_ts_renderer_bg.wasm").read()
                if hashlib.sha256(wasm).hexdigest() != PREVIEW_WASM:
                    raise ValueError("Published renderer WASM changed")
    record = {"snapshots": snapshots, "npm": npm, "html_sha256": PREVIEW_HTML,
              "wasm_sha256": PREVIEW_WASM, "localization_sha256": PREVIEW_TOML,
              "notices": generate_preview_notices(output)}
    verify_preview(output, record)
    return record

def verify_preview(output, record):
    if (record["html_sha256"], record["wasm_sha256"], record["localization_sha256"]) != (PREVIEW_HTML, PREVIEW_WASM, PREVIEW_TOML):
        raise ValueError("Unexpected generated preview asset identity")
    preview = output / "preview-sources"
    assets = output / "cargo-vendor/tinymist/tinymist-assets-0.15.6-rc1/src"
    html = assets / "typst-preview.html"
    localization = assets / "tinymist-rt.toml"
    if digest(html) != PREVIEW_HTML or digest(localization) != PREVIEW_TOML:
        raise ValueError("Locked generated assets changed")
    # The renderer archive is exact and its WASM is the inline payload.
    found = False
    for data in re.findall(rb"base64,([A-Za-z0-9+/=]{1000,})", html.read_bytes()):
        try:
            if hashlib.sha256(base64.b64decode(data, validate=True)).hexdigest() == PREVIEW_WASM:
                found = True
        except ValueError:
            pass
    if not found:
        raise ValueError("Could not identify the locked inline renderer WASM")
    if set(record["snapshots"]) != set(PREVIEW_SOURCES) or set(record["npm"]) != set(PREVIEW_PACKAGES):
        raise ValueError("Missing preview source material")
    for name, (url, revision) in PREVIEW_SOURCES.items():
        snap = record["snapshots"][name]
        if snap["repository"] != url or snap["revision"] != revision or digest(preview / snap["archive"]) != snap["sha256"]:
            raise ValueError(f"Preview source snapshot mismatch: {name}")
    for name, (package, version, integrity) in PREVIEW_PACKAGES.items():
        item = record["npm"][name]
        if (item["package"],item["version"],item["sha512"]) != (package,version,integrity):
            raise ValueError(f"Preview npm package identity mismatch: {name}")
        path = preview / item["file"]
        with path.open("rb") as stream:
            if base64.b64encode(hashlib.file_digest(stream, "sha512").digest()).decode() != integrity:
                raise ValueError(f"Preview npm integrity mismatch: {name}")
    # Check the renderer's independent Cargo source graph, not the host
    # Tinymist graph. Extract its committed snapshot only into a temporary
    # directory and resolve the actual WASM target in offline mode.
    with tempfile.TemporaryDirectory(prefix="tylina-preview-verify-") as temp:
        root = Path(temp)
        with tarfile.open(preview / "typst-ts.tar.gz") as tar:
            tar.extractall(root, filter="data")
        lock = root / "Cargo.lock"
        snap = record["snapshots"]["typst-ts"]
        if digest(lock) != snap["lock_sha256"]:
            raise ValueError("Renderer source lock mismatch")
        actual = validate_vendor(preview / "renderer-cargo-vendor", lock)
        if actual != snap["vendor"]:
            raise ValueError("Renderer source file count mismatch")
        config = materialize_config(preview / "renderer-cargo-config.toml.in",
                                    preview / "renderer-cargo-vendor", root / "renderer-cargo-config.toml")
        subprocess.run(["cargo", "--config", str(config), "metadata", "--locked", "--offline",
                        "--format-version", "1", "--filter-platform", "wasm32-unknown-unknown"],
                       cwd=root, stdout=subprocess.DEVNULL, check=True)
        if digest(lock) != snap["lock_sha256"]:
            raise ValueError("Renderer Cargo lock changed")
    verify_preview_notices(output, record["notices"])
    print("Preview: exact generated HTML and inline renderer WASM matched; pinned source snapshots, runtime npm archives and offline renderer Cargo source resolution verified")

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
