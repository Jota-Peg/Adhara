import errno
import fcntl
import json
import os
import re
import secrets
import stat
import sys
import tempfile
import threading
import time
import unicodedata
from pathlib import Path

from creation_texts import DEFAULT_LANGUAGE, LANGUAGES, TEXTS
from scanner import DIRECTORY_FLAGS, LIST_TEXT, MAX_ROOTS, ReaderError, extract, kind as file_kind, open_regular_file, opened_only, pinned_directory, scan, within
import context as sessions
import delta as readings
import editing
import expected as marks
import git_changes
from project_marks import BIDI
from protected import MESSAGE as PROTECTED_MESSAGE, contains, default_state_dir, is_protected, legacy_state_dir, protected_paths
from texts import is_text, of, plural, restored, say, unwire, wire

TYPES = {'agent', 'memory', 'tool', 'policy', 'workflow', 'document'}
ENTRIES_OMITTED_SHOWN = 20
REFUSALS = 'referenceRefusals'
EDITING = 'editing'
CONTEXT_CACHE = 32
DELETE_REVIEW_LIMIT = 32
DELETE_REVIEW_SECONDS = 600
_ALL_ROOTS = object()


def _inside(path, root):
    return path == root or path.startswith(root if root.endswith('/') else root + '/')


def interface_stats(stats):
    omitted = stats['inventory'].get('entriesOmitted')
    if not omitted or len(omitted['paths']) <= ENTRIES_OMITTED_SHOWN:
        return stats
    inventory = {**stats['inventory'], 'entriesOmitted': {**omitted, 'paths': omitted['paths'][:ENTRIES_OMITTED_SHOWN]}}
    return {**stats, 'inventory': inventory}


def state_problem(directory, exc):
    reason = (say('the directory does not exist') if exc.errno == errno.ENOENT
              else readings._cause(exc) if exc.errno else say('write failure'))
    return say('Could not write to the state directory of the app ({directory}): {reason}.', directory=directory, reason=reason)


def _refusals(value):
    if not isinstance(value, dict):
        return {}
    return {root: {'reason': item['reason'], 'file': item['file'], **({'phrase': item['phrase']} if unwire(item.get('phrase')) is not None else {})}
            for root, item in value.items()
            if isinstance(root, str) and isinstance(item, dict) and isinstance(item.get('reason'), str)
            and len(item['reason']) <= 2000 and isinstance(item.get('file'), str) and readings.HEX64.fullmatch(item['file'])}


def _grants(value):
    if value is None:
        return {}, 0
    if not isinstance(value, dict):
        return {}, 1
    valid = {}
    for root, item in value.items():
        if (isinstance(root, str) and '\x00' not in root and os.path.isabs(root) and os.path.normpath(root) == root
                and isinstance(item, dict) and isinstance(item.get('at'), str) and len(item['at']) <= 64
                and all(type(item.get(field)) is int and item[field] >= 0 for field in ('dev', 'ino'))
                and item.get('listed', True) is True):
            valid[root] = {'at': item['at'], 'dev': item['dev'], 'ino': item['ino'], **({'listed': True} if 'listed' in item else {})}
    return valid, len(value) - len(valid)


def _grants_message(dropped):
    return plural(dropped, 'An invalid editing permission in the saved state was ignored.',
                  '{count} invalid editing permissions in the saved state were ignored.')


class StateWriteError(OSError):
    def __init__(self, directory, cause):
        super().__init__(cause.errno, cause.strerror)
        self.message = state_problem(directory, cause)


SERVER_LOCK = 'server.lock'


class ContentRefused(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def guard_state(state_dir):
    if is_protected(state_dir):
        raise ValueError(say('The app state cannot be kept here. {reason}', reason=PROTECTED_MESSAGE))


def keep_private(directory):
    try:
        fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC)
        try:
            status = os.fstat(fd)
            if status.st_uid == os.getuid() and stat.S_IMODE(status.st_mode) & 0o077:
                os.fchmod(fd, 0o700)
        finally:
            os.close(fd)
    except OSError as exc:
        print(f'aae: state folder left with its permissions: {type(exc).__name__} [Errno {exc.errno}]', file=sys.stderr, flush=True)


def hold_state(state_dir):
    directory = Path(state_dir).expanduser().resolve()
    guard_state(directory)
    directory.mkdir(parents=True, exist_ok=True)
    keep_private(directory)
    fd = os.open(directory / SERVER_LOCK, os.O_RDWR | os.O_CREAT | os.O_CLOEXEC, 0o600)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        os.close(fd)
        return None
    return fd


