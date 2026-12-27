#!/usr/bin/env python3
"""Import a Bypass Paywalls Clean for Chrome release into the Safari port."""

import argparse
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import urllib.request
import zipfile


ROOT = Path(__file__).resolve().parent.parent
BASELINE = Path("script/upstream-baseline.json")
BASELINE_ZIP = Path("script/upstream-baseline.zip")
METADATA_PATH = Path("update-metadata.json")
DEFAULT_UPSTREAM_ZIP_URL = (
    "https://gitflic.ru/project/magnolia1234/bpc_uploads/blob/raw"
    "?file=bypass-paywalls-chrome-clean-master.zip"
)
CHROME_ONLY = {
    "README.md", "custom/manifest.json", "options/offscreen.html",
    "options/offscreen.js", "options/toggleIcon.js", "updates.xml",
}
AUTO_IMPORT_NEW_PREFIXES = ("cs_local/", "custom/")
CHROME_ONLY_MANIFEST_KEYS = {"incognito", "key", "minimum_chrome_version", "update_url"}
CHROME_ONLY_PERMISSIONS = {"offscreen"}
MAX_ZIP_ENTRIES = 2000
MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
MAX_ZIP_DOWNLOAD_BYTES = MAX_ZIP_UNCOMPRESSED_BYTES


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
        for name in directories:
            file = folder / name
            if file.is_symlink():
                raise ValueError(f"Unexpected symbolic link: {file}")
        for name in names:
            file = folder / name
            path = file.relative_to(directory)
            if ignore_metadata(path):
                continue
            if file.is_symlink():
                raise ValueError(f"Unexpected symbolic link: {file}")
            if not file.is_file():
                raise ValueError(f"Expected a regular file at {file}")
            files[path.as_posix()] = file.read_bytes()
    return files


def extract_zip_safely(zip_path, destination):
    dest_root = destination.resolve()
    total_bytes = 0
    with zipfile.ZipFile(zip_path) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_ZIP_ENTRIES:
            raise ValueError(f"Too many entries in ZIP archive ({len(infos)} > {MAX_ZIP_ENTRIES})")
        for info in infos:
            mode = (info.external_attr >> 16) & 0o170000
            if mode == stat.S_IFLNK:
                raise ValueError(f"Unexpected symbolic link in ZIP: {info.filename}")
            rel = Path(info.filename)
            if rel.is_absolute() or ".." in rel.parts:
                raise ValueError(f"Unsafe path in ZIP: {info.filename}")
            target = (dest_root / rel).resolve()
            if target != dest_root and dest_root not in target.parents:
                raise ValueError(f"Path escapes extraction root: {info.filename}")
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                if info.file_size > MAX_ZIP_UNCOMPRESSED_BYTES or total_bytes + info.file_size > MAX_ZIP_UNCOMPRESSED_BYTES:
                    raise ValueError(f"ZIP uncompressed size exceeds limit ({MAX_ZIP_UNCOMPRESSED_BYTES} bytes)")
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(info, "r") as src, open(target, "wb") as dst:
                    while True:
                        chunk = src.read(65536)
                        if not chunk:
                            break
                        total_bytes += len(chunk)
                        if total_bytes > MAX_ZIP_UNCOMPRESSED_BYTES:
                            raise ValueError(f"ZIP uncompressed size exceeds limit ({MAX_ZIP_UNCOMPRESSED_BYTES} bytes)")
                        dst.write(chunk)

    if (dest_root / "manifest.json").is_file():
        return dest_root
    candidates = [
        p.parent for p in dest_root.glob("*/manifest.json")
        if p.is_file() and "__MACOSX" not in p.relative_to(dest_root).parts
    ]
    if len(candidates) == 1:
        return candidates[0]
    raise ValueError("Could not find manifest.json in the downloaded ZIP archive")


