"""A bind mount of a protected subfolder can evade the identity checks on its ancestors."""
from __future__ import annotations

import errno
import fcntl
import hashlib
import json
import os
import re
import secrets
import stat
from pathlib import Path
from typing import NamedTuple

try:
    from .protected import (MESSAGE as PROTECTED_MESSAGE, STATE_FILE, _forms as protected_forms, contains,
                            protected_paths, sources as protected_sources)
    from .scanner import EXCLUDED, account_home, below, within
    from .texts import of, say
except ImportError:
    from protected import (MESSAGE as PROTECTED_MESSAGE, STATE_FILE, _forms as protected_forms, contains,
                           protected_paths, sources as protected_sources)
    from scanner import EXCLUDED, account_home, below, within
    from texts import of, say

EDITABLE = frozenset({'.md', '.markdown', '.mdc'})
JSON_NAMES = frozenset({'settings.json', 'settings.local.json', '.mcp.json', 'mcp.json', 'hooks.json',
                        'mcp_config.json', 'permissions.json', 'sandbox.json'})
MAX_BYTES = 256 * 1024
RESERVED_NAMES = frozenset({STATE_FILE.casefold()})
BOM = b'\xef\xbb\xbf'
DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC
READ = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
TEMPORARY = os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC
NOT_FILES = frozenset({'directory', 'symlink', 'unresolved'})
SHA256 = re.compile(r'[0-9a-f]{64}')
KEPT_MODE = 0o2777
LOCK_WAIT = 5.0
LOCK_RETRY = 0.05
LOCK_RETRY_MAX = 0.25
NO_ATTRIBUTES = frozenset({errno.ENOTSUP, errno.EOPNOTSUPP})

STATUS = {'edit-not-granted': 403, 'protected': 403, 'app-state': 403, 'conflict': 409, 'missing': 409,
          'folder-changed': 409, 'unconfirmed': 409, 'too-large': 413}
NO_FOLDER_LOCK = frozenset({errno.ENOLCK, errno.EOPNOTSUPP, errno.ENOTSUP, errno.EBADF, errno.EINVAL})
NO_LOCK = say('The file system of this folder does not allow reserving it (flock), and without that two saves could '
              'overlap; editing is not available here. Nothing was saved.')
BUSY = say('The folder of the document is reserved (flock) by another program or by another save. Try again. Nothing was saved.')
LANDING_UNCONFIRMED = say('The file was replaced, but it could not be confirmed that the file now in the place of the document '
                          'is the one of this save. Read the file again and check the content before saving again.')
PROTECTED_TRADE = say('The protection applies to you here in the app too. Taking off the list the entry that protects this project '
                      'allows editing, and also creation and state of any program in that path.')
WIDE = say('Editing cannot be turned on in the system root, the home folder or a folder above it: it would reach '
           'the documents and agent settings of every project. Open the project folder and turn editing on there.')
CHANGED = say('The folder at this path is not the same as when editing was turned on in it. If this is the right project, '
              'turn editing on again.')
NOW_LISTED = say('Editing was turned on in this folder when it was an open project. It is now read as a folder outside '
                 'the projects, which needs its own permission: turn editing on again.')
NOW_OPENED = say('Editing was turned on in this folder when it was read as a folder outside the projects. It is now an '
                 'open project, which needs its own permission: turn editing on again.')
MESSAGES = {
    'edit-not-granted': say('Editing is not on in the open project that contains this file.'),
    'not-in-workspace': say('This path is not a file of the current scan of this project. Rescan the projects.'),
    'app-state': say('Files of the app state are not editable.'),
    'protected': say('{protected} Editing respects that list too.', protected=PROTECTED_MESSAGE),
    'not-editable-type': say('The app edits only Markdown documents (.md, .markdown and .mdc) and these JSON files: {names}.',
                             names=', '.join(sorted(JSON_NAMES))),
    'not-regular': say('On disk, this path is not a regular file or goes through a symbolic link. Rescan the projects.'),
    'hardlink': say('The file has more than one name (a hard link); saving would split the names.'),
    'other-owner': say('The file belongs to another user.'),
    'other-group': say('The system did not let the app keep the group of the file. Nothing was saved.'),
    'read-only-file': say('The file has no write permission.'),
    'binary': say('The file has a null byte: it looks binary.'),
    'not-utf8': say('The file is not valid UTF-8 text.'),
    'mixed-eol': say('The file mixes line breaks or has a lone carriage return.'),
    'invalid-text': say('The text sent cannot be saved.'),
    'too-large': say('The file, or the new text, is larger than 256 KiB.'),
    'conflict': say('The file changed on disk after it was opened for editing. Nothing was saved.'),
    'missing': say('The file, or a folder of its path, no longer exists on disk.'),
    'folder-changed': say('The folder of the file was moved or replaced during the save. Nothing was saved.'),
    'write-failed': say('Could not save the file. Nothing was saved.'),
    'unconfirmed': say('Could not confirm whether the file was replaced. Read the file again before saving again.'),
}


