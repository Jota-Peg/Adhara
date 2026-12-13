import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / 'server'))
from server import audit as audit_report, cli, delta, scanner, suite_contract  # noqa: E402
from server.scope import MAX_PATTERNS, validate_scope  # noqa: E402
from unittest import mock  # noqa: E402
from workspace import Workspace  # noqa: E402
from tests.test_project_marks import isolate_home  # noqa: E402

FILES = {
    'AGENTS.md': '# Entry\n`a.md` and `docs/b.md`\n',
    'kb/a.md': '# A\n',
    'kb/docs/b.md': '# B\n',
    'archive/kb/a.md': '# Old A\n',
    'archive/kb/docs/b.md': '# Old B\n',
    'archive/notes/CLAUDE.md': '# Nested instructions\n',
}
V1_MANIFEST = {'version': 1, 'runtimeWorkspace': ['run/'], 'entries': ['docs/*.md']}
V1_MANIFEST_HASH = '2880573805be80f06080258c82aac0d78d72d26f72b4fead3d1ec2ff990a8365'
V1_FLAG = {'version': 1, 'localFiles': ['config/*.local.json']}
V1_FLAG_HASH = '31ead5c59c289b875879e9b95b89dfb210f31e880d0d04038433d5f0e853b835'


class Exclude(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='aae-scope-exclude-')
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.root = self.make('proj', FILES)

    def make(self, name, files):
        root = self.folder / name
        root.mkdir(parents=True, exist_ok=True)
        for path, text in files.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text(text, encoding='utf-8')
        return root

    def declare(self, scope, root=None, **keys):
        text = json.dumps({**keys, 'scope': scope}) if scope is not None else json.dumps(keys)
        (root or self.root).joinpath('agent-architecture.json').write_text(text, encoding='utf-8')

    def run_cli(self, *arguments):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            code = cli.main([str(argument) for argument in arguments])
        return code, output.getvalue()

    def audit(self, *arguments, roots=None, code=None):
        roots = roots or [self.root]
        exit_code, text = self.run_cli('audit', *[part for root in roots for part in ('--root', root)], *arguments)
        if code is not None:
            self.assertEqual(exit_code, code, text)
        return json.loads(text)

    def save(self, name, report):
        path = self.folder / name
        path.write_text(json.dumps(report, ensure_ascii=False), encoding='utf-8')
        return path

    @staticmethod
    def found(report, code, target=None):
        return [item for item in report['findings'] if item['code'] == code and (target is None or item.get('target') == target)]

    @staticmethod
    def manifest_warnings(report):
        return [item['message'] for item in report['findings'] if item['code'] == 'manifest']


