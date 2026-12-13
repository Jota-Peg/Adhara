import builtins
import os
from unittest import mock

from tests.context_model import Tree, context, scanner


class Convention(Tree):
    harness = 'agents-md'

    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'app', git=True)
        self.write(self.top / 'AGENTS.md', 'ROOT\n')
        self.write(self.top / 'pkg/AGENTS.md', 'PKG\n')
        self.write(self.top / 'pkg/sub/AGENTS.md', 'SUB\n')
        self.write(self.top / 'CLAUDE.md', 'C\n')

    def test_the_file_of_the_opened_folder_at_the_start_and_the_nested_ones_when_their_folder_is_read(self):
        result = self.resolve(self.top)
        entry, = result['start']
        self.assertEqual((entry['id'], entry['rule'], entry['kind'], entry['origin'], entry['order'], entry['bytes'], entry['lines']),
                         (f'instructions:{self.top}/AGENTS.md', 'instructions', 'instructions', 'project', 1, 5, 1))
        self.assertEqual((entry['grade'], entry['source'], entry['node']), ('documented', 'https://agents.md', entry['path']))
        self.assertEqual({entry['path']: (entry['rule'], entry['trigger']) for entry in result['demand']},
                         {str(self.top / 'pkg/AGENTS.md'): ('nested-instructions', {'kind': 'folder-read', 'folder': str(self.top / 'pkg')}),
                          str(self.top / 'pkg/sub/AGENTS.md'): ('nested-instructions', {'kind': 'folder-read', 'folder': str(self.top / 'pkg/sub')})})
        self.assertEqual((result['version'], result['harness'], result['table'], result['orderBasis'], result['budget']),
                         (1, 'agents-md', 'agents-md@2', 'documented', None))
        self.assertEqual((result['description'], result['config'], result['never'], result['unknown'], result['notes']), ([], [], [], [], []))
        self.assertEqual(result['totals'], {'start': {'files': 1, 'bytes': 5, 'complete': True}, 'description': {'files': 0, 'bytes': 0, 'complete': True},
                                            'demand': {'files': 2, 'bytes': 8, 'complete': True}})

    def test_the_working_folder_does_not_change_what_the_convention_says(self):
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.names(result['start'], self.top), ['AGENTS.md'])
        self.assertEqual(self.names(result['demand'], self.top), ['pkg/AGENTS.md', 'pkg/sub/AGENTS.md'])
        self.assertEqual((result['cwd'], result['root']), (str(self.top / 'pkg'), str(self.top)))

    def test_with_a_folder_opened_inside_another_the_nearest_root_is_the_one_of_the_session(self):
        result = self.resolve(self.top / 'pkg/sub', self.top, self.top / 'pkg')
        self.assertEqual(result['root'], str(self.top / 'pkg'))
        self.assertEqual(self.names(result['start'], self.top), ['pkg/AGENTS.md'])
        self.assertEqual(self.names(result['demand'], self.top), ['pkg/sub/AGENTS.md'])

    def test_the_answer_needs_no_look_outside_the_projects_and_opens_no_file(self):
        model = scanner.scan([str(self.top)])
        self.assertNotIn('external', model)
        for path in self.top.rglob('*.md'):
            path.unlink()
        result = context.resolve(model, 'agents-md', str(self.top), home=str(self.home))
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': 5, 'complete': True})
        self.assertEqual(result['home'], str(self.home))

    def test_the_same_model_gives_the_same_answer(self):
        model = self.model(self.top)
        for name in context.HARNESSES:
            self.assertEqual(self.resolve(self.top, name=name, model=model), self.resolve(self.top, name=name, model=model), name)