class Refusal(ValueError):
    def __init__(self, code, message=None):
        self.code, self.status = code, STATUS.get(code, 400)
        super().__init__(message or MESSAGES[code])


class FolderBusy(Refusal):
    def __init__(self):
        super().__init__('write-failed', BUSY)


def _cause(exc):
    return exc.strerror or type(exc).__name__


def _failed(exc, action=None):
    action = action or say('save the file')
    if isinstance(exc, PermissionError):
        return Refusal('write-failed', say('No permission to {action}. Nothing was saved.', action=action))
    return Refusal('write-failed', say('Could not {action} ({cause}). Nothing was saved.', action=action, cause=_cause(exc)))


def _close(fd):
    try:
        os.close(fd)
    except OSError:
        pass


def _available(root):
    try:
        candidate = Path(root)
        return candidate.is_dir() and candidate.resolve(strict=True) == candidate
    except (OSError, RuntimeError):
        return False


def _bases(model):
    return [item['path'] for item in model.get('external') or ()]


def _listed(model, root):
    if not isinstance(root, str):
        return None
    if root in {item['path'] for item in model['roots']}:
        return False
    return True if root in _bases(model) else None


def _target(model, root, path, *, deleting=False):
    if not isinstance(path, str) or not os.path.isabs(path) or '\x00' in path or os.path.normpath(path) != path:
        raise Refusal('not-in-workspace')
    listed = _listed(model, root)
    if listed is None:
        raise Refusal('not-in-workspace', say('The project is not open. Rescan the projects.'))
    relative = below(path, root)
    if relative is None:
        raise Refusal('not-in-workspace')
    owner = root if listed else None
    if not any(node['id'] == path and node['status'] == 'resolved' and node['kind'] not in NOT_FILES
               and node.get('listRoot') == owner for node in model['nodes']):
        raise Refusal('not-in-workspace')
    if any(part in EXCLUDED for part in relative.split('/')):
        raise Refusal('not-in-workspace', say('The file is in a folder this project does not read.'))
    name = os.path.basename(path)
    if name.casefold() in RESERVED_NAMES:
        raise Refusal('app-state', say('A file named {file} is never editable by the app, in any folder.', file=STATE_FILE))
    if (listed or not deleting) and Path(name).suffix.lower() not in EDITABLE and name not in JSON_NAMES:
        raise Refusal('not-editable-type')
    return name


class _Constant(ValueError):
    """NaN, Infinity or -Infinity, which Python reads and JSON does not have."""


def _reject_constant(name):
    raise _Constant(name)


_CONSTANT = re.compile(r'"(?:[^"\\]|\\.)*"|(-?Infinity|NaN)')


def json_error(text):
    try:
        # parse_int=len avoids Python’s digit limit on valid JSON integers.
        json.loads(text, parse_constant=_reject_constant, parse_int=len, parse_float=len)
        return None
    except json.JSONDecodeError as exc:
        at = exc.pos
        # Python 3.13 and later point at a trailing comma, earlier versions at the bracket after it.
        if text[at:at + 1] in ('}', ']'):
            comma = len(text[:at].rstrip(' \t\n\r')) - 1
            if text[comma:comma + 1] == ',':
                at = comma
    except _Constant:
        at = next(match.start(1) for match in _CONSTANT.finditer(text) if match.group(1))
    except RecursionError:
        at = 0
    start = text.rfind('\n', 0, at) + 1
    return text.count('\n', 0, at) + 1, len(text[start:at].encode('utf-16-le')) // 2 + 1


