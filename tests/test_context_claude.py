import json

from tests.context_model import Tree, context

HOOKS = '{"hooks":{"SessionStart":[{"matcher":"startup","hooks":[{"type":"command","command":"TOKEN=secret-canary python3 run.py --flag"}]}]}}'


def unsure(code):
    return {'code': code, 'state': 'unknown', 'message': context.UNSURE[code]}


class ClaudeTree(Tree):
    harness = 'claude-code'

    def started(self, result, top=None):
        return self.names(result['start'], top)


class AscentAndOrderT1(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.work / 't1'
        self.repo = self.folder(self.top / 'repo', git=True)
        self.write(self.top / 'CLAUDE.md', 'ANC\n')
        self.write(self.repo / 'CLAUDE.md', 'ROOT\n')
        self.write(self.repo / '.claude/CLAUDE.md', 'DOTCLAUDE\n')
        self.write(self.repo / '.claude/rules/r.md', 'RULE\n')
        self.write(self.repo / '.claude/rules/p.md', '---\npaths: ["**/*.ts"]\n---\nPATHRULE\n')
        self.write(self.repo / 'CLAUDE.local.md', 'LOCAL\n')
        self.write(self.repo / '.claude/settings.json', HOOKS)
        self.write(self.repo / 'pkg/CLAUDE.md', 'PKG\n')
        self.write(self.repo / 'pkg/sub/.claude/settings.json', '{}')

    def test_t1a_at_the_repository_root_the_ancestor_comes_in_and_the_folder_below_does_not(self):
        result = self.resolve(self.repo)
        *files, hook = result['start']
        self.assertEqual(self.names(files, self.top), ['CLAUDE.md', 'repo/CLAUDE.md', 'repo/.claude/CLAUDE.md', 'repo/.claude/rules/r.md',
                                                       'repo/CLAUDE.local.md'])
        self.assertEqual([entry['order'] for entry in files], [1, 2, 3, 4, 5])
        self.assertEqual([entry['origin'] for entry in files], ['above', 'project', 'project', 'project', 'local'])
        self.assertEqual((hook['rule'], hook['path']), ('session-start-hook', str(self.repo / '.claude/settings.json')))
        self.assertEqual(result['orderBasis'], 'documented')
        self.assertIsNone(result['budget'])
        demand = {entry['rule']: entry for entry in result['demand']}
        self.assertEqual(demand['nested-memory']['path'], str(self.repo / 'pkg/CLAUDE.md'))
        self.assertEqual(demand['nested-memory']['trigger'], {'kind': 'folder-read', 'folder': str(self.repo / 'pkg')})
        self.assertEqual(demand['path-rules']['trigger'], {'kind': 'paths', 'patterns': ['**/*.ts'], 'base': str(self.repo)})
        self.assertEqual(result['totals']['start'], {'files': 5, 'bytes': 30, 'complete': False})
        self.assertEqual((result['root'], result['repository'], result['home']), (str(self.repo), str(self.repo), str(self.home)))

    def test_t1b_two_folders_down_the_intermediate_file_comes_last(self):
        result = self.resolve(self.repo / 'pkg/sub', self.repo)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'repo/CLAUDE.md', 'repo/.claude/CLAUDE.md', 'repo/.claude/rules/r.md',
                                                         'repo/CLAUDE.local.md', 'repo/pkg/CLAUDE.md'])
        self.assertEqual([entry['order'] for entry in result['start']], [1, 2, 3, 4, 5, 6])
        self.assertEqual([entry['rule'] for entry in result['start']], ['memory', 'memory', 'memory', 'rules', 'local-memory', 'memory'])
        self.assertEqual({entry['kind'] for entry in result['start']}, {'instructions', 'rule'})
        self.assertNotIn(str(self.repo / '.claude/rules/p.md'), [entry['path'] for entry in result['start']])
        self.assertEqual(self.names(result['config'], self.repo), ['pkg/sub/.claude/settings.json'])

    def test_the_rules_and_the_local_file_of_a_folder_stay_with_it(self):
        self.write(self.top / '.claude/rules/a.md', 'A\n')
        self.write(self.top / 'CLAUDE.local.md', 'AL\n')
        self.write(self.repo / 'pkg/.claude/rules/k.md', 'K\n')
        self.write(self.repo / 'pkg/CLAUDE.local.md', 'KL\n')
        result = self.resolve(self.repo / 'pkg/sub', self.repo)
        self.assertEqual(self.started(result, self.top), [
            'CLAUDE.md', '.claude/rules/a.md', 'CLAUDE.local.md',
            'repo/CLAUDE.md', 'repo/.claude/CLAUDE.md', 'repo/.claude/rules/r.md', 'repo/CLAUDE.local.md',
            'repo/pkg/CLAUDE.md', 'repo/pkg/.claude/rules/k.md', 'repo/pkg/CLAUDE.local.md'])
        self.assertEqual([entry['origin'] for entry in result['start']][:3], ['above', 'above', 'above'])

    def test_a_file_of_the_home_folder_is_listed_by_name_and_leaves_the_start_incomplete(self):
        self.write(self.home / 'CLAUDE.md', 'HOME\n')
        self.write(self.home / '.claude/CLAUDE.md', 'USER\n')
        result = self.resolve(self.repo)
        first, second = result['start'][:2]
        self.assertEqual((first['rule'], first['origin'], first['order']), ('user-memory', 'user', 1))
        self.assertEqual((second['path'], second['node'], second['bytes'], second['origin']), (str(self.home / 'CLAUDE.md'), None, None, 'above'))
        self.assertFalse(result['totals']['start']['complete'])
        unread = [notice for notice in result['unknown'] if notice['code'] == 'above-unread']
        self.assertEqual([notice['paths'] for notice in unread], [[str(self.home / 'CLAUDE.md')]])