class ReaderTests(Exclude):
    def test_1_copies_in_an_excluded_folder_are_no_candidates(self):
        before = self.audit()
        self.assertEqual(sorted((item['target'], tuple(item['candidates'])) for item in self.found(before, 'ambiguous')),
                         [('a.md', ('archive/kb/a.md', 'kb/a.md')), ('docs/b.md', ('archive/kb/docs/b.md', 'kb/docs/b.md'))])
        self.declare({'version': 2, 'exclude': ['archive']})
        after = self.audit()
        self.assertEqual(self.found(after, 'ambiguous'), [])
        self.assertEqual([(item['code'], item['target'], item['resolvedTo']) for item in after['findings'] if 'resolvedTo' in item],
                         [('basename-resolved', 'a.md', 'kb/a.md'), ('suffix-resolved', 'docs/b.md', 'kb/docs/b.md')])
        self.assertEqual(after['scope']['exclude'], [{'pattern': 'archive', 'folders': 1, 'references': 0}])

    def test_2_an_excluded_folder_is_not_inventoried(self):
        for index in range(40):
            (self.root / 'archive' / 'bulk' / f'{index}.md').parent.mkdir(parents=True, exist_ok=True)
            (self.root / 'archive' / 'bulk' / f'{index}.md').write_text(f'# {index}\n[x](missing-{index}.md)\n', encoding='utf-8')
        before = scanner.scan([str(self.root)])
        self.declare({'version': 2, 'exclude': ['archive']})
        after = scanner.scan([str(self.root)])
        self.assertEqual((before['stats']['files'], after['stats']['files']), (46, 4))
        self.assertEqual([node['relative'] for node in after['nodes'] if node['relative'].startswith('archive')], [])
        self.assertEqual([item['name'] for item in after['stats']['inventory']['byTopLevel']], ['kb'])
        self.assertEqual(sum(issue['code'] == 'broken' for issue in before['issues']), 40)
        self.assertEqual(sum(issue['code'] == 'broken' for issue in after['issues']), 0)
        report = self.audit()
        self.assertTrue(any('scope.exclude' in line and 'CLAUDE.md' in line for line in report['limitations']))
        self.declare({'version': 2, 'entries': ['kb/a.md']})
        self.assertFalse(any('scope.exclude' in line for line in self.audit()['limitations']))

    def test_3_a_link_into_an_excluded_folder_is_checked_on_disk(self):
        (self.root / 'AGENTS.md').write_text('# Entry\n[old](archive/kb/a.md)\n[gone](archive/kb/gone.md)\n'
                                             '[dep](node_modules/pkg/gone.md)\n', encoding='utf-8')
        (self.root / 'node_modules' / 'pkg').mkdir(parents=True)
        self.declare({'version': 2, 'exclude': ['archive']})
        report = self.audit()
        self.assertEqual([item['target'] for item in self.found(report, 'broken')], ['archive/kb/gone.md'])
        self.assertEqual(report['metrics']['resolution']['excluded'], 1)
        self.assertEqual(report['scope']['exclude'], [{'pattern': 'archive', 'folders': 1, 'references': 1}])
        model = scanner.scan([str(self.root)])
        status = {node['relative']: node['status'] for node in model['nodes'] if node['kind'] == 'unresolved'}
        self.assertEqual(status, {'archive/kb/a.md': 'excluded', 'archive/kb/gone.md': 'missing', 'node_modules/pkg/gone.md': 'unscanned'})
        self.assertEqual(self.found(report, 'broken', 'node_modules/pkg/gone.md'), [])
        self.assertEqual(report['metrics']['resolution']['unscanned'], 1)
        self.declare({'version': 2, 'exclude': ['archive']},
                     expected=[{'code': 'broken', 'in': 'AGENTS.md', 'to': 'archive/kb/gone.md', 'reason': 'Moved out.'}])
        marked = self.audit()
        self.assertEqual((marked['summary']['byCode'].get('broken'), marked['summary']['expected']['byCode']), (None, {'broken': 1}))

    def test_a_reference_found_by_a_step_of_the_cascade_inside_an_excluded_folder(self):
        (self.root / 'kb' / 'guide.md').write_text('# Guide\n[old](archive/kb/a.md)\n`archive/kb/missing.md`\n', encoding='utf-8')
        (self.root / 'AGENTS.md').write_text('# Entry\n[guide](kb/guide.md)\n', encoding='utf-8')
        self.declare({'version': 2, 'exclude': ['archive']})
        model = scanner.scan([str(self.root)])
        edges = {edge['raw']: (edge['resolvedBy'], next(node['status'] for node in model['nodes'] if node['id'] == edge['target']))
                 for edge in model['edges'] if edge['raw'].startswith('archive')}
        self.assertEqual(edges, {'archive/kb/a.md': ('root', 'excluded'), 'archive/kb/missing.md': (None, 'missing')})
        self.assertEqual([issue['target'] for issue in model['issues'] if issue['code'] == 'broken'], ['archive/kb/missing.md'])

    def test_4_patterns_that_would_leave_out_the_root_or_a_harness_folder_are_refused(self):
        refused = {'**': 'the whole root', '.': '"." or ".."', '.claude': '.claude, a folder a harness reads',
                   'sub/.codex': '.codex, a folder a harness reads', '**/': 'the whole root', 'notes/*': 'a folder a harness reads',
                   '.c*': '.claude', 'kb/*': '.claude, a folder a harness reads'}
        for pattern, words in refused.items():
            with self.subTest(pattern=pattern):
                self.declare({'version': 2, 'exclude': ['kb', pattern]})
                report = self.audit()
                warnings = self.manifest_warnings(report)
                self.assertEqual(len(warnings), 1)
                self.assertIn('Invalid scope declaration, ignored: exclude:', warnings[0])
                self.assertIn(words, warnings[0])
                self.assertEqual((report['scope']['source'], report['scope']['exclude'], report['metrics']['files']), (None, [], 7))
                flag = self.save('scope.json', {'version': 2, 'exclude': [pattern]})
                code, text = self.run_cli('audit', '--root', self.root, '--scope', flag)
                self.assertEqual((code, json.loads(text)['findings'][0]['code']), (2, 'invalid-input'))
        self.assertEqual(validate_scope({'version': 2, 'exclude': ['.claude/worktrees', 'proj', '**/archive']})['exclude'],
                         ['.claude/worktrees', 'proj', '**/archive'])
        with self.assertRaises(ValueError):
            validate_scope({'version': 2, 'entries': [f'{index}.md' for index in range(MAX_PATTERNS)], 'exclude': ['archive']})
        with self.assertRaises(ValueError):
            validate_scope({'version': 2, 'exclude': ['archive', 'archive']})

    def test_a_final_slash_or_double_star_names_the_folder_itself(self):
        for pattern in ('archive/', 'archive/**', 'archive/**/**'):
            with self.subTest(pattern=pattern):
                self.declare({'version': 2, 'exclude': [pattern]})
                report = self.audit()
                self.assertEqual((report['scope']['exclude'], report['metrics']['files']), ([{'pattern': pattern, 'folders': 1, 'references': 0}], 4))
                self.assertEqual(self.manifest_warnings(report), [])
        self.declare({'version': 2, 'exclude': ['archive']})
        self.assertEqual(self.audit()['metrics']['files'], 4)
        for repeated in (['a', 'a/'], ['a', 'a/**'], ['a/', 'a/**']):
            with self.subTest(repeated=repeated):
                with self.assertRaises(ValueError) as caught:
                    validate_scope({'version': 2, 'exclude': repeated})
                self.assertEqual(str(caught.exception), 'exclude: repeated pattern.')

    def test_the_refusal_names_a_folder_a_project_is_likely_to_have(self):
        for pattern in ('packages/*', 'old/*', '*', '.*', '_*/x/*'):
            with self.subTest(pattern=pattern):
                with self.assertRaises(ValueError) as caught:
                    validate_scope({'version': 2, 'exclude': [pattern]})
                self.assertEqual(str(caught.exception), f'exclude: the pattern {pattern} may leave out .claude, a folder a harness reads.')
        with self.assertRaises(ValueError) as caught:
            validate_scope({'version': 2, 'exclude': ['_a*']})
        self.assertIn('may leave out _agent', str(caught.exception))

    def test_a_version_that_is_not_the_integer_2_is_what_is_wrong(self):
        for version in (2.0, '2', True, None, 3):
            with self.subTest(version=version):
                with self.assertRaises(ValueError) as caught:
                    validate_scope({'version': version, 'exclude': ['archive']})
                self.assertEqual(str(caught.exception), 'Incompatible scope version; use version: 1 or 2.')
        with self.assertRaises(ValueError) as caught:
            validate_scope({'version': 1, 'exclude': ['archive']})
        self.assertIn("Unknown field in the scope declaration: 'exclude'", str(caught.exception))

    def test_a_folder_the_harness_tables_name_below_a_harness_folder_is_refused(self):
        refused = {'.claude/skills': '.claude/skills', '.claude/skills/deploy': '.claude/skills/*', '.claude/agents/old': '.claude/agents/**',
                   'sub/.codex/agents': '.codex/agents', 'pkg/.claude/commands': '.claude/commands', '.cursor/rules/legacy': '.cursor/rules/**',
                   '.agents/anything': '.agents/**', '**/skills': '/skills', '*/rules': '/rules', '.c*/agents': '/agents',
                   'skills': 'skills', 'hooks': 'hooks', 'commands': 'commands', 'agents/old': 'agents/**', 'tools/output-styles': 'output-styles',
                   '.claude/s*': '.claude/skills'}
        for pattern, words in refused.items():
            with self.subTest(pattern=pattern):
                with self.assertRaises(ValueError) as caught:
                    validate_scope({'version': 2, 'exclude': [pattern]})
                self.assertIn(f'exclude: the pattern {pattern} may leave out ', str(caught.exception))
                self.assertIn(words, str(caught.exception))
                self.assertTrue(str(caught.exception).endswith(', a folder a harness reads.'))
        accepted = ['.claude/worktrees', '**/.claude/worktrees', '**/fixtures', '.codex/sessions', '.cursor/tmp', 'docs/old', 'docs/**/old',
                    '.claude/skills-old', 'skills-old', 'build-hooks', 'archive/**']
        self.assertEqual(validate_scope({'version': 2, 'exclude': accepted})['exclude'], accepted)
        self.make('proj', {'.claude/skills/deploy/SKILL.md': '# Deploy\n', '.claude/worktrees/wt/AGENTS.md': '# Copy\n[x](gone.md)\n'})
        plain = self.audit()
        self.declare({'version': 2, 'exclude': ['.claude/worktrees']})
        excluded = self.audit()
        self.assertEqual(excluded['scope']['exclude'], [{'pattern': '.claude/worktrees', 'folders': 1, 'references': 0}])
        self.assertFalse([item for item in excluded['findings'] if (item.get('path') or '').startswith('.claude/worktrees/')])
        self.assertTrue([item for item in plain['findings'] if (item.get('path') or '').startswith('.claude/worktrees/')])
        self.declare({'version': 2, 'exclude': ['.claude/skills']})
        refusal = self.audit()
        self.assertEqual(len(self.manifest_warnings(refusal)), 1)
        self.assertEqual(refusal['scope']['exclude'], [])

    def test_5_a_version_1_declaration_is_read_as_before(self):
        self.declare(V1_MANIFEST)
        self.assertEqual(self.audit()['scopeHash'], V1_MANIFEST_HASH)
        flag = self.save('v1.json', V1_FLAG)
        self.assertEqual(self.audit('--scope', flag)['scopeHash'], V1_FLAG_HASH)
        self.declare({**V1_MANIFEST, 'version': 2})
        self.assertEqual(self.audit()['scopeHash'], V1_MANIFEST_HASH)
        self.declare({'version': 1, 'exclude': ['archive']})
        report = self.audit()
        self.assertEqual(self.manifest_warnings(report), ["Invalid scope declaration, ignored: Unknown field in the scope declaration: 'exclude'."])
        self.assertEqual((report['scope']['exclude'], report['metrics']['files']), ([], 7))
        flag = self.save('v1-exclude.json', {'version': 1, 'exclude': ['archive']})
        self.assertEqual(self.run_cli('audit', '--root', self.root, '--scope', flag)[0], 2)
        self.declare({**V1_MANIFEST, 'version': 2, 'exclude': ['archive']})
        embedded = {**{kind: [] for kind in ('runtimeWorkspace', 'localFiles', 'entries', 'implicitLoads')}, **V1_MANIFEST, 'version': 2, 'exclude': ['archive']}
        self.assertEqual(self.audit()['scopeHash'], suite_contract._hash({'source': 'manifest', 'roots': [[0, embedded]]}))

    def test_6_an_exclude_pattern_that_matched_no_folder_is_unused(self):
        self.declare({'version': 2, 'exclude': ['archive', 'nowhere', '**/kb/docs']})
        report = self.audit()
        unused = self.found(report, 'scope-unused-pattern')
        self.assertEqual([(item['path'], item['pattern'], item['scopeKind'], item['severity']) for item in unused],
                         [('agent-architecture.json', 'nowhere', 'exclude', 'warning')])
        self.assertEqual([(item['pattern'], item['folders']) for item in report['scope']['exclude']], [('archive', 1), ('nowhere', 0), ('**/kb/docs', 1)])
        self.declare({'version': 2, 'exclude': ['kb/a.md']})
        report = self.audit()
        self.assertEqual([item['pattern'] for item in self.found(report, 'scope-unused-pattern')], ['kb/a.md'])
        self.assertEqual(report['metrics']['files'], 7)

    def test_8_a_declaration_never_leaves_out_a_symbolic_link(self):
        outside = self.make('elsewhere', {'x.md': '# X\n', 'AGENTS.md': '# Shared\n'})
        os.symlink(outside, self.root / 'old')
        os.symlink(outside / 'AGENTS.md', self.root / 'CLAUDE.md')
        os.symlink(outside, self.root / 'node_modules')
        (self.root / 'AGENTS.md').write_text('# Entry\n[x](old/x.md)\n[y](node_modules/x.md)\n[z](old/gone.md)\n', encoding='utf-8')

        def reading():
            model = scanner.scan([str(self.root)])
            listed = sorted(node['relative'] for node in model['nodes'] if node['kind'] == 'symlink')
            status = {node['relative']: node['status'] for node in model['nodes'] if node['kind'] == 'unresolved'}
            return listed, status, sorted(issue['code'] for issue in model['issues'] if issue['code'] in {'symlink', 'broken'})
        control = reading()
        self.assertEqual(control, (['CLAUDE.md', 'old'], {'old/x.md': 'unscanned', 'node_modules/x.md': 'unscanned', 'old/gone.md': 'unscanned'},
                                   ['symlink', 'symlink']))
        self.declare({'version': 2, 'exclude': ['old', 'CLAUDE.md']})
        self.assertEqual(reading(), control)
        report = self.audit()
        self.assertEqual([(item['pattern'], item['folders']) for item in report['scope']['exclude']], [('old', 0), ('CLAUDE.md', 0)])
        self.assertEqual([item['pattern'] for item in self.found(report, 'scope-unused-pattern')], ['old', 'CLAUDE.md'])

    def test_an_opened_root_inside_an_excluded_folder_is_read_whole(self):
        nested = self.root / 'archive' / 'kb'
        (nested / 'AGENTS.md').write_text('# Nested\n[a](a.md)\n', encoding='utf-8')
        self.declare({'version': 2, 'exclude': ['archive']})
        model = scanner.scan([str(self.root), str(nested)])
        self.assertIn(str(nested / 'a.md'), {node['id'] for node in model['nodes']})
        self.assertNotIn(str(self.root / 'archive' / 'notes' / 'CLAUDE.md'), {node['id'] for node in model['nodes']})
        part = delta._part(model, str(self.root))
        self.assertFalse([node['id'] for node in part['nodes'] if node['id'].startswith(str(self.root / 'archive'))])
        self.assertEqual(part['scope']['exclude'], [{'pattern': 'archive', 'folders': 1, 'references': 0, 'root': str(self.root)}])
        self.assertIn(str(nested / 'a.md'), {node['id'] for node in delta._part(model, str(nested))['nodes']})


    def test_a_pattern_whose_folders_a_nested_project_reads_says_so(self):
        outer = self.make('outer', {'AGENTS.md': '# Outer\n', 'sub/AGENTS.md': '# Sub\n', 'sub/archive/old.md': '# Old\n[x](gone.md)\n',
                                    'other/archive/old.md': '# Old\n'})
        self.declare({'version': 2, 'exclude': ['sub/archive', 'other/archive']}, root=outer)
        alone = self.audit(roots=[outer])
        self.assertEqual([(item['pattern'], item['folders']) for item in alone['scope']['exclude']], [('sub/archive', 1), ('other/archive', 1)])
        self.assertEqual(self.found(alone, 'scope-unused-pattern'), [])
        both = self.audit(roots=[outer, outer / 'sub'])
        unused = self.found(both, 'scope-unused-pattern')
        self.assertEqual([item['pattern'] for item in unused], ['sub/archive'])
        self.assertIn('belong to another open project', unused[0]['message'])
        self.assertIn('opened alone, this project leaves them out', unused[0]['message'])
        self.assertNotIn('remove', unused[0]['message'])
        self.declare({'version': 2, 'exclude': ['sub/archive', 'nowhere']}, root=outer)
        messages = {item['pattern']: item['message'] for item in self.found(self.audit(roots=[outer, outer / 'sub']), 'scope-unused-pattern')}
        self.assertIn('Review or remove the declaration.', messages['nowhere'])
        self.assertNotIn('Review or remove', messages['sub/archive'])

    def test_a_folder_a_harness_reads_where_it_lies_is_kept_and_named(self):
        root = self.make('q', {'CLAUDE.md': '# Project\n', 'AGENTS.md': '# Project\n', 'archive/old/x.md': '# Old\n',
                               '.claude/rules/old/style.md': '# Style\n', '.claude/agents/old/rev.md': '---\nname: rev\ndescription: Reviews.\n---\nBody\n',
                               '.cursor/rules/old/always.mdc': '---\nalwaysApply: true\n---\nAlways.\n',
                               'plug/.claude-plugin/plugin.json': '{"name": "plug"}\n', 'plug/agents/old/helper.md': '# Helper\n',
                               'docs/agents/old/note.md': '# Note\n'})
        def start(report):
            return {name: (value['bytes'], sorted(item['path'] for item in value['files']))
                    for name, value in report['metrics']['mass']['alwaysLoaded']['byHarness'].items()}
        plain = self.audit(roots=[root])
        self.declare({'version': 2, 'exclude': ['**/old']}, root=root)
        report = self.audit(roots=[root])
        self.assertEqual(start(report), start(plain))
        self.assertIn('.claude/rules/old/style.md', start(report)['claude-code'][1])
        files = {node['relative'] for node in scanner.scan([str(root)])['nodes'] if node['kind'] not in {'directory', 'unresolved'}}
        self.assertLessEqual({'.claude/agents/old/rev.md', '.cursor/rules/old/always.mdc', 'plug/agents/old/helper.md'}, files)
        self.assertFalse({'archive/old/x.md', 'docs/agents/old/note.md'} & files)
        self.assertEqual([(item['pattern'], item['folders']) for item in report['scope']['exclude']], [('**/old', 2)])
        kept = self.found(report, 'scope-kept-folder')
        self.assertEqual([(item['pattern'], item['folder'], item['kept'], item['severity']) for item in kept],
                         [('**/old', '.claude/agents/old', 4, 'warning')])
        self.assertIn('Exclude pattern **/old matches folders a harness reads, such as .claude/agents/old', kept[0]['message'])
        only = self.make('only', {'CLAUDE.md': '# Project\n', '.claude/rules/old/style.md': '# Style\n'})
        self.declare({'version': 2, 'exclude': ['**/old']}, root=only)
        report = self.audit(roots=[only])
        self.assertEqual([(item['folder'], item['kept']) for item in self.found(report, 'scope-kept-folder')], [('.claude/rules/old', 1)])
        self.assertEqual((report['scope']['exclude'][0]['folders'], self.found(report, 'scope-unused-pattern')), (0, []))

    def test_the_part_of_a_root_keeps_a_folder_a_harness_reads_as_its_walk_does(self):
        outer = self.make('outer', {'CLAUDE.md': '# Outer\n', 'sub/AGENTS.md': '# Sub\n', '.claude/rules/old/style.md': '# Style\n',
                                    'plug/.claude-plugin/plugin.json': '{"name": "plug"}\n', 'plug/agents/old/helper.md': '# Helper\n',
                                    'archive/old/x.md': '# Old\n'})
        self.declare({'version': 2, 'exclude': ['**/old']}, root=outer)
        alone = scanner.scan([str(outer)])
        model = scanner.scan([str(outer), str(outer / 'sub')])
        inventoried = lambda reading: sorted(node['id'] for node in reading['nodes'] if node['kind'] not in {'unresolved', 'directory'})
        self.assertIn(str(outer / 'plug/agents/old/helper.md'), inventoried(alone))
        self.assertEqual(inventoried(delta._part(model, str(outer))), inventoried(alone))

    def test_a_pattern_that_names_an_opened_root_says_a_nested_project_reads_it(self):
        outer = self.make('outer', {'AGENTS.md': '# Outer\n', 'site/AGENTS.md': '# Site\n', 'site/page.md': '# Page\n'})
        self.declare({'version': 2, 'exclude': ['site']}, root=outer)
        self.assertEqual([(item['pattern'], item['folders']) for item in self.audit(roots=[outer])['scope']['exclude']], [('site', 1)])
        unused = self.found(self.audit(roots=[outer, outer / 'site']), 'scope-unused-pattern')
        self.assertEqual([item['pattern'] for item in unused], ['site'])
        self.assertIn('belong to another open project', unused[0]['message'])
        self.assertNotIn('Review or remove', unused[0]['message'])

    def test_a_pattern_with_a_control_character_or_a_text_direction_mark_is_refused(self):
        for value in ('ar\u202echive', 'archive\x85', 'a\u2066b', 'arch\u200five', 'tab\there', 'del\x7f'):
            for kind in ('exclude', 'runtimeWorkspace'):
                with self.subTest(value=value, kind=kind), self.assertRaises(ValueError) as caught:
                    validate_scope({'version': 2, kind: [value]})
                self.assertIn('a control character or a text direction mark is not accepted', str(caught.exception))
        self.assertEqual(validate_scope({'version': 2, 'exclude': ['arquivo-antigo', 'archivé', 'アーカイブ']})['exclude'],
                         ['arquivo-antigo', 'archivé', 'アーカイブ'])

    def test_an_unused_pattern_past_the_names_only_limit_is_not_conclusive(self):
        files = {'AGENTS.md': '# E\n', 'deep/l1/l2/archive/x.md': '# x\n', 'zz/archive/x.md': '# x\n',
                 **{f'aa/f{index}.md': '# f\n' for index in range(12)}}
        root = self.make('limited', files)
        self.declare({'version': 2, 'exclude': ['**/archive']}, root=root)
        self.assertEqual(self.audit(roots=[root])['scope']['exclude'][0]['folders'], 2)
        with mock.patch.object(scanner, 'MAX_FILES', 6), mock.patch.object(scanner, 'MAX_LOOKUP', 4):
            report = self.audit(roots=[root])
        self.assertEqual(report['scope']['exclude'][0]['folders'], 0)
        unused = self.found(report, 'scope-unused-pattern')
        self.assertEqual([(item['pattern'], item.get('conclusive')) for item in unused], [('**/archive', False)])
        self.assertIn('Not conclusive', unused[0]['message'])

    def test_an_import_into_an_excluded_folder_is_not_known(self):
        self.make('proj', {'CLAUDE.md': '# Project\n@shared/rules.md\n', 'shared/rules.md': '# Rules\n' + 'x' * 3000 + '\n'})

        def claude():
            return self.audit()['metrics']['mass']['alwaysLoaded']['byHarness']['claude-code']
        plain = claude()
        self.assertIn('shared/rules.md', [item['path'] for item in plain['files']])
        self.assertNotIn('import-excluded', plain['unknown'])
        self.declare({'version': 2, 'exclude': ['shared']})
        excluded = claude()
        self.assertEqual([item['path'] for item in excluded['files']], ['CLAUDE.md'])
        self.assertIs(excluded['complete'], False)
        self.assertIn('import-excluded', excluded['unknown'])
        self.assertTrue(any('@ import' in line and 'import-excluded' in line for line in self.audit()['limitations']))


