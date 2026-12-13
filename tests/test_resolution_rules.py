import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest

from server import audit, cli, scanner
from server.scanner import references


def make(root, files):
    for relative, text in files.items():
        path = Path(root) / relative
        if relative.endswith('/'):
            path.mkdir(parents=True, exist_ok=True)
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
    return Path(root)


class Case(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='aae-resolution-')
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)

    def scan(self, *roots):
        return scanner.scan([str(root) for root in roots])

    def edges(self, model, root):
        return {(os.path.relpath(e['source'], root), e['raw']): (os.path.relpath(e['target'], root), e['resolvedBy'])
                for e in model['edges'] if e['kind'] != 'scope'}

    def findings(self, model, *codes):
        return [(f['code'], f.get('path'), f.get('target')) for f in audit.audit(model)['findings'] if f['code'] in codes]

    def codes(self, model):
        return sorted((i['code'], i.get('target')) for i in model['issues'] if i.get('target'))


class ConventionNames(Case):
    def test_the_list_is_the_decided_one(self):
        self.assertEqual(scanner.CONVENTION_NAMES, {'AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GEMINI.md', 'SKILL.md', 'README.md', 'settings.json',
                                                    'settings.local.json', 'plugin.json', 'hooks.json', '.mcp.json', 'agent-architecture.json', 'package.json'})

    def test_a_single_far_file_with_the_name_is_no_link(self):
        root = make(self.base / 'one', {'AGENTS.md': '# Rules\n\nEach skill has a `SKILL.md`. Keep a `README.md` per package. The `config.yaml` holds settings. Codex reads `AGENTS.md`.\n',
                                        'vendor/lib/README.md': '# lib\n', 'tools/skills/lint/SKILL.md': '---\nname: lint\n---\n', 'deploy/k8s/config.yaml': 'a: 1\n'})
        model = self.scan(root)
        self.assertEqual(self.edges(model, root), {('AGENTS.md', 'config.yaml'): ('deploy/k8s/config.yaml', 'basename'),
                                                   ('AGENTS.md', 'AGENTS.md'): ('AGENTS.md', 'file')})
        self.assertEqual(model['stats']['ignored']['convention-name'], 2)
        self.assertEqual(self.codes(model), [])
        self.assertEqual(self.findings(model, 'basename-resolved'), [('basename-resolved', 'AGENTS.md', 'config.yaml')])
        unreachable = sorted(f[1] for f in self.findings(model, 'unreachable'))
        self.assertEqual(unreachable, ['tools/skills/lint/SKILL.md', 'vendor/lib/README.md'])

    def test_two_files_with_the_name_are_no_ambiguity(self):
        root = make(self.base / 'two', {'AGENTS.md': 'Each skill has a `SKILL.md`. Keep a `README.md` per package.\n',
                                        'vendor/a/README.md': '# a\n', 'vendor/b/README.md': '# b\n',
                                        'tools/skills/a/SKILL.md': '# a\n', 'tools/skills/b/SKILL.md': '# b\n'})
        model = self.scan(root)
        self.assertEqual(self.codes(model), [])
        self.assertEqual(model['stats']['ignored']['convention-name'], 2)
        make(root, {'AGENTS.md': '`a/README.md` and `skills/b/SKILL.md` and `vendor/README.md`\n'})
        model = self.scan(root)
        self.assertEqual(self.edges(model, root), {('AGENTS.md', 'a/README.md'): ('vendor/a/README.md', 'suffix'),
                                                   ('AGENTS.md', 'skills/b/SKILL.md'): ('tools/skills/b/SKILL.md', 'suffix'),
                                                   ('AGENTS.md', 'vendor/README.md'): ('vendor/README.md', None)})
        self.assertEqual(self.codes(model), [('broken', 'vendor/README.md')])

    def test_the_file_skill_and_root_steps_still_resolve(self):
        root = make(self.base / 'steps', {'AGENTS.md': '# e\n[Skill](skills/x/SKILL.md)\n',
                                          'skills/x/SKILL.md': '# x\n[Ref](references/a.md)\n',
                                          'skills/x/references/a.md': 'Back to `SKILL.md`; the project rules are in `AGENTS.md`; this folder has a `README.md`.\n',
                                          'skills/x/references/README.md': '# here\n'})
        model = self.scan(root)
        edges = self.edges(model, root)
        self.assertEqual(edges[('skills/x/references/a.md', 'SKILL.md')], ('skills/x/SKILL.md', 'skill'))
        self.assertEqual(edges[('skills/x/references/a.md', 'AGENTS.md')], ('AGENTS.md', 'root'))
        self.assertEqual(edges[('skills/x/references/a.md', 'README.md')], ('skills/x/references/README.md', 'file'))
        self.assertEqual(model['stats']['ignored']['convention-name'], 0)

    def test_links_scope_and_the_probe(self):
        repository = make(self.base / 'repo', {'.git/': '', 'CLAUDE.md': '# repository\n', 'README.md': '# repository\n'})
        root = make(repository / 'proj', {'AGENTS.md': '[guide](README.md) `CLAUDE.md` `CLAUDE.local.md`\n'})
        model = scanner.scan([str(root)], {'version': 1, 'localFiles': ['CLAUDE.local.md']})
        self.assertEqual(self.edges(model, root)[('AGENTS.md', 'README.md')], ('../README.md', None))
        self.assertEqual(self.codes(model), [('outside-root', 'README.md')])
        self.assertEqual([e['declared'] for e in model['edges'] if e['raw'] == 'CLAUDE.local.md'], [{'kind': 'localFiles', 'pattern': 'CLAUDE.local.md'}])
        self.assertEqual(model['stats']['ignored']['convention-name'], 1)

    def test_a_backtick_name_in_a_fence_keeps_its_reason(self):
        root = make(self.base / 'fence', {'AGENTS.md': '```text\n`README.md`\n```\n`README.md`\n', 'x/README.md': '# x\n'})
        model = self.scan(root)
        self.assertEqual({k: v for k, v in model['stats']['ignored'].items() if v}, {'fenced': 1, 'convention-name': 1})


