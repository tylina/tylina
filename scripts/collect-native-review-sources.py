#!/usr/bin/env python3
"""Prepare an INTERNAL source-review kit from the two exact native Cargo locks.

This is not a release artifact, a complete corresponding-source bundle, or
permission to distribute. It does not change any lock or notice-review status.
Requires Python 3.11+, Git, and the pinned Tinymist submodule.
"""
import argparse
import concurrent.futures
import hashlib
import json
import pathlib
import re
import subprocess
import tarfile
import tempfile
import tomllib
import urllib.request

REVIEW_NAMES = frozenset("""
ansi_colours cmarker-typst convert_case dapts fxhash glidesort krilla
krilla-svg option-ext rust_iso3166 rust_iso639 seahash tinymist-assets
tinymist-preview typst-ansi-hl
""".split())
GITHUB_SOURCES = {
    "https://github.com/SabrinaJewson/cmarker.typ.git",
    "https://github.com/Myriad-Dreamin/typst-ansi-hl.git",
}
REGISTRY = "registry+https://github.com/rust-lang/crates.io-index"

def digest(data):
    return hashlib.sha256(data).hexdigest()

def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args])

def sha(root):
    return git(root, "rev-parse", "HEAD").decode().strip()

def source_index(root):
    result = {}
    lock_files = {}
    for relative, repo in [("Cargo.lock", root), ("vendor/tinymist/Cargo.lock", root / "vendor/tinymist")]:
        data = git(repo, "show", "HEAD:Cargo.lock")
        if (root / relative).read_bytes() != data:
            raise ValueError(f"Working file differs from exact committed lock: {relative}")
        lock_files[relative] = {"sha256": digest(data)}
        for package in tomllib.loads(data.decode())["package"]:
            name, version = package["name"], package["version"]
            if name not in REVIEW_NAMES:
                continue
            source = package.get("source") or f"workspace:{repo.relative_to(root).as_posix()}"
            key = (name, version, source)
            entry = result.setdefault(key, {"name": name, "version": version, "source": source,
                                            "checksum": package.get("checksum"), "lockfiles": []})
            if entry["checksum"] != package.get("checksum"):
                raise ValueError(f"Conflicting checksums: {key}")
            entry["lockfiles"].append(relative)
    if {k[0] for k in result} != REVIEW_NAMES:
        raise ValueError("Review package set differs from expected set; inspect the new locks")
    return list(result.values()), lock_files

def snapshot(repo, out, name):
    ref = sha(repo)
    tree = git(repo, "rev-parse", "HEAD^{tree}").decode().strip()
    path = out / f"{name}-{ref}.tar.gz"
    with path.open("xb") as stream:
        subprocess.run(["git", "-C", str(repo), "archive", "--format=tar.gz",
                        f"--prefix={name}-{ref}/", "HEAD"], stdout=stream, check=True)
    gitlinks = {}
    for line in git(repo, "ls-tree", "-r", "HEAD").decode().splitlines():
        if line.startswith("160000 commit "):
            metadata, path_name = line.split("\t", 1)
            gitlinks[path_name] = metadata.split()[2]
    return {"file": path.name, "sha256": digest(path.read_bytes()), "commit": ref,
            "tree": tree, "gitlinks_not_embedded": gitlinks}

def collect_registry(entry, out):
    name, version, expected = entry["name"], entry["version"], entry["checksum"]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name) or not re.fullmatch(r"[A-Za-z0-9.+_-]+", version):
        raise ValueError(f"Unexpected package identifier: {name} {version}")
    if not re.fullmatch(r"[a-f0-9]{64}", expected or ""):
        raise ValueError(f"Missing exact registry checksum for {name} {version}")
    filename = f"{name}-{version}.crate"
    url = f"https://static.crates.io/crates/{name}/{filename}"
    request = urllib.request.Request(url, headers={"User-Agent": "Tylina native source review"})
    with urllib.request.urlopen(request, timeout=60) as response:
        data = response.read(64 * 1024 * 1024 + 1)
    if len(data) > 64 * 1024 * 1024 or digest(data) != expected:
        raise ValueError(f"Archive checksum/size mismatch: {filename}")
    path = out / filename
    with path.open("xb") as dest:
        dest.write(data)
    with tarfile.open(path, "r:gz") as archive:
        notices = [m.name for m in archive.getmembers() if m.isfile() and
                   pathlib.PurePosixPath(m.name).name.lower().startswith(
                       ("licen", "copying", "notice", "copyright", "readme"))]
    return {**entry, "file": filename, "sha256": expected, "url": url,
            "bytes": len(data), "candidate_notice_members": sorted(notices)}

def collect_git(entry, out):
    source = entry["source"]
    match = re.fullmatch(r"git\+(https://github\.com/[^?#]+)\?rev=([a-f0-9]{40})#([a-f0-9]{40})", source)
    if not match or match[1] not in GITHUB_SOURCES or match[2] != match[3]:
        raise ValueError(f"Unexpected Git source: {source}")
    with tempfile.TemporaryDirectory(prefix="tylina-review-git-") as directory:
        clone = pathlib.Path(directory)
        subprocess.run(["git", "init", "-q", str(clone)], check=True)
        subprocess.run(["git", "-C", str(clone), "fetch", "--depth", "1", match[1], match[3]], check=True)
        subprocess.run(["git", "-C", str(clone), "checkout", "--detach", "FETCH_HEAD"], check=True)
        if sha(clone) != match[3]:
            raise ValueError("Fetched Git source does not match Cargo pin")
        return {**entry, **snapshot(clone, out, entry["name"])}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", type=pathlib.Path, help="Clean exact Git checkout with Tinymist initialized")
    parser.add_argument("output", type=pathlib.Path, help="New private local output directory")
    args = parser.parse_args()
    root = args.repo.resolve()
    out = args.output.resolve()
    if out.is_relative_to(root):
        raise ValueError("Keep the internal review kit outside the checkout")
    vendor = root / "vendor/tinymist"
    gitlink = git(root, "ls-tree", "HEAD", "vendor/tinymist").decode().split()[2]
    if sha(vendor) != gitlink:
        raise ValueError("Tinymist submodule does not match the source commit")
    sources, locks = source_index(root)
    out.mkdir(parents=True, exist_ok=False, mode=0o700)
    workspace = {"tylina": snapshot(root, out, "tylina"),
                 "tinymist": snapshot(vendor, out, "tinymist")}
    def collect(entry):
        if entry["source"] == REGISTRY:
            return collect_registry(entry, out)
        if entry["source"].startswith("git+"):
            return collect_git(entry, out)
        if entry["source"] == "workspace:vendor/tinymist":
            return {**entry, "workspace_archive": workspace["tinymist"]["file"]}
        raise ValueError(f"Unexpected source: {entry['source']}")
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        records = sorted(pool.map(collect, sources), key=lambda r: (r["name"], r["version"], r["source"]))
    manifest = {
        "status": "internal-review-only-not-release-cleared",
        "scope": "selected Cargo lock entries, not a target-filtered linked-object inventory or complete corresponding source",
        "workspace_sources": workspace,
        "lockfiles": locks,
        "packages": records,
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n")
    print(f"Captured {len(records)} selected lock entries; {len(REVIEW_NAMES)} distinct review names.")
if __name__ == "__main__":
    main()
