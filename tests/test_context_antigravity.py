from tests.context_model import Tree, context


def unsure(code):
    return {'code': code, 'state': 'unknown', 'message': context.UNSURE[code]}


def rule(trigger=None, globs=None, description=None):
    lines = ['---']
    if trigger is not None:
        lines.append(f'trigger: {trigger}')
    if description is not None:
        lines.append(f'description: {description}')
    if globs is not None:
        lines.append(f'globs: {globs}')
    return '\n'.join(lines + ['---', 'body', ''])


SKILL = '---\nname: s\ndescription: A skill\n---\nbody\n'


class AntigravityTree(Tree):
    harness = 'antigravity'

    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'app', git=True)
        self.gemini = self.home / '.gemini'

    def placed(self, result, top=None):
        return {name: (section, entry['rule']) for section in ('start', 'description', 'demand', 'config', 'never')
                for name, entry in zip(self.names(result[section], top or self.top), result[section])}


class Instructions(AntigravityTree):
    def test_the_instruction_files_from_the_repository_root_down_to_the_working_folder(self):
        for place in ('AGENTS.md', 'GEMINI.md', '.agents/AGENTS.md', '.agents/GEMINI.md', 'pkg/AGENTS.md', 'pkg/GEMINI.md', 'pkg/sub/AGENTS.md',
                      'pkg/sub/deep/GEMINI.md'):
            self.write(self.top / place, 'I\n')
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.names(result['start'], self.top),
                         ['AGENTS.md', 'GEMINI.md', '.agents/AGENTS.md', '.agents/GEMINI.md', 'pkg/AGENTS.md', 'pkg/GEMINI.md'])
        self.assertEqual({(entry['rule'], entry['kind'], 'order' in entry) for entry in result['start']}, {('instructions', 'instructions', False)})
        self.assertEqual(result['orderBasis'], 'none')
        self.assertEqual(result['budget'], {'by': 'tokens', 'limit': 20000, 'measured': False})
        self.assertEqual({entry['path']: (entry['rule'], entry['reason'], entry['grade']) for entry in result['never']},
                         {str(self.top / 'pkg/sub/AGENTS.md'): ('nested', 'below-cwd', 'documented'),
                          str(self.top / 'pkg/sub/deep/GEMINI.md'): ('nested', 'below-cwd', 'documented')})
        self.assertEqual(result['unknown'], [])
        self.assertEqual(self.codes(result['notes']), ['antigravity-ide', 'antigravity-knowledge-items', 'antigravity-token-budget',
                                                       'antigravity-includes'])
        self.assertEqual(result['notes'][0]['message'], 'This view follows the App and the CLI. For the IDE, the documentation names fewer '
                                                        'global rules: ~/.gemini/AGENTS.md, ~/.gemini/GEMINI.md and ~/.gemini/config/rules.')
        self.assertEqual(result['totals']['start'], {'files': 6, 'bytes': 12, 'complete': True})

    def test_without_a_repository_only_the_working_folder(self):
        top = self.work / 'plain'
        self.write(top / 'GEMINI.md', 'TOP\n')
        self.write(top / 'pkg/GEMINI.md', 'PKG\n')
        self.assertEqual(self.names(self.resolve(top / 'pkg', top)['start'], top), ['pkg/GEMINI.md'])

    def test_the_files_of_the_user(self):
        for place in ('AGENTS.md', 'GEMINI.md', 'config/AGENTS.md', 'config/GEMINI.md'):
            self.write(self.gemini / place, 'G\n')
        self.write(self.top / 'GEMINI.md', 'P\n')
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result, self.home), {
            'w/app/GEMINI.md': ('start', 'instructions'), '.gemini/AGENTS.md': ('start', 'global-instructions'),
            '.gemini/GEMINI.md': ('start', 'global-instructions'), '.gemini/config/AGENTS.md': ('start', 'global-instructions'),
            '.gemini/config/GEMINI.md': ('start', 'global-instructions')})
        self.assertEqual([entry['origin'] for entry in result['start']], ['project', 'user', 'user', 'user', 'user'])

    def test_a_file_past_the_documented_size_and_a_start_past_the_budget_are_not_exact(self):
        self.write(self.top / 'GEMINI.md', 'x' * 24001)
        self.assertFalse(self.resolve(self.top)['totals']['start']['complete'])
        self.write(self.top / 'GEMINI.md', 'x' * 12000)
        self.assertTrue(self.resolve(self.top)['totals']['start']['complete'])
        self.write(self.top / 'AGENTS.md', 'x' * 12000)
        result = self.resolve(self.top)
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': 24000, 'complete': False})

    def test_the_names_of_other_harnesses_are_never_read(self):
        self.write(self.top / 'CLAUDE.md', 'C\n')
        self.write(self.top / '.cursor/rules/a.mdc', 'r\n')
        result = self.resolve(self.top)
        self.assertEqual({entry['path']: (entry['rule'], entry['reason'], entry['kind']) for entry in result['never']},
                         {str(self.top / 'CLAUDE.md'): ('never-foreign', 'never-read', 'other'),
                          str(self.top / '.cursor/rules/a.mdc'): ('never-foreign', 'never-read', 'other')})


