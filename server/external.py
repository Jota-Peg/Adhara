from __future__ import annotations

import errno
import json
import os
import re
import shlex
import stat
import sys
from pathlib import Path

try:
    from . import harness, protected, scanner
    from .scope import _pattern, _segment
except ImportError:
    import harness
    import protected
    import scanner
    from scope import _pattern, _segment

ENV_VARS = ('CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_CODE_PROJECT_DIR_NAME')
MANAGED_PATHS = {'claude-managed': '/Library/Application Support/ClaudeCode' if sys.platform == 'darwin' else '/etc/claude-code',
                 'codex-managed': '/etc/codex', 'cursor-managed': '/etc/cursor'}
CEILING = '/'
MAX_FOLDERS = 2000
MAX_ENTRIES = 20000
MAX_STARS = 6
SLUG_UNITS = 200
GITFILE_BYTES = 4096
SETTINGS_BYTES = 1024 * 1024
TOML_BYTES = 256 * 1024
MAX_ITEMS = 50
AGENTS_MD_PLUGINS = ('cc-plugin-agents-md@builtin', 'agents-md@builtin')
MAX_TEXT = 300
MAX_COMMAND = 4000
MAX_PATH = 4096
MAX_FALLBACK = 8
FALLBACK_CHARS = 64
EXTRA_PATTERNS = {'cursor': ('rules/*.mdc',)}
WILDCARD = re.compile(r'[*?\[]')
PROJECT_NAME = re.compile(r'[A-Za-z0-9_-]{1,64}')
URL = re.compile(r'[A-Za-z][A-Za-z0-9+.-]*:')
# Refuse private names even if a future harness rule matches them.
DENIED_NAMES = frozenset({'.claude.json', '.credentials.json', 'auth.json', 'oauth_creds.json', 'google_accounts.json'})
DENIED_SUFFIX = '.jsonl'
DENIED_FOLDERS = {'claude': ('projects', 'plugins', 'todos', 'shell-snapshots', 'file-history', 'sessions'),
                  'codex': ('sessions', 'log', 'memories/rollout_summaries'),
                  'gemini': ('antigravity', 'antigravity-ide', 'antigravity-cli', 'tmp')}
DENIED_KEPT = {'gemini': ('antigravity-cli/settings.json', 'antigravity-cli/skills')}
REASONS = ('relative', 'absent', 'unreadable', 'not-a-folder', 'link', 'other-owner', 'too-wide', 'app-state')


class Refused(ValueError):
    def __init__(self, reason, path):
        self.reason, self.path = reason, path
        super().__init__(f'{reason}: {path}')


def homes():
    found = set()
    for find in (Path.home, scanner.account_home):
        try:
            value = find()
        except (RuntimeError, KeyError, OSError):
            continue
        if value:
            found.add(os.path.realpath(value))
    return found


def wide(folder, found=None):
    found = homes() if found is None else found
    return folder == '/' or any(folder == home or scanner.below(home, folder) is not None for home in found)


def under_home(folder, found=None):
    found = homes() if found is None else found
    return not wide(folder, found) and any(scanner.below(folder, home) is not None for home in found)


def checked_base(path, role='user', state_dirs=()):
    path = os.fspath(path)
    if not os.path.isabs(path):
        raise Refused('relative', path)
    try:
        if role == 'memory' and stat.S_ISLNK(os.lstat(path).st_mode):
            raise Refused('link', path)
        resolved = os.path.realpath(path, strict=True)
        info = os.lstat(resolved)
    except (FileNotFoundError, NotADirectoryError):
        raise Refused('absent', path) from None
    except OSError:
        raise Refused('unreadable', path) from None
    if not stat.S_ISDIR(info.st_mode):
        raise Refused('not-a-folder', path)
    if wide(resolved):
        raise Refused('too-wide', path)
    if role != 'managed' and info.st_uid != os.geteuid():
        raise Refused('other-owner', path)
    for state in (*state_dirs, protected.default_state_dir(), protected.legacy_state_dir()):
        for form in {os.path.abspath(state), os.path.realpath(state)}:
            if resolved == form or scanner.below(resolved, form) is not None:
                raise Refused('app-state', path)
    return resolved


def base_paths(environ=None):
    environ = os.environ if environ is None else environ
    home = str(Path.home())
    paths = {name: (os.path.join(home, '.' + name), False) for name in harness.USER_BASES}
    for name, variable in (('claude', 'CLAUDE_CONFIG_DIR'), ('codex', 'CODEX_HOME')):
        if environ.get(variable):
            paths[name] = (environ[variable], True)
    paths.update((name, (MANAGED_PATHS[name], False)) for name in harness.MANAGED_BASES)
    return paths


def bases(state_dirs=(), environ=None):
    result = {'bases': {}, 'refused': []}
    for name, (path, named) in base_paths(environ).items():
        try:
            result['bases'][name] = checked_base(path, 'managed' if name in harness.MANAGED_BASES else 'user', state_dirs)
        except Refused as refused:
            if refused.reason != 'absent' or named:
                result['refused'].append({'base': name, 'path': path, 'reason': refused.reason})
    return result


def _anchor(base):
    return 'memory' if base == 'memory' else f'managed:{base}' if base in harness.MANAGED_BASES else f'user:{base}'


def base_patterns(base):
    patterns = []
    for table in harness.TABLES.values():
        for rule in table['rules']:
            if rule['anchor'] == _anchor(base):
                patterns += [pattern for pattern in rule['patterns'] if pattern not in patterns]
    return tuple(patterns + [pattern for pattern in EXTRA_PATTERNS.get(base, ()) if pattern not in patterns])