class AgentsMdT2(ClaudeTree):
    def test_t2a_alone_it_comes_in(self):
        top = self.folder(self.work / 'a', git=True)
        self.write(top / 'AGENTS.md', 'AG-A\n')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['AGENTS.md'])
        self.assertEqual(result['start'][0]['conditions'], [{'code': 'claude-fallback', 'state': 'met'}, {'code': 'not-excluded', 'state': 'met'}])
        self.assertIn('agents-md-plugin', self.codes(result['notes']))
        self.assertTrue(result['totals']['start']['complete'])

    def test_t2b_the_one_inside_dot_claude_comes_in(self):
        top = self.folder(self.work / 'b', git=True)
        self.write(top / '.claude/AGENTS.md', 'AG-B\n')
        self.assertEqual(self.started(self.resolve(top), top), ['.claude/AGENTS.md'])

    def test_t2c_a_local_file_alone_turns_it_off(self):
        top = self.folder(self.work / 'c', git=True)
        self.write(top / 'AGENTS.md', 'AG-C\n')
        self.write(top / 'CLAUDE.local.md', 'AG-CL\n')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['CLAUDE.local.md'])
        left = self.by_path(result, top / 'AGENTS.md')['never']
        self.assertEqual((left['reason'], left['maskedBy']), ('claude-memory-present', str(top / 'CLAUDE.local.md')))

    def test_t2d_imported_it_comes_right_after_the_file_that_imports_it(self):
        top = self.folder(self.work / 'd', git=True)
        self.write(top / 'AGENTS.md', 'AG-D\n')
        self.write(top / 'CLAUDE.md', 'AG-DC\n@AGENTS.md\n')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['CLAUDE.md', 'AGENTS.md'])
        imported = result['start'][1]
        self.assertEqual(imported['via'], {'importedBy': str(top / 'CLAUDE.md'), 'hops': 1})
        self.assertEqual((imported['rule'], imported['source'], imported['grade']), ('import', 'test:claude-code:T2', 'observed'))
        self.assertNotIn('order', imported)
        self.assertEqual(result['never'], [])
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': 22, 'complete': True})

    def test_t2e_a_claude_md_below_turns_off_the_one_of_an_ancestor(self):
        top = self.work / 'e'
        repo = self.folder(top / 'repo', git=True)
        self.write(top / 'AGENTS.md', 'AG-E\n')
        self.write(repo / 'CLAUDE.md', 'AG-EC\n')
        result = self.resolve(repo)
        self.assertEqual(self.started(result, top), ['repo/CLAUDE.md'])
        left = self.by_path(result, top / 'AGENTS.md')['never']
        self.assertEqual((left['reason'], left['maskedBy'], left['origin']), ('claude-memory-present', str(repo / 'CLAUDE.md'), 'above'))

    def test_each_agents_md_left_out_names_the_claude_file_nearest_to_it(self):
        repo = self.folder(self.work / 'near', git=True)
        for folder in (repo, repo / 'packages/api'):
            self.write(folder / 'AGENTS.md', 'AG\n')
        self.write(repo / '.claude/CLAUDE.md', 'ROOT\n')
        self.write(repo / 'packages/api/CLAUDE.local.md', 'API\n')
        self.write(repo / 'packages/CLAUDE.md', 'PACKAGES\n')
        result = self.resolve(repo / 'packages/api', repo)
        masked = {path: entry['maskedBy'] for path, entry in zip(self.names(result['never'], repo), result['never'])}
        self.assertEqual(masked, {'AGENTS.md': str(repo / '.claude/CLAUDE.md'), 'packages/api/AGENTS.md': str(repo / 'packages/api/CLAUDE.local.md')})
        (repo / 'packages/api/CLAUDE.local.md').unlink()
        result = self.resolve(repo / 'packages/api', repo)
        self.assertEqual(self.by_path(result, repo / 'packages/api/AGENTS.md')['never']['maskedBy'], str(repo / 'packages/CLAUDE.md'))

    def test_t2f_the_one_of_the_ancestor_and_the_one_of_the_working_folder_come_in_that_order(self):
        top = self.work / 'f'
        repo = self.folder(top / 'repo', git=True)
        self.write(top / 'AGENTS.md', 'AG-F\n')
        self.write(repo / 'pkg/AGENTS.md', 'AG-FN\n')
        at_root = self.resolve(repo)
        self.assertEqual(self.started(at_root, top), ['AGENTS.md'])
        nested = self.by_path(at_root, repo / 'pkg/AGENTS.md')['demand']
        self.assertEqual((nested['rule'], nested['trigger']), ('nested-agents-md', {'kind': 'folder-read', 'folder': str(repo / 'pkg')}))
        self.assertEqual(self.started(self.resolve(repo / 'pkg', repo), top), ['AGENTS.md', 'repo/pkg/AGENTS.md'])

    def test_t2g_a_claude_md_at_the_working_folder_turns_off_the_one_of_the_root(self):
        top = self.folder(self.work / 'g', git=True)
        self.write(top / 'AGENTS.md', 'AG-G\n')
        self.write(top / 'pkg/CLAUDE.md', 'AG-GC\n')
        self.assertEqual(self.started(self.resolve(top / 'pkg', top), top), ['pkg/CLAUDE.md'])
        at_root = self.resolve(top)
        self.assertEqual(self.started(at_root, top), ['AGENTS.md'])
        self.assertEqual(self.names(at_root['demand'], top), ['pkg/CLAUDE.md'])

    def test_the_claude_md_of_the_user_does_not_turn_it_off(self):
        top = self.folder(self.work / 'u', git=True)
        self.write(top / 'AGENTS.md', 'AG\n')
        self.write(self.home / '.claude/CLAUDE.md', 'USER\n')
        result = self.resolve(top)
        self.assertEqual([entry['rule'] for entry in result['start']], ['user-memory', 'agents-md'])
        self.assertEqual(result['start'][1]['conditions'][0], {'code': 'claude-fallback', 'state': 'met'})
        self.assertEqual(result['start'][1]['instructionMode'], 'fallback')

    def test_a_claude_md_that_is_a_link_counts_as_one(self):
        top = self.folder(self.work / 'l', git=True)
        self.write(top / 'AGENTS.md', 'AG\n')
        (top / 'CLAUDE.md').symlink_to('AGENTS.md')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['CLAUDE.md'])
        self.assertIsNone(result['start'][0]['bytes'])
        self.assertFalse(result['totals']['start']['complete'])
        self.assertEqual(self.by_path(result, top / 'AGENTS.md')['never']['reason'], 'claude-memory-present')

    def test_the_setting_of_the_user_chooses_which_instruction_files_load(self):
        top = self.folder(self.work / 'm', git=True)
        self.write(top / 'AGENTS.md', 'AG\n')
        self.write(top / 'CLAUDE.md', 'CL\n')
        setting = '{"pluginConfigs":{"cc-plugin-agents-md@builtin":{"options":{"instructionFiles":"%s"}}}}'
        self.write(self.home / '.claude/settings.json', setting % 'claude-md-and-agents-md')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['CLAUDE.md', 'AGENTS.md'])
        self.assertEqual(result['start'][1]['instructionMode'], 'both')
        (top / 'CLAUDE.md').unlink()
        self.write(self.home / '.claude/settings.json', setting % 'claude-md')
        result = self.resolve(top)
        self.assertEqual(result['start'], [])
        self.assertEqual(self.by_path(result, top / 'AGENTS.md')['never']['reason'], 'disabled')
        self.write(self.home / '.claude/settings.json', '{broken')
        result = self.resolve(top)
        self.assertNotIn('instructionMode', result['start'][0])
        self.assertEqual(result['start'][0]['conditions'][0], unsure('claude-fallback'))
        self.assertFalse(result['totals']['start']['complete'])

    def test_the_setting_under_the_old_id_of_the_plugin_counts_and_two_that_differ_leave_it_unknown(self):
        top = self.folder(self.work / 'o', git=True)
        self.write(top / 'AGENTS.md', 'AG\n')
        self.write(top / 'CLAUDE.md', 'CL\n')
        option = '"%s":{"options":{"instructionFiles":"%s"}}'
        self.write(self.home / '.claude/settings.json', '{"pluginConfigs":{%s}}' % option % ('agents-md@builtin', 'claude-md-and-agents-md'))
        self.assertEqual(self.started(self.resolve(top), top), ['CLAUDE.md', 'AGENTS.md'])
        both = (option % ('agents-md@builtin', 'claude-md-and-agents-md'), option % ('cc-plugin-agents-md@builtin', 'claude-md'))
        self.write(self.home / '.claude/settings.json', '{"pluginConfigs":{%s,%s}}' % both)
        result = self.resolve(top)
        self.assertEqual(self.by_path(result, top / 'AGENTS.md')['start']['conditions'][0], unsure('claude-fallback'))
        self.assertFalse(result['totals']['start']['complete'])
        user = self.by_path(result, self.home / '.claude/settings.json')['config']
        self.assertEqual(user['facts']['instructionFiles'], ['claude-md', 'claude-md-and-agents-md'])

    def test_whether_an_excluded_claude_md_still_turns_it_off_is_not_known(self):
        top = self.folder(self.work / 'x', git=True)
        self.write(top / 'AGENTS.md', 'AG\n')
        self.write(top / 'CLAUDE.md', 'CL\n')
        self.write(top / '.claude/settings.json', '{"claudeMdExcludes":["**/x/CLAUDE.md"]}')
        result = self.resolve(top)
        self.assertEqual(self.started(result, top), ['AGENTS.md'])
        self.assertEqual(result['start'][0]['conditions'][0], unsure('claude-fallback'))
        left = self.by_path(result, top / 'CLAUDE.md')['never']
        self.assertEqual(left['reason'], 'excluded')
        self.assertFalse(result['totals']['start']['complete'])

    def test_the_names_claude_code_never_reads(self):
        top = self.folder(self.work / 'n', git=True)
        for name in ('AGENTS.local.md', 'AGENTS.override.md', '.agents/skills/s/SKILL.md'):
            self.write(top / name)
        result = self.resolve(top)
        self.assertEqual(sorted(self.names(result['never'], top)), ['.agents/skills/s/SKILL.md', 'AGENTS.local.md', 'AGENTS.override.md'])
        self.assertEqual({(entry['reason'], entry['kind']) for entry in result['never']}, {('never-read', 'other')})


