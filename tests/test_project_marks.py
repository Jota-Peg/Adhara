import contextlib
import io
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / 'server'))
from server import cli, project_marks, scanner  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
from workspace import Workspace  # noqa: E402

FILES = {
    'AGENTS.md': '# Entry\n[Guide](docs/guide.md)\n[Out](out/report.md)\n[Missing](docs/a.md)\n[Other](docs/b.md)\n',
    'docs/guide.md': '# Guide\n',
    'notes/loose.md': '# Loose\n[x](gone.md)\n',
}
REASON = 'Created by the agent at run time.'
OUT = {'code': 'broken', 'in': 'AGENTS.md', 'to': 'out/report.md', 'reason': REASON}


def manifest(*marks, **keys):
    if 'expected' in keys:
        return json.dumps(keys)
    body = ',\n'.join('    ' + json.dumps(mark) for mark in marks)
    rest = ''.join(f',\n  {json.dumps(key)}: {json.dumps(value)}' for key, value in keys.items())
    return '{\n  "expected": [\n' + body + '\n  ]' + rest + '\n}\n'


def isolate_home(case, base):
    base = Path(base).resolve()
    (base / 'home').mkdir(exist_ok=True)
    environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
    environment['HOME'] = str(base / 'home')
    for patcher in (mock.patch.dict(os.environ, environment, clear=True), mock.patch.object(external, 'CEILING', str(base)),
                    mock.patch.object(external, 'MANAGED_PATHS', {name: str(base / 'etc' / name) for name in external.MANAGED_PATHS})):
        patcher.start()
        case.addCleanup(patcher.stop)


class Marks(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='aae-project-marks-')
        self.addCleanup(self.temp.cleanup)
        self.folder = Path(self.temp.name)
        self.root = self.make('proj', FILES)

    def make(self, name, files):
        root = self.folder / name
        for path, text in files.items():
            (root / path).parent.mkdir(parents=True, exist_ok=True)
            (root / path).write_text(text, encoding='utf-8')
        return root

    def mark(self, *marks, root=None, **keys):
        (root or self.root).joinpath('agent-architecture.json').write_text(manifest(*marks, **keys), encoding='utf-8')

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
    def found(report, code, target=None, path=None):
        return [item for item in report['findings'] if item['code'] == code
                and (target is None or item.get('target') == target) and (path is None or item.get('path') == path)]

    @staticmethod
    def manifest_warnings(report):
        return [item['message'] for item in report['findings'] if item['code'] == 'manifest']


