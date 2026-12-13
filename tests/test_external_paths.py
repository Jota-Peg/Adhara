import builtins
import contextlib
import fnmatch
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from server import external, harness, protected  # noqa: E402
from server.scanner import account_home  # noqa: E402


def could_match(segments, parts):
    if not parts:
        return True
    if not segments:
        return False
    head, rest = segments[0], segments[1:]
    if head == '**':
        return could_match(rest, parts) or could_match(segments, parts[1:])
    return fnmatch.fnmatchcase(parts[0], head) and could_match(rest, parts[1:])


def within(path, folder):
    return path == folder or path.startswith(folder.rstrip('/') + '/')


def fingerprint(base):
    result = {}
    for folder, folders, files in os.walk(base):
        for name in folders + files:
            path = os.path.join(folder, name)
            info = os.lstat(path)
            result[path] = (stat.S_IFMT(info.st_mode), info.st_size, info.st_mtime_ns)
    return result


class Spy:
    def __init__(self):
        self.calls = []

    @staticmethod
    def where(path, dir_fd=None):
        if isinstance(path, int):
            return os.readlink(f'/proc/self/fd/{path}')
        path = os.fsdecode(os.fspath(path))
        if dir_fd is not None and not os.path.isabs(path):
            return os.path.join(os.readlink(f'/proc/self/fd/{dir_fd}'), path)
        return os.path.abspath(path)

    def __enter__(self):
        if not os.path.isdir('/proc/self/fd'):
            raise unittest.SkipTest('the spy names a descriptor by /proc')
        self.stack = contextlib.ExitStack()
        for name in ('lstat', 'stat', 'scandir', 'listdir', 'open'):
            def wrapper(*args, _real=getattr(os, name), _name=name, **kwargs):
                path = args[0] if args else kwargs.get('path', '.')
                flags = args[1] if _name == 'open' and len(args) > 1 else kwargs.get('flags', 0)
                self.calls.append((_name, self.where(path, kwargs.get('dir_fd')), flags))
                return _real(*args, **kwargs)
            self.stack.enter_context(mock.patch.object(os, name, wrapper))
        real_open = builtins.open

        def opener(file, *args, **kwargs):
            if not isinstance(file, int):
                self.calls.append(('builtins.open', self.where(file), 0))
            return real_open(file, *args, **kwargs)
        self.stack.enter_context(mock.patch.object(builtins, 'open', opener))
        return self

    def __exit__(self, *exc):
        self.stack.close()

    def paths(self, *operations):
        return [path for operation, path, _ in self.calls if not operations or operation in operations]

    def listed(self):
        return self.paths('scandir', 'listdir')

    def read(self):
        return [path for operation, path, flags in self.calls
                if operation == 'builtins.open' or operation == 'open' and not flags & os.O_DIRECTORY]


