from pathlib import Path
import re
import subprocess
import sys
import unittest


ROOT = Path(__file__).resolve().parent.parent
BUILD_SCRIPT = ROOT / 'script' / 'build_and_run.sh'
UPDATE_SCRIPT = ROOT / 'script' / 'update_from_source.sh'

sys.path.insert(0, str(ROOT / 'script'))
import update_metadata  # noqa: E402


def extract_bash_function(script_path: Path, func_name: str) -> str:
    text = script_path.read_text(encoding='utf-8')
    match = re.search(rf'(?ms)^{re.escape(func_name)}\(\)\s*\{{.*?^\}}', text)
    if not match:
        raise AssertionError(f'Could not find {func_name}() in {script_path}')
    return match.group(0)


class ShellScriptTests(unittest.TestCase):
    def _run_compare_versions(self, left: str, right: str) -> subprocess.CompletedProcess:
        func_src = extract_bash_function(UPDATE_SCRIPT, 'compare_versions')
        return subprocess.run(
            ['/bin/bash', '-c', f'{func_src}\ncompare_versions "$1" "$2"', '_', left, right],
            capture_output=True,
            text=True,
        )

    def test_compare_versions_handles_equal_padded_and_leading_zero_versions(self):
        cases = [
            ('4.5.2.3', '4.5.2.3', '0'),
            ('4.5', '4.5.0.0', '0'),
            ('4.5.2.4', '4.5.2.3', '1'),
            ('4.5.2.3', '4.5.2.4', '-1'),
            ('4.08.0', '4.9.0', '-1'),
            ('4.09.1', '4.08.9', '1'),
            ('4.10.0', '4.9.9', '1'),
        ]
        for left, right, expected in cases:
            proc = self._run_compare_versions(left, right)
            self.assertEqual(proc.returncode, 0, f'{left} vs {right}: {proc.stderr}')
            self.assertEqual(proc.stdout.strip(), expected, f'{left} vs {right}')

    def test_compare_versions_rejects_invalid_inputs(self):
        for left, right in [('4', '4.0'), ('4.5.2.3.1', '4.5.2.3'), ('not-a-version', '4.5.2.3')]:
            proc = self._run_compare_versions(left, right)
            self.assertNotEqual(proc.returncode, 0, f'Expected failure for {left} vs {right}')

    def test_shell_hash_helpers_match_update_metadata(self):
        required_bins = ('/usr/bin/find', '/usr/bin/sort', '/usr/bin/shasum', '/usr/bin/awk')
        if not all(Path(binary).exists() for binary in required_bins):
            self.skipTest('macOS hashing utilities are not available in this environment')

        expected = update_metadata.build_metadata(ROOT)
        for script_path in (BUILD_SCRIPT, UPDATE_SCRIPT):
            ext_fn = extract_bash_function(script_path, 'compute_extension_hash')
            app_fn = extract_bash_function(script_path, 'compute_app_hash')
            ext_hash = subprocess.check_output(
                ['/bin/bash', '-c', f'{ext_fn}\ncompute_extension_hash "$1"', '_', str(ROOT / 'Extension')],
                text=True,
            ).strip()
            app_hash = subprocess.check_output(
                ['/bin/bash', '-c', f'{app_fn}\ncompute_app_hash "$1"', '_', str(ROOT)],
                text=True,
            ).strip()
            self.assertEqual(ext_hash, expected['extension_hash'], f'Extension hash mismatch in {script_path.name}')
            self.assertEqual(app_hash, expected['app_hash'], f'App hash mismatch in {script_path.name}')


if __name__ == '__main__':
    unittest.main()
