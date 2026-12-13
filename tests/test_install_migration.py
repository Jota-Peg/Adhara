import contextlib
import fcntl
import io
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from scripts import install

REPOSITORY = Path(__file__).resolve().parents[1]


def snapshot(root):
    entries = {}
    for path in sorted(root.rglob('*')):
        info = path.lstat()
        name = str(path.relative_to(root))
        if path.is_symlink():
            entries[name] = ('link', os.readlink(path), info.st_mtime_ns)
        elif path.is_dir():
            entries[name] = ('dir', info.st_mode)
        else:
            entries[name] = ('file', info.st_mode, path.read_bytes(), info.st_mtime_ns)
    return entries


class InstallMigrationTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-install-migration-')
        self.addCleanup(temporary.cleanup)
        base = self.base = Path(temporary.name).resolve()
        self.use_home(base / 'home')
        self.source = base / 'source'
        (self.source / 'dist').mkdir(parents=True)
        (self.source / 'dist/index.html').write_text('<!doctype html><title>Synthetic</title>')
        (self.source / 'scripts').mkdir()
        (self.source / 'public').mkdir()
        (self.source / 'public/icon.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg"/>')
        for name in ('launch.py', 'aae.py'):
            shutil.copy2(REPOSITORY / 'scripts' / name, self.source / 'scripts' / name)
        shutil.copytree(REPOSITORY / 'server', self.source / 'server', ignore=shutil.ignore_patterns('__pycache__'))

    def use_home(self, home):
        self.home = home
        share = self.home / '.local/share'
        self.old, self.new, self.apps, self.bin = share / 'agent-architecture-explorer', share / 'adhara', share / 'applications', self.home / '.local/bin'
        self.old_launcher, self.old_desktop = self.bin / 'agent-architecture-explorer', self.apps / 'agent-architecture-explorer.desktop'

    def legacy_install(self, folder=True):
        if folder:
            state = self.old / 'state'
            (state / 'browser/Default').mkdir(parents=True)
            (state / 'browser/Default/Preferences').write_bytes(b'{"synthetic": "profile \xc3\xa9"}')
            (state / 'references').mkdir()
            (state / 'references/0a1b.json.gz').write_bytes(bytes(range(256)))
            (state / 'workspace.json').write_text('{"roots": ["/synthetic/project"]}')
            (state / 'protected-paths.txt').write_text('# synthetic\n/synthetic/private\n')
            (state / 'protected-paths.txt').chmod(0o600)
            (state / 'server.log').write_text('Agent Architecture Explorer: http://127.0.0.1:47831\n')
            (state / 'browser/SingletonLock').symlink_to('synthetic-host-1234')
            (state / 'profile').symlink_to('browser/Default', target_is_directory=True)
            for name in ('dist', 'server'):
                (self.old / name).mkdir()
            (self.old / 'dist/index.html').write_text('<title>1.0.0</title>')
            (self.old / 'server/main.py').write_text('# 1.0.0\n')
            for name in ('launch.py', 'aae.py', 'icon.svg'):
                (self.old / name).write_text('1.0.0')
        self.bin.mkdir(parents=True, exist_ok=True)
        self.apps.mkdir(parents=True, exist_ok=True)
        self.old_launcher.write_text(f"#!/bin/sh\nexec /usr/bin/python3 '{self.old / 'launch.py'}' \"$@\"\n")
        self.old_launcher.chmod(0o755)
        (self.bin / 'aae').write_text(f"#!/bin/sh\nexec /usr/bin/python3 -B '{self.old / 'aae.py'}' \"$@\"\n")
        self.old_desktop.write_text(f'[Desktop Entry]\nName=Agent Architecture Explorer\nExec="{self.old_launcher}"\n'
                                    f'Icon={self.old / "icon.svg"}\nStartupWMClass=agent-architecture-explorer\n')

    def write_server_json(self, pid):
        (self.old / 'state/server.json').write_text(f'{{"port": 47831, "pid": {pid}}}')

    def dead_pid(self):
        process = subprocess.Popen([sys.executable, '-c', 'pass'])
        process.wait()
        return process.pid

    def sleeping_server(self):
        process = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)', str(self.old / 'server/main.py'),
                                    '--port', '47831', '--state-dir', str(self.old / 'state')])
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        self.sleeper = process
        return process.pid

    def install(self):
        output = io.StringIO()
        with patch.multiple(install, SOURCE=self.source, DEST=self.new, LEGACY_DEST=self.old, APPLICATIONS=self.apps, BIN=self.bin), \
                patch.object(install.shutil, 'which', return_value=None), contextlib.redirect_stdout(output):
            install.main([])
        return output.getvalue()

    def refused(self, *phrases):
        before = snapshot(self.home)
        with self.assertRaises(SystemExit) as caught:
            self.install()
        message = str(caught.exception.code)
        for phrase in ('Nothing was changed', *phrases):
            self.assertIn(phrase, message)
        self.assertEqual(snapshot(self.home), before)
        return message

    def assert_compat(self, only=True):
        self.assertTrue(self.old.is_dir())
        self.assertFalse(self.old.is_symlink())
        if only:
            self.assertEqual(os.listdir(self.old), ['state'])
        self.assertEqual(os.readlink(self.old / 'state'), '../adhara/state')
        self.assertTrue(os.path.samefile(self.old / 'state', self.new / 'state'))

    def reinstall_1_0_0(self):
        self.legacy_install(folder=False)
        (self.old / 'server').mkdir()
        (self.old / 'server/main.py').write_text('# 1.0.0\n')
        for name in ('launch.py', 'aae.py', 'icon.svg'):
            (self.old / name).write_text('1.0.0')

    def assert_new_installation(self):
        self.assertTrue((self.new / 'dist/index.html').is_file())
        self.assertTrue((self.new / 'server/main.py').is_file())
        launcher = self.bin / 'adhara'
        self.assertTrue(os.access(launcher, os.X_OK))
        self.assertIn(str(self.new / 'launch.py'), launcher.read_text())
        self.assertIn(str(self.new / 'aae.py'), (self.bin / 'aae').read_text())
        desktop = (self.apps / 'adhara.desktop').read_text()
        for line in ('Name=Adhara', f'Exec="{launcher}"', f'Icon={self.new / "icon.svg"}', 'StartupWMClass=adhara'):
            self.assertIn(line + '\n', desktop)

    def test_the_old_folder_is_moved_with_every_byte_of_its_state(self):
        self.legacy_install()
        self.write_server_json(self.dead_pid())
        before, inode = snapshot(self.old / 'state'), self.old.stat().st_ino
        output = self.install()
        self.assertEqual(snapshot(self.new / 'state'), before)
        self.assertEqual(self.new.stat().st_ino, inode)
        self.assertIn('protected-paths.txt', before)
        self.assertIn(f'Moved {self.old} to {self.new}', output)
        self.assert_compat()
        self.assertFalse(os.path.lexists(self.old_launcher))
        self.assertFalse(os.path.lexists(self.old_desktop))
        self.assert_new_installation()
        self.assertEqual((self.new / 'dist/index.html').read_text(), '<!doctype html><title>Synthetic</title>')

    def test_a_stale_server_json_does_not_stop_the_move(self):
        self.legacy_install()
        for content in (f'{{"port": 47831, "pid": {self.dead_pid()}}}', '{"port": 47831, "pid": "x"}', 'not json'):
            with self.subTest(content=content):
                (self.old / 'state/server.json').write_text(content)
                self.install()
                self.assertTrue((self.new / 'state/server.json').is_file())
                self.assert_compat()
                (self.old / 'state').unlink()
                self.old.rmdir()
                os.rename(self.new, self.old)

    def test_a_running_server_of_1_0_0_stops_the_install_with_nothing_changed(self):
        self.legacy_install()
        pid = self.sleeping_server()
        for recorded in (True, False):
            with self.subTest(recorded=recorded):
                if recorded:
                    self.write_server_json(pid)
                else:
                    (self.old / 'state/server.json').unlink()
                before = snapshot(self.home)
                with self.assertRaises(SystemExit) as caught:
                    self.install()
                self.assertIn(f'PID {pid}', str(caught.exception.code))
                self.assertIn(f'kill {pid}', str(caught.exception.code))
                self.assertIn('Nothing was changed', str(caught.exception.code))
                self.assertEqual(snapshot(self.home), before)

    def test_a_failed_move_changes_nothing_and_copies_nothing(self):
        self.legacy_install()
        before = snapshot(self.home)
        with patch.object(install.os, 'rename', side_effect=OSError(18, 'Invalid cross-device link')), \
                self.assertRaises(SystemExit) as caught:
            self.install()
        self.assertIn('Nothing was changed', str(caught.exception.code))
        self.assertEqual(snapshot(self.home), before)

    def test_a_launcher_or_menu_entry_not_written_by_1_0_0_is_kept(self):
        self.legacy_install()
        self.old_launcher.write_text('#!/bin/sh\necho mine\n')
        self.old_desktop.unlink()
        mine = self.home / 'mine.desktop'
        mine.write_text(f'[Desktop Entry]\nIcon={self.old / "icon.svg"}\n')
        self.old_desktop.symlink_to(mine)
        launcher, desktop = snapshot(self.bin)['agent-architecture-explorer'], snapshot(self.apps)['agent-architecture-explorer.desktop']
        self.install()
        self.assert_compat()
        self.assertEqual(snapshot(self.bin)['agent-architecture-explorer'], launcher)
        self.assertEqual(snapshot(self.apps)['agent-architecture-explorer.desktop'], desktop)
        self.assert_new_installation()

    def test_the_old_launcher_is_removed_when_the_old_folder_is_already_gone(self):
        self.legacy_install(folder=False)
        self.install()
        self.assertFalse(os.path.lexists(self.old_launcher))
        self.assertFalse(os.path.lexists(self.old_desktop))
        self.assert_new_installation()

    def test_with_both_folders_nothing_is_moved_or_merged(self):
        self.legacy_install()
        (self.new / 'state').mkdir(parents=True)
        (self.new / 'state/workspace.json').write_text('{"roots": []}')
        old, new_state = snapshot(self.old), snapshot(self.new / 'state')
        entries = snapshot(self.bin)['agent-architecture-explorer'], snapshot(self.apps)['agent-architecture-explorer.desktop']
        output = self.install()
        self.assertEqual(snapshot(self.old), old)
        self.assertEqual(snapshot(self.new / 'state'), new_state)
        self.assertEqual((snapshot(self.bin)['agent-architecture-explorer'], snapshot(self.apps)['agent-architecture-explorer.desktop']), entries)
        notes = [line for line in output.splitlines() if line.startswith('Left in place')]
        self.assertEqual(len(notes), 1, output)
        self.assertIn(str(self.old), notes[0])
        self.assertIn('protected-paths.txt still counts', notes[0])
        self.assertNotIn('Delete', output)
        self.assertFalse(self.old.is_symlink())
        self.assert_new_installation()
        (self.old / 'state/protected-paths.txt').unlink()
        self.assertNotIn('protected-paths.txt', self.install())

    def test_with_both_folders_a_running_server_of_1_0_0_stops_the_install(self):
        self.legacy_install()
        (self.new / 'state').mkdir(parents=True)
        pid = self.sleeping_server()
        self.refused(f'PID {pid}')

    def test_code_of_1_0_0_reaches_the_moved_state_through_the_link(self):
        self.legacy_install()
        self.install()
        state = snapshot(self.new / 'state')
        self.assertEqual((self.old / 'state/protected-paths.txt').read_bytes(), (self.new / 'state/protected-paths.txt').read_bytes())
        self.assertEqual(snapshot(self.old / 'state'), state)
        dist = self.home / '1.0.0-dist'
        dist.mkdir()
        (dist / 'index.html').write_text('<title>1.0.0 again</title>')
        install.replace_tree(dist, self.old / 'dist')
        self.assertEqual((self.old / 'dist/index.html').read_text(), '<title>1.0.0 again</title>')
        self.assertEqual((self.new / 'dist/index.html').read_text(), '<!doctype html><title>Synthetic</title>')
        self.assertEqual(snapshot(self.new / 'state'), state)
        self.assert_compat(only=False)

    def test_removing_the_old_folder_whole_leaves_the_new_state(self):
        self.legacy_install()
        self.install()
        self.assert_compat()
        state = snapshot(self.new / 'state')
        for command in (['rm', '-r', f'{self.old}/'], ['rm', '-rf', f'{self.old}/'], ['rm', '-r', str(self.old)]):
            with self.subTest(command=command):
                subprocess.run(command, check=True)
                self.assertFalse(os.path.lexists(self.old))
                self.assertEqual(snapshot(self.new / 'state'), state)
                self.old.mkdir()
                (self.old / 'state').symlink_to('../adhara/state')

    def test_a_failure_on_any_copy_leaves_a_launcher_and_a_server_of_one_version(self):
        for failing in ('dist', 'launch.py', 'server', 'aae.py', 'icon.svg'):
            with self.subTest(failing=failing):
                self.use_home(self.base / failing)
                self.legacy_install()
                copy, copy2 = install.replace_tree, install.shutil.copy2

                def tree(source, target, **options):
                    if source.name == failing:
                        raise OSError(28, 'No space left on device')
                    return copy(source, target, **options)

                def file(source, target, **options):
                    if source.name == failing:
                        raise OSError(28, 'No space left on device')
                    return copy2(source, target, **options)

                with patch.object(install, 'replace_tree', side_effect=tree), patch.object(install.shutil, 'copy2', side_effect=file), \
                        self.assertRaises(OSError):
                    self.install()
                launcher = (self.new / 'launch.py').read_text()
                server = (self.new / 'server/main.py').read_text()
                self.assertEqual(launcher == '1.0.0', server == '# 1.0.0\n', (launcher[:20], server[:20]))

    def test_once_moved_another_install_moves_nothing_and_advises_nothing(self):
        self.legacy_install()
        self.install()
        state = snapshot(self.new / 'state')
        self.reinstall_1_0_0()
        output = self.install()
        for word in ('Moved', 'Left in place', 'Delete', 'rm '):
            self.assertNotIn(word, output)
        self.assertEqual(snapshot(self.new / 'state'), state)
        self.assert_compat(only=False)
        self.assertFalse(os.path.lexists(self.old_launcher))
        self.assertFalse(os.path.lexists(self.old_desktop))
        self.assert_new_installation()

    def test_a_link_at_the_new_name_to_the_old_folder_is_refused_with_nothing_changed(self):
        self.legacy_install()
        self.new.parent.mkdir(parents=True, exist_ok=True)
        self.new.symlink_to('agent-architecture-explorer', target_is_directory=True)
        message = self.refused(f'"rm {self.new}"')
        self.assertNotIn('rm -r', message)
        self.assertNotIn('Delete', message)

    def test_a_new_name_that_is_not_a_folder_is_refused_with_nothing_changed(self):
        self.legacy_install()
        for make in (lambda: self.new.symlink_to(self.home / 'missing'), lambda: self.new.write_text('mine')):
            with self.subTest(make=make):
                make()
                self.refused(f'Could not install into {self.new}')
                self.new.unlink()

    def test_an_old_name_that_is_not_a_folder_is_refused_with_nothing_changed(self):
        self.legacy_install(folder=False)
        self.old.symlink_to(self.home / 'disk/agent-architecture-explorer', target_is_directory=True)
        self.assertIn('does not exist', self.refused(f'Could not reach {self.old}'))
        self.old.unlink()
        self.old.write_text('mine')
        self.refused(f'Could not reach {self.old}')

    def test_once_moved_a_running_server_of_1_0_0_stops_the_install_and_one_of_adhara_does_not(self):
        self.legacy_install()
        self.install()
        self.reinstall_1_0_0()
        pid = self.sleeping_server()
        self.refused(f'PID {pid}', f'kill {pid}')
        self.sleeper.kill()
        self.sleeper.wait()
        adhara = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)', str(self.new / 'server/main.py')])
        self.addCleanup(adhara.wait)
        self.addCleanup(adhara.kill)
        (self.new / 'state/server.json').write_text(f'{{"port": 47831, "pid": {adhara.pid}}}')
        self.assertIn('Installed', self.install())

    def test_a_server_of_the_new_folder_is_not_taken_for_1_0_0_when_the_old_name_is_a_link_to_it(self):
        (self.new / 'state').mkdir(parents=True)
        self.new.parent.joinpath('agent-architecture-explorer').symlink_to('adhara', target_is_directory=True)
        process = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(60)', str(self.new / 'server/main.py')])
        self.addCleanup(process.wait)
        self.addCleanup(process.kill)
        (self.new / 'state/server.json').write_text(f'{{"port": 47831, "pid": {process.pid}}}')
        self.assertIn('Installed', self.install())
        self.assertTrue(self.old.is_symlink())

    def test_the_old_folder_left_after_deleting_the_new_one_leads_to_a_new_install(self):
        self.legacy_install()
        self.install()
        self.reinstall_1_0_0()
        shutil.rmtree(self.new)
        old = snapshot(self.old)
        self.install()
        self.assertEqual(snapshot(self.old), old)
        self.assert_new_installation()
        (self.new / 'state').mkdir()
        self.assert_compat(only=False)

    def test_a_server_holding_the_old_state_stops_the_install(self):
        self.legacy_install()
        lock = self.old / 'state/server.lock'
        lock.touch()
        with lock.open('rb') as held:
            fcntl.flock(held, fcntl.LOCK_EX)
            self.refused('A server is still using', str(self.old / 'state'))
        self.assertIn('Moved', self.install())
        self.assert_compat()

    def test_a_link_that_cannot_be_made_is_reported_and_the_install_goes_on(self):
        self.legacy_install()
        with patch.object(install.os, 'symlink', side_effect=OSError(1, 'Operation not permitted')):
            output = self.install()
        self.assertIn('could not leave a link to it at the old name (Operation not permitted)', output)
        self.assertFalse(os.path.lexists(self.old))
        self.assertTrue((self.new / 'state/protected-paths.txt').is_file())
        self.assert_new_installation()

    def test_a_failure_after_the_move_leaves_a_command_that_opens_the_app(self):
        self.legacy_install()
        copy = install.replace_tree

        def failing(source, target, **options):
            if target.name == 'server':
                raise OSError(13, 'Permission denied')
            return copy(source, target, **options)

        with patch.object(install, 'replace_tree', side_effect=failing), self.assertRaises(OSError):
            self.install()
        self.assertTrue((self.new / 'state/protected-paths.txt').is_file())
        self.assert_compat()
        self.assertIn(str(self.new / 'launch.py'), (self.bin / 'adhara').read_text())
        self.assertIn(str(self.new / 'aae.py'), (self.bin / 'aae').read_text())
        for name in ('launch.py', 'aae.py', 'server/main.py'):
            self.assertEqual((self.new / name).read_text(), '1.0.0' if name != 'server/main.py' else '# 1.0.0\n')
        self.assertTrue(os.path.lexists(self.old_launcher))
        self.install()
        self.assertFalse(os.path.lexists(self.old_launcher))
        self.assert_new_installation()


if __name__ == '__main__':
    unittest.main()
