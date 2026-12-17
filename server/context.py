"""Resolve from the scan alone. Reading the disk here could mix two versions of the project."""
from __future__ import annotations

import bisect
import functools
import os
import posixpath
import re

try:
    from . import external, harness
    from .scope import _segment, pattern_regex
    from .texts import say
except ImportError:
    import external
    import harness
    from scope import _segment, pattern_regex
    from texts import say

VERSION = 1
HARNESSES = ('claude-code', 'codex', 'cursor', 'antigravity', 'agents-md')
SECTIONS = ('start', 'description', 'demand', 'config', 'never')
COUNTED = ('start', 'description', 'demand')
STATUS = {'unknown-harness': 400, 'not-a-folder': 400, 'outside-workspace': 404, 'conventions-off': 409}
WILDCARD = re.compile(r'[*?\[]')
MAX_GLOBSTARS = 8
SESSION = harness.UNSEEN_CONDITIONS | {'folder-scope'}
NEVER = {'not-excluded': 'excluded', 'claude-fallback': 'claude-memory-present', 'no-claude-memory-here': 'claude-memory-present',
         'memory-enabled': 'disabled', 'selected-style': 'not-selected', 'has-name-description': 'no-description',
         'has-description': 'no-description', 'unique-name': 'masked', 'one-per-folder': 'masked', 'first-non-empty': 'masked',
         'not-untrusted': 'untrusted', 'trusted': 'untrusted'}
INVOKED = 'model-invocable'
RANKING = frozenset({'selected-style', 'unique-name'})
DROPPED = frozenset({'not-system'})
CLAUDE_FAMILY = harness.CLAUDE_MEMORY
CLAUDE_SETTINGS = ('managed-settings.json', 'managed-settings.d/*.json')
CODEX_MANAGED = ('config.toml', 'requirements.toml')
CODEX_USER_KEYS = ('user', 'managed')
INSTRUCTIONS = harness.INSTRUCTION_RULES
FOREIGN = frozenset({'never-agents', 'never-foreign'})
KIND_WORDS = (('output-style', 'output-style'), ('skill', 'skill'), ('memory', 'memory'), ('rules', 'rule'), ('agents', 'agent'),
              ('commands', 'command'), ('workflows', 'workflow'), ('hooks', 'hooks'), ('mcp', 'mcp'), ('permissions', 'permissions'),
              ('ignore', 'permissions'), ('settings', 'settings'), ('config', 'settings'))
INVOKED_KINDS = frozenset({'skill', 'agent', 'command'})
LOCAL = re.compile(r'(?:^|/)(?:CLAUDE\.local\.md|settings\.local\.json)$|/agent-memory-local/')
IMPORT = {'id': 'import', 'grade': 'observed', 'source': harness.T2}
HOOK_OUTPUT = {'id': 'session-start-hook', 'grade': 'documented', 'source': harness.SOURCES['cc-hooks-context']}
EXTERNAL = {
    'memory-slug-hash': ('The path of the project is too long for its memory folder to be named: past 200 characters the harness '
                         'adds a hash that is not reproduced. The memory was not read.'),
    'memory-worktree-unverified': ('The repository is a linked worktree whose main checkout could not be verified: '
                                   'the memory of the main checkout was not read.'),
    'home-repository': 'The home folder has a .git and is never taken as a repository: what the harness reads from the repository root is not known.',
    'above-unread': 'The home folder, or a folder above it, has files the harness reads. They are listed by name only, never read.',
    'external-truncated': 'A folder outside the project has more files than are listed: some may be missing here.',
    'external-refused': 'A folder outside the project was not read ({reason}).',
    'codex-config-unparsed': 'A config.toml of Codex was not fully understood: what depends on the keys left out is not known.',
}
EXTERNAL_HARNESSES = {'memory-slug-hash': ('claude-code',), 'memory-worktree-unverified': ('claude-code',),
                      'home-repository': ('claude-code', 'codex', 'antigravity'), 'codex-config-unparsed': ('codex',)}
MAYBE = frozenset(rule['unknown'] for table in harness.TABLES.values() for rule in table['rules'] if rule['load'] == 'unknown')
WORKING = frozenset({'cwd', 'repo', 'repo-cwd', 'disk-cwd', 'root'})
CONFIG_FOLDERS = frozenset(pattern.split('/')[0] for table in harness.TABLES.values() for rule in table['rules'] if rule['anchor'] in WORKING
                           for pattern in rule['patterns'] if '/' in pattern)
UNSURE = {
    'not-excluded': 'Whether claudeMdExcludes leaves it out is not known.',
    'no-paths': 'Its frontmatter was not read: whether it sets paths is not known.',
    'paths': 'Its frontmatter was not read: whether it sets paths is not known.',
    'claude-fallback': 'Whether a CLAUDE.md of the chain or the instructionFiles setting leaves it out is not known.',
    'memory-enabled': 'Whether the memory is on is not known.',
    'selected-style': 'Whether outputStyle selects it is not known.',
    'model-invocable': 'Whether its frontmatter turns off invocation by the model is not known.',
    'has-name-description': 'Whether its frontmatter has a name and a description is not known.',
    'has-description': 'Whether its frontmatter has a description is not known.',
    'unique-name': 'Whether another file takes the same name is not known.',
    'first-non-empty': 'Whether its text is empty is not known.',
    'not-untrusted': 'Whether the project is marked untrusted is not known.',
    'trusted': 'Whether the project is trusted is not known.',
    'always-apply': 'Its frontmatter was not read: how the rule applies is not known.',
    'apply-globs': 'Its frontmatter was not read: how the rule applies is not known.',
    'apply-description': 'Its frontmatter was not read: how the rule applies is not known.',
    'apply-mention': 'Its frontmatter was not read: how the rule applies is not known.',
    'apply-unclear': 'Its frontmatter was not read: how the rule applies is not known.',
    'trigger-always-on': 'Its trigger was not read: how the rule applies is not known.',
    'trigger-model-decision': 'Its trigger was not read: how the rule applies is not known.',
    'trigger-glob': 'Its trigger was not read: how the rule applies is not known.',
    'trigger-manual': 'Its trigger was not read: how the rule applies is not known.',
    'no-valid-trigger': 'Its trigger was not read: how the rule applies is not known.',
    'folder-scope': 'It applies only while working in its folder.',
    'third-party-configs': 'Only with Third-Party Imports on, as it is by default.',
    'workspace-trusted': 'Only if the workspace is trusted.',
    'app-only': 'Only in the App, not in the CLI.',
    'cli-only': 'Only in the CLI, not in the App.',
    'import-approval': 'It comes in only after a one-time approval of the import.',
    'memory-location': 'Which memory a session in this folder reads is not known.',
    'cited-within-cut': 'MEMORY.md cites it on a line that a cut in bytes may leave out.',
    'above-undocumented': 'Whether the harness reads it from a folder above the opened one is not documented.',
    'below-undocumented': 'Whether the harness reads it from a folder below the opened one is not documented.',
    'outside-repository-root': 'Whether the harness reads it outside the repository root is not documented.',
    'cursor-rule-type': 'Its frontmatter is a case the documentation leaves out, or could not be read: how the rule loads is not known.',
    'hook-output': 'The output of its hooks enters the context during the session and is not seen.',
    'hook-matcher': 'Its matcher is a regular expression, which the app does not evaluate.',
    'import-excluded': 'It is in a folder the scope declaration leaves out: its size and its imports are not known.',
    'above-unread': 'Only the name is seen.',
    'codex-config-unparsed': 'Some keys of this file were not understood.',
    'external-refused': 'This file could not be read.',
    'antigravity-ide': 'Read by the App and the CLI; the documentation of the IDE does not name it.',
}


class Refused(ValueError):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def resolve(model, name, cwd, home=None):
    return _Session(model, name, cwd, home).answer()


