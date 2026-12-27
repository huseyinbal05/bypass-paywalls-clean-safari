import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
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

    def test_acquire_install_lock_blocks_live_holder_and_recovers_stale_pid(self):
        for script_path in (BUILD_SCRIPT, UPDATE_SCRIPT):
            acquire_fn = extract_bash_function(script_path, 'acquire_install_lock')
            release_fn = extract_bash_function(script_path, 'release_install_lock')
            with tempfile.TemporaryDirectory() as directory:
                lock_dir = Path(directory) / 'install.lock.d'
                # Current process PID is alive: lock acquisition must fail.
                lock_dir.mkdir()
                (lock_dir / 'pid').write_text(f'{os.getpid()}\n', encoding='utf-8')
                proc_live = subprocess.run(
                    ['/bin/bash', '-c', f'{acquire_fn}\n{release_fn}\nacquire_install_lock "$1"', '_', str(lock_dir)],
                    capture_output=True,
                    text=True,
                )
                self.assertNotEqual(proc_live.returncode, 0, f'{script_path.name} allowed concurrent lock')

                # Dead PID (stale lock): must recover, acquire, and release cleanly.
                (lock_dir / 'pid').write_text('999999\n', encoding='utf-8')
                proc_stale = subprocess.run(
                    [
                        '/bin/bash',
                        '-c',
                        f'{acquire_fn}\n{release_fn}\nacquire_install_lock "$1" && [[ -d "$1" ]] && release_install_lock && [[ ! -d "$1" ]]',
                        '_',
                        str(lock_dir),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(proc_stale.returncode, 0, f'{script_path.name} failed stale lock recovery: {proc_stale.stderr}')


if __name__ == '__main__':
    unittest.main()
