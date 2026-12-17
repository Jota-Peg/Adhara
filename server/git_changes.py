"""Review and commit document changes and file deletions in an open Git project.

The repository's own configuration is data the project controls. Every setting through which Git would start
another program (hooks, filters, fsmonitor, signing, pager) is overridden as command-line configuration, which
wins over every configuration file, and the environment of each run is rebuilt from scratch.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path

try:
    from .editing import EDITABLE, JSON_NAMES, MAX_BYTES, RESERVED_NAMES, Refusal, checked_root
    from .scanner import EXCLUDED, below, open_regular_file
    from .scope import Exclusion
    from .texts import of, say
except ImportError:
    from editing import EDITABLE, JSON_NAMES, MAX_BYTES, RESERVED_NAMES, Refusal, checked_root
    from scanner import EXCLUDED, below, open_regular_file
    from scope import Exclusion
    from texts import of, say

TIMEOUT = 30.0
MAX_FILE_BYTES = 16 * 1024 * 1024
MAX_MESSAGE_BYTES = 64 * 1024
MAX_SELECTION = 10_000
MAX_DETAIL = 300
REVISION = re.compile(r'[0-9a-f]{64}')
ABSENT = '000000'
NOT_FILES = frozenset({'120000', '160000'})
FILE_MODES = frozenset({'100644', '100755'})
OPERATIONS = ('MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply')
STATUS = {'git-stale': 409, 'git-not-listed': 409, 'git-partial': 409, 'git-conflict': 409, 'git-operation': 409,
          'git-detached': 409, 'git-busy': 409, 'git-nothing': 409, 'git-index': 500, 'git-timeout': 504,
          'git-replacement': 409}

HOOK_EVENTS = ('applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit',
               'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge',
               'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update',
               'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate',
               'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist', 'p4-post-changelist', 'p4-pre-submit',
               'post-index-change')
# hook.<event>.enabled covers the hooks named in configuration, which core.hooksPath does not reach.
SAFE_CONFIG = (
    ('core.hooksPath', '/dev/null'),
    ('core.fsmonitor', 'false'),
    ('core.pager', 'cat'),
    ('commit.gpgSign', 'false'),
    ('user.useConfigOnly', 'true'),
    # A bare repository planted inside the project would otherwise be found first, with its own configuration.
    ('safe.bareRepository', 'explicit'),
    ('gc.auto', '0'),
    ('maintenance.auto', 'false'),
    ('color.ui', 'false'),
    ('status.relativePaths', 'false'),
    ('status.renames', 'false'),
    ('submodule.recurse', 'false'),
    ('protocol.allow', 'never'),
    *((f'hook.{event}.enabled', 'false') for event in HOOK_EVENTS),
)
# The temporary index of a commit must not leave split or sparse index files in the repository.
SCRATCH_CONFIG = (('core.splitIndex', 'false'), ('index.sparse', 'false'))
KEPT_VARIABLES = ('PATH', 'HOME', 'XDG_CONFIG_HOME', 'TZ', 'TMPDIR', 'USER', 'LOGNAME')
FIXED_VARIABLES = {
    'LC_ALL': 'C', 'GIT_TERMINAL_PROMPT': '0', 'GIT_OPTIONAL_LOCKS': '0', 'GIT_PAGER': 'cat', 'PAGER': 'cat',
    # An incomplete clone must stay local even if its remote permits a transport.
    'GIT_NO_LAZY_FETCH': '1', 'GIT_ALLOW_PROTOCOL': '',
    'GIT_NO_REPLACE_OBJECTS': '1', 'GIT_LITERAL_PATHSPECS': '1', 'GIT_ADVICE': '0',
    # The trace2 targets of a configuration file could write anywhere; the variables win over them.
    'GIT_TRACE': '0', 'GIT_TRACE2': '0', 'GIT_TRACE2_EVENT': '0', 'GIT_TRACE2_PERF': '0',
}

NOT_OPEN = say('The project is not open or not available. Rescan the projects.')
STALE = say('The changes of this project are no longer the ones listed: a file, the staging area or the current '
            'commit changed. List the changes again. Nothing was committed.')
MESSAGES = {
    'git-replacement': say('A file and a directory would replace each other. Handle this change in Git to avoid '
                           'removing unselected files. Nothing was committed.'),
    'git-missing-blob': say('This version is missing from the local repository. Fetch it in Git to view the changes.'),
    'git-unavailable': say('Git is not installed or is not in the PATH of the app.'),
    'git-not-repository': say('This project is not inside the working tree of a Git repository.'),
    'git-unsafe': say('Git refuses this repository because it belongs to another user (safe.directory).'),
    'git-identity': say('Git has no author for the commit: set user.name and user.email in the Git configuration. '
                        'Nothing was committed.'),
    'git-stale': STALE,
    'git-conflict': say('The repository has files with unresolved conflicts. Resolve them in Git first. '
                        'Nothing was committed.'),
    'git-operation': say('A merge, rebase, cherry-pick or revert is in progress in this repository. Finish it in Git '
                         'first. Nothing was committed.'),
    'git-detached': say('The repository is not on a branch (detached HEAD). Switch to a branch in Git first. '
                        'Nothing was committed.'),
    'git-busy': say('Another Git program is using the staging area of this repository (index.lock). Try again. '
                    'Nothing was committed.'),
    'git-nothing': say('The chosen files have no change to commit. Nothing was committed.'),
}


def _refusal(code, message=None):
    refusal = Refusal(code, message or MESSAGES.get(code) or say('Git could not finish. Nothing was committed.'))
    refusal.status = STATUS.get(code, refusal.status)
    return refusal


def available(root):
    """Says whether a .git entry exists at the root or above it, without running Git."""
    if not isinstance(root, str) or not os.path.isabs(root) or '\x00' in root or '.git' in Path(root).parts:
        return False
    if shutil.which('git') is None:
        return False
    current = os.path.normpath(root)
    while True:
        marker = os.path.join(current, '.git')
        try:
            info = os.lstat(marker)
        except OSError:
            info = None
        if info is not None and stat.S_ISDIR(info.st_mode):
            try:
                return stat.S_ISREG(os.lstat(os.path.join(marker, 'HEAD')).st_mode)
            except OSError:
                return False
        if info is not None and stat.S_ISREG(info.st_mode):
            try:
                with open_regular_file(marker) as stream:
                    return stream.read(8) == b'gitdir: '
            except (OSError, ValueError):
                return False
        if info is not None:
            return False
        parent = os.path.dirname(current)
        if parent == current:
            return False
        current = parent


class _Git:
    def __init__(self, program, cwd):
        self.program, self.cwd, self.config = program, cwd, list(SAFE_CONFIG)

    def environment(self, index=None, extra=()):
        env = {name: os.environ[name] for name in KEPT_VARIABLES if name in os.environ}
        env.update(FIXED_VARIABLES)
        config = [*self.config, *extra]
        env['GIT_CONFIG_COUNT'] = str(len(config))
        for number, (key, value) in enumerate(config):
            env[f'GIT_CONFIG_KEY_{number}'] = key
            env[f'GIT_CONFIG_VALUE_{number}'] = value
        if index is not None:
            env['GIT_INDEX_FILE'] = index
        return env

    def run(self, *args, action, data=None, index=None, extra=(), cwd=None, codes=(0,)):
        try:
            done = subprocess.run([self.program, '--no-pager', *args], cwd=cwd or self.cwd,
                                  env=self.environment(index, extra), input=data,
                                  stdin=subprocess.DEVNULL if data is None else None,
                                  capture_output=True, timeout=TIMEOUT, check=False)
        except subprocess.TimeoutExpired:
            raise _refusal('git-timeout', say('Git took more than {seconds} seconds to {action} and was stopped. '
                                              'Nothing was committed.', seconds=str(int(TIMEOUT)), action=action)) from None
        except OSError as exc:
            raise _refusal('git-failed', say('Git could not {action}: {detail}', action=action,
                                             detail=exc.strerror or type(exc).__name__)) from None
        if done.returncode not in codes:
            raise _failure(done.stderr, action)
        return done.returncode, done.stdout


def _detail(stderr):
    text = stderr.decode('utf-8', 'replace')
    for line in text.splitlines():
        line = ''.join(character for character in line if character.isprintable()).strip()
        for prefix in ('fatal: ', 'error: '):
            if line.startswith(prefix):
                line = line[len(prefix):]
        if line:
            return line[:MAX_DETAIL]
    return say('no message')


def _failure(stderr, action):
    text = stderr.decode('utf-8', 'replace').lower()
    if 'dubious ownership' in text:
        return _refusal('git-unsafe')
    if 'not a git repository' in text or 'must be run in a work tree' in text:
        return _refusal('git-not-repository')
    if 'tell me who you are' in text or 'auto-detection is disabled' in text or 'empty ident' in text:
        return _refusal('git-identity')
    return _refusal('git-failed', say('Git could not {action}: {detail}', action=action, detail=_detail(stderr)))


def _lines(output):
    return output.decode('utf-8', 'surrogateescape').split('\n')


def _guarded(path, guards):
    code = guards.code_for(path)
    if code:
        return code
    # A protected folder may be mounted under another name. Check every existing
    # ancestor, including those of a tracked deletion with no file left on disk.
    target = Path(path)
    for part in (*reversed(target.parents), target):
        try:
            info = part.lstat()
        except FileNotFoundError:
            break
        except OSError:
            return 'not-regular'
        if stat.S_ISLNK(info.st_mode):
            return 'not-regular'
        code = guards.identities.get((info.st_dev, info.st_ino))
        if code:
            return code
    return None


def _branch(git):
    code, output = git.run('symbolic-ref', '-q', 'HEAD', action=say('read the current branch'), codes=(0, 1))
    return output.decode('utf-8', 'surrogateescape').strip() if code == 0 else None


def _repository(model, root, state_dirs):
    if not isinstance(root, str) or root not in {item['path'] for item in model['roots']}:
        raise Refusal('not-in-workspace', NOT_OPEN)
    _, guards = checked_root(model, root, state_dirs)
    if '.git' in Path(root).parts or '\n' in root:
        raise _refusal('git-not-repository')
    program = shutil.which('git')
    if program is None:
        raise _refusal('git-unavailable')
    git = _Git(program, root)
    _, output = git.run('rev-parse', '--path-format=absolute', '--show-toplevel', '--absolute-git-dir',
                        '--git-common-dir', '--git-path', 'index', '--show-object-format',
                        action=say('find the repository'))
    found = _lines(output)
    if len(found) < 5:
        raise _refusal('git-not-repository')
    toplevel, gitdir, common, index, algorithm = found[:5]
    # core.worktree can point the working tree anywhere; only one that holds this project counts.
    if (not os.path.isabs(toplevel) or os.path.realpath(toplevel) != toplevel
            or (toplevel != root and below(root, toplevel) is None)):
        raise _refusal('git-not-repository')
    marker = os.path.join(toplevel, '.git')
    if (not os.path.isabs(gitdir) or os.path.realpath(gitdir) != gitdir or os.path.realpath(common) != common
            or os.path.islink(marker) or os.path.islink(index) or index != os.path.join(gitdir, 'index')):
        raise _refusal('git-not-repository')
    if gitdir != marker:
        # A linked worktree must point back to this checkout. A lone gitfile is not proof of ownership.
        try:
            with open_regular_file(os.path.join(gitdir, 'gitdir')) as stream:
                backlink = os.fsdecode(stream.read(4097)).rstrip('\n')
            if os.path.normpath(os.path.join(gitdir, backlink)) != marker:
                raise _refusal('git-not-repository')
        except (OSError, ValueError):
            raise _refusal('git-not-repository') from None
    for place in (gitdir, common, index):
        code = _guarded(place, guards)
        if code:
            raise Refusal(code)
    _, output = git.run('config', '--null', '--name-only', '--get-regexp', r'^(filter|hook)\.',
                        action=say('read the configuration'), codes=(0, 1))
    drivers, hooks = set(), set()
    for name in output.decode('utf-8', 'surrogateescape').split('\0'):
        section, _, rest = name.partition('.')
        driver, _, key = rest.rpartition('.')
        if not driver:
            continue
        if section == 'filter' and key in ('clean', 'smudge', 'process'):
            drivers.add(driver)
        elif section == 'hook' and driver not in HOOK_EVENTS:
            hooks.add(driver)
    for driver in sorted(drivers):
        git.config += [(f'filter.{driver}.clean', ''), (f'filter.{driver}.smudge', ''),
                       (f'filter.{driver}.process', ''), (f'filter.{driver}.required', 'false')]
    for hook in sorted(hooks):
        git.config += [(f'hook.{hook}.event', ''), (f'hook.{hook}.enabled', 'false')]
    branch = _branch(git)
    code, output = git.run('rev-parse', '-q', '--verify', 'HEAD^{commit}', action=say('read the current commit'),
                           codes=(0, 1))
    head = output.decode('ascii', 'replace').strip() if code == 0 else None
    return {'git': git, 'root': root, 'toplevel': toplevel, 'gitdir': gitdir, 'index': index,
            'zero': '0' * (64 if algorithm == 'sha256' else 40), 'branch': branch, 'head': head,
            'drivers': drivers, 'guards': guards}


def deletion_info(model, root, state_dirs, path):
    """Report known recovery options without making deletion depend on Git."""
    result = {}
    if not available(root):
        return result
    try:
        repo = _repository(model, root, state_dirs)
        if not below(path, root) or _guarded(path, repo['guards']):
            return result
        relative = os.path.relpath(path, repo['toplevel'])
        git = repo['git']
        entry = b''
        if repo['head']:
            _, entry = git.run('ls-tree', '-z', repo['head'], '--', relative, cwd=repo['toplevel'],
                               action=say('read the current commit'))
        if not entry:
            result['inLastCommit'] = False
        else:
            meta, _, name = entry.removesuffix(b'\0').partition(b'\t')
            if name == os.fsencode(relative):
                result['inLastCommit'] = meta.split(b' ', 1)[0] in (b'100644', b'100755')
        # Only a staged addition or modification holds a change the user could still commit.
        _, staged = git.run('diff', '--cached', '--name-only', '-z', '--no-renames', '--no-ext-diff',
                            '--no-textconv', '--diff-filter=AM', '--', relative, cwd=repo['toplevel'],
                            action=say('read the changes'))
        if staged == os.fsencode(relative) + b'\0':
            result['staged'] = True
    except (Refusal, OSError, ValueError):
        pass
    return result


def _records(output):
    fields, at = output.split(b'\0'), 0
    while at < len(fields):
        record, at = fields[at], at + 1
        kind = record[:1]
        if kind == b'1':
            parts = record.split(b' ', 8)
            yield 'tracked', parts[1].decode(), [part.decode() for part in parts[3:8]], parts[8]
        elif kind == b'2':
            parts = record.split(b' ', 9)
            at += 1
            yield 'tracked', parts[1].decode(), [part.decode() for part in parts[3:8]], parts[9]
        elif kind == b'u':
            yield 'unmerged', None, None, record.split(b' ', 10)[10]
        elif kind == b'?':
            yield 'untracked', None, None, record[2:]


def _excluder(model, root):
    patterns = [item['pattern'] for item in (model.get('scope') or {}).get('exclude') or ()
                if item.get('root') in (None, root)]
    return Exclusion(patterns) if patterns else None


def _owner(model, path):
    places = [item['path'] for item in model['roots']] + [item['path'] for item in model.get('external') or ()]
    containing = [place for place in places if below(path, place) is not None]
    return max(containing, key=len) if containing else None


def _eligible(repo, model, excluder, path, *, deleted):
    root = repo['root']
    relative = below(path, root)
    if relative is None or _owner(model, path) != root:
        return False
    parts = relative.split('/')
    name = parts[-1]
    if any(part in EXCLUDED for part in parts[:-1]) or name.casefold() in RESERVED_NAMES:
        return False
    # The inspector can delete inventoried project files even when their format has no editor.
    if not deleted and Path(name).suffix.lower() not in EDITABLE and name not in JSON_NAMES:
        return False
    if excluder is not None and any(excluder.leaves('/'.join(parts[:end])) for end in range(1, len(parts))):
        return False
    return _guarded(path, repo['guards']) is None


def _content(path, *, metadata_only=False):
    try:
        with open_regular_file(path) as stream:
            info = os.fstat(stream.fileno())
            if info.st_nlink != 1 or info.st_size > MAX_FILE_BYTES:
                return None
            if metadata_only:
                return None, bool(info.st_mode & stat.S_IXUSR)
            data = stream.read(MAX_FILE_BYTES + 1)
    except (OSError, ValueError):
        return None
    if len(data) > MAX_FILE_BYTES:
        return None
    return data, bool(info.st_mode & stat.S_IXUSR)


def _filtered(repo, paths):
    """Paths whose bytes Git would pass through a configured filter, which never runs here."""
    if not paths or not repo['drivers']:
        return set()
    data = b''.join(os.fsencode(below(path, repo['root'])) + b'\0' for path in paths)
    _, output = repo['git'].run('check-attr', '-z', '--stdin', 'filter', data=data, action=say('read the attributes'))
    fields = output.split(b'\0')
    result = set()
    for at in range(0, len(fields) - 2, 3):
        value = fields[at + 2].decode('utf-8', 'surrogateescape')
        if value in repo['drivers']:
            result.add(os.path.join(repo['root'], os.fsdecode(fields[at])))
    return result


def _entries(repo, model, *, metadata_only):
    git, toplevel = repo['git'], repo['toplevel']
    _, output = git.run('status', '--porcelain=v2', '-z', '--untracked-files=all', '--no-renames',
                        '--ignore-submodules=all', '--', '.', action=say('read the changes'))
    excluder = _excluder(model, repo['root'])
    tracked, untracked, unmerged = {}, set(), False
    # Count each path once, including staged deletions recreated as untracked files.
    # No paths or contents of excluded files leave this scan.
    changed_paths = set()
    for kind, flags, modes, raw in _records(output):
        changed_paths.add(raw)
        try:
            relative = raw.decode('utf-8')
        except UnicodeDecodeError:
            continue
        if kind == 'unmerged':
            unmerged = True
            continue
        if relative.endswith('/') or '\x00' in relative:
            continue
        path = os.path.join(toplevel, relative)
        deleted = kind == 'tracked' and modes[0] in FILE_MODES and modes[2] == ABSENT
        if not _eligible(repo, model, excluder, path, deleted=deleted):
            continue
        if kind == 'untracked':
            untracked.add(path)
        elif not set(modes[:3]) & NOT_FILES:
            tracked[path] = (relative, flags, modes)
    entries, on_disk = [], []
    for path in sorted(set(tracked) | untracked):
        relative, flags, modes = tracked.get(path, (os.path.relpath(path, toplevel), '?.', [ABSENT] * 3 + ['', '']))
        in_head, in_worktree = modes[0] != ABSENT, modes[2] != ABSENT or path in untracked
        # A staged addition deleted from disk still has an index version to review.
        if not in_head and not in_worktree and flags != 'AD':
            continue
        status = 'added' if not in_head else 'deleted' if not in_worktree else 'modified'
        # The staged version differs from the commit and from the disk: a commit of the disk would drop it.
        partial = flags[0] not in '.?' and (flags[1] != '.' or path in untracked)
        digest, executable = None, False
        if in_worktree:
            found = _content(path, metadata_only=metadata_only)
            if found is None:
                continue
            data, executable = found
            if data is not None:
                digest = hashlib.sha256(data).hexdigest()
            on_disk.append(path)
        elif os.path.lexists(path):
            continue
        entries.append({'path': path, 'relative': relative, 'status': status, 'modes': modes,
                        'staged': flags[0] not in '.?', 'partial': partial,
                        'digest': digest, 'executable': executable})
    filtered = _filtered(repo, on_disk)
    entries = [entry for entry in entries if entry['path'] not in filtered]
    return entries, unmerged, len(changed_paths) - len(entries)


def _label(entry):
    return {key: entry[key] for key in ('path', 'status', 'staged', 'partial')}


def status(model, root, state_dirs):
    repo = _repository(model, root, state_dirs)
    entries, _, _ = _entries(repo, model, metadata_only=True)
    return {'files': [_label(entry) for entry in entries]}


def _scan(repo, model):
    entries, unmerged, others = _entries(repo, model, metadata_only=False)
    operation = any(os.path.lexists(os.path.join(repo['gitdir'], name)) for name in OPERATIONS)
    token = json.dumps([repo['toplevel'], repo['root'], repo['branch'], repo['head'], unmerged, operation,
                        [[entry[key] for key in ('relative', 'status', 'staged', 'partial', 'modes', 'digest', 'executable')]
                         for entry in entries]], ensure_ascii=True)
    revision = hashlib.sha256(token.encode('ascii')).hexdigest()
    return entries, unmerged, operation, revision, others


def _saved_here(repo, entry, edit):
    # A suggestion must cover the whole change from HEAD to disk, including the file mode.
    modes = entry['modes']
    if (not isinstance(edit, dict) or entry['staged'] or entry['status'] == 'added'
            or modes[2] not in (modes[0], ABSENT) or 'after' not in edit or edit['after'] != entry['digest']):
        return False
    data = _review_blob(repo['git'], modes[3], optional=True)
    return data is not None and hashlib.sha256(data).hexdigest() == edit.get('before')


def changes(model, root, state_dirs, recent=None):
    repo = _repository(model, root, state_dirs)
    entries, _, _, revision, others = _scan(repo, model)
    branch = repo['branch'] or ''
    # Bound extra object reads. Hints never change eligibility or the commit itself.
    hints = recent if isinstance(recent, dict) and len(recent) <= 32 else {}
    files = []
    for entry in entries:
        item = _label(entry)
        if entry['path'] in hints and _saved_here(repo, entry, hints[entry['path']]):
            item['suggested'] = True
        files.append(item)
    return {'branch': branch[len('refs/heads/'):] if branch.startswith('refs/heads/') else branch,
            'revision': revision, 'files': files, 'otherChanges': others}


def _review_blob(git, oid, *, optional=False):
    _, size = git.run('cat-file', '--batch-check=%(objectsize)', data=oid.encode('ascii') + b'\n',
                      action=say('read the changes'))
    if size.rstrip().endswith(b' missing'):
        if optional:
            return None
        raise _refusal('git-missing-blob')
    if int(size) > MAX_BYTES:
        return None
    _, data = git.run('cat-file', 'blob', oid, action=say('read the changes'))
    return data


def preview(model, root, state_dirs, revision, path):
    """Compare a reviewed document with its own blobs in HEAD and the index."""
    repo = _repository(model, root, state_dirs)
    entries, _, _, current, _ = _scan(repo, model)
    entry = next((item for item in entries if item['path'] == path), None)
    if revision != current or not entry:
        raise _refusal('git-stale')
    versions = {'before': b'', 'after': b''}
    git = repo['git']
    for i, key in enumerate(('before', 'staged')):
        if key == 'staged' and not entry['staged']:
            continue
        if entry['modes'][i] == ABSENT:
            versions[key] = b''
            continue
        versions[key] = _review_blob(git, entry['modes'][3 + i])
        if versions[key] is None:
            return {'unavailable': True}
    if entry['digest'] is not None:
        found = _content(path)
        if found is None or hashlib.sha256(found[0]).hexdigest() != entry['digest']:
            raise _refusal('git-stale')
        versions['after'] = found[0]
    if any(len(data) > MAX_BYTES or b'\x00' in data for data in versions.values()):
        return {'unavailable': True}
    try:
        return {key: data.decode('utf-8') for key, data in versions.items()}
    except UnicodeDecodeError:
        return {'unavailable': True}


def _message(message):
    if not isinstance(message, str) or '\x00' in message:
        raise _refusal('git-message', say('The commit message must be text without a null byte.'))
    lines = [line.rstrip() for line in message.replace('\r\n', '\n').replace('\r', '\n').split('\n')]
    while lines and not lines[0]:
        lines.pop(0)
    while lines and not lines[-1]:
        lines.pop()
    if not lines:
        raise _refusal('git-message', say('Write a commit message.'))
    try:
        data = ('\n'.join(lines) + '\n').encode('utf-8')
    except UnicodeEncodeError:
        raise _refusal('git-message', say('The commit message must be text without a null byte.')) from None
    if len(data) > MAX_MESSAGE_BYTES:
        raise _refusal('git-message', say('The commit message is longer than 64 KiB.'))
    return data, lines[0]


def _selection(paths):
    if not isinstance(paths, (list, tuple)) or not paths:
        raise _refusal('git-selection', say('Choose at least one file to commit.'))
    if len(paths) > MAX_SELECTION:
        raise _refusal('git-selection', say('Too many files were chosen for one commit.'))
    chosen = []
    for path in paths:
        if (not isinstance(path, str) or '\x00' in path or not os.path.isabs(path) or path.startswith('//')
                or os.path.normpath(path) != path):
            raise _refusal('git-selection', say('The selection must be a list of absolute paths.'))
        if path not in chosen:
            chosen.append(path)
    return chosen


def _lock(repo):
    lock = repo['index'] + '.lock'
    try:
        fd = os.open(lock, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, 0o666)
    except FileExistsError:
        raise _refusal('git-busy') from None
    except OSError as exc:
        raise _refusal('git-failed', say('Git could not {action}: {detail}', action=say('reserve the staging area'),
                                         detail=exc.strerror or type(exc).__name__)) from None
    info = os.fstat(fd)
    os.close(fd)
    return lock, (info.st_dev, info.st_ino)


def _unlock(lock, identity):
    try:
        info = os.lstat(lock)
        if (info.st_dev, info.st_ino) == identity:
            os.unlink(lock)
    except OSError:
        pass


def _file_mode(entry, executable, file_mode):
    if file_mode:
        return '100755' if executable else '100644'
    known = [mode for mode in entry['modes'][1::-1] if mode in FILE_MODES]
    return known[0] if known else '100644'


def _check_replacements(repo, chosen):
    """update-index would silently remove conflicting parent or child paths from either index."""
    additions = {os.fsencode(entry['relative']) for entry in chosen if entry['status'] == 'added'}
    if not additions:
        return
    parents = {directory for path in additions for directory in _ancestors(path)}
    head = repo['head']
    _, files = repo['git'].run('ls-files', '--cached', '-z', '--full-name',
                               *((f'--with-tree={head}',) if head else ()), '--', '.',
                               action=say('read the staging area'))
    for path in files.split(b'\0'):
        if path in parents or any(parent in additions for parent in _ancestors(path)):
            raise _refusal('git-replacement')


def _ancestors(path):
    while b'/' in path:
        path = path.rsplit(b'/', 1)[0]
        yield path


def _blobs(repo, chosen):
    _, output = repo['git'].run('config', '--type=bool', '--get', 'core.fileMode', action=say('read the configuration'),
                                codes=(0, 1))
    file_mode, lines = output.strip() != b'false', []
    for entry in chosen:
        if entry['digest'] is None:
            if os.path.lexists(entry['path']):
                raise _refusal('git-stale')
            lines.append(f"0 {repo['zero']}\t{entry['relative']}")
            continue
        found = _content(entry['path'])
        if found is None or found[1] != entry['executable'] or hashlib.sha256(found[0]).hexdigest() != entry['digest']:
            raise _refusal('git-stale')
        _, output = repo['git'].run('hash-object', '-w', '--stdin', '--path', below(entry['path'], repo['root']),
                                    data=found[0], action=say('store the files'))
        oid = output.decode('ascii', 'replace').strip()
        lines.append(f"{_file_mode(entry, found[1], file_mode)} {oid}\t{entry['relative']}")
    return b''.join(os.fsencode(line) + b'\0' for line in lines)


def _tree(repo, lines):
    git = repo['git']
    with tempfile.TemporaryDirectory(prefix='aae-git-') as folder:
        index = os.path.join(folder, 'index')
        if repo['head']:
            git.run('read-tree', repo['head'], index=index, extra=SCRATCH_CONFIG, action=say('build the commit'))
        git.run('update-index', '-z', '--index-info', data=lines, index=index, extra=SCRATCH_CONFIG,
                cwd=repo['toplevel'], action=say('build the commit'))
        _, output = git.run('write-tree', index=index, extra=SCRATCH_CONFIG, action=say('build the commit'))
    return output.decode('ascii', 'replace').strip()


def _update_index(repo, lines):
    """Writes the committed entries into the real index while this process holds index.lock."""
    index = repo['index']
    temporary = os.path.join(os.path.dirname(index), f'index.aae-{secrets.token_hex(8)}')
    try:
        try:
            source = os.open(index, os.O_RDONLY | os.O_NOFOLLOW | os.O_CLOEXEC)
        except FileNotFoundError:
            source = None
        if source is not None:
            try:
                mode = stat.S_IMODE(os.fstat(source).st_mode)
                target = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW | os.O_CLOEXEC, mode)
                try:
                    while True:
                        chunk = os.read(source, 1 << 20)
                        if not chunk:
                            break
                        view = memoryview(chunk)
                        while view:
                            view = view[os.write(target, view):]
                    os.fsync(target)
                finally:
                    os.close(target)
            finally:
                os.close(source)
        repo['git'].run('update-index', '-z', '--index-info', data=lines, index=temporary, cwd=repo['toplevel'],
                        action=say('update the staging area'))
        os.replace(temporary, index)
    finally:
        for leftover in (temporary, temporary + '.lock'):
            try:
                os.unlink(leftover)
            except OSError:
                pass


def commit(model, root, state_dirs, revision, paths, message):
    data, subject = _message(message)
    chosen_paths = _selection(paths)
    if not isinstance(revision, str) or not REVISION.fullmatch(revision):
        raise _refusal('git-stale')
    repo = _repository(model, root, state_dirs)
    if not (repo['branch'] or '').startswith('refs/heads/'):
        raise _refusal('git-detached')
    git = repo['git']
    for variable in ('GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'):
        git.run('var', variable, action=say('read the author of the commit'))
    lock, identity = _lock(repo)
    try:
        # A checkout before index.lock can change the branch without changing the commit or any file.
        if _branch(git) != repo['branch']:
            raise _refusal('git-stale')
        entries, unmerged, operation, current, _ = _scan(repo, model)
        if operation:
            raise _refusal('git-operation')
        _, output = git.run('ls-files', '-u', '-z', action=say('read the changes'))
        if unmerged or output:
            raise _refusal('git-conflict')
        if current != revision:
            raise _refusal('git-stale')
        listed = {entry['path']: entry for entry in entries}
        chosen = []
        for path in chosen_paths:
            entry = listed.get(path)
            if entry is None:
                raise _refusal('git-not-listed', say('{path} is not among the changes of this project that can be '
                                                     'committed. List the changes again.', path=path))
            if entry['partial']:
                raise _refusal('git-partial', say('{path} has staged changes that differ from the file on disk. '
                                                  'Commit or unstage them in Git first. Nothing was committed.', path=path))
            chosen.append(entry)
        _check_replacements(repo, chosen)
        lines = _blobs(repo, chosen)
        tree = _tree(repo, lines)
        head = repo['head']
        if head:
            _, output = git.run('rev-parse', '--verify', f'{head}^{{tree}}', action=say('build the commit'))
            if output.decode('ascii', 'replace').strip() == tree:
                raise _refusal('git-nothing')
        _, output = git.run('commit-tree', tree, *(('-p', head) if head else ()), '--no-gpg-sign', data=data,
                            action=say('build the commit'))
        made = output.decode('ascii', 'replace').strip()
        reflog = ('commit: ' if head else 'commit (initial): ') + subject
        try:
            git.run('update-ref', '-m', reflog, repo['branch'], made, head or '', action=say('move the branch'))
        except Refusal as exc:
            moved = ('but expected', 'already exists', 'cannot lock ref')
            if exc.code == 'git-failed' and any(sign in str(exc) for sign in moved):
                raise _refusal('git-stale') from None
            raise
        try:
            _update_index(repo, lines)
        except (Refusal, OSError) as exc:
            raise _refusal('git-index', say('The commit {hash} was created, but the staging area of the repository '
                                            'could not be updated ({cause}). Run git status before the next commit.',
                                            hash=made, cause=of(exc) if isinstance(exc, Refusal)
                                            else exc.strerror or type(exc).__name__)) from None
        # Describe the exact review that passed under index.lock. No second Git
        # read after moving the branch, and no file contents in the receipt.
        selected = set(chosen_paths)
        remaining = [entry for entry in entries if entry['path'] not in selected]
        receipt = {'hash': made, 'branch': repo['branch'][len('refs/heads/'):],
                   'message': data.decode('utf-8')[:-1],
                   'files': [{'path': entry['path'], 'status': entry['status']}
                             for entry in entries if entry['path'] in selected],
                   'versions': {entry['path']: entry['digest'] for entry in chosen},
                   'remaining': len(remaining)}
        if len(remaining) == 1 and remaining[0]['staged']:
            receipt['remainingStaged'] = os.path.relpath(remaining[0]['path'], root)
        return receipt
    finally:
        _unlock(lock, identity)