class SuiteTests(Exclude):
    def test_the_snapshot_of_a_suite_reads_what_the_audit_reads(self):
        (self.root / 'AGENTS.md').write_text('# Entry\n[policy](archive/policy.md)\n', encoding='utf-8')
        (self.root / 'archive' / 'policy.md').write_text('# Policy\nline two\nline three\n', encoding='utf-8')
        suite = self.save('suite.json', {'version': 1, 'entry': 'AGENTS.md', 'scenarios': [{'id': 'normal', 'required': [
            {'path': 'archive/policy.md', 'startLine': 2, 'endLine': 3, 'contentHash': '0' * 64}]}]})
        listed = []
        real = os.scandir

        def scandir(path='.'):
            listed.append(os.fspath(path))
            return real(path)

        def requirements(*arguments):
            listed.clear()
            with mock.patch('os.scandir', scandir):
                report = self.audit('--suite', suite, *arguments)
            return sorted((item['code'], item.get('available')) for item in report['findings']
                          if item['code'] in {'requirement-stale', 'requirement-unavailable', 'required-unreachable'})
        archive = str(self.root / 'archive')
        missing = [('required-unreachable', False)]
        self.assertEqual(requirements(), [('requirement-stale', None)])
        self.assertIn(archive, listed)
        self.assertEqual(requirements('--scope', self.save('v2.json', {'version': 2, 'exclude': ['archive']})), missing)
        self.assertFalse([path for path in listed if path == archive or path.startswith(archive + '/')])
        self.declare({'version': 2, 'exclude': ['archive']})
        self.assertEqual(requirements(), missing)
        self.assertEqual(requirements('--scope', self.save('v1.json', {'version': 1})), [('requirement-stale', None)])

    def test_a_requirement_in_an_excluded_folder_says_the_folder_is_left_out(self):
        (self.root / 'AGENTS.md').write_text('# Entry\n[policy](archive/policy.md)\n[kb](kb/a.md)\n', encoding='utf-8')
        (self.root / 'archive' / 'policy.md').write_text('# Policy\nline two\n', encoding='utf-8')
        (self.root / 'kb' / 'gone.md').write_text('# Gone\nline two\n', encoding='utf-8')
        required = [{'path': path, 'startLine': 2, 'endLine': 2, 'contentHash': '0' * 64} for path in ('archive/policy.md', 'kb/gone.md')]
        suite = self.save('suite.json', {'version': 1, 'entry': 'AGENTS.md', 'scenarios': [{'id': 'normal', 'required': required}]})
        self.declare({'version': 2, 'exclude': ['archive']})
        messages = {item['path']: item['message'] for item in self.audit('--suite', suite)['findings'] if item['code'] == 'required-unreachable'}
        self.assertIn('in a folder the scope declaration leaves out (exclude)', messages['archive/policy.md'])
        self.assertEqual(messages['kb/gone.md'], 'There is no directed path by explicit reference from the entry to the requirement.')