class WorkingDirectory(Case):
    def test_a_dot_mention_with_the_root_name(self):
        repository = make(self.base / 'repo', {'.git/': '', 'CLAUDE.md': '# repo\n',
                                               '.claude/agents/a.md': '# A\n\nDelegate to `./.claude/agents/y.md`.\n', '.claude/agents/y.md': '# Y\n'})
        root = repository / '.claude'
        model = self.scan(root)
        self.assertEqual(self.edges(model, root), {('agents/a.md', './.claude/agents/y.md'): ('agents/y.md', 'root-dot')})
        self.assertEqual(self.codes(model), [])
        self.assertEqual(self.findings(model, 'root-dot-resolved'), [('root-dot-resolved', 'agents/a.md', './.claude/agents/y.md')])

    def test_a_parent_mention_found_above_the_root_is_outside_root(self):
        repository = make(self.base / 'repo', {'.git/': '', 'shared/X.md': '# X\n'})
        root = make(repository / 'proj', {'AGENTS.md': '# Proj\n[notes](sub/notes.md)\n',
                                          'sub/notes.md': '# Notes\n\nRun from the project folder; the shared doc is `../shared/X.md`.\n\nAs a link: [X](../shared/X.md)\n'})
        model = self.scan(root)
        self.assertEqual(self.codes(model), [('broken', '../shared/X.md'), ('outside-root', '../shared/X.md')])
        outside = next(i for i in model['issues'] if i['code'] == 'outside-root')
        broken = next(i for i in model['issues'] if i['code'] == 'broken')
        self.assertEqual((outside['syntax'], outside['line'], outside['levels'], outside['ancestor']), ('path', 3, 1, str(repository)))
        self.assertEqual(broken['syntax'], 'markdown')
        self.assertIn('at ../shared/X.md', outside['message'])
        self.assertEqual(model['stats']['probe']['ancestors'][0]['probes'], 1)
        alone = make(self.base / 'alone', {'AGENTS.md': '# Proj\n[notes](sub/notes.md)\n',
                                           'sub/notes.md': (root / 'sub/notes.md').read_text(encoding='utf-8')})
        before = {f['target'] + f['syntax']: f for f in audit.audit(self.scan(alone))['findings'] if f['code'] == 'broken'}
        after = next(f for f in audit.audit(model)['findings'] if f['code'] == 'outside-root')
        self.assertEqual(after['legacyId'], before['../shared/X.mdpath']['id'])
        checkout, copy = audit.run([str(root)]), audit.run([str(alone)])
        self.assertEqual(sorted((f['code'], f['line']) for f in checkout['findings'] if f.get('target') == '../shared/X.md'),
                         [('broken', 5), ('outside-root', 3)])
        comparison = audit.compare_audits(copy, checkout, ['any'])
        self.assertEqual((comparison['status'], comparison['new'], comparison['resolved'], len(comparison['reclassified'])), ('pass', [], [], 1))

    def test_a_parent_mention_inside_another_open_root_resolves(self):
        repository = make(self.base / 'repo', {'shared/X.md': '# X\n', 'AGENTS.md': '# repo\n'})
        root = make(repository / 'proj', {'AGENTS.md': '# Proj\n', 'sub/notes.md': 'Shared: `../shared/X.md`; local: `../AGENTS.md`.\n'})
        model = self.scan(repository, root)
        edges = self.edges(model, repository)
        self.assertEqual(edges[('proj/sub/notes.md', '../shared/X.md')], ('shared/X.md', 'root-up'))
        self.assertEqual(edges[('proj/sub/notes.md', '../AGENTS.md')], ('proj/AGENTS.md', 'file'))
        self.assertEqual(self.codes(model), [])
        self.assertEqual([(f['code'], f['target'], f['resolvedTo'], f['resolvedBy']) for f in audit.audit(model)['findings'] if f['code'] == 'root-up-resolved'],
                         [('root-up-resolved', '../shared/X.md', 'shared/X.md', 'root-up')])
        self.assertEqual(model['stats']['resolution']['root-up'], 1)

    def test_what_stays_as_it_was(self):
        plain = make(self.base / 'plain', {'shared/X.md': '# X\n', 'proj/sub/notes.md': '`../shared/X.md`\n', 'proj/AGENTS.md': '`../shared/X.md`\n'})
        model = self.scan(plain / 'proj')
        self.assertEqual(self.codes(model), [('broken', '../shared/X.md')])
        self.assertEqual(next(n for n in model['nodes'] if n['id'] == str(plain / 'shared/X.md'))['status'], 'external')
        linked = make(self.base / 'linked', {'.git/': '', 'real/X.md': '# X\n', 'proj/sub/notes.md': '`../shared/X.md`\n'})
        os.symlink(linked / 'real', linked / 'shared')
        self.assertEqual(self.codes(self.scan(linked / 'proj')), [('broken', '../shared/X.md')])
        far = make(self.base / 'far', {'X.md': '# X\n', 'repo/.git/': '', 'repo/proj/a/b/notes.md': '`../../X.md`\n'})
        self.assertEqual(self.codes(self.scan(far / 'repo' / 'proj')), [('broken', '../../X.md')])