class _HttpsOnlyRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not newurl.startswith("https://"):
            raise ValueError(f"Refusing non-HTTPS redirect target: {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def fetch_upstream_zip(url, destination):
    if not url.startswith("https://"):
        raise ValueError(f"Refusing non-HTTPS upstream URL: {url}")
    zip_path = destination / "upstream.zip"
    request = urllib.request.Request(url, headers={"User-Agent": "bpc-safari-sync/1.0"})
    opener = urllib.request.build_opener(_HttpsOnlyRedirectHandler)
    downloaded = 0
    with opener.open(request, timeout=60) as response, open(zip_path, "wb") as out:
        while True:
            chunk = response.read(65536)
            if not chunk:
                break
            downloaded += len(chunk)
            if downloaded > MAX_ZIP_DOWNLOAD_BYTES:
                raise ValueError(f"Upstream ZIP download exceeds limit ({MAX_ZIP_DOWNLOAD_BYTES} bytes)")
            out.write(chunk)
    extract_dir = destination / "extracted"
    extract_dir.mkdir(parents=True, exist_ok=True)
    return extract_zip_safely(zip_path, extract_dir), zip_path


def zip_snapshot_bytes(files):
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            archive.writestr(info, data)
    return buf.getvalue()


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


def _normalize_lf(data):
    return data.replace(b"\r\n", b"\n").replace(b"\r", b"\n")


def _run_git_merge_file(cur_path, base_path, inc_path):
    labels = [
        "-L", "Safari (current)",
        "-L", "Upstream (base)",
        "-L", "Upstream (incoming)",
        str(cur_path),
        str(base_path),
        str(inc_path),
    ]
    result = subprocess.run(
        ["git", "merge-file", "-p", "--diff-algorithm=histogram", *labels],
        capture_output=True,
    )
    if result.returncode == 129:
        result = subprocess.run(
            ["git", "merge-file", "-p", *labels],
            capture_output=True,
        )
    return result


def three_way_merge_with_conflicts(current_bytes, base_bytes, incoming_bytes):
    if any(b"\x00" in blob for blob in (current_bytes, base_bytes, incoming_bytes)):
        return None
    use_crlf = b"\r\n" in current_bytes
    with tempfile.TemporaryDirectory(prefix="bpc-merge-") as directory:
        stage = Path(directory)
        cur_path = stage / "current"
        base_path = stage / "base"
        inc_path = stage / "incoming"
        cur_path.write_bytes(_normalize_lf(current_bytes))
        base_path.write_bytes(_normalize_lf(base_bytes))
        inc_path.write_bytes(_normalize_lf(incoming_bytes))
        result = _run_git_merge_file(cur_path, base_path, inc_path)
        if result.returncode < 0 or result.returncode >= 128:
            return None
        merged = result.stdout
        if use_crlf:
            merged = _normalize_lf(merged).replace(b"\n", b"\r\n")
        return merged, result.returncode > 0


def three_way_merge(current_bytes, base_bytes, incoming_bytes):
    result = three_way_merge_with_conflicts(current_bytes, base_bytes, incoming_bytes)
    if result is None:
        return None
    merged, has_conflicts = result
    return None if has_conflicts else merged


def _is_unique_str_list(value):
    return (
        isinstance(value, list)
        and all(isinstance(item, str) for item in value)
        and len(set(value)) == len(value)
    )


def _normalize_upstream_manifest(manifest, current):
    if not isinstance(manifest, dict) or not isinstance(current, dict):
        return manifest
    normalized = dict(manifest)
    for key in CHROME_ONLY_MANIFEST_KEYS:
        if key not in current:
            normalized.pop(key, None)
    if (
        isinstance(current.get("background"), dict)
        and "page" in current["background"]
        and "service_worker" not in current["background"]
        and isinstance(normalized.get("background"), dict)
    ):
        bg = dict(normalized["background"])
        bg.pop("service_worker", None)
        bg.pop("type", None)
        normalized["background"] = bg
    if (
        isinstance(current.get("options_ui"), dict)
        and "open_in_tab" not in current["options_ui"]
        and isinstance(normalized.get("options_ui"), dict)
    ):
        options_ui = dict(normalized["options_ui"])
        options_ui.pop("open_in_tab", None)
        normalized["options_ui"] = options_ui
    if _is_unique_str_list(current.get("permissions")) and _is_unique_str_list(normalized.get("permissions")):
        current_perms = set(current["permissions"])
        normalized["permissions"] = [
            perm for perm in normalized["permissions"]
            if perm not in CHROME_ONLY_PERMISSIONS or perm in current_perms
        ]
    return normalized


def merge_manifest(current_bytes, base_bytes, incoming_bytes):
    """Merge independent JSON fields and string lists, leaving competing scalars for review."""
    missing = object()

    def merge(current, base, incoming):
        if incoming == base or current == incoming:
            return current
        if current == base:
            return incoming
        if all(isinstance(value, dict) for value in (current, base, incoming)):
            result = {}
            for key in dict.fromkeys([*current, *base, *incoming]):
                value = merge(current.get(key, missing), base.get(key, missing), incoming.get(key, missing))
                if value is not missing:
                    result[key] = value
            return result
        if all(_is_unique_str_list(value) for value in (current, base, incoming)):
            base_set = set(base)
            incoming_set = set(incoming)
            current_set = set(current)
            added = [x for x in incoming if x not in base_set and x not in current_set]
            removed = base_set - incoming_set
            merged = [x for x in current if x not in removed] + added
            if current == sorted(current):
                merged.sort()
            return merged
        # Non-unique/non-string arrays and scalar values have no general way to reconcile two edits safely.
        raise ValueError("Conflicting manifest values")

    try:
        current, base, incoming = (json.loads(data) for data in (current_bytes, base_bytes, incoming_bytes))
        base = _normalize_upstream_manifest(base, current)
        incoming = _normalize_upstream_manifest(incoming, current)
        merged = merge(current, base, incoming)
    except ValueError:
        return None
    return (json.dumps(merged, indent=2, ensure_ascii=False) + "\n").encode()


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
        elif old_hash is None and current is None and new_data is not None and name.startswith(AUTO_IMPORT_NEW_PREFIXES):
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


def apply_changes(root, port, changes, baseline_before, baseline_after,
                  baseline_zip_after=None, metadata_after=None):
    directory = os.open(root, os.O_RDONLY)
    try:
        fcntl.flock(directory, fcntl.LOCK_EX)
        baseline = root / BASELINE
        baseline_zip = root / BASELINE_ZIP
        metadata = root / METADATA_PATH
        if baseline.read_bytes() != baseline_before or snapshot(root / "Extension") != port:
            raise ValueError("The workspace changed during validation. Review it and rerun the import.")

        baseline_zip_before = baseline_zip.read_bytes() if baseline_zip.is_file() else None
        metadata_before = metadata.read_bytes() if metadata.is_file() else None
        written = []
        try:
            for name, content in changes.items():
                written.append(name)
                write_file(root / "Extension" / name, content)
            write_file(baseline, baseline_after)
            if baseline_zip_after is not None:
                write_file(baseline_zip, baseline_zip_after)
            if metadata_after is not None:
                write_file(metadata, metadata_after)
        except (Exception, KeyboardInterrupt):
            for name in reversed(written):
                write_file(root / "Extension" / name, port.get(name))
            if baseline.read_bytes() != baseline_before:
                write_file(baseline, baseline_before)
            if baseline_zip_after is not None and (baseline_zip.read_bytes() if baseline_zip.is_file() else None) != baseline_zip_before:
                write_file(baseline_zip, baseline_zip_before)
            if metadata_after is not None and (metadata.read_bytes() if metadata.is_file() else None) != metadata_before:
                write_file(metadata, metadata_before)
            raise
    finally:
        os.close(directory)


def write_summary(path, payload):
    if path is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, sort_keys=True) + "\n", encoding="utf-8")