class OnDemandT3(ClaudeTree):
    def test_t3_nothing_at_the_start_and_both_on_the_first_read_of_the_folder(self):
        top = self.folder(self.work / 't3', git=True)
        self.write(top / 'pkg/CLAUDE.md', 'NESTED\n')
        self.write(top / 'pkg/.claude/rules/x.md', 'NRULE\n')
        self.write(top / 'pkg/.claude/rules/y.md', '---\npaths: src/**\n---\nNPATH\n')
        self.write(top / 'pkg/a.ts')
        self.write(top / 'pkg/deep/CLAUDE.local.md', 'DEEP\n')
        result = self.resolve(top)
        self.assertEqual(result['start'], [])
        found = {entry['path']: (entry['rule'], entry['trigger']) for entry in result['demand']}
        folder = str(top / 'pkg')
        self.assertEqual(found, {
            str(top / 'pkg/CLAUDE.md'): ('nested-memory', {'kind': 'folder-read', 'folder': folder}),
            str(top / 'pkg/.claude/rules/x.md'): ('nested-rules', {'kind': 'folder-read', 'folder': folder}),
            str(top / 'pkg/.claude/rules/y.md'): ('nested-path-rules', {'kind': 'paths', 'patterns': ['src/**'], 'base': folder}),
            str(top / 'pkg/deep/CLAUDE.local.md'): ('nested-memory', {'kind': 'folder-read', 'folder': str(top / 'pkg/deep')})})
        self.assertEqual(self.by_path(result, top / 'pkg/deep/CLAUDE.local.md')['demand']['origin'], 'local')
        self.assertEqual(result['totals']['demand']['files'], 4)