def base_harnesses(base):
    names = [name for name, table in harness.TABLES.items() if any(rule['anchor'] == _anchor(base) for rule in table['rules'])]
    return [name for name in harness.HARNESSES if name in names or name == 'cursor' and base in EXTRA_PATTERNS]


def denied(base, relative, folder=False):
    if any(part in DENIED_NAMES or part.endswith(DENIED_SUFFIX) for part in relative.split('/')):
        return True
    for prefix in DENIED_FOLDERS.get(base, ()):
        if relative == prefix or relative.startswith(prefix + '/'):
            return not any(relative == kept or relative.startswith(kept + '/') or folder and kept.startswith(relative + '/')
                           for kept in DENIED_KEPT.get(base, ()))
    return False


def walk_listed(base, patterns, kind=None, top=False):
    for pattern in patterns:
        _pattern(pattern, 'list')
        if WILDCARD.search(pattern.split('/')[0]) and not top:
            raise ValueError(f'A list pattern starts with a wildcard: {pattern}')
    state = {'base': base, 'kind': kind, 'files': {}, 'listings': {}, 'folders': 0, 'entries': 0, 'truncated': False, 'unreadable': []}
    error = None
    try:
        with scanner.pinned_directory(base) as descriptor:
            for pattern in patterns:
                _visit(descriptor, (), tuple(pattern.split('/')), 0, pattern, state)
    except OSError:
        error = 'unreadable'
    return {'base': base, 'files': [state['files'][key] for key in sorted(state['files'])], 'truncated': state['truncated'],
            'folders': state['folders'], 'entries': state['entries'], 'error': error,
            'unreadable': sorted(os.path.join(base, *parts) for parts in state['unreadable'])}


def _visit(descriptor, parts, segments, stars, pattern, state):
    segment, rest = segments[0], segments[1:]
    if segment == '**':
        if rest:
            _visit(descriptor, parts, rest, stars, pattern, state)
        if stars < MAX_STARS:
            for name, kind in _listing(descriptor, parts, state):
                relative = parts + (name,)
                if kind == 'dir' and not name.startswith('.') and name not in scanner.EXCLUDED and not _denied(state, relative, True):
                    _enter(descriptor, name, relative, segments, stars + 1, pattern, state)
        return
    if not WILDCARD.search(segment):
        relative = parts + (segment,)
        if _denied(state, relative, bool(rest)):
            return
        try:
            info = os.lstat(segment, dir_fd=descriptor)
        except OSError as error:
            _failed(error, parts, state)
            return
        if rest and stat.S_ISDIR(info.st_mode):
            _enter(descriptor, segment, relative, rest, stars, pattern, state)
        elif not rest or stat.S_ISLNK(info.st_mode):
            _record(relative, info, pattern, state)
        return
    match = re.compile(_segment(segment)).fullmatch
    for name, kind in _listing(descriptor, parts, state):
        # Wildcards must skip hidden credentials such as .credentials.json.
        if name.startswith('.') and not segment.startswith('.') or not match(name):
            continue
        relative = parts + (name,)
        if _denied(state, relative, bool(rest)) or kind == 'dir' and (not rest or name in scanner.EXCLUDED):
            continue
        if rest and kind == 'dir':
            _enter(descriptor, name, relative, rest, stars, pattern, state)
        elif not rest or kind == 'link':
            try:
                info = os.lstat(name, dir_fd=descriptor)
            except OSError:
                continue
            _record(relative, info, pattern, state)


def _denied(state, relative, folder):
    return denied(state['kind'], '/'.join(relative), folder)


GONE = frozenset({errno.ENOENT, errno.ELOOP, errno.ENOTDIR})


def _failed(error, parts, state):
    if error.errno not in GONE and parts not in state['unreadable']:
        state['unreadable'].append(parts)


def _enter(descriptor, name, relative, segments, stars, pattern, state):
    try:
        child = os.open(name, scanner.DIRECTORY_FLAGS, dir_fd=descriptor)
    except OSError as error:
        _failed(error, relative, state)
        return
    try:
        _visit(child, relative, segments, stars, pattern, state)
    finally:
        os.close(child)


def _listing(descriptor, parts, state):
    if parts in state['listings']:
        return state['listings'][parts]
    entries = []
    if state['folders'] >= MAX_FOLDERS:
        state['truncated'] = True
    else:
        state['folders'] += 1
        try:
            with os.scandir(descriptor) as listing:
                for entry in listing:
                    if state['entries'] >= MAX_ENTRIES:
                        state['truncated'] = True
                        break
                    state['entries'] += 1
                    kind = 'link' if entry.is_symlink() else 'dir' if entry.is_dir(follow_symlinks=False) else 'other'
                    entries.append((entry.name, kind))
        except OSError as error:
            _failed(error, parts, state)
            entries = []
    entries.sort()
    state['listings'][parts] = entries
    return entries


def _record(relative, info, pattern, state):
    key = '/'.join(relative)
    if stat.S_ISDIR(info.st_mode) or key in state['files']:
        return
    kind = 'file' if stat.S_ISREG(info.st_mode) else 'symlink' if stat.S_ISLNK(info.st_mode) else 'other'
    state['files'][key] = {'path': os.path.join(state['base'], key), 'relative': key, 'pattern': pattern, 'kind': kind,
                           'size': info.st_size if kind == 'file' else None}


def memory_slug(folder):
    slug = ''.join(char if char.isascii() and char.isalnum() else '-' * (2 if ord(char) > 0xFFFF else 1) for char in folder)
    return slug if len(slug) <= SLUG_UNITS else None