class ModelOnly(Tree):
    def test_no_harness_touches_the_disk(self):
        top = self.folder(self.work / 'app', git=True)
        for place in ('AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.claude/settings.json', '.claude/rules/r.md', '.claude/skills/s/SKILL.md',
                      '.codex/config.toml', '.cursor/rules/a.mdc', '.agents/rules/b.md', 'pkg/AGENTS.md', 'pkg/CLAUDE.md'):
            self.write(top / place, '{}' if place.endswith('.json') else 'x = 1\n' if place.endswith('.toml') else '@pkg/AGENTS.md\n')
        for place in ('.claude/CLAUDE.md', '.claude/settings.json', '.codex/AGENTS.md', '.codex/config.toml', '.gemini/GEMINI.md', 'CLAUDE.md'):
            self.write(self.home / place, '{}' if place.endswith('.json') else 'x = 1\n' if place.endswith('.toml') else 'U\n')
        self.write(self.memory(top) / 'MEMORY.md', '- [t](t.md)\n')
        self.write(self.memory(top) / 't.md', 'T\n')
        self.write(self.managed['claude-managed'] / 'CLAUDE.md', 'POLICY\n')
        model = self.model(top)

        def refuse(*args, **kwargs):
            raise AssertionError(f'the disk was consulted: {args}')

        patches = [mock.patch.object(os, name, refuse) for name in ('stat', 'lstat', 'scandir', 'listdir', 'open', 'readlink', 'access')]
        patches.append(mock.patch.object(builtins, 'open', refuse))
        for patch in patches:
            patch.start()
        try:
            answers = {name: context.resolve(model, name, str(top / 'pkg')) for name in context.HARNESSES}
        finally:
            for patch in patches:
                patch.stop()
        self.assertEqual({name: len(answer['start']) > 0 for name, answer in answers.items()}, dict.fromkeys(context.HARNESSES, True))
        self.assertEqual({answer['home'] for answer in answers.values()}, {str(self.home)})


class Refusals(Tree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'app', git=True)
        self.write(self.top / 'AGENTS.md', 'ROOT\n')
        self.write(self.top / 'docs/guide.md', 'G\n')
        (self.top / 'link').symlink_to('docs')
        self.write(self.home / '.claude/CLAUDE.md', 'USER\n')
        self.write(self.work / 'other/AGENTS.md', 'OTHER\n')
        self.scanned = self.model(self.top)

    def refused(self, name, cwd, model=None):
        with self.assertRaises(context.Refused) as raised:
            context.resolve(self.scanned if model is None else model, name, cwd, home=str(self.home))
        return raised.exception.code, str(raised.exception)

    def test_an_unknown_harness_and_a_plugin(self):
        self.assertEqual(self.refused('windsurf', str(self.top)), ('unknown-harness', 'Unknown harness: windsurf'))
        self.assertEqual(self.refused('claude-plugin', str(self.top))[0], 'unknown-harness')
        self.assertEqual(self.refused(None, str(self.top))[0], 'unknown-harness')

    def test_a_file_and_a_link_are_no_working_folder(self):
        self.assertEqual(self.refused('claude-code', str(self.top / 'AGENTS.md')), ('not-a-folder', f'Not a folder: {self.top}/AGENTS.md'))
        self.assertEqual(self.refused('claude-code', str(self.top / 'link'))[0], 'not-a-folder')

    def test_a_folder_outside_the_opened_projects(self):
        for cwd in (str(self.work / 'other'), str(self.work), str(self.top / 'missing'), str(self.top) + '/', str(self.top / 'docs/..'), 'app', '', None, 7):
            self.assertEqual(self.refused('claude-code', cwd)[0], 'outside-workspace', cwd)

    def test_a_folder_the_harness_reads_outside_the_projects_is_no_working_folder(self):
        claude = str(self.home / '.claude')
        self.assertEqual([root['path'] for root in self.scanned['external']], [claude])
        self.assertEqual(self.refused('claude-code', claude)[0], 'outside-workspace')
        self.assertEqual(self.refused('claude-code', str(self.home / '.claude/CLAUDE.md'))[0], 'outside-workspace')

    def test_a_scan_without_the_conventions(self):
        model = self.model(self.top, conventions=False)
        self.assertEqual(self.refused('agents-md', str(self.top), model), ('conventions-off', 'The harness conventions are turned off in this scan.'))

    def test_each_refusal_has_the_status_of_the_api(self):
        self.assertEqual(context.STATUS, {'unknown-harness': 400, 'not-a-folder': 400, 'outside-workspace': 404, 'conventions-off': 409})