class Rules(AntigravityTree):
    def rules(self, folder):
        self.write(folder / 'always.md', rule('always_on'))
        self.write(folder / 'decision.md', rule('model_decision', description='When'))
        self.write(folder / 'glob.md', rule('glob', globs='src/**/*.py'))
        self.write(folder / 'manual.md', rule('manual'))
        self.write(folder / 'bare.md', 'no frontmatter\n')
        self.write(folder / 'odd.md', rule('sometimes'))
        self.write(folder / 'undescribed.md', rule('model_decision'))
        self.write(folder / 'unmatched.md', rule('glob'))

    def check(self, result, prefix, names, base):
        placed = {name: found for name, found in self.placed(result, self.home).items() if name.startswith(prefix)}
        always, decision, glob, manual, untriggered = names
        self.assertEqual(placed, {
            prefix + 'always.md': ('start', always), prefix + 'decision.md': ('description', decision), prefix + 'glob.md': ('demand', glob),
            prefix + 'manual.md': ('demand', manual), prefix + 'bare.md': ('never', untriggered), prefix + 'odd.md': ('never', untriggered),
            prefix + 'undescribed.md': ('never', untriggered), prefix + 'unmatched.md': ('never', untriggered)})
        by_rule = {entry['rule']: entry for section in ('demand', 'never') for entry in result[section]}
        self.assertEqual(by_rule[glob]['trigger'], {'kind': 'globs', 'patterns': ['src/**/*.py'], 'base': base})
        self.assertEqual(by_rule[manual]['trigger'], {'kind': 'mention'})
        self.assertEqual(by_rule[manual]['conditions'], [{'code': 'trigger-manual', 'state': 'met'}, unsure('app-only')])
        self.assertEqual(by_rule[untriggered]['reason'], 'no-trigger')

    def test_the_trigger_of_a_project_rule_says_how_it_loads(self):
        self.rules(self.top / '.agents/rules')
        result = self.resolve(self.top)
        self.check(result, 'w/app/.agents/rules/', ('rules-always', 'rules-decision', 'rules-glob', 'rules-manual', 'rules-untriggered'), str(self.top))
        self.assertEqual({entry['kind'] for section in ('start', 'description', 'demand', 'never') for entry in result[section]}, {'rule'})
        self.assertNotIn('body', result['description'][0])

    def test_the_other_names_of_the_rules_folder(self):
        for folder in ('.agent', '_agents', '_agent'):
            self.write(self.top / folder / 'rules/always.md', rule('always_on'))
        self.write(self.top / 'pkg/.agents/rules/always.md', rule('always_on'))
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.names(result['start'], self.top),
                         ['.agent/rules/always.md', '_agents/rules/always.md', '_agent/rules/always.md', 'pkg/.agents/rules/always.md'])

    def test_the_rules_of_the_user(self):
        self.rules(self.gemini / 'config/rules')
        self.folder(self.top)
        result = self.resolve(self.top)
        names = ('global-rules-always', 'global-rules-decision', 'global-rules-glob', 'global-rules-manual', 'global-rules-untriggered')
        self.check(result, '.gemini/config/rules/', names, str(self.top))
        self.assertEqual({entry['origin'] for section in ('start', 'description', 'demand', 'never') for entry in result[section]}, {'user'})

    def test_a_trigger_that_was_not_read_leaves_the_rule_at_the_start_as_unknown(self):
        self.write(self.top / '.agents/rules/odd.md', '---\ntrigger: [always_on]\n---\n')
        result = self.resolve(self.top)
        self.assertEqual(result['start'][0]['conditions'], [unsure('trigger-always-on')])
        self.assertFalse(result['totals']['start']['complete'])

    def test_a_glob_trigger_with_an_empty_globs_has_no_pattern_to_wait_for(self):
        rules = self.top / '.agents/rules'
        self.write(rules / 'empty.md', '---\ntrigger: glob\nglobs: \n---\nbody\n')
        self.write(rules / 'open.md', '---\ntrigger: glob\nglobs: src/**\nglobs: docs/**\n---\nbody\n')
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result)['.agents/rules/empty.md'], ('never', 'rules-untriggered'))
        self.assertEqual(result['demand'], [])
        self.assertFalse(result['totals']['start']['complete'])