class Workspace:
    def __init__(self, state_dir):
        self.state_dir = Path(state_dir).expanduser().resolve()
        self._guard_state()
        self.state_dir.mkdir(parents=True, exist_ok=True)
        self.lock = threading.RLock()
        self._delete_permits = {}
        # Session only. Never put Git messages or selections in saved state or scans.
        self._git_receipts = {}
        self.state_file = self.state_dir / 'workspace.json'
        self.restore_errors = []
        try:
            state = json.loads(self.state_file.read_text(encoding='utf-8'))
        except OSError:
            state = {}
        except (ValueError, RecursionError):
            self.restore_errors.append(say('Could not parse the saved state.'))
            state = {}
        if not isinstance(state, dict):
            self.restore_errors.append(say('Invalid saved state; no folder was restored.'))
            state = {}
        roots = self._restore_paths(state.get('roots', []))
        saved = self._restore_paths(state.get('savedCases', []))
        notes = state.get('notes', {})
        expected, report = marks.restore(state.get('expected'))
        self.restore_errors.extend(marks.restore_messages(report))
        self.state = {**state, 'roots': roots, 'savedCases': list(dict.fromkeys(saved + roots)),
                      'notes': {key: value for key, value in notes.items() if isinstance(value, str)} if isinstance(notes, dict) else {},
                      'expected': expected}
        refusals = _refusals(state.get(REFUSALS))
        self.state.pop(REFUSALS, None)
        if refusals:
            self.state[REFUSALS] = refusals
        grants, dropped = _grants(state.get(EDITING))
        self.state.pop(EDITING, None)
        if grants:
            self.state[EDITING] = grants
        if dropped:
            self.restore_errors.append(_grants_message(dropped))
        valid, errors = self._available_roots(roots)
        self.restore_errors.extend(errors)
        self.store = readings.ReferenceStore(self.state_dir)
        self.references, self.current, self.delta, self.reference_status = {}, {}, None, {}
        self.model, reading, errors = self._read(valid, starting=True)
        self.restore_errors.extend(errors)
        self.state['roots'] = [root['path'] for root in self.model['roots']]
        self._take(reading)

    def _restore_paths(self, values):
        if not isinstance(values, list):
            self.restore_errors.append(say('Invalid saved list of folders.'))
            return []
        paths = []
        for value in values:
            try:
                path = self._path(value)
            except (OSError, ValueError):
                self.restore_errors.append(say('Invalid saved path ignored.'))
                continue
            if path not in paths:
                paths.append(path)
        return paths

    @staticmethod
    def _path(value, strict=False):
        if not isinstance(value, str) or not value.strip() or '\x00' in value:
            raise ValueError(say('Give a valid folder path.'))
        try:
            path = Path(value).expanduser()
            return str(path.resolve(strict=True)) if strict else os.path.abspath(path)
        except RuntimeError as exc:
            raise ValueError(say('Invalid folder path.')) from exc

    @staticmethod
    def _available(path):
        try:
            candidate = Path(path)
            return candidate.is_dir() and candidate.resolve(strict=True) == candidate
        except (OSError, RuntimeError):
            return False

    def _available_roots(self, roots):
        valid, errors = [], []
        for root in roots:
            if not self._available(root):
                errors.append(say('Folder unavailable: {path}', path=root))
            elif len(valid) >= MAX_ROOTS:
                errors.append(say('Limit of {max} open folders; project kept in the list: {path}', max=MAX_ROOTS, path=root))
            else:
                valid.append(root)
        return valid, errors

    def _guard_state(self):
        guard_state(self.state_dir)

    def save(self, state=None):
        self._guard_state()
        state = self.state if state is None else state
        try:
            fd, temp = tempfile.mkstemp(prefix='.workspace-', dir=self.state_dir)
            try:
                with os.fdopen(fd, 'w', encoding='utf-8') as out:
                    json.dump(state, out, ensure_ascii=False, indent=2)
                os.replace(temp, self.state_file)
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
        except OSError as exc:
            raise StateWriteError(self.state_dir, exc) from exc

    def _scan(self, roots):
        return scan(roots, external=True, state_dirs=self._state_dirs())

    def _read(self, roots, required=None, starting=False):
        def read(paths):
            model = self._scan(paths)
            return model, self._reading(model)

        def left_out(root, exc):
            found = exc if isinstance(exc, ReaderError) else ReaderError(exc)
            print(f'aae: internal-error: {found.kind} in {found.where} (scan of an opened project)', file=sys.stderr, flush=True)
            return say('The scan of {path} failed ({kind}); the project was not opened.', path=root, kind=found.kind)

        try:
            return *read(roots), []
        except Exception as failure:
            if required is not None:
                read([required])
            kept, errors = [], []
            for root in roots:
                try:
                    if root != required:
                        read([root])
                    kept.append(root)
                except Exception as exc:
                    errors.append(left_out(root, exc))
            try:
                if len(kept) == len(roots):
                    raise failure
                return *read(kept), errors
            except Exception as exc:
                if not starting:
                    raise
                return *read([]), errors + [left_out(root, exc) for root in kept]

    def _annotated(self):
        if getattr(self, '_annotation', (None,))[0] is not self.model:
            issues, signals, facts = marks.annotate(opened_only(self.model))
            outside = self.model['stats'].get('external')
            if outside:
                issues = issues + self.model['issues'][outside['project']['issues']:]
            self._annotation = (self.model, issues, signals, facts)
        return self._annotation[1:]

    def context(self, harness_id, folder):
        """Scans replace the entire model, so resolution can safely run outside the lock."""
        key = (harness_id, folder)
        with self.lock:
            model = self.model
            if getattr(self, '_contexts', (None,))[0] is not model:
                self._contexts = (model, {})
            answers = self._contexts[1]
            if key in answers:
                answers[key] = answers.pop(key)
                return answers[key]
        answer = sessions.resolve(model, harness_id, folder)
        with self.lock:
            if self._contexts[0] is model:
                answers[key] = answer
                if len(answers) > CONTEXT_CACHE:
                    del answers[next(iter(answers))]
        return answer

    def snapshot(self):
        issues, signals, _ = self._annotated()
        opened = [root['path'] for root in self.model['roots']]
        repositories = self.model['stats'].get('conventions', {}).get('facts', {}).get('repository', {})
        git_roots = [path for path in opened if repositories.get(path, {}).get('root') and git_changes.available(path)]
        receipts = {path: self._git_receipts[path] for path in git_roots if path in self._git_receipts}
        return {**self.model, 'gitRoots': git_roots, **({'gitReceipts': receipts} if receipts else {}),
                'issues': issues, 'signals': signals, 'stats': interface_stats(self.model['stats']),
                'notes': self.state.get('notes', {}), 'restoreErrors': self.restore_errors,
                'savedCases': [{'path': path, 'name': Path(path).name or path, 'available': self._available(path),
                                'notes': sum(1 for key in self._own_notes(path) if self.state['notes'][key])}
                               for path in self.state['savedCases']],
                'expected': self._expected(opened), 'editing': self._editing(), 'delta': self.delta}

    def _own_notes(self, path):
        others = [case for case in self.state['savedCases'] if case != path]
        return [key for key in self.state.get('notes', {})
                if _inside(key, path) and not any(_inside(key, other) for other in others)]

    def _expected(self, opened):
        stored = self.state.get('expected', {})
        return {root: stored[root] for root in opened if stored.get(root)}

    def _editing(self):
        return editing.honored(self.model, self.state.get(EDITING, {}), self._state_dirs())

    def _state_dirs(self):
        legacy = legacy_state_dir()
        return [self.state_dir, default_state_dir()] + ([legacy] if os.path.isdir(legacy) else [])

    def enable_editing(self, root):
        record = editing.grant(self.model, root, self._state_dirs())
        state = {**self.state, EDITING: {**self.state.get(EDITING, {}), root: {'at': readings.now(), **record}}}
        self.save(state)
        self.state = state
        return {'editing': self._editing()}

    def disable_editing(self, root):
        if not isinstance(root, str):
            raise editing.Refusal('not-in-workspace', say('Give the path of a project.'))
        for key, review in list(self._delete_permits.items()):
            if review['root'] == root:
                del self._delete_permits[key]
        grants = self.state.get(EDITING, {})
        if root in grants:
            state = {key: value for key, value in self.state.items() if key != EDITING}
            rest = {key: value for key, value in grants.items() if key != root}
            if rest:
                state[EDITING] = rest
            self.save(state)
            self.state = state
        return {'editing': self._editing()}

    def edit_read(self, path):
        root = editing.granting_root(self.model, self.state.get(EDITING, {}), path)
        return editing.read_for_edit(self.model, root, path, self._state_dirs())

    def _git_project(self, root, *, write=False):
        if root not in [item['path'] for item in self.model['roots']]:
            raise editing.Refusal('not-in-workspace')
        if write and root not in self._editing():
            raise editing.Refusal('edit-not-granted')

    def git_status(self, root):
        # A slow status must not hold up navigation, editing or an explicit review.
        with self.lock:
            self._git_project(root)
            model, states = self.model, self._state_dirs()
        result = git_changes.status(model, root, states)
        with self.lock:
            if model is not self.model:
                raise editing.Refusal('not-in-workspace')
        return result

    def git_changes(self, root, recent=None):
        self._git_project(root)
        return git_changes.changes(self.model, root, self._state_dirs(), recent)

    def git_preview(self, root, revision, path):
        self._git_project(root)
        return git_changes.preview(self.model, root, self._state_dirs(), revision, path)

    def git_commit(self, root, revision, paths, message):
        self._git_project(root, write=True)
        receipt = git_changes.commit(self.model, root, self._state_dirs(), revision, paths, message)
        self._git_receipts[root] = receipt
        return receipt

    def delete_preview(self, path, once_root=None):
        grants = self.state.get(EDITING, {})
        if once_root is not None:
            grant = editing.grant(self.model, once_root, self._state_dirs())
            grants = {once_root: grant}
        root = editing.granting_root(self.model, grants, path)
        result = editing.deletion(self.model, root, path, self._state_dirs(), preview=True)
        if any(project['path'] == root for project in self.model['roots']):
            result.update(git_changes.deletion_info(self.model, root, self._state_dirs(), path))
        if once_root is not None:
            if len(self._delete_permits) >= DELETE_REVIEW_LIMIT:
                self._delete_permits.pop(next(iter(self._delete_permits)))
            permit = secrets.token_urlsafe(32)
            self._delete_permits[permit] = {
                'root': root, 'grants': grants, 'path': path, 'sha256': result['sha256'],
                'expires': time.monotonic() + DELETE_REVIEW_SECONDS,
            }
            result['permit'] = permit
        return result

    def cancel_delete(self, permit):
        if isinstance(permit, str):
            self._delete_permits.pop(permit, None)
        return {}

    def edit_delete(self, path, base_sha256, permit=None):
        grants = self.state.get(EDITING, {})
        if permit is not None:
            # Consume the approval before checking the disk. A retry needs a new review.
            review = self._delete_permits.pop(permit, None) if isinstance(permit, str) else None
            if (not review or review['path'] != path or review['sha256'] != base_sha256
                    or time.monotonic() >= review['expires']):
                raise editing.Refusal('edit-not-granted')
            grants = review['grants']
        root = editing.granting_root(self.model, grants, path)
        result = editing.deletion(self.model, root, path, self._state_dirs(), base_sha256=base_sha256)
        try:
            updated = self.refresh()
        except Exception as exc:
            # A failed scan cannot undo the unlink. Do not report a failed write or invite a retry.
            raise editing.Refusal('deleted-scan-failed', say('File deleted. Rescan to update the project.')) from exc
        return {**updated, 'deletion': result}

    def edit_save(self, path, base_sha256, text):
        """Call without the workspace lock. Other requests must run between folder lock attempts."""
        deadline = time.monotonic() + editing.LOCK_WAIT
        interval = editing.LOCK_RETRY
        while True:
            with self.lock:
                root = editing.granting_root(self.model, self.state.get(EDITING, {}), path)
                try:
                    return editing.save(self.model, root, path, base_sha256, text, self._state_dirs())
                except editing.FolderBusy:
                    if time.monotonic() >= deadline:
                        raise
            time.sleep(max(0.0, min(interval, deadline - time.monotonic())))
            interval = min(interval * 2, editing.LOCK_RETRY_MAX)

    def _reading(self, model):
        model = opened_only(model)
        current = readings.read(model, readings.now())
        references, fresh = dict(self.references), {}
        for root, compact in current.items():
            if root in references:
                continue
            saved, problem, digest = self.store.load_file(root)
            if saved is not None:
                warnings = [] if saved['reader'] == readings.READER else [{'code': 'reference-reader-changed', 'message': readings.READER_CHANGED}]
                refused = self.state.get(REFUSALS, {}).get(root)
                if refused and refused['file'] == digest:
                    warnings.append({'code': 'reference-update-not-saved', 'message':
                        say('The last update of this saved scan was not written to the state directory of the app ({directory}): '
                            '{reason}. The comparison uses the scan saved before it; this warning leaves when a scan is saved again.',
                            directory=self.state_dir, reason=restored(refused['reason'], refused.get('phrase')))})
                references[root], fresh[root] = saved, {'saved': True, 'warnings': warnings}
                continue
            references[root] = {**compact, 'origin': 'first-reading'}
            fresh[root] = {'saved': None, 'warnings': [{'code': 'reference-ignored', 'message':
                say('Saved scan ignored: {reason}. This scan was saved in its place.', reason=problem)}] if problem else []}
        return references, current, readings.compare(references, current, model), fresh

    def _take(self, reading):
        self._delete_permits.clear()
        self.references, self.current, self.delta, fresh = reading
        self.reference_status.update(fresh)
        self._persist([root for root, status in fresh.items() if status['saved'] is None])

    def _persist(self, roots, update=False):
        store = Path(self.store.directory)
        # Skip persistence when it would write the baseline inside the project being scanned.
        inside = any(within(store, Path(root['path'])) for root in self.model['roots'])
        try:
            self._guard_state()
            blocked = None
        except ValueError as exc:
            blocked = of(exc)
        refusals, back = dict(self.state.get(REFUSALS, {})), {}
        for root in roots:
            problem = (say('the state directory is inside an open folder, where the app does not write')
                       if inside else blocked or self.store.save(root, self.references[root]))
            self.reference_status[root]['saved'] = problem is None
            refusals.pop(root, None)
            if problem is None:
                continue
            earlier, _, digest = self.store.load_file(root) if update else (None, None, None)
            if earlier is not None:
                back[root] = True
                refusals[root] = {'reason': str(problem), 'file': digest, **({'phrase': wire(problem)} if is_text(problem) else {})}
            self.reference_status[root]['warnings'].append({'code': 'reference-not-saved', 'message':
                say('Saved scan not written to the state directory of the app ({directory}): {reason}. '
                    'It holds only until the server restarts.', directory=self.state_dir, reason=problem)})
        kept = self._keep_refusals(refusals, write=update and not inside and blocked is None)
        for root in back:
            warning = self.reference_status[root]['warnings'][-1]
            warning['message'] = (
                say('{warning} Afterwards, the comparison goes back to the scan saved before, with a warning.', warning=warning['message']) if kept else
                say('{warning} Afterwards, the comparison goes back to the scan saved before, without a warning: '
                    'the reason could not be kept in the app state.', warning=warning['message']))
        readings.annotate(self.delta, self.reference_status)

    def _keep_refusals(self, refusals, write):
        if refusals == self.state.get(REFUSALS, {}):
            return True
        state = {key: value for key, value in self.state.items() if key != REFUSALS}
        if refusals:
            state[REFUSALS] = refusals
        if not write:
            self.state = state
            return False
        try:
            self.save(state)
        except (OSError, ValueError):
            return False
        self.state = state
        return True

    def adopt_reference(self, root=_ALL_ROOTS):
        if not self.current:
            raise ValueError(say('Open a folder before saving the scan.'))
        if root is not _ALL_ROOTS and (not isinstance(root, str) or root not in self.current):
            raise ValueError(say('The project is not open or not available. Rescan the projects.'))
        roots = list(self.current) if root is _ALL_ROOTS else [root]
        references = dict(self.references)
        for path in roots:
            references[path] = {**self.current[path], 'origin': 'user'}
        self.references, self.delta = references, readings.compare(references, self.current, opened_only(self.model))
        self.reference_status.update({path: {'saved': None, 'warnings': []} for path in roots})
        self._persist(roots, update=True)
        return self.snapshot()

    def _commit(self, model, saved, errors=None, changes=None, reading=None):
        state = {**self.state, 'roots': [r['path'] for r in model['roots']], 'savedCases': saved, **(changes or {})}
        for field in (REFUSALS, EDITING):
            if field in state and not state[field]:
                del state[field]
        if reading is None and model is not self.model:
            reading = self._reading(model)
        self.save(state)
        self.state, self.model = state, model
        for path in self._git_receipts.keys() - set(state['roots']):
            del self._git_receipts[path]
        if reading is not None:
            self._take(reading)
        self.restore_errors = [] if errors is None else errors
        return self.snapshot()

    def open(self, path, replace=False, *, before=None):
        if not isinstance(replace, bool):
            raise ValueError(say('The option to replace the project must be a boolean.'))
        path = self._path(path, strict=True)
        previous, errors = self._available_roots([] if replace else [r['path'] for r in self.model['roots']])
        # Reopen from the close notice in the original position. The anchor is
        # only a hint among active roots, never another path to open or probe.
        roots = list(previous)
        if path not in roots:
            index = roots.index(before) if isinstance(before, str) and before in roots else len(roots)
            roots.insert(index, path)
        model, reading, failed = self._read(roots, required=path)
        saved = list(dict.fromkeys(self.state['savedCases'] + [path]))
        return self._commit(model, saved, errors + failed, reading=reading)

    def close(self, path):
        path = self._path(path)
        roots = [r['path'] for r in self.model['roots'] if r['path'] != path]
        roots, errors = self._available_roots(roots)
        model, reading, failed = self._read(roots)
        return self._commit(model, self.state['savedCases'], errors + failed, reading=reading)

    def forget(self, path, notes=False, close=False):
        if not isinstance(notes, bool):
            raise ValueError(say('The option to erase the notes must be a boolean.'))
        if not isinstance(close, bool):
            raise ValueError(say('The option to close the project must be a boolean.'))
        path = self._path(path)
        opened = [r['path'] for r in self.model['roots']]
        model, errors, reading = self.model, None, None
        if path in opened:
            if not close:
                raise ValueError(say('Close the project before removing it from the saved list.'))
            roots, errors = self._available_roots([root for root in opened if root != path])
            model, reading, failed = self._read(roots)
            errors = errors + failed
        expected = {root: entries for root, entries in self.state.get('expected', {}).items() if root != path}
        changes = {'expected': expected}
        if notes:
            erased = set(self._own_notes(path))
            changes['notes'] = {key: body for key, body in self.state['notes'].items() if key not in erased}
        if path in self.state.get(REFUSALS, {}):
            changes[REFUSALS] = {root: item for root, item in self.state[REFUSALS].items() if root != path}
        linked = {item['path'] for item in model.get('external', ()) if item['role'] in {'memory', 'above'} and item['linkedTo']}
        held = {item['path'] for item in self.model.get('external', ()) if item['role'] in {'memory', 'above'}}
        if any(root != path for root in self.state.get(EDITING, {})):
            try:
                held |= {item['path'] for item in self._scan([path]).get('external', ()) if item['role'] in {'memory', 'above'}}
            except (OSError, ValueError, ReaderError):
                pass
        stale = held - linked
        grants = {root: item for root, item in self.state.get(EDITING, {}).items() if root != path and root not in stale}
        if grants != self.state.get(EDITING, {}):
            changes[EDITING] = grants
        snapshot = self._commit(model, [saved for saved in self.state['savedCases'] if saved != path], errors, changes, reading=reading)
        self.references.pop(path, None)
        self.reference_status.pop(path, None)
        problem = self.store.delete(path)
        if problem is None:
            return snapshot
        self.restore_errors = [say('Project forgotten, but its saved scan was not deleted from the state directory '
                                   'of the app ({directory}: {reason}): {path}', directory=self.state_dir, reason=problem, path=path)]
        return self.snapshot()

    def refresh(self):
        roots, errors = self._available_roots([r['path'] for r in self.model['roots']])
        model, reading, failed = self._read(roots)
        return self._commit(model, self.state['savedCases'], errors + failed, reading=reading)

    def reorder(self, order):
        current = [r['path'] for r in self.model['roots']]
        if not isinstance(order, list) or not all(isinstance(item, str) for item in order):
            raise ValueError(say('Give the ordered list of the paths of the open roots.'))
        for item in order:
            if not item.strip() or '\x00' in item or not os.path.isabs(item):
                raise ValueError(say('Invalid root path (use the absolute path of an open root): {path}', path=repr(item[:200])))
        if len(set(order)) != len(order):
            raise ValueError(say('The new order repeats a root.'))
        extra = [item for item in order if item not in current]
        if extra:
            raise ValueError(say('The new order names a folder that is not open: {path}', path=extra[0]))
        missing = [item for item in current if item not in order]
        if missing:
            raise ValueError(say('The new order leaves out an open root: {path}', path=missing[0]))
        if order == current:
            return self.snapshot()
        roots, errors = self._available_roots(order)
        model, reading, failed = self._read(roots)
        return self._commit(model, self.state['savedCases'], errors + failed, reading=reading)

    def note(self, node, body):
        if node not in {n['id'] for n in opened_only(self.model)['nodes']}:
            raise ValueError(say('File outside the workspace.'))
        if not isinstance(body, str) or len(body) > 20000:
            raise ValueError(say('A note must have up to 20,000 characters.'))
        state = {**self.state, 'notes': {**self.state['notes'], node: body}}
        self.save(state)
        self.state = state
        return {'saved': True}

    def expect(self, root, key, expected=True, reason=''):
        opened = [item['path'] for item in self.model['roots']]
        expected, reason = marks.validate(root, key, expected, reason, opened)
        stored = self.state.get('expected', {})
        entries = dict(stored.get(root, {}))
        if expected:
            facts = self._annotated()[2].get(root, {})
            fact = facts.get(key)
            if fact is None and key not in entries:
                raise ValueError(say('Observation not found in the current scan of this project. Rescan the projects and try again.'))
            if key not in entries and len(entries) >= marks.MAX_PER_ROOT:
                raise ValueError(marks.limit_message(sum(stored_key not in facts for stored_key in entries)))
            described = fact or {field: entries[key][field] for field in ('code', 'path', 'target')}
            entries[key] = {**described, 'reason': reason, 'at': readings.now()}
        elif key in entries:
            del entries[key]
        else:
            return {'expected': self._expected(opened)}
        changed = {**stored, root: entries}
        if not entries:
            del changed[root]
        state = {**self.state, 'expected': changed}
        self.save(state)
        self.state = state
        return {'expected': self._expected(opened)}

    def content(self, node):
        record = next((n for n in self.model['nodes'] if n['id'] == node), None)
        if not record or record['status'] != 'resolved' or record['kind'] == 'directory':
            raise ValueError(say('This item is not an available local file.'))
        path = Path(node)
        listed = record.get('listRoot')
        # External JSON can contain credentials. Only the permission-checked editor may serve it.
        if listed is not None and path.suffix.lower() not in LIST_TEXT:
            raise ContentRefused('external-config', say('Outside the open projects, only the text of Markdown files is shown.'))
        resolved = path.resolve(strict=True)
        places = [listed] if listed is not None else [r['path'] for r in self.model['roots']]
        if resolved != path or not any(within(resolved, Path(place)) for place in places):
            raise ValueError(say('Target changed or outside the workspace. Rescan the folder.'))
        with open_regular_file(path) as stream:
            data = stream.read(1024 * 1024 + 1)
        if b'\x00' in data:
            raise ValueError(say('Binary file. The preview is available for text files.'))
        return {'text': data[:1024 * 1024].decode('utf-8', errors='replace'), 'truncated': len(data) > 1024 * 1024}


