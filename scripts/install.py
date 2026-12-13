#!/usr/bin/env python3
import argparse
import fcntl
import json
import os
import shlex
import shutil
import subprocess
from pathlib import Path

SOURCE = Path(__file__).resolve().parents[1]
DEST = Path.home() / '.local/share/adhara'
APPLICATIONS = Path.home() / '.local/share/applications'
BIN = Path.home() / '.local/bin'
LEGACY_NAME = 'agent-architecture-explorer'
LEGACY_DEST = Path.home() / '.local/share' / LEGACY_NAME


def replace_tree(source, target, **options):
    staging, previous = target.with_name(target.name + '.new'), target.with_name(target.name + '.old')
    for leftover in (staging, previous):
        shutil.rmtree(leftover, ignore_errors=True)
    shutil.copytree(source, staging, **options)
    if target.exists():
        target.rename(previous)
    staging.rename(target)
    shutil.rmtree(previous, ignore_errors=True)


def legacy_server():
    """Moving state under a live server would leave it writing to the old path."""
    names = {str(LEGACY_DEST / 'server/main.py'), str(LEGACY_DEST.resolve() / 'server/main.py')}
    names -= {str(DEST / 'server/main.py'), str(DEST.resolve() / 'server/main.py')}
    pids = []
    try:
        pids.append(int(json.loads((LEGACY_DEST / 'state/server.json').read_text())['pid']))
    except (OSError, ValueError, KeyError, TypeError):
        pass
    try:
        pids += [int(entry) for entry in os.listdir('/proc') if entry.isdigit()]
    except OSError:
        pass
    for pid in pids:
        try:
            arguments = Path(f'/proc/{pid}/cmdline').read_bytes().decode('utf-8', 'replace').split('\0')
        except OSError:
            continue
        if names.intersection(arguments):
            return pid
    return None


def state_in_use(state):
    try:
        fd = os.open(state / 'server.lock', os.O_RDONLY | os.O_CLOEXEC)
    except FileNotFoundError:
        return False
    except OSError:
        return True
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return True
    finally:
        os.close(fd)
    return False


def written_by_legacy(path):
    if path.is_symlink() or not path.is_file():
        return False
    try:
        with path.open('rb') as file:
            return (str(LEGACY_DEST) + '/').encode() in file.read(65536)
    except OSError:
        return False


def remove_legacy_entries():
    for path in (BIN / LEGACY_NAME, APPLICATIONS / f'{LEGACY_NAME}.desktop'):
        if written_by_legacy(path):
            try:
                path.unlink()
            except OSError as exc:
                print(f'Could not remove {path} ({exc.strerror or exc}); delete it by hand.')


def same_folder(first, second):
    try:
        return os.path.samefile(first, second)
    except OSError:
        return False


def not_a_folder(path):
    if not path.is_symlink():
        return 'it is not a folder'
    target = os.readlink(path)
    if not os.path.exists(path):
        return f'it is a link to {target}, which does not exist (a disk that is not mounted?)'
    return f'it is a link to {target}, which is not a folder'


def migrate():
    state_link = os.path.relpath(DEST / 'state', LEGACY_DEST)
    if DEST.is_symlink() and same_folder(DEST, LEGACY_DEST):
        raise SystemExit(f'{DEST} is a link to {LEGACY_DEST}, the folder of version 1.0.0. Remove the link, which leaves '
                         f'the folder as it is, with "rm {shlex.quote(str(DEST))}", and run the installer again: it then '
                         f'moves the folder to {DEST}. Nothing was changed.')
    migrated = same_folder(LEGACY_DEST / 'state', DEST / 'state')
    if not migrated and os.path.lexists(DEST) and not DEST.is_dir():
        raise SystemExit(f'Could not install into {DEST}: {not_a_folder(DEST)}. Nothing was changed.')
    leftover = (LEGACY_DEST / 'state').is_symlink() and os.readlink(LEGACY_DEST / 'state') == state_link
    if not migrated and leftover and not os.path.exists(LEGACY_DEST / 'state'):
        return True
    if not migrated and os.path.lexists(LEGACY_DEST) and not LEGACY_DEST.is_dir():
        raise SystemExit(f'Could not reach {LEGACY_DEST}, the folder of version 1.0.0: {not_a_folder(LEGACY_DEST)}. '
                         'Nothing was changed.')
    if not os.path.lexists(LEGACY_DEST):
        return True
    pid = legacy_server()
    if pid is not None:
        raise SystemExit(f'The server of version 1.0.0 is still running (PID {pid}, from {LEGACY_DEST}). Close the app '
                         f'window, stop the server with "kill {pid}" and run the installer again. Nothing was changed.')
    if migrated:
        return True
    if os.path.lexists(DEST):
        note = f'Left in place: {LEGACY_DEST}, the folder of version 1.0.0, because {DEST} already exists. Nothing was moved or merged.'
        if os.path.lexists(LEGACY_DEST / 'state/protected-paths.txt'):
            note += ' Its protected-paths.txt still counts while it is there.'
        print(note)
        return False
    if state_in_use(LEGACY_DEST / 'state'):
        raise SystemExit(f'A server is still using {LEGACY_DEST / "state"}, the state of version 1.0.0 (a server of this '
                         'version started from a clone, for example). Stop it and run the installer again. Nothing was changed.')
    try:
        os.rename(LEGACY_DEST, DEST)
    except OSError as exc:
        raise SystemExit(f'Could not move {LEGACY_DEST} to {DEST}: {exc.strerror or exc}. Nothing was changed.') from None
    try:
        os.mkdir(LEGACY_DEST)
        try:
            os.symlink(state_link, LEGACY_DEST / 'state')
        except OSError:
            os.rmdir(LEGACY_DEST)
            raise
    except OSError as exc:
        print(f'Moved {LEGACY_DEST} to {DEST}, with its state, but could not leave a link to it at the old name '
              f'({exc.strerror or exc}): code of version 1.0.0 will not find that state.')
    else:
        print(f'Moved {LEGACY_DEST} to {DEST}, with its state; {LEGACY_DEST} now holds only a link to that state.')
    return True