class AuditTests(Marks):
    def test_1_a_mark_silences_only_its_class(self):
        plain = self.audit('--fail-on', 'broken', code=1)
        self.assertEqual(plain['summary']['byCode'], {'broken': 4, 'unreachable': 1})
        self.assertEqual(plain['summary']['expected'], {'total': 0, 'byCode': {}})
        self.assertIsNone(plain['expectedHash'])
        self.assertFalse([item for item in plain['findings'] if 'expected' in item])

        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'reason': REASON},
                  {'code': 'unreachable', 'in': 'notes/*.md', 'reason': 'Read on demand.'})
        marked = self.audit('--fail-on', 'broken', code=1)
        taken = [(item['code'], item['path'], item.get('target'), item['expected']) for item in marked['findings'] if 'expected' in item]
        self.assertEqual(sorted(taken), [
            ('broken', 'AGENTS.md', 'docs/a.md', {'reason': REASON, 'mark': 0}),
            ('broken', 'AGENTS.md', 'docs/b.md', {'reason': REASON, 'mark': 0}),
            ('broken', 'AGENTS.md', 'out/report.md', {'reason': REASON, 'mark': 0}),
            ('unreachable', 'notes/loose.md', None, {'reason': 'Read on demand.', 'mark': 1})])
        self.assertEqual({item['id'] for item in marked['findings']}, {item['id'] for item in plain['findings']})
        self.assertEqual(marked['summary']['byCode'], {'broken': 1})
        self.assertEqual(marked['summary']['bySeverity'], {'error': 0, 'incomplete': 0, 'warning': 1, 'info': 0})
        self.assertEqual(marked['summary']['expected'], {'total': 4, 'byCode': {'broken': 3, 'unreachable': 1}})
        self.assertEqual(marked['gate']['matched'], {'broken': 1})
        self.assertEqual(self.found(marked, 'broken', 'gone.md')[0].get('expected'), None)
        self.assertRegex(marked['expectedHash'], r'^[0-9a-f]{64}$')

        self.mark({'code': 'broken', 'in': '**', 'reason': REASON})
        whole = self.audit('--fail-on', 'broken', code=0)
        self.assertEqual((whole['status'], whole['gate']['matched']), ('pass', {'broken': 0}))
        self.assertEqual(whole['summary']['byCode'], {'unreachable': 1})
        self.assertEqual(self.found(whole, 'unreachable')[0].get('expected'), None)

    def test_a_mark_takes_the_outside_root_reading_of_the_same_reference(self):
        repository = self.make('repo', {'shared/up.md': '# Up\n'})
        (repository / '.git').mkdir()
        files = {**FILES, 'AGENTS.md': FILES['AGENTS.md'] + '[Up](shared/up.md)\n'}
        checkout, copy = self.make('repo/proj', files), self.make('copy', files)
        up = {'code': 'broken', 'in': 'AGENTS.md', 'to': 'shared/up.md', 'reason': REASON}
        self.assertEqual(len(self.found(self.audit(roots=[checkout]), 'outside-root', 'shared/up.md')), 1)
        for root, code in ((checkout, 'outside-root'), (copy, 'broken')):
            with self.subTest(code=code):
                self.mark(up, root=root)
                report = self.audit(roots=[root])
                self.assertEqual(self.found(report, code, 'shared/up.md')[0]['expected'], {'reason': REASON, 'mark': 0})
                self.assertEqual(self.found(report, 'expected-unused'), [])
                self.mark({**up, 'code': 'ambiguous'}, root=root)
                self.assertNotIn('expected', self.found(self.audit(roots=[root]), code, 'shared/up.md')[0])

    def test_2_to_narrows_the_mark_to_one_target(self):
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'to': 'docs/a.md', 'reason': REASON})
        report = self.audit('--fail-on', 'broken', code=1)
        self.assertEqual(self.found(report, 'broken', 'docs/a.md')[0]['expected'], {'reason': REASON, 'mark': 0})
        for target in ('docs/b.md', 'out/report.md'):
            self.assertNotIn('expected', self.found(report, 'broken', target)[0])
        self.assertEqual(report['summary']['byCode']['broken'], 3)
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'to': './docs/a.md', 'reason': REASON})
        report = self.audit()
        self.assertNotIn('expected', self.found(report, 'broken', 'docs/a.md')[0])
        self.assertEqual(len(self.found(report, 'expected-unused')), 1)

    def test_first_declared_mark_wins(self):
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'to': 'docs/a.md', 'reason': 'First.'},
                  {'code': 'broken', 'in': '*.md', 'reason': 'Second.'})
        report = self.audit()
        self.assertEqual(self.found(report, 'broken', 'docs/a.md')[0]['expected'], {'reason': 'First.', 'mark': 0})
        self.assertEqual(self.found(report, 'broken', 'docs/b.md')[0]['expected'], {'reason': 'Second.', 'mark': 1})
        self.assertEqual(self.found(report, 'expected-unused'), [])

    def test_3_an_unused_mark_is_a_warning_and_not_conclusive_on_a_partial_reading(self):
        self.mark(OUT, {'code': 'broken', 'in': 'docs/*.md', 'reason': 'Nothing there.'})
        report = self.audit('--fail-on', 'expected-unused', code=1)
        unused = self.found(report, 'expected-unused')
        self.assertEqual([(item['severity'], item['path'], item['line'], item['pattern'], item['mark']) for item in unused],
                         [('warning', 'agent-architecture.json', 4, 'broken docs/*.md', 1)])
        self.assertNotIn('conclusive', unused[0])
        self.assertNotIn('Not conclusive', unused[0]['message'])
        self.assertEqual(report['summary']['byCode']['expected-unused'], 1)
        self.assertEqual(len(unused), 1)

        (self.root / 'docs/big.md').write_text('# Big\n' + 'x' * 2000 + '\n', encoding='utf-8')
        with mock.patch.object(scanner, 'MAX_BYTES', 1000):
            partial = self.audit()
        self.assertTrue(partial['metrics']['partial'])
        unused = self.found(partial, 'expected-unused')
        self.assertEqual([(item['pattern'], item['conclusive']) for item in unused], [('broken docs/*.md', False)])
        self.assertIn('Not conclusive', unused[0]['message'])
        (self.root / 'docs/big.md').unlink()
        with mock.patch.object(scanner, 'MAX_BYTES', 1000):
            complete = self.audit()
        self.assertFalse(complete['metrics']['partial'])
        self.assertNotIn('conclusive', self.found(complete, 'expected-unused')[0])

    def test_4_the_list_of_codes_is_closed(self):
        plain = self.audit()
        for code in ('limit', 'basename-resolved', 'manifest', 'expected-unused', 'Broken', 'outside-root'):
            with self.subTest(code=code):
                self.mark({'code': code, 'in': '**', 'reason': REASON})
                report = self.audit()
                self.assertEqual(self.manifest_warnings(report), [
                    'Invalid expected mark 0, ignored: code must be one of broken, unresolved-name, ambiguous, unreachable.'])
                self.assertEqual(self.found(report, 'manifest')[0]['line'], 3)
                self.assertFalse([item for item in report['findings'] if 'expected' in item])
                self.assertEqual(report['expectedHash'], None)
                self.assertEqual({key: value for key, value in report['summary']['byCode'].items() if key != 'manifest'},
                                 plain['summary']['byCode'])
        self.mark({'code': 'unreachable', 'in': 'notes/loose.md', 'to': 'x.md', 'reason': REASON})
        report = self.audit()
        self.assertEqual(self.manifest_warnings(report), [
            'Invalid expected mark 0, ignored: to does not apply to unreachable, which has no target.'])
        self.assertNotIn('expected', self.found(report, 'unreachable')[0])
        self.mark({'code': 'unreachable', 'in': 'notes/loose.md', 'reason': REASON})
        report = self.audit()
        self.assertEqual(self.manifest_warnings(report), [])
        self.assertEqual(self.found(report, 'unreachable')[0]['expected'], {'reason': REASON, 'mark': 0})

    def test_5_malformed_marks_are_warnings_and_the_audit_goes_on(self):
        cases = [
            ({'expected': OUT}, ['The expected list must be a list of marks; it was ignored.']),
            ({'expected': None}, ['The expected list must be a list of marks; it was ignored.']),
            ({'expected': [OUT] * 201}, ['The expected list takes at most 200 marks; it has 201 and was ignored whole.']),
            ({'expected': [{'code': 'broken', 'in': 'AGENTS.md'}, OUT]},
             ['Invalid expected mark 0, ignored: reason is required: a text of 1 to 500 characters.']),
            ({'expected': [{**OUT, 'reason': ' \n '}]},
             ['Invalid expected mark 0, ignored: reason is required: a text of 1 to 500 characters.']),
            ({'expected': [{**OUT, 'reason': 'x' * 501}]},
             ['Invalid expected mark 0, ignored: reason is required: a text of 1 to 500 characters.']),
            ({'expected': [{**OUT, 'reason': 'bell\x07'}]},
             ['Invalid expected mark 0, ignored: The reason cannot have control characters or text direction marks; only line breaks are accepted.']),
            ({'expected': [{**OUT, 'reason': 'turned ‮around'}]},
             ['Invalid expected mark 0, ignored: The reason cannot have control characters or text direction marks; only line breaks are accepted.']),
            ({'expected': [{**OUT, 'path': 'AGENTS.md'}]},
             ["Invalid expected mark 0, ignored: unknown field 'path'; a mark has code, in, to and reason."]),
            ({'expected': [{'code': 'broken', 'reason': REASON}]},
             ['Invalid expected mark 0, ignored: in is required: the path or the pattern of the files.']),
            ({'expected': [{**OUT, 'in': '/AGENTS.md'}]},
             ['Invalid expected mark 0, ignored: in: the pattern /AGENTS.md must be relative to the root, without a leading /.']),
            ({'expected': [{**OUT, 'in': '../AGENTS.md'}]},
             ['Invalid expected mark 0, ignored: in: the pattern ../AGENTS.md has an empty, "." or ".." segment.']),
            ({'expected': [{**OUT, 'to': ''}]},
             ['Invalid expected mark 0, ignored: to must be a text of 1 to 4096 characters.']),
            ({'expected': ['broken AGENTS.md', OUT]},
             ['Invalid expected mark 0, ignored: a mark must be a JSON object.']),
            ({'expected': [{**OUT, 'to': 'out/report.md\x1b[31m'}]},
             ['Invalid expected mark 0, ignored: to cannot have control characters or text direction marks.']),
            ({'expected': [{**OUT, 'to': 'out/\u202ereport.md'}]},
             ['Invalid expected mark 0, ignored: to cannot have control characters or text direction marks.']),
            ({'expected': [{**OUT, 'to': 'out/report.md\nx'}]},
             ['Invalid expected mark 0, ignored: to cannot have control characters or text direction marks.']),
            ({'expected': [{**OUT, 'in': 'AGENTS.md\x85'}]},
             ['Invalid expected mark 0, ignored: in cannot have control characters or text direction marks.']),
            ({'expected': [{**OUT, 'in': 'AGENTS\u2067.md'}]},
             ['Invalid expected mark 0, ignored: in cannot have control characters or text direction marks.']),
        ]
        for keys, warnings in cases:
            with self.subTest(warnings=warnings):
                (self.root / 'agent-architecture.json').write_text(json.dumps(keys), encoding='utf-8')
                report = self.audit('--fail-on', 'broken', code=1)
                self.assertEqual(self.manifest_warnings(report), warnings)
                self.assertEqual(report['status'], 'fail')
                self.assertEqual(len(self.found(report, 'broken')), 4)
                valid = isinstance(keys['expected'], list) and len(keys['expected']) <= 200 and OUT in keys['expected']
                self.assertEqual('expected' in self.found(report, 'broken', 'out/report.md')[0], valid)
        (self.root / 'agent-architecture.json').write_text(json.dumps({'expected': [{**OUT, 'reason': 'a\r\n' + 'x' * 497}] * 200}), encoding='utf-8')
        report = self.audit()
        self.assertEqual(self.manifest_warnings(report), [])
        self.assertEqual(self.found(report, 'broken', 'out/report.md')[0]['expected'], {'reason': 'a\n' + 'x' * 497, 'mark': 0})
        self.assertEqual(len(self.found(report, 'expected-unused')), 199)
        (self.root / 'agent-architecture.json').write_text('{"expected": [', encoding='utf-8')
        report = self.audit()
        self.assertEqual(len(self.found(report, 'manifest')), 1)
        self.assertFalse([item for item in report['findings'] if 'expected' in item])

    def test_6_no_reference_comes_from_the_expected_subtree(self):
        inside = [
            {**OUT, 'reason': 'See ./docs/other-missing.md and [x](gone2.md) and @docs/imported.md.'},
            {'code': 'broken', 'in': 'AGENTS.md', 'path': 'docs/ghost.md', 'target': 'docs/ghost2.md', 'reason': 'x'},
            {'code': 'broken', 'in': 'AGENTS.md', 'to': 'docs/a.md', 'reason': 'Read with ./docs/ghost3.md.'},
        ]
        ghosts = {'./docs/other-missing.md', 'gone2.md', 'docs/imported.md', 'docs/ghost.md', 'docs/ghost2.md', './docs/ghost3.md'}
        self.mark(*inside, notes=[{'path': 'docs/after.md'}])
        report = self.audit()
        targets = {item.get('target') for item in report['findings']}
        self.assertEqual(targets & ghosts, set())
        references = [(item['code'], item['target'], item['line']) for item in report['findings']
                      if item.get('path') == 'agent-architecture.json' and item['code'] not in {'manifest', 'expected-unused'}]
        self.assertEqual(references, [('broken', 'docs/after.md', 7)])
        self.assertEqual(self.found(report, 'broken', 'out/report.md')[0]['expected']['mark'], 0)

        (self.root / 'agent-architecture.json').write_text(json.dumps({'notes': inside}, indent=2), encoding='utf-8')
        control = {item.get('target') for item in self.audit()['findings'] if item.get('path') == 'agent-architecture.json'}
        self.assertEqual(control & ghosts, ghosts)

        self.mark()
        nested = '{"expected": [{"path": "docs/nested-ghost.md"}],\n "expected": [{"target": "docs/nested-ghost2.md"}]}\n'
        (self.root / 'notes/agent-architecture.json').write_text(nested, encoding='utf-8')
        report = self.audit()
        self.assertEqual({item.get('target') for item in report['findings']} & {'docs/nested-ghost.md', 'docs/nested-ghost2.md'}, set())
        (self.root / 'notes/agent-architecture.json').write_text(nested.replace('"expected"', '"notes"'), encoding='utf-8')
        control = {item.get('target') for item in self.audit()['findings'] if item.get('path') == 'notes/agent-architecture.json'}
        self.assertEqual(control & {'docs/nested-ghost.md', 'docs/nested-ghost2.md'}, {'docs/nested-ghost.md', 'docs/nested-ghost2.md'})

    def test_7_no_expected_gives_the_report_without_marks(self):
        self.mark(OUT, {'code': 'limit', 'in': '**', 'reason': REASON}, {'code': 'broken', 'in': 'docs/*.md', 'reason': REASON})
        size = (self.root / 'agent-architecture.json').stat().st_size
        marked = self.audit('--fail-on', 'broken', code=1)
        bare = self.audit('--fail-on', 'broken', '--no-expected', code=1)
        self.assertEqual(marked['summary']['expected']['total'], 1)
        self.assertTrue(self.manifest_warnings(marked))
        self.assertEqual(len(self.found(marked, 'expected-unused')), 1)
        empty = '{"expected": []}'
        (self.root / 'agent-architecture.json').write_text(empty + ' ' * (size - len(empty)), encoding='utf-8')
        self.assertEqual(bare, self.audit('--fail-on', 'broken', code=1))
        self.assertIsNone(bare['expectedHash'])
        self.assertFalse([item for item in bare['findings'] if 'expected' in item or item['code'] in {'manifest', 'expected-unused'}])
        self.mark({**OUT, 'reason': 'See ./docs/ghost.md.'})
        self.assertFalse(self.found(self.audit('--no-expected'), 'broken', 'docs/ghost.md'))

    def test_9_nested_roots_take_the_marks_of_the_root_the_finding_is_reported_under(self):
        outer = self.make('outer', {'AGENTS.md': '# Outer\n[Gone](gone.md)\n[Inner](inner/AGENTS.md)\n',
                                    'inner/AGENTS.md': '# Inner\n[Gone](gone.md)\n'})
        inner = outer / 'inner'
        self.mark({'code': 'broken', 'in': 'inner/AGENTS.md', 'reason': 'Outer mark.'}, root=outer)
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'reason': 'Inner mark.'}, root=inner)
        both = self.audit(roots=[outer, inner])
        gone = {(item['root'], item['path']): item.get('expected') for item in self.found(both, 'broken', 'gone.md')}
        self.assertEqual(gone, {(0, 'AGENTS.md'): None, (1, 'AGENTS.md'): {'reason': 'Inner mark.', 'mark': 0}})
        unused = self.found(both, 'expected-unused')
        self.assertEqual([(item['root'], item['path'], item['pattern']) for item in unused],
                         [(0, 'agent-architecture.json', 'broken inner/AGENTS.md')])
        alone = self.audit(roots=[outer])
        gone = {item['path']: item.get('expected') for item in self.found(alone, 'broken', 'gone.md')}
        self.assertEqual(gone, {'AGENTS.md': None, 'inner/AGENTS.md': {'reason': 'Outer mark.', 'mark': 0}})
        self.assertEqual(self.found(alone, 'expected-unused'), [])
        self.assertNotEqual(both['expectedHash'], alone['expectedHash'])

    def test_scope_option_never_replaces_the_marks(self):
        self.mark(OUT)
        scope = self.folder / 'scope.json'
        scope.write_text(json.dumps({'version': 1, 'localFiles': ['docs/a.md']}), encoding='utf-8')
        report = self.audit('--scope', scope)
        self.assertEqual(report['scope']['source'], 'flag')
        self.assertEqual(self.found(report, 'broken', 'out/report.md')[0]['expected']['mark'], 0)

    def test_the_example_of_the_schema_is_valid(self):
        example = cli.schema_contract()['expectedContract']['example']
        marks, problems = project_marks.read(json.dumps({'expected': example}), example)
        self.assertEqual((len(marks), problems), (3, []))

    def test_expected_hash_follows_the_marks_and_their_order(self):
        second = {'code': 'unreachable', 'in': 'notes/*.md', 'reason': 'Read on demand.'}
        self.mark(OUT, second)
        first = self.audit()['expectedHash']
        self.assertEqual(self.audit()['expectedHash'], first)
        self.mark(second, OUT)
        self.assertNotEqual(self.audit()['expectedHash'], first)
        self.mark(OUT, {**second, 'reason': 'Other reason.'})
        self.assertNotEqual(self.audit()['expectedHash'], first)
        self.mark(OUT, second, {'code': 'limit', 'in': '**', 'reason': REASON})
        self.assertEqual(self.audit()['expectedHash'], first)

    def test_a_mark_with_text_that_is_not_valid_unicode_is_refused_alone(self):
        utf8 = 'a text with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.'
        cases = {
            'reason': ({**OUT, 'reason': 'sur\udcffrogate'}, f'reason: {utf8}'),
            'to': ({'code': 'broken', 'in': 'AGENTS.md', 'to': 'docs/\udcff.md', 'reason': REASON}, f'to: {utf8}'),
            'in': ({'code': 'broken', 'in': 'docs/\udcff.md', 'reason': REASON},
                   'in: a pattern with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.'),
        }
        for field, (bad, why) in cases.items():
            with self.subTest(field=field):
                (self.root / 'agent-architecture.json').write_text(json.dumps({'expected': [bad, OUT]}), encoding='utf-8')
                exit_code, text = self.run_cli('audit', '--root', self.root)
                self.assertEqual(exit_code, 0, text)
                report = json.loads(text)
                self.assertEqual(self.manifest_warnings(report), [f'Invalid expected mark 0, ignored: {why}'])
                self.assertEqual(self.found(report, 'broken', 'out/report.md')[0]['expected'], {'reason': REASON, 'mark': 1})
                self.assertEqual(self.found(report, 'expected-unused'), [])
                self.assertRegex(report['expectedHash'], r'^[0-9a-f]{64}$')

    def test_the_marks_are_kept_out_of_the_reading_in_linear_time(self):
        def seconds(key, place):
            text = '{' + ','.join([f'"{key}":0'] * 6000) + ',"a":[' + ','.join(['""'] * 25000) + ']}'
            (self.root / place).write_text(text, encoding='utf-8')
            best = None
            for _ in range(2):
                start = time.perf_counter()
                self.audit('--summary')
                spent = time.perf_counter() - start
                best = spent if best is None else min(best, spent)
            (self.root / place).unlink()
            return best
        for place in ('agent-architecture.json', 'notes/agent-architecture.json'):
            with self.subTest(place=place):
                plain, hidden = seconds('other', place), seconds(project_marks.KEY, place)
                self.assertLess(hidden / plain, 3, f'{plain:.2f}s with another key, {hidden:.2f}s with {project_marks.KEY}')

    def test_identical_unused_marks_on_one_line_have_ids_of_their_own(self):
        same = {'code': 'broken', 'in': 'zz.md', 'reason': REASON}
        marks = [same, same, same, {'code': 'broken', 'in': 'a b', 'reason': REASON}, {'code': 'broken', 'in': 'a', 'to': 'b', 'reason': REASON}]
        (self.root / 'agent-architecture.json').write_text(json.dumps({'expected': marks}), encoding='utf-8')
        model = scanner.scan([str(self.root)])
        unused = [(issue['mark'], issue['line'], issue['id']) for issue in model['issues'] if issue['code'] == 'expected-unused']
        self.assertEqual([(mark, line) for mark, line, _ in unused], [(index, 1) for index in range(5)])
        self.assertEqual(len({identity for _, _, identity in unused}), 5)
        report = self.audit()
        self.assertEqual(len({item['id'] for item in self.found(report, 'expected-unused')}), 5)

    def test_a_mark_an_earlier_one_shadows_says_which(self):
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'reason': 'Covers.'}, {**OUT, 'reason': 'Shadowed.'},
                  {'code': 'broken', 'in': 'docs/*.md', 'reason': 'Nothing there.'})
        report = self.audit()
        self.assertEqual(self.found(report, 'broken', 'out/report.md')[0]['expected'], {'reason': 'Covers.', 'mark': 0})
        unused = {item['mark']: item for item in self.found(report, 'expected-unused')}
        self.assertEqual(sorted(unused), [1, 2])
        self.assertEqual(unused[1]['shadowedBy'], 0)
        self.assertEqual(unused[1]['message'], 'Expected mark without effect (broken AGENTS.md out/report.md): every observation it matches '
                                               'is taken first by an earlier mark, such as mark 0. Review or remove the mark.')
        self.assertNotIn('shadowedBy', unused[2])
        self.assertEqual(unused[2]['message'], 'Expected mark without effect (broken docs/*.md): no observation of this project matched it. '
                                               'Review or remove the mark.')
        (self.root / 'docs/big.md').write_text('# Big\n' + 'x' * 2000 + '\n', encoding='utf-8')
        with mock.patch.object(scanner, 'MAX_BYTES', 1000):
            partial = {item['mark']: item for item in self.found(self.audit(), 'expected-unused')}
        self.assertNotIn('conclusive', partial[1])
        self.assertIs(partial[2]['conclusive'], False)

    def test_past_its_budget_the_shadow_check_says_it_was_not_checked(self):
        self.mark({'code': 'broken', 'in': '**', 'reason': 'Covers.'}, {'code': 'broken', 'in': 'zz/*.md', 'reason': 'Nothing there.'},
                  {'code': 'broken', 'in': 'notes/*.md', 'reason': 'Shadowed.'})
        unused = {item['mark']: item for item in self.found(self.audit(), 'expected-unused')}
        self.assertEqual((unused[2]['shadowedBy'], 'shadowedBy' in unused[1]), (0, False))
        with mock.patch.object(project_marks, 'SHADOW_BUDGET', 2):
            unused = {item['mark']: item for item in self.found(self.audit(), 'expected-unused')}
        self.assertIn('no observation of this project matched it', unused[1]['message'])
        self.assertNotIn('shadowedBy', unused[2])
        self.assertEqual(unused[2]['message'], 'Expected mark without effect (broken notes/*.md): it took no observation. Whether an earlier '
                                               'mark takes first what it matches was not checked, past the limit of 2 comparisons in a scan. '
                                               'Review or remove the mark.')

    def test_unused_marks_against_many_taken_files_cost_at_most_the_budget(self):
        deep = '/'.join(['a' * 200] * 8)
        for index in range(300):
            folder = self.root / deep / f'f{index}'
            folder.mkdir(parents=True)
            (folder / 'doc.md').write_text('[x](missing.md)\n', encoding='utf-8')
        hostile = [{'code': 'broken', 'in': '**/' + '*a' * 140 + f'z{index}', 'reason': REASON} for index in range(150)]
        self.mark({'code': 'broken', 'in': '**', 'reason': 'Covers.'}, *hostile)

        def seconds(*arguments):
            start = time.perf_counter()
            self.audit('--summary', *arguments)
            return time.perf_counter() - start
        with mock.patch.object(project_marks, 'SHADOW_BUDGET', 2_000):
            plain = min(seconds('--no-expected') for _ in range(2))
            marked = min(seconds() for _ in range(2))
        self.assertLess(marked / plain, 4, f'{plain:.2f}s without marks, {marked:.2f}s with them')