class LinkWithoutExtension(Case):
    def test_the_markdown_file_in_that_same_place(self):
        root = make(self.base / 'site', {'AGENTS.md': '[docs](docs/index.md)\n',
                                         'docs/index.md': '- [Agent loop](./agent-loop)\n- [bare](agent-loop)\n- [up](../docs/agent-loop)\n'
                                                          '- [reference][r]\n- [mention] `./agent-loop`\n- [folder](./guide)\n- [two](./both)\n\n[r]: agent-loop\n',
                                         'docs/agent-loop.md': '# Agent loop\n', 'docs/guide/index.md': '# Guide\n',
                                         'docs/both.md': '# md\n', 'docs/both.markdown': '# markdown\n'})
        model = self.scan(root)
        edges = {key: value for key, value in self.edges(model, root).items() if key != ('docs/index.md', './agent-loop')}
        edges[('docs/index.md', './agent-loop')] = next((os.path.relpath(e['target'], root), e['resolvedBy']) for e in model['edges']
                                                       if e['raw'] == './agent-loop' and e['kind'] == 'markdown')
        for raw in ('./agent-loop', 'agent-loop', '../docs/agent-loop'):
            with self.subTest(raw=raw):
                self.assertEqual(edges[('docs/index.md', raw)], ('docs/agent-loop.md', 'extension'))
        self.assertEqual(edges[('docs/index.md', './guide')], ('docs/guide', 'file'))
        self.assertEqual(self.codes(model), [('broken', './agent-loop'), ('broken', './both')])
        self.assertEqual(model['stats']['resolution']['extension'], 5)
        self.assertEqual(sorted(f[2] for f in self.findings(model, 'extension-resolved')),
                         ['../docs/agent-loop', './agent-loop', 'agent-loop', 'agent-loop', 'agent-loop'])

    def test_a_name_with_an_extension_and_a_wikilink_keep_their_rules(self):
        root = make(self.base / 'kept', {'AGENTS.md': '[v](./v1.2) [[agent-loop]] [t](./notes.txt) [e](docs/trail.)\n', 'agent-loop.md': '# a\n',
                                         'v1.2.md': '# v\n', 'notes.txt.md': '# n\n', 'docs/trail..md': '# t\n'})
        model = self.scan(root)
        self.assertEqual(self.edges(model, root)[('AGENTS.md', 'agent-loop')], ('agent-loop.md', 'file'))
        self.assertEqual(self.codes(model), [('broken', './notes.txt'), ('broken', './v1.2'), ('broken', 'docs/trail.')])