def project_name(environ=None):
    environ = os.environ if environ is None else environ
    value = environ.get('CLAUDE_CODE_PROJECT_DIR_NAME')
    return value if value and environ.get('CLAUDE_CONFIG_DIR') and PROJECT_NAME.fullmatch(value) else None


def ancestors(folder):
    ceiling = CEILING if folder == CEILING or scanner.below(folder, CEILING) is not None else '/'
    result, current = [], folder
    while current not in {ceiling, '/'}:
        current = os.path.dirname(current)
        result.append(current)
    return result


def repository(folder, roots=()):
    found = homes()
    for current in (folder, *ancestors(folder)):
        if wide(current, found):
            if current in found and os.path.lexists(os.path.join(current, '.git')):
                return {'root': None, 'main': None, 'worktree': False, 'unknown': ['home-repository']}
            break
        try:
            info = os.lstat(os.path.join(current, '.git'))
        except OSError:
            continue
        if stat.S_ISDIR(info.st_mode):
            return {'root': current, 'main': current, 'worktree': False, 'unknown': []}
        main = _worktree_main(current, found, roots) if stat.S_ISREG(info.st_mode) else None
        return {'root': current, 'main': main, 'worktree': stat.S_ISREG(info.st_mode), 'unknown': [] if main else ['memory-worktree-unverified']}
    return {'root': None, 'main': None, 'worktree': False, 'unknown': []}


def _worktree_main(folder, found, roots=()):
    gitdir = _gitfile(os.path.join(folder, '.git'), folder, 'gitdir: ')
    parts = gitdir.split('/') if gitdir else []
    if len(parts) < 5 or parts[-2] != 'worktrees' or parts[-3] != '.git':
        return None
    main = '/'.join(parts[:-3]) or '/'
    if wide(main, found) or not (under_home(main, found) or any(main == root or scanner.below(main, root) is not None for root in roots)):
        return None
    back = _gitfile(os.path.join(gitdir, 'gitdir'), gitdir, '', owned=True)
    return main if back == os.path.join(folder, '.git') else None


def _gitfile(path, base, prefix, owned=False):
    try:
        with scanner.open_regular_file(path) as stream:
            if owned and os.fstat(stream.fileno()).st_uid != os.geteuid():
                return None
            data = stream.read(GITFILE_BYTES + 1)
    except (OSError, ValueError):
        return None
    try:
        text = data.decode('utf-8').rstrip()
    except UnicodeDecodeError:
        return None
    value = text[len(prefix):] if len(data) <= GITFILE_BYTES and text.startswith(prefix) else ''
    if not value or any(char in value for char in '\n\r\0'):
        return None
    return os.path.normpath(os.path.join(base, value))


def memory(root, claude, settings=None, state_dirs=(), environ=None, repo=None):
    result = {'folder': None, 'source': None, 'slug': None, 'via': None, 'grade': None, 'unknown': []}
    directory = (settings or {}).get('autoMemoryDirectory')
    if isinstance(directory, str):
        result.update(via='setting', grade='documented')
        path = os.path.join(str(Path.home()), directory[2:]) if directory.startswith('~/') else directory
        try:
            result['folder'] = checked_base(path, 'memory', state_dirs)
        except Refused as refused:
            if refused.reason != 'absent':
                result['unknown'].append({'code': 'external-refused', 'paths': [directory], 'detail': {'reason': refused.reason}})
        return result
    if claude is None:
        return result
    repo = repository(root) if repo is None else repo
    if repo['unknown']:
        result['unknown'] += [{'code': code, 'paths': [repo['root'] or root]} for code in repo['unknown']]
        return result
    name = project_name(environ)
    source = repo['main'] or root
    slug = name or memory_slug(source)
    result.update(source=source, slug=slug, via='worktree' if repo['worktree'] else 'slug', grade='inferred' if name else 'observed')
    if slug is None:
        result['unknown'].append({'code': 'memory-slug-hash', 'paths': [source]})
        return result
    reason = _memory_folder(claude, slug)
    if reason == 'present':
        result['folder'] = os.path.join(claude, 'projects', slug, 'memory')
    elif reason == 'slug-only':
        # A project can already have a session directory before its first automatic memory.
        # Show its name on the map without listing it or granting access to its other contents.
        try:
            result['emptySlug'] = checked_base(os.path.join(claude, 'projects', slug), 'memory', state_dirs)
        except Refused:
            pass
    elif reason != 'absent':
        result['unknown'].append({'code': 'external-refused', 'paths': [os.path.join(claude, 'projects', slug, 'memory')],
                                  'detail': {'reason': reason}})
    return result


def _memory_folder(claude, slug):
    try:
        with scanner.pinned_directory(claude) as descriptor:
            opened = []
            try:
                current = descriptor
                for part in ('projects', slug, 'memory'):
                    try:
                        info = os.lstat(part, dir_fd=current)
                    except FileNotFoundError:
                        return 'slug-only' if part == 'memory' else 'absent'
                    if stat.S_ISLNK(info.st_mode):
                        return 'link'
                    if not stat.S_ISDIR(info.st_mode):
                        return 'not-a-folder'
                    if part != 'memory':
                        current = os.open(part, scanner.DIRECTORY_FLAGS, dir_fd=current)
                        opened.append(current)
                return 'present' if info.st_uid == os.geteuid() else 'other-owner'
            finally:
                for item in opened:
                    os.close(item)
    except FileNotFoundError:
        return 'absent'
    except OSError:
        return 'unreadable'


def fallback_names(values):
    names = []
    for value in values if isinstance(values, (list, tuple)) else ():
        if (isinstance(value, str) and 0 < len(value) <= FALLBACK_CHARS and value not in {'.', '..'} and not WILDCARD.search(value)
                and not any(char in value for char in '/\\\0') and not denied(None, value) and value not in names and _listable(value)):
            names.append(value)
    return tuple(names[:MAX_FALLBACK])