class MemoryT4T5(ClaudeTree):
    def project(self, lines=None, text=None, git=True):
        repo = self.folder(self.work / 'proj', git=git)
        self.write(repo / 'CLAUDE.md', 'ROOT5\n')
        body = text if text is not None else ''.join(f'- M{number:03d}\n' for number in range(1, lines + 1))
        self.write(self.memory(repo) / 'MEMORY.md', body)
        return repo

    def test_t4_the_memory_is_that_of_the_repository_root_also_from_a_folder_below(self):
        repo = self.project(lines=3)
        self.folder(repo / 'sub/deep')
        result = self.resolve(repo / 'sub/deep', repo)
        memory = result['start'][-1]
        self.assertEqual((memory['rule'], memory['origin'], memory['kind']), ('auto-memory', 'memory', 'memory'))
        self.assertEqual(memory['path'], str(self.memory(repo) / 'MEMORY.md'))
        self.assertEqual(memory['node'], memory['path'])

    def test_t4_without_a_repository_the_memory_is_that_of_the_opened_folder(self):
        repo = self.project(lines=3, git=False)
        self.assertEqual(self.resolve(repo)['start'][-1]['path'], str(self.memory(repo) / 'MEMORY.md'))

    def test_t4_a_linked_worktree_reads_the_memory_of_the_main_checkout(self):
        main = self.folder(self.work / 'main', git=True)
        tree = self.folder(self.work / 'wt')
        self.write(tree / '.git', f'gitdir: {main}/.git/worktrees/wt\n')
        self.write(main / '.git/worktrees/wt/gitdir', f'{tree}/.git\n')
        self.write(self.memory(main) / 'MEMORY.md', 'M\n')
        self.write(tree / '.claude/skills/a/SKILL.md', '---\nname: a\ndescription: A\n---\n')
        result = self.resolve(tree)
        self.assertEqual(self.started(result, self.home), [f'.claude/projects/{self.memory(main).parent.name}/memory/MEMORY.md'])
        notice = next(notice for notice in result['unknown'] if notice['code'] == 'worktree-main-checkout')
        self.assertEqual(notice['paths'], [str(tree)])
        self.assertEqual([entry['path'] for section in context.SECTIONS for entry in result[section]
                          if any(item['code'] == 'worktree-main-checkout' for item in entry.get('conditions', ()))], [])
        self.assertFalse(result['totals']['description']['complete'])
        self.assertTrue(result['totals']['start']['complete'])

    def test_t4_a_path_past_200_characters_has_a_name_the_app_does_not_reproduce(self):
        repo = self.folder(self.work / ('long-' * 45), git=True)
        self.folder(self.home / '.claude')
        result = self.resolve(repo)
        self.assertEqual([(notice['code'], notice['paths']) for notice in result['unknown']], [('memory-slug-hash', [str(repo)])])
        self.assertIn('200 characters', result['unknown'][0]['message'])

    def test_t5_past_line_200_the_index_is_cut(self):
        repo = self.project(lines=250)
        result = self.resolve(repo)
        self.assertEqual([entry['rule'] for entry in result['start']], ['memory', 'auto-memory'])
        memory = result['start'][1]
        self.assertEqual((memory['order'], memory['lines'], memory['grade'], memory['source']), (2, 250, 'observed', 'test:claude-code:T5'))
        kept = len(''.join(f'- M{number:03d}\n' for number in range(1, 201)).encode())
        self.assertEqual(memory['cut'], {'by': 'lines', 'limit': 200, 'scope': 'file', 'keptLines': 200, 'keptBytes': kept, 'grade': 'observed'})
        rest = self.by_path(result, memory['path'])['never']
        self.assertEqual((rest['id'], rest['reason'], rest['cut']), (memory['id'] + '#cut', 'cut', memory['cut']))
        self.assertNotIn('order', rest)
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': 6 + kept, 'complete': True})

    def test_t5_200_lines_over_25000_bytes_are_cut_by_bytes(self):
        repo = self.project(text=''.join(f'{number:03d}{"x" * 196}\n' for number in range(1, 251)))
        memory = self.resolve(repo)['start'][1]
        self.assertEqual(memory['cut'], {'by': 'bytes', 'limit': 25000, 'scope': 'file', 'keptLines': None, 'keptBytes': 25000, 'grade': 'observed'})

    def test_t5_a_line_break_of_two_bytes_counts_in_the_kept_bytes(self):
        repo = self.project(text=''.join(f'L{number}\r\n' for number in range(1, 211)))
        memory = self.resolve(repo)['start'][1]
        self.assertEqual(memory['cut']['keptBytes'], len(''.join(f'L{number}\r\n' for number in range(1, 201)).encode()))

    def test_t5_an_index_of_exactly_200_lines_is_whole(self):
        result = self.resolve(self.project(lines=200))
        self.assertNotIn('cut', result['start'][1])
        self.assertEqual(result['never'], [])
        self.assertTrue(result['totals']['start']['complete'])

    def test_t5_past_25000_bytes_the_index_is_cut_inside_line_36(self):
        repo = self.project(text=''.join(f'- B{number:02d} {"x" * 705}\n' for number in range(1, 41)))
        result = self.resolve(repo)
        memory = result['start'][1]
        self.assertEqual(memory['bytes'], 28480)
        self.assertEqual(memory['cut'], {'by': 'bytes', 'limit': 25000, 'scope': 'file', 'keptLines': None, 'keptBytes': 25000, 'grade': 'observed'})
        self.assertTrue(35 * 712 < memory['cut']['keptBytes'] <= 36 * 712)
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': 6 + 25000, 'complete': True})
        self.assertEqual([entry['reason'] for entry in result['never']], ['cut'])

    def test_t5_every_topic_is_read_on_demand_and_one_the_index_does_not_cite_says_so(self):
        repo = self.project(text='- [topic](topico.md)\n')
        self.write(self.memory(repo) / 'topico.md', 'TOPIC\n')
        self.write(self.memory(repo) / 'solto.md', 'LOOSE\n')
        result = self.resolve(repo)
        self.assertEqual([entry['rule'] for entry in result['start']], ['memory', 'auto-memory'])
        topic = self.by_path(result, self.memory(repo) / 'topico.md')['demand']
        self.assertEqual((topic['rule'], topic['trigger']), ('memory-topics', {'kind': 'listed', 'by': str(self.memory(repo) / 'MEMORY.md')}))
        self.assertNotIn('reason', topic)
        loose = self.by_path(result, self.memory(repo) / 'solto.md')
        self.assertEqual(list(loose), ['demand'])
        self.assertEqual((loose['demand']['trigger'], loose['demand']['reason'], loose['demand']['origin']),
                         ({'kind': 'model-decision'}, 'no-trigger', 'memory'))
        self.assertEqual(result['never'], [])
        self.assertEqual(result['totals']['demand']['files'], 2)

    def test_t5_a_topic_the_index_cites_only_past_its_cut_is_still_read_on_demand(self):
        lines = [f'- line {number}' for number in range(1, 241)]
        lines[1] = '- [kept](kept.md)'
        lines[229] = '- [late](late.md) and [kept](kept.md)'
        repo = self.project(text='\n'.join(lines) + '\n')
        for name in ('kept.md', 'late.md'):
            self.write(self.memory(repo) / name, 'TOPIC\n')
        result = self.resolve(repo)
        self.assertEqual(self.by_path(result, self.memory(repo) / 'kept.md')['demand']['conditions'], [{'code': 'memory-enabled', 'state': 'met'}])
        late = self.by_path(result, self.memory(repo) / 'late.md')
        self.assertEqual(list(late), ['demand'])
        self.assertEqual((late['demand']['trigger'], late['demand']['reason']), ({'kind': 'model-decision'}, 'cited-past-cut'))
        model = self.model(repo)
        self.assertTrue(any(edge['target'] == str(self.memory(repo) / 'late.md') for edge in model['edges']))

    def test_t5_past_the_cut_in_bytes_where_a_topic_falls_is_not_known(self):
        lines = [f'- B{number:02d} {"x" * 705}' for number in range(1, 41)]
        lines[0] = '- [first](first.md) ' + 'x' * 688
        lines[30] = '- [maybe](maybe.md) ' + 'x' * 688
        repo = self.project(text='\n'.join(lines) + '\n')
        for name in ('first.md', 'maybe.md'):
            self.write(self.memory(repo) / name, 'TOPIC\n')
        result = self.resolve(repo)
        cited = [{'code': 'memory-enabled', 'state': 'met'}, unsure('cited-within-cut')]
        self.assertEqual(self.by_path(result, self.memory(repo) / 'first.md')['demand']['conditions'], cited)
        self.assertEqual(self.by_path(result, self.memory(repo) / 'maybe.md')['demand']['conditions'], cited)
        self.assertFalse(result['totals']['demand']['complete'])

    def test_t5_an_index_of_201_lines_without_a_final_line_break_is_cut(self):
        repo = self.project(text='\n'.join(f'C{number}' for number in range(1, 202)))
        memory = self.resolve(repo)['start'][1]
        self.assertEqual((memory['lines'], memory['cut']['keptLines']), (201, 200))
        self.assertNotIn('cut', self.resolve(self.project(text='\n'.join(f'C{number}' for number in range(1, 201))))['start'][1])

    def test_a_memory_turned_off_never_comes_in(self):
        repo = self.project(lines=3)
        self.write(self.home / '.claude/settings.json', '{"autoMemoryEnabled": false}')
        result = self.resolve(repo)
        self.assertEqual([entry['rule'] for entry in result['start']], ['memory'])
        self.assertEqual([(entry['rule'], entry['reason']) for entry in result['never']], [('auto-memory', 'disabled')])

    def test_a_project_setting_that_moves_the_memory_leaves_it_out_of_the_total(self):
        repo = self.project(lines=3)
        self.write(repo / '.claude/settings.local.json', '{"autoMemoryDirectory": "/elsewhere"}')
        result = self.resolve(repo)
        memory = result['start'][1]
        self.assertEqual(memory['conditions'], [{'code': 'memory-enabled', 'state': 'met'}, unsure('memory-location')])
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': 6, 'complete': False})