def _check_text(base_sha256, text):
    if not isinstance(base_sha256, str) or not SHA256.fullmatch(base_sha256):
        raise Refusal('invalid-text', say('The base hash sent is invalid.'))
    if not isinstance(text, str) or '\r' in text or '\x00' in text:
        raise Refusal('invalid-text', say('The text sent must be text with \\n line breaks and without a null byte.'))
    try:
        encoded = text.encode('utf-8')
    except UnicodeEncodeError:
        raise Refusal('invalid-text', say('The text sent has a character that does not exist in UTF-8.')) from None
    if len(encoded) > MAX_BYTES:
        raise Refusal('too-large')


def _state_forms(state_dirs):
    forms = set()
    for directory in state_dirs:
        forms.add(Path(os.path.abspath(directory)))
        try:
            forms.add(Path(directory).resolve())
        except (OSError, RuntimeError):
            pass
    return forms


def _unconsultable(form):
    try:
        written = next(((entry, source.name) for source in protected_sources() for entry in source.entries
                        if form in protected_forms(entry)), None)
    except ValueError:
        written = None
    if written is None:
        return Refusal('protected', say('Could not consult the protected entry {entry}. '
                                        'Editing stays refused until it exists again or leaves the list.', entry=form))
    entry, source = written
    if str(entry) == str(form):
        return Refusal('protected', say('Could not consult the protected entry {entry}, from {source}. '
                                        'Editing stays refused until it exists again or leaves the list.', entry=entry, source=source))
    return Refusal('protected', say('Could not consult the protected entry {entry}, from {source}: the form {form}, '
                                    'which the comparison also uses, does not exist or cannot be consulted. Editing stays '
                                    'refused until the entry is fixed or leaves the list.', entry=entry, source=source, form=form))


class PathGuards(NamedTuple):
    protected: frozenset[Path]
    states: set[Path]
    identities: dict[tuple[int, int], str]

    def code_for(self, path):
        if contains(self.protected, path):
            return 'protected'
        if any(within(Path(path), state) for state in self.states):
            return 'app-state'
        return None


def _guarded(target, state_dirs):
    try:
        protected = protected_paths()
    except ValueError as exc:
        raise Refusal('protected', say('{problem} Editing stays refused until the configuration is fixed.', problem=of(exc))) from None
    states = _state_forms(state_dirs)
    guards = PathGuards(protected, states, {})
    code = guards.code_for(target)
    if code:
        raise Refusal(code)
    # A dangling link's missing target has no inode. Its path is still protected.
    dangling = set()
    for entry in protected:
        if os.path.islink(entry):
            try:
                dangling.add(Path(entry).resolve())
            except (OSError, RuntimeError):
                pass
    identities = guards.identities
    for entry in protected:
        try:
            info = os.stat(entry)
        except OSError as first:
            try:
                info = os.lstat(entry)
            except OSError as second:
                if isinstance(first, FileNotFoundError) and isinstance(second, FileNotFoundError) and entry in dangling:
                    continue
                raise _unconsultable(entry) from None
        identities[(info.st_dev, info.st_ino)] = 'protected'
    for state in states:
        try:
            info = os.stat(state)
        except (FileNotFoundError, NotADirectoryError):
            continue
        except OSError:
            raise Refusal('app-state', say('Could not consult the state directory of the app.')) from None
        identities.setdefault((info.st_dev, info.st_ino), 'app-state')
    return guards


def _pin(components, identities):
    try:
        fd = os.open('/', DIRECTORY)
    except OSError:
        raise Refusal('not-regular') from None
    try:
        for part in (None, *components):
            if part is not None:
                child = os.open(part, DIRECTORY, dir_fd=fd)
                fd, previous = child, fd
                os.close(previous)
            info = os.fstat(fd)
            code = identities.get((info.st_dev, info.st_ino))
            if code:
                raise Refusal(code)
    except FileNotFoundError:
        _close(fd)
        raise Refusal('missing') from None
    except PermissionError:
        _close(fd)
        raise Refusal('not-regular', say('No permission to enter a folder of the path of the file.')) from None
    except OSError:
        _close(fd)
        raise Refusal('not-regular') from None
    except BaseException:
        _close(fd)
        raise
    return fd, (info.st_dev, info.st_ino)


