import os
from pathlib import Path
import sys

from tests.context_model import REPO, Tree, context

sys.path.insert(0, str(REPO / 'server'))
import harness  # noqa: E402
import scope  # noqa: E402

PROJECT = ('cwd', 'repo', 'repo-cwd', 'disk-cwd', 'below', 'root', 'below-root', 'above-cwd')
FOLDERS = ('', 'packages', 'packages/api', 'packages/api/src', 'packages/web')
CURSOR_ROOT = ('.cursor/rules/sempre.mdc', 'AGENTS.md', 'CLAUDE.md', '.claude/skills/deploy/SKILL.md', '.claude/agents/revisor.md',
               '.claude/settings.json', '.cursor/mcp.json')
FRONTMATTER = '---\nname: x\ndescription: Does x\nalwaysApply: true\ntrigger: always_on\n---\nbody\n'


def examples(pattern):
    pattern = pattern.removeprefix('**/')
    pattern = pattern[:-2] + 'x.md' if pattern.endswith('/**') else pattern
    shapes = {pattern.replace('/**/', '/'), pattern.replace('/**/', '/x/')}
    return {shape.replace('*', 'x') for shape in shapes if scope.matches(pattern, shape.replace('*', 'x'))}


def text(path):
    suffix = Path(path).suffix
    return {'.md': FRONTMATTER, '.mdc': FRONTMATTER, '.json': '{}\n', '.toml': 'name = "x"\ndescription = "Does x"\n'}.get(suffix, 'x\n')


def holder(path, rule, top):
    folder = os.path.dirname(path)
    while folder.startswith(top):
        relative = os.path.relpath(path, folder)
        if any(scope.matches(pattern.removeprefix('**/'), relative) for pattern in rule['patterns']):
            return folder
        folder = os.path.dirname(folder)
    return None


def related(folder, cwd):
    return folder == cwd or cwd.startswith(folder + '/') or folder.startswith(cwd + '/')


class Descent(Tree):
    def setUp(self):
        super().setUp()
        self.top = self.work / 'loja'
        names = {example for table in harness.TABLES.values() for rule in table['rules'] if rule['anchor'] in PROJECT
                 for pattern in rule['patterns'] for example in examples(pattern)}
        for folder in FOLDERS:
            for name in names:
                self.write(self.top / folder / name, text(name))
        for name in CURSOR_ROOT:
            self.write(self.top / name, text(name))

    def placed(self, result):
        top = str(self.top) + '/'
        found = {}
        for section in context.SECTIONS:
            for entry in result[section]:
                if entry['path'].startswith(top):
                    found.setdefault(entry['path'], entry['rule'])
        return found

    def unlisted(self, result):
        top = str(self.top) + '/'
        lines = {entry['path'] for section in context.SECTIONS for entry in result[section]}
        return sorted(path for notice in result['unknown'] for path in notice.get('paths') or ()
                      if path.startswith(top) and os.path.isfile(path) and path not in lines)

    def dropped(self, folders):
        model = self.model(self.top)
        lost = {}
        for name in context.HARNESSES:
            rules = {rule['id']: rule for rule in harness.TABLES[name]['rules']}
            placed = {folder: self.placed(self.resolve(folder, name=name, model=model)) for folder in folders}
            for start in folders:
                for other in folders:
                    for path, rule in placed[start].items() if other != start else ():
                        if path in placed[other]:
                            continue
                        rule = rules.get(rule) if rule else None
                        owner = holder(path, rule, str(self.top)) if rule else None
                        if not related(owner or os.path.dirname(path), str(other)):
                            continue
                        lost.setdefault(name, []).append(tuple(os.path.relpath(item, self.top) for item in (start, other, path)))
        return lost

    def unnamed(self, cwd):
        model = self.model(self.top)
        files = [str(path) for path in self.top.rglob('*') if path.is_file()]
        missing = {}
        for name in context.HARNESSES:
            patterns = [pattern for rule in harness.TABLES[name]['rules'] if rule['anchor'] in PROJECT for pattern in rule['patterns']]
            result = self.resolve(cwd, name=name, model=model)
            placed = self.placed(result)
            lost = [path for path in files if path not in placed and not os.path.relpath(path, cwd).startswith('../')
                    and any(scope.matches(pattern, os.path.relpath(path, cwd)) for pattern in patterns)]
            lost += [path for path in self.unlisted(result) if path not in lost]
            if lost:
                missing[name] = [os.path.relpath(path, cwd) for path in lost]
        return missing

    def check(self):
        for cwd in (self.top, self.top / 'packages', self.top / 'packages/api'):
            with self.subTest(cwd=os.path.relpath(cwd, self.top)):
                self.assertEqual(self.unnamed(cwd), {})
        self.assertEqual(self.dropped([self.top / folder for folder in FOLDERS]), {})

    def test_a_file_the_table_gives_as_never_read_is_not_below_the_opened_folder(self):
        self.folder(self.top, git=True)
        model = self.model(self.top)
        wrong = {}
        for name in context.HARNESSES:
            patterns = [pattern.removeprefix('**/') for rule in harness.TABLES[name]['rules']
                        if rule['load'] == 'never' and rule['reason'] == 'never-read' for pattern in rule['patterns']]
            result = self.resolve(self.top, name=name, model=model)
            for entry in result['never']:
                relative = os.path.relpath(entry['path'], self.top)
                if entry.get('reason') == 'below-cwd' and any(scope.matches('**/' + pattern, relative) for pattern in patterns):
                    wrong.setdefault(name, []).append(relative)
        self.assertEqual(wrong, {})

    def test_with_the_repository_at_the_root(self):
        self.folder(self.top, git=True)
        self.check()

    def test_without_a_repository(self):
        self.check()

    def test_with_the_repository_below_the_root(self):
        self.folder(self.top / 'packages', git=True)
        self.check()

    def test_with_a_trusted_project_for_codex(self):
        self.folder(self.top, git=True)
        self.write(self.home / '.codex/config.toml', f'[projects."{self.top}"]\ntrust_level = "trusted"\n')
        self.check()