class LinkTextOverTwoLines(Case):
    def extracted(self, text):
        return [(raw, line) for raw, syntax, line, _ in references(text, '.md') if syntax == 'markdown']

    def test_one_paragraph_list_item_or_quote(self):
        cases = {
            'prose': ('Good prose [wrapped link\ntext](ok.md) here.\n', 2),
            'item': ('- reads: [the long-term memory node that this agent reads before every\n  task](memory/node.md)\n', 2),
            'quote': ('> quote [wrapped\n> text](ok.md)\n', 2),
            'nested quote': ('> > deep [wrapped\n> > text](ok.md)\n', 2),
            'nested item': ('- a\n    - nested [wrapped\n      text](ok.md)\n', 3),
            'image': ('See ![a wrapped\ndiagram](ok.md).\n', 2),
            'empty text after': ('Read [\nthe guide](ok.md).\n', 2),
            'code span inside': ('See [`a code\nspan`](ok.md).\n', 2),
        }
        for name, (text, line) in cases.items():
            with self.subTest(case=name):
                self.assertEqual([found[1] for found in self.extracted(text)], [line])

    def test_block_boundaries_are_never_crossed(self):
        cases = {
            'heading on the first line': '## Heading with [open\ntext](h1.md) after a heading.\n',
            'heading on the second line': 'Paragraph with [open\n## heading](h2.md)\n',
            'separate items': '- Range [0, 1\n- detail](l1.md)\n',
            'a list interrupts the paragraph': 'Paragraph [open\n* item](l2.md)\n',
            'ordered items': '1. first [open\n2. second](l3.md)\n',
            'table rows': '| [0, 10 | a |\n| 10+ | see](t1.md) |\n',
            'table without outer pipes': 'a [0, 10 | b\nc | see](t2.md)\n',
            'setext =': 'Setext [open\n===\nx](s1.md)\n',
            'setext -': 'Setext [open\n---\nx](s2.md)\n',
            'indented code': 'Before.\n\n    indented [code\npara](i1.md)\n',
            'indented second line': 'see [the long\n    text](i2.md)\n',
            'indented second line with a tab': 'see [the long\n\ttext](i3.md)\n',
            'three lines': 'A [long\nlink text\nhere](x.md)\n',
            'blank line': 'A [open\n\ntext](x.md)\n',
            'fence': '```md\nA [open\ntext](x.md)\n```\n',
            'fence closing': 'A [open\n```\ntext](x.md)\n',
            'frontmatter': '---\ntitle: a [open\nname: b](x.md)\n---\n',
            'html': '<div>a [open\ntext](x.md)</div>\n',
            'html on the second line': 'A [open\n<b>text</b>](x.md)\n',
            'definition': '[a]: x.md "t [\nmore](y.md)\n',
            'escaped': 'A \\[open\ntext](x.md)\n',
            'wikilink': 'A [[open\ntext](x.md)\n',
            'in code': 'A `[open\ntext](x.md)`\n',
            'closed bracket': 'A [b] open\ntext](x.md)\n',
            'lazy quote': '> quote [open\ntext](x.md)\n',
            'thematic break': 'A [open\n***\ntext](x.md)\n',
            'bracket in the text': 'A [open\nte[x]t](x.md)\n',
        }
        for name, text in cases.items():
            with self.subTest(case=name):
                self.assertEqual(self.extracted(text), [])

    def test_line_evidence_and_reach(self):
        root = make(self.base / 'wrap', {'AGENTS.md': '# Agent\n\n- reads: [the long-term memory node that this agent reads before every\n  task](memory/node.md)\n',
                                         'memory/node.md': '# Memory node\n'})
        model = self.scan(root)
        (edge,) = [e for e in model['edges'] if e['raw'] == 'memory/node.md']
        self.assertEqual((edge['line'], edge['evidence'], edge['kind']), (4, 'task](memory/node.md)', 'markdown'))
        self.assertEqual(model['stats']['reachability']['unreachable'], 0)
        self.assertEqual([raw for raw, *_ in references('A [open\ntext](x.md)\n', '.txt')], [])