def _lock(parent_fd):
    try:
        fcntl.flock(parent_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        raise FolderBusy() from None
    except OSError as exc:
        if exc.errno in NO_FOLDER_LOCK:
            raise Refusal('write-failed', NO_LOCK) from None
        raise _failed(exc, say('reserve the folder of the document')) from None


def _probe_lock(parent_fd):
    try:
        fcntl.flock(parent_fd, fcntl.LOCK_SH | fcntl.LOCK_NB)
    except BlockingIOError:
        return
    except OSError as exc:
        if exc.errno in NO_FOLDER_LOCK:
            raise Refusal('write-failed', NO_LOCK) from None
        return
    try:
        fcntl.flock(parent_fd, fcntl.LOCK_UN)
    except OSError:
        pass


def _attributes(fd):
    try:
        names = os.listxattr(fd)
    except OSError as exc:
        if exc.errno in NO_ATTRIBUTES:
            return {}
        raise
    return {name: os.getxattr(fd, name) for name in names}


def _read(parent_fd, name, identities, attributes=False):
    try:
        fd = os.open(name, READ, dir_fd=parent_fd)
    except FileNotFoundError:
        raise Refusal('missing') from None
    except PermissionError:
        raise Refusal('not-regular', say('No permission to open the file: read permission on it '
                                         'or access to its folder is missing.')) from None
    except OSError:
        raise Refusal('not-regular') from None
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode):
            raise Refusal('not-regular')
        code = identities.get((info.st_dev, info.st_ino))
        if code:
            raise Refusal(code)
        if info.st_nlink != 1:
            raise Refusal('hardlink')
        if info.st_uid != os.geteuid():
            raise Refusal('other-owner')
        if not info.st_mode & stat.S_IWUSR:
            raise Refusal('read-only-file')
        if info.st_size > MAX_BYTES:
            raise Refusal('too-large')
        data = _bytes(fd)
        if attributes:
            try:
                attributes = _attributes(fd)
            except OSError as exc:
                raise _failed(exc, say('read the extended attributes of the file')) from None
    except OSError as exc:
        raise Refusal('not-regular', say('Could not read the file ({cause}).', cause=_cause(exc))) from None
    finally:
        _close(fd)
    if len(data) > MAX_BYTES:
        raise Refusal('too-large')
    return data, info, attributes


def _bytes(fd):
    data = bytearray()
    while len(data) <= MAX_BYTES:
        chunk = os.read(fd, MAX_BYTES + 1 - len(data))
        if not chunk:
            break
        data += chunk
    return bytes(data)


def _describe(data):
    bom = data.startswith(BOM)
    body = data[len(BOM):] if bom else data
    if b'\x00' in body:
        raise Refusal('binary')
    try:
        text = body.decode('utf-8')
    except UnicodeDecodeError:
        raise Refusal('not-utf8') from None
    crlf, lf, cr = text.count('\r\n'), text.count('\n'), text.count('\r')
    if cr and not crlf == lf == cr:
        raise Refusal('mixed-eol')
    return text.replace('\r\n', '\n'), 'crlf' if crlf else 'lf', bom


def _same_file(before, after):
    fields = ('st_dev', 'st_ino', 'st_size', 'st_mtime_ns', 'st_ctime_ns', 'st_mode', 'st_nlink', 'st_uid', 'st_gid')
    return all(getattr(before, field) == getattr(after, field) for field in fields)


def _still_the_same(parent_fd, name, info, digest):
    """Writes through a shared mapping can change bytes without changing mtime or ctime."""
    try:
        fd = os.open(name, READ, dir_fd=parent_fd)
    except FileNotFoundError:
        raise Refusal('missing') from None
    except OSError as exc:
        if exc.errno == errno.ELOOP:
            raise Refusal('conflict') from None
        raise _failed(exc, say('check the file')) from None
    try:
        again = os.fstat(fd)
        if not _same_file(info, again):
            raise Refusal('conflict')
        data = _bytes(fd)
    except OSError as exc:
        raise _failed(exc, say('check the file')) from None
    finally:
        _close(fd)
    if hashlib.sha256(data).hexdigest() != digest:
        raise Refusal('conflict')