class CompareTests(Marks):
    def compare(self, before, after, *arguments, lines=False):
        options = ('--format', 'lines') if lines else ()
        code, text = self.run_cli('compare-audit', '--before', before, '--after', after, *options, *arguments)
        return code, (text if lines else json.loads(text))

    def test_8_different_marks_name_expected_hash(self):
        before = self.save('before.json', self.audit())
        self.mark(OUT)
        after = self.save('after.json', self.audit())
        code, result = self.compare(before, after)
        self.assertEqual(code, 0)
        context = [item for item in result['findings'] if item['code'] == 'audit-context-differs']
        self.assertEqual([item['differs'] for item in context], [['expectedHash']])
        self.assertIn('Different project marks', context[0]['message'])
        self.assertEqual((result['new'], result['resolved']), ([], []))
        self.assertEqual(self.compare(before, after, '--fail-on', 'audit-context-differs')[0], 1)
        code, same = self.compare(after, after)
        self.assertEqual((code, [item['code'] for item in same['findings']]), (0, []))
        old = json.loads(before.read_text(encoding='utf-8'))
        del old['expectedHash']
        self.assertEqual([item['code'] for item in self.compare(self.save('old.json', old), before)[1]['findings']], [])
        self.assertEqual([item['differs'] for item in self.compare(self.save('old.json', old), after)[1]['findings']], [['expectedHash']])

    def test_8_a_new_finding_a_mark_takes_is_new_and_fails_the_gate(self):
        self.mark({'code': 'broken', 'in': '**', 'reason': REASON})
        before = self.save('before.json', self.audit())
        with (self.root / 'AGENTS.md').open('a', encoding='utf-8') as handle:
            handle.write('[New](docs/new.md)\n')
        after = self.save('after.json', self.audit('--fail-on', 'broken', code=0))
        code, result = self.compare(before, after, '--fail-on', 'broken')
        self.assertEqual(code, 1)
        self.assertEqual(result['status'], 'fail')
        self.assertEqual([(item['code'], item['target'], item['expected']) for item in result['new']],
                         [('broken', 'docs/new.md', {'reason': REASON, 'mark': 0})])
        self.assertFalse([item for item in result['findings'] if item['code'] == 'audit-context-differs'])
        self.assertEqual(self.compare(before, before, '--fail-on', 'broken')[0], 0)

    def test_8_lines_format(self):
        before = self.save('before.json', self.audit())
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'reason': REASON},
                  {'code': 'ambiguous', 'in': 'docs/*.md', 'reason': 'Never there.'})
        with (self.root / 'AGENTS.md').open('a', encoding='utf-8') as handle:
            handle.write('[New](docs/new.md)\n')
        with (self.root / 'notes/loose.md').open('a', encoding='utf-8') as handle:
            handle.write('[Lost](lost‮.md)\n')
        after = self.save('after.json', self.audit())
        code, text = self.compare(before, after, lines=True)
        self.assertEqual(code, 0)
        self.assertEqual(text.splitlines(), [
            'audit-context-differs: expectedHash',
            f'AGENTS.md:6 broken docs/new.md [expected: {REASON}]',
            'agent-architecture.json:4 expected-unused ambiguous docs/*.md',
            'notes/loose.md:3 broken lost\\u202e.md',
        ])
        for gate in ('broken', 'any', 'audit-context-differs', 'unreachable'):
            with self.subTest(gate=gate):
                self.assertEqual(self.compare(before, after, '--fail-on', gate, lines=True)[0],
                                 self.compare(before, after, '--fail-on', gate)[0])
        self.assertEqual(self.compare(before, after, '--fail-on', 'broken', lines=True)[0], 1)
        self.assertEqual(self.compare(before, before, lines=True), (0, ''))
        code, text = self.compare(before, self.folder / 'missing.json', lines=True)
        self.assertEqual(code, 2)
        self.assertRegex(text, r'^invalid-input: [^\n]+\n$')
        with (self.root / 'AGENTS.md').open('a', encoding='utf-8') as handle:
            handle.write(''.join(f'[Gone {index}](gone/{index}.md)\n' for index in range(60)))
        code, text = self.compare(before, self.save('many.json', self.audit()), lines=True)
        self.assertEqual(len(text.splitlines()), 51)
        self.assertEqual(text.splitlines()[-1], '… and 14 more')

    def test_lines_name_the_root_with_several_roots(self):
        outer = self.make('outer', {'AGENTS.md': '# Outer\n', 'inner/AGENTS.md': '# Inner\n'})
        roots = [outer, outer / 'inner']
        before = self.save('before.json', self.audit(roots=roots))
        (outer / 'inner/AGENTS.md').write_text('# Inner\n[Gone](gone.md)\n', encoding='utf-8')
        after = self.save('after.json', self.audit(roots=roots))
        self.assertEqual(self.compare(before, after, lines=True), (0, '[1] AGENTS.md:2 broken gone.md\n'))

    def test_lines_escape_every_line_break(self):
        breaks = [chr(code) for code in range(0x110000) if len(f'a{chr(code)}b'.splitlines()) > 1]
        self.assertTrue({'\n', '\r', '\x0b', '\x0c', '\x1c', '\x1d', '\x1e', '\x85', '\u2028', '\u2029'} <= set(breaks))
        text = cli._plain('x'.join(breaks))
        self.assertEqual(text.splitlines(), [text])
        before = self.save('before.json', self.audit())
        self.mark({'code': 'broken', 'in': 'AGENTS.md', 'reason': 'one\u2028docs/forged.md:9 broken injected'})
        with (self.root / 'AGENTS.md').open('a', encoding='utf-8') as handle:
            handle.write('[New](docs/new.md)\n')
        (self.root / 'docs/ev\u2029FAKE.md').write_text('# Ev\n[Gone](gone.md)\n', encoding='utf-8')
        code, text = self.compare(before, self.save('after.json', self.audit()), lines=True)
        self.assertEqual(code, 0)
        self.assertEqual(text.splitlines(), text.split('\n')[:-1])
        self.assertIn('AGENTS.md:6 broken docs/new.md [expected: one\\u2028docs/forged.md:9 broken injected]', text.splitlines())

    def test_lines_are_bounded_in_bytes(self):
        before = self.save('before.json', self.audit())
        with (self.root / 'AGENTS.md').open('a', encoding='utf-8') as handle:
            handle.write(''.join(f'[x](gone{index}.md#{"A" * 15000})\n' for index in range(60)))
        code, text = self.compare(before, self.save('long.json', self.audit()), lines=True)
        self.assertEqual(code, 0)
        self.assertLessEqual(len(text.encode('utf-8')), cli.MAX_LINES_BYTES)
        lines = text.splitlines()
        self.assertRegex(lines[-1], r'^… and \d+ more$')
        self.assertEqual(len(lines) - 1 + int(lines[-1].split()[2]), 60)
        self.assertTrue(lines[0].startswith('AGENTS.md:6 broken gone0.md#AAA') and lines[0].endswith('…'))

    def test_lines_leave_out_a_new_info_finding(self):
        before = self.save('before.json', self.audit())
        with (self.root / 'notes/loose.md').open('a', encoding='utf-8') as handle:
            handle.write('See `guide.md`.\n')
        after = self.save('after.json', self.audit())
        code, result = self.compare(before, after)
        self.assertEqual([(item['code'], item['severity']) for item in result['new']], [('basename-resolved', 'info')])
        self.assertEqual(self.compare(before, after, lines=True), (0, ''))
        with (self.root / 'notes/loose.md').open('a', encoding='utf-8') as handle:
            handle.write('[Gone](gone-too.md)\n')
        self.assertEqual(self.compare(before, self.save('worse.json', self.audit()), lines=True), (0, 'notes/loose.md:4 broken gone-too.md\n'))

    def test_lines_list_a_new_info_finding_the_gate_counts(self):
        before = self.save('before.json', self.audit())
        (self.root / 'docs/orphan.md').write_text('# Orphan\n', encoding='utf-8')
        with (self.root / 'notes/loose.md').open('a', encoding='utf-8') as handle:
            handle.write('See `guide.md`.\n')
        after = self.save('after.json', self.audit())
        code, result = self.compare(before, after, '--fail-on', 'unreachable')
        self.assertEqual((code, result['gate']['matched']), (1, {'unreachable': 1}))
        self.assertEqual(self.compare(before, after, '--fail-on', 'unreachable', lines=True), (1, 'docs/orphan.md unreachable\n'))
        self.assertEqual(self.compare(before, after, '--fail-on', 'basename-resolved,unreachable', lines=True),
                         (1, 'docs/orphan.md unreachable\nnotes/loose.md:3 basename-resolved guide.md\n'))
        self.assertEqual(self.compare(before, after, lines=True), (0, ''))

    def test_lines_print_an_argument_error_on_one_line(self):
        for options in (('--format', 'lines'), ('--format=lines',), ('--form', 'lines')):
            with self.subTest(options=options):
                code, text = self.run_cli('compare-audit', '--before', self.folder / 'x.json', *options)
                self.assertEqual(code, 2)
                self.assertRegex(text, r'^invalid-input: [^\n]*--after[^\n]*\n$')
        code, text = self.run_cli('compare-audit', '--before', self.folder / 'x.json')
        self.assertEqual((code, json.loads(text)['kind']), (2, 'error'))

    def test_lines_say_when_the_comparison_is_incomplete(self):
        (self.root / 'docs/big.md').write_text('# Big\n' + 'x' * 2000 + '\n', encoding='utf-8')
        with mock.patch.object(scanner, 'MAX_BYTES', 1000):
            partial = self.save('partial.json', self.audit())
        code, text = self.compare(partial, partial, lines=True)
        self.assertEqual(code, 3)
        self.assertRegex(text, r'^comparison-incomplete: Partial or inconclusive audit in before and after: [^\n]+\n$')