class Home(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-external-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.home.mkdir()
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        variables = mock.patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        self.state = self.base / 'state'
        self.state.mkdir()
        self.managed = {name: self.base / 'etc' / name for name in external.MANAGED_PATHS}
        for name, value in (('CEILING', str(self.base)), ('MANAGED_PATHS', {name: str(path) for name, path in self.managed.items()})):
            patcher = mock.patch.object(external, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.claude = self.home / '.claude'
        self.project = self.home / 'w' / 'proj'
        self.project.mkdir(parents=True)

    def write(self, path, text='x'):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text if isinstance(text, bytes) else text.encode())
        return path

    def collect(self, *roots, environ=None):
        return external.collect([str(root) for root in roots or [self.project]], [str(self.state)], environ)

    def memory_folder(self, source=None):
        return self.claude / 'projects' / external.memory_slug(str(source or self.project)) / 'memory'

    def lists(self, result, role=None):
        return {entry['base']: entry for entry in result['lists'] if role is None or entry['role'] == role}

    def codes(self, result):
        return [item['code'] for item in result['unknown']]


class BaseTests(Home):
    def test_the_bases_are_the_folders_of_the_home_and_of_the_system(self):
        for name in harness.USER_BASES:
            (self.home / f'.{name}').mkdir()
        self.managed['codex-managed'].mkdir(parents=True)
        found = external.bases([str(self.state)])
        self.assertEqual(found['refused'], [])
        self.assertEqual(found['bases'], {**{name: str(self.home / f'.{name}') for name in harness.USER_BASES},
                                          'codex-managed': str(self.managed['codex-managed'])})

    def test_a_folder_that_links_elsewhere_is_read_where_it_resolves(self):
        dotfiles = self.home / 'dotfiles' / 'claude'
        self.write(dotfiles / 'CLAUDE.md', '# Dotfiles\n')
        self.claude.symlink_to(dotfiles)
        self.assertEqual(external.bases()['bases']['claude'], str(dotfiles))
        users = self.lists(self.collect(), 'user')
        self.assertEqual([item['path'] for item in users[str(dotfiles)]['files']], [str(dotfiles / 'CLAUDE.md')])

    def test_a_base_is_refused_at_the_root_the_home_folder_above_it_in_the_state_or_of_another_owner(self):
        state = self.home / '.local' / 'share' / 'adhara' / 'state'
        (state / 'inner').mkdir(parents=True)
        self.write(self.base / 'file')
        cases = {'/': 'too-wide', str(self.home): 'too-wide', str(self.base): 'too-wide', str(self.home.parent): 'too-wide',
                 str(state): 'app-state', str(state / 'inner'): 'app-state', str(self.state): 'app-state',
                 'relative/path': 'relative', str(self.base / 'missing'): 'absent', str(self.base / 'file'): 'not-a-folder'}
        for path, reason in cases.items():
            with self.subTest(path=path), self.assertRaises(external.Refused) as caught:
                external.checked_base(path, 'user', [str(self.state)])
            self.assertEqual(caught.exception.reason, reason)
        (self.base / 'other').mkdir()
        with mock.patch.object(os, 'geteuid', return_value=os.geteuid() + 1), self.assertRaises(external.Refused) as caught:
            external.checked_base(str(self.base / 'other'))
        self.assertEqual(caught.exception.reason, 'other-owner')
        with mock.patch.object(os, 'geteuid', return_value=os.geteuid() + 1):
            self.assertEqual(external.checked_base(str(self.base / 'other'), 'managed'), str(self.base / 'other'))
        self.claude.symlink_to(self.home)
        found = external.bases()
        self.assertNotIn('claude', found['bases'])
        self.assertEqual(found['refused'], [{'base': 'claude', 'path': str(self.claude), 'reason': 'too-wide'}])

    def test_the_variables_count_only_from_the_environment_absolute_and_checked_and_never_fall_back(self):
        self.write(self.claude / 'CLAUDE.md')
        config = self.base / 'config'
        self.write(config / 'CLAUDE.md')
        self.assertEqual(external.bases(environ={'CLAUDE_CONFIG_DIR': str(config)})['bases']['claude'], str(config))
        self.assertEqual(external.bases(environ={'CLAUDE_CONFIG_DIR': ''})['bases']['claude'], str(self.claude))
        (self.base / 'other').mkdir()
        cases = {'/': 'too-wide', str(self.home): 'too-wide', 'relative': 'relative', '~/x': 'relative',
                 str(self.base / 'missing'): 'absent', str(self.state): 'app-state'}
        for variable, base in (('CLAUDE_CONFIG_DIR', 'claude'), ('CODEX_HOME', 'codex')):
            for value, reason in cases.items():
                with self.subTest(variable=variable, value=value):
                    found = external.bases([str(self.state)], {variable: value})
                    self.assertNotIn(base, found['bases'], 'a refused variable never falls back to the default folder')
                    self.assertEqual(found['refused'], [{'base': base, 'path': value, 'reason': reason}])
            with mock.patch.object(os, 'geteuid', return_value=os.geteuid() + 1):
                self.assertEqual(external.bases(environ={variable: str(self.base / 'other')})['refused'][0]['reason'], 'other-owner')
        self.write(self.claude / 'settings.json', json.dumps({'env': {'CLAUDE_CONFIG_DIR': str(config), 'CODEX_HOME': str(config)}}))
        result = self.collect()
        self.assertEqual(sorted(self.lists(result, 'user')), [str(self.claude)])
        self.assertNotIn(str(config), json.dumps(result))

    def test_the_lists_are_the_rules_of_the_tables_anchored_at_each_base(self):
        for name in (*harness.USER_BASES, *harness.MANAGED_BASES, 'memory'):
            anchor = 'memory' if name == 'memory' else f'managed:{name}' if name in harness.MANAGED_BASES else f'user:{name}'
            expected = {pattern for table in harness.TABLES.values() for rule in table['rules'] if rule['anchor'] == anchor
                        for pattern in rule['patterns']}
            with self.subTest(base=name):
                self.assertEqual(set(external.base_patterns(name)) - set(external.EXTRA_PATTERNS.get(name, ())), expected)
        self.assertEqual(external.base_patterns('memory'), ('MEMORY.md', '*.md'))
        self.assertEqual(external.base_harnesses('claude'), ['claude-code', 'cursor'])
        self.assertEqual(external.base_harnesses('agents'), ['codex', 'cursor', 'antigravity'])


class StaticTests(Home):
    PRIVATE = {'claude': ('.credentials.json', 'history.jsonl', 'x.jsonl', 'rules/x.jsonl', 'projects/-x/memory/MEMORY.md', 'projects/-x/s.jsonl',
                          'plugins/p/CLAUDE.md', 'todos/t.md', 'shell-snapshots/s.md', 'file-history/f.md', 'sessions/s.md'),
               'codex': ('auth.json', 'history.jsonl', 'sessions/2026/a.jsonl', 'log/x.md', 'memories/rollout_summaries/r.md'),
               'gemini': ('oauth_creds.json', 'google_accounts.json', 'antigravity/brain/c/transcript.jsonl', 'antigravity-ide/x.md',
                          'antigravity-cli/history.md', 'tmp/x.md'),
               'agents': ('.claude.json', 'x.jsonl'), 'cursor': ('.claude.json', 'x.jsonl')}

    def test_no_list_starts_with_a_wildcard_or_names_a_private_file_and_the_walk_refuses_them_anyway(self):
        for name in (*harness.USER_BASES, *harness.MANAGED_BASES):
            for pattern in external.base_patterns(name):
                with self.subTest(base=name, pattern=pattern):
                    self.assertIsNone(external.WILDCARD.search(pattern.split('/')[0]))
                    for private in self.PRIVATE.get(name, ()):
                        self.assertFalse(could_match(pattern.split('/'), private.split('/')) and len(pattern.split('/')) == len(private.split('/'))
                                         and fnmatch.fnmatchcase(private, pattern.replace('**/', '*/')), private)
        for name, private in self.PRIVATE.items():
            for relative in private:
                with self.subTest(base=name, relative=relative):
                    self.assertTrue(external.denied(name, relative))
        self.assertFalse(external.denied('gemini', 'antigravity-cli/settings.json'))
        self.assertFalse(external.denied('gemini', 'antigravity-cli/skills/s/SKILL.md'))
        self.assertFalse(external.denied('gemini', 'antigravity-cli', folder=True))
        self.assertFalse(external.denied('codex', 'memories/memory_summary.md'))
        for relative in self.PRIVATE['claude']:
            self.write(self.claude / relative, 'secret')
        with Spy() as spy:
            listing = external.walk_listed(str(self.claude), self.PRIVATE['claude'] + ('rules/*.jsonl',), 'claude')
        self.assertEqual(listing['files'], [])
        self.assertEqual([path for path in spy.paths() if within(path, str(self.claude / 'projects')) or path.endswith('.jsonl')
                          or path.endswith('.credentials.json')], [])
        with self.assertRaises(ValueError):
            external.walk_listed(str(self.claude), ('*.md',))
        with self.assertRaises(ValueError):
            external.walk_listed(str(self.claude), ('**/CLAUDE.md',))

    def test_no_base_of_the_user_and_no_memory_is_the_home_folder(self):
        for name in harness.USER_BASES:
            path, named = external.base_paths()[name]
            self.assertFalse(named)
            self.assertEqual(Path(path).parent, self.home)
        for value in (str(self.home), '~/', str(self.home) + '/.'):
            with self.subTest(value=value):
                self.assertEqual(external.bases(environ={'CLAUDE_CONFIG_DIR': value})['bases'].get('claude'), None)
                found = external.memory(str(self.project), None, {'autoMemoryDirectory': value})
                self.assertIsNone(found['folder'])


class SlugTests(Home):
    def test_the_slug_is_one_dash_per_utf16_unit_outside_letters_and_digits(self):
        cases = {'/tmp/t4/repo': '-tmp-t4-repo', '/tmp/t4/meu projeto_v1.2/ação': '-tmp-t4-meu-projeto-v1-2-a--o',
                 '/x/a/../b c': '-x-a----b-c', '/x/😀': '-x---', '/x/日本': '-x---', '/x/\U0001F600\U0001F600': '-x-----'}
        for path, slug in cases.items():
            with self.subTest(path=path):
                self.assertEqual(external.memory_slug(path), slug)
                self.assertRegex(slug, r'^[A-Za-z0-9-]+$')
        self.assertEqual(external.memory_slug('/' + 'a' * 199), '-' + 'a' * 199)
        self.assertEqual(external.memory_slug('/x/a-b'), external.memory_slug('/x/a/b'))
        self.assertIsNone(external.memory_slug('/' + 'a' * 200))
        self.assertEqual(len(external.memory_slug('/' + 'a' * 197 + '😀')), 200)
        self.assertIsNone(external.memory_slug('/' + 'a' * 198 + '😀'))

    def test_the_memory_is_of_the_repository_root_or_of_the_project_and_never_listed(self):
        names = self.claude / 'projects'
        names.mkdir(parents=True)
        for index in range(100000):
            os.mkdir(names / f'-other-{index}')
        no_repository = external.memory(str(self.project), str(self.claude))
        self.assertEqual((no_repository['source'], no_repository['via'], no_repository['grade']), (str(self.project), 'slug', 'observed'))
        self.assertIsNone(no_repository['folder'])
        self.assertEqual(no_repository['unknown'], [])
        repository = self.home / 'w'
        (repository / '.git').mkdir()
        self.memory_folder(repository).mkdir(parents=True)
        with Spy() as spy:
            found = external.memory(str(self.project), str(self.claude))
        self.assertEqual((found['source'], found['folder']), (str(repository), str(self.memory_folder(repository))))
        self.assertEqual(spy.listed(), [])
        self.assertNotIn(str(names / '-other-0'), spy.paths())

    def test_a_long_path_a_link_and_the_name_variable(self):
        deep = self.home / ('d' * 120) / ('e' * 120)
        deep.mkdir(parents=True)
        found = external.memory(str(deep), str(self.claude))
        self.assertIsNone(found['folder'])
        self.assertEqual(found['unknown'], [{'code': 'memory-slug-hash', 'paths': [str(deep)]}])
        ssh = self.home / '.ssh'
        self.write(ssh / 'id_rsa', 'key')
        for target in (ssh, Path('/etc')):
            with self.subTest(target=target):
                folder = self.memory_folder()
                folder.parent.mkdir(parents=True, exist_ok=True)
                if folder.is_symlink():
                    folder.unlink()
                folder.symlink_to(target)
                with Spy() as spy:
                    found = external.memory(str(self.project), str(self.claude))
                self.assertIsNone(found['folder'])
                self.assertEqual(found['unknown'], [{'code': 'external-refused', 'paths': [str(folder)], 'detail': {'reason': 'link'}}])
                self.assertEqual([path for path in spy.paths() if within(path, str(target))], [])
        named = {'CLAUDE_CONFIG_DIR': str(self.claude), 'CLAUDE_CODE_PROJECT_DIR_NAME': 'team_memory-1'}
        (self.claude / 'projects' / 'team_memory-1' / 'memory').mkdir(parents=True)
        found = external.memory(str(self.project), str(self.claude), environ=named)
        self.assertEqual((found['slug'], found['grade']), ('team_memory-1', 'inferred'))
        for environ in ({'CLAUDE_CODE_PROJECT_DIR_NAME': 'team'}, {**named, 'CLAUDE_CODE_PROJECT_DIR_NAME': '../x'},
                        {**named, 'CLAUDE_CODE_PROJECT_DIR_NAME': 'a' * 65}):
            with self.subTest(environ=environ):
                self.assertEqual(external.memory(str(self.project), str(self.claude), environ=environ)['slug'], external.memory_slug(str(self.project)))

    def test_the_memory_folder_of_the_user_settings_is_checked_like_a_base(self):
        own = self.base / 'notes'
        own.mkdir()
        self.write(self.base / 'file')
        (self.base / 'link').symlink_to(own)
        (self.home / 'mine').mkdir()
        cases = {'/': 'too-wide', str(self.home): 'too-wide', '~/': 'too-wide', str(self.base / 'file'): 'not-a-folder',
                 str(self.base / 'link'): 'link', str(self.state): 'app-state', 'relative': 'relative', '../..': 'relative'}
        for value, reason in cases.items():
            with self.subTest(value=value):
                found = external.memory(str(self.project), str(self.claude), {'autoMemoryDirectory': value}, [str(self.state)])
                self.assertIsNone(found['folder'])
                self.assertEqual(found['unknown'], [{'code': 'external-refused', 'paths': [value], 'detail': {'reason': reason}}])
        with mock.patch.object(os, 'geteuid', return_value=os.geteuid() + 1):
            found = external.memory(str(self.project), str(self.claude), {'autoMemoryDirectory': str(own)})
        self.assertEqual(found['unknown'][0]['detail'], {'reason': 'other-owner'})
        found = external.memory(str(self.project), str(self.claude), {'autoMemoryDirectory': '~/mine'})
        self.assertEqual((found['folder'], found['via'], found['unknown']), (str(self.home / 'mine'), 'setting', []))


class RepositoryTests(Home):
    def worktree(self, back=None, relative=False):
        main = self.home / 'w' / 'main'
        gitdir = main / '.git' / 'worktrees' / 'wt'
        gitdir.mkdir(parents=True)
        tree = self.home / 'w' / 'wt'
        tree.mkdir()
        written = os.path.relpath(gitdir, tree) if relative else str(gitdir)
        self.write(tree / '.git', f'gitdir: {written}\n')
        if back is None:
            back = os.path.relpath(tree / '.git', gitdir) if relative else str(tree / '.git')
        self.write(gitdir / 'gitdir', back + '\n')
        return main, tree

    def test_a_worktree_is_of_its_main_checkout_when_the_main_names_it_back(self):
        for relative in (False, True):
            with self.subTest(relative=relative):
                main, tree = self.worktree(relative=relative)
                found = external.repository(str(tree))
                self.assertEqual(found, {'root': str(tree), 'main': str(main), 'worktree': True, 'unknown': []})
                self.memory_folder(main).mkdir(parents=True, exist_ok=True)
                memory = external.memory(str(tree), str(self.claude))
                self.assertEqual((memory['folder'], memory['via'], memory['source']), (str(self.memory_folder(main)), 'worktree', str(main)))
                shutil.rmtree(main)
                shutil.rmtree(tree)

    def test_a_worktree_the_main_does_not_name_back_is_not_tied_to_its_memory(self):
        main, tree = self.worktree(back=str(self.home / 'elsewhere' / '.git'))
        self.memory_folder(main).mkdir(parents=True)
        self.assertEqual(external.repository(str(tree))['unknown'], ['memory-worktree-unverified'])
        memory = external.memory(str(tree), str(self.claude))
        self.assertIsNone(memory['folder'])
        self.assertEqual(memory['unknown'], [{'code': 'memory-worktree-unverified', 'paths': [str(tree)]}])
        (main / '.git' / 'worktrees' / 'wt' / 'gitdir').write_text(str(tree / '.git') + '\n')
        self.assertEqual(external.repository(str(tree))['main'], str(main))
        with mock.patch.object(os, 'geteuid', return_value=os.geteuid() + 1):
            self.assertEqual(external.repository(str(tree))['unknown'], ['memory-worktree-unverified'])

    def test_a_git_file_that_is_hostile_is_read_only_as_text_and_only_4_kib_of_it(self):
        git = self.project / '.git'
        cases = {'gitdir: /etc': b'gitdir: /etc\n', 'binary': bytes(range(256)) * 4, 'large': b'gitdir: ' + b'a' * (10 * 1024 * 1024),
                 'two lines': b'gitdir: /x/.git/worktrees/a\n/y\n', 'no prefix': b'/x/.git/worktrees/a\n',
                 'not a worktree': b'gitdir: ../.git/modules/sub\n'}
        for name, data in cases.items():
            with self.subTest(case=name):
                git.write_bytes(data)
                with Spy() as spy:
                    found = external.repository(str(self.project))
                self.assertEqual(found, {'root': str(self.project), 'main': None, 'worktree': True, 'unknown': ['memory-worktree-unverified']})
                self.assertEqual([path for path in spy.paths() if within(path, '/etc')], [])
                self.assertEqual(spy.read(), [str(git)])

    def test_a_git_fifo_does_not_block_the_reading(self):
        git = self.project / '.git'
        os.mkfifo(git)
        results = []
        reader = threading.Thread(target=lambda: results.append((external.repository(str(self.project)),
                                                                 external._gitfile(str(git), str(self.project), 'gitdir: '))), daemon=True)
        reader.start()
        reader.join(10)
        self.assertFalse(reader.is_alive(), 'a FIFO named .git blocked the reading')
        self.assertEqual(results[0][0]['unknown'], ['memory-worktree-unverified'])
        self.assertIsNone(results[0][1])

    def test_the_home_folder_and_those_above_it_are_never_a_repository(self):
        (self.home / '.git').mkdir()
        found = external.repository(str(self.project))
        self.assertEqual(found, {'root': None, 'main': None, 'worktree': False, 'unknown': ['home-repository']})
        memory = external.memory(str(self.project), str(self.claude))
        self.assertEqual(memory['unknown'], [{'code': 'home-repository', 'paths': [str(self.project)]}])
        (self.home / '.git').rmdir()
        (self.base / '.git').mkdir()
        self.assertEqual(external.repository(str(self.project)), {'root': None, 'main': None, 'worktree': False, 'unknown': []})
        outside = self.base / 'srv' / 'repo' / 'pkg'
        outside.mkdir(parents=True)
        (self.base / 'srv' / 'repo' / '.git').mkdir()
        self.assertEqual(external.repository(str(outside))['root'], str(self.base / 'srv' / 'repo'))


class WalkTests(Home):
    def test_a_list_follows_literal_names_and_lists_only_the_folder_before_a_wildcard(self):
        for relative in ('CLAUDE.md', 'rules/a.md', 'rules/1/2/3/4/5/6/deep.md', 'rules/1/2/3/4/5/6/7/deeper.md', 'rules/.hidden/h.md',
                         'rules/node_modules/n.md', 'rules/.dot.md', 'rules/x.txt', 'skills/s/SKILL.md', 'skills/.system/t/SKILL.md',
                         'agent-memory/a/MEMORY.md', 'unlisted.md', 'other/CLAUDE.md'):
            self.write(self.claude / relative)
        with Spy() as spy:
            listing = external.walk_listed(str(self.claude), external.base_patterns('claude'), 'claude')
        self.assertEqual([item['relative'] for item in listing['files']],
                         ['CLAUDE.md', 'agent-memory/a/MEMORY.md', 'rules/1/2/3/4/5/6/deep.md', 'rules/a.md', 'skills/s/SKILL.md'])
        self.assertEqual({item['kind'] for item in listing['files']}, {'file'})
        self.assertEqual(listing['files'][0]['size'], 1)
        self.assertFalse(listing['truncated'])
        self.assertNotIn(str(self.claude), spy.listed(), 'the base itself is never listed')
        for path in spy.paths():
            self.assertFalse(within(path, str(self.claude / 'other')) or path.endswith(('unlisted.md', '.hidden/h.md', 'node_modules/n.md')), path)
        self.assertEqual(spy.read(), [], 'a list reads no content')
        self.write(self.home / '.agents' / '.x' / 'SKILL.md')
        self.assertEqual(external.walk_listed(str(self.home / '.agents'), ('.x/SKILL.md',))['files'][0]['relative'], '.x/SKILL.md')

    def test_a_link_in_a_list_is_an_item_and_never_followed(self):
        target = self.base / 'target'
        self.write(target / 'r.md', '# Outside\n')
        self.write(target / 'SKILL.md')
        self.claude.mkdir()
        (self.claude / 'CLAUDE.md').symlink_to(target / 'r.md')
        (self.claude / 'rules').symlink_to(target)
        (self.claude / 'skills').mkdir()
        (self.claude / 'skills' / 'linked').symlink_to(target)
        with Spy() as spy:
            listing = external.walk_listed(str(self.claude), external.base_patterns('claude'), 'claude')
        self.assertEqual([(item['relative'], item['kind'], item['size']) for item in listing['files']],
                         [('CLAUDE.md', 'symlink', None), ('rules', 'symlink', None), ('skills/linked', 'symlink', None)])
        self.assertEqual([path for path in spy.paths() if within(path, str(target))], [])

    def test_a_folder_swapped_for_a_link_between_seeing_and_opening_it_is_not_entered(self):
        target = self.base / 'target'
        self.write(target / 'secret.md')
        self.write(target / 'x' / 'SKILL.md')
        self.write(self.claude / 'rules' / 'a.md')
        self.write(self.claude / 'skills' / 'x' / 'SKILL.md')
        patterns = ('rules/**/*.md', 'skills/*/SKILL.md')
        self.assertEqual(len(external.walk_listed(str(self.claude), patterns, 'claude')['files']), 2)
        real_lstat, real_scandir = os.lstat, os.scandir

        def swap(path):
            os.rename(path, str(path) + '.moved')
            os.symlink(target, path)

        def lstat(path, *args, dir_fd=None, **kwargs):
            info = real_lstat(path, *args, dir_fd=dir_fd, **kwargs)
            if path == 'rules' and dir_fd is not None:
                swap(self.claude / 'rules')
            return info

        def scandir(path='.'):
            entries = list(real_scandir(path))
            if isinstance(path, int) and os.readlink(f'/proc/self/fd/{path}') == str(self.claude / 'skills'):
                swap(self.claude / 'skills' / 'x')
            return contextlib.nullcontext(iter(entries))
        with mock.patch.object(os, 'lstat', lstat), mock.patch.object(os, 'scandir', scandir):
            listing = external.walk_listed(str(self.claude), patterns, 'claude')
        self.assertEqual(listing['files'], [])

    def test_the_walk_stops_at_its_budget_and_says_so(self):
        rules = self.claude / 'rules'
        rules.mkdir(parents=True)
        for index in range(10000):
            (rules / f'r{index:05}.md').write_text('x')
        listing = external.walk_listed(str(self.claude), ('rules/**/*.md',))
        self.assertEqual((len(listing['files']), listing['truncated'], listing['entries']), (10000, False, 10000))
        with mock.patch.object(external, 'MAX_ENTRIES', 5000):
            listing = external.walk_listed(str(self.claude), ('rules/**/*.md',))
            self.assertEqual((len(listing['files']), listing['truncated']), (5000, True))
            result = self.collect()
        self.assertIn({'code': 'external-truncated', 'paths': [str(self.claude)]}, result['unknown'])
        self.assertTrue(self.lists(result)[str(self.claude)]['truncated'])
        for index in range(5):
            (self.claude / 'commands' / f'c{index}').mkdir(parents=True)
        with mock.patch.object(external, 'MAX_FOLDERS', 3):
            listing = external.walk_listed(str(self.claude), ('commands/**/*.md',))
        self.assertEqual((listing['folders'], listing['truncated']), (3, True))


class AboveTests(Home):
    def setUp(self):
        super().setUp()
        self.project = self.home / 'a' / 'b' / 'proj'
        self.project.mkdir(parents=True)
        for folder in (self.base, self.home, self.home / 'a', self.home / 'a' / 'b'):
            for name in ('CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.claude/rules/r.md', '.claude/skills/s/SKILL.md', '.claude/settings.local.json',
                         '.codex/config.toml', 'TEAM.md', '.agents/rules/g.md'):
                self.write(folder / name, '# Above\n')

    def test_only_the_folders_strictly_below_the_home_folder_are_read(self):
        with Spy() as spy:
            result = self.collect()
        above = self.lists(result, 'above')
        self.assertEqual(sorted(above), [str(self.home / 'a'), str(self.home / 'a' / 'b')])
        self.assertEqual({path: [item['relative'] for item in entry['files']] for path, entry in above.items()},
                         {str(folder): ['.claude/rules/r.md', 'AGENTS.md', 'CLAUDE.md'] for folder in (self.home / 'a', self.home / 'a' / 'b')})
        self.assertEqual(above[str(self.home / 'a')]['linkedTo'], [str(self.project)])
        self.assertEqual(above[str(self.home / 'a')]['harness'], ['claude-code'])
        unread = next(item for item in result['unknown'] if item['code'] == 'above-unread')
        self.assertEqual(unread['paths'], sorted(str(folder / name) for folder in (self.base, self.home) for name in ('AGENTS.md', 'CLAUDE.md')))
        for folder in (self.home, self.base, Path('/')):
            self.assertNotIn(str(folder), spy.listed())
        self.assertEqual(spy.read(), [str(self.home / '.codex' / 'config.toml')])

    def test_inside_a_repository_the_chains_of_the_repository_add_their_names_and_the_fallback(self):
        (self.home / 'a' / '.git').mkdir()
        plan = {folder: (read, lists) for folder, read, lists in external.above_plan(str(self.project), fallback=['TEAM.md', '../x', '*.md', 'a/b'])}
        read, lists = plan[str(self.home / 'a')]
        self.assertTrue(read)
        self.assertEqual(sorted(lists), ['antigravity', 'claude-code', 'codex'])
        self.assertIn('.claude/settings.local.json', lists['claude-code'])
        self.assertIn('TEAM.md', lists['codex'])
        self.assertNotIn('../x', lists['codex'])
        self.assertNotIn('.claude/settings.local.json', plan[str(self.home / 'a' / 'b')][1]['claude-code'], 'local settings at the root only')
        self.assertEqual(plan[str(self.home)], (False, {'claude-code': plan[str(self.home)][1]['claude-code']}))
        found = external.above(str(self.project), fallback=['TEAM.md'])
        names = {entry['folder']: [item['relative'] for item in entry['files']] for entry in found['read']}
        self.assertEqual(names[str(self.home / 'a')], ['.agents/rules/g.md', '.claude/rules/r.md', '.claude/settings.local.json',
                                                       '.claude/skills/s/SKILL.md', '.codex/config.toml', 'AGENTS.md', 'CLAUDE.md', 'GEMINI.md', 'TEAM.md'])
        self.assertNotIn('.claude/settings.local.json', names[str(self.home / 'a' / 'b')])

    def test_a_project_outside_the_home_folder_reads_nothing_above_it(self):
        outside = self.base / 'srv' / 'proj'
        outside.mkdir(parents=True)
        self.write(self.base / 'srv' / 'CLAUDE.md')
        with Spy() as spy:
            found = external.above(str(outside))
        self.assertEqual(found['read'], [])
        self.assertEqual([item['path'] for item in found['unread']], [str(self.base / 'AGENTS.md'), str(self.base / 'CLAUDE.md'),
                                                                     str(self.base / 'srv' / 'CLAUDE.md')])
        self.assertEqual(spy.listed(), [])
        self.assertEqual(spy.read(), [])

    def test_the_ceiling_stops_the_walk_up(self):
        self.assertEqual(external.ancestors(str(self.project))[-1], str(self.base))
        self.assertEqual(external.ancestors(str(self.base)), [])
        with mock.patch.object(external, 'CEILING', str(self.home)):
            self.assertEqual(external.ancestors(str(self.project)), [str(self.home / 'a' / 'b'), str(self.home / 'a'), str(self.home)])
        self.assertEqual(external.ancestors('/x/y'), ['/x', '/'])


class CollectTests(Home):
    CANARIES = ('secret.md', '.ssh/id_rsa', '.claude.json', '.claude/.credentials.json', '.claude/history.jsonl', '.codex/auth.json',
                '.codex/sessions/a.jsonl', '.codex/memories/rollout_summaries/r.md', '.gemini/oauth_creds.json',
                '.gemini/antigravity/brain/c/transcript.jsonl', 'w/notes.md')

    def build(self):
        slug = self.memory_folder()
        for relative in self.CANARIES:
            self.write(self.home / relative, 'CANARY-SECRET')
        self.write(slug.parent / 'session.jsonl', 'CANARY-SECRET')
        self.write(slug / 'MEMORY.md', '# Memory\nSee [x](../../../.credentials.json), `.credentials.json`, @~/.claude.json, [[history]].\n')
        self.write(slug / 'topic.md', '# Topic\n')
        self.write(self.claude / 'CLAUDE.md', f'# User\n{self.home}/.claude/.credentials.json\n')
        self.write(self.claude / 'rules' / 'style.md')
        self.write(self.claude / 'skills' / 'review' / 'SKILL.md')
        self.write(self.claude / 'skills' / 'review' / 'scripts' / 'run.md')
        self.write(self.claude / 'settings.json', json.dumps({
            'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': 'TOKEN=CANARY-SECRET ./notify.sh --key CANARY-SECRET'}]}]},
            'env': {'API_KEY': 'CANARY-SECRET'}, 'apiKeyHelper': 'echo CANARY-SECRET'}))
        self.write(self.home / '.codex' / 'AGENTS.md')
        self.write(self.home / '.codex' / 'config.toml', 'model = "CANARY-SECRET"\n[projects."/x"]\ntrust_level = "trusted"\n')
        self.write(self.home / '.codex' / 'memories' / 'memory_summary.md')
        self.write(self.home / '.gemini' / 'GEMINI.md')
        self.write(self.home / '.gemini' / 'antigravity-cli' / 'settings.json', '{}')
        self.write(self.home / '.agents' / 'skills' / 'tool' / 'SKILL.md')
        self.write(self.home / '.cursor' / 'rules' / 'r.mdc')
        self.write(self.home / '.cursor' / 'mcp.json', '{"url": "CANARY-SECRET"}')
        self.write(self.home / 'w' / 'CLAUDE.md', '# Above\n')
        for name in ('claude-managed', 'codex-managed'):
            self.write(self.managed[name] / ('CLAUDE.md' if name == 'claude-managed' else 'config.toml'), 'CANARY-SECRET')
        self.write(self.managed['claude-managed'] / 'managed-settings.json', '{"CANARY": "CANARY-SECRET"}')
        (self.project / '.git').mkdir()

    def places(self, result):
        places = [(entry['base'], external.base_patterns(entry['name']) if entry['role'] in {'user', 'managed'}
                   else external.base_patterns('memory') if entry['role'] == 'memory'
                   else tuple(pattern for items in entry['patterns'].values() for pattern in items)) for entry in result['lists']]
        for folder, read, lists in external.above_plan(str(self.project)):
            places.append((folder, external.literal(tuple(pattern for items in lists.values() for pattern in items))))
        places += [(str(folder), ('.git',)) for folder in (self.project, *map(Path, external.ancestors(str(self.project))))]
        anchors = {str(self.project), str(self.state), str(protected.default_state_dir()), str(protected.legacy_state_dir()),
                   *(entry['base'] for entry in result['lists']), *(str(path) for path in self.managed.values()),
                   *(f'{self.home}/.{name}' for name in harness.USER_BASES), str(self.memory_folder()), *external.homes()}
        return places, {str(folder) for anchor in anchors for folder in (Path(anchor), *Path(anchor).parents)}

    def test_a_reading_touches_only_what_the_lists_name_and_reads_only_the_files_of_facts(self):
        self.build()
        with Spy() as spy:
            result = self.collect()
        places, resolved = self.places(result)
        for path in spy.paths():
            with self.subTest(path=path):
                self.assertFalse(any(within(path, str(self.home / relative)) for relative in self.CANARIES), 'a canary was touched')
                self.assertNotIn('session.jsonl', path)
                if path not in resolved:
                    self.assertTrue(any(within(path, folder) and path != folder and could_match(pattern.split('/'), path[len(folder) + 1:].split('/'))
                                        for folder, patterns in places for pattern in patterns), 'touched outside the lists')
        listed = spy.listed()
        for folder in (self.home, self.base, Path('/'), self.claude, self.claude / 'projects', self.home / '.codex', self.home / 'w'):
            self.assertNotIn(str(folder), listed)
        self.assertIn(str(self.memory_folder()), listed, 'the memory folder lists its own topics')
        self.assertEqual(sorted(set(spy.read())), [str(self.claude / 'settings.json'), str(self.home / '.codex' / 'config.toml'),
                                                   str(self.home / '.cursor' / 'mcp.json')])
        self.assertNotIn('CANARY', json.dumps(result))
        roles = {(entry['role'], entry['name'] or entry['base']): [item['relative'] for item in entry['files']] for entry in result['lists']}
        self.assertEqual(roles, {
            ('user', 'claude'): ['CLAUDE.md', 'rules/style.md', 'settings.json', 'skills/review/SKILL.md'],
            ('user', 'codex'): ['AGENTS.md', 'config.toml', 'memories/memory_summary.md'],
            ('user', 'agents'): ['skills/tool/SKILL.md'],
            ('user', 'cursor'): ['mcp.json', 'rules/r.mdc'],
            ('user', 'gemini'): ['GEMINI.md', 'antigravity-cli/settings.json'],
            ('managed', 'claude-managed'): ['CLAUDE.md', 'managed-settings.json'],
            ('managed', 'codex-managed'): ['config.toml'],
            ('memory', 'claude'): ['MEMORY.md', 'topic.md'],
            ('above', str(self.home / 'w')): ['CLAUDE.md']})
        self.assertEqual(result['facts'][str(self.home / '.codex' / 'config.toml')]['facts']['projects'], {'/x': 'trusted'})
        self.assertEqual(result['facts'][str(self.claude / 'settings.json')]['facts']['hooks'][0]['program'], './notify.sh')
        managed = self.lists(result, 'managed')[str(self.managed['claude-managed'])]
        self.assertEqual([item['size'] for item in managed['files']], [len('CANARY-SECRET'), len('{"CANARY": "CANARY-SECRET"}')])

    def test_with_a_git_folder_in_the_user_folder_nothing_private_is_touched_either(self):
        self.build()
        (self.claude / '.git').mkdir()
        with Spy() as spy:
            self.collect()
        self.assertEqual([path for path in spy.paths() if path.endswith(('.credentials.json', '.jsonl', '.claude.json'))], [])

    def test_a_reading_writes_nothing_and_gives_the_same_answer_twice(self):
        self.build()
        before = fingerprint(self.base)
        first = json.dumps(self.collect(), sort_keys=True)
        self.assertEqual(json.dumps(self.collect(), sort_keys=True), first)
        self.assertEqual(fingerprint(self.base), before)

    def test_a_base_inside_an_opened_project_is_no_list(self):
        self.write(self.claude / 'CLAUDE.md')
        result = self.collect(self.project, self.claude)
        self.assertNotIn(str(self.claude), self.lists(result))
        self.assertEqual(result['merged'], [{'role': 'user', 'name': 'claude', 'path': str(self.claude), 'root': str(self.claude)}])
        self.write(self.home / 'w' / 'CLAUDE.md')
        (self.home / 'w' / '.git').mkdir()
        other = self.home / 'w' / 'other'
        other.mkdir()
        self.write(self.memory_folder(self.home / 'w') / 'MEMORY.md')
        result = self.collect(self.project, other)
        memory = self.lists(result, 'memory')[str(self.memory_folder(self.home / 'w'))]
        self.assertEqual(memory['linkedTo'], sorted([str(self.project), str(other)]))
        self.assertEqual(self.lists(result, 'above')[str(self.home / 'w')]['linkedTo'], sorted([str(self.project), str(other)]))