class OtherProject(Case):
    FILES = {'loja/CLAUDE.md': '# Store\n[guide](docs/guide.md)\n', 'loja/docs/guide.md': 'Deploy with `scripts/deploy.sh`; see `notes/release.md`.\n',
             'caixa/CLAUDE.md': '# Till\n', 'caixa/scripts/deploy.sh': 'echo deploy\n',
             'loja/notes/release.md': '# Release\n', 'compartilhado/scripts/check.sh': 'echo\n'}

    def test_a_cousin_project_is_a_warning_with_the_project(self):
        root = make(self.base / 'clientes', self.FILES)
        model = self.scan(root)
        (edge,) = [e for e in model['edges'] if e['raw'] == 'scripts/deploy.sh']
        self.assertEqual((edge['target'], edge['resolvedBy'], edge['otherProject']), (str(root / 'caixa/scripts/deploy.sh'), 'suffix', str(root / 'caixa')))
        report = audit.audit(model)
        (finding,) = [f for f in report['findings'] if f['code'] == 'other-project-resolved']
        self.assertEqual((finding['severity'], finding['path'], finding['target'], finding['resolvedTo'], finding['resolvedBy'], finding['project']),
                         ('warning', 'loja/docs/guide.md', 'scripts/deploy.sh', 'caixa/scripts/deploy.sh', 'suffix', 'caixa'))
        self.assertIn('another project (caixa)', finding['message'])
        self.assertEqual(report['summary']['byCode'].get('suffix-resolved'), 1)
        alone = self.scan(root / 'loja')
        self.assertEqual(self.codes(alone), [('broken', 'scripts/deploy.sh')])

    def test_same_project_below_above_or_no_project_stays_info(self):
        root = make(self.base / 'clientes', {**self.FILES, 'loja/docs/guide.md': '`scripts/check.sh` `sub/inner.md` `top.md`\n',
                                             'loja/area/sub/CLAUDE.md': '# Inner\n', 'loja/area/sub/inner.md': '# Inner\n',
                                             'outro/top.md': '# top\n', 'notes.md': '`scripts/deploy.sh`\n'})
        model = self.scan(root)
        self.assertFalse([e for e in model['edges'] if e.get('otherProject')])
        report = audit.audit(model)
        self.assertEqual(sorted((f['code'], f['path'], f['target']) for f in report['findings'] if f['code'].endswith('-resolved')),
                         [('basename-resolved', 'loja/docs/guide.md', 'top.md'), ('suffix-resolved', 'loja/docs/guide.md', 'scripts/check.sh'),
                          ('suffix-resolved', 'loja/docs/guide.md', 'sub/inner.md'), ('suffix-resolved', 'notes.md', 'scripts/deploy.sh')])
        make(root, {'CLAUDE.md': '# Clients\n', 'loja/docs/guide.md': '`policy/rules.md`\n', 'policy/rules.md': '# rules\n'})
        self.assertFalse([e for e in self.scan(root)['edges'] if e.get('otherProject')])

    def test_an_ambiguity_and_a_convention_name_stay_as_they_are(self):
        root = make(self.base / 'clientes', {**self.FILES, 'loja/docs/guide.md': '`scripts/deploy.sh` `README.md`\n',
                                             'outro/scripts/deploy.sh': 'echo\n', 'caixa/README.md': '# p\n'})
        model = self.scan(root)
        self.assertEqual(self.codes(model), [('ambiguous', 'scripts/deploy.sh')])
        self.assertEqual(model['stats']['ignored']['convention-name'], 1)

    def test_the_schema_publishes_the_codes(self):
        output = io.StringIO()
        with contextlib.redirect_stdout(output):
            cli.main(['schema'])
        codes = json.loads(output.getvalue())['auditContract']['codes']
        self.assertTrue(codes['other-project-resolved'].startswith('warning: '))
        for code in ('root-up-resolved', 'extension-resolved'):
            self.assertTrue(codes[code].startswith('info: '), code)


if __name__ == '__main__':
    unittest.main()