class SettingsT6(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 't6', git=True)
        self.folder(self.top / 'pkg/sub')
        self.write(self.top / '.claude/settings.json', HOOKS)
        self.write(self.top / '.claude/settings.local.json', HOOKS)

    def config(self, cwd):
        return {(entry['rule'], path) for entry, path in ((entry, self.names([entry], self.top)[0]) for entry in self.resolve(cwd, self.top)['config'])}

    def test_t6_from_a_folder_below_its_own_shared_file_and_the_local_one_of_the_root(self):
        self.write(self.top / 'pkg/.claude/settings.json', HOOKS)
        self.assertEqual(self.config(self.top / 'pkg'), {('settings', 'pkg/.claude/settings.json'), ('repo-local-settings', '.claude/settings.local.json')})

    def test_t6_at_the_root_both_files_of_the_root(self):
        self.assertEqual(self.config(self.top), {('settings', '.claude/settings.json'), ('local-settings', '.claude/settings.local.json')})

    def test_t6_the_local_file_of_the_working_folder_counts_too(self):
        self.write(self.top / 'pkg/.claude/settings.json', HOOKS)
        self.write(self.top / 'pkg/.claude/settings.local.json', HOOKS)
        self.assertEqual(self.config(self.top / 'pkg'), {('settings', 'pkg/.claude/settings.json'), ('local-settings', 'pkg/.claude/settings.local.json'),
                                                        ('repo-local-settings', '.claude/settings.local.json')})
        self.assertEqual(self.config(self.top / 'pkg/sub'), {('repo-local-settings', '.claude/settings.local.json')})

    def test_t6_the_settings_of_a_folder_above_the_working_one_never_come_in(self):
        self.write(self.top / 'pkg/.claude/settings.local.json', HOOKS)
        result = self.resolve(self.top / 'pkg/sub', self.top)
        never = {path: (entry['rule'], entry['reason']) for path, entry in zip(self.names(result['never'], self.top), result['never'])}
        self.assertEqual(never, {'.claude/settings.json': ('ancestor-settings', 'not-start-folder'),
                                 'pkg/.claude/settings.local.json': ('ancestor-local-settings', 'not-start-folder')})
        self.assertNotIn('never', self.by_path(result, self.top / '.claude/settings.local.json'))

    def test_a_hook_of_the_project_keeps_its_command_and_one_of_the_user_only_its_program(self):
        self.write(self.home / '.claude/settings.json', HOOKS.replace('secret-canary', 'user-canary'))
        result = self.resolve(self.top)
        entry = self.by_path(result, self.top / '.claude/settings.json')['config']
        self.assertEqual(entry['facts'], {'hooks': [{'event': 'SessionStart', 'matcher': 'startup', 'program': 'python3',
                                                     'command': 'TOKEN=secret-canary python3 run.py --flag'}]})
        self.assertEqual((entry['kind'], entry['origin'], entry['grade'], entry['source']), ('settings', 'project', 'observed', 'test:claude-code:T6'))
        self.assertEqual(self.by_path(result, self.top / '.claude/settings.local.json')['config']['origin'], 'local')
        user = self.by_path(result, self.home / '.claude/settings.json')['config']
        self.assertEqual(user['facts'], {'hooks': [{'event': 'SessionStart', 'matcher': 'startup', 'program': 'python3'}]})
        self.assertNotIn('user-canary', repr(result))

    def test_the_settings_of_the_user_and_the_mcp_file_are_configuration(self):
        self.write(self.home / '.claude/settings.json', '{"outputStyle": "default", "permissions": {"allow": ["Read"], "defaultMode": "plan"}}')
        self.write(self.top / '.mcp.json', '{"mcpServers": {}}')
        result = self.resolve(self.top)
        user = self.by_path(result, self.home / '.claude/settings.json')['config']
        self.assertEqual((user['rule'], user['origin']), ('user-settings', 'user'))
        self.assertEqual(user['facts'], {'outputStyle': 'default', 'permissions': {'allow': 1, 'defaultMode': 'plan'}})
        self.assertEqual(self.by_path(result, self.top / '.mcp.json')['config']['kind'], 'mcp')

    def test_the_servers_of_the_mcp_file_by_name_with_what_the_settings_decide_and_no_secret(self):
        servers = {name: {'command': 'npx', 'args': ['--key', 'mcp-canary'], 'env': {'TOKEN': 'mcp-canary'},
                          'headers': {'Authorization': 'Bearer mcp-canary'}, 'url': 'https://mcp-canary.example'}
                   for name in ('db', 'web', 'docs', 'shell')}
        self.write(self.top / '.mcp.json', json.dumps({'mcpServers': servers}))
        self.write(self.home / '.claude/settings.json', '{"enabledMcpjsonServers": ["db", "shell"]}')
        self.write(self.top / '.claude/settings.local.json', '{"enabledMcpjsonServers": ["web"], "disabledMcpjsonServers": ["shell"]}')
        result = self.resolve(self.top)
        entry = self.by_path(result, self.top / '.mcp.json')['config']
        self.assertEqual(entry['facts'], {'mcpServers': ['db', 'web', 'docs', 'shell'], 'mcpRejected': ['shell'], 'mcpApproved': ['db'],
                                          'mcpApprovedIfTrusted': ['web'], 'mcpPending': ['docs']})
        self.assertNotIn('mcp-canary', repr(result))
        self.write(self.home / '.claude/settings.json', '{"enableAllProjectMcpServers": true}')
        facts = self.by_path(self.resolve(self.top), self.top / '.mcp.json')['config']['facts']
        self.assertEqual(facts, {'mcpServers': ['db', 'web', 'docs', 'shell'], 'mcpRejected': ['shell'], 'mcpApproved': ['db', 'web', 'docs']})
        self.write(self.managed['claude-managed'] / 'managed-settings.json', '{}')
        facts = self.by_path(self.resolve(self.top), self.top / '.mcp.json')['config']['facts']
        self.assertEqual(facts['mcpApproval'], 'unknown')