class AboveTheFolder(Tree):
    def setUp(self):
        super().setUp()
        self.top = self.work / 'loja'
        self.cwd = self.folder(self.top / 'packages/api')
        for name in CURSOR_ROOT + ('.mcp.json', '.agents/hooks.json', '.codex/config.toml', '.agents/skills/k/SKILL.md'):
            self.write(self.top / name, text(name))

    def answer(self, name):
        result = self.resolve(self.cwd, self.top, name=name)
        sections = {os.path.relpath(entry['path'], self.top): (section, entry.get('reason'))
                    for section in context.SECTIONS for entry in result[section] if entry['path'].startswith(str(self.top) + '/')}
        notices = {os.path.relpath(path, self.top): notice['code'] for notice in result['unknown'] for path in notice.get('paths') or ()
                   if path.startswith(str(self.top) + '/')}
        return sections, notices

    def test_cursor_places_the_files_of_the_root_where_it_would_read_them_since_its_documentation_does_not_say(self):
        self.folder(self.top, git=True)
        sections, notices = self.answer('cursor')
        self.assertEqual(sections, {'.cursor/rules/sempre.mdc': ('start', None), 'AGENTS.md': ('start', None), 'CLAUDE.md': ('start', None),
                                    '.claude/skills/deploy/SKILL.md': ('description', None), '.claude/agents/revisor.md': ('description', None),
                                    '.claude/settings.json': ('config', None), '.cursor/mcp.json': ('config', None),
                                    '.agents/skills/k/SKILL.md': ('description', None)})
        self.assertEqual({name: notices.get(name) for name in CURSOR_ROOT}, dict.fromkeys(CURSOR_ROOT, 'above-undocumented'))
        result = self.resolve(self.cwd, self.top, name='cursor')
        notice, = [notice for notice in result['unknown'] if notice['code'] == 'above-undocumented']
        self.assertEqual(notice['message'], harness.unknown('above-undocumented'))
        for name in CURSOR_ROOT:
            entry, = (entry for section in context.SECTIONS for entry in result[section] if entry['path'] == str(self.top / name))
            unsure = {item['code']: item.get('message') for item in entry['conditions'] if item['state'] == 'unknown'}
            self.assertEqual((entry['rule'], unsure['above-undocumented']), ('above-unknown', context.UNSURE['above-undocumented']))
            self.assertTrue(context.undocumented(entry))
        self.assertEqual(result['totals']['start'], {'files': 0, 'bytes': 0, 'complete': False})
        self.assertEqual(result['totals']['description'], {'files': 0, 'bytes': 0, 'complete': False})

    def test_the_mcp_json_of_the_root_is_configuration_with_its_servers_and_their_state(self):
        self.folder(self.top, git=True)
        self.write(self.top / '.mcp.json', '{"mcpServers": {"db": {"command": "x"}, "web": {"url": "https://example.invalid"}}}')
        self.write(self.top / '.claude/settings.local.json', '{"disabledMcpjsonServers": ["db"]}')
        result = self.resolve(self.cwd, self.top, name='claude-code')
        mcp = self.by_path(result, self.top / '.mcp.json')
        self.assertEqual(list(mcp), ['config'])
        self.assertEqual((mcp['config']['rule'], mcp['config']['kind']), ('above-unknown', 'mcp'))
        self.assertEqual(mcp['config']['facts'], {'mcpServers': ['db', 'web'], 'mcpRejected': ['db'], 'mcpPending': ['web']})
        self.assertEqual([(item['code'], item['state']) for item in mcp['config']['conditions']], [('above-undocumented', 'unknown')])
        self.assertEqual(self.answer('claude-code')[1]['.mcp.json'], 'above-undocumented')

    def test_above_the_repository_root_the_chain_stops(self):
        self.folder(self.top / 'packages', git=True)
        self.assertEqual(self.answer('codex')[0]['.codex/config.toml'], ('never', 'above-repository'))
        self.assertEqual(self.answer('codex')[0]['.agents/skills/k/SKILL.md'], ('never', 'above-repository'))
        self.assertEqual(self.answer('antigravity')[0]['.agents/hooks.json'], ('never', 'above-repository'))
        self.assertEqual(self.answer('claude-code')[0]['.claude/skills/deploy/SKILL.md'], ('never', 'above-repository'))
        self.assertEqual(self.answer('claude-code')[1]['.mcp.json'], 'above-undocumented')
        self.assertEqual(self.answer('claude-code')[0]['.mcp.json'], ('config', None))

    def test_without_a_repository_codex_and_antigravity_read_the_working_folder_alone(self):
        self.assertEqual(self.answer('codex')[0]['.codex/config.toml'], ('never', 'not-start-folder'))
        self.assertEqual(self.answer('antigravity')[0]['.agents/hooks.json'], ('never', 'not-start-folder'))
        self.assertEqual(self.answer('claude-code')[1]['.claude/skills/deploy/SKILL.md'], 'above-undocumented')
        self.assertEqual(self.answer('claude-code')[0]['.claude/skills/deploy/SKILL.md'], ('description', None))

    def test_antigravity_reads_its_config_json_at_the_repository_root_and_does_not_say_elsewhere(self):
        self.write(self.top / '.gemini/config.json', '{}\n')
        self.write(self.cwd / '.gemini/config.json', '{}\n')
        root = self.resolve(self.top, name='antigravity')
        self.assertEqual({notice['code'] for notice in root['unknown'] if str(self.top / '.gemini/config.json') in (notice.get('paths') or ())},
                         {'outside-repository-root'})
        notices = self.answer('antigravity')[1]
        self.assertEqual((notices['.gemini/config.json'], notices['packages/api/.gemini/config.json']),
                         ('outside-repository-root', 'outside-repository-root'))
        self.folder(self.top, git=True)
        sections, notices = self.answer('antigravity')
        self.assertEqual((sections['.gemini/config.json'], notices['packages/api/.gemini/config.json']), (('config', None), 'outside-repository-root'))

    def test_inside_the_repository_antigravity_does_not_say_whether_hooks_above_the_workspace_count(self):
        self.folder(self.top, git=True)
        sections, notices = self.answer('antigravity')
        self.assertEqual(notices['.agents/hooks.json'], 'above-undocumented')
        self.assertEqual(sections['.agents/skills/k/SKILL.md'][0], 'description')
        self.assertEqual(sections['CLAUDE.md'], ('never', 'never-read'))