def _landed(parent_fd, name, written, digest):
    try:
        fd = os.open(name, READ, dir_fd=parent_fd)
    except OSError:
        return False
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or (info.st_dev, info.st_ino) != written or info.st_nlink != 1:
            return False
        return hashlib.sha256(_bytes(fd)).hexdigest() == digest
    except OSError:
        return False
    finally:
        _close(fd)


def _identity_at(parent_fd, entry):
    try:
        info = os.stat(entry, dir_fd=parent_fd, follow_symlinks=False)
    except OSError:
        return None
    return info.st_dev, info.st_ino


def _synced(fd):
    try:
        os.fsync(fd)
    except OSError:
        return False
    return True


def read_for_edit(model, root, path, state_dirs):
    name = _target(model, root, path)
    identities = _guarded(path, state_dirs).identities
    parent_fd, _ = _pin(Path(path).parts[1:-1], identities)
    try:
        _probe_lock(parent_fd)
        data, _, _ = _read(parent_fd, name, identities)
    finally:
        _close(parent_fd)
    text, eol, bom = _describe(data)
    return {'path': path, 'text': text, 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data), 'eol': eol, 'bom': bom}


def _still_in_place(path, parent_id):
    folder = Path(path).parent
    try:
        by_path = os.stat(folder, follow_symlinks=False)
        moved = (by_path.st_dev, by_path.st_ino) != parent_id or folder.resolve(strict=True) != folder
    except (OSError, RuntimeError):
        moved = True
    if moved:
        raise Refusal('folder-changed')


def deletion(model, root, path, state_dirs, *, preview=False, base_sha256=None):
    name = _target(model, root, path, deleting=True)
    identities = _guarded(path, state_dirs).identities
    parent_fd, parent_id = _pin(Path(path).parts[1:-1], identities)
    try:
        if not preview:
            _lock(parent_fd)
        data, info, _ = _read(parent_fd, name, identities)
        digest = hashlib.sha256(data).hexdigest()
        if preview:
            return {'sha256': digest, 'bytes': len(data)}
        if digest != base_sha256:
            raise Refusal('conflict', say('The file changed on disk. Rescan and review it before deleting.'))
        _still_the_same(parent_fd, name, info, digest)
        _still_in_place(path, parent_id)
        try:
            os.unlink(name, dir_fd=parent_fd)
        except OSError as exc:
            if _identity_at(parent_fd, name) == (info.st_dev, info.st_ino):
                raise Refusal('write-failed', say('Could not delete the file ({cause}).', cause=_cause(exc))) from None
            raise Refusal('unconfirmed', say('Could not confirm the deletion. Rescan before trying again.')) from None
        return {'durable': _synced(parent_fd)}
    finally:
        _close(parent_fd)