def _listable(name):
    try:
        _pattern(name, 'list')
    except ValueError:
        return False
    return True


def above_patterns(in_repository, at_root, fallback=()):
    result = {}
    for name, table in harness.TABLES.items():
        patterns = []
        for rule in table['rules']:
            anchor = rule['anchor']
            if rule['load'] != 'never' and (anchor == 'disk-cwd' or anchor == 'repo-cwd' and in_repository or anchor == 'repo' and at_root):
                patterns += [pattern for pattern in rule['patterns'] if pattern not in patterns]
        if name == 'codex' and in_repository:
            patterns += [pattern for pattern in fallback_names(fallback) if pattern not in patterns]
        if patterns:
            result[name] = tuple(patterns)
    return result


def above_plan(root, repo=None, fallback=()):
    found = homes()
    repo = repository(root) if repo is None else repo
    base = repo['root']
    plan = []
    for folder in reversed(ancestors(root)):
        inside = base is not None and (folder == base or scanner.below(folder, base) is not None)
        plan.append((folder, under_home(folder, found), above_patterns(inside, folder == base, fallback)))
    return plan


def literal(patterns):
    return tuple(pattern for pattern in patterns if not WILDCARD.search(pattern))


def above(root, repo=None, fallback=()):
    result = {'read': [], 'unread': []}
    for folder, read, lists in above_plan(root, repo, fallback):
        patterns = tuple(dict.fromkeys(pattern for items in lists.values() for pattern in items))
        listing = walk_listed(folder, patterns if read else literal(patterns))
        if read and (listing['files'] or listing['truncated']):
            result['read'].append({'folder': folder, 'harness': lists, 'files': listing['files'], 'truncated': listing['truncated']})
        elif not read:
            result['unread'] += [{'path': item['path'], 'kind': item['kind']} for item in listing['files']]
    return result


def _read_capped(path, limit):
    with scanner.open_regular_file(path) as stream:
        data = stream.read(limit + 1)
    return None if len(data) > limit else data


def _short(value, limit=MAX_TEXT):
    return value if isinstance(value, str) and len(value) <= limit else None


def _token(token):
    if len(token) > MAX_TEXT or URL.match(token) or any(char in token for char in '?=&@'):
        return None
    return token


