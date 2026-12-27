import importlib.util
import json
from pathlib import Path
import shutil
import stat
import subprocess
import tempfile
import types
import unittest
from unittest import mock
import zipfile


ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location('sync_upstream', ROOT / 'script/sync_upstream.py')
sync = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sync)

meta_spec = importlib.util.spec_from_file_location('update_metadata', ROOT / 'script/update_metadata.py')
update_metadata = importlib.util.module_from_spec(meta_spec)
meta_spec.loader.exec_module(update_metadata)


class UpstreamSyncTests(unittest.TestCase):
    def test_saved_zip_matches_baseline(self):
        with tempfile.TemporaryDirectory() as directory:
            source = sync.extract_zip_safely(ROOT / 'script/upstream-baseline.zip', Path(directory))
            baseline = json.loads((ROOT / 'script/upstream-baseline.json').read_text())
            self.assertEqual(sync.build_baseline(sync.snapshot(source)), baseline)

    def test_merge_preserves_safari_and_upstream_edits(self):
        base = b'first\nsecond\nthird\nfourth\nfifth\n'
        safari = b'Safari first\nsecond\nthird\nfourth\nfifth\n'
        upstream = b'first\nsecond\nthird\nfourth\nupstream fifth\n'
        self.assertEqual(sync.three_way_merge(safari, base, upstream),
                         b'Safari first\nsecond\nthird\nfourth\nupstream fifth\n')

    def test_merge_normalizes_crlf_vs_lf_and_preserves_safari_endings(self):
        base = b'first\r\nsecond\r\nthird\r\nfourth\r\nfifth\r\n'
        safari = b'Safari first\nsecond\nthird\nfourth\nfifth\n'
        upstream = b'first\r\nsecond\r\nthird\r\nfourth\r\nupstream fifth\r\n'
        self.assertEqual(sync.three_way_merge(safari, base, upstream),
                         b'Safari first\nsecond\nthird\nfourth\nupstream fifth\n')

        safari_crlf = b'Safari first\r\nsecond\r\nthird\r\nfourth\r\nfifth\r\n'
        self.assertEqual(sync.three_way_merge(safari_crlf, base, upstream),
                         b'Safari first\r\nsecond\r\nthird\r\nfourth\r\nupstream fifth\r\n')

    def test_overlapping_edits_require_review(self):
        self.assertIsNone(sync.three_way_merge(b'Safari\n', b'base\n', b'upstream\n'))

    def test_three_way_merge_with_conflicts_writes_markers(self):
        result = sync.three_way_merge_with_conflicts(b'Safari\n', b'base\n', b'upstream\n')
        self.assertIsNotNone(result)
        merged, has_conflicts = result
        self.assertTrue(has_conflicts)
        self.assertIn(b'<<<<<<< Safari (current)', merged)
        self.assertIn(b'>>>>>>> Upstream (incoming)', merged)

    def test_manifest_merges_upstream_site_changes_with_safari_settings(self):
        base = b'{"background":{"service_worker":"background.js"},"host_permissions":["https://old.example/*"],"version":"4.5.0.4"}'
        safari = b'{"background":{"page":"background.html"},"host_permissions":["https://old.example/*"],"version":"4.5.0.4"}'
        upstream = b'{"version":"4.5.0.6","host_permissions":["https://new.example/*"],"background":{"service_worker":"background.js"}}'
        self.assertEqual(json.loads(sync.merge_manifest(safari, base, upstream)), {
            'background': {'page': 'background.html'},
            'host_permissions': ['https://new.example/*'],
            'version': '4.5.0.6',
        })

    def test_manifest_merges_permissions_three_way(self):
        base = b'{"permissions":["cookies","storage","scripting","offscreen"]}'
        safari = b'{"permissions":["cookies","storage","unlimitedStorage","scripting"]}'
        upstream = b'{"permissions":["cookies","storage","scripting","offscreen","alarms"]}'
        merged = json.loads(sync.merge_manifest(safari, base, upstream))
        self.assertEqual(merged['permissions'], ['cookies', 'storage', 'unlimitedStorage', 'scripting', 'alarms'])

    def test_manifest_merges_sorted_host_permissions_three_way(self):
        base = b'{"host_permissions":["*://*.a.example/*","*://*.b.example/*"]}'
        safari = b'{"host_permissions":["*://*.a.example/*","*://*.b.example/*","*://*.safari.example/*"]}'
        upstream = b'{"host_permissions":["*://*.a.example/*","*://*.c.example/*"]}'
        merged = json.loads(sync.merge_manifest(safari, base, upstream))
        self.assertEqual(
            merged['host_permissions'],
            ['*://*.a.example/*', '*://*.c.example/*', '*://*.safari.example/*'],
        )

    def test_manifest_does_not_combine_competing_scalar_edits(self):
        base = b'{"name":"Bypass Paywalls Clean","permissions":[1]}'
        safari = b'{"name":"Bypass Paywalls Clean for Safari","permissions":[1,2]}'
        upstream = b'{"name":"Bypass Paywalls Clean v2","permissions":[1,3]}'
        self.assertIsNone(sync.merge_manifest(safari, base, upstream))

    def test_manifest_ignores_chrome_only_key_and_permission_changes(self):
        base = json.dumps({
            'background': {'service_worker': 'background.js'},
            'incognito': 'split',
            'key': 'old-key',
            'minimum_chrome_version': '109',
            'options_ui': {'open_in_tab': True, 'page': 'options/options.html'},
            'permissions': ['cookies', 'storage', 'offscreen'],
            'update_url': 'https://example.com/old.xml',
            'version': '4.5.2.1',
        }).encode()
        safari = json.dumps({
            'background': {'page': 'background.html', 'persistent': False},
            'options_ui': {'page': 'options/options.html'},
            'permissions': ['cookies', 'storage', 'unlimitedStorage'],
            'version': '4.5.2.1',
        }).encode()
        upstream = json.dumps({
            'background': {'service_worker': 'sw.js', 'type': 'module'},
            'incognito': 'spanning',
            'key': 'new-key',
            'minimum_chrome_version': '120',
            'options_ui': {'open_in_tab': False, 'page': 'options/options.html'},
            'permissions': ['cookies', 'storage', 'offscreen'],
            'update_url': 'https://example.com/new.xml',
            'version': '4.5.2.2',
        }).encode()
        merged = json.loads(sync.merge_manifest(safari, base, upstream))
        self.assertEqual(merged, {
            'background': {'page': 'background.html', 'persistent': False},
            'options_ui': {'page': 'options/options.html'},
            'permissions': ['cookies', 'storage', 'unlimitedStorage'],
            'version': '4.5.2.2',
        })

    def test_plan_changes_auto_imports_safe_new_directories_only(self):
        previous = {'sites.js': sync.digest(b'sites')}
        incoming = {
            'sites.js': b'sites',
            'cs_local/contentScript_sv.js': b'new regional script',
            'custom/extra.json': b'{}',
            'options/new_page.js': b'needs review',
            'new_root.js': b'needs review',
        }
        port = {'sites.js': b'sites'}
        shared, review = sync.plan_changes(previous, incoming, port)
        self.assertEqual(set(shared.keys()), {'cs_local/contentScript_sv.js', 'custom/extra.json'})
        self.assertEqual(review, {
            'new_root.js': 'new upstream file',
            'options/new_page.js': 'new upstream file',
        })

    def test_update_metadata_matches_bash_extension_hash(self):
        meta = update_metadata.build_metadata(ROOT)
        self.assertEqual(set(meta.keys()), {'app_hash', 'extension_hash', 'version'})
        if not Path('/usr/bin/shasum').exists():
            self.skipTest('/usr/bin/shasum is not available')
        bash_hash = subprocess.check_output(
            [
                'bash',
                '-c',
                'cd Extension && /usr/bin/find . -type f -not -name ".DS_Store" -print0 '
                '| LC_ALL=C /usr/bin/sort -z '
                '| while IFS= read -r -d "" file; do printf "%s\\0" "$file"; /usr/bin/shasum -a 256 "$file"; done '
                '| /usr/bin/shasum -a 256 | /usr/bin/awk "{print \\$1}"',
            ],
            cwd=ROOT,
            text=True,
        ).strip()
        self.assertEqual(meta['extension_hash'], bash_hash)

    def test_extract_zip_safely_rejects_excessive_entries(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            zip_path = root / 'many.zip'
            with zipfile.ZipFile(zip_path, 'w') as archive:
                for idx in range(5):
                    archive.writestr(f'file_{idx}.txt', 'x')
                archive.writestr('manifest.json', '{}')
            with mock.patch.object(sync, 'MAX_ZIP_ENTRIES', 3):
                with self.assertRaisesRegex(ValueError, 'Too many entries'):
                    sync.extract_zip_safely(zip_path, root / 'out')

    def test_extract_zip_safely_rejects_excessive_uncompressed_bytes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            zip_path = root / 'large.zip'
            with zipfile.ZipFile(zip_path, 'w') as archive:
                archive.writestr('manifest.json', '{"version":"1.0"}')
                archive.writestr('payload.txt', '0123456789abcdef0123')
            with mock.patch.object(sync, 'MAX_ZIP_UNCOMPRESSED_BYTES', 16):
                with self.assertRaisesRegex(ValueError, 'exceeds limit'):
                    sync.extract_zip_safely(zip_path, root / 'out')

    def test_extract_zip_safely_rejects_traversal_absolute_and_symlink_and_ignores_macosx(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)

            traversal_zip = root / 'traversal.zip'
            with zipfile.ZipFile(traversal_zip, 'w') as archive:
                archive.writestr('../evil.txt', 'x')
            with self.assertRaisesRegex(ValueError, 'Unsafe path'):
                sync.extract_zip_safely(traversal_zip, root / 'out1')

            abs_zip = root / 'abs.zip'
            with zipfile.ZipFile(abs_zip, 'w') as archive:
                archive.writestr('/tmp/evil.txt', 'x')
            with self.assertRaisesRegex(ValueError, 'Unsafe path'):
                sync.extract_zip_safely(abs_zip, root / 'out2')

            symlink_zip = root / 'symlink.zip'
            with zipfile.ZipFile(symlink_zip, 'w') as archive:
                info = zipfile.ZipInfo('link')
                info.external_attr = (stat.S_IFLNK | 0o777) << 16
                archive.writestr(info, '/etc/passwd')
            with self.assertRaisesRegex(ValueError, 'symbolic link'):
                sync.extract_zip_safely(symlink_zip, root / 'out3')

            macosx_zip = root / 'macosx.zip'
            with zipfile.ZipFile(macosx_zip, 'w') as archive:
                archive.writestr('__MACOSX/manifest.json', '{}')
                archive.writestr('pkg/manifest.json', '{"version":"4.5.2.3"}')
            extracted = sync.extract_zip_safely(macosx_zip, root / 'out4')
            self.assertEqual(extracted.name, 'pkg')

    def _build_temp_repo(self, root: Path, base_files: dict[str, bytes], port_overrides: dict[str, bytes] | None = None):
        (root / 'App').mkdir(parents=True)
        (root / 'App' / 'App.swift').write_text('struct App {}\n', encoding='utf-8')
        (root / 'script').mkdir()
        (root / 'script' / 'update_from_source.sh').write_text('#!/bin/bash\n', encoding='utf-8')
        (root / 'test').mkdir()
        (root / 'test' / 'ok.test.cjs').write_text(
            "const test = require('node:test'); test('ok', () => {});\n",
            encoding='utf-8',
        )

        ext_dir = root / 'Extension'
        ext_files = dict(base_files)
        if port_overrides:
            ext_files.update(port_overrides)
        for rel, content in ext_files.items():
            target = ext_dir / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)

        base_zip = root / 'script' / 'upstream-baseline.zip'
        base_zip.write_bytes(sync.zip_snapshot_bytes(base_files))
        baseline_json = root / 'script' / 'upstream-baseline.json'
        baseline_json.write_text(json.dumps(sync.build_baseline(base_files), indent=2, sort_keys=True) + '\n', encoding='utf-8')
        update_metadata.write_metadata(root)
        return base_zip

    def test_sync_apply_updates_extension_zip_baseline_and_metadata_and_blocks_downgrade(self):
        base_manifest = json.dumps({
            'version': '4.5.2.3',
            'action': {'default_popup': 'options/popup.html'},
            'background': {'service_worker': 'background.js'},
            'options_ui': {'page': 'options/options.html'},
            'icons': {'128': 'bypass.png'},
        }).encode('utf-8')
        port_manifest = json.dumps({
            'version': '4.5.2.3',
            'action': {'default_popup': 'options/popup.html'},
            'background': {'page': 'background.html'},
            'options_ui': {'page': 'options/options.html'},
            'icons': {'128': 'bypass.png'},
        }).encode('utf-8')
        base_files = {
            'manifest.json': base_manifest,
            'background.js': b'const a = 1;\n',
            'sites.js': b'var sites = {a: 1};\n',
            'options/popup.html': b'<!doctype html>',
            'options/options.html': b'<!doctype html>',
            'bypass.png': b'PNG',
        }
        port_overrides = {
            'manifest.json': port_manifest,
            'background.html': b'<!doctype html>',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            base_zip = self._build_temp_repo(root, base_files, port_overrides)

            incoming_files = dict(base_files)
            incoming_files['manifest.json'] = json.dumps({
                **json.loads(base_manifest),
                'version': '4.5.2.4',
                'background': {'service_worker': 'background.js', 'type': 'module'},
            }).encode('utf-8')
            incoming_files['sites.js'] = b'var sites = {a: 2};\n'
            incoming_zip = root / 'incoming.zip'
            incoming_zip.write_bytes(sync.zip_snapshot_bytes(incoming_files))
            summary_path = root / 'summary.json'

            args = types.SimpleNamespace(
                fetch=False,
                snapshot=incoming_zip,
                url=sync.DEFAULT_UPSTREAM_ZIP_URL,
                base=base_zip,
                merge=True,
                apply=True,
                write_conflicts=False,
                reviewed=[],
                summary_json=summary_path,
            )
            self.assertEqual(sync.sync(args, root), 0)
            summary = json.loads(summary_path.read_text(encoding='utf-8'))
            self.assertTrue(summary['applied'])
            self.assertEqual(summary['to_version'], '4.5.2.4')

            # Baseline ZIP and JSON and update-metadata.json all stay in sync.
            with tempfile.TemporaryDirectory() as check_dir:
                extracted = sync.extract_zip_safely(root / 'script' / 'upstream-baseline.zip', Path(check_dir))
                saved_baseline = json.loads((root / 'script' / 'upstream-baseline.json').read_text(encoding='utf-8'))
                self.assertEqual(sync.build_baseline(sync.snapshot(extracted)), saved_baseline)
            meta = json.loads((root / 'update-metadata.json').read_text(encoding='utf-8'))
            self.assertEqual(meta, update_metadata.build_metadata(root))

            # Downgrade must raise ValueError.
            older_files = dict(base_files)
            older_files['manifest.json'] = json.dumps({**json.loads(base_manifest), 'version': '4.5.2.2'}).encode('utf-8')
            older_zip = root / 'older.zip'
            older_zip.write_bytes(sync.zip_snapshot_bytes(older_files))
            args_older = types.SimpleNamespace(**{**vars(args), 'snapshot': older_zip})
            with self.assertRaisesRegex(ValueError, 'older than the imported baseline'):
                sync.sync(args_older, root)

    def test_sync_write_conflicts_separates_conflicts_new_and_unmerged_files(self):
        base_files = {
            'manifest.json': b'{"version":"4.5.2.3","name":"Upstream"}\n',
            'background.js': b'line1\nline2\n',
            'sites.js': b'var sites = 1;\n',
            'old.txt': b'old\n',
        }
        port_overrides = {
            'manifest.json': b'{"version":"4.5.2.3","name":"Safari"}\n',
            'background.js': b'safari1\nline2\n',
            'old.txt': b'safari modified\n',
        }
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            base_zip = self._build_temp_repo(root, base_files, port_overrides)

            incoming_files = {
                'manifest.json': b'{"version":"4.5.2.4","name":"Upstream v2"}\n',
                'background.js': b'upstream1\nline2\n',
                'sites.js': b'var sites = 1;\n',
                'brand_new.js': b'console.log(1);\n',
            }
            incoming_zip = root / 'incoming.zip'
            incoming_zip.write_bytes(sync.zip_snapshot_bytes(incoming_files))
            summary_path = root / 'conflicts.json'

            args = types.SimpleNamespace(
                fetch=False,
                snapshot=incoming_zip,
                url=sync.DEFAULT_UPSTREAM_ZIP_URL,
                base=base_zip,
                merge=True,
                apply=False,
                write_conflicts=True,
                reviewed=[],
                summary_json=summary_path,
            )
            self.assertEqual(sync.sync(args, root), 0)
            summary = json.loads(summary_path.read_text(encoding='utf-8'))
            self.assertEqual(summary['conflicts_written'], ['background.js'])
            self.assertEqual(summary['staged_new'], ['brand_new.js'])
            self.assertEqual(summary['unmerged_review'], ['manifest.json', 'old.txt'])
            self.assertIn(b'<<<<<<< Safari (current)', (root / 'Extension' / 'background.js').read_bytes())


if __name__ == '__main__':
    unittest.main()