class ContextHooks(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'hk', git=True)
        self.write(self.top / 'CLAUDE.md', 'C\n')

    def hooks(self, events):
        return json.dumps({'hooks': {event: [{'matcher': matcher, 'hooks': [{'type': 'command', 'command': command}]}]
                                     for event, (matcher, command) in events.items()}})

    def test_a_session_start_hook_is_a_start_line_of_unknown_size_and_a_prompt_hook_a_notice(self):
        self.write(self.top / '.claude/settings.json', self.hooks({'SessionStart': ('', 'node .claude/hooks/context.js --since 7d'),
                                                                    'UserPromptSubmit': ('', 'python3 check.py')}))
        self.write(self.home / '.claude/settings.json', self.hooks({'SessionStart': ('resume', 'echo again')}))
        result = self.resolve(self.top)
        hook = result['start'][-1]
        self.assertEqual({key: hook[key] for key in ('rule', 'kind', 'path', 'load', 'bytes', 'origin', 'grade')},
                         {'rule': 'session-start-hook', 'kind': 'hooks', 'path': str(self.top / '.claude/settings.json'), 'load': 'start',
                          'bytes': None, 'origin': 'project', 'grade': 'documented'})
        self.assertEqual(hook['hook'], {'event': 'SessionStart', 'matcher': '', 'program': 'node', 'command': 'node .claude/hooks/context.js --since 7d'})
        self.assertEqual([entry['rule'] for entry in result['start']], ['memory', 'session-start-hook'])
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': 2, 'complete': False})
        notice = next(notice for notice in result['unknown'] if notice['code'] == 'hook-output')
        self.assertEqual(notice['paths'], [str(self.top / '.claude/settings.json')])
        self.assertNotIn('session-start-hook', repr(context.harness.always_loaded(self.model(self.top))))

    def test_a_session_start_matcher_is_a_list_of_names_and_a_regular_expression_is_never_evaluated(self):
        holds = ('', '*', 'startup', 'startup|resume', 'resume, startup', ' clear | startup ', 'compact,fork|startup')
        not_at_start = ('resume', 'resume|clear', 'compact, fork', 'start', 'startup-x', 'STARTUP', '|', ' , ')
        unknown = ('^startup$', 'start.*', 'resume.*', '(startup)', 'startup\tresume', 'startup;resume', '((((((.*)*)*)*)*)*)*x',
                   'a{99999999999999999999}', '[', '(?P<n', 'startup\\b', '.')
        for matchers, expected in ((holds, True), (not_at_start, False), (unknown, None)):
            for matcher in matchers:
                with self.subTest(matcher=matcher):
                    self.assertIs(context._at_startup(matcher), expected)
        self.write(self.top / '.claude/settings.json', json.dumps({'hooks': {'SessionStart': [
            {'matcher': matcher, 'hooks': [{'type': 'command', 'command': f'echo {index}'}]}
            for index, matcher in enumerate(('startup', 'resume', '^resume', '((((((.*)*)*)*)*)*)*x'))]}}))
        result = self.resolve(self.top)
        hooks = [entry for entry in result['start'] if entry['rule'] == 'session-start-hook']
        self.assertEqual([entry['hook']['matcher'] for entry in hooks], ['startup', '^resume', '((((((.*)*)*)*)*)*)*x'])
        self.assertNotIn('conditions', hooks[0])
        for entry in hooks[1:]:
            self.assertEqual(entry['conditions'], [{'code': 'hook-matcher', 'state': 'unknown', 'message': context.UNSURE['hook-matcher']}])
        self.assertFalse(result['totals']['start']['complete'])
        self.assertNotIn('session-start-hook', repr(context.harness.always_loaded(self.model(self.top))))

    def test_with_every_hook_off_none_comes_in(self):
        self.write(self.top / '.claude/settings.json', self.hooks({'SessionStart': ('startup', 'echo hi')}))
        self.write(self.top / '.claude/settings.local.json', '{"disableAllHooks": true}')
        self.assertEqual([entry['rule'] for entry in self.resolve(self.top)['start']], ['memory'])


class StyleT7(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 't7', git=True)
        self.write(self.top / 'CLAUDE.md', 'C\n')
        self.write(self.top / '.claude/output-styles/s1.md', '---\nname: s1\ndescription: Style one\n---\nSTYLE1\n')
        self.write(self.top / '.claude/output-styles/s2.md', '---\nname: s2\ndescription: Style two\n---\nSTYLE2\n')

    def test_t7_the_selected_style_is_a_layer_before_the_numbered_files(self):
        self.write(self.top / '.claude/settings.json', '{"outputStyle": "s1"}')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['.claude/output-styles/s1.md', 'CLAUDE.md'])
        style, memory = result['start']
        self.assertEqual((style['layer'], style['kind'], style['grade']), ('system', 'output-style', 'observed'))
        self.assertNotIn('order', style)
        self.assertEqual(memory['order'], 1)
        other = self.by_path(result, self.top / '.claude/output-styles/s2.md')['never']
        self.assertEqual(other['reason'], 'not-selected')

    def test_without_a_selection_no_style_comes_in(self):
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md'])
        self.assertEqual({entry['reason'] for entry in result['never']}, {'not-selected'})

    def test_a_style_named_by_the_local_settings_is_inferred_and_one_of_the_user_is_found_by_its_file_name(self):
        self.write(self.top / '.claude/settings.local.json', '{"outputStyle": "plain"}')
        self.write(self.home / '.claude/output-styles/plain.md', 'PLAIN\n')
        result = self.resolve(self.top)
        style = result['start'][0]
        self.assertEqual((style['rule'], style['origin'], style['layer'], style['grade']), ('user-output-style', 'user', 'system', 'inferred'))

    def test_of_two_styles_with_the_selected_name_the_nearest_comes_in(self):
        self.write(self.top / '.claude/settings.json', '{"outputStyle": "terse"}')
        self.write(self.top / '.claude/output-styles/terse.md', '---\nname: terse\n---\nPROJECT\n')
        self.write(self.home / '.claude/output-styles/terse.md', '---\nname: terse\n---\nUSER\n')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['.claude/output-styles/terse.md', 'CLAUDE.md'])
        user = self.by_path(result, self.home / '.claude/output-styles/terse.md')['never']
        self.assertEqual((user['reason'], user['maskedBy']), ('masked', str(self.top / '.claude/output-styles/terse.md')))
        self.write(self.top / 'pkg/.claude/settings.json', '{"outputStyle": "terse"}')
        self.write(self.top / 'pkg/.claude/output-styles/other.md', '---\nname: terse\n---\nPKG\n')
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual([entry['path'] for entry in result['start'] if entry.get('layer') == 'system'], [str(self.top / 'pkg/.claude/output-styles/other.md')])
        self.write(self.top / 'pkg/.claude/output-styles/other.md', '---\nname: terse\nname: plain\n---\nPKG\n')
        result = self.resolve(self.top / 'pkg', self.top)
        root = self.by_path(result, self.top / '.claude/output-styles/terse.md')['start']
        self.assertEqual(root['conditions'], [unsure('selected-style')])