def save(model, root, path, base_sha256, text, state_dirs):
    """Only an unconfirmed save may have replaced the file despite a refusal. Reread before retrying."""
    name = _target(model, root, path)
    _check_text(base_sha256, text)
    identities = _guarded(path, state_dirs).identities
    parent_fd, parent_id = _pin(Path(path).parts[1:-1], identities)
    temporary, replaced, pin = None, False, None
    try:
        _lock(parent_fd)
        data, info, attributes = _read(parent_fd, name, identities, attributes=True)
        current, eol, bom = _describe(data)
        previous = hashlib.sha256(data).hexdigest()
        if previous != base_sha256:
            raise Refusal('conflict')
        if text.startswith('﻿') and not current.startswith('﻿'):
            raise Refusal('invalid-text', say('The text sent starts with a BOM (U+FEFF); the text always goes without it, and the '
                                              'BOM of the file is the one on disk.'))
        new = (BOM if bom else b'') + (text.replace('\n', '\r\n') if eol == 'crlf' else text).encode('utf-8')
        if len(new) > MAX_BYTES:
            raise Refusal('too-large')
        if new == data:
            return {'path': path, 'sha256': previous, 'bytes': len(data), 'previousSha256': previous,
                    'unchanged': True, 'durable': _synced(parent_fd)}
        if name in JSON_NAMES and json_error(current) is None:
            error = json_error(text)
            if error is not None:
                raise Refusal('invalid-json', say('The text is not valid JSON: line {line}, column {column}. Nothing was saved.',
                                                  line=str(error[0]), column=str(error[1])))
        candidate = f'.aae-edit-{secrets.token_hex(8)}.tmp'
        try:
            fd = os.open(candidate, TEMPORARY, 0o600, dir_fd=parent_fd)
        except PermissionError:
            raise Refusal('write-failed', say('No write permission in the folder of the document. Nothing was saved.')) from None
        except OSError as exc:
            raise _failed(exc) from None
        temporary = candidate
        written, pin = _fill(fd, new, info, attributes)
        _still_the_same(parent_fd, name, info, previous)
        _still_in_place(path, parent_id)
        digest = hashlib.sha256(new).hexdigest()
        try:
            # Another writer can still change the file between the final check and this atomic rename.
            os.replace(temporary, name, src_dir_fd=parent_fd, dst_dir_fd=parent_fd)
        except OSError as exc:
            if _identity_at(parent_fd, name) == written:
                # A network filesystem can report failure after a successful rename.
                replaced = True
                if not _landed(parent_fd, name, written, digest):
                    raise Refusal('unconfirmed', LANDING_UNCONFIRMED) from None
                return {'path': path, 'sha256': digest, 'bytes': len(new),
                        'previousSha256': previous, 'unchanged': False, 'durable': False}
            if _identity_at(parent_fd, temporary) != written:
                left, temporary = temporary, None
                raise Refusal('unconfirmed', say('Could not confirm whether the file was replaced ({cause}). '
                                                 'Read the file again before saving again. The temporary file of this save '
                                                 'was named {temporary}; if it is still in the folder, it was not deleted.',
                                                 cause=_cause(exc), temporary=left)) from None
            raise _failed(exc) from None
        replaced = True
        landed = _landed(parent_fd, name, written, digest)
        durable = _synced(parent_fd)
        if not landed:
            raise Refusal('unconfirmed', LANDING_UNCONFIRMED)
        return {'path': path, 'sha256': digest, 'bytes': len(new),
                'previousSha256': previous, 'unchanged': False, 'durable': durable}
    except BaseException as exc:
        if temporary is not None and not replaced:
            if pin is not None:  # On NFS, unlinking an open file can leave a .nfs* replacement.
                _close(pin)
                pin = None
            left = _remove(parent_fd, temporary)
            if left and isinstance(exc, Refusal):
                raise Refusal(exc.code, say('{refusal} The temporary file {temporary} was left in the folder of the document, '
                                            'with the new text; it can be deleted.', refusal=of(exc), temporary=left)) from None
        raise
    finally:
        if pin is not None:
            _close(pin)
        _close(parent_fd)


def _remove(parent_fd, temporary):
    try:
        os.unlink(temporary, dir_fd=parent_fd)
    except FileNotFoundError:
        return None
    except OSError:
        return temporary
    return None


def _fill(fd, data, info, attributes):
    """Keep a duplicate descriptor open through verification to prevent immediate inode reuse."""
    mode = stat.S_IMODE(info.st_mode) & KEPT_MODE
    try:
        try:
            view = memoryview(data)
            while view:
                count = os.write(fd, view)
                if not count:
                    raise OSError('nothing written')
                view = view[count:]
        except OSError as exc:
            raise _failed(exc) from None
        try:
            os.fchown(fd, -1, info.st_gid)
        except OSError as exc:
            if exc.errno == errno.EPERM:
                raise Refusal('other-group') from None
            raise _failed(exc) from None
        try:
            current = _attributes(fd)
            # An inherited ACL could give new users access to the replacement.
            for key in current.keys() - attributes.keys():
                os.removexattr(fd, key)
            for key, value in attributes.items():
                if current.get(key) != value:
                    os.setxattr(fd, key, value)
            os.fchmod(fd, mode)
            kept = os.fstat(fd)
            same = stat.S_IMODE(kept.st_mode) == mode and _attributes(fd) == attributes
        except OSError as exc:
            raise _failed(exc, say('keep the mode and the attributes of the file')) from None
        if kept.st_gid != info.st_gid:
            raise Refusal('other-group')
        if not same:
            raise Refusal('write-failed', say('The system did not keep the mode or the extended attributes of the file. Nothing was saved.'))
        try:
            os.fsync(fd)
        except OSError as exc:
            raise _failed(exc) from None
        try:
            pin = os.dup(fd)
        except OSError as exc:
            raise _failed(exc) from None
    except BaseException:
        _close(fd)
        raise
    try:
        os.close(fd)
    except OSError as exc:
        _close(pin)
        raise _failed(exc) from None
    return (kept.st_dev, kept.st_ino), pin


