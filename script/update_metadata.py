#!/usr/bin/env python3
"""Generate and verify update-metadata.json for fast Safari update checks."""

import argparse
import hashlib
import json
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parent.parent
METADATA_PATH = Path("update-metadata.json")


def compute_tree_hash(base_dir: Path, paths: list[Path] | None = None) -> str:
    """Compute the same deterministic SHA-256 hash as compute_extension_hash()."""
    entries: list[tuple[str, Path]] = []
    if paths is None:
        for item in base_dir.rglob("*"):
            if item.is_file() and not item.is_symlink() and item.name != ".DS_Store":
                rel = "./" + item.relative_to(base_dir).as_posix()
                entries.append((rel, item))
    else:
        for target in paths:
            if target.is_dir():
                for item in target.rglob("*"):
                    if item.is_file() and not item.is_symlink() and item.name != ".DS_Store":
                        rel = "./" + item.relative_to(base_dir).as_posix()
                        entries.append((rel, item))
            elif target.is_file() and not target.is_symlink() and target.name != ".DS_Store":
                rel = "./" + target.relative_to(base_dir).as_posix()
                entries.append((rel, target))

    entries.sort(key=lambda pair: pair[0].encode("utf-8"))
    outer = hashlib.sha256()
    for rel, file_path in entries:
        file_digest = hashlib.sha256(file_path.read_bytes()).hexdigest()
        outer.update(rel.encode("utf-8") + b"\0")
        outer.update(f"{file_digest}  {rel}\n".encode("utf-8"))
    return outer.hexdigest()


def build_metadata(root: Path = ROOT) -> dict[str, str]:
    manifest = json.loads((root / "Extension" / "manifest.json").read_text(encoding="utf-8"))
    version = manifest.get("version", "")
    if not isinstance(version, str) or not version:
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
    payload = json.dumps(build_metadata(root), indent=2, sort_keys=True) + "\n"
    output.write_text(payload, encoding="utf-8")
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
