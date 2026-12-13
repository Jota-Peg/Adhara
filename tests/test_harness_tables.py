import copy
from pathlib import Path
import re
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from server import harness
from server.scope import _pattern, pattern_regex

RULE_KEYS = {'id', 'patterns', 'anchor', 'load', 'order', 'layer', 'limit', 'condition', 'trigger', 'reason', 'unknown', 'reach', 'read',
             'evidence', 'source', 'grade', 'from'}
CHAINS = ('disk-cwd', 'repo-cwd')
RUN = re.compile(r'test:(claude-code|codex):[TC]\d')
GLOB = re.compile(r'[*?\[]')
PRIVATE = {
    'claude': ('.claude.json', '.credentials.json', 'history.jsonl', 'x.jsonl', 'rules/x.jsonl', 'agent-memory/a/x.jsonl', 'projects/',
               'plugins/', 'todos/', 'shell-snapshots/', 'file-history/', 'sessions/'),
    'codex': ('.claude.json', 'auth.json', 'history.jsonl', 'x.jsonl', 'sessions/', 'log/', 'memories/rollout_summaries/'),
    'gemini': ('.claude.json', 'oauth_creds.json', 'google_accounts.json', 'x.jsonl', 'antigravity/', 'antigravity-ide/', 'antigravity-cli/', 'tmp/'),
    'agents': ('.claude.json', 'x.jsonl'),
    'cursor': ('.claude.json', 'x.jsonl'),
}
READ_IN_PRIVATE = ('antigravity-cli/settings.json', 'antigravity-cli/skills/')


def rules():
    return [(name, rule) for name, table in harness.TABLES.items() for rule in table['rules']]


def external(anchor):
    return anchor == 'memory' or anchor.startswith(('user:', 'managed:'))


def matches(pattern, relative):
    return re.fullmatch(pattern_regex(pattern), '/' + relative) is not None