class AppTests(Marks):
    def setUp(self):
        super().setUp()
        isolate_home(self, self.folder)

    def test_10_a_project_mark_puts_the_finding_among_the_expected_ones(self):
        self.mark(OUT, {'code': 'broken', 'in': 'docs/*.md', 'reason': 'Nothing there.'})
        workspace = Workspace(self.folder / 'state')
        workspace.open(str(self.root))
        snapshot = workspace.snapshot()
        self.assertTrue(all(Path(item['path']).is_relative_to(self.folder.resolve()) for item in snapshot['external']))
        marked = [(issue['code'], issue.get('target'), issue['expected']) for issue in snapshot['issues'] if 'expected' in issue]
        self.assertEqual(marked, [('broken', 'out/report.md', {'reason': REASON, 'mark': 0})])
        self.assertEqual(snapshot['expected'], {})
        self.assertEqual([(mark['root'], mark['mark'], mark['in'], mark['matched']) for mark in snapshot['marks']],
                         [(str(self.root), 0, 'AGENTS.md', 1), (str(self.root), 1, 'docs/*.md', 0)])
        report = self.audit()
        active = {}
        for issue in snapshot['issues']:
            if 'expected' not in issue and issue['code'] in report['summary']['byCode']:
                active[issue['code']] = active.get(issue['code'], 0) + 1
        self.assertEqual(active, report['summary']['byCode'])
        self.assertEqual(sum(1 for issue in snapshot['issues'] if 'expected' in issue), report['summary']['expected']['total'])
        unused = [issue for issue in snapshot['issues'] if issue['code'] == 'expected-unused']
        self.assertEqual([(issue['pattern'], issue['line']) for issue in unused], [('broken docs/*.md', 4)])
        self.mark()
        workspace.refresh()
        snapshot = workspace.snapshot()
        self.assertFalse([issue for issue in snapshot['issues'] if 'expected' in issue])
        self.assertEqual(snapshot['marks'], [])

    def test_a_mark_with_text_that_is_not_valid_unicode_never_stops_the_opening(self):
        for index, bad in enumerate(({**OUT, 'reason': 'sur\udcffrogate'}, {'code': 'broken', 'in': 'zz', 'to': 't\udcff', 'reason': REASON})):
            with self.subTest(bad=json.dumps(bad)):
                (self.root / 'agent-architecture.json').write_text(json.dumps({'expected': [bad, OUT]}), encoding='utf-8')
                workspace = Workspace(self.folder / f'state-{index}')
                workspace.open(str(self.root))
                snapshot = workspace.snapshot()
                self.assertEqual([(issue['code'], issue.get('target'), issue['expected']) for issue in snapshot['issues'] if 'expected' in issue],
                                 [('broken', 'out/report.md', {'reason': REASON, 'mark': 1})])
                self.assertEqual([issue['line'] for issue in snapshot['issues'] if issue['code'] == 'manifest'], [1])


if __name__ == '__main__':
    unittest.main()