class SkillsT8(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 't8', git=True)
        self.write(self.top / '.claude/skills/alpha/SKILL.md', '---\nname: alpha\ndescription: Alpha skill SKDESC\n---\nSKBODY\n')
        self.write(self.top / 'pkg/.claude/skills/beta/SKILL.md', '---\nname: beta\ndescription: Beta SKNEST\n---\nbody\n')

    def test_t8_the_skill_of_the_working_folder_is_a_description_and_the_nested_one_waits(self):
        result = self.resolve(self.top)
        self.assertEqual(result['start'], [])
        alpha, = result['description']
        self.assertEqual((alpha['path'], alpha['rule'], alpha['kind'], alpha['body']),
                         (str(self.top / '.claude/skills/alpha/SKILL.md'), 'skills', 'skill', {'trigger': 'invoke'}))
        beta, = result['demand']
        self.assertEqual((beta['rule'], beta['trigger']), ('nested-skills', {'kind': 'folder-read', 'folder': str(self.top / 'pkg')}))
        self.assertIn('skill-tool', self.codes(result['notes']))

    def test_from_the_folder_below_both_are_descriptions(self):
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.names(result['description'], self.top), ['.claude/skills/alpha/SKILL.md', 'pkg/.claude/skills/beta/SKILL.md'])

    def test_a_skill_the_model_may_not_invoke_waits_for_the_person(self):
        self.write(self.top / '.claude/skills/gamma/SKILL.md', '---\nname: gamma\ndescription: G\ndisable-model-invocation: true\n---\n')
        result = self.resolve(self.top)
        gamma = self.by_path(result, self.top / '.claude/skills/gamma/SKILL.md')['demand']
        self.assertEqual(gamma['trigger'], {'kind': 'invoke'})
        self.assertEqual(gamma['conditions'], [{'code': 'model-invocable', 'state': 'unmet'}])