def undocumented(entry):
    return any(item['code'] in MAYBE for item in entry.get('conditions', ()))


def kind(rule):
    if rule in INSTRUCTIONS:
        return 'instructions'
    if rule in FOREIGN:
        return 'other'
    return next((found for word, found in KIND_WORDS if word in rule), 'other')


@functools.lru_cache(maxsize=None)
def _compiled(pattern):
    return re.compile(pattern_regex(pattern))


@functools.lru_cache(maxsize=256)
def _glob(pattern):
    """Match one path segment at a time to avoid exponential backtracking on repeated globstars."""
    if not pattern or pattern.startswith('!') or any(char in pattern for char in '{}[]\\'):
        return None
    segments = []
    for segment in pattern.split('/'):
        if segment != '**':
            segments.append(re.compile(_segment(segment)))
        elif not segments or segments[-1] is not None:
            segments.append(None)
    if segments.count(None) > MAX_GLOBSTARS:
        return None
    reach = tuple(1 << index | (1 << index + 1 if index < len(segments) - 1 and segments[index] is None else 0)
                  for index in range(len(segments) + 1))
    return tuple(segments), reach


def _glob_step(glob, bits, name):
    segments, reach = glob
    reached = 0
    while bits:
        index = (bits & -bits).bit_length() - 1
        bits &= bits - 1
        if index == len(segments):
            continue
        if segments[index] is None:
            reached |= reach[index] | reach[index + 1]
        elif segments[index].fullmatch(name):
            reached |= reach[index + 1]
    return reached


def _chain(top, bottom):
    folders = [bottom]
    while folders[-1] != top and folders[-1] != '/':
        folders.append(posixpath.dirname(folders[-1]))
    return folders[::-1]


def _hook(hook):
    found = {'event': hook.get('event') or '', 'matcher': hook.get('matcher') or '', 'program': hook.get('program') or ''}
    if hook.get('command'):
        found['command'] = hook['command']
    return found


MATCHER_NAMES = re.compile(r'[A-Za-z0-9_\- ,|]+')


def _at_startup(matcher):
    """Never compile a project's matcher as a regex. Unbounded backtracking can stall the server."""
    if not matcher or matcher == '*':
        return True
    if not isinstance(matcher, str) or not MATCHER_NAMES.fullmatch(matcher):
        return None
    return 'startup' in {name.strip() for name in matcher.replace(',', '|').split('|')}


def _foreign(facts, keys, events):
    facts = {key: value for key, value in facts.items() if key in keys}
    if events is not None and facts.get('hooks'):
        left = [hook for hook in facts['hooks'] if hook['event'] not in events]
        facts['hooks'] = [hook for hook in facts['hooks'] if hook['event'] in events]
        if not facts['hooks']:
            del facts['hooks']
        if left:
            facts['hooksLeftOut'] = {'count': len(left), 'events': list(dict.fromkeys(hook['event'] for hook in left))}
    return facts


def _depth(file):
    return (file['holder'] or file['folder']).count('/')


def _inside(path, folder):
    return path == folder or path.startswith(folder.rstrip('/') + '/')


