#!/usr/bin/env python3
"""Generate and verify update-metadata.json for fast Safari update checks."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile


ROOT = Path(__file__).resolve().parent.parent
METADATA_PATH = Path("update-metadata.json")


def hash_entries(entries: list[tuple[str, bytes]]) -> str:
    """Hash sorted (./relative_path, content_bytes) pairs identically to shasum tree hashing."""
    sorted_entries = sorted(entries, key=lambda pair: pair[0].encode("utf-8"))
    outer = hashlib.sha256()
    for rel, content in sorted_entries:
        file_digest = hashlib.sha256(content).hexdigest()
        outer.update(rel.encode("utf-8") + b"\0")
        outer.update(f"{file_digest}  {rel}\n".encode("utf-8"))
    return outer.hexdigest()


def compute_tree_hash(base_dir: Path, paths: list[Path] | None = None) -> str:
    """Compute the same deterministic SHA-256 hash as compute_extension_hash()."""
    entries: list[tuple[str, bytes]] = []
    if paths is None:
        for item in base_dir.rglob("*"):
            if item.is_file() and not item.is_symlink() and item.name != ".DS_Store":
                rel = "./" + item.relative_to(base_dir).as_posix()
                entries.append((rel, item.read_bytes()))
    else:
        for target in paths:
            if target.is_dir():
                for item in target.rglob("*"):
                    if item.is_file() and not item.is_symlink() and item.name != ".DS_Store":
                        rel = "./" + item.relative_to(base_dir).as_posix()
                        entries.append((rel, item.read_bytes()))
            elif target.is_file() and not target.is_symlink() and target.name != ".DS_Store":
                rel = "./" + target.relative_to(base_dir).as_posix()
                entries.append((rel, target.read_bytes()))

    return hash_entries(entries)


def build_metadata_from_extension_files(root: Path, extension_files: dict[str, bytes]) -> dict[str, str]:
    manifest = json.loads(extension_files.get("manifest.json", b"{}"))
    version = manifest.get("version", "") if isinstance(manifest, dict) else ""
    if not isinstance(version, str) or not re.fullmatch(r"\d+(?:\.\d+){1,3}", version):
        raise ValueError("Extension/manifest.json is missing a valid version")
    entries = [
        ("./" + rel, data)
        for rel, data in extension_files.items()
        if Path(rel).name != ".DS_Store"
    ]
    return {
        "app_hash": compute_tree_hash(
            root,
            [root / "App", root / "script" / "update_from_source.sh"],
        ),
        "extension_hash": hash_entries(entries),
        "version": version,
    }


def build_metadata(root: Path = ROOT) -> dict[str, str]:
    manifest = json.loads((root / "Extension" / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version", "")
    if not isinstance(version, str) or not re.fullmatch(r"\d+(?:\.\d+){1,3}", version):
        raise ValueError("Extension/manifest.json is missing a valid version")
    return {
        "app_hash": compute_tree_hash(
            root,
            [root / "App", root / "script" / "update_from_source.sh"],
        ),
        "extension_hash": compute_tree_hash(root / "Extension"),
        "version": version,
    }


def write_metadata(root: Path = ROOT) -> Path:
    output = root / METADATA_PATH
    payload = (json.dumps(build_metadata(root), indent=2, sort_keys=True) + "\n").encode("utf-8")
    with tempfile.NamedTemporaryFile(dir=output.parent, delete=False) as staged:
        temp = Path(staged.name)
        try:
            staged.write(payload)
            staged.close()
            temp.chmod(0o644)
            temp.replace(output)
        finally:
            temp.unlink(missing_ok=True)
    return output


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check",
        action="store_true",
        help="Verify that update-metadata.json exists and matches the current workspace",
    )
    args = parser.parse_args()
    expected = json.dumps(build_metadata(ROOT), indent=2, sort_keys=True) + "\n"
    target = ROOT / METADATA_PATH
    if args.check:
        if not target.is_file():
            print(f"{METADATA_PATH} is missing.", file=sys.stderr)
            return 1
        actual = target.read_text(encoding="utf-8")
        if actual != expected:
            print(f"{METADATA_PATH} is out of date. Run: python3 script/update_metadata.py", file=sys.stderr)
            return 1
        return 0
    write_metadata(ROOT)
    return 0


if __name__ == "__main__":
    sys.exit(main())
