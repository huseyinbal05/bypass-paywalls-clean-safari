import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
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
            'background': {'service_worker': 'sw.js'},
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
            return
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


if __name__ == '__main__':
    unittest.main()
