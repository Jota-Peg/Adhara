from tests.context_model import Tree, context

KIB = 1024


def unsure(code):
    return {'code': code, 'state': 'unknown', 'message': context.UNSURE[code]}


class CodexTree(Tree):
    harness = 'codex'

    def setUp(self):
        super().setUp()
        self.repo = self.folder(self.work / 'repo', git=True)
        self.codex = self.home / '.codex'

    def config(self, text=''):
        return self.write(self.codex / 'config.toml', text)

    def trust(self, level, folder=None):
        return self.config(f'[projects."{folder or self.repo}"]\ntrust_level = "{level}"\n')

    def started(self, result, top=None):
        return self.names(result['start'], top or self.repo)

    def reasons(self, result, top=None):
        return {name: entry['reason'] for name, entry in zip(self.names(result['never'], top or self.repo), result['never'])}


class ChainC1(CodexTree):
    def tree(self, top):
        for folder, marker in (('', 'ROOT'), ('a', 'A'), ('a/b', 'B'), ('a/b/c', 'C'), ('sibling', 'SIBLING')):
            self.write(top / folder / 'AGENTS.md', marker + '\n')

    def test_c1_from_the_root_down_to_the_working_folder_in_that_order(self):
        self.tree(self.repo)
        result = self.resolve(self.repo / 'a/b', self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md', 'a/AGENTS.md', 'a/b/AGENTS.md'])
        self.assertEqual([entry['order'] for entry in result['start']], [1, 2, 3])
        self.assertEqual({(entry['rule'], entry['kind'], entry['grade'], entry['source']) for entry in result['start']},
                         {('project-instructions', 'instructions', 'observed', 'test:codex:C1')})
        self.assertEqual(result['orderBasis'], 'observed')
        self.assertEqual(self.reasons(result), {'a/b/c/AGENTS.md': 'below-cwd'})
        self.assertEqual(result['totals']['start'], {'files': 3, 'bytes': 9, 'complete': True})

    def test_c1_at_the_root_only_the_root(self):
        self.tree(self.repo)
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(set(self.reasons(result).values()), {'below-cwd'})
        self.assertEqual(len(result['never']), 4)

    def test_c1_without_a_repository_only_the_working_folder(self):
        top = self.work / 'plain'
        self.tree(top)
        result = self.resolve(top / 'a/b', top)
        self.assertEqual(self.started(result, top), ['a/b/AGENTS.md'])
        self.assertIsNone(result['repository'])

    def test_c1_the_chain_starts_at_a_repository_root_above_the_opened_folder(self):
        self.tree(self.repo)
        result = self.resolve(self.repo / 'a/b', self.repo / 'a')
        self.assertEqual(self.started(result), ['AGENTS.md', 'a/AGENTS.md', 'a/b/AGENTS.md'])
        self.assertEqual([entry['origin'] for entry in result['start']], ['above', 'project', 'project'])
        self.assertEqual((result['root'], result['repository']), (str(self.repo / 'a'), str(self.repo)))
        self.assertEqual(result['start'][0]['node'], str(self.repo / 'AGENTS.md'))

    def test_other_root_markers_leave_the_start_of_the_chain_unknown(self):
        self.tree(self.repo)
        self.config('project_root_markers = [".hg"]\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual(self.codes(result['unknown']), ['codex-root-markers'])
        self.assertFalse(result['totals']['start']['complete'])


class ChoiceByFolderC2(CodexTree):
    FALLBACK = 'project_doc_fallback_filenames = ["TEAM_GUIDE.md"]\n'

    def test_c2a_the_override_takes_the_folder(self):
        self.write(self.repo / 'AGENTS.override.md', 'OV\n')
        self.write(self.repo / 'AGENTS.md', 'AG\n')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.override.md'])
        masked, = result['never']
        self.assertEqual((masked['path'], masked['reason'], masked['maskedBy']),
                         (str(self.repo / 'AGENTS.md'), 'masked', str(self.repo / 'AGENTS.override.md')))

    def test_c2b_an_empty_override_still_takes_the_folder(self):
        self.write(self.repo / 'AGENTS.override.md', '')
        self.write(self.repo / 'AGENTS.md', 'AG2\n')
        result = self.resolve(self.repo)
        self.assertEqual([(name, entry['bytes']) for name, entry in zip(self.started(result), result['start'])], [('AGENTS.override.md', 0)])
        self.assertEqual(self.reasons(result), {'AGENTS.md': 'masked'})
        self.assertEqual(result['totals']['start'], {'files': 1, 'bytes': 0, 'complete': True})

    def test_c2c_a_fallback_name_counts_only_when_the_configuration_declares_it(self):
        self.write(self.repo / 'TEAM_GUIDE.md', 'FB\n')
        without = self.resolve(self.repo)
        self.assertEqual((without['start'], without['never']), ([], []))
        self.config(self.FALLBACK)
        self.assertEqual(self.started(self.resolve(self.repo)), ['TEAM_GUIDE.md'])

    def test_c2d_agents_md_comes_before_the_fallback(self):
        self.config(self.FALLBACK)
        self.write(self.repo / 'AGENTS.md', 'AG4\n')
        self.write(self.repo / 'TEAM_GUIDE.md', 'FB\n')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(self.reasons(result), {'TEAM_GUIDE.md': 'masked'})

    def test_c2e_an_empty_agents_md_masks_the_fallback_too(self):
        self.config(self.FALLBACK)
        self.write(self.repo / 'AGENTS.md', '')
        self.write(self.repo / 'TEAM_GUIDE.md', 'FB\n')
        result = self.resolve(self.repo)
        self.assertEqual([entry['bytes'] for entry in result['start']], [0])
        self.assertEqual(self.reasons(result), {'TEAM_GUIDE.md': 'masked'})

    def test_the_fallback_of_the_project_configuration_counts_only_in_a_trusted_project(self):
        self.write(self.repo / '.codex/config.toml', self.FALLBACK)
        self.write(self.repo / 'TEAM_GUIDE.md', 'FB\n')
        self.assertEqual(self.resolve(self.repo)['start'], [])
        self.trust('trusted')
        self.assertEqual(self.started(self.resolve(self.repo)), ['TEAM_GUIDE.md'])

    def test_each_folder_chooses_by_itself(self):
        self.write(self.repo / 'AGENTS.md', 'AG\n')
        self.write(self.repo / 'a/AGENTS.override.md', 'OV\n')
        self.write(self.repo / 'a/AGENTS.md', 'AG\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md', 'a/AGENTS.override.md'])
        self.assertEqual(self.reasons(result), {'a/AGENTS.md': 'masked'})


class CeilingC3(CodexTree):
    def setUp(self):
        super().setUp()
        self.write(self.repo / 'AGENTS.md', 'r' * (20 * KIB))
        self.write(self.repo / 'a/AGENTS.md', 'a' * (20 * KIB))

    def test_c3_the_root_is_whole_and_the_next_file_is_cut_at_what_is_left(self):
        result = self.resolve(self.repo / 'a', self.repo)
        root, deeper = result['start']
        self.assertNotIn('cut', root)
        self.assertEqual(deeper['cut'], {'by': 'bytes', 'limit': 32768, 'scope': 'chain', 'keptLines': None, 'keptBytes': 12288, 'grade': 'observed'})
        self.assertEqual(deeper['bytes'], 20480)
        self.assertEqual(result['budget'], {'by': 'bytes', 'limit': 32768, 'measured': True})
        rest, = result['never']
        self.assertEqual((rest['id'], rest['reason']), (deeper['id'] + '#cut', 'cut'))
        self.assertEqual(result['totals']['start'], {'files': 2, 'bytes': 32768, 'complete': True})

    def test_c3_a_ceiling_of_zero_turns_the_project_files_off(self):
        self.config('project_doc_max_bytes = 0\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual(result['start'], [])
        self.assertEqual(self.reasons(result), {'AGENTS.md': 'disabled', 'a/AGENTS.md': 'disabled'})
        self.assertEqual(result['budget'], {'by': 'bytes', 'limit': 0, 'measured': True})

    def test_c3_a_ceiling_the_root_fills_leaves_the_next_file_out(self):
        self.config('project_doc_max_bytes = 20480\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertNotIn('cut', result['start'][0])
        self.assertEqual(self.reasons(result), {'a/AGENTS.md': 'budget'})
        self.assertEqual(result['budget']['limit'], 20480)

    def test_under_the_ceiling_nothing_is_cut(self):
        self.write(self.repo / 'a/AGENTS.md', 'a' * (12 * KIB))
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual([('cut' in entry) for entry in result['start']], [False, False])
        self.assertEqual(result['never'], [])

    def test_a_configuration_that_was_not_understood_leaves_the_ceiling_unmeasured(self):
        self.config('project_doc_max_bytes = [\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md', 'a/AGENTS.md'])
        self.assertFalse(result['budget']['measured'])
        self.assertFalse(result['totals']['start']['complete'])
        self.assertIn('codex-config-unparsed', self.codes(result['unknown']))


class TrustC4(CodexTree):
    def setUp(self):
        super().setUp()
        self.write(self.repo / 'AGENTS.md', 'AG\n')
        self.write(self.repo / '.codex/config.toml', 'developer_instructions = "DEV"\n')
        self.write(self.repo / '.codex/hooks.json', '{}')
        self.write(self.repo / '.codex/agents/helper.toml', 'name = "helper"\n')
        self.write(self.repo / '.agents/skills/s1/SKILL.md', '---\nname: s1\ndescription: One\n---\nbody\n')

    def project(self, result):
        return {name: (section, entry.get('reason')) for section in ('description', 'config', 'never')
                for name, entry in zip(self.names(result[section], self.repo), result[section]) if name.startswith('.codex/')}

    def test_c4a_without_a_decision_agents_md_comes_in_and_the_project_configuration_does_not(self):
        self.config()
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(self.project(result), {'.codex/config.toml': ('never', 'undecided'), '.codex/hooks.json': ('never', 'undecided'),
                                                '.codex/agents/helper.toml': ('never', 'undecided')})
        self.assertEqual(result['start'][0]['conditions'], [{'code': 'one-per-folder', 'state': 'met'}, {'code': 'not-untrusted', 'state': 'met'}])
        user = self.by_path(result, self.codex / 'config.toml')['config']
        self.assertEqual(user['facts']['trust'], 'undecided')

    def test_c4b_trusted_both_come_in(self):
        self.trust('trusted')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(self.project(result), {'.codex/config.toml': ('config', None), '.codex/hooks.json': ('config', None),
                                                '.codex/agents/helper.toml': ('description', None)})
        config = self.by_path(result, self.repo / '.codex/config.toml')['config']
        self.assertEqual((config['rule'], config['facts']), ('project-config', {'developer_instructions': True}))
        user = self.by_path(result, self.codex / 'config.toml')['config']
        self.assertEqual((user['origin'], user['facts']['trust']), ('user', 'trusted'))
        self.assertNotIn(str(self.repo), repr(user['facts']))

    def test_c4c_untrusted_neither_comes_in_and_the_skills_stay(self):
        self.trust('untrusted')
        result = self.resolve(self.repo)
        self.assertEqual(result['start'], [])
        self.assertEqual(self.reasons(result)['AGENTS.md'], 'untrusted')
        self.assertEqual(set(self.project(result).values()), {('never', 'untrusted')})
        self.assertEqual(self.names(result['description'], self.repo), ['.agents/skills/s1/SKILL.md'])

    def test_a_decision_on_the_repository_root_reaches_the_folder_below_as_inferred(self):
        self.folder(self.repo / 'a')
        self.trust('trusted')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual({entry['grade'] for entry in result['config'] if entry['origin'] == 'project'}, {'inferred'})
        self.assertEqual(result['start'][0]['grade'], 'inferred')

    def test_without_the_users_folder_the_trust_is_no_decision_and_a_scan_that_did_not_look_counts_the_default(self):
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(result['start'][0]['conditions'][1], {'code': 'not-untrusted', 'state': 'met'})
        model = self.model(self.repo)
        for key in ('bases', 'memory', 'managed', 'aboveUnread', 'unknown', 'repository'):
            del model['stats']['conventions']['facts'][key]
        result = self.resolve(self.repo, model=model)
        self.assertEqual(self.started(result), ['AGENTS.md'])
        self.assertEqual(result['start'][0]['conditions'][1], {'code': 'not-untrusted', 'state': 'met'})
        self.assertIn('user-settings-default', [item['code'] for item in result['unknown']])


class GlobalC5(CodexTree):
    def test_c5a_the_global_file_comes_first(self):
        self.write(self.codex / 'AGENTS.md', 'GLOBAL\n')
        self.write(self.repo / 'AGENTS.md', 'ROOT\n')
        result = self.resolve(self.repo)
        self.assertEqual([(entry['rule'], entry['origin'], entry['order']) for entry in result['start']],
                         [('global-instructions', 'user', 1), ('project-instructions', 'project', 2)])

    def test_c5b_the_global_override_takes_the_place_of_the_global_file(self):
        self.write(self.codex / 'AGENTS.override.md', 'OV\n')
        self.write(self.codex / 'AGENTS.md', 'GLOBAL\n')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result, self.codex), ['AGENTS.override.md'])
        self.assertEqual(self.reasons(result, self.codex), {'AGENTS.md': 'masked'})

    def test_c5c_an_empty_global_override_falls_back_to_the_global_file(self):
        self.write(self.codex / 'AGENTS.override.md', '')
        self.write(self.codex / 'AGENTS.md', 'GLOBAL\n')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result, self.codex), ['AGENTS.md'])
        self.assertEqual(result['never'], [])

    def test_c5c_a_global_override_of_blank_lines_falls_back_too(self):
        self.write(self.codex / 'AGENTS.override.md', '\n  \n')
        self.write(self.codex / 'AGENTS.md', 'GLOBAL\n')
        result = self.resolve(self.repo)
        self.assertEqual(self.started(result, self.codex), ['AGENTS.md'])
        self.assertEqual(self.reasons(result, self.codex), {})

    def test_c5_the_global_file_is_outside_the_ceiling(self):
        self.write(self.codex / 'AGENTS.md', 'g' * (10 * KIB))
        self.write(self.repo / 'AGENTS.md', 'r' * (20 * KIB))
        self.write(self.repo / 'a/AGENTS.md', 'a' * (20 * KIB))
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual([entry.get('cut', {}).get('keptBytes') for entry in result['start']], [None, None, 12288])
        self.assertEqual(result['totals']['start'], {'files': 3, 'bytes': 10240 + 32768, 'complete': True})
        self.config('project_doc_max_bytes = 0\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual([entry['rule'] for entry in result['start']], ['global-instructions'])

    def test_c5_the_home_folder_is_never_the_repository(self):
        self.folder(self.home, git=True)
        top = self.work / 'plain'
        self.write(self.work / 'AGENTS.md', 'ABOVE\n')
        self.write(top / 'AGENTS.md', 'CWD\n')
        result = self.resolve(top)
        self.assertEqual(self.started(result, self.work), ['plain/AGENTS.md'])
        self.assertIsNone(result['repository'])
        self.assertEqual(self.codes(result['unknown']), ['home-repository'])


class MemoryC6(CodexTree):
    def setUp(self):
        super().setUp()
        self.write(self.codex / 'memories/memory_summary.md', 'SUMMARY\n')
        self.write(self.codex / 'memories/MEMORY.md', 'INDEX\n')
        self.write(self.repo / 'AGENTS.md', 'ROOT\n')

    def test_c6_turned_on_the_summary_is_a_developer_layer_and_the_index_waits(self):
        self.config('[features]\nmemories = true\n')
        result = self.resolve(self.repo)
        summary, root = result['start']
        self.assertEqual((summary['rule'], summary['layer'], summary['grade'], summary['kind'], summary['origin']),
                         ('memory-summary', 'developer', 'inferred', 'memory', 'user'))
        self.assertNotIn('order', summary)
        self.assertEqual(root['order'], 1)
        index, = result['demand']
        self.assertEqual((index['rule'], index['trigger'], index['grade']), ('memory-index', {'kind': 'model-decision'}, 'inferred'))
        self.assertTrue(result['totals']['start']['complete'])

    def test_c6_without_the_feature_neither_comes_in(self):
        self.config()
        result = self.resolve(self.repo)
        self.assertEqual([entry['rule'] for entry in result['start']], ['project-instructions'])
        self.assertEqual({entry['rule']: entry['reason'] for entry in result['never']}, {'memory-summary': 'disabled', 'memory-index': 'disabled'})

    def test_c6_use_memories_off_turns_it_off(self):
        self.config('[features]\nmemories = true\n[memories]\nuse_memories = false\n')
        self.assertEqual({entry['reason'] for entry in self.resolve(self.repo)['never']}, {'disabled'})

    def test_a_summary_longer_than_its_limit_may_be_cut(self):
        self.config('[features]\nmemories = true\n')
        self.write(self.codex / 'memories/memory_summary.md', 'word ' * 4000)
        self.assertFalse(self.resolve(self.repo)['totals']['start']['complete'])


class SkillsC7(CodexTree):
    SKILL = '---\nname: {0}\ndescription: Skill {0}\n---\nBODY\n'

    def setUp(self):
        super().setUp()
        self.write(self.repo / '.agents/skills/s1/SKILL.md', self.SKILL.format('s1'))
        self.write(self.repo / '.codex/skills/s2/SKILL.md', self.SKILL.format('s2'))
        self.write(self.repo / 'a/.agents/skills/s3/SKILL.md', self.SKILL.format('s3'))
        self.write(self.home / '.agents/skills/s4/SKILL.md', self.SKILL.format('s4'))
        self.write(self.codex / 'skills/s5/SKILL.md', self.SKILL.format('s5'))
        self.write(self.repo / '.agents/skills/s6/SKILL.md', '---\nname: s6\n---\nBODY\n')
        self.write(self.codex / 'skills/.system/imagegen/SKILL.md', self.SKILL.format('imagegen'))

    def catalog(self, result):
        return sorted(entry['path'].split('/skills/')[1].split('/')[0] for entry in result['description'])

    def test_c7_at_the_root_the_skill_of_the_folder_below_is_out(self):
        self.config()
        result = self.resolve(self.repo)
        self.assertEqual(self.catalog(result), ['s1', 's2', 's4', 's5'])
        self.assertEqual({entry['rule'] for entry in result['description']}, {'skills', 'project-codex-skills', 'user-skills', 'legacy-user-skills'})
        self.assertEqual({(entry['kind'], entry['body']['trigger']) for entry in result['description']}, {('skill', 'invoke')})
        self.assertEqual(self.reasons(result), {'.agents/skills/s6/SKILL.md': 'no-description', 'a/.agents/skills/s3/SKILL.md': 'below-cwd'})
        listed = {entry['path'] for section in ('start', 'description', 'demand', 'config', 'never') for entry in result[section]}
        self.assertNotIn(str(self.codex / 'skills/.system/imagegen/SKILL.md'), listed)
        self.assertIn('codex-system-skills', self.codes(result['notes']))

    def test_c7_from_the_folder_below_all_five(self):
        self.config()
        self.assertEqual(self.catalog(self.resolve(self.repo / 'a', self.repo)), ['s1', 's2', 's3', 's4', 's5'])

    def test_c7_the_trust_does_not_filter_the_skills(self):
        for level in ('trusted', 'untrusted'):
            self.trust(level)
            self.assertEqual(self.catalog(self.resolve(self.repo)), ['s1', 's2', 's4', 's5'], level)


class OrderC8(CodexTree):
    def test_c8_the_layers_and_the_order_of_the_user_message(self):
        self.write(self.codex / 'config.toml', f'developer_instructions = "DEV-USER"\n[features]\nmemories = true\n'
                                               f'[projects."{self.repo}"]\ntrust_level = "trusted"\n')
        self.write(self.codex / 'AGENTS.md', 'GLOBAL\n')
        self.write(self.codex / 'memories/memory_summary.md', 'SUMMARY\n')
        self.write(self.repo / 'AGENTS.md', 'ROOT\n')
        self.write(self.repo / 'a/AGENTS.md', 'A\n')
        self.write(self.repo / '.codex/config.toml', 'developer_instructions = "DEV-PROJ"\n')
        self.write(self.repo / 'a/.agents/skills/s/SKILL.md', '---\nname: s\ndescription: SKDESC\n---\n')
        result = self.resolve(self.repo / 'a', self.repo)
        self.assertEqual([(entry.get('layer'), entry.get('order'), entry['rule']) for entry in result['start']],
                         [('developer', None, 'memory-summary'), (None, 1, 'global-instructions'), (None, 2, 'project-instructions'),
                          (None, 3, 'project-instructions')])
        self.assertEqual(self.started(result, self.home)[1:], ['.codex/AGENTS.md', 'w/repo/AGENTS.md', 'w/repo/a/AGENTS.md'])
        facts = {entry['origin']: entry['facts'] for entry in result['config'] if entry['kind'] == 'settings'}
        self.assertEqual(facts['project'], {'developer_instructions': True})
        self.assertEqual((facts['user']['developer_instructions'], facts['user']['features.memories'], facts['user']['trust']), (True, True, 'trusted'))
        self.assertEqual(self.names(result['description'], self.repo), ['a/.agents/skills/s/SKILL.md'])
        self.assertEqual(self.codes(result['notes']), ['codex-overrides', 'codex-system-skills'])
        self.assertNotIn('DEV-USER', repr(result))


class System(CodexTree):
    def test_the_system_folder_gives_presence_and_size_only_and_may_set_what_the_user_does_not(self):
        self.write(self.managed['codex-managed'] / 'config.toml', 'project_doc_max_bytes = 10\n')
        self.write(self.managed['codex-managed'] / 'skills/adm/SKILL.md', '---\nname: adm\ndescription: A\n---\n')
        self.write(self.repo / 'AGENTS.md', 'ROOT\n')
        self.config()
        result = self.resolve(self.repo)
        managed = self.by_path(result, self.managed['codex-managed'] / 'config.toml')['config']
        self.assertEqual((managed['origin'], managed['node'], managed['bytes'], managed.get('facts')), ('managed', None, 27, None))
        self.assertEqual(result['budget'], {'by': 'bytes', 'limit': 32768, 'measured': False})
        self.assertFalse(result['totals']['start']['complete'])
        skill = self.by_path(result, self.managed['codex-managed'] / 'skills/adm/SKILL.md')['description']
        self.assertEqual(skill['conditions'], [unsure('has-description')])
        self.assertFalse(result['totals']['description']['complete'])