def _identity(path):
    try:
        info = os.stat(path, follow_symlinks=False)
    except OSError:
        return None
    return info.st_dev, info.st_ino


def _too_wide(root, identity):
    paths = {Path('/')}
    for find in (Path.home, account_home):
        try:
            found = find()
        except (RuntimeError, KeyError, OSError):
            continue
        if not found:
            continue
        forms = {Path(os.path.abspath(found))}
        try:
            forms.add(Path(found).resolve())
        except (OSError, RuntimeError):
            pass
        for form in forms:
            paths.add(form)
            paths.update(form.parents)
    if Path(root) in paths:
        return True
    return identity is not None and identity in {_identity(path) for path in paths}


def checked_root(model, root, state_dirs):
    if _listed(model, root) is None or not _available(root):
        raise Refusal('not-in-workspace', say('The project is not open or not available. Rescan the projects.'))
    if _too_wide(root, _identity(root)):
        raise Refusal('edit-not-granted', WIDE)
    guards = _guarded(root, state_dirs)
    fd, identity = _pin(Path(root).parts[1:], guards.identities)
    _close(fd)
    return identity, guards


def check_root(model, root, state_dirs):
    checked_root(model, root, state_dirs)


def grant(model, root, state_dirs):
    try:
        (dev, ino), _ = checked_root(model, root, state_dirs)
    except Refusal as exc:
        if exc.code == 'protected' and str(exc) == MESSAGES['protected']:
            raise Refusal('protected', say('{refusal} {trade}', refusal=of(exc), trade=PROTECTED_TRADE)) from None
        raise
    return {'dev': dev, 'ino': ino, **({'listed': True} if _listed(model, root) else {})}


def _grant_problem(root, record, listed):
    identity = _identity(root)
    if identity is None:
        return say('The folder of this project no longer exists at this path. Rescan the projects.')
    # A grant for a list must never expand to the entire folder when it becomes a project.
    if record.get('listed', False) != listed:
        return NOW_LISTED if listed else NOW_OPENED
    if identity != (record['dev'], record['ino']):
        return CHANGED
    if _too_wide(root, identity):
        return WIDE
    return None


def granting_root(model, editing, path):
    if (not isinstance(path, str) or not os.path.isabs(path) or '\x00' in path or path.startswith('//')
            or os.path.normpath(path) != path):
        raise Refusal('not-in-workspace')
    places = [item['path'] for item in model['roots']] + _bases(model)
    if path in places:
        raise Refusal('not-in-workspace')
    containing = [place for place in places if below(path, place) is not None]
    if not containing:
        raise Refusal('not-in-workspace')
    root = max(containing, key=len)
    listed = bool(_listed(model, root))
    if root not in editing:
        outer = [item for item in containing if item != root and item in editing]
        message = None
        if listed:
            message = say('Editing is not on in {folder}, the folder outside the projects that holds this file.', folder=root)
        elif outer:
            message = say('This file belongs to the open project {root}, which does not have editing on; editing turned on in '
                          '{outer} does not apply to a project opened inside it.', root=root, outer=max(outer, key=len))
        raise Refusal('edit-not-granted', message)
    problem = _grant_problem(root, editing[root], listed)
    if problem:
        raise Refusal('edit-not-granted', problem)
    return root


def honored(model, editing, state_dirs):
    shown = {}
    places = [(item['path'], False) for item in model['roots']] + [(base, True) for base in _bases(model)]
    for root, listed in places:
        record = editing.get(root)
        if record is None or record.get('listed', False) != listed:
            continue
        try:
            identity, _ = checked_root(model, root, state_dirs)
        except Refusal:
            continue
        if identity == (record['dev'], record['ino']):
            shown[root] = {'at': record['at']}
    return shown