def hook_program(command):
    """Keep only the program and script. Other arguments may contain tokens."""
    lexer = shlex.shlex(command, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    try:
        tokens = list(lexer)
    except ValueError:
        return None, None
    tokens = tokens[:next((index for index, token in enumerate(tokens) if harness.OPERATOR.fullmatch(token)), len(tokens))]
    start = harness.program(tokens)
    if start >= len(tokens):
        return None, None
    name, script = os.path.basename(tokens[start]), None
    if harness.INTERPRETER.fullmatch(name):
        for token in tokens[start + 1:]:
            if harness.inline_code(name, token) or token == '-m':
                break
            if not token.startswith('-') and token.endswith(harness.SCRIPT):
                script = _token(token)
                break
    return _token(tokens[start]), script


def _hook(event, matcher, hook, kind, whole):
    command = hook.get('command') if kind == 'command' else None
    program, script = hook_program(command) if isinstance(command, str) else (None, None)
    found = {'event': _short(event), 'matcher': _short(matcher), 'type': kind, 'program': program, 'script': script}
    if whole and isinstance(command, str) and len(command) <= MAX_COMMAND:
        found['command'] = command
    return found


def _hooks(events, whole=False):
    hooks = []
    for event, groups in events.items() if isinstance(events, dict) else ():
        for group in groups if isinstance(groups, list) else ():
            entries = group.get('hooks') if isinstance(group, dict) else None
            for hook in entries if isinstance(entries, list) else ():
                if not isinstance(hook, dict):
                    continue
                if len(hooks) == MAX_ITEMS:
                    return hooks, True
                hooks.append(_hook(event, group.get('matcher'), hook, _short(hook.get('type')), whole))
    return hooks, False


def _cursor_hooks(events, whole=False):
    hooks = []
    for event, entries in events.items() if isinstance(events, dict) else ():
        for hook in entries if isinstance(entries, list) else ():
            kind = _short(hook.get('type', 'command')) if isinstance(hook, dict) else None
            if kind is None or kind == 'command' and not isinstance(hook.get('command'), str):
                continue
            if len(hooks) == MAX_ITEMS:
                return hooks, True
            hooks.append(_hook(event, hook.get('matcher'), hook, kind, whole))
    return hooks, False


def _names(servers):
    names, off = [], []
    for name, server in servers.items() if isinstance(servers, dict) else ():
        if _short(name) is None or len(names) == MAX_ITEMS:
            continue
        names.append(name)
        if isinstance(server, dict) and server.get('disabled') is True:
            off.append(name)
    return names, off


JSON_FACTS = (('settings', ('/.claude/settings.json', '/.claude/settings.local.json')), ('mcp', ('/.mcp.json', '/.cursor/mcp.json', '/mcp_config.json')),
              ('cursor-hooks', ('/.cursor/hooks.json',)))


def json_kind(path):
    return next((kind for kind, ends in JSON_FACTS if path.endswith(ends)), None)


def json_facts(path, whole=False):
    try:
        data = _read_capped(path, SETTINGS_BYTES)
    except (OSError, ValueError):
        return json_text(path, None, 'unreadable')
    if data is None:
        return json_text(path, None, 'too-large')
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return json_text(path, None, 'unparsed')
    return json_text(path, text, whole=whole)


def json_text(path, text, state='read', whole=False):
    kind = json_kind(path)
    if kind == 'settings':
        return settings_text(text, state, whole)
    if state != 'read':
        return {'state': state, 'facts': {}}
    try:
        value = scanner.printable_json(json.loads(text), text)
    except (ValueError, RecursionError):
        return {'state': 'unparsed', 'facts': {}}
    if not isinstance(value, dict):
        return {'state': 'unparsed', 'facts': {}}
    facts = {}
    if kind == 'mcp':
        names, off = _names(value.get('mcpServers'))
        if names:
            facts['mcp_servers'] = names
        if off:
            facts['mcp_off'] = off
    elif kind == 'cursor-hooks':
        hooks, cut = _cursor_hooks(value.get('hooks'), whole)
        if hooks:
            facts['hooks'] = hooks
        if cut:
            facts['hooksCut'] = True
    return {'state': 'read', 'facts': facts}


def settings_facts(path):
    try:
        data = _read_capped(path, SETTINGS_BYTES)
    except (OSError, ValueError):
        return settings_text(None, 'unreadable')
    if data is None:
        return settings_text(None, 'too-large')
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return settings_text(None, 'unparsed')
    return settings_text(text)


def settings_text(text, state='read', whole=False):
    if state != 'read':
        return {'state': state, 'facts': {}}
    try:
        value = scanner.printable_json(json.loads(text), text)
    except (ValueError, RecursionError):
        return {'state': 'unparsed', 'facts': {}}
    if not isinstance(value, dict):
        return {'state': 'unparsed', 'facts': {}}
    facts = {}
    hooks, cut = _hooks(value.get('hooks'), whole)
    if hooks:
        facts['hooks'] = hooks
    if cut:
        facts['hooksCut'] = True
    for key in ('disableAllHooks', 'enableAllProjectMcpServers'):
        if isinstance(value.get(key), bool):
            facts[key] = value[key]
    for key in ('enabledMcpjsonServers', 'disabledMcpjsonServers'):
        if isinstance(value.get(key), list):
            facts[key] = [name for name in value[key][:MAX_ITEMS] if _short(name) is not None]
    if _short(value.get('outputStyle')) is not None:
        facts['outputStyle'] = value['outputStyle']
    if isinstance(value.get('autoMemoryEnabled'), bool):
        facts['autoMemoryEnabled'] = value['autoMemoryEnabled']
    if _short(value.get('autoMemoryDirectory'), MAX_PATH) and scanner.utf8(value['autoMemoryDirectory']):
        facts['autoMemoryDirectory'] = value['autoMemoryDirectory']
    if isinstance(value.get('claudeMdExcludes'), list):
        facts['claudeMdExcludes'] = [item for item in value['claudeMdExcludes'][:MAX_ITEMS] if _short(item) is not None]
    permissions = value.get('permissions')
    if isinstance(permissions, dict):
        facts['permissions'] = {key: len(permissions[key]) for key in ('allow', 'deny', 'ask') if isinstance(permissions.get(key), list)}
        if _short(permissions.get('defaultMode')) is not None:
            facts['permissions']['defaultMode'] = permissions['defaultMode']
    plugins = value.get('enabledPlugins')
    if isinstance(plugins, dict):
        facts['enabledPlugins'] = [name for name, on in plugins.items() if on is True and _short(name) is not None][:MAX_ITEMS]
    # Keep both plugin IDs when they disagree. Claude Code accepts both and precedence is unknown.
    options = []
    for plugin in AGENTS_MD_PLUGINS:
        option = value.get('pluginConfigs')
        for key in (plugin, 'options', 'instructionFiles'):
            option = option.get(key) if isinstance(option, dict) else None
        if _short(option) is not None and option not in options:
            options.append(option)
    if options:
        facts['instructionFiles'] = options[0] if len(options) == 1 else options
    return {'state': 'read', 'facts': facts}


CODEX_FACTS = {('projects', None, 'trust_level'): 'projects', ('features', 'memories'): 'features.memories',
               ('memories', 'use_memories'): 'memories.use_memories', ('project_doc_max_bytes',): 'project_doc_max_bytes',
               ('project_doc_fallback_filenames',): 'project_doc_fallback_filenames', ('project_root_markers',): 'project_root_markers',
               ('developer_instructions',): 'developer_instructions', ('model_instructions_file',): 'model_instructions_file'}
CODEX_EMPTY = {'projects': {}, 'features.memories': None, 'memories.use_memories': None, 'project_doc_max_bytes': None,
               'project_doc_fallback_filenames': None, 'project_root_markers': None, 'developer_instructions': False,
               'model_instructions_file': False, 'mcp_servers': []}
TOML_BARE = re.compile(r'[A-Za-z0-9_-]+')
TOML_INTEGER = re.compile(r'0x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*|[+-]?(?:0|[1-9](?:_?[0-9])*)')
TOML_OTHER = re.compile(r'[+-]?(?:inf|nan)|\d{4}-\d{2}-\d{2}(?:[Tt ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})?)?'
                        r'|\d{2}:\d{2}:\d{2}(?:\.\d+)?|[+-]?(?:0|[1-9](?:_?[0-9])*)(?:\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?')
TOML_DELIMITER = frozenset(' \t\r\n,]}#')
TOML_ESCAPES = {'b': '\b', 't': '\t', 'n': '\n', 'f': '\f', 'r': '\r', '"': '"', '\\': '\\'}
TOML_DEPTH = 64
TOML_INTEGER_CHARS = 66
TOML_KEY, TOML_TABLE, TOML_ARRAY, TOML_IMPLIED, TOML_DOTTED = 1, 2, 4, 8, 16


class _TomlError(Exception):
    pass


def _matches(key, path):
    return all(part is None or part == item for part, item in zip(key, path))


class _Toml:
    def __init__(self, text):
        self.text, self.at, self.table = text, 0, ()
        # Storing every prefix of a dotted key would take quadratic space.
        self.below, self.marks = {}, [0]
        self.facts = {name: (dict(value) if isinstance(value, dict) else list(value) if isinstance(value, list) else value)
                      for name, value in CODEX_EMPTY.items()}
        self.servers = set()
        self.unknown = set()

    def read(self):
        while self.at < len(self.text):
            self._space()
            char = self._peek()
            if char in {'', '#', '\n', '\r'}:
                self._end()
            elif char == '[':
                self._header()
            else:
                self._pair()

    def _peek(self, size=1):
        return self.text[self.at:self.at + size]

    def _fail(self):
        raise _TomlError(self.at)

    def _space(self):
        while self._peek() in {' ', '\t'}:
            self.at += 1

    def _end(self):
        self._space()
        if self._peek() == '#':
            while self._peek() not in {'', '\n', '\r'}:
                if self._control(self._peek()):
                    self._fail()
                self.at += 1
        if self._peek(2) == '\r\n':
            self.at += 2
        elif self._peek() == '\n':
            self.at += 1
        elif self._peek():
            self._fail()

    @staticmethod
    def _control(char):
        return (char < ' ' and char != '\t') or char == '\x7f'

    def _blank(self):
        broke = False
        while True:
            self._space()
            if self._peek() == '#':
                self._end()
                broke = True
            elif self._peek() in {'\n', '\r'}:
                self._end()
                broke = True
            else:
                return broke

    def _header(self):
        array = self._peek(2) == '[['
        self.at += 2 if array else 1
        path = self._key()
        if self._peek(2 if array else 1) != (']]' if array else ']'):
            self._fail()
        self.at += 2 if array else 1
        self._end()
        marks = self._marks(path)
        if any(mark & TOML_KEY for mark in marks) or marks[-1] & TOML_DOTTED \
                or marks[-1] & ((TOML_TABLE | TOML_IMPLIED) if array else (TOML_ARRAY | TOML_TABLE)):
            self._fail()
        nodes = self._nodes(path)
        for node in nodes[:-1]:
            if not self.marks[node] & TOML_ARRAY:
                self.marks[node] |= TOML_IMPLIED
        if array:
            self.below[(nodes[-2] if len(nodes) > 1 else 0, path[-1])] = len(self.marks)
            self.marks.append(self.marks[nodes[-1]] | TOML_ARRAY)
        else:
            self.marks[nodes[-1]] |= TOML_TABLE
        self.table = path
        if path[0] == 'mcp_servers':
            if len(path) > 1:
                self._server(path[1])
            elif array:
                self.unknown.add('mcp_servers')
            return
        for key, name in CODEX_FACTS.items():
            if _matches(key, path) and (array or len(path) >= len(key)):
                self.unknown.add(name)

    def _key(self):
        parts = []
        while True:
            self._space()
            char = self._peek()
            if char == '"':
                parts.append(self._basic())
            elif char == "'":
                parts.append(self._literal())
            else:
                match = TOML_BARE.match(self.text, self.at)
                if not match:
                    self._fail()
                parts.append(match.group())
                self.at = match.end()
            self._space()
            if self._peek() != '.':
                return tuple(parts)
            if len(parts) >= TOML_DEPTH:
                self._fail()
            self.at += 1

    def _pair(self):
        parts = self._key()
        if self._peek() != '=':
            self._fail()
        self.at += 1
        self._space()
        value = self._value(0)
        self._end()
        path = self.table + parts
        if len(path) > TOML_DEPTH:
            self._fail()
        marks = self._marks(path)
        made = slice(len(self.table), len(path) - 1)
        if marks[-1] or any(mark & TOML_KEY for mark in marks[:-1]) or any(mark & (TOML_TABLE | TOML_ARRAY) for mark in marks[made]):
            self._fail()
        nodes = self._nodes(path)
        self.marks[nodes[-1]] |= TOML_KEY
        for node in nodes[made]:
            self.marks[node] |= TOML_DOTTED
        if path[0] == 'mcp_servers':
            if len(path) > 1:
                self._server(path[1])
            else:
                self.unknown.add('mcp_servers')
            return
        for key, name in CODEX_FACTS.items():
            if not _matches(key, path):
                continue
            if len(parts) > 1 or len(path) != len(key):
                self.unknown.add(name)
            else:
                self._fact(name, path, value)

    def _marks(self, path):
        marks, node = [], 0
        for part in path:
            node = self.below.get((node, part)) if node is not None else None
            marks.append(0 if node is None else self.marks[node])
        return marks

    def _nodes(self, path):
        nodes, node = [], 0
        for part in path:
            under = self.below.get((node, part))
            if under is None:
                under = self.below[(node, part)] = len(self.marks)
                self.marks.append(0)
            nodes.append(under)
            node = under
        return nodes

    def _server(self, name):
        if name not in self.servers:
            self.servers.add(name)
            self.facts['mcp_servers'].append(name)

    def _fact(self, name, path, value):
        kind = value[0]
        if name == 'projects' and kind == 'string':
            self.facts['projects'][path[1]] = value[1]
        elif name in {'features.memories', 'memories.use_memories'} and kind == 'boolean':
            self.facts[name] = value[1]
        elif name == 'project_doc_max_bytes' and kind == 'integer':
            self.facts[name] = value[1]
        elif name in {'project_doc_fallback_filenames', 'project_root_markers'} and kind == 'list':
            self.facts[name] = value[1]
        elif name in {'developer_instructions', 'model_instructions_file'}:
            self.facts[name] = True
        else:
            self.unknown.add(name)

    def _value(self, depth):
        if depth > TOML_DEPTH:
            self._fail()
        char = self._peek()
        if char == '"':
            if self._peek(3) == '"""':
                self._multiline('"""', True)
                return 'other', None
            return 'string', self._basic()
        if char == "'":
            if self._peek(3) == "'''":
                self._multiline("'''", False)
                return 'other', None
            return 'string', self._literal()
        if char == '[':
            return self._list(depth)
        if char == '{':
            self._inline(depth)
            return 'other', None
        for word, value in (('true', True), ('false', False)):
            if self.text.startswith(word, self.at) and self._delimited(self.at + len(word)):
                self.at += len(word)
                return 'boolean', value
        match = TOML_INTEGER.match(self.text, self.at)
        if match and self._delimited(match.end()):
            self.at = match.end()
            digits = match.group().replace('_', '')
            if len(digits) > TOML_INTEGER_CHARS:
                return 'other', None
            value = int(digits, 0) if digits[:2] in {'0x', '0o', '0b'} else int(digits)
            return ('integer', value) if -2 ** 63 <= value < 2 ** 63 else ('other', None)
        match = TOML_OTHER.match(self.text, self.at)
        if match and match.end() > self.at and self._delimited(match.end()):
            self.at = match.end()
            return 'other', None
        self._fail()

    def _delimited(self, at):
        return at >= len(self.text) or self.text[at] in TOML_DELIMITER

    def _basic(self):
        self.at += 1
        result = []
        while True:
            char = self._peek()
            if char == '"':
                self.at += 1
                return ''.join(result)
            if not char or char in {'\n', '\r'} or self._control(char):
                self._fail()
            if char == '\\':
                result.append(self._escape())
            else:
                result.append(char)
                self.at += 1

    def _escape(self):
        code = self._peek(2)[1:]
        if code in TOML_ESCAPES:
            self.at += 2
            return TOML_ESCAPES[code]
        size = {'u': 4, 'U': 8}.get(code)
        digits = self.text[self.at + 2:self.at + 2 + size] if size else ''
        if not size or len(digits) != size or not all(char in '0123456789abcdefABCDEF' for char in digits):
            self._fail()
        point = int(digits, 16)
        if 0xD800 <= point <= 0xDFFF or point > 0x10FFFF:
            self._fail()
        self.at += 2 + size
        return chr(point)

    def _literal(self):
        self.at += 1
        start = self.at
        while self._peek() != "'":
            char = self._peek()
            if not char or char in {'\n', '\r'} or self._control(char):
                self._fail()
            self.at += 1
        self.at += 1
        return self.text[start:self.at - 1]

    def _multiline(self, quote, escapes):
        self.at += 3
        while True:
            char = self._peek()
            if not char:
                self._fail()
            if char == quote[0] and self._peek(3) == quote:
                run = 3
                while self._peek(run + 1)[-1:] == quote[0] and run < 6:
                    run += 1
                if run > 5:
                    self._fail()
                self.at += run
                return
            if escapes and char == '\\':
                after = self._peek(2)[1:]
                if after in {' ', '\t', '\n', '\r'}:
                    self.at += 1
                    self._space()
                    if self._peek() not in {'\n', '\r'}:
                        self._fail()
                else:
                    self._escape()
                continue
            if char == '\r' and self._peek(2) != '\r\n' or char not in {'\n', '\r'} and self._control(char):
                self._fail()
            self.at += 1

    def _list(self, depth):
        self.at += 1
        items, broke, strings = [], False, True
        while True:
            broke = self._blank() or broke
            if self._peek() == ']':
                self.at += 1
                return ('list', items) if strings and not broke else ('other', None)
            kind, value = self._value(depth + 1)
            strings = strings and kind == 'string'
            items.append(value)
            broke = self._blank() or broke
            if self._peek() == ',':
                self.at += 1
            elif self._peek() != ']':
                self._fail()

    def _inline(self, depth):
        self.at += 1
        self._space()
        if self._peek() == '}':
            self.at += 1
            return
        while True:
            self._key()
            if self._peek() != '=':
                self._fail()
            self.at += 1
            self._space()
            self._value(depth + 1)
            self._space()
            if self._peek() == '}':
                self.at += 1
                return
            if self._peek() != ',':
                self._fail()
            self.at += 1


def codex_config(path):
    try:
        data = _read_capped(path, TOML_BYTES)
    except (OSError, ValueError):
        return _codex_unknown('unreadable')
    if data is None:
        return _codex_unknown('too-large')
    try:
        text = data.decode('utf-8')
    except UnicodeDecodeError:
        return _codex_unknown('unparsed')
    return codex_text(text)


def codex_text(text, state='read'):
    if state != 'read':
        return _codex_unknown(state)
    try:
        reader = _Toml(text)
        reader.read()
    except _TomlError:
        return _codex_unknown('unparsed')
    unknown = sorted(reader.unknown)
    facts = {name: value for name, value in reader.facts.items() if name not in reader.unknown}
    if 'mcp_servers' in facts:
        facts['mcp_servers'] = sorted(facts['mcp_servers'])
    return {'state': 'read', 'facts': facts, 'unknown': unknown, 'codes': ['codex-config-unparsed'] if unknown else []}


def _codex_unknown(state):
    return {'state': state, 'facts': {}, 'unknown': sorted(CODEX_EMPTY), 'codes': ['codex-config-unparsed']}


def collect(roots, state_dirs=(), environ=None):
    roots = sorted(set(roots))
    result = {'lists': [], 'facts': {}, 'repositories': {}, 'refused': [], 'merged': [], 'unknown': []}

    def opened(path):
        return next((root for root in roots if path == root or scanner.below(path, root) is not None), None)

    def guarded(path, base, call, *args):
        try:
            return call(*args)
        except Exception:  # noqa: BLE001 - a defect or a file no check foresaw, kept to its own place
            detail = {'reason': 'unreadable', **({'base': base} if base else {})}
            result['unknown'].append({'code': 'external-refused', 'paths': [path], 'detail': detail})
            return None

    def add(role, name, base, harnesses, linked, listed, top=False, **extra):
        owner = opened(base)
        if owner is not None:
            if role == 'memory':
                result.setdefault('openedMemory', {})[base] = linked
            result['merged'].append({'role': role, 'name': name, 'path': base, 'root': owner})
            return None
        kind = None if role in {'above', 'memory'} else name
        listing = guarded(base, kind, walk_listed, base, listed, kind, top)
        if listing is None:
            return None
        if listing['truncated']:
            result['unknown'].append({'code': 'external-truncated', 'paths': [base]})
        if listing['error']:
            result['unknown'].append({'code': 'external-refused', 'paths': [base], 'detail': {'reason': listing['error']}})
        if listing['unreadable']:
            detail = {'reason': 'unreadable', **({'base': name} if role in {'user', 'managed'} else {})}
            result['unknown'].append({'code': 'external-refused', 'paths': listing['unreadable'], 'detail': detail})
        entry = {'role': role, 'name': name, 'base': base, 'harness': harnesses, 'linkedTo': linked, 'files': listing['files'],
                 'truncated': listing['truncated'], **extra}
        result['lists'].append(entry)
        return entry

    found = bases(state_dirs, environ)
    result['refused'] = found['refused']
    result['unknown'] += [{'code': 'external-refused', 'paths': [item['path']], 'detail': {'reason': item['reason'], 'base': item['base']}}
                          for item in found['refused']]
    lists = {}
    for name in (*harness.USER_BASES, *harness.MANAGED_BASES):
        if name in found['bases']:
            role = 'managed' if name in harness.MANAGED_BASES else 'user'
            lists[name] = add(role, name, found['bases'][name], base_harnesses(name), 'all', base_patterns(name))
    settings = fallback = None
    for name, relative, extract in (('claude', 'settings.json', settings_facts), ('codex', 'config.toml', codex_config),
                                    ('cursor', 'mcp.json', json_facts), ('cursor', 'hooks.json', json_facts),
                                    ('gemini', 'config/mcp_config.json', json_facts)):
        base = found['bases'].get(name)
        listed = lists.get(name)
        files = listed['files'] if listed else ()
        if base is not None and any(item['relative'] == relative and item['kind'] == 'file' for item in files):
            path = os.path.join(base, relative)
            facts = guarded(path, name, extract, path) or (_codex_unknown('unreadable') if name == 'codex' else settings_text(None, 'unreadable'))
            result['facts'][path] = facts
            if name == 'claude':
                settings = facts['facts']
            elif name == 'codex':
                fallback = facts['facts'].get('project_doc_fallback_filenames')
                if facts['codes']:
                    result['unknown'].append({'code': 'codex-config-unparsed', 'paths': [path]})
    memories, folders, unread = {}, {}, {}
    for root in roots:
        repo = guarded(root, None, repository, root, roots)
        if repo is None:
            continue
        result['repositories'][root] = repo
        found_memory = guarded(root, None, memory, root, found['bases'].get('claude'), settings, state_dirs, environ, repo)
        if found_memory is not None:
            result['unknown'] += found_memory['unknown']
            if found_memory['folder']:
                memories.setdefault(found_memory['folder'], (found_memory, []))[1].append(root)
            elif found_memory.get('emptySlug'):
                result.setdefault('emptyMemorySlugs', {})[root] = found_memory['emptySlug']
        for folder, read, plan in guarded(root, None, above_plan, root, repo, fallback or ()) or ():
            if opened(folder) is not None:
                continue
            if read:
                merged = folders.setdefault(folder, ({}, []))
                for name, patterns in plan.items():
                    merged[0][name] = tuple(dict.fromkeys(merged[0].get(name, ()) + patterns))
                merged[1].append(root)
            else:
                names = literal(tuple(dict.fromkeys(p for items in plan.values() for p in items)))
                for item in (guarded(folder, None, walk_listed, folder, names) or {'files': ()})['files']:
                    unread.setdefault(item['path'], item['kind'])
    for folder, (found_memory, linked) in sorted(memories.items()):
        add('memory', 'claude', folder, ['claude-code'], linked, base_patterns('memory'), top=True,
            source=found_memory['source'], slug=found_memory['slug'], via=found_memory['via'], grade=found_memory['grade'])
    for folder, (plan, linked) in sorted(folders.items()):
        entry = add('above', None, folder, [name for name in harness.HARNESSES if name in plan], linked,
                    tuple(dict.fromkeys(p for items in plan.values() for p in items)), patterns=plan)
        if entry is not None and not entry['files'] and not entry['truncated']:
            result['lists'].remove(entry)
    listed = {item['path'] for entry in result['lists'] for item in entry['files']}
    unread = sorted(path for path in unread if path not in listed)
    if unread:
        result['unknown'].append({'code': 'above-unread', 'paths': unread})
    unique = {}
    for item in result['unknown']:
        unique.setdefault(json.dumps(item, sort_keys=True), item)
    result['unknown'] = list(unique.values())
    return result