class SkillsAgentsAndConfiguration(AntigravityTree):
    def test_skills_agents_and_workflows(self):
        for place in ('.agents/skills/a/SKILL.md', '.agent/skills/b/SKILL.md', '_agents/skills/c/SKILL.md', '_agent/skills/d/SKILL.md',
                      '.agents/skills/deep/e/SKILL.md'):
            self.write(self.top / place, SKILL)
        for place in ('config/skills/f/SKILL.md', 'antigravity-cli/skills/g/SKILL.md', 'skills/h/SKILL.md'):
            self.write(self.gemini / place, SKILL)
        self.write(self.home / '.agents/skills/i/SKILL.md', SKILL)
        for place in ('.agents/agents/one.md', '.agents/agents/two/agent.md', '_agent/agents/three.md'):
            self.write(self.top / place, 'agent\n')
        for place in ('config/agents/four.md', 'config/agents/five/agent.md'):
            self.write(self.gemini / place, 'agent\n')
        self.write(self.top / '.agents/workflows/ship.md', 'steps\n')
        self.write(self.gemini / 'config/global_workflows/all.md', 'steps\n')
        self.write(self.gemini / 'config/workflows/mine.md', 'steps\n')
        result = self.resolve(self.top)
        skills = {entry['path'].split('/skills/')[1].split('/')[0]: (entry['rule'], entry['origin'])
                  for entry in result['description'] if entry['kind'] == 'skill'}
        self.assertEqual(skills, {'a': ('skills', 'project'), 'b': ('skills', 'project'), 'c': ('skills', 'project'), 'd': ('skills', 'project'),
                                  'f': ('user-skills', 'user'), 'g': ('cli-skills', 'user'), 'h': ('cli-skills', 'user'),
                                  'i': ('user-skills-agents', 'user')})
        cli = self.by_path(result, self.gemini / 'skills/h/SKILL.md')['description']
        self.assertEqual(cli['conditions'], [unsure('cli-only')])
        agents = sorted((entry['rule'], name) for name, entry in zip(self.names(result['description'], self.home), result['description'])
                        if entry['kind'] == 'agent')
        self.assertEqual(agents, [('agents', 'w/app/.agents/agents/one.md'), ('agents', 'w/app/.agents/agents/two/agent.md'),
                                  ('agents', 'w/app/_agent/agents/three.md'), ('user-agents', '.gemini/config/agents/five/agent.md'),
                                  ('user-agents', '.gemini/config/agents/four.md')])
        self.assertEqual({entry['rule']: (entry['kind'], entry['trigger']) for entry in result['demand']},
                         {'workflows': ('workflow', {'kind': 'invoke'}), 'user-workflows': ('workflow', {'kind': 'invoke'})})
        self.assertEqual(len(result['demand']), 3)
        self.assertEqual(result['never'], [])

    def test_the_configuration_files(self):
        for place in ('.agents/hooks.json', '.agents/mcp_config.json', '.gemini/config.json', 'pkg/.agents/hooks.json'):
            self.write(self.top / place, '{}')
        for place in ('config/hooks.json', 'config/mcp_config.json', 'config/config.json', 'antigravity-cli/settings.json'):
            self.write(self.gemini / place, '{}')
        result = self.resolve(self.top / 'pkg', self.top)
        found = {name: (entry['rule'], entry['kind']) for name, entry in zip(self.names(result['config'], self.home), result['config'])}
        self.assertEqual(found, {
            'w/app/pkg/.agents/hooks.json': ('hooks', 'hooks'), 'w/app/.gemini/config.json': ('config', 'settings'),
            '.gemini/config/hooks.json': ('user-hooks', 'hooks'), '.gemini/config/mcp_config.json': ('user-mcp', 'mcp'),
            '.gemini/config/config.json': ('user-config', 'settings'), '.gemini/antigravity-cli/settings.json': ('user-config-cli', 'settings'),
            'w/app/.agents/hooks.json': ('above-unknown', 'hooks'), 'w/app/.agents/mcp_config.json': ('above-unknown', 'mcp')})
        for place in ('.agents/hooks.json', '.agents/mcp_config.json'):
            self.assertEqual(self.by_path(result, self.top / place)['config']['conditions'], [unsure('above-undocumented')])
        self.assertEqual(self.by_path(result, self.gemini / 'antigravity-cli/settings.json')['config']['conditions'], [unsure('cli-only')])

    def test_the_mcp_servers_by_name_and_those_turned_off(self):
        servers = '{"mcpServers": {"db": {"command": "x", "env": {"K": "ag-canary"}}, "old": {"serverUrl": "https://ag-canary.example", "disabled": true}}}'
        self.write(self.top / '.agents/mcp_config.json', servers)
        self.write(self.gemini / 'config/mcp_config.json', servers)
        result = self.resolve(self.top)
        for path in (self.top / '.agents/mcp_config.json', self.gemini / 'config/mcp_config.json'):
            self.assertEqual(self.by_path(result, path)['config']['facts'], {'mcpServers': ['db', 'old'], 'mcpOff': ['old']})
        self.assertNotIn('ag-canary', repr(result))