class TableTests(unittest.TestCase):
    def test_every_table_has_a_version_a_label_its_detection_and_unique_rules(self):
        self.assertEqual(harness.HARNESSES, ('agents-md', 'claude-code', 'claude-plugin', 'codex', 'cursor', 'antigravity'))
        for name, table in harness.TABLES.items():
            with self.subTest(table=name):
                self.assertEqual(set(table), {'version', 'label', 'tested', 'detect', 'notes', 'rules'})
                self.assertEqual(len(table['notes']), len(set(table['notes'])))
                self.assertLessEqual(set(table['notes']), set(harness.NOTES))
                self.assertIs(type(table['version']), int)
                self.assertTrue(table['label'].strip())
                self.assertIn(table['detect']['at'], {'root', 'folder'})
                self.assertTrue(table['detect']['any'])
                for path in table['detect']['any']:
                    _pattern(path, 'detect')
                    self.assertIsNone(GLOB.search(path), path)
                ids = [rule['id'] for rule in table['rules']]
                self.assertEqual(len(ids), len(set(ids)), ids)
                ran = any(RUN.fullmatch(item) for rule in table['rules'] for item in rule['evidence'])
                self.assertEqual(table['tested'] is not None, ran)
        self.assertEqual({name: (table['detect']['at'], table['detect']['any']) for name, table in harness.TABLES.items()}, {
            'agents-md': ('root', ('AGENTS.md',)),
            'claude-code': ('root', ('CLAUDE.md', 'CLAUDE.local.md', '.claude/')),
            'claude-plugin': ('folder', ('.claude-plugin/plugin.json',)),
            'codex': ('root', ('.codex/', 'AGENTS.override.md')),
            'cursor': ('root', ('.cursor/', '.cursorrules')),
            'antigravity': ('root', ('GEMINI.md', '.agents/GEMINI.md', '.agents/rules/', '.agent/rules/', '.agent/skills/', '_agents/rules/',
                                     '_agents/skills/', '_agent/rules/', '_agent/skills/'))})
        self.assertEqual(sorted(code for table in harness.TABLES.values() for code in table['notes']), sorted(harness.NOTES))

    def test_every_rule_has_evidence_a_grade_and_the_source_of_its_evidence(self):
        for value in harness.SOURCES.values():
            self.assertRegex(value, r'^https://\S+$')
        for name, rule in rules():
            with self.subTest(table=name, rule=rule['id']):
                self.assertEqual(set(rule), RULE_KEYS)
                self.assertIs(type(rule['evidence']), tuple)
                self.assertTrue(rule['evidence'])
                runs = [item for item in rule['evidence'] if RUN.fullmatch(item)]
                rows = [item for item in rule['evidence'] if item not in runs]
                self.assertEqual([item for item in rows if item not in harness.SOURCES], [])
                self.assertEqual({item.split(':')[1] for item in runs} - {name}, set())
                self.assertTrue(rows, 'every rule cites the documentation or the code as well')
                self.assertIn(rule['grade'], harness.GRADES)
                if rule['grade'] == 'observed':
                    self.assertTrue(runs, 'observed needs a run')
                    self.assertEqual(rule['source'], runs[0])
                else:
                    self.assertEqual(rule['source'], harness.SOURCES[rows[0]])
                    self.assertTrue(rule['source'].startswith('https://'))
        self.assertEqual(set(harness.SOURCES) - {item for _, rule in rules() for item in rule['evidence']}, set(), 'a row no rule cites')

    def test_anchors_loads_conditions_and_limits_come_from_the_vocabulary(self):
        anchors = {*harness.ANCHORS, *(f'user:{base}' for base in harness.USER_BASES), *(f'managed:{base}' for base in harness.MANAGED_BASES)}
        used, used_unknowns = set(), set()
        for name, rule in rules():
            with self.subTest(table=name, rule=rule['id']):
                self.assertIn(rule['anchor'], anchors)
                self.assertEqual(rule['anchor'] == 'plugin', name == 'claude-plugin')
                self.assertIn(rule['load'], harness.LOADS)
                self.assertIs(type(rule['patterns']), tuple)
                self.assertTrue(rule['patterns'])
                for pattern in rule['patterns']:
                    _pattern(pattern, 'rule')
                    self.assertFalse(pattern.endswith('/'), pattern)
                self.assertEqual(rule['trigger'] is not None, rule['load'] == 'demand')
                if rule['trigger'] is not None:
                    self.assertIn(rule['trigger'], harness.TRIGGERS)
                self.assertEqual(rule['reason'] is not None, rule['load'] == 'never')
                if rule['reason'] is not None:
                    self.assertIn(rule['reason'], harness.REASONS)
                order = rule['order']
                if rule['load'] != 'start':
                    self.assertIsNone(order)
                    self.assertIsNone(rule['layer'])
                elif rule['layer'] is not None:
                    self.assertIn(rule['layer'], harness.LAYERS)
                    self.assertIsNone(order, 'a layer of its own is not numbered with the messages')
                elif order is not None:
                    self.assertTrue(type(order) is int or type(order) is tuple and len(order) == 2 and all(type(item) is int for item in order), order)
                    if type(order) is tuple:
                        self.assertIn(rule['anchor'], CHAINS)
                if rule['load'] == 'unknown':
                    self.assertIsNotNone(rule['unknown'], 'a file whose load no source gives is reported under a code')
                if rule['unknown'] is not None:
                    self.assertIn(rule['unknown'], harness.UNKNOWNS)
                    used_unknowns.add(rule['unknown'])
                self.assertIn(rule['read'], harness.READS)
                self.assertEqual(rule['read'] == 'presence', rule['anchor'].startswith('managed:'))
                self.assertIs(type(rule['condition']), tuple)
                self.assertEqual([code for code in rule['condition'] if code not in harness.CONDITIONS], [])
                used.update(rule['condition'])
                self.assertIs(type(rule['limit']), tuple)
                for limit in rule['limit']:
                    self.assertEqual(set(limit), {'unit', 'value', 'scope', 'effect', 'grade'})
                    self.assertIn(limit['unit'], harness.LIMIT_UNITS)
                    self.assertIn(limit['scope'], harness.LIMIT_SCOPES)
                    self.assertIn(limit['effect'], harness.LIMIT_EFFECTS)
                    self.assertIn(limit['grade'], harness.GRADES)
                    self.assertGreater(limit['value'], 0)
                    self.assertEqual(limit['unit'] == 'window', limit['value'] < 1)
                self.assertIs(type(rule['reach']), bool)
                if rule['load'] in {'never', 'unknown'}:
                    self.assertEqual(rule['reach'], rule['reason'] == 'below-cwd')
        self.assertEqual(used, set(harness.CONDITIONS), 'a condition nobody uses leaves the vocabulary')
        self.assertEqual(used_unknowns, set(harness.UNKNOWNS) - {'user-settings-default', 'hook-output', 'import-excluded'})
        self.assertLessEqual(harness.UNSEEN_CONDITIONS, set(harness.CONDITIONS))
        self.assertEqual([rule['id'] for name, rule in rules() if not rule['reach'] and rule['load'] not in {'never', 'unknown'}], ['memory-topics'])

    def test_claude_code_starts_with_the_system_and_the_user_then_goes_folder_by_folder(self):
        rules = [rule for rule in harness.TABLES['claude-code']['rules'] if rule['load'] == 'start']
        numbered = sorted((rule for rule in rules if rule['order'] is not None),
                          key=lambda rule: rule['order'] if type(rule['order']) is tuple else (rule['order'], 0))
        self.assertEqual([rule['id'] for rule in numbered],
                         ['managed-memory', 'user-memory', 'user-rules', 'memory', 'rules', 'local-memory', 'agents-md', 'auto-memory'])
        self.assertEqual({rule['order'] for rule in numbered if type(rule['order']) is tuple}, {(40, 1), (40, 2), (40, 3), (40, 4)})
        self.assertEqual({rule['id']: rule['layer'] for rule in rules if rule['order'] is None},
                         {'output-style': 'system', 'user-output-style': 'system', 'managed-output-style': 'system'})

    def test_a_group_of_steps_holds_only_steps_over_one_chain(self):
        for name, table in harness.TABLES.items():
            groups = {}
            for rule in table['rules']:
                if rule['order'] is not None:
                    group = rule['order'][0] if type(rule['order']) is tuple else rule['order']
                    groups.setdefault(group, []).append(rule)
            for group, members in groups.items():
                if any(type(rule['order']) is tuple for rule in members):
                    with self.subTest(table=name, group=group):
                        self.assertTrue(all(type(rule['order']) is tuple for rule in members))
                        self.assertEqual(len({rule['anchor'] for rule in members}), 1)
                        self.assertEqual(len({rule['order'] for rule in members}), len(members))

    def test_no_pattern_of_a_folder_outside_the_project_starts_with_a_wildcard(self):
        starts = sorted((name, rule['id'], pattern) for name, rule in rules() if external(rule['anchor'])
                        for pattern in rule['patterns'] if GLOB.search(pattern.split('/')[0]))
        self.assertEqual(starts, [('claude-code', 'memory-topics', '*.md')])

    def test_no_pattern_names_a_file_a_harness_keeps_private(self):
        for name, rule in rules():
            base = rule['anchor'].split(':', 1)[1] if rule['anchor'].startswith('user:') else None
            for pattern in rule['patterns'] if base else ():
                for private in PRIVATE[base]:
                    with self.subTest(table=name, rule=rule['id'], pattern=pattern, private=private):
                        if not private.endswith('/'):
                            self.assertFalse(matches(pattern, private))
                        elif pattern.startswith(private):
                            self.assertTrue(pattern in READ_IN_PRIVATE or pattern.startswith(READ_IN_PRIVATE[1]), pattern)

    def test_the_plugin_folders_name_rules_of_both_forms(self):
        for field, (rule, _, _, combine) in harness.PLUGIN_FOLDERS.items():
            self.assertIn(field, harness.PLUGIN_FIELDS)
            self.assertIn(rule, [item['id'] for item in harness.TABLES['claude-plugin']['rules']])
            self.assertIn(combine, {'add', 'replace'})

    def test_the_signature_changes_with_any_field_of_a_rule(self):
        before = harness.signature()
        self.assertRegex(before, '^[0-9a-f]{64}$')
        limit = {'unit': 'bytes', 'value': 1, 'scope': 'file', 'effect': 'cut', 'grade': 'documented'}
        changes = {'grade': 'inferred', 'source': 'https://example.com/other', 'limit': (limit,), 'condition': ('trusted',), 'order': 11,
                   'patterns': ('OTHER.md',), 'anchor': 'cwd', 'reach': False, 'layer': 'developer', 'unknown': 'codex-root-markers',
                   'read': 'presence', 'evidence': ('test:codex:C1',)}
        for key, value in changes.items():
            with self.subTest(key=key):
                tables = copy.deepcopy(harness.TABLES)
                rules = list(tables['codex']['rules'])
                rules[0] = {**rules[0], key: value}
                tables['codex']['rules'] = tuple(rules)
                with mock.patch.object(harness, 'TABLES', tables):
                    self.assertNotEqual(harness.signature(), before)
        with mock.patch.object(harness, 'TABLES', copy.deepcopy(harness.TABLES)):
            self.assertEqual(harness.signature(), before)
        folders = {**harness.PLUGIN_FOLDERS, 'skills': harness.PLUGIN_FOLDERS['skills'][:3] + ('replace',)}
        with mock.patch.object(harness, 'PLUGIN_FOLDERS', folders):
            self.assertNotEqual(harness.signature(), before)
        tables = copy.deepcopy(harness.TABLES)
        tables['agents-md']['version'] = 9
        with mock.patch.object(harness, 'TABLES', tables):
            self.assertNotEqual(harness.signature(), before)
        tables = copy.deepcopy(harness.TABLES)
        tables['codex']['notes'] = ()
        for name, value in (('TABLES', tables), ('UNSEEN_CONDITIONS', harness.UNSEEN_CONDITIONS - {'cli-only'}),
                            ('SETTINGS_OBSERVED_KEYS', ()), ('CODEX_CONFIG_LAYERS', {})):
            with self.subTest(name=name), mock.patch.object(harness, name, value):
                self.assertNotEqual(harness.signature(), before)


if __name__ == '__main__':
    unittest.main()
