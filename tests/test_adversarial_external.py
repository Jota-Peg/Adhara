import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import textwrap
import threading
import tracemalloc
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import context  # noqa: E402
import editing  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
import scanner  # noqa: E402
from editing import Refusal  # noqa: E402
from scanner import scan  # noqa: E402
from workspace import Workspace  # noqa: E402
from tests.test_api_context import Fixture as ServerFixture  # noqa: E402
from tests.test_external_paths import Spy, within  # noqa: E402

SECRET = 'canary-SYNTHETIC-0123456789'


class Home(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-adversarial-external-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.home.mkdir()
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        variables = mock.patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        self.managed = {name: self.base / 'etc' / name for name in external.MANAGED_PATHS}
        for name, value in (('CEILING', str(self.base)), ('MANAGED_PATHS', {name: str(path) for name, path in self.managed.items()})):
            patcher = mock.patch.object(external, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.state = self.base / 'state'
        self.state.mkdir()
        protected.configure_state_dir(self.state)
        self.addCleanup(protected.configure_state_dir, None)
        self.states = [str(self.state), str(protected.default_state_dir().resolve())]
        self.claude = self.home / '.claude'
        self.project = self.home / 'w' / 'proj'
        self.write(self.project / 'AGENTS.md', '# Project\n')

    def write(self, path, text='x'):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text if isinstance(text, bytes) else text.encode())
        return path

    def memory(self, source=None):
        return self.claude / 'projects' / external.memory_slug(str(source or self.project)) / 'memory'

    def scan(self, *roots):
        return scan([str(root) for root in roots or [self.project]], external=True, state_dirs=[str(self.state)])

    def nodes(self, model):
        return {node['id']: node for node in model['nodes']}

    def subprocess_env(self):
        return {**{key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT},
                'HOME': str(self.home)}


class DenialOfServiceFindings(Home):
    def test_A1_a_dotted_key_of_a_project_config_toml_costs_memory_in_proportion_to_its_size(self):
        self.write(self.project / '.codex' / 'config.toml', '.'.join(['a'] * 6000) + ' = 1\n')
        tracemalloc.start()
        try:
            model = self.scan()
            peak = tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()
        self.assertLess(peak, 32 * 1024 * 1024)
        self.assertEqual(model['stats']['conventions']['facts']['codex'][str(self.project / '.codex' / 'config.toml')]['state'], 'unparsed')

    def test_A1_an_integer_past_64_bits_in_a_config_toml_is_no_fact_and_stops_no_scan(self):
        self.write(self.project / '.codex' / 'config.toml', 'project_doc_max_bytes = ' + '1' * 5000 + '\n')
        self.write(self.home / '.codex' / 'config.toml', 'project_doc_max_bytes = 9223372036854775808\nmodel = "x"\n')
        codex = self.scan()['stats']['conventions']['facts']['codex']
        for path in (self.project / '.codex' / 'config.toml', self.home / '.codex' / 'config.toml'):
            with self.subTest(path=path):
                self.assertEqual(codex[str(path)]['state'], 'read')
                self.assertIn('project_doc_max_bytes', codex[str(path)]['unknown'])

    def test_A2_a_claude_md_excludes_pattern_of_a_project_is_answered_in_bounded_time(self):
        self.write(self.project / '.claude' / 'settings.json', json.dumps({'claudeMdExcludes': ['**/' * 99 + 'x']}))
        self.write(self.project / 'CLAUDE.md', '# Project\n')
        self.write(self.project / 'a' / 'b' / 'c' / 'd' / 'e' / 'f' / 'CLAUDE.md', '# Deep\n')
        program = textwrap.dedent(f'''
            import sys
            sys.path.insert(0, {str(REPO / 'server')!r})
            import context, external, scanner
            external.CEILING = {str(self.base)!r}
            external.MANAGED_PATHS = {{name: {str(self.base / 'etc')!r} + '/' + name for name in external.MANAGED_PATHS}}
            model = scanner.scan([{str(self.project)!r}], external=True)
            context.resolve(model, 'claude-code', {str(self.project)!r})
            print('answered')
        ''')
        try:
            done = subprocess.run([sys.executable, '-I', '-c', program], env=self.subprocess_env(), capture_output=True, text=True, timeout=10)
        except subprocess.TimeoutExpired:
            self.fail('context.resolve did not answer in 10 s')
        self.assertEqual(done.stdout.strip(), 'answered', done.stderr)

    def test_A2_the_patterns_of_claude_md_excludes_match_by_whole_names(self):
        top = self.project
        self.write(top / 'CLAUDE.md', '# Top\n')
        self.write(top / 'vendor' / 'CLAUDE.md', '# Vendor\n')
        self.write(top / 'vendor' / 'deep' / 'CLAUDE.md', '# Deep\n')
        cases = {('**/vendor/CLAUDE.md',): {'vendor'}, (f'{top}/**/CLAUDE.md',): {'top', 'vendor', 'deep'},
                 (f'{top}/*/CLAUDE.md',): {'vendor'}, (f'{top}/v?ndor/**',): {'vendor', 'deep'}, (f'{top}/vendor/**/**/C*.md',): {'vendor', 'deep'},
                 ('**/vendor',): set(), ('**/' * 97 + 'CLAUDE.md',): {'top', 'vendor', 'deep'}}
        names = {'top': top / 'CLAUDE.md', 'vendor': top / 'vendor' / 'CLAUDE.md', 'deep': top / 'vendor' / 'deep' / 'CLAUDE.md'}
        for patterns, excluded in cases.items():
            with self.subTest(patterns=patterns):
                self.write(top / 'vendor' / 'deep' / '.claude' / 'settings.json', json.dumps({'claudeMdExcludes': list(patterns)}))
                answer = context.resolve(self.scan(), 'claude-code', str(top / 'vendor' / 'deep'))
                left = {entry['path'] for entry in answer['never'] if entry['reason'] == 'excluded'}
                self.assertEqual(left, {str(names[name]) for name in excluded})
        self.write(top / '.claude' / 'settings.json', json.dumps({'claudeMdExcludes': ['/**/a' * (context.MAX_GLOBSTARS + 1)]}))
        answer = context.resolve(self.scan(), 'claude-code', str(top))
        entry = next(entry for entry in answer['start'] if entry['path'] == str(top / 'CLAUDE.md'))
        self.assertIn('not-excluded', [item['code'] for item in entry['conditions'] if item['state'] == 'unknown'])

    def test_A2_the_context_is_computed_outside_the_workspace_lock(self):
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        real, taken = context.resolve, []

        def resolve(model, harness_id, cwd):
            other = threading.Thread(target=lambda: taken.append(workspace.lock.acquire(timeout=5)) or workspace.lock.release())
            other.start()
            other.join()
            return real(model, harness_id, cwd)
        with mock.patch.object(context, 'resolve', resolve):
            first = workspace.context('claude-code', str(self.project))
        self.assertEqual(taken, [True])
        self.assertIs(workspace.context('claude-code', str(self.project)), first)

    def test_M1a_a_hook_of_the_user_settings_ending_in_an_option_does_not_stop_every_scan(self):
        self.write(self.claude / 'settings.json', json.dumps({'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': 'nice -n'}]}]}}))
        try:
            model = self.scan()
        except scanner.ReaderError as exc:
            self.fail(f'the scan failed: {exc}')
        self.assertIn(str(self.claude / 'settings.json'), self.nodes(model))
        hook = model['stats']['conventions']['facts']['settings'][str(self.claude / 'settings.json')]['facts']['hooks'][0]
        self.assertEqual((hook['program'], hook['script']), (None, None))

    def test_M1_a_failure_while_reading_one_base_leaves_that_base_unknown_and_the_project_opens(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        self.write(self.home / '.codex' / 'AGENTS.md', '# Codex user\n')
        config = self.write(self.home / '.codex' / 'config.toml', 'model = "x"\n')
        real = external.walk_listed

        def walk(base, *args, **kwargs):
            if base == str(self.claude):
                raise IndexError('a defect')
            return real(base, *args, **kwargs)
        with mock.patch.object(external, 'walk_listed', walk), mock.patch.object(external, 'codex_config', side_effect=KeyError('x')):
            model = self.scan()
        nodes = self.nodes(model)
        self.assertIn(str(self.project / 'AGENTS.md'), nodes)
        self.assertIn(str(self.home / '.codex' / 'AGENTS.md'), nodes)
        self.assertNotIn(str(self.claude / 'CLAUDE.md'), nodes)
        facts = model['stats']['conventions']['facts']
        for base, path in (('claude', self.claude), ('codex', config)):
            self.assertIn({'code': 'external-refused', 'paths': [str(path)], 'detail': {'reason': 'unreadable', 'base': base}}, facts['unknown'])
        self.assertEqual(facts['codex'][str(config)]['state'], 'unreadable')
        answer = context.resolve(model, 'claude-code', str(self.project))
        self.assertFalse(answer['totals']['start']['complete'])
        self.assertIn('external-refused', [item['code'] for item in answer['unknown']])

    def test_M1b_a_fallback_name_with_a_control_character_does_not_stop_every_scan(self):
        self.write(self.home / '.codex' / 'config.toml', 'project_doc_fallback_filenames = ["A\\tB.md"]\n')
        (self.project / '.git').mkdir()
        self.write(self.project / 'sub' / 'AGENTS.md', '# Sub\n')
        try:
            model = self.scan(self.project / 'sub')
        except scanner.ReaderError as exc:
            self.fail(f'the scan failed: {exc}')
        self.assertEqual([root['path'] for root in model['roots']], [str(self.project / 'sub')])

    def test_M3_the_targets_of_a_file_outside_stop_with_the_relations_they_would_carry(self):
        self.write(self.memory() / 'MEMORY.md', '# Memory\n' + ''.join(f'[a](/z/{index}.md)\n' for index in range(500)))
        with mock.patch.object(scanner, 'MAX_EXTERNAL_EDGES', 50):
            model = self.scan()
        placeholders = [node for node in model['nodes'] if node['status'] == 'external' and node['id'].startswith('/z/')]
        self.assertEqual(len(placeholders), 50)
        self.assertEqual({edge['target'] for edge in model['edges'] if edge['target'].startswith('/z/')}, {node['id'] for node in placeholders})
        self.assertEqual(model['stats']['external']['relations'], {'complete': False, 'omitted': 450, 'max': 50})


class ExposureFindings(Home):
    def test_M2a_the_content_route_does_not_serve_the_env_of_the_user_settings(self):
        settings = self.write(self.claude / 'settings.json', json.dumps({'env': {'ANTHROPIC_API_KEY': SECRET}}))
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        try:
            served = workspace.content(str(settings))
        except ValueError:
            return
        self.assertNotIn(SECRET, json.dumps(served))

    def test_M2b_a_listed_mcp_json_is_not_served_whole(self):
        mcp = self.write(self.home / '.cursor' / 'mcp.json',
                         json.dumps({'mcpServers': {'x': {'url': 'https://example.invalid', 'headers': {'Authorization': f'Bearer {SECRET}'}}}}))
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        try:
            served = workspace.content(str(mcp))
        except ValueError:
            return
        self.assertNotIn(SECRET, json.dumps(served))

    def test_M2c_a_comment_of_the_user_config_toml_does_not_reach_the_snapshot(self):
        self.write(self.home / '.codex' / 'config.toml', f'# OPENAI_API_KEY = "{SECRET}"\nmodel = "x"\n')
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        self.assertNotIn(SECRET, json.dumps(workspace.snapshot(), default=str))


class ProbeAndPersistenceFindings(Home):
    def test_B1_a_git_file_of_the_project_does_not_make_the_server_open_a_path_it_names_outside_home(self):
        outside = self.base / 'net' / 'host'
        self.write(outside / '.git' / 'worktrees' / 'w' / 'gitdir', '/elsewhere/.git\n')
        self.write(self.project / '.git', f'gitdir: {outside}/.git/worktrees/w\n')
        with Spy() as spy:
            self.scan()
        self.assertEqual([path for path in spy.paths() if within(path, str(self.base / 'net'))], [])

    def test_B2_a_note_never_keeps_a_path_named_only_by_a_file_outside_the_projects(self):
        self.write(self.memory() / 'MEMORY.md', '# Memory\n[plan](/opt/private-plan/roadmap.md)\n')
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        self.assertIn('/opt/private-plan/roadmap.md', self.nodes(workspace.model))
        with self.assertRaises(ValueError):
            workspace.note('/opt/private-plan/roadmap.md', 'a note')
        self.assertNotIn('/opt/private-plan', self.state.joinpath('workspace.json').read_text())


class CorrectnessFindings(Home):
    def test_C1_a_session_in_a_nested_repository_is_not_shown_with_the_memory_of_the_opened_root(self):
        (self.project / '.git').mkdir()
        nested = self.project / 'vendor' / 'lib'
        (nested / '.git').mkdir(parents=True)
        self.write(nested / 'README.md', '# Lib\n')
        root_memory = self.write(self.memory() / 'MEMORY.md', '# Root memory\n')
        model = self.scan()
        answer = context.resolve(model, 'claude-code', str(nested))
        claimed = [entry for entry in answer['start'] if entry['path'] == str(root_memory)]
        self.assertTrue(not claimed or any(item['state'] == 'unknown' for entry in claimed for item in entry.get('conditions', ())), claimed)
        self.assertFalse(answer['totals']['start']['complete'])
        self.assertEqual(answer['totals']['start']['files'], len(answer['start']) - len(claimed))
        for folder in (self.project, self.project / 'vendor'):
            with self.subTest(folder=folder):
                entry = next(entry for entry in context.resolve(model, 'claude-code', str(folder))['start'] if entry['path'] == str(root_memory))
                self.assertNotIn('memory-location', [item['code'] for item in entry.get('conditions', ())])

    def test_C1b_a_session_in_a_subfolder_outside_a_repository_is_not_shown_with_the_memory_of_the_opened_root(self):
        self.write(self.project / 'sub' / 'notes.md', '# Notes\n')
        root_memory = self.write(self.memory() / 'MEMORY.md', '# Root memory\n')
        model = self.scan()
        answer = context.resolve(model, 'claude-code', str(self.project / 'sub'))
        claimed = [entry for entry in answer['start'] if entry['path'] == str(root_memory)]
        self.assertTrue(not claimed or any(item['state'] == 'unknown' for entry in claimed for item in entry.get('conditions', ())), claimed)
        self.assertFalse(answer['totals']['start']['complete'])
        at_root = next(entry for entry in context.resolve(model, 'claude-code', str(self.project))['start'] if entry['path'] == str(root_memory))
        self.assertNotIn('memory-location', [item['code'] for item in at_root.get('conditions', ())])

    def test_C1_a_memory_folder_named_by_auto_memory_directory_is_the_same_for_every_working_folder(self):
        moved = self.write(self.home / 'notes' / 'MEMORY.md', '# Moved memory\n')
        self.write(self.claude / 'settings.json', json.dumps({'autoMemoryDirectory': '~/notes'}))
        self.write(self.project / 'sub' / 'notes.md', '# Notes\n')
        entry = next(entry for entry in context.resolve(self.scan(), 'claude-code', str(self.project / 'sub'))['start'] if entry['path'] == str(moved))
        self.assertNotIn('memory-location', [item['code'] for item in entry.get('conditions', ())])


class ReadingGuarantees(Home):
    def private(self):
        paths = [self.claude / '.credentials.json', self.claude / '.claude.json', self.claude / 'history.jsonl',
                 self.claude / 'projects' / 'x' / 'session.jsonl', self.claude / 'sessions' / 'a.md',
                 self.claude / 'rules' / 'auth.json', self.claude / 'agents' / 'run.jsonl',
                 self.home / '.codex' / 'auth.json', self.home / '.codex' / 'history.jsonl', self.home / '.codex' / 'sessions' / 'AGENTS.md',
                 self.home / '.gemini' / 'oauth_creds.json', self.home / '.gemini' / 'google_accounts.json', self.home / '.gemini' / 'tmp' / 'GEMINI.md',
                 self.memory() / 'x.jsonl', self.home / 'w' / 'x.jsonl', self.home / 'w' / '.claude' / 'rules' / 'auth.json']
        for path in paths:
            self.write(path, '{}')
        return [str(path) for path in paths]

    def test_G1_private_names_are_never_touched_and_the_home_folder_is_never_listed(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        self.write(self.claude / 'rules' / 'r.md', '# Rule\n')
        self.write(self.memory() / 'MEMORY.md', '# Memory\n[cred](~/.claude/.credentials.json)\n')
        private = self.private()
        with Spy() as spy:
            model = self.scan()
            Workspace(self.state).open(str(self.project))
        touched = set(spy.paths())
        self.assertEqual(sorted(touched & set(private)), [])
        self.assertEqual([path for path in spy.listed() if path in {str(self.home), '/', str(self.base), str(self.home.parent)}], [])
        self.assertTrue(set(private).isdisjoint(self.nodes(model)))

    def test_G1_a_variable_or_setting_that_names_the_home_folder_or_root_is_refused_without_listing_it(self):
        self.write(self.claude / 'settings.json', json.dumps({'autoMemoryDirectory': '~/'}))
        with mock.patch.dict(os.environ, {'CODEX_HOME': str(self.home)}), Spy() as spy:
            result = external.collect([str(self.project)], [str(self.state)])
        self.assertIn({'base': 'codex', 'path': str(self.home), 'reason': 'too-wide'}, result['refused'])
        self.assertTrue(any(item['code'] == 'external-refused' and item['detail']['reason'] == 'too-wide' for item in result['unknown']))
        self.assertNotIn(str(self.home), spy.listed())
        with mock.patch.dict(os.environ, {'CLAUDE_CONFIG_DIR': '/'}):
            self.assertIn({'base': 'claude', 'path': '/', 'reason': 'too-wide'}, external.collect([str(self.project)], [str(self.state)])['refused'])

    def test_G1_a_managed_folder_gives_presence_and_size_and_is_never_opened_for_content(self):
        files = [self.write(self.managed['claude-managed'] / 'CLAUDE.md', '# Policy\n'),
                 self.write(self.managed['claude-managed'] / 'managed-settings.json', json.dumps({'env': {'K': SECRET}})),
                 self.write(self.managed['codex-managed'] / 'config.toml', f'# {SECRET}\n')]
        with Spy() as spy:
            model = self.scan()
        self.assertEqual([path for path in spy.read() if path in {str(path) for path in files}], [])
        self.assertTrue({str(path) for path in files}.isdisjoint(self.nodes(model)))
        managed = {item['name']: item for item in model['stats']['conventions']['facts']['managed']}
        self.assertEqual({item['relative']: item['size'] for item in managed['claude-managed']['files']},
                         {'CLAUDE.md': 9, 'managed-settings.json': files[1].stat().st_size})
        self.assertNotIn(SECRET, json.dumps(model, default=str))

    def test_G1_above_the_home_folder_only_the_existence_of_fixed_names_is_checked(self):
        outside = self.base / 'srv' / 'proj'
        self.write(outside / 'AGENTS.md', '# Outside home\n')
        above = self.write(self.base / 'srv' / 'CLAUDE.md', f'# {SECRET}\n')
        self.write(self.base / 'srv' / '.claude' / 'rules' / 'r.md', '# Rule\n')
        with Spy() as spy:
            model = self.scan(outside)
        self.assertNotIn(str(above), spy.read())
        self.assertNotIn(str(self.base / 'srv' / '.claude' / 'rules'), spy.listed())
        self.assertIn(str(above), model['stats']['conventions']['facts']['aboveUnread'])
        self.assertNotIn(SECRET, json.dumps(model, default=str))

    def test_G2_no_link_below_a_base_is_followed_and_the_memory_folder_cannot_be_a_link(self):
        target = self.base / 'target'
        self.write(target / 'r.md', f'# {SECRET}\n')
        self.write(target / 'memory' / 'MEMORY.md', f'# {SECRET}\n')
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        (self.claude / 'rules').mkdir(parents=True)
        (self.claude / 'rules' / 'linked').symlink_to(target)
        (self.claude / 'agents').mkdir()
        (self.claude / 'agents' / 'a.md').symlink_to(target / 'r.md')
        self.memory().parent.mkdir(parents=True)
        self.memory().symlink_to(target / 'memory')
        with Spy() as spy:
            model = self.scan()
        self.assertEqual([path for path in spy.paths() if within(path, str(target))], [])
        nodes = self.nodes(model)
        self.assertEqual(nodes[str(self.claude / 'agents' / 'a.md')]['kind'], 'symlink')
        self.assertNotIn(str(self.claude / 'rules' / 'linked' / 'r.md'), nodes)
        self.assertTrue(any(item['code'] == 'external-refused' and item['detail']['reason'] == 'link'
                            for item in model['stats']['conventions']['facts']['unknown']))
        self.assertNotIn(SECRET, json.dumps(model, default=str))

    def test_G2_a_fifo_in_a_list_does_not_block_the_reading(self):
        self.memory().mkdir(parents=True)
        os.mkfifo(self.memory() / 'MEMORY.md')
        model = self.scan()
        self.assertEqual(self.nodes(model)[str(self.memory() / 'MEMORY.md')]['analysis'], 'skipped')

    def test_G3_references_of_a_file_outside_resolve_by_their_text_alone(self):
        self.write(self.base / 'secret' / 'present.md', '# Present\n')
        self.write(self.memory() / 'MEMORY.md', textwrap.dedent(f'''\
            # Memory
            [a]({self.base}/secret/present.md) [b]({self.base}/secret/absent.md)
            [c](../../../../secret/present.md) [d](file://{self.base}/secret/present.md)
            [e](~/.ssh/id_rsa) @{self.base}/secret/present.md
            '''))
        model = scanner.read([str(self.project)], None)
        collected = external.collect([str(self.project)], [str(self.state)])
        with Spy() as spy:
            model = scanner.with_external(model, collected)
        self.assertEqual([path for path in spy.paths() if within(path, str(self.base / 'secret')) or '.ssh' in path], [])
        nodes = self.nodes(model)
        present, absent = nodes[str(self.base / 'secret' / 'present.md')], nodes[str(self.base / 'secret' / 'absent.md')]
        self.assertEqual((present['kind'], present['status']), (absent['kind'], absent['status']))
        self.assertEqual((present['kind'], present['status']), ('unresolved', 'external'))

    def test_G4_the_variables_and_the_memory_folder_never_come_from_a_project(self):
        moved = self.base / 'moved'
        self.write(moved / 'CLAUDE.md', f'# {SECRET}\n')
        self.write(moved / 'memory' / 'MEMORY.md', f'# {SECRET}\n')
        for name in ('settings.json', 'settings.local.json'):
            self.write(self.project / '.claude' / name, json.dumps({'env': {'CLAUDE_CONFIG_DIR': str(moved), 'CODEX_HOME': str(moved)},
                                                                    'autoMemoryDirectory': str(moved / 'memory')}))
        self.write(self.project / '.codex' / 'config.toml', f'[env]\nCODEX_HOME = "{moved}"\n')
        with Spy() as spy:
            model = self.scan()
        self.assertEqual([path for path in spy.paths() if within(path, str(moved))], [])
        self.assertNotIn(SECRET, json.dumps(model, default=str))
        answer = context.resolve(model, 'claude-code', str(self.project))
        self.assertEqual([entry['path'] for section in context.SECTIONS for entry in answer[section] if within(entry['path'], str(moved))], [])

    def test_G6_nothing_outside_goes_to_the_state_the_delta_or_the_audit_report(self):
        self.write(self.claude / 'CLAUDE.md', f'# {SECRET}\n')
        self.write(self.memory() / 'MEMORY.md', f'# {SECRET}\n[x](notes.md)\n')
        self.write(self.memory() / 'notes.md', '# Notes\n')
        self.write(self.home / 'w' / 'CLAUDE.md', f'# {SECRET}\n')
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        workspace.adopt_reference()
        workspace.note(str(self.project / 'AGENTS.md'), 'note')
        with self.assertRaises(ValueError):
            workspace.note(str(self.memory() / 'MEMORY.md'), 'note')
        written = ''.join(path.read_text(errors='replace') for path in self.state.rglob('*') if path.is_file())
        for text in (SECRET, str(self.claude), 'MEMORY.md', str(self.home / 'w' / 'CLAUDE.md')):
            self.assertNotIn(text, written)
        report = subprocess.run([sys.executable, '-I', str(REPO / 'scripts' / 'aae.py'), 'audit', '--root', str(self.project)],
                                env=self.subprocess_env(), capture_output=True, text=True, timeout=120)
        self.assertIn('"kind": "audit"', report.stdout, report.stderr)
        for text in (SECRET, '.claude/projects', 'MEMORY.md', str(self.home / 'w' / 'CLAUDE.md')):
            self.assertNotIn(text, report.stdout)


class EditingGuarantees(Home):
    def setUp(self):
        super().setUp()
        self.settings = self.write(self.claude / 'settings.json', '{"model": "x"}\n')
        self.user_md = self.write(self.claude / 'CLAUDE.md', '# User\n')
        self.unlisted = self.write(self.claude / 'notes.md', '# Not listed\n')
        self.local = self.write(self.claude / 'settings.local.json', '{}\n')
        self.model = self.scan()
        self.editing = {str(self.claude): {'at': 'now', **editing.grant(self.model, str(self.claude), self.states)}}

    def save(self, path, text, base=None):
        root = editing.granting_root(self.model, self.editing, str(path))
        current = editing.read_for_edit(self.model, root, str(path), self.states)
        return editing.save(self.model, root, str(path), base or current['sha256'], text, self.states)

    def test_G5_only_the_listed_files_of_a_granted_base_are_editable(self):
        self.assertEqual(self.save(self.user_md, '# User edited\n')['unchanged'], False)
        for path in (self.unlisted, self.local, self.claude / '.credentials.json', self.claude / 'projects' / 'x' / 'memory' / 'MEMORY.md'):
            with self.subTest(path=path), self.assertRaises(Refusal) as caught:
                self.save(path, 'x')
            self.assertEqual(caught.exception.code, 'not-in-workspace')
        self.assertEqual(self.unlisted.read_text(), '# Not listed\n')

    def test_G5_the_home_folder_the_root_and_the_system_folders_never_get_a_permission(self):
        self.write(self.managed['claude-managed'] / 'CLAUDE.md', '# Policy\n')
        model = self.scan()
        for root in (str(self.home), '/', str(self.managed['claude-managed']), str(self.home / '.claude' / 'projects')):
            with self.subTest(root=root), self.assertRaises(Refusal):
                editing.grant(model, root, self.states)

    def test_G5_a_strict_json_never_becomes_invalid_and_a_stale_hash_is_a_conflict(self):
        with self.assertRaises(Refusal) as caught:
            self.save(self.settings, '{"model": "x",}\n')
        self.assertEqual(caught.exception.code, 'invalid-json')
        with self.assertRaises(Refusal) as caught:
            self.save(self.settings, '{"model": "y"}\n', base='0' * 64)
        self.assertEqual(caught.exception.code, 'conflict')
        self.assertEqual(self.settings.read_text(), '{"model": "x"}\n')
        self.save(self.settings, '{"model": "y"}\n')
        self.assertEqual(self.settings.read_text(), '{"model": "y"}\n')
        self.assertEqual([path.name for path in self.claude.iterdir() if path.name.startswith('.aae-edit-')], [])

    def test_G5_a_protected_path_under_a_base_is_refused(self):
        with mock.patch.dict(os.environ, {protected.ENVIRONMENT: str(self.settings)}):
            with self.assertRaises(Refusal) as caught:
                self.save(self.settings, '{"model": "y"}\n')
        self.assertEqual(caught.exception.code, 'protected')
        self.assertEqual(self.settings.read_text(), '{"model": "x"}\n')

    def test_G5_a_file_swapped_for_a_link_after_the_scan_is_refused(self):
        target = self.write(self.base / 'elsewhere.md', '# Elsewhere\n')
        self.user_md.unlink()
        self.user_md.symlink_to(target)
        with self.assertRaises(Refusal) as caught:
            self.save(self.user_md, '# Changed\n')
        self.assertEqual(caught.exception.code, 'not-regular')
        self.assertEqual(target.read_text(), '# Elsewhere\n')


class ApiGuarantees(ServerFixture):
    def test_G7_the_context_and_the_content_of_a_list_need_the_session_and_the_origin_of_the_app(self):
        memory = quote_path(self.memory / 'MEMORY.md')
        for route in (f'/api/context?harness=claude-code&path={quote_path(self.project)}', f'/api/content?path={memory}'):
            with self.subTest(route=route):
                self.assertEqual(self.call(route)[0], 200)
                self.assertEqual(self.call(route, token=None)[1].get('code'), 'session')
                self.assertEqual(self.call(route, headers={'Origin': 'http://evil.example'})[0], 403)
                self.assertEqual(self.call(route, headers={'Sec-Fetch-Site': 'cross-site'})[0], 403)

    def test_G7_the_context_route_does_not_touch_the_disk_for_any_path_asked(self):
        for path in (self.base / 'other', self.base / 'nowhere', str(self.project) + '/../../..', self.home / '.claude'):
            with self.subTest(path=path), Spy() as spy:
                status, _ = self.call(f'/api/context?harness=claude-code&path={quote_path(path)}')
            self.assertIn(status, {400, 404})
            self.assertEqual([item for item in spy.paths() if within(item, str(path))], [])


def quote_path(path):
    from urllib.parse import quote
    return quote(str(path), safe='')


if __name__ == '__main__':
    unittest.main()