def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description='Install Adhara, the built app, for the current Linux user under ~/.local/share/adhara, '
                    'with the adhara launcher and the aae command in ~/.local/bin and a menu entry. Run npm run build first. '
                    'Existing app state is preserved; the folder of version 1.0.0 (~/.local/share/agent-architecture-explorer) '
                    'is moved to the new place, with a link to its state left at the old name, unless the new one already exists. '
                    'Takes no arguments.')
    return parser.parse_args(argv)


def main(argv=None):
    parse_args(argv)
    if not (SOURCE / 'dist/index.html').is_file():
        raise SystemExit('Run npm run build before installing.')
    retire = migrate()
    for directory in (DEST, APPLICATIONS, BIN):
        directory.mkdir(parents=True, exist_ok=True)
    launcher = BIN / 'adhara'
    launcher.write_text('#!/bin/sh\nexec /usr/bin/python3 ' + "'" + str(DEST / 'launch.py').replace("'", "'\\''") + "' \"$@\"\n")
    launcher.chmod(0o755)
    cli = BIN / 'aae'
    quoted_cli = "'" + str(DEST / 'aae.py').replace("'", "'\\''") + "'"
    cli.write_text('#!/bin/sh\nexec /usr/bin/python3 -B ' + quoted_cli + ' "$@"\n')
    cli.chmod(0o755)
    desktop = APPLICATIONS / 'adhara.desktop'
    desktop.write_text('[Desktop Entry]\nVersion=1.0\nType=Application\nName=Adhara\nComment=Explore references, memory and files of AI agents\nComment[pt_BR]=Explore referências, memórias e arquivos de agentes de IA\nExec="' + str(launcher) + '"\nIcon=' + str(DEST / 'icon.svg') + '\nTerminal=false\nCategories=Development;\nKeywords=agent;architecture;memory;graph;\nKeywords[pt_BR]=agentes;arquitetura;memória;grafo;\nStartupWMClass=adhara\nStartupNotify=true\n')
    desktop.chmod(0o644)
    replace_tree(SOURCE / 'dist', DEST / 'dist')
    # Stage the matching launcher before replacing the server so a failed copy leaves the old pair intact.
    shutil.copy2(SOURCE / 'scripts/launch.py', DEST / 'launch.py.new')
    replace_tree(SOURCE / 'server', DEST / 'server', ignore=shutil.ignore_patterns('__pycache__'))
    os.replace(DEST / 'launch.py.new', DEST / 'launch.py')
    shutil.copy2(SOURCE / 'scripts/aae.py', DEST / 'aae.py')
    shutil.copy2(SOURCE / 'public/icon.svg', DEST / 'icon.svg')
    if retire:
        remove_legacy_entries()
    if shutil.which('desktop-file-validate'):
        subprocess.run(['desktop-file-validate', str(desktop)], check=True)
    if shutil.which('update-desktop-database'):
        subprocess.run(['update-desktop-database', str(APPLICATIONS)], check=True)
    print(f'Installed: {DEST}\nMenu: {desktop}\nCommand: {launcher}\nCLI: {cli}')


if __name__ == '__main__':
    main()
