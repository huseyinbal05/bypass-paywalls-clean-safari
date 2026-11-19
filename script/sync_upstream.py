#!/usr/bin/env python3
"""Import a local Bypass Paywalls Clean for Chrome release into the Safari port."""

import argparse
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parent.parent
BASELINE = Path("script/upstream-baseline.json")
CHROME_ONLY = {
    "README.md", "custom/manifest.json", "options/offscreen.html",
    "options/offscreen.js", "updates.xml",
}


def ignore_metadata(path):
    return path.parts[0].startswith(".") or path.name == ".DS_Store" or path.parts[0] == "__MACOSX"


def snapshot(directory):
    if not directory.is_dir() or directory.is_symlink():
        raise ValueError(f"Expected a directory at {directory}")
    files = {}

    def fail(error):
        raise error

    for folder, directories, names in os.walk(directory, onerror=fail):
        folder = Path(folder)
        directories[:] = [
            name for name in directories if not ignore_metadata((folder / name).relative_to(directory))
        ]
        for name in (*directories, *names):
            file = folder / name
            path = file.relative_to(directory)
            if ignore_metadata(path):
                continue
            if file.is_symlink():
                raise ValueError(f"Unexpected symbolic link: {file}")
            if name in names:
                if not file.is_file():
                    raise ValueError(f"Expected a regular file at {file}")
                files[path.as_posix()] = file.read_bytes()
    return files


def digest(content):
    return hashlib.sha256(content).hexdigest() if content is not None else None


def manifest_version(files):
    manifest = json.loads(files.get("manifest.json", b"{}"))
    version = manifest.get("version", "") if isinstance(manifest, dict) else ""
    if not isinstance(version, str) or not re.fullmatch(r"\d+(?:\.\d+){1,3}", version):
        raise ValueError("Expected manifest.json with a valid extension version at the snapshot root")
    return version


def version_key(version):
    pieces = tuple(map(int, version.split(".")))
    return pieces + (0,) * (4 - len(pieces))


def build_baseline(files):
    manifest = json.loads(files["manifest.json"])
    version = manifest.pop("version")
    return {
        "version": version,
        "manifest_without_version": digest(json.dumps(manifest, sort_keys=True).encode()),
        "files": {name: digest(data) for name, data in files.items()},
    }


def plan_changes(previous, incoming, port):
    shared = {}
    review = {}
    for name in sorted(previous.keys() | incoming.keys()):
        old_hash = previous.get(name)
        new_data = incoming.get(name)
        if old_hash == digest(new_data):
            continue
        if name in CHROME_ONLY or name.startswith(("allowlist/", "custom/mv2/")):
            continue
        current = port.get(name)
        if current == new_data:
            continue
        if old_hash is not None and digest(current) == old_hash:
            shared[name] = new_data
        else:
            review[name] = "new upstream file" if old_hash is None else "Safari differs from the upstream baseline"
    return shared, review


def write_file(path, content):
    if content is None:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    mode = stat.S_IMODE(path.stat().st_mode) if path.exists() else 0o644
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as staged:
        temp = Path(staged.name)
        try:
            staged.write(content)
            staged.close()
            temp.chmod(mode)
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)


def test_candidate(root, port, changes, version):
    candidate = dict(port)
    for name, content in changes.items():
        if content is None:
            candidate.pop(name)
        else:
            candidate[name] = content
    if manifest_version(candidate) != version:
        raise ValueError(f"Merge the upstream manifest changes and set Extension/manifest.json to version {version}")

    manifest = json.loads(candidate["manifest.json"])
    action = manifest["action"]
    background = manifest["background"]
    required = {
        "background.js", "sites.js", action["default_popup"], background["page"],
        manifest["options_ui"]["page"], *manifest.get("icons", {}).values(),
    }
    missing = required - candidate.keys()
    if missing:
        raise ValueError("Candidate is missing extension resources: " + ", ".join(sorted(missing)))

    with tempfile.TemporaryDirectory(prefix="bpc-upstream-test-") as directory:
        stage = Path(directory)
        for name, content in candidate.items():
            write_file(stage / "Extension" / name, content)
        shutil.copytree(root / "test", stage / "test")
        for file in sorted((stage / "Extension").rglob("*.js")):
            subprocess.run(["node", "--check", str(file)], check=True)
        tests = sorted(path.relative_to(stage).as_posix() for path in (stage / "test").glob("*.test.cjs"))
        if not tests:
            raise ValueError("No Safari tests found")
        subprocess.run(["node", "--test", *tests], cwd=stage, check=True)