class OtherRules(ClaudeTree):
    def setUp(self):
        super().setUp()
        self.top = self.folder(self.work / 'p', git=True)

    def test_agents_need_a_name_and_a_description_and_the_nearest_keeps_a_name(self):
        self.write(self.top / '.claude/agents/review.md', '---\nname: review\ndescription: Root\n---\n')
        self.write(self.top / 'pkg/.claude/agents/review.md', '---\nname: review\ndescription: Nearer\n---\n')
        self.write(self.top / '.claude/agents/bare.md', 'no frontmatter\n')
        self.write(self.home / '.claude/agents/review.md', '---\nname: review\ndescription: User\n---\n')
        self.write(self.home / '.claude/agents/other.md', '---\nname: other\ndescription: User\n---\n')
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(sorted(self.names(result['description'], self.home)), ['.claude/agents/other.md', 'w/p/pkg/.claude/agents/review.md'])
        never = {entry['path']: (entry['reason'], entry.get('maskedBy')) for entry in result['never']}
        winner = str(self.top / 'pkg/.claude/agents/review.md')
        self.assertEqual(never, {str(self.top / '.claude/agents/review.md'): ('masked', winner),
                                 str(self.home / '.claude/agents/review.md'): ('masked', winner),
                                 str(self.top / '.claude/agents/bare.md'): ('no-name', None)})

    def test_an_agent_without_a_name_is_skipped_and_masks_no_other(self):
        self.write(self.top / '.claude/agents/reviewer.md', '---\ndescription: No name\n---\n')
        self.write(self.home / '.claude/agents/mine.md', '---\nname: reviewer\ndescription: Reviews\n---\n')
        result = self.resolve(self.top)
        self.assertEqual(self.names(result['description'], self.home), ['.claude/agents/mine.md'])
        self.assertEqual(self.by_path(result, self.top / '.claude/agents/reviewer.md')['never']['reason'], 'no-name')

    def test_commands_and_the_memory_of_a_subagent(self):
        self.write(self.top / '.claude/commands/ship/it.md', 'do\n')
        self.write(self.top / '.claude/agent-memory/review/MEMORY.md', 'm\n')
        self.write(self.top / '.claude/agent-memory-local/review/MEMORY.md', 'm\n')
        self.write(self.home / '.claude/commands/mine.md', 'do\n')
        self.write(self.home / '.claude/rules/always.md', 'r\n')
        self.write(self.home / '.claude/rules/scoped.md', '---\npaths: docs/**\n---\nr\n')
        result = self.resolve(self.top)
        self.assertEqual({entry['rule']: entry['kind'] for entry in result['description']}, {'commands': 'command', 'user-commands': 'command'})
        demand = {entry['rule']: entry for entry in result['demand']}
        self.assertEqual(demand['subagent-memory']['trigger'], {'kind': 'invoke'})
        self.assertEqual(demand['local-subagent-memory']['origin'], 'local')
        self.assertEqual(demand['user-path-rules']['trigger'], {'kind': 'paths', 'patterns': ['docs/**'], 'base': str(self.top)})
        self.assertEqual([(entry['rule'], entry['order']) for entry in result['start']], [('user-rules', 1)])

    def test_a_system_folder_gives_presence_and_size_only(self):
        self.write(self.managed['claude-managed'] / 'CLAUDE.md', 'POLICY\n')
        self.write(self.managed['claude-managed'] / 'managed-settings.json', '{"outputStyle": "s9"}')
        self.write(self.top / 'CLAUDE.md', 'C\n')
        result = self.resolve(self.top)
        policy = result['start'][0]
        self.assertEqual((policy['rule'], policy['origin'], policy['node'], policy['bytes'], policy['lines'], policy['order']),
                         ('managed-memory', 'managed', None, 7, None, 1))
        self.assertFalse(result['totals']['start']['complete'])
        settings = self.by_path(result, self.managed['claude-managed'] / 'managed-settings.json')['config']
        self.assertEqual((settings['node'], settings.get('facts')), (None, None))

    def test_a_claude_md_past_the_size_the_harness_reads_is_left_out(self):
        self.write(self.top / 'CLAUDE.md', 'x' * (4 * 1024 * 1024 + 1))
        result = self.resolve(self.top)
        self.assertEqual(result['start'], [])
        self.assertEqual([(entry['rule'], entry['reason'], entry['bytes']) for entry in result['never']], [('memory', 'budget', 4194305)])

    def test_a_folder_of_the_user_that_was_refused_is_said_to_the_harnesses_that_read_it(self):
        self.write(self.home / '.gemini', 'not a folder\n')
        model = self.model(self.top)
        self.assertEqual(self.resolve(self.top, model=model)['unknown'], [])
        notice, = self.resolve(self.top, model=model, name='antigravity')['unknown']
        self.assertEqual((notice['code'], notice['paths'], notice['message'].params), ('external-refused', [str(self.home / '.gemini')], {'reason': 'not-a-folder'}))
        self.assertEqual(notice['message'], 'A folder outside the project was not read (not-a-folder).')
        self.assertFalse(self.resolve(self.top, model=model, name='antigravity')['totals']['start']['complete'])

    def test_an_excluded_file_never_comes_in(self):
        self.write(self.top / 'CLAUDE.md', 'C\n')
        self.write(self.top / 'pkg/CLAUDE.md', 'P\n')
        self.write(self.top / 'pkg/.claude/settings.json', '{"claudeMdExcludes": ["%s/CLAUDE.md"]}' % self.top)
        result = self.resolve(self.top / 'pkg', self.top)
        self.assertEqual(self.started(result, self.top), ['pkg/CLAUDE.md'])
        self.assertEqual([(entry['path'], entry['reason']) for entry in result['never']], [(str(self.top / 'CLAUDE.md'), 'excluded')])
        self.write(self.top / 'pkg/.claude/settings.json', '{"claudeMdExcludes": ["**/{a,b}/CLAUDE.md"]}')
        states = {entry['conditions'][0]['state'] for entry in self.resolve(self.top / 'pkg', self.top)['start']}
        self.assertEqual(states, {'unknown'})

    def test_imports_go_four_hops_deep_and_one_that_leaves_the_working_folder_waits_for_an_approval(self):
        self.write(self.top / 'CLAUDE.md', 'C\n@docs/h1.md\n@../shared.md\n@missing.md\n')
        for number in range(1, 6):
            self.write(self.top / f'docs/h{number}.md', f'@h{number + 1}.md\n')
        self.write(self.top.parent / 'shared.md', 'S\n')
        result = self.resolve(self.top, self.top, self.top.parent)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'docs/h1.md', 'docs/h2.md', 'docs/h3.md', 'docs/h4.md', '../shared.md'])
        self.assertEqual([entry['via']['hops'] for entry in result['start'][1:]], [1, 2, 3, 4, 1])
        self.assertEqual(result['start'][2]['via']['importedBy'], str(self.top / 'docs/h1.md'))
        self.assertEqual([entry.get('conditions') for entry in result['start'][4:]], [None, [unsure('import-approval')]])
        self.assertFalse(result['totals']['start']['complete'])
        self.write(self.top / 'CLAUDE.md', 'C\n@docs/h4.md\n@missing.md\n')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'docs/h4.md', 'docs/h5.md'])
        self.assertTrue(result['totals']['start']['complete'])

    def test_an_import_of_the_user_needs_no_approval_and_one_outside_the_scan_leaves_the_start_incomplete(self):
        self.write(self.home / '.claude/CLAUDE.md', 'U\n@rules/always.md\n@~/notes/private.md\n')
        self.write(self.home / '.claude/rules/always.md', 'r\n')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.home), ['.claude/CLAUDE.md', 'notes/private.md', '.claude/rules/always.md'])
        self.assertEqual([entry['rule'] for entry in result['start']], ['user-memory', 'import', 'user-rules'])
        self.assertEqual((result['start'][1]['bytes'], result['start'][1].get('conditions')), (None, None))
        self.assertFalse(result['totals']['start']['complete'])

    def test_an_import_of_the_project_outside_the_scan_comes_in_with_its_approval_unknown(self):
        self.write(self.top / 'CLAUDE.md', 'C\n@~/.claude/shop-prefs.md\n')
        self.write(self.home / '.claude/shop-prefs.md', 'P\n')
        result = self.resolve(self.top)
        imported = result['start'][1]
        self.assertEqual((imported['path'], imported['rule'], imported['bytes'], imported['via']),
                         (str(self.home / '.claude/shop-prefs.md'), 'import', None, {'importedBy': str(self.top / 'CLAUDE.md'), 'hops': 1}))
        self.assertEqual(imported['conditions'], [unsure('import-approval')])
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': len('C\n@~/.claude/shop-prefs.md\n'), 'complete': False})

    def test_an_import_that_waits_for_an_approval_stays_out_of_the_total(self):
        self.write(self.top / 'CLAUDE.md', 'C\n@AGENTS.md\n')
        self.write(self.top / 'AGENTS.md', 'A' * 1000 + '\n')
        self.write(self.top / 'web/CLAUDE.md', 'W\n')
        result = self.resolve(self.top / 'web', self.top)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'AGENTS.md', 'web/CLAUDE.md'])
        self.assertEqual(result['start'][1]['conditions'], [unsure('import-approval')])
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': len('C\n@AGENTS.md\n') + len('W\n'), 'complete': False})
        result = self.resolve(self.top)
        self.assertIsNone(result['start'][1].get('conditions'))
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': len('C\n@AGENTS.md\n') + 1001, 'complete': True})

    def test_an_import_the_reader_finds_by_another_step_does_not_enter_and_says_where_it_points(self):
        self.write(self.top / 'CLAUDE.md', 'C\n@docs/style.md\n')
        self.write(self.top / 'docs/style.md', 'S\n@docs/naming.md\n@gone.md\n')
        self.write(self.top / 'docs/naming.md', 'N\n')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'docs/style.md'])
        row = self.by_path(result, self.top / 'docs/naming.md')
        self.assertEqual(list(row), ['never'])
        self.assertEqual((row['never']['reason'], row['never']['pointsTo'], row['never']['bytes']),
                         ('import-elsewhere', str(self.top / 'docs/docs/naming.md'), 2))
        self.assertEqual([entry['reason'] for entry in result['never']], ['import-elsewhere'])
        self.write(self.top / 'CLAUDE.md', 'C\n@docs/style.md\n@docs/naming.md\n')
        result = self.resolve(self.top)
        self.assertEqual(self.started(result, self.top), ['CLAUDE.md', 'docs/style.md', 'docs/naming.md'])
        self.assertEqual(result['never'], [])

    def test_the_note_on_mcp_servers_names_both_scopes_kept_in_claude_json(self):
        self.write(self.top / 'CLAUDE.md', 'C\n')
        note = next(item['message'] for item in self.resolve(self.top)['notes'] if item['code'] == 'user-mcp')
        self.assertIn("~/.claude.json, the user's and each project's local ones, are not", note)

    def test_a_scan_cut_by_the_inventory_limit_is_never_complete(self):
        self.write(self.top / 'CLAUDE.md', 'C\n')
        model = self.model(self.top)
        self.assertTrue(self.resolve(self.top, model=model)['totals']['start']['complete'])
        model['stats']['conventions']['facts']['truncated'] = [str(self.top)]
        totals = self.resolve(self.top, model=model)['totals']
        self.assertEqual({section: total['complete'] for section, total in totals.items()}, {'start': False, 'description': False, 'demand': False})
        model = self.model(self.top)
        next(node for node in model['nodes'] if node['id'] == str(self.top))['listing'] = 'partial'
        self.assertFalse(self.resolve(self.top, model=model)['totals']['description']['complete'])

    def test_a_scan_that_did_not_look_outside_the_projects_knows_less(self):
        self.write(self.top / 'AGENTS.md', 'A\n')
        model = self.model(self.top)
        facts = model['stats']['conventions']['facts']
        for key in ('bases', 'memory', 'managed', 'aboveUnread', 'unknown', 'repository'):
            del facts[key]
        result = self.resolve(self.top, model=model)
        self.assertEqual(result['start'][0]['conditions'][0], {'code': 'claude-fallback', 'state': 'met'})
        self.assertEqual([item['code'] for item in result['unknown']], ['user-settings-default'])