VERBS = ('references', 'reads', 'uses', 'governs')
DESCRIPTION_MAX = 200
# These characters can turn a description into a reference or an @ import.
DESCRIPTION_FORBIDDEN = frozenset('`[]<>@')
RESERVED_KINDS = {'entry': say('entry file'), 'skill': 'skill', 'manifest': say('manifest')}
DESCRIPTION_CATEGORIES = ('Cc', 'Zl', 'Zp', 'Cs')


def _description(item, slug, pointer):
    text = item.get('description', '')
    if not isinstance(text, str):
        raise ValueError(say('Description of {name}: it must be text.', name=slug))
    text = text.strip()
    if len(text) > DESCRIPTION_MAX:
        raise ValueError(say('Description of {name}: use up to {max} characters.', name=slug, max=DESCRIPTION_MAX))
    if any(ord(c) in BIDI or unicodedata.category(c) in DESCRIPTION_CATEGORIES for c in text):
        raise ValueError(say('Description of {name}: use a single line, without control characters.', name=slug))
    if any(c in DESCRIPTION_FORBIDDEN for c in text):
        raise ValueError(say('Description of {name}: do not use backticks, brackets, @ or the signs < and >.', name=slug))
    if text and len(list(extract(pointer + text, '.md'))) != 1:
        raise ValueError(say('Description of {name}: do not write a file path; '
                             'to link to another file, create a relation.', name=slug))
    return text


