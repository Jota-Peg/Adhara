import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import context  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
import scanner  # noqa: E402
from scanner import opened_only, scan  # noqa: E402
from workspace import Workspace  # noqa: E402
from tests.test_external_paths import Spy  # noqa: E402


class Home(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-lists-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.home.mkdir()
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        variables = mock.patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        for name, value in (('CEILING', str(self.base)),
                            ('MANAGED_PATHS', {name: str(self.base / 'etc' / name) for name in external.MANAGED_PATHS})):
            patcher = mock.patch.object(external, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.state = self.base / 'state'
        self.claude = self.home / '.claude'
        self.project = self.home / 'w' / 'proj'
        self.write(self.project / 'AGENTS.md', '# Project\nSee [the guide](docs/guide.md).\n')
        self.write(self.project / 'docs/guide.md', '# Guide\n')

    def write(self, path, text='x'):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def memory(self, project=None):
        return self.claude / 'projects' / external.memory_slug(str(project or self.project)) / 'memory'

    def scan(self, *roots, external=True):
        return scan([str(root) for root in roots or [self.project]], external=external, state_dirs=[str(self.state)])

    def nodes(self, model):
        return {node['id']: node for node in model['nodes']}

    def listed(self, model):
        return [node for node in model['nodes'] if 'listRoot' in node]

    def edges(self, model, source):
        return [(edge['target'], edge['kind'], edge['resolvedBy']) for edge in model['edges'] if edge['source'] == str(source)]

    def issues(self, model, node):
        return [issue for issue in model['issues'] if issue['node'] == str(node)]


class ListRootsTests(Home):
    def test_a_known_slug_without_memory_is_only_a_map_fact(self):
        folder = self.memory().parent
        self.write(folder / 'session.jsonl')
        self.write(folder / 'private.md')
        model = self.scan()
        facts = model['stats']['conventions']['facts']
        self.assertEqual(facts['emptyMemorySlugs'], {str(self.project): str(folder)})
        self.assertFalse(facts['memory'])
        self.assertFalse(self.listed(model))
        self.assertFalse(model['external'])
        self.assertNotIn('emptyMemorySlugs', self.scan(external=False)['stats']['conventions']['facts'])
        self.memory().symlink_to(self.project, target_is_directory=True)
        self.assertNotIn('emptyMemorySlugs', self.scan()['stats']['conventions']['facts'])


    def test_opening_the_memory_directory_keeps_one_inventory_and_a_link_from_its_project(self):
        memory = self.memory()
        index = self.write(memory / 'MEMORY.md', '[One](one.md)')
        leaf = self.write(memory / 'one.md')
        self.write(memory / '.private.md')
        self.write(memory / 'nested' / 'other.md')
        self.write(memory / 'other.txt')
        (memory / 'link.md').symlink_to(leaf)
        model = self.scan(self.project, memory)
        self.assertFalse(self.listed(model))
        facts = model['stats']['conventions']['facts']
        self.assertEqual(facts['openedMemory'], [{'folder': str(memory), 'linkedTo': [str(self.project)],
                                                  'files': [str(index), str(leaf)]}])
        self.assertEqual(self.nodes(model)[str(leaf)]['root'], str(memory))
        self.assertEqual(opened_only(model), self.scan(self.project, memory, external=False))

    def test_the_lists_are_never_roots_and_their_files_belong_to_none(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        self.write(self.memory() / 'MEMORY.md', '# Memory\n')
        model = self.scan()
        self.assertEqual([root['path'] for root in model['roots']], [str(self.project)])
        self.assertEqual([(root['path'], root['role'], root['harness'], root['linkedTo']) for root in model['external']],
                         [(str(self.memory()), 'memory', ['claude-code'], [str(self.project)]),
                          (str(self.claude), 'user', ['claude-code', 'cursor'], [str(self.project)])])
        nodes = self.nodes(model)
        user, index = nodes[str(self.claude / 'CLAUDE.md')], nodes[str(self.memory() / 'MEMORY.md')]
        self.assertEqual((user['root'], user['roots'], user['listRoot'], user['kind'], user['relative']), (None, [], str(self.claude), 'entry', 'CLAUDE.md'))
        self.assertEqual((index['root'], index['roots'], index['listRoot'], index['kind']), (None, [], str(self.memory()), 'memory'))
        self.assertEqual((index['analysis'], index['bytes']), ('parsed', len('# Memory\n')))
        self.assertNotIn('external', scan([str(self.project)]))

    def test_the_invariant_holds_through_every_action_of_the_workspace(self):
        other = self.base / 'other'
        self.write(other / 'CLAUDE.md', '# Other\n')
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        self.write(self.memory() / 'MEMORY.md', '# Memory\n')
        self.write(self.memory(other) / 'MEMORY.md', '# Memory of the other\n')
        workspace = Workspace(self.state)
        bases = {str(self.claude), str(self.memory()), str(self.memory(other))}

        def check(opened):
            model = workspace.model
            self.assertEqual([root['path'] for root in model['roots']], [str(path) for path in opened])
            self.assertTrue(bases.isdisjoint(root['path'] for root in model['roots']))
            for node in self.listed(model):
                self.assertEqual((node['root'], node['roots']), (None, []))
                self.assertIn(node['listRoot'], bases)
            self.assertTrue({root['path'] for root in model['external']} <= bases)
            for root in model['external']:
                self.assertTrue(set(root['linkedTo']) <= {str(path) for path in opened})
            saved = (self.state / 'workspace.json').read_text()
            self.assertNotIn('external', json.loads(saved))
            for base in bases:
                self.assertNotIn(base, saved)
            snapshot = workspace.snapshot()
            self.assertEqual(snapshot['external'], model['external'])

        workspace.open(str(self.project))
        check([self.project])
        workspace.open(str(other))
        check([self.project, other])
        self.assertEqual({root['path'] for root in workspace.model['external'] if root['role'] == 'memory'},
                         {str(self.memory()), str(self.memory(other))})
        workspace.reorder([str(other), str(self.project)])
        check([other, self.project])
        self.write(self.claude / 'rules/r.md', '# Rule\n')
        workspace.refresh()
        check([other, self.project])
        self.assertIn(str(self.claude / 'rules/r.md'), self.nodes(workspace.model))
        workspace.close(str(other))
        check([self.project])
        self.assertNotIn(str(self.memory(other)), {root['path'] for root in workspace.model['external']})
        workspace.forget(str(self.project), close=True)
        check([])
        self.assertEqual(workspace.model['external'], [])
        self.assertEqual(self.listed(workspace.model), [])
        self.assertEqual(json.loads((self.state / 'workspace.json').read_text())['savedCases'], [str(other)])

    def test_a_base_inside_an_opened_root_is_no_list(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        model = self.scan(self.claude, self.project)
        self.assertEqual(self.listed(model), [])
        self.assertEqual(model['stats']['external']['merged'], [{'role': 'user', 'name': 'claude', 'path': str(self.claude), 'root': str(self.claude)}])
        self.assertEqual(self.nodes(model)[str(self.claude / 'CLAUDE.md')]['root'], str(self.claude))
        self.assertTrue(model['stats']['conventions']['harnesses'][0]['installed'])

    def test_the_same_reading_twice_is_the_same_model(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n@~/.claude/rules/r.md\n[[nowhere]]\n')
        self.write(self.claude / 'rules/r.md', '---\npaths:\n  - "src/**"\n---\n# Rule\n')
        self.write(self.memory() / 'MEMORY.md', '# Memory\n- [a](a.md)\n- `docs/guide.md`\n')
        self.write(self.memory() / 'a.md', '# A\n')
        self.write(self.memory() / 'b.md', '# B\n')
        self.assertEqual(json.dumps(self.scan()), json.dumps(self.scan()))

    @unittest.skipIf(os.geteuid() == 0, 'the superuser opens a folder of mode 000')
    def test_a_folder_of_a_list_that_cannot_be_opened_is_said_and_the_start_is_not_complete(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        rules = self.write(self.claude / 'rules/style.md', 'Always answer in haiku.\n').parent
        os.chmod(rules, 0)
        try:
            model = self.scan()
        finally:
            os.chmod(rules, 0o755)
        facts = model['stats']['conventions']['facts']
        self.assertIn({'code': 'external-refused', 'paths': [str(rules)], 'detail': {'reason': 'unreadable', 'base': 'claude'}}, facts['unknown'])
        self.assertIn(str(self.claude / 'CLAUDE.md'), self.nodes(model))
        answer = context.resolve(model, 'claude-code', str(self.project))
        self.assertIn('external-refused', [item['code'] for item in answer['unknown']])
        self.assertFalse(answer['totals']['start']['complete'])
        self.assertNotIn('external-refused', [item['code'] for item in context.resolve(self.scan(), 'claude-code', str(self.project))['unknown']])


class LexicalTests(Home):
    CANARIES = ('.claude/.credentials.json', '.claude.json', '.claude/history.jsonl', '.claude/todos/plan.md')

    def plant(self, git):
        canaries = [self.home / relative for relative in self.CANARIES]
        session = self.memory().parent / 'session.jsonl'
        canaries.append(session)
        for path in canaries:
            self.write(path, 'canary')
        if git:
            (self.claude / '.git').mkdir(parents=True)
        absolute = self.claude / '.credentials.json'
        cited = ['../../.credentials.json', '../../../.credentials.json', '`.credentials.json`', '@~/.claude.json', '[[history]]',
                 '[[history.jsonl]]', f'`{absolute}`', f'[c]({absolute})', '`~/.claude/history.jsonl`', '[s](../session.jsonl)',
                 '`../../../todos/plan.md`', '[t](../../todos/plan.md)', '`~/.claude/todos/plan.md`', '@~/.claude/.credentials.json']
        text = '# Notes\n' + ''.join(f'See {item}\n' for item in cited)
        self.write(self.memory() / 'MEMORY.md', text)
        self.write(self.claude / 'CLAUDE.md', text)
        return [str(path) for path in canaries]

    def test_the_canaries_a_list_file_cites_are_never_touched_nor_named(self):
        for git in (False, True):
            with self.subTest(git=git):
                canaries = self.plant(git)
                with Spy() as spy:
                    model = self.scan()
                touched = set(spy.paths())
                self.assertIn(str(self.memory() / 'MEMORY.md'), spy.read())
                for path in canaries:
                    self.assertNotIn(path, touched)
                text = json.dumps(model)
                for path in canaries:
                    self.assertNotIn(path, text)
                self.assertIn(str(self.claude / 'CLAUDE.md'), self.nodes(model))
                self.assertIn(str(self.memory() / 'MEMORY.md'), self.nodes(model))

    def test_a_reference_resolves_only_to_a_node_by_its_text(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n@~/.claude/rules/r.md\n[guide](../w/proj/docs/guide.md)\n'
                                              '[gone](rules/gone.md)\n[[notes]]\n`$HOME/x.md`\n[web](https://example.org/a.md)\n')
        self.write(self.claude / 'rules/r.md', '# Rule\n')
        model = self.scan()
        user = self.claude / 'CLAUDE.md'
        self.assertEqual(self.edges(model, user), [
            (str(self.claude / 'rules/r.md'), 'import', 'file'),
            (str(self.project / 'docs/guide.md'), 'markdown', 'file'),
            (str(self.claude / 'rules/gone.md'), 'markdown', None),
            (str(self.claude / 'notes.md'), 'wiki', None),
        ])
        marker = self.nodes(model)[str(self.claude / 'rules/gone.md')]
        self.assertEqual((marker['kind'], marker['status'], marker['root'], marker['roots']), ('unresolved', 'external', None, []))
        self.assertNotIn('listRoot', marker)
        self.assertEqual([issue['code'] for issue in self.issues(model, user)], [])

    def test_memory_resolves_against_the_linked_project_and_its_repository(self):
        repository = self.home / 'w' / 'repo'
        (repository / '.git').mkdir(parents=True)
        self.write(repository / 'top.md', '# Top\n')
        sub = repository / 'sub'
        self.write(sub / 'AGENTS.md', '# Sub\n')
        self.write(sub / 'local.md', '# Local\n')
        index = self.memory(repository) / 'MEMORY.md'
        self.write(index, '# Memory\n- `sub/local.md`\n- `local.md`\n- `top.md`\n- [topic](topic.md)\n')
        self.write(self.memory(repository) / 'topic.md', '# Topic\n')
        model = self.scan(sub, repository)
        self.assertEqual(self.edges(model, index), [
            (str(sub / 'local.md'), 'path', 'root'),
            (str(sub / 'local.md'), 'path', 'root'),
            (str(repository / 'top.md'), 'path', 'root'),
            (str(self.memory(repository) / 'topic.md'), 'markdown', 'file'),
        ])

    def test_memory_of_a_folder_inside_a_repository_resolves_against_the_repository(self):
        repository = self.home / 'w' / 'repo'
        (repository / '.git').mkdir(parents=True)
        sub = repository / 'sub'
        self.write(sub / 'AGENTS.md', '# Sub\n')
        self.write(sub / 'local.md', '# Local\n')
        index = self.memory(repository) / 'MEMORY.md'
        self.write(index, '# Memory\n- `local.md`\n- `sub/local.md`\n- `nowhere.md`\n')
        model = self.scan(sub)
        self.assertEqual(model['external'][0]['path'], str(self.memory(repository)))
        self.assertEqual(self.edges(model, index), [(str(sub / 'local.md'), 'path', 'root'), (str(sub / 'local.md'), 'path', 'root')])

    def test_a_project_reference_to_a_listed_file_stays_external_for_the_project(self):
        self.write(self.project / 'CLAUDE.md', '# Claude\n@~/.claude/CLAUDE.md\n')
        self.write(self.claude / 'CLAUDE.md', '# User\n')
        plain = scan([str(self.project)])
        model = self.scan()
        placeholder = self.nodes(plain)[str(self.claude / 'CLAUDE.md')]
        self.assertEqual((placeholder['kind'], placeholder['status']), ('unresolved', 'external'))
        node = self.nodes(model)[str(self.claude / 'CLAUDE.md')]
        self.assertEqual((node['kind'], node['listRoot']), ('entry', str(self.claude)))
        self.assertEqual([edge['resolvedBy'] for edge in model['edges'] if edge['target'] == node['id']], [None])
        self.assertEqual([record['id'] for record in model['stats']['external']['replaced']], [node['id']])
        self.assertEqual([record['id'] for record in model['nodes']].index(node['id']),
                         [record['id'] for record in plain['nodes']].index(node['id']))


class ProjectAloneTests(Home):
    def home_files(self):
        self.write(self.project / 'CLAUDE.md', '# Claude\n@~/.claude/CLAUDE.md\n[memory](~/.claude/projects/x/memory/MEMORY.md)\n')
        self.write(self.project / 'docs/orphan.md', '# Orphan\n')
        self.write(self.claude / 'CLAUDE.md', '# User\nSee `docs/orphan.md` and [o](../w/proj/docs/orphan.md).\n')
        self.write(self.claude / 'rules/r.md', '# Rule\n[[missing]]\n')
        self.write(self.claude / 'settings.json', '{"outputStyle": "terse"}')
        self.write(self.memory() / 'MEMORY.md', '# Memory\n- `docs/orphan.md`\n')
        self.write(self.home / 'w' / 'CLAUDE.md', '# Above\n[o](proj/docs/orphan.md)\n')

    def test_the_project_reads_the_same_with_and_without_the_lists(self):
        self.home_files()
        plain = scan([str(self.project)])
        model = self.scan()
        self.assertTrue(self.listed(model))
        self.assertEqual(json.dumps(opened_only(model)), json.dumps(plain))
        orphan = str(self.project / 'docs/orphan.md')
        self.assertEqual([issue['code'] for issue in self.issues(model, orphan)], ['unreachable'])
        self.assertNotIn('hops', self.nodes(model)[orphan])
        self.assertEqual(model['stats']['reachability'], plain['stats']['reachability'])
        self.assertEqual(model['stats']['files'], plain['stats']['files'])

    def test_the_delta_and_the_marks_do_not_see_the_home_folder(self):
        self.home_files()
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        before = {key: value for key, value in workspace.current[str(self.project)].items() if key != 'at'}
        self.write(self.claude / 'rules/new.md', '# New\n')
        self.write(self.memory() / 'topic.md', '# Topic\n')
        self.write(self.claude / 'CLAUDE.md', '# Changed\n')
        workspace.refresh()
        after = {key: value for key, value in workspace.current[str(self.project)].items() if key != 'at'}
        self.assertEqual(after, before)
        snapshot = workspace.snapshot()
        topic = str(self.memory() / 'topic.md')
        self.assertEqual([(issue['code'], 'key' in issue) for issue in snapshot['issues'] if issue['node'] == topic], [('unreachable', False)])
        self.assertTrue(all('key' in issue for issue in snapshot['issues'] if issue['node'] and issue['node'].startswith(str(self.project) + '/')))

    def test_the_audit_of_the_cli_does_not_change_with_the_home_folder(self):
        from audit import audit
        self.write(self.project / 'docs/orphan.md', '# Orphan\n')
        before = audit(scan([str(self.project)]))
        self.home_files()
        self.assertEqual(audit(scan([str(self.project)]))['findings'], audit(opened_only(self.scan()))['findings'])
        self.assertEqual([finding['code'] for finding in before['findings']],
                         [finding['code'] for finding in audit(opened_only(self.scan()))['findings']][:len(before['findings'])])


class ReachabilityTests(Home):
    def test_a_topic_the_index_does_not_cite_is_unreachable(self):
        index = self.memory() / 'MEMORY.md'
        self.write(index, '# Memory\n- [cited](cited.md)\n')
        self.write(self.memory() / 'cited.md', '# Cited\n[[deeper]]\n')
        self.write(self.memory() / 'deeper.md', '# Deeper\n')
        self.write(self.memory() / 'lonely.md', '# Lonely\n')
        self.write(self.memory() / 'island.md', '# Island\n[a](island-b.md)\n')
        self.write(self.memory() / 'island-b.md', '# B\n[back](island.md)\n')
        model = self.scan()
        nodes = self.nodes(model)
        self.assertEqual([nodes[str(self.memory() / name)].get('hops') for name in ('MEMORY.md', 'cited.md', 'deeper.md', 'lonely.md')], [0, 1, 2, None])
        lonely = self.issues(model, self.memory() / 'lonely.md')
        self.assertEqual([(issue['code'], issue['class'], issue['inbound'], 'conclusive' in issue) for issue in lonely], [('unreachable', 'orphan', 0, False)])
        island = self.issues(model, self.memory() / 'island.md')
        self.assertEqual([(issue['code'], issue['class'], issue['inbound']) for issue in island], [('unreachable', 'island', 1)])
        self.assertEqual(self.issues(model, index), [])

    def test_a_cut_list_makes_its_findings_inconclusive(self):
        self.write(self.memory() / 'MEMORY.md', '# Memory\n')
        for index in range(6):
            self.write(self.memory() / f'topic-{index}.md', f'# Topic {index}\n')
        with mock.patch.object(external, 'MAX_ENTRIES', 3):
            model = self.scan()
        root = next(item for item in model['external'] if item['role'] == 'memory')
        self.assertTrue(root['truncated'])
        unreached = [issue for issue in model['issues'] if issue['code'] == 'unreachable' and issue['node'].startswith(str(self.memory()))]
        self.assertTrue(unreached)
        self.assertTrue(all(issue['conclusive'] is False for issue in unreached))
        self.assertIn(str(self.memory()), model['stats']['external']['truncated'])

    def test_a_listed_link_is_reported_and_never_followed(self):
        self.write(self.base / 'elsewhere.md', '# Elsewhere\n')
        self.claude.mkdir(parents=True)
        os.symlink(self.base / 'elsewhere.md', self.claude / 'CLAUDE.md')
        model = self.scan()
        node = self.nodes(model)[str(self.claude / 'CLAUDE.md')]
        self.assertEqual((node['kind'], node['status'], node.get('analysis')), ('symlink', 'skipped', None))
        self.assertEqual([issue['code'] for issue in self.issues(model, self.claude / 'CLAUDE.md')], ['symlink'])

    def test_the_text_budget_of_the_lists_is_their_own(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n' + 'x' * 100)
        self.write(self.claude / 'rules/r.md', '# Rule\n' + 'y' * 100)
        with mock.patch.object(scanner, 'MAX_EXTERNAL_TEXT', 120):
            model = self.scan()
        nodes = self.nodes(model)
        self.assertEqual(nodes[str(self.claude / 'CLAUDE.md')]['analysis'], 'parsed')
        self.assertEqual((nodes[str(self.claude / 'rules/r.md')]['analysis'], nodes[str(self.claude / 'rules/r.md')]['skippedBy']), ('skipped', 'budget'))
        self.assertEqual(model['stats']['external']['text'], {'bytes': 107, 'max': 120, 'skipped': 1})
        self.assertEqual(nodes[str(self.project / 'AGENTS.md')]['analysis'], 'parsed')


class FactsTests(Home):
    def test_detection_installation_and_facts(self):
        self.write(self.project / '.cursor/rules/style.mdc', '# Style\n')
        self.write(self.project / '.claude/settings.json', '{"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "bash x.sh"}]}]}}')
        self.write(self.project / '.codex/config.toml', 'project_doc_max_bytes = 1000\n')
        (self.project / '.git').mkdir()
        self.write(self.project / 'nested/.git', 'gitdir: elsewhere\n')
        self.write(self.claude / 'settings.json', '{"outputStyle": "terse"}')
        self.write(self.home / '.codex/AGENTS.md', '# Codex\n')
        self.write(self.base / 'etc/claude-managed/CLAUDE.md', 'managed')
        model = self.scan()
        conventions = model['stats']['conventions']
        self.assertEqual([(item['id'], item['detected'], item['installed']) for item in conventions['harnesses']], [
            ('claude-code', [str(self.project)], True), ('codex', [str(self.project)], True), ('cursor', [str(self.project)], False),
            ('antigravity', [], False), ('agents-md', [str(self.project)], False)])
        facts = conventions['facts']
        self.assertEqual(facts['repositories'], [{'path': str(self.project), 'git': 'folder'}, {'path': str(self.project / 'nested'), 'git': 'file'}])
        self.assertEqual(list(facts['settings']), [str(self.project / '.claude/settings.json'), str(self.claude / 'settings.json')])
        self.assertEqual(facts['settings'][str(self.project / '.claude/settings.json')]['facts']['hooks'][0]['program'], 'bash')
        self.assertEqual(facts['codex'][str(self.project / '.codex/config.toml')]['facts']['project_doc_max_bytes'], 1000)
        self.assertEqual(facts['bases'], {'claude': str(self.claude), 'codex': str(self.home / '.codex'), 'claude-managed': str(self.base / 'etc/claude-managed')})
        self.assertEqual([(item['name'], [file['relative'] for file in item['files']]) for item in facts['managed']], [('claude-managed', ['CLAUDE.md'])])
        self.assertNotIn(str(self.base / 'etc/claude-managed/CLAUDE.md'), self.nodes(model))
        self.assertEqual(facts['repository'][str(self.project)]['root'], str(self.project))
        plain = scan([str(self.project)])['stats']['conventions']
        self.assertEqual([item['installed'] for item in plain['harnesses']], [None] * 5)
        self.assertEqual(list(plain['facts']), ['repositories', 'truncated', 'settings', 'codex'])

    def test_a_cut_inventory_is_named(self):
        for index in range(5):
            self.write(self.project / f'f{index}.md', '# F\n')
        with mock.patch.object(scanner, 'MAX_FILES', 3):
            model = self.scan()
        self.assertEqual(model['stats']['conventions']['facts']['truncated'], [str(self.project)])

    def test_the_home_folder_is_never_a_repository(self):
        (self.home / '.git').mkdir()
        model = self.scan(self.home / 'w')
        self.assertEqual(model['stats']['conventions']['facts']['repositories'], [])


class FrontmatterTests(unittest.TestCase):
    def fields(self, text):
        return scanner.frontmatter_fields(text)

    def test_the_keys_a_harness_reads(self):
        self.assertEqual(self.fields('---\nglobs: src/**/*.ts, "lib/*.js", src/*.{ts,tsx}\nalwaysApply: false\ndescription: Style\n---\n'),
                         {'globs': ['src/**/*.ts', 'lib/*.js', 'src/*.{ts,tsx}'], 'alwaysApply': False, 'description': True})
        self.assertEqual(self.fields('---\npaths:\n  - "src/api/**/*.ts"\n  - lib/**\n---\n'), {'paths': ['src/api/**/*.ts', 'lib/**']})
        self.assertEqual(self.fields('---\npaths: ["a/*.md", \'b/*.md\']\n---\n'), {'paths': ['a/*.md', 'b/*.md']})
        self.assertEqual(self.fields('---\nname: rev\ndescription: >\n  Reviews.\ndisable-model-invocation: true\n---\n'),
                         {'description': True, 'name': 'rev', 'disableModelInvocation': True})
        self.assertEqual(self.fields('---\ntrigger: model_decision\ndescription: ""\n---\n'), {'description': False, 'trigger': 'model_decision'})

    def test_what_is_not_read_is_null(self):
        self.assertEqual(self.fields('---\npaths: a\npaths: b\n---\n'), {'paths': None})
        self.assertEqual(self.fields('---\nalwaysApply: maybe\nglobs:\n  key: value\n---\n'), {'globs': None, 'alwaysApply': None})
        self.assertEqual(self.fields('---\nglobs: [' + ', '.join(['a'] * 51) + ']\n---\n'), {'globs': None})
        self.assertEqual(self.fields('---\nglobs: ' + 'a' * 301 + '\n---\n'), {'globs': None})
        self.assertIsNone(self.fields('---\ntitle: x\n---\n'))
        self.assertIsNone(self.fields('# No frontmatter\n'))

    def test_only_a_file_a_rule_names_carries_it(self):
        text = '---\nname: x\ndescription: y\n---\n# X\n'
        self.assertIsNotNone(scanner.rule_frontmatter('/p/.claude/skills/x/SKILL.md', text))
        self.assertIsNotNone(scanner.rule_frontmatter('/p/.cursor/rules/x.mdc', text))
        self.assertIsNotNone(scanner.rule_frontmatter('/h/.claude/rules/deep/x.md', text))
        self.assertIsNone(scanner.rule_frontmatter('/p/docs/x.md', text))
        self.assertIsNone(scanner.rule_frontmatter('/p/.claude/skills/x/SKILL.json', text))


class MdcTests(Home):
    def test_a_cursor_rule_is_read_as_markdown(self):
        rule = self.write(self.project / '.cursor/rules/style.mdc', '---\nglobs: src/**\n---\n# Style\nSee [the guide](../../docs/guide.md).\n')
        model = self.scan(external=False)
        node = self.nodes(model)[str(rule)]
        self.assertEqual((node['analysis'], node['title'], node['frontmatter']), ('parsed', 'Style', {'globs': ['src/**']}))
        self.assertEqual(self.edges(model, rule), [(str(self.project / 'docs/guide.md'), 'markdown', 'file')])


class ContentTests(Home):
    def test_the_text_of_a_list_file_and_nothing_else_of_its_base(self):
        self.write(self.claude / 'CLAUDE.md', '# User\n[[nowhere]]\n')
        self.write(self.claude / 'notes.md', '# Not listed\n')
        self.write(self.claude / '.credentials.json', '{}')
        workspace = Workspace(self.state)
        workspace.open(str(self.project))
        self.assertEqual(workspace.content(str(self.claude / 'CLAUDE.md'))['text'], '# User\n[[nowhere]]\n')
        for path in (self.claude / 'notes.md', self.claude / '.credentials.json', self.claude / 'nowhere.md', self.claude):
            with self.subTest(path=path), self.assertRaises(ValueError):
                workspace.content(str(path))
        with self.assertRaises(ValueError):
            workspace.note(str(self.claude / 'CLAUDE.md'), 'a note')
        self.assertEqual(len(workspace.snapshot()['savedCases']), 1)


if __name__ == '__main__':
    unittest.main()