class _Session:
    def __init__(self, model, name, cwd, home):
        if name not in HARNESSES:
            raise Refused('unknown-harness', say('Unknown harness: {harness}', harness=str(name)))
        conventions = (model.get('stats') or {}).get('conventions') or {}
        if not conventions.get('enabled'):
            raise Refused('conventions-off', say('The harness conventions are turned off in this scan.'))
        self.model, self.name, self.cwd = model, name, cwd
        self.table = harness.TABLES[name]
        self.nodes = {node['id']: node for node in model['nodes']}
        roots = [root['path'] for root in model['roots']]
        node = self.nodes.get(cwd) if isinstance(cwd, str) else None
        inside = [root for root in roots if node is not None and _inside(cwd, root)]
        if node is None or not inside or node.get('listRoot') or node.get('root') is None:
            raise Refused('outside-workspace', say('Not a folder of an open project: {path}', path=str(cwd)))
        if node['kind'] != 'directory' or node['status'] != 'resolved':
            raise Refused('not-a-folder', say('Not a folder: {path}', path=cwd))
        self.root = max(inside, key=len)
        self.home = os.path.expanduser('~') if home is None else home
        self.facts = conventions.get('facts') or {}
        self.outside = 'bases' in self.facts
        self.bases = self.facts.get('bases') or {}
        self.managed = {item['name']: item for item in self.facts.get('managed') or ()}
        self.unread = set(self.facts.get('aboveUnread') or ())
        self.paths = sorted(key for key, record in self.nodes.items()
                            if record['kind'] not in {'directory', 'unresolved'} and record['status'] in {'resolved', 'skipped'})
        self.present = set(self.paths)
        self.lists = {item['path']: item for item in model.get('external') or ()}
        about = (self.facts.get('repository') or {}).get(self.root) or {}

        def nearest(folder):
            seen = [item for item in self.facts.get('repositories') or () if _inside(folder, item['path'])]
            return max(seen, key=lambda item: len(item['path']), default=None)
        found = nearest(cwd)
        self.repository = found['path'] if found else about.get('root')
        self.worktree = found.get('git') == 'file' if found else bool(self.repository and about.get('worktree'))
        self.repository_unknown = list(about.get('unknown') or ())
        at_root = nearest(self.root)
        root_repository = at_root['path'] if at_root else about.get('root')
        self.memory_elsewhere = self.repository != root_repository or self.repository is None and cwd != self.root
        self.user_folders = [self.bases[base] for base in sorted({rule['anchor'].partition(':')[2] for rule in self.table['rules']
                                                                  if rule['anchor'].startswith('user:')}) if base in self.bases]
        self.memories = [item for item in self.facts.get('memory') or () if self.root in item.get('linkedTo', ()) and item.get('folder')]
        self.partial = dict.fromkeys(COUNTED, False)
        self.reported = {}
        self.cache = {}

    def _under(self, folder):
        prefix = folder.rstrip('/') + '/'
        return self.paths[bisect.bisect_left(self.paths, prefix):bisect.bisect_left(self.paths, prefix[:-1] + '0')]

    def _exists(self, path):
        return path in self.present or path in self.unread

    def _find(self, folder, pattern):
        prefix = folder.rstrip('/') + '/'
        if not WILDCARD.search(pattern):
            return [prefix + pattern] if self._exists(prefix + pattern) else []
        fixed = []
        for segment in pattern.split('/'):
            if WILDCARD.search(segment):
                break
            fixed.append(segment)
        regex = _compiled(pattern)
        return [path for path in self._under(prefix + '/'.join(fixed) if fixed else folder) if regex.fullmatch('/' + path[len(prefix):])]

    def _below(self, folder, pattern):
        rest = pattern[3:] if pattern.startswith('**/') else pattern
        whole, tail, last = _compiled(pattern), _compiled(rest), rest.rsplit('/', 1)[-1]
        prefix = folder.rstrip('/') + '/'
        found = []
        for path in self._under(folder):
            if not WILDCARD.search(last) and not path.endswith('/' + last) or not whole.fullmatch('/' + path[len(prefix):]):
                continue
            parts = path[len(prefix):].split('/')
            cut = next((cut for cut in range(1, len(parts)) if tail.fullmatch('/' + '/'.join(parts[cut:]))), None)
            if cut is not None:
                found.append((path, prefix + '/'.join(parts[:cut])))
        return found

    def _folders(self, anchor):
        if anchor == 'cwd':
            return [self.cwd]
        if anchor == 'root':
            return [self.root]
        if anchor == 'repo':
            return [self.repository] if self.repository else []
        if anchor == 'repo-cwd':
            return _chain(self.repository, self.cwd) if self.repository else [self.cwd]
        if anchor == 'disk-cwd':
            return _chain('/', self.cwd)
        if anchor == 'above-cwd':
            return _chain(self.root, self.cwd)[:-1]
        if anchor == 'memory':
            return [item['folder'] for item in self.memories]
        base = self.bases.get(anchor.partition(':')[2])
        return [base] if base else []

    def _matches(self, rule):
        key = rule['id']
        if key in self.cache:
            return self.cache[key]
        anchor, files, seen = rule['anchor'], [], set()

        def add(path, folder, chain, pattern, holder=None, record=None):
            if path not in seen:
                seen.add(path)
                files.append({'path': path, 'node': self.nodes.get(path) if record is None else None, 'listed': record, 'folder': folder,
                              'chain': chain, 'pattern': pattern, 'holder': holder})

        if anchor in {'below', 'below-root', 'below-start'}:
            top = self.root if anchor == 'below-root' else self.cwd
            for index, pattern in enumerate(rule['patterns']):
                for path, holder in self._below(top, pattern):
                    add(path, top, 0, index, holder)
        elif anchor.startswith('managed:'):
            listed = self.managed.get(anchor.partition(':')[2])
            for index, pattern in enumerate(rule['patterns']):
                for record in listed['files'] if listed else ():
                    if record['kind'] in {'file', 'symlink'} and _compiled(pattern).fullmatch('/' + record['relative']):
                        add(record['path'], listed['base'], 0, index, record=record)
        else:
            patterns = list(rule['patterns'])
            if 'one-per-folder' in rule['condition']:
                patterns += [name for name in self._fallback_names() if name not in patterns]
            own = anchor == 'memory' or anchor.startswith('user:')
            for chain, folder in enumerate(self._folders(anchor)):
                for index, pattern in enumerate(patterns):
                    for path in self._find(folder, pattern):
                        if own or not self._users(path):
                            add(path, folder, chain, index)
        if 'one-per-folder' in rule['condition']:
            chosen = {}
            for file in files:
                if file['chain'] in chosen:
                    file['maskedBy'] = chosen[file['chain']]
                else:
                    chosen[file['chain']] = file['path']
        if 'first-non-empty' in rule['condition']:
            chosen = None
            for file in files:
                blank = self._blank(file)
                if chosen is not None:
                    file['maskedBy'] = chosen
                elif blank:
                    file['dropped'] = True
                else:
                    chosen, file['unsure'] = file['path'], blank is None
        self.cache[key] = files
        return files

    def _users(self, path):
        return any(_inside(path, folder) for folder in self.user_folders)

    def _size(self, file):
        if file['listed'] is not None:
            return file['listed'].get('size')
        return file['node'].get('bytes') if file['node'] is not None and file['node']['status'] == 'resolved' else None

    def _blank(self, file):
        size = self._size(file)
        if size == 0:
            return True
        node = file['node']
        if node is None or node.get('analysis') != 'parsed':
            return None
        return bool(node.get('blank'))

    def _frontmatter(self, file):
        node = file['node']
        if node is None or node.get('analysis') != 'parsed':
            return None
        return node.get('frontmatter') or {}

    def _has_managed(self, base, patterns):
        listed = self.managed.get(base)
        return listed is not None and any(_compiled(pattern).fullmatch('/' + record['relative']) for record in listed['files'] for pattern in patterns)

    def _refused(self, base):
        return any(item.get('code') == 'external-refused' and (item.get('detail') or {}).get('base') == base for item in self.facts.get('unknown') or ())

    def _user_file(self, base, relative, records):
        if not self.outside:
            self._report('user-settings-default')
            self.partial['start'] = True
            return None, True
        if self._refused(base):
            return None, False
        folder = self.bases.get(base)
        if folder is None:
            return None, True
        path = posixpath.join(folder, relative)
        record = records.get(path)
        if record is not None:
            return record, record.get('state') == 'read'
        return None, path not in self.nodes

    def _claude_layers(self):
        if 'claude-layers' not in self.cache:
            settings = self.facts.get('settings') or {}
            places = [('local', posixpath.join(self.cwd, harness.LOCAL_SETTINGS))]
            if self.repository and self.repository != self.cwd:
                places.append(('repo-local', posixpath.join(self.repository, harness.LOCAL_SETTINGS)))
            places.append(('project', posixpath.join(self.cwd, harness.SETTINGS[0])))
            layers = []
            for layer, path in places:
                record = settings.get(path)
                if record is not None or path in self.nodes:
                    layers.append((layer, record, record is not None and record.get('state') == 'read'))
            record, known = self._user_file('claude', 'settings.json', settings)
            if record is not None or not known:
                layers.append(('user', record, known))
            self.cache['claude-layers'] = layers
        return self.cache['claude-layers']

    def _setting(self, key, layers=None):
        if self._has_managed('claude-managed', CLAUDE_SETTINGS):
            return None, None, False
        for layer, record, known in self._claude_layers():
            if layers is not None and layer not in layers:
                continue
            if not known:
                return None, layer, False
            if key in record['facts']:
                return record['facts'][key], layer, True
        return None, None, True

    def _excludes(self):
        if 'excludes' not in self.cache:
            patterns, known = [], not self._has_managed('claude-managed', CLAUDE_SETTINGS)
            for _, record, read in self._claude_layers():
                known = known and read
                patterns += [item for item in (record['facts'].get('claudeMdExcludes') or ()) if read] if record else []
            self.cache['excludes'] = (patterns, known)
        return self.cache['excludes']

    def _excluded(self, path):
        patterns, known = self._excludes()
        patterns = list(dict.fromkeys(patterns))
        globs = [glob for glob in map(_glob, patterns) if glob is not None]
        if globs:
            folder, _, name = path.rpartition('/')
            if any(_glob_step(glob, bits, name) >> len(glob[0]) & 1 for glob, bits in zip(globs, self._glob_bits(folder, globs))):
                return True
        return False if known and len(globs) == len(patterns) else None

    def _glob_bits(self, folder, globs):
        memo = self.cache.setdefault('globs', {})
        pending = []
        while folder not in memo and folder:
            pending.append(folder)
            folder = folder.rpartition('/')[0]
        if folder not in memo:
            memo[folder] = tuple(_glob_step(glob, glob[1][0], '') for glob in globs)
        bits = memo[folder]
        for folder in reversed(pending):
            name = folder.rpartition('/')[2]
            bits = memo[folder] = tuple(_glob_step(glob, each, name) for glob, each in zip(globs, bits))
        return bits

    def _derived(self, file, key, layer):
        if key not in harness.SETTINGS_OBSERVED_KEYS and layer in {'local', 'repo-local'}:
            file['inferred'] = True

    def _codex_files(self, key):
        layers = harness.CODEX_CONFIG_LAYERS.get(key, CODEX_USER_KEYS)
        records = self.facts.get('codex') or {}
        found = []
        if 'project' in layers:
            trust = self._trust()[0]
            for folder in reversed(self._folders('repo-cwd')):
                path = posixpath.join(folder, '.codex/config.toml')
                if path in records or path in self.nodes:
                    if trust == 'trusted':
                        found.append((records.get(path), path in records))
                    elif trust == 'unknown':
                        found.append((None, False))
        record, known = self._user_file('codex', 'config.toml', records)
        if record is not None or not known:
            found.append((record, known or record is not None))
        return found

    def _codex(self, key):
        for record, present in self._codex_files(key):
            if not present or record.get('state') != 'read' or key in record.get('unknown', ()):
                return None, False
            if record['facts'].get(key) is not None:
                return record['facts'][key], True
        return None, not ('managed' in harness.CODEX_CONFIG_LAYERS.get(key, CODEX_USER_KEYS) and self._has_managed('codex-managed', CODEX_MANAGED))

    def _trust(self):
        if 'trust' not in self.cache:
            record, known = self._user_file('codex', 'config.toml', self.facts.get('codex') or {})
            if not known or record is not None and 'projects' in record.get('unknown', ()):
                found = ('unknown', None)
            else:
                projects = record['facts'].get('projects') or {} if record else {}
                found = (None, None)
                for by, folder in (('cwd', self.cwd), ('repo', self.repository)):
                    if folder in projects:
                        found = (projects[folder] if projects[folder] in {'trusted', 'untrusted'} else 'unknown', by)
                        break
            self.cache['trust'] = found
        return self.cache['trust']

    def _fallback_names(self):
        names, known = self._codex('project_doc_fallback_filenames')
        if not known:
            self.partial['start'] = True
        return external.fallback_names(names) if known and names else ()

    def _family(self):
        if 'family' not in self.cache:
            found = [path for path in (posixpath.join(folder, name) for folder in self._folders('disk-cwd') for name in CLAUDE_FAMILY)
                     if self._exists(path) and not self._users(path)]
            kept = [path for path in found if self._excluded(path) is False]
            self.cache['family'] = (kept or found, True if kept else None if found else False)
        return self.cache['family']

    def _names(self):
        if 'names' not in self.cache:
            rules = [rule for rule in self.table['rules'] if 'unique-name' in rule['condition']]
            ranked = []
            for rule, file, documented in [(rule, file, True) for rule in rules for file in self._matches(rule)] + \
                    [(rule, file, False) for rule, file in self._rivals('unique-name')]:
                fields = self._frontmatter(file)
                if self.name == 'claude-code' and fields is not None and 'name' not in fields:
                    continue
                stem = posixpath.basename(file['path']).rsplit('.', 1)[0]
                declared = stem if fields is None or 'name' not in fields else fields['name']
                if self.name == 'claude-code':
                    rank = (0, 0) if file['listed'] is not None else (2, 0) if rule['anchor'].startswith('user:') else (1, -_depth(file))
                else:
                    rank = (rules.index(rule), file['pattern'], documented)
                ranked.append((rank, file['path'], declared if fields is not None else None, documented))
            ranked.sort(key=lambda item: item[:2])
            self.cache['names'] = None if any(item[2] is None for item in ranked) else [item[1:] for item in ranked]
        return self.cache['names']

    def _rivals(self, code):
        key = ('rivals', code)
        if key not in self.cache:
            rules, found = self.table['rules'], []
            for position, rule in enumerate(rules):
                if rule['load'] != 'unknown':
                    continue
                for file in self._matches(rule):
                    pattern = rule['patterns'][file['pattern']]
                    pattern = pattern.removeprefix('**/') if rule['anchor'] == 'below-start' else pattern
                    taker = next((other for other in rules if other['load'] != 'unknown' and other['anchor'] in WORKING
                                  and pattern in other['patterns']), None)
                    if taker is None or code not in taker['condition'] or self._named_before(rules[:position], file['path']):
                        continue
                    found.append((taker, {**file, 'pattern': taker['patterns'].index(pattern)}))
            self.cache[key] = found
        return self.cache[key]

    def _named_before(self, rules, path):
        for rule in rules:
            file = next((file for file in self._matches(rule) if file['path'] == path), None)
            if file is not None and (RANKING & set(rule['condition']) or self._decide(rule, file) is not None):
                return True
        return False

    @staticmethod
    def _ahead(ranked, path, same):
        unsure = False
        for other, name, documented in ranked:
            if other == path:
                break
            if same(name):
                if documented and name is not None:
                    return 'unknown' if unsure else other
                unsure = True
        return 'unknown' if unsure else 'met'

    def _state(self, code, rule, file):
        if code in SESSION:
            return 'unknown'
        return getattr(self, '_' + code.replace('-', '_'))(rule, file)

    def _field(self, file, test):
        fields = self._frontmatter(file)
        return 'unknown' if fields is None else test(fields)

    def _not_excluded(self, rule, file):
        excluded = self._excluded(file['path'])
        return 'unknown' if excluded is None else 'unmet' if excluded else 'met'

    def _no_paths(self, rule, file):
        return self._field(file, lambda fields: 'unmet' if 'paths' in fields else 'met')

    def _paths(self, rule, file):
        return self._field(file, lambda fields: 'met' if 'paths' in fields else 'unmet')

    def _instruction_files(self):
        mode, _, known = self._setting('instructionFiles', layers=('user',))
        if not known or isinstance(mode, list):
            return None
        return {None: 'fallback', 'claude-md-or-agents-md': 'fallback', 'claude-md-and-agents-md': 'always', 'claude-md': 'never',
                'managed-only': 'never'}.get(mode)

    def _claude_fallback(self, rule, file):
        mode = self._instruction_files()
        if mode == 'never':
            file['reason'] = 'disabled'
            return 'unmet'
        if mode == 'always':
            file['instructionMode'] = 'both'
            return 'met'
        found, present = self._family()
        if present is False and mode == 'fallback':
            file['instructionMode'] = 'fallback'
            return 'met'
        if present is None or mode is None:
            return 'unknown'
        file['maskedBy'] = self._nearest(found, file['folder'])
        return 'unmet'

    def _nearest(self, paths, folder):
        chain = self._folders('disk-cwd')
        at = {place: index for index, place in enumerate(chain)}
        here = at.get(folder, len(chain))

        def distance(path):
            holder = next((path[:-len(name) - 1] for name in sorted(CLAUDE_FAMILY, key=len, reverse=True) if path.endswith('/' + name)),
                          posixpath.dirname(path))
            there = at.get(holder, len(chain))
            return abs(here - there), there > here
        return min(paths, key=distance)

    def _no_claude_memory_here(self, rule, file):
        found = next((path for path in (posixpath.join(file['holder'], name) for name in CLAUDE_FAMILY) if self._exists(path)), None)
        if found is None:
            return 'met'
        file['maskedBy'] = found
        return 'unmet'

    def _memory_enabled(self, rule, file):
        if self.name == 'codex':
            on, known = self._codex('features.memories')
            used, also = self._codex('memories.use_memories')
            return 'unknown' if not (known and also) else 'met' if on is True and used is not False else 'unmet'
        enabled, layer, known = self._setting('autoMemoryEnabled')
        if not known:
            return 'unknown'
        self._derived(file, 'autoMemoryEnabled', layer)
        return 'unmet' if enabled is False else 'met'

    def _selected_style(self, rule, file):
        selected, layer, known = self._setting('outputStyle')
        if not known:
            return 'unknown'
        if selected is None:
            return 'unmet'
        name = self._style_name(file)
        if name is None:
            return 'unknown'
        self._derived(file, 'outputStyle', layer)
        if name != selected:
            return 'unmet'
        state = self._ahead(self._style_rank(selected), file['path'], lambda found: found in (selected, None))
        if state in ('met', 'unknown'):
            return state
        file['reason'], file['maskedBy'] = 'masked', state
        return 'unmet'

    def _style_name(self, file):
        fields = self._frontmatter(file)
        if fields is None or 'name' in fields and fields['name'] is None:
            return None
        return fields.get('name', posixpath.basename(file['path']).rsplit('.', 1)[0])

    def _style_rank(self, selected):
        key = ('style', selected)
        if key not in self.cache:
            ranked = [(rule, file, True) for rule in self.table['rules'] if 'selected-style' in rule['condition'] for file in self._matches(rule)]
            ranked += [(rule, file, False) for rule, file in self._rivals('selected-style')]

            def rank(item):
                rule, file, _ = item
                group = 2 if rule['anchor'].startswith('managed:') else 1 if rule['anchor'].startswith('user:') else 0
                return group, -_depth(file), file['pattern'], file['path']

            self.cache[key] = [(file['path'], self._style_name(file), documented) for _, file, documented in sorted(ranked, key=rank)]
        return self.cache[key]

    def _model_invocable(self, rule, file):
        return self._field(file, lambda fields: {True: 'unmet', None: 'unknown'}.get(fields.get('disableModelInvocation', False), 'met'))

    def _has_name_description(self, rule, file):
        def test(fields):
            if 'name' not in fields:
                file['reason'] = 'no-name'
                return 'unmet'
            if fields.get('description') is not True:
                return 'unmet'
            return 'unknown' if fields['name'] is None else 'met'
        return self._field(file, test)

    def _has_description(self, rule, file):
        return self._field(file, lambda fields: 'met' if fields.get('description') is True else 'unmet')

    def _unique_name(self, rule, file):
        ranked = self._names()
        if ranked is None:
            return 'met' if file['listed'] is not None and self.name == 'claude-code' else 'unknown'
        declared = next((name for path, name, _ in ranked if path == file['path']), None)
        state = 'met' if declared is None else self._ahead(ranked, file['path'], lambda name: name == declared)
        if state in ('met', 'unknown'):
            return state
        file['maskedBy'] = state
        return 'unmet'

    def _one_per_folder(self, rule, file):
        return 'unmet' if file.get('maskedBy') else 'met'

    def _first_non_empty(self, rule, file):
        if file.get('maskedBy') or file.get('dropped'):
            return 'unmet'
        return 'unknown' if file.get('unsure') else 'met'

    def _not_untrusted(self, rule, file):
        trust, by = self._trust()
        file['inferred'] = file.get('inferred') or by == 'repo'
        return 'unknown' if trust == 'unknown' else 'unmet' if trust == 'untrusted' else 'met'

    def _trusted(self, rule, file):
        trust, by = self._trust()
        file['inferred'] = file.get('inferred') or by == 'repo'
        if trust is None:
            file['reason'] = 'undecided'
        return 'unknown' if trust == 'unknown' else 'met' if trust == 'trusted' else 'unmet'

    def _above_repository(self, rule, file):
        return 'met' if self.repository and not _inside(file['folder'], self.repository) else 'unmet'

    def _no_repository(self, rule, file):
        return 'unmet' if self.repository else 'met'

    def _not_system(self, rule, file):
        return 'unmet' if _inside(file['path'], posixpath.join(file['folder'], 'skills/.system')) else 'met'

    _cursor_type = staticmethod(harness.cursor_type)

    def _cursor(self, file, wanted):
        return self._field(file, lambda fields: 'met' if self._cursor_type(fields) == wanted else 'unmet')

    def _always_apply(self, rule, file):
        return self._cursor(file, 'always')

    def _apply_globs(self, rule, file):
        return self._cursor(file, 'globs')

    def _apply_description(self, rule, file):
        return self._cursor(file, 'description')

    def _apply_mention(self, rule, file):
        return self._cursor(file, 'mention')

    def _apply_unclear(self, rule, file):
        return self._cursor(file, 'unclear')

    _trigger_type = staticmethod(harness.trigger_type)

    def _triggered(self, file, wanted):
        def test(fields):
            if 'trigger' in fields and fields['trigger'] is None or self._trigger_type(fields) == 'unclear':
                return 'unknown'
            return 'met' if self._trigger_type(fields) == wanted else 'unmet'
        return self._field(file, test)

    def _trigger_always_on(self, rule, file):
        return self._triggered(file, 'always_on')

    def _trigger_model_decision(self, rule, file):
        return self._triggered(file, 'model_decision')

    def _trigger_glob(self, rule, file):
        return self._triggered(file, 'glob')

    def _trigger_manual(self, rule, file):
        return self._triggered(file, 'manual')

    def _no_valid_trigger(self, rule, file):
        return self._triggered(file, 'none')

    def _origin(self, path, anchor=''):
        if anchor.startswith('managed:'):
            return 'managed'
        if anchor.startswith('user:'):
            return 'user'
        if anchor == 'memory':
            return 'memory'
        listed = self.lists.get((self.nodes.get(path) or {}).get('listRoot'))
        if listed is not None and listed['role'] != 'above':
            return listed['role']
        if not _inside(path, self.root):
            return 'above'
        return 'local' if LOCAL.search(path) else 'project'

    def _entry(self, rule, file, load, states, owner=None):
        node = file['node']
        if owner is None:
            owner = rule['from'][file['pattern']] if rule.get('from') else rule['id']
        entry = {'id': f'{rule["id"]}:{file["path"]}', 'path': file['path'], 'node': node['id'] if node is not None else None,
                 'rule': rule['id'], 'kind': kind(owner), 'origin': self._origin(file['path'], rule.get('anchor', '')), 'load': load,
                 'grade': 'inferred' if file.get('inferred') else rule['grade'], 'source': rule['source'],
                 'bytes': self._size(file), 'lines': node.get('lines') if node is not None and node['status'] == 'resolved' else None}
        if file.get('instructionMode'):
            entry['instructionMode'] = file['instructionMode']
        if states:
            entry['conditions'] = [{'code': code, 'state': state} for code, state in states]
        return entry

    def _trigger(self, rule, file, trigger):
        if trigger == 'folder-read':
            return {'kind': trigger, 'folder': file['holder'] or posixpath.dirname(file['path'])}
        if trigger in {'paths', 'globs'}:
            fields = self._frontmatter(file) or {}
            outside = rule['anchor'] == 'memory' or rule['anchor'].startswith(('user:', 'managed:'))
            return {'kind': trigger, 'patterns': list(fields.get(trigger) or ()), 'base': file['holder'] or (self.cwd if outside else file['folder'])}
        if trigger == 'listed':
            return {'kind': trigger, 'by': posixpath.join(file['folder'], 'MEMORY.md')}
        return {'kind': trigger}

    def _listed(self, folder):
        key = ('listed', folder)
        if key not in self.cache:
            index = self.nodes.get(posixpath.join(folder, 'MEMORY.md'))
            if index is None or index.get('analysis') != 'parsed' or not (self.model['stats'].get('relations') or {}).get('complete', True):
                self.cache[key] = None
                return None
            kept, known = self._kept_lines(index)
            sure, maybe, cited = {}, {}, {}
            for edge in self.model['edges']:
                if not (_inside(edge['source'], folder) and _inside(edge['target'], folder)):
                    continue
                line = edge.get('line') or 0
                if edge['source'] != index['id'] or line <= known:
                    sure.setdefault(edge['source'], []).append(edge['target'])
                if edge['source'] != index['id'] or line <= kept:
                    maybe.setdefault(edge['source'], []).append(edge['target'])
                cited.setdefault(edge['source'], []).append(edge['target'])

            def reach(links):
                reached, queue = {index['id']}, [index['id']]
                while queue:
                    for target in links.get(queue.pop(), ()):
                        if target not in reached:
                            reached.add(target)
                            queue.append(target)
                return reached
            self.cache[key] = (reach(sure), reach(maybe), reach(cited))
        return self.cache[key]

    def _kept_lines(self, index):
        rule = next(rule for rule in self.table['rules'] if rule['anchor'] == 'memory' and rule['load'] == 'start')
        lines, size = index.get('lines'), index.get('bytes')
        kept = lines if lines is not None else float('inf')
        for limit in rule['limit']:
            if limit['scope'] == 'file' and limit['unit'] == 'lines':
                kept = min(kept, limit['value'])
        if lines is not None and kept < lines:
            size = (index.get('lineBytes') or {}).get(str(kept), size)
        cut = size is None or any(limit['scope'] == 'file' and limit['unit'] == 'bytes' and size > limit['value'] for limit in rule['limit'])
        return kept, 0 if cut else kept

    def _line_bytes(self, entry, lines):
        node = self.nodes.get(entry['node']) if entry['node'] is not None else None
        return ((node or {}).get('lineBytes') or {}).get(str(lines))

    def _config_facts(self, path, rule):
        record = (self.facts.get('settings') or {}).get(path)
        if record is not None and record.get('state') == 'read':
            raw = record['facts']
            facts = {key: value for key, value in raw.items() if key not in {'hooks', 'mcp_servers', 'mcp_off'}}
            if raw.get('hooks'):
                facts['hooks'] = [_hook(hook) for hook in raw['hooks']]
            if raw.get('mcp_servers'):
                facts['mcpServers'] = list(raw['mcp_servers'])
                if raw.get('mcp_off'):
                    facts['mcpOff'] = list(raw['mcp_off'])
                if self.name == 'claude-code' and rule['id'] == 'mcp':
                    facts.update(self._approvals(raw['mcp_servers']))
            return facts
        record = (self.facts.get('codex') or {}).get(path)
        if record is not None and record.get('state') == 'read':
            facts = {key: value for key, value in record['facts'].items()
                     if key not in {'projects', 'mcp_servers'} and value != external.CODEX_EMPTY.get(key)}
            if record['facts'].get('mcp_servers'):
                facts['mcpServers'] = list(record['facts']['mcp_servers'])
            if self._users(path):
                facts['trust'] = self._trust()[0] or 'undecided'
            return facts
        return None

    def _approvals(self, names):
        rejected, own, shared = set(), set(), set()
        known = not self._has_managed('claude-managed', CLAUDE_SETTINGS)
        for layer, record, read in self._claude_layers():
            if not read:
                known = False
                continue
            rejected.update(record['facts'].get('disabledMcpjsonServers') or ())
            (own if layer == 'user' else shared).update(record['facts'].get('enabledMcpjsonServers') or ())
        every, layer, _ = self._setting('enableAllProjectMcpServers')
        if every is True:
            (own if layer == 'user' else shared).update(names)
        found = {'mcpRejected': [name for name in names if name in rejected],
                 'mcpApproved': [name for name in names if name not in rejected and name in own],
                 'mcpApprovedIfTrusted': [name for name in names if name not in rejected and name not in own and name in shared],
                 'mcpPending': [name for name in names if name not in rejected | own | shared]}
        found = {key: value for key, value in found.items() if value}
        if not known:
            found['mcpApproval'] = 'unknown'
        return found

    def _report(self, code, paths=()):
        self.reported.setdefault(code, [])
        self.reported[code] += [path for path in paths if path not in self.reported[code]]

    def _decide(self, rule, file):
        states = [(code, self._state(code, rule, file)) for code in rule['condition']]
        unmet = next((code for code, state in states if state == 'unmet'), None)
        if unmet is not None and unmet not in NEVER and unmet != INVOKED and unmet not in DROPPED:
            return None
        return states, unmet

    def _would_be(self, rule, file):
        pattern = rule['patterns'][file['pattern']]
        if rule['anchor'] == 'below-start':
            pattern = pattern.removeprefix('**/')
        found = [other for other in self.table['rules'] if other is not rule and other['anchor'] in WORKING and pattern in other['patterns']]
        known = [other for other in found if other['load'] != 'unknown']
        if not known:
            return None
        cases, chosen = [], None
        for other in found:
            taken = {**file, 'pattern': other['patterns'].index(pattern)}
            decided = self._decide(other, taken)
            if decided is None:
                continue
            if other['load'] == 'unknown':
                self._report(other['unknown'], [file['path']])
                cases.append((other['unknown'], 'unknown'))
                continue
            chosen = (other, taken, [*decided[0], *cases], decided[1])
            break
        if chosen is None:
            chosen = (known[0], {**file, 'pattern': known[0]['patterns'].index(pattern)}, cases, None)
        nested = None
        if rule['anchor'] == 'below-start':
            folder = file['holder']
            while posixpath.basename(folder) in CONFIG_FOLDERS:
                folder = posixpath.dirname(folder)
            if folder != self.cwd:
                chosen[1]['holder'] = folder
                nested = next((other for other in self.table['rules'] if other['anchor'] in {'below', 'below-root'}
                               and other['load'] not in {'unknown', 'never'} and kind(other['id']) == kind(chosen[0]['id'])), None)
        return (*chosen, nested)

    def _noted(self, rule, file):
        found = []
        for note in self.table['notes']:
            patterns = harness.NOTE_RULES.get(note, {}).get(rule['id'], ())
            if patterns is None or file['pattern'] < len(rule['patterns']) and rule['patterns'][file['pattern']] in patterns:
                found.append((note, 'unknown'))
        return found

    def _apply(self):
        sections = {section: [] for section in SECTIONS}
        named = set()
        moved = self._memory_moved()
        for position, rule in enumerate(self.table['rules']):
            for file in self._matches(rule):
                if file['path'] in named:
                    continue
                decided = self._decide(rule, file)
                if decided is None:
                    continue
                named.add(file['path'])
                (states, unmet), owner = decided, rule
                nested = None
                if rule['load'] == 'unknown':
                    self._report(rule['unknown'], [file['path']])
                    found = self._would_be(rule, file)
                    if found is None:
                        continue
                    owner, file, states, unmet, nested = found
                    states = [*states, (rule['unknown'], 'unknown')]
                if unmet in DROPPED or file.get('dropped'):
                    continue
                load, reason, trigger = owner['load'], owner['reason'], owner['trigger']
                if nested is not None:
                    load, reason, trigger = nested['load'], nested['reason'], nested['trigger']
                if unmet == INVOKED:
                    load, trigger = 'demand', 'invoke'
                elif unmet is not None:
                    load, reason = 'never', file.get('reason') or NEVER[unmet]
                if load == owner['load'] or nested is not None and load == nested['load']:
                    states = [*states, *self._noted(owner, file)]
                if owner['anchor'] == 'memory':
                    load, reason, trigger = self._memory(owner, file, load, reason, trigger, states, moved)
                entry = self._entry(rule, file, load, states, None if owner is rule else owner['id'])
                if owner is not rule:
                    entry['grade'] = 'inferred'
                entry['_sort'] = (position, file['chain'], file['pattern'], file['path'])
                entry['_file'] = file
                if load == 'start':
                    if owner['layer']:
                        entry['layer'] = owner['layer']
                    elif owner['order'] is not None:
                        group, step = owner['order'] if type(owner['order']) is tuple else (owner['order'], 0)
                        entry['_order'] = (group, file['chain'], step, file['pattern'], file['path'])
                elif load == 'demand':
                    entry['trigger'] = self._trigger(nested or owner, file, trigger)
                    if reason and owner['anchor'] == 'memory':
                        entry['reason'] = reason
                elif load == 'description' and entry['kind'] in INVOKED_KINDS:
                    entry['body'] = {'trigger': 'invoke'}
                elif load == 'config':
                    facts = self._config_facts(file['path'], owner)
                    keys = harness.FOREIGN_CONFIG_KEYS.get(self.name, {}).get(owner['id'])
                    if facts and keys is not None:
                        facts = _foreign(facts, keys, harness.FOREIGN_HOOK_EVENTS.get(self.name))
                    if facts:
                        entry['facts'] = facts
                elif load == 'never':
                    entry['reason'] = reason
                    if file.get('maskedBy') and unmet is not None:
                        entry['maskedBy'] = file['maskedBy']
                sections[load].append(entry)
        return sections

    def _memory_moved(self):
        if self.name != 'claude-code':
            return False
        return any(record is not None and known and 'autoMemoryDirectory' in record['facts']
                   for layer, record, known in self._claude_layers() if layer != 'user')

    def _memory(self, rule, file, load, reason, trigger, states, moved):
        about = next((item for item in self.memories if item['folder'] == file['folder']), {})
        if about.get('grade') == 'inferred':
            file['inferred'] = True
        if moved or self.memory_elsewhere and about.get('via') != 'setting':
            states.append(('memory-location', 'unknown'))
        if load == 'demand' and rule['trigger'] == 'listed':
            reached = self._listed(file['folder'])
            if reached is None:
                self.partial['demand'] = True
            elif file['path'] not in reached[1]:
                return load, 'cited-past-cut' if file['path'] in reached[2] else 'no-trigger', 'model-decision'
            elif file['path'] not in reached[0]:
                states.append(('cited-within-cut', 'unknown'))
        return load, reason, trigger

    def _imports(self, sections):
        start, never = sections['start'], sections['never']
        if self.name != 'claude-code':
            return start
        if not (self.model['stats'].get('relations') or {}).get('complete', True):
            self.partial['start'] = True
        targets, elsewhere = {}, {}
        for edge in self.model['edges']:
            if edge['kind'] != 'import':
                continue
            if harness.loaded_import(edge):
                targets.setdefault(edge['source'], []).append((edge.get('line') or 0, edge['target']))
            elif (self.nodes.get(edge['target']) or {}).get('status') == 'resolved' and self.nodes[edge['target']]['kind'] != 'directory':
                elsewhere.setdefault(edge['source'], []).append((edge.get('line') or 0, edge['target'], harness.import_path(edge)))
        seen = {entry['path'] for entry in start}
        listed = {entry['path'] for section in ('description', 'demand', 'config') for entry in sections[section]}
        left = {entry['path']: entry for entry in never}
        result = []

        def follow(importer, hops, user):
            record = self.nodes.get(importer)
            if record is None or record.get('analysis') != 'parsed':
                self.partial['start'] = True
                return
            for _, target in sorted(targets.get(importer, ())):
                found = self.nodes.get(target)
                if target in seen or found is None or found['kind'] == 'directory':
                    continue
                if target in left and left[target].get('reason') == 'excluded':
                    continue
                seen.add(target)
                if found['status'] == 'missing':
                    continue
                file = {'path': target, 'node': found, 'listed': None, 'folder': posixpath.dirname(target), 'chain': 0, 'pattern': 0, 'holder': None}
                states = [] if user or _inside(target, self.cwd) else [('import-approval', 'unknown')]
                entry = self._entry(IMPORT, file, 'start', states)
                entry['via'] = {'importedBy': importer, 'hops': hops}
                entry['_file'] = file
                result.append(entry)
                if found['status'] != 'resolved':
                    self.partial['start'] = True
                    if found['status'] == 'excluded':
                        self._report('import-excluded', [target])
                    continue
                if target in left:
                    never.remove(left.pop(target))
                if hops < harness.IMPORT_HOPS:
                    follow(target, hops + 1, user)
            for _, target, path in sorted(elsewhere.get(importer, ())):
                if target in seen or target in left or target in listed:
                    continue
                file = {'path': target, 'node': self.nodes[target], 'listed': None}
                entry = self._entry(IMPORT, file, 'never', [])
                entry.update(reason='import-elsewhere', pointsTo=path, _sort=(len(self.table['rules']), 0, 0, target))
                never.append(entry)
                left[target] = entry

        for entry in start:
            result.append(entry)
            if 'layer' not in entry and entry['origin'] != 'memory' and not undocumented(entry):
                follow(entry['path'], 1, entry['origin'] == 'user')
        return result

    def _hook_outputs(self):
        if self.name != 'claude-code':
            return []
        off, _, known = self._setting('disableAllHooks')
        if off is True and known:
            return []
        entries, later = [], []
        for _, record, read in self._claude_layers():
            path = next((key for key, value in (self.facts.get('settings') or {}).items() if value is record), None)
            if not read or path is None:
                continue
            for index, hook in enumerate(record['facts'].get('hooks') or ()):
                if hook.get('event') in harness.HOOK_CONTEXT_SESSION and path not in later:
                    later.append(path)
                holds = _at_startup(hook.get('matcher')) if hook.get('event') == harness.HOOK_CONTEXT_START else False
                if holds is False:
                    continue
                node = self.nodes.get(path)
                entries.append({'id': f'{HOOK_OUTPUT["id"]}:{path}#{index}', 'path': path, 'node': node['id'] if node is not None else None,
                                'rule': HOOK_OUTPUT['id'], 'kind': 'hooks', 'origin': self._origin(path), 'load': 'start',
                                'grade': HOOK_OUTPUT['grade'], 'source': HOOK_OUTPUT['source'], 'bytes': None, 'lines': None,
                                'hook': _hook(hook), '_sort': (0,), '_file': None,
                                **({'conditions': [{'code': 'hook-matcher', 'state': 'unknown'}]} if holds is None else {})})
        if later:
            self._report('hook-output', later)
        return entries

    def _chain_limit(self, rule):
        limit = next((item for item in rule['limit'] if item['scope'] == 'chain' and item['unit'] == 'bytes'), None)
        if limit is None:
            return None, None, True
        value, known = self._codex('project_doc_max_bytes')
        if known and value is None:
            return limit, limit['value'], True
        if not known or type(value) is not int or value < 0:
            return limit, limit['value'], False
        return limit, value, True

    def _cut(self, sections):
        rules = {rule['id']: rule for rule in self.table['rules']}
        used, kept, never = {}, [], sections['never']

        def out(entry, reason):
            entry.pop('order', None)
            never.append({**entry, 'load': 'never', 'reason': reason})

        def cut(entry, by, limit, scope, lines, size):
            entry['cut'] = {'by': by, 'limit': limit['value'] if scope == 'file' else size[1], 'scope': scope, 'keptLines': lines,
                            'keptBytes': size[0], 'grade': limit['grade']}
            never.append({**entry, 'id': entry['id'] + '#cut', 'load': 'never', 'reason': 'cut'})

        for entry in sections['start']:
            rule = rules.get(entry['rule'])
            size, lines = entry['bytes'], entry['lines']
            if rule is None or 'layer' in entry and not rule['limit']:
                kept.append(entry)
                continue
            chain, ceiling, known = self._chain_limit(rule)
            if chain is not None:
                if known and ceiling == 0:
                    out(entry, 'disabled')
                    continue
                spent = used.get(rule['id'], 0)
                if not known or spent is None or size is None:
                    used[rule['id']] = None
                    self.partial['start'] = True
                elif spent >= ceiling:
                    out(entry, 'budget')
                    continue
                else:
                    used[rule['id']] = min(ceiling, spent + size)
                    if spent + size > ceiling:
                        cut(entry, 'bytes', chain, 'chain', None, (ceiling - spent, ceiling))
            skipped = False
            for limit in rule['limit']:
                if limit['scope'] != 'file' or 'cut' in entry:
                    continue
                measured = lines if limit['unit'] == 'lines' else size if limit['unit'] == 'bytes' else None
                if limit['unit'] in {'lines', 'bytes'} and measured is None:
                    continue
                if limit['effect'] == 'skip' and measured is not None and measured > limit['value']:
                    skipped = True
                elif limit['effect'] == 'cut' and limit['unit'] == 'lines' and measured > limit['value']:
                    held = self._line_bytes(entry, limit['value'])
                    over = next((item for item in rule['limit'] if item['scope'] == 'file' and item['unit'] == 'bytes' and item['effect'] == 'cut'
                                 and held is not None and held > item['value']), None)
                    if over is not None:
                        cut(entry, 'bytes', over, 'file', None, (over['value'], None))
                    else:
                        cut(entry, 'lines', limit, 'file', limit['value'], (held, None))
                elif limit['effect'] == 'cut' and limit['unit'] == 'bytes' and measured > limit['value']:
                    cut(entry, 'bytes', limit, 'file', None, (limit['value'], None))
                elif limit['effect'] != 'skip' and (measured is None or limit['effect'] is None and measured > limit['value']):
                    if size is None or size > limit['value']:
                        self.partial['start'] = True
            if skipped:
                out(entry, 'budget')
            else:
                kept.append(entry)
        sections['start'] = kept
        aggregate = self._budget()
        if aggregate and aggregate['by'] == 'tokens' and sum(entry['bytes'] or 0 for entry in kept) > aggregate['limit']:
            self.partial['start'] = True

    def _budget(self):
        for rule in self.table['rules']:
            for limit in rule['limit'] if rule['load'] == 'start' else ():
                if limit['scope'] == 'chain' and limit['unit'] == 'bytes':
                    _, value, known = self._chain_limit(rule)
                    return {'by': 'bytes', 'limit': value, 'measured': known}
                if limit['scope'] == 'chain' and limit['unit'] == 'tokens':
                    return {'by': 'tokens', 'limit': limit['value'], 'measured': False}
        return None

    def _order_basis(self):
        ordered = [rule for rule in self.table['rules'] if rule['load'] == 'start' and rule['order'] is not None]
        if not ordered:
            return 'none'
        return 'observed' if all(rule['grade'] == 'observed' for rule in ordered) else 'documented'

    def _totals(self, sections):
        cut_folders = [folder for folder in _chain(self.root, self.cwd) if (self.nodes[folder].get('listing') or 'complete') != 'complete']
        partial = bool(cut_folders) or self.root in (self.facts.get('truncated') or ())
        partial = partial or any(item.get('truncated') and self.name in item['harness'] and self.root in item['linkedTo']
                                 for item in self.lists.values())
        for item in self.facts.get('unknown') or ():
            if item.get('code') in EXTERNAL and item['code'] != 'above-unread' and self._about(item, ()):
                if item['code'] in {'external-refused', 'external-truncated'}:
                    partial = True
                self.partial['start'] = True
        if any(code in EXTERNAL and self.name in EXTERNAL_HARNESSES.get(code, ()) for code in self.repository_unknown):
            self.partial['start'] = True
        if any((self.nodes[path].get('listing') or 'complete') != 'complete' for path in self._folders_below()):
            self.partial['demand'] = True
        totals = {}
        for section in COUNTED:
            counted = [entry for entry in sections[section] if not any(item['state'] == 'unknown' for item in entry.get('conditions', ()))]
            size = 0
            complete = not partial and not self.partial[section] and len(counted) == len(sections[section])
            for entry in counted:
                cut = entry.get('cut')
                if cut is not None and cut['keptBytes'] is None:
                    complete = False
                size += cut['keptBytes'] if cut is not None and cut['keptBytes'] is not None else entry['bytes'] or 0
                complete = complete and entry['bytes'] is not None
            totals[section] = {'files': sum('hook' not in entry for entry in counted), 'bytes': size, 'complete': complete}
        return totals

    def _folders_below(self):
        prefix = self.cwd.rstrip('/') + '/'
        return [key for key, record in self.nodes.items() if record['kind'] == 'directory' and key.startswith(prefix)]

    def _own_bases(self):
        return {rule['anchor'].partition(':')[2] for rule in self.table['rules'] if rule['anchor'].startswith(('user:', 'managed:'))}

    def _about(self, item, above):
        code, paths, detail = item.get('code'), item.get('paths') or [], item.get('detail') or {}
        own = self._own_bases()
        if code == 'above-unread':
            return bool(above)
        if code in EXTERNAL_HARNESSES:
            if self.name not in EXTERNAL_HARNESSES[code]:
                return False
            if code == 'codex-config-unparsed':
                return True
            about = (self.facts.get('repository') or {}).get(self.root) or {}
            places = {self.root, self.repository, about.get('root'), about.get('main')}
            return any(path in places for path in paths) or code in self.repository_unknown
        if detail.get('base'):
            return detail['base'] in own
        folders = {self.bases.get(base) for base in own}
        chain = set(_chain('/', self.cwd))
        if any(path in folders or path in chain for path in paths):
            return True
        return self.name == 'claude-code' and not any(path in self.bases.values() for path in paths) and not any(
            posixpath.dirname(path) in chain or path in chain for path in paths)

    def _unknown(self, above):
        notices, seen = [], set()

        def add(code, message, paths=()):
            key = (code, tuple(paths))
            if key not in seen:
                seen.add(key)
                notices.append({'code': code, 'message': message, **({'paths': list(paths)} if paths else {})})

        for item in self.facts.get('unknown') or ():
            if item.get('code') in EXTERNAL and self._about(item, above):
                paths = above if item['code'] == 'above-unread' else item.get('paths') or []
                given = {'reason': str((item.get('detail') or {}).get('reason') or 'unreadable')} if item['code'] == 'external-refused' else {}
                add(item['code'], say(EXTERNAL[item['code']], **given), paths)
        for code in self.repository_unknown:
            if code in EXTERNAL and self.name in EXTERNAL_HARNESSES.get(code, ()) and not any(found == code for found, _ in seen):
                add(code, say(EXTERNAL[code]), [self.root])
        for code, paths in self.reported.items():
            add(code, harness.unknown(code), paths)
        return notices

    def _data_unknowns(self):
        codes = {rule['unknown'] for rule in self.table['rules'] if rule['unknown']}
        if 'worktree-main-checkout' in codes and self.worktree:
            self._report('worktree-main-checkout', [self.repository])
            self.partial['description'] = True
        if 'codex-root-markers' in codes:
            for record, present in self._codex_files('project_root_markers'):
                markers = record['facts'].get('project_root_markers') if present and record.get('state') == 'read' else None
                if markers is not None and markers != ['.git']:
                    self._report('codex-root-markers')
                    self.partial['start'] = True

    def answer(self):
        sections = self._apply()
        basis = self._order_basis()
        start = sections['start']
        layers = sorted((entry for entry in start if 'layer' in entry), key=lambda entry: (harness.LAYERS.index(entry['layer']), entry['_sort']))
        ordered = sorted((entry for entry in start if 'layer' not in entry),
                         key=lambda entry: (undocumented(entry), entry.get('_order') or (0, *entry['_sort'])))
        sections['start'] = layers + ordered
        self._cut(sections)
        if basis != 'none':
            for number, entry in enumerate((entry for entry in sections['start'] if 'layer' not in entry and not undocumented(entry)), 1):
                entry['order'] = number
        sections['start'] = self._imports(sections)
        sections['start'] += self._hook_outputs()
        for section in SECTIONS[1:]:
            sections[section].sort(key=lambda entry: (entry['_sort'], entry['id']))
        self._data_unknowns()
        above = sorted({entry['path'] for entries in sections.values() for entry in entries if entry['path'] in self.unread})
        unknown = self._unknown(above)
        self._mark(sections, unknown)
        totals = self._totals(sections)
        for entries in sections.values():
            for index, entry in enumerate(entries):
                entries[index] = {key: value for key, value in entry.items() if not key.startswith('_')}
        return {'version': VERSION, 'harness': self.name, 'table': f'{self.name}@{self.table["version"]}', 'cwd': self.cwd, 'root': self.root,
                'repository': self.repository, 'home': self.home, 'orderBasis': basis, 'budget': self._budget(), **sections, 'totals': totals,
                'unknown': unknown, 'notes': [{'code': code, 'message': harness.note(code)} for code in self.table['notes']]}

    def _mark(self, sections, unknown):
        lines = {}
        for entries in sections.values():
            for entry in entries:
                if 'hook' not in entry:
                    lines.setdefault(entry['path'], []).append(entry)
        for notice in unknown:
            if notice['code'] in MAYBE:
                continue
            for path in notice.get('paths') or ():
                for entry in lines.get(path, ()):
                    conditions = entry.setdefault('conditions', [])
                    if not any(item['code'] == notice['code'] for item in conditions):
                        conditions.append({'code': notice['code'], 'state': 'unknown'})
        for entries in sections.values():
            for entry in entries:
                for item in entry.get('conditions', ()):
                    if item['state'] == 'unknown':
                        item['message'] = say(UNSURE[item['code']])
