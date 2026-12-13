import json
import os

from tests.context_model import Tree, context


def unsure(code):
    return {'code': code, 'state': 'unknown', 'message': context.UNSURE[code]}


def rule(always=None, globs=None, description=None):
    lines = ['---']
    if description is not None:
        lines.append(f'description: {description}')
    if globs is not None:
        lines.append(f'globs: {globs}')
    if always is not None:
        lines.append(f'alwaysApply: {str(always).lower()}')
    return '\n'.join(lines + ['---', 'body', ''])


SKILL = '---\nname: s\ndescription: A skill\n---\nbody\n'


class CursorTree(Tree):
    harness = 'cursor'

    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'app', git=True)

    def placed(self, result):
        return {name: (section, entry['rule']) for section in ('start', 'description', 'demand', 'config', 'never')
                for name, entry in zip(self.names(result[section], self.top), result[section])}


class Rules(CursorTree):
    def test_the_type_of_a_rule_comes_from_its_frontmatter(self):
        rules = self.top / '.cursor/rules'
        self.write(rules / 'always.mdc', rule(always=True, globs='src/**', description='Always'))
        self.write(rules / 'deep/globs.mdc', rule(always=False, globs='src/**/*.ts, *.md'))
        self.write(rules / 'agent.mdc', rule(always=False, description='When to use it'))
        self.write(rules / 'manual.mdc', rule(always=False))
        self.write(rules / 'both.mdc', rule(always=False, globs='src/**', description='Both'))
        self.write(rules / 'bare.mdc', 'no frontmatter\n')
        self.write(rules / 'old.md', rule(always=True))
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result), {
            '.cursor/rules/always.mdc': ('start', 'rules-always'), '.cursor/rules/deep/globs.mdc': ('demand', 'rules-globs'),
            '.cursor/rules/agent.mdc': ('demand', 'rules-agent'), '.cursor/rules/manual.mdc': ('demand', 'rules-manual'),
            '.cursor/rules/both.mdc': ('demand', 'rules-globs'), '.cursor/rules/old.md': ('never', 'rules-md'),
            '.cursor/rules/bare.mdc': ('start', 'rules-unclear')})
        triggers = {os.path.relpath(entry['path'], self.top): entry['trigger'] for entry in result['demand']}
        self.assertEqual(triggers, {'.cursor/rules/deep/globs.mdc': {'kind': 'globs', 'patterns': ['src/**/*.ts', '*.md'], 'base': str(self.top)},
                                    '.cursor/rules/both.mdc': {'kind': 'globs', 'patterns': ['src/**'], 'base': str(self.top)},
                                    '.cursor/rules/agent.mdc': {'kind': 'model-decision'}, '.cursor/rules/manual.mdc': {'kind': 'mention'}})
        self.assertEqual(result['never'][0]['reason'], 'wrong-extension')
        self.assertEqual({entry['kind'] for section in ('start', 'demand', 'never') for entry in result[section]}, {'rule'})
        bare = self.by_path(result, rules / 'bare.mdc')['start']
        self.assertEqual(bare['conditions'], [unsure('cursor-rule-type')])
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': len(rule(always=True, globs='src/**', description='Always')),
                                                     'complete': False})
        notice, = result['unknown']
        self.assertEqual((notice['code'], notice['paths']), ('cursor-rule-type', [str(rules / 'bare.mdc')]))
        self.assertIn('how they load is not known', notice['message'])

    def test_an_empty_globs_counts_as_left_out(self):
        rules = self.top / '.cursor/rules'
        self.write(rules / 'template.mdc', '---\ndescription: \nglobs: \nalwaysApply: false\n---\nRULE\n')
        self.write(rules / 'agent.mdc', '---\ndescription: Use for React\nglobs:\nalwaysApply: false\n---\nRULE\n')
        self.write(rules / 'null.mdc', '---\nglobs: ~\nalwaysApply: false\n---\nRULE\n')
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result), {'.cursor/rules/template.mdc': ('demand', 'rules-manual'),
                                               '.cursor/rules/agent.mdc': ('demand', 'rules-agent'),
                                               '.cursor/rules/null.mdc': ('demand', 'rules-manual')})
        self.assertEqual(result['unknown'], [])

    def test_a_globs_list_the_reader_could_not_read_leaves_the_type_unknown(self):
        self.write(self.top / '.cursor/rules/open.mdc', '---\nglobs: src/**\nglobs: docs/**\nalwaysApply: false\n---\nRULE\n')
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result), {'.cursor/rules/open.mdc': ('start', 'rules-unclear')})
        self.assertEqual(result['start'][0]['conditions'], [unsure('cursor-rule-type')])
        self.assertEqual([(notice['code'], notice['paths']) for notice in result['unknown']],
                         [('cursor-rule-type', [str(self.top / '.cursor/rules/open.mdc')])])

    def test_no_source_orders_the_start_files(self):
        self.write(self.top / '.cursor/rules/always.mdc', rule(always=True))
        self.write(self.top / 'AGENTS.md', 'A\n')
        self.write(self.top / 'CLAUDE.md', 'C\n')
        self.write(self.top / '.cursorrules', 'legacy\n')
        result = self.resolve(self.top)
        self.assertEqual(result['orderBasis'], 'none')
        self.assertIsNone(result['budget'])
        self.assertEqual([(entry['rule'], entry['grade'], 'order' in entry) for entry in result['start']],
                         [('rules-always', 'documented', False), ('agents-md', 'inferred', False), ('claude-md', 'documented', False),
                          ('cursorrules', 'inferred', False)])
        self.assertEqual({entry['kind'] for entry in result['start']}, {'rule', 'instructions'})
        self.assertEqual((result['start'][3]['bytes'], result['start'][3]['node']), (7, str(self.top / '.cursorrules')))
        self.assertEqual(result['totals']['start'], {'files': 4, 'bytes': 42, 'complete': True})
        self.assertEqual(self.codes(result['notes']), ['cursor-order', 'cursor-user-rules-account', 'cursor-nested-claude', 'cursor-memory',
                                                       'cursor-third-party'])
        self.assertIn('Third-Party Imports', result['notes'][-1]['message'])

    def test_only_the_working_folder_gives_the_start_files(self):
        self.write(self.top / 'AGENTS.md', 'ROOT\n')
        self.write(self.top / '.cursor/rules/always.mdc', rule(always=True))
        self.write(self.top / 'pkg/AGENTS.md', 'PKG\n')
        self.write(self.top / 'pkg/sub/AGENTS.md', 'SUB\n')
        at_root = self.resolve(self.top)
        self.assertEqual(self.names(at_root['start'], self.top), ['.cursor/rules/always.mdc', 'AGENTS.md'])
        self.assertEqual({entry['path']: entry['trigger'] for entry in at_root['demand']},
                         {str(self.top / 'pkg/AGENTS.md'): {'kind': 'folder-read', 'folder': str(self.top / 'pkg')},
                          str(self.top / 'pkg/sub/AGENTS.md'): {'kind': 'folder-read', 'folder': str(self.top / 'pkg/sub')}})
        below = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.placed(below), {'pkg/AGENTS.md': ('start', 'agents-md'), 'pkg/sub/AGENTS.md': ('demand', 'nested-agents-md'),
                                              '.cursor/rules/always.mdc': ('start', 'above-unknown'), 'AGENTS.md': ('start', 'above-unknown')})
        self.assertEqual(self.names(below['start'], self.top), ['pkg/AGENTS.md', '.cursor/rules/always.mdc', 'AGENTS.md'])
        self.assertEqual(self.by_path(below, self.top / 'AGENTS.md')['start']['conditions'], [unsure('above-undocumented')])
        self.assertEqual(below['totals']['start'], {'files': 1, 'bytes': 4, 'complete': False})

    def test_the_rules_of_a_folder_below_are_named_as_not_documented(self):
        nested = self.write(self.top / 'web/.cursor/rules/components.mdc', rule(always=True))
        mcp = self.write(self.top / 'web/.cursor/mcp.json', '{}')
        self.assertEqual(self.placed(self.resolve(self.top / 'web', self.top))['web/.cursor/rules/components.mdc'], ('start', 'rules-always'))
        result = self.resolve(self.top)
        self.assertEqual(self.placed(result), {'web/.cursor/rules/components.mdc': ('start', 'below-unknown'),
                                               'web/.cursor/mcp.json': ('config', 'below-unknown')})
        rules = self.by_path(result, nested)['start']
        self.assertEqual((rules['kind'], rules['conditions']), ('rule', [{'code': 'always-apply', 'state': 'met'}, unsure('below-undocumented')]))
        self.assertNotIn('order', rules)
        self.assertEqual(self.by_path(result, mcp)['config']['kind'], 'mcp')
        self.assertEqual(result['totals']['start'], {'files': 0, 'bytes': 0, 'complete': False})
        notice = next(notice for notice in result['unknown'] if notice['code'] == 'below-undocumented')
        self.assertEqual(notice['paths'], [str(nested), str(mcp)])

    def test_a_rule_that_was_not_read_stays_at_the_start_as_unknown(self):
        path = self.write(self.top / '.cursor/rules/always.mdc', rule(always=True))
        model = self.model(self.top)
        node = next(node for node in model['nodes'] if node['id'] == str(path))
        node.pop('frontmatter')
        node.update(analysis='skipped', skippedBy='size')
        result = self.resolve(self.top, model=model)
        self.assertEqual(result['start'][0]['conditions'], [unsure('always-apply')])
        self.assertFalse(result['totals']['start']['complete'])


class SkillsAndAgents(CursorTree):
    def test_the_skills_of_the_project_of_the_user_and_of_the_other_harnesses(self):
        for place in ('.agents/skills/a/SKILL.md', '.cursor/skills/group/b/SKILL.md', '.claude/skills/c/SKILL.md', '.codex/skills/d/SKILL.md',
                      'pkg/.agents/skills/e/SKILL.md', 'pkg/.cursor/skills/f/SKILL.md'):
            self.write(self.top / place, SKILL)
        for place in ('.agents/skills/g/SKILL.md', '.cursor/skills/h/SKILL.md', '.claude/skills/i/SKILL.md', '.codex/skills/j/SKILL.md'):
            self.write(self.home / place, SKILL)
        result = self.resolve(self.top)
        found = {entry['path'].split('/skills/')[1].split('/')[-2]: (entry['rule'], entry['origin']) for entry in result['description']}
        self.assertEqual(found, {'a': ('skills', 'project'), 'b': ('skills', 'project'), 'c': ('compat-skills', 'project'),
                                 'd': ('compat-skills', 'project'), 'e': ('nested-skills', 'project'), 'f': ('nested-skills', 'project'),
                                 'g': ('user-skills', 'user'), 'h': ('user-skills-cursor', 'user'), 'i': ('user-compat-skills', 'user'),
                                 'j': ('user-compat-skills-codex', 'user')})
        nested = self.by_path(result, self.top / 'pkg/.agents/skills/e/SKILL.md')['description']
        self.assertEqual(nested['conditions'], [unsure('folder-scope')])
        self.assertEqual(result['totals']['description'], {'files': 8, 'bytes': 8 * len(SKILL), 'complete': False})
        self.assertEqual({entry['body']['trigger'] for entry in result['description']}, {'invoke'})

    def test_an_agent_keeps_its_name_by_the_place_it_is_in(self):
        agent = '---\nname: {}\ndescription: An agent\n---\n'
        self.write(self.top / '.cursor/agents/review.md', agent.format('review'))
        self.write(self.top / '.claude/agents/other.md', agent.format('review'))
        self.write(self.top / '.claude/agents/plan.md', 'no frontmatter\n')
        self.write(self.home / '.cursor/agents/plan.md', agent.format('plan'))
        self.write(self.home / '.claude/agents/solo.md', agent.format('solo'))
        self.write(self.home / '.cursor/commands/ship.md', 'do it\n')
        result = self.resolve(self.top)
        self.assertEqual(sorted(self.names(result['description'], self.home)),
                         ['.claude/agents/solo.md', 'w/app/.claude/agents/plan.md', 'w/app/.cursor/agents/review.md'])
        masked = {entry['path']: entry['maskedBy'] for entry in result['never']}
        self.assertEqual(masked, {str(self.top / '.claude/agents/other.md'): str(self.top / '.cursor/agents/review.md'),
                                  str(self.home / '.cursor/agents/plan.md'): str(self.top / '.claude/agents/plan.md')})
        command, = result['demand']
        self.assertEqual((command['rule'], command['kind'], command['trigger']), ('user-commands', 'command', {'kind': 'invoke'}))


class Configuration(CursorTree):
    def test_the_configuration_files_and_what_the_session_alone_decides(self):
        for place in ('.cursor/hooks.json', '.cursor/mcp.json', '.cursor/permissions.json', '.cursor/sandbox.json', '.claude/settings.json',
                      '.claude/settings.local.json'):
            self.write(self.top / place, '{}')
        self.write(self.top / '.cursorignore', 'dist/\n')
        self.write(self.top / '.cursorindexingignore', 'dist/\n')
        for place in ('.cursor/hooks.json', '.cursor/mcp.json', '.cursor/permissions.json', '.cursor/sandbox.json', '.claude/settings.json'):
            self.write(self.home / place, '{}')
        self.write(self.managed['cursor-managed'] / 'hooks.json', '{"hooks": {}}')
        result = self.resolve(self.top)
        found = {(entry['rule'], entry['origin'], entry['kind']) for entry in result['config']}
        self.assertEqual(found, {
            ('hooks', 'project', 'hooks'), ('user-hooks', 'user', 'hooks'), ('managed-hooks', 'managed', 'hooks'),
            ('claude-hooks', 'project', 'hooks'), ('claude-hooks', 'local', 'hooks'), ('user-claude-hooks', 'user', 'hooks'),
            ('mcp', 'project', 'mcp'), ('user-mcp', 'user', 'mcp'), ('permissions', 'project', 'permissions'),
            ('indexing-ignore', 'project', 'permissions'), ('user-permissions', 'user', 'permissions')})
        self.assertEqual(len(result['config']), 14)
        unseen = {entry['rule']: entry['conditions'] for entry in result['config'] if 'conditions' in entry}
        self.assertEqual(unseen, {'hooks': [unsure('workspace-trusted')], 'claude-hooks': [unsure('third-party-configs')],
                                  'user-claude-hooks': [unsure('third-party-configs')]})
        managed = self.by_path(result, self.managed['cursor-managed'] / 'hooks.json')['config']
        self.assertEqual((managed['node'], managed['bytes'], managed['lines']), (None, 13, None))
        self.assertEqual(result['never'], [])

    def test_of_the_claude_settings_only_the_hooks_are_given(self):
        hooks = '"hooks": {"Stop": [{"hooks": [{"type": "command", "command": "echo done"}]}]}'
        self.write(self.top / '.claude/settings.json', '{"outputStyle": "terse", %s}' % hooks)
        self.write(self.home / '.claude/settings.json', '{"outputStyle": "plain", "claudeMdExcludes": ["a"]}')
        result = self.resolve(self.top)
        self.assertEqual(self.by_path(result, self.top / '.claude/settings.json')['config']['facts'],
                         {'hooks': [{'event': 'Stop', 'matcher': '', 'program': 'echo', 'command': 'echo done'}]})
        self.assertNotIn('facts', self.by_path(result, self.home / '.claude/settings.json')['config'])
        claude = self.resolve(self.top, name='claude-code')
        self.assertEqual(set(self.by_path(claude, self.top / '.claude/settings.json')['config']['facts']), {'outputStyle', 'hooks'})

    def test_of_the_claude_hooks_only_the_events_cursor_runs_and_how_many_were_left_out(self):
        events = {event: [{'hooks': [{'type': 'command', 'command': 'notify-send hi'}]}] for event in ('Notification', 'Stop', 'PermissionRequest')}
        self.write(self.home / '.claude/settings.json', json.dumps({'hooks': events}))
        user = self.by_path(self.resolve(self.top), self.home / '.claude/settings.json')['config']
        self.assertEqual(user['facts'], {'hooks': [{'event': 'Stop', 'matcher': '', 'program': 'notify-send'}],
                                         'hooksLeftOut': {'count': 2, 'events': ['Notification', 'PermissionRequest']}})
        self.write(self.home / '.claude/settings.json', json.dumps({'hooks': {'Notification': events['Notification']}}))
        user = self.by_path(self.resolve(self.top), self.home / '.claude/settings.json')['config']
        self.assertEqual(user['facts'], {'hooksLeftOut': {'count': 1, 'events': ['Notification']}})

    def test_the_hooks_of_cursor_and_the_mcp_servers_by_name_with_no_secret(self):
        hooks = {'version': 1, 'hooks': {'beforeShellExecution': [{'command': './hooks/approve.sh --strict', 'matcher': 'curl|wget'}],
                                         'stop': [{'type': 'prompt', 'prompt': 'Summarize'}]}}
        self.write(self.top / '.cursor/hooks.json', json.dumps(hooks))
        self.write(self.home / '.cursor/hooks.json', json.dumps(hooks))
        servers = {'mcpServers': {'github': {'command': 'npx', 'env': {'GITHUB_TOKEN': 'cursor-canary'}},
                                  'remote': {'url': 'https://cursor-canary.example/mcp', 'headers': {'Authorization': 'cursor-canary'}}}}
        self.write(self.top / '.cursor/mcp.json', json.dumps(servers))
        self.write(self.home / '.cursor/mcp.json', json.dumps(servers))
        result = self.resolve(self.top)
        self.assertEqual(self.by_path(result, self.top / '.cursor/hooks.json')['config']['facts'], {'hooks': [
            {'event': 'beforeShellExecution', 'matcher': 'curl|wget', 'program': './hooks/approve.sh', 'command': './hooks/approve.sh --strict'},
            {'event': 'stop', 'matcher': '', 'program': ''}]})
        self.assertEqual(self.by_path(result, self.home / '.cursor/hooks.json')['config']['facts']['hooks'][0],
                         {'event': 'beforeShellExecution', 'matcher': 'curl|wget', 'program': './hooks/approve.sh'})
        for path in (self.top / '.cursor/mcp.json', self.home / '.cursor/mcp.json'):
            self.assertEqual(self.by_path(result, path)['config']['facts'], {'mcpServers': ['github', 'remote']})
        self.assertNotIn('cursor-canary', repr(result))
        self.assertNotIn('cursor-canary', repr(self.model(self.top)['stats']['conventions']['facts']))