class EnvironmentTests(unittest.TestCase):
    def test_the_suite_the_isolated_instance_and_playwright_clear_the_variables_external_reads(self):
        self.assertEqual(external.ENV_VARS, ('CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_CODE_PROJECT_DIR_NAME'))
        start = (REPO / '.claude' / 'skills' / 'run-isolated' / 'start.sh').read_text()
        unset = [line.split()[1:] for line in start.splitlines() if line.startswith('unset ')]
        self.assertIn(list(external.ENV_VARS), unset)
        playwright = (REPO / 'playwright.config.ts').read_text()
        listed = re.search(r"for \(const name of \[([^\]]*)\]\)\s*delete process\.env\[name\];", playwright)
        self.assertIsNotNone(listed)
        self.assertEqual(re.findall(r"'([^']+)'", listed.group(1)), list(external.ENV_VARS))
        code = 'import os, tests; print([name for name in os.environ if name in tests.CLEARED])'
        environment = {**os.environ, **{name: '/tmp/x' for name in external.ENV_VARS}}
        output = subprocess.run([sys.executable, '-c', code], cwd=REPO, env=environment, capture_output=True, text=True, check=True).stdout
        self.assertEqual(output.strip(), '[]')
        import tests
        self.assertEqual(tests.CLEARED, external.ENV_VARS)
        self.assertEqual([name for name in external.ENV_VARS if name in os.environ], [])


if __name__ == '__main__':
    unittest.main()