def load_snapshot_or_zip(path, scratch_dir):
    resolved = path.resolve()
    if resolved.is_file() and resolved.suffix.lower() == ".zip":
        return snapshot(extract_zip_safely(resolved, scratch_dir))
    return snapshot(resolved)


def load_update_metadata_module():
    script_dir = str(Path(__file__).resolve().parent)
    if script_dir not in sys.path:
        sys.path.insert(0, script_dir)
    import update_metadata

    return update_metadata


def sync(args, root):
    baseline_before = (root / BASELINE).read_bytes()
    baseline = json.loads(baseline_before)

    with tempfile.TemporaryDirectory(prefix="bpc-upstream-fetch-") as fetch_dir:
        scratch = Path(fetch_dir)
        if args.fetch:
            snapshot_dir, zip_path = fetch_upstream_zip(args.url, scratch)
            incoming = snapshot(snapshot_dir)
            incoming_zip_bytes = zip_path.read_bytes()
        else:
            incoming = load_snapshot_or_zip(args.snapshot, scratch / "incoming")
            resolved_snapshot = args.snapshot.resolve()
            if resolved_snapshot.is_file() and resolved_snapshot.suffix.lower() == ".zip":
                incoming_zip_bytes = resolved_snapshot.read_bytes()
            else:
                incoming_zip_bytes = zip_snapshot_bytes(incoming)

        base_files = None
        if args.base is not None:
            base_files = load_snapshot_or_zip(args.base, scratch / "base")

        port = snapshot(root / "Extension")
        version = manifest_version(incoming)
        if version_key(version) < version_key(baseline["version"]):
            raise ValueError(f"{version} is older than the imported baseline {baseline['version']}")
        if not {"background.js", "sites.js"} <= incoming.keys():
            raise ValueError("The snapshot is missing sites.js or background.js")

        new_baseline = build_baseline(incoming)
        changes, review = plan_changes(baseline["files"], incoming, port)
        merged = set()
        conflicts_written = []
        staged_new = []
        unmerged_review = []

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

        if args.merge and review and base_files is not None:
            for name in list(review.keys()):
                current = port.get(name)
                incoming_data = incoming.get(name)
                base_data = base_files.get(name)
                if current is None or incoming_data is None or base_data is None:
                    continue
                if digest(base_data) != baseline["files"].get(name):
                    continue
                merge_file = merge_manifest if name == "manifest.json" else three_way_merge
                merged_data = merge_file(current, base_data, incoming_data)
                if merged_data is not None:
                    changes[name] = merged_data
                    merged.add(name)
                    del review[name]
                else:
                    review[name] = "overlapping manifest changes" if name == "manifest.json" else "3-way merge conflict"

        reviewed = set(args.reviewed)
        if reviewed - review.keys():
            raise ValueError("No pending review for: " + ", ".join(sorted(reviewed - review.keys())))

        same_content = (new_baseline == baseline)

        summary = {
            "from_version": baseline["version"],
            "to_version": version,
            "changed": not same_content,
            "imported": sorted(k for k, v in changes.items() if v is not None and k not in merged),
            "merged": sorted(merged),
            "removed": sorted(k for k, v in changes.items() if v is None),
            "review": {k: review[k] for k in sorted(review)},
            "conflicts_written": [],
            "staged_new": [],
            "unmerged_review": [],
            "applied": False,
        }

        print(f"Upstream {baseline['version']} → {version}", flush=True)
        for name, content in changes.items():
            if content is None:
                action_label = "Remove"
            elif name in merged:
                action_label = "Merge"
            else:
                action_label = "Import"
            print(f"  {action_label} Extension/{name}", flush=True)
        for name, reason in review.items():
            label = "Reviewed" if name in reviewed else "Review"
            print(f"  {label} Extension/{name} ({reason})", flush=True)

        if same_content:
            print("The snapshot matches the saved upstream baseline.")
            write_summary(args.summary_json, summary)
            return 0
        if args.write_conflicts:
            staged_changes = dict(changes)
            for name in sorted(review.keys()):
                current = port.get(name)
                incoming_data = incoming.get(name)
                base_data = base_files.get(name) if base_files is not None else None
                if (
                    name != "manifest.json"
                    and current is not None
                    and incoming_data is not None
                    and base_data is not None
                    and digest(base_data) == baseline["files"].get(name)
                ):
                    merge_result = three_way_merge_with_conflicts(current, base_data, incoming_data)
                    if merge_result is not None:
                        conflict_bytes, _ = merge_result
                        staged_changes[name] = conflict_bytes
                        conflicts_written.append(name)
                        continue
                if base_data is None and current is None and incoming_data is not None:
                    staged_changes[name] = incoming_data
                    staged_new.append(name)
                    continue
                unmerged_review.append(name)

            baseline_after = (json.dumps(new_baseline, indent=2, sort_keys=True) + "\n").encode()
            apply_changes(root, port, staged_changes, baseline_before, baseline_after,
                          baseline_zip_after=incoming_zip_bytes)
            summary["conflicts_written"] = sorted(conflicts_written)
            summary["staged_new"] = sorted(staged_new)
            summary["unmerged_review"] = sorted(unmerged_review)
            write_summary(args.summary_json, summary)
            print("Wrote clean changes and conflict markers for manual resolution.")
            return 0
        if not args.apply:
            print("Preview only. Use --apply after reviewing the plan.")
            write_summary(args.summary_json, summary)
            return 0
        if review.keys() - reviewed:
            write_summary(args.summary_json, summary)
            raise ValueError("Review the flagged files first, then pass --reviewed PATH for each one")

        test_candidate(root, port, changes, version)
        candidate = dict(port)
        for name, content in changes.items():
            if content is None:
                candidate.pop(name, None)
            else:
                candidate[name] = content
        update_metadata = load_update_metadata_module()
        metadata_after = (
            json.dumps(update_metadata.build_metadata_from_extension_files(root, candidate), indent=2, sort_keys=True)
            + "\n"
        ).encode("utf-8")
        baseline_after = (json.dumps(new_baseline, indent=2, sort_keys=True) + "\n").encode()
        apply_changes(root, port, changes, baseline_before, baseline_after,
                      baseline_zip_after=incoming_zip_bytes, metadata_after=metadata_after)
        summary["applied"] = True
        write_summary(args.summary_json, summary)
        print("Imported upstream changes. Review the Git diff before building Safari.")
        return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", nargs="?", type=Path,
                        help="Extracted upstream Chrome extension folder or ZIP (omit when using --fetch)")
    parser.add_argument("--fetch", action="store_true",
                        help="Download the latest upstream Chrome ZIP from GitFlic into a temporary folder")
    parser.add_argument("--url", default=DEFAULT_UPSTREAM_ZIP_URL,
                        help="Upstream ZIP URL for --fetch")
    parser.add_argument("--base", type=Path, default=None,
                        help="Optional previous upstream folder or ZIP to enable 3-way merging with --merge")
    parser.add_argument("--merge", action="store_true",
                        help="Attempt a clean 3-way merge (git merge-file) on Safari-modified files when --base is provided")
    parser.add_argument("--apply", action="store_true", help="Test and then update the workspace")
    parser.add_argument("--write-conflicts", action="store_true",
                        help="Apply clean changes and write conflict markers for remaining review files (for conflict PRs)")
    parser.add_argument("--reviewed", action="append", default=[], metavar="PATH",
                        help="Keep the current Safari file after manual review. Repeat for each flagged path.")
    parser.add_argument("--summary-json", type=Path, default=None,
                        help="Optional path to write a JSON summary of the sync plan")
    args = parser.parse_args()
    if args.fetch and args.snapshot is not None:
        parser.error("Pass either a local snapshot path or --fetch, not both.")
    if not args.fetch and args.snapshot is None:
        parser.error("Pass a local snapshot path or use --fetch.")
    if args.apply and args.write_conflicts:
        parser.error("Pass either --apply or --write-conflicts, not both.")
    if args.write_conflicts and (not args.merge or args.base is None):
        parser.error("--write-conflicts requires --merge and --base.")
    try:
        return sync(args, ROOT)
    except (KeyError, OSError, ValueError, zipfile.BadZipFile, subprocess.CalledProcessError) as error:
        print(f"Upstream import stopped: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