class CompareTests(Exclude):
    def test_7_a_new_exclusion_is_a_different_audit_context(self):
        before = self.save('before.json', self.audit())
        self.declare({'version': 2, 'exclude': ['archive']})
        after = self.save('after.json', self.audit())
        code, text = self.run_cli('compare-audit', '--before', before, '--after', after)
        result = json.loads(text)
        context = [item for item in result['findings'] if item['code'] == 'audit-context-differs']
        self.assertEqual([item['differs'] for item in context], [['scopeHash']])
        self.assertEqual({item['code'] for item in result['resolved']}, {'ambiguous', 'unreachable'})
        code, text = self.run_cli('compare-audit', '--before', after, '--after', after)
        self.assertEqual((code, json.loads(text)['findings']), (0, []))


class AppTests(Exclude):
    def test_changes_after_the_declaration_changed_say_so_and_leave_out_what_it_left_out(self):
        isolate_home(self, self.folder)
        (self.root / 'AGENTS.md').write_text('# Entry\n[a](kb/a.md) [old](archive/kb/a.md) `a.md`\n', encoding='utf-8')
        (self.root / 'archive' / 'kb' / 'a.md').write_text('# Old A\n[gone](gone.md)\n', encoding='utf-8')
        workspace = Workspace(self.folder / 'state')
        workspace.open(str(self.root))
        (self.root / 'agent-architecture.json').write_text(json.dumps({'scope': {'version': 2, 'exclude': ['archive']}}), encoding='utf-8')
        workspace.refresh()
        changes = workspace.snapshot()['delta']
        self.assertEqual([(item['context'], item['path']) for item in changes['roots']], [('scope', str(self.root))])
        self.assertEqual([(item['code'], item['message']) for item in changes['warnings']], [('reference-context-scope', delta.CONTEXT_SCOPE)])
        self.assertEqual([item['relative'] for item in changes['files']['added']], ['agent-architecture.json'])
        self.assertEqual((changes['files']['removed'], changes['files']['uncompared']), ([], 3))
        self.assertEqual(changes['relations']['removed'], [])
        self.assertGreater(changes['relations']['uncompared'], 0)
        self.assertEqual([(item['code'], item['target']) for item in changes['findings']['resolved']], [('ambiguous', 'a.md')])
        self.assertFalse([item for item in changes['findings']['resolved'] if item['path'].startswith('archive/')])
        workspace.adopt_reference()
        restarted = Workspace(self.folder / 'state')
        restarted.open(str(self.root))
        (self.root / 'agent-architecture.json').unlink()
        restarted.refresh()
        changes = restarted.snapshot()['delta']
        self.assertEqual([item['context'] for item in changes['roots']], ['scope'])
        self.assertEqual([item['relative'] for item in changes['files']['removed']], ['agent-architecture.json'])
        self.assertEqual((changes['files']['added'], changes['files']['uncompared']), ([], 3))
        self.assertEqual([(item['code'], item['target']) for item in changes['findings']['new']], [('ambiguous', 'a.md')])
        restarted.adopt_reference()
        restarted.refresh()
        changes = restarted.snapshot()['delta']
        self.assertEqual(([item['context'] for item in changes['roots']], changes['warnings'], changes['files']['uncompared']), (['same'], [], 0))

    def test_the_part_of_a_root_leaves_out_what_its_declaration_does_where_a_nested_root_reads_it(self):
        outer = self.make('outer', {'AGENTS.md': '# Outer\n[old](sub/archive/old.md)\n', 'sub/AGENTS.md': '# Sub\n[k](keep.md)\n', 'sub/keep.md': '# Keep\n',
                                    'sub/archive/old.md': '# Old\n[x](gone.md)\n'})
        self.declare({'version': 2, 'exclude': ['sub/archive']}, root=outer)
        alone = scanner.scan([str(outer)])
        model = scanner.scan([str(outer), str(outer / 'sub')])
        self.assertIn(str(outer / 'sub/archive/old.md'), {node['id'] for node in model['nodes'] if node['status'] == 'resolved'})
        part = delta._part(model, str(outer))
        inventoried = lambda reading: sorted(node['id'] for node in reading['nodes'] if node['kind'] not in {'unresolved', 'directory'})
        self.assertEqual(inventoried(part), inventoried(alone))
        self.assertFalse([edge for edge in part['edges'] if edge['origin'].startswith(str(outer / 'sub/archive'))])
        self.assertNotIn(str(outer / 'sub/archive/gone.md'), {node['id'] for node in part['nodes']})
        self.assertEqual([item['code'] for item in audit_report.audit(part)['findings'] if item['code'] == 'broken'], [])
        self.assertIn('archive/old.md', {node['relative'] for node in delta._part(model, str(outer / 'sub'))['nodes']})

    def test_9_the_app_honours_and_lists_the_exclusion_of_a_project(self):
        isolate_home(self, self.folder)
        (self.root / 'AGENTS.md').write_text('# Entry\n[old](archive/kb/a.md)\n', encoding='utf-8')
        self.declare({'version': 2, 'exclude': ['archive']})
        workspace = Workspace(self.folder / 'state')
        workspace.open(str(self.root))
        snapshot = workspace.snapshot()
        self.assertEqual(snapshot['scope']['exclude'], [{'pattern': 'archive', 'folders': 1, 'references': 1, 'root': str(self.root)}])
        self.assertFalse([node for node in snapshot['nodes'] if node['relative'].startswith('archive') and node['kind'] != 'unresolved'])
        self.assertEqual([(node['relative'], node['status']) for node in snapshot['nodes'] if node['kind'] == 'unresolved'],
                         [('archive/kb/a.md', 'excluded')])
        self.declare(None)
        workspace.refresh()
        snapshot = workspace.snapshot()
        self.assertEqual(snapshot['scope']['exclude'], [])
        self.assertIn('archive/kb/a.md', {node['relative'] for node in snapshot['nodes'] if node['kind'] != 'unresolved'})


if __name__ == '__main__':
    unittest.main()