def apply_changes(root, port, changes, baseline_before, baseline_after):
    directory = os.open(root, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        baseline = root / BASELINE
        if baseline.read_bytes() != baseline_before or snapshot(root / "Extension") != port:
            raise ValueError("The workspace changed during validation. Review it and rerun the import.")

        written = []
        try:
            for name, content in changes.items():
                written.append(name)
                write_file(root / "Extension" / name, content)
            write_file(baseline, baseline_after)
        except (Exception, KeyboardInterrupt):
            for name in reversed(written):
                write_file(root / "Extension" / name, port.get(name))
            if baseline.read_bytes() != baseline_before:
                write_file(baseline, baseline_before)
            raise
    finally:
        os.close(directory)


def sync(args, root):
    baseline_before = (root / BASELINE).read_bytes()
    baseline = json.loads(baseline_before)
    incoming = snapshot(args.snapshot.resolve())
    port = snapshot(root / "Extension")
    version = manifest_version(incoming)
    if version_key(version) < version_key(baseline["version"]):
        raise ValueError(f"{version} is older than the imported baseline {baseline['version']}")
    if not {"background.js", "sites.js"} <= incoming.keys():
        raise ValueError("The snapshot is missing sites.js or background.js")

    new_baseline = build_baseline(incoming)
    changes, review = plan_changes(baseline["files"], incoming, port)
    if ("manifest.json" in review and version != baseline["version"]
            and baseline["manifest_without_version"] == new_baseline["manifest_without_version"]
            and manifest_version(port) == baseline["version"]):
        # A version-only upstream bump can preserve the Safari manifest byte for byte otherwise.
        manifest, count = re.subn(rb'(?m)^([ \t]*"version"\s*:\s*")[^"]+(")',
                                  rb'\g<1>' + version.encode() + rb'\g<2>',
                                  port["manifest.json"], count=1)
        if count and manifest_version({"manifest.json": manifest}) == version:
            changes["manifest.json"] = manifest
            del review["manifest.json"]
    reviewed = set(args.reviewed)
    if reviewed - review.keys():
        raise ValueError("No pending review for: " + ", ".join(sorted(reviewed - review.keys())))

    print(f"Upstream {baseline['version']} → {version}", flush=True)
    for name, content in changes.items():
        print(f"  {'Remove' if content is None else 'Import'} Extension/{name}", flush=True)
    for name, reason in review.items():
        label = "Reviewed" if name in reviewed else "Review"
        print(f"  {label} Extension/{name} ({reason})", flush=True)
    if new_baseline == baseline:
        print("The snapshot matches the saved upstream baseline.")
        return 0
    if not args.apply:
        print("Preview only. Use --apply after reviewing the plan.")
        return 0
    if review.keys() - reviewed:
        raise ValueError("Review the flagged files first, then pass --reviewed PATH for each one")

    test_candidate(root, port, changes, version)
    baseline_after = (json.dumps(new_baseline, indent=2, sort_keys=True) + "\n").encode()
    apply_changes(root, port, changes, baseline_before, baseline_after)
    print("Imported upstream changes. Review the Git diff before building Safari.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path, help="Extracted upstream Chrome extension source folder")
    parser.add_argument("--apply", action="store_true", help="Test and then update the workspace")
    parser.add_argument("--reviewed", action="append", default=[], metavar="PATH",
                        help="Keep the current Safari file after manual review. Repeat for each flagged path.")
    args = parser.parse_args()
    try:
        return sync(args, ROOT)
    except (KeyError, OSError, ValueError, subprocess.CalledProcessError) as error:
        print(f"Upstream import stopped: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