def blueprint(payload):
    if not isinstance(payload, dict):
        raise ValueError(say('JSON object expected.'))
    name = payload.get('name', '')
    if not isinstance(name, str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}', name):
        raise ValueError(say('Folder name: use letters, numbers, hyphen or underscore (up to 80 characters).'))
    language = payload.get('language', DEFAULT_LANGUAGE)
    if not isinstance(language, str) or language not in LANGUAGES:
        raise ValueError(say('Invalid language of the starting text: use "en" or "pt".'))
    texts = TEXTS[language]
    primitives = payload.get('primitives', [])
    relations = payload.get('relationships', [])
    if not isinstance(primitives, list) or not 1 <= len(primitives) <= 40:
        raise ValueError(say('Create 1 to 40 primitive nodes.'))
    objects = []
    seen = set()
    for item in primitives:
        if not isinstance(item, dict):
            raise ValueError(say('Invalid node.'))
        slug, typ = item.get('name', ''), item.get('type', '')
        if (not isinstance(slug, str) or not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,59}', slug) or slug in seen
                or not isinstance(typ, str) or typ not in TYPES):
            raise ValueError(say('Each node needs a unique, simple name and a valid type.'))
        seen.add(slug)
        path = f'{typ}/{slug}.md'
        reserved = RESERVED_KINDS.get(file_kind(Path(path)))
        if reserved:
            raise ValueError(say('Node name {name}: reserved, because the file {name}.md would be read as {kind}.', name=slug, kind=reserved))
        pointer = f'- [{slug}]({path}): '
        objects.append({'name': slug, 'type': typ, 'path': path, 'pointer': pointer,
                        'description': _description(item, slug, pointer)})
    by_name = {o['name']: o for o in objects}
    if not isinstance(relations, list) or len(relations) > 200:
        raise ValueError(say('Use up to 200 relations.'))
    lines = {o['path']: [] for o in objects}
    for rel in relations:
        if not isinstance(rel, dict) or not isinstance(rel.get('source'), str) or not isinstance(rel.get('target'), str) or rel.get('source') not in by_name or rel.get('target') not in by_name:
            raise ValueError(say('Relations must connect existing nodes.'))
        verb = rel.get('type', 'references')
        if not isinstance(verb, str) or verb not in VERBS:
            raise ValueError(say('Invalid relation type.'))
        source, target = by_name[rel['source']], by_name[rel['target']]
        holder, linked = (target, source) if verb == 'governs' else (source, target)
        relative = os.path.relpath(linked['path'], Path(holder['path']).parent)
        lines[holder['path']].append(texts['relation'][verb].replace('{name}', linked['name']).replace('{path}', relative))
    files = {}
    for obj in objects:
        text = texts['node'][obj['type']].replace('{name}', obj['name'])
        if lines[obj['path']]:
            text += '\n' + texts['relations'] + '\n\n' + '\n'.join(lines[obj['path']]) + '\n'
        files[obj['path']] = text
    pointers = '\n'.join(o['pointer'] + (o['description'] or texts['pointer_gap']) for o in objects)
    files['AGENTS.md'] = texts['entry'].replace('{name}', name).replace('{map}', pointers)
    files['CLAUDE.md'] = texts['claude']
    return files


