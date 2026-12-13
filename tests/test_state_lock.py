import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
from workspace import SERVER_LOCK, hold_state


class StateLockTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-state-lock-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.state = self.base / 'state'
        self.state.mkdir()
        self.static = self.base / 'static'
        self.static.mkdir()
        self.env = {'HOME': str(self.base / 'home'), 'PATH': os.environ.get('PATH', '')}

    def start(self, state=None):
        process = subprocess.Popen([sys.executable, '-I', str(REPO / 'server/main.py'), '--port', '0', '--state-dir', str(state or self.state),
                                    '--static-dir', str(self.static)], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=self.env)
        self.addCleanup(self.stop, process)
        return process

    def stop(self, process):
        if process.poll() is None:
            process.kill()
        process.wait(timeout=10)
        process.stdout.close()
        process.stderr.close()

    def test_a_second_server_on_the_same_state_exits_and_a_killed_one_leaves_no_lock(self):
        first = self.start()
        self.assertIn('http://127.0.0.1:', first.stdout.readline())
        alias = self.base / 'alias'
        alias.symlink_to(self.state, target_is_directory=True)
        for state in (self.state, alias):
            with self.subTest(state=state):
                second = self.start(state)
                self.assertEqual(second.wait(timeout=20), 1)
                self.assertEqual(second.stdout.read(), '')
                self.assertIn(f'Adhara did not start: another server is already using the state folder {self.state}.', second.stderr.read())
        self.assertIsNone(first.poll())
        first.send_signal(signal.SIGKILL)
        first.wait(timeout=10)
        third = self.start()
        self.assertIn('http://127.0.0.1:', third.stdout.readline())

    def test_the_lock_is_not_kept_by_a_child_process(self):
        held = hold_state(self.state)
        self.assertIsNotNone(held)
        self.assertFalse(os.get_inheritable(held))
        child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)'], close_fds=False)
        self.addCleanup(child.wait)
        self.addCleanup(child.kill)
        self.assertIsNone(hold_state(self.state))
        os.close(held)
        again = hold_state(self.state)
        self.assertIsNotNone(again, 'the child kept the lock')
        os.close(again)

    def test_another_folder_is_not_held(self):
        held = hold_state(self.state)
        self.addCleanup(os.close, held)
        other = hold_state(self.base / 'other-state')
        self.assertIsNotNone(other)
        os.close(other)
        self.assertTrue((self.state / SERVER_LOCK).is_file())


if __name__ == '__main__':
    unittest.main()