def create_directory(payload):
    files = blueprint(payload)
    parent = Path(Workspace._path(payload.get('parent'), strict=True))
    if not parent.is_dir():
        raise ValueError(say('The parent folder does not exist.'))
    protected = protected_paths()
    destination = parent / payload['name']
    if contains(protected, parent) or contains(protected, destination):
        raise ValueError(PROTECTED_MESSAGE)
    # Reopening a validated path would let a symlink swap redirect the write.
    with pinned_directory(parent) as parent_fd:
        os.mkdir(destination.name, mode=0o700, dir_fd=parent_fd)
        created = os.stat(destination.name, dir_fd=parent_fd, follow_symlinks=False)
        directories = {}
        written = []
        try:
            root_fd = os.open(destination.name, DIRECTORY_FLAGS, dir_fd=parent_fd)
            directories['.'] = root_fd
            opened = os.fstat(root_fd)
            if (opened.st_dev, opened.st_ino) != (created.st_dev, created.st_ino):
                raise ValueError(say('The target changed during creation.'))
            if os.listdir(root_fd):
                raise ValueError(say('The target stopped being empty during creation.'))
            for name, content in files.items():
                relative = Path(name)
                folder = str(relative.parent)
                if folder not in directories:
                    os.mkdir(folder, dir_fd=root_fd)
                    directories[folder] = os.open(folder, DIRECTORY_FLAGS, dir_fd=root_fd)
                descriptor = os.open(relative.name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                                     0o666, dir_fd=directories[folder])
                written.append((directories[folder], relative.name))
                with os.fdopen(descriptor, 'w', encoding='utf-8') as out:
                    out.write(content)
            current = os.stat(destination.name, dir_fd=parent_fd, follow_symlinks=False)
            if (current.st_dev, current.st_ino) != (created.st_dev, created.st_ino):
                raise ValueError(say('The target changed during creation.'))
            for folder, descriptor in directories.items():
                current = os.stat(folder, dir_fd=root_fd, follow_symlinks=False)
                opened = os.fstat(descriptor)
                if (current.st_dev, current.st_ino) != (opened.st_dev, opened.st_ino):
                    raise ValueError(say('The target changed during creation.'))
            current_parent = parent.stat(follow_symlinks=False)
            opened_parent = os.fstat(parent_fd)
            if parent.resolve(strict=True) != parent or (current_parent.st_dev, current_parent.st_ino) != (opened_parent.st_dev, opened_parent.st_ino):
                raise ValueError(say('The parent folder changed during creation.'))
        except Exception:
            # A path can be swapped during rollback. Remove only files created through pinned descriptors.
            for descriptor, name in reversed(written):
                try:
                    os.unlink(name, dir_fd=descriptor)
                except OSError:
                    pass
            for folder in reversed(directories):
                if folder != '.':
                    try:
                        os.rmdir(folder, dir_fd=directories['.'])
                    except OSError:
                        pass
            try:
                current = os.stat(destination.name, dir_fd=parent_fd, follow_symlinks=False)
                if (current.st_dev, current.st_ino) == (created.st_dev, created.st_ino):
                    os.rmdir(destination.name, dir_fd=parent_fd)
            except OSError:
                pass
            raise
        finally:
            for descriptor in directories.values():
                os.close(descriptor)
    return str(destination)
