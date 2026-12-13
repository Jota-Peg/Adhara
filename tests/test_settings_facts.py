import builtins
import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from server import external, protected  # noqa: E402

CANARY = 'CANARY-7f3a91'


class SettingsTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='aae-settings-')
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name).resolve()
        self.path = self.base / 'settings.json'

    def facts(self, value):
        self.path.write_text(value if isinstance(value, str) else json.dumps(value))
        return external.settings_facts(str(self.path))

    def test_the_allowed_keys_give_their_facts(self):
        result = self.facts({
            'outputStyle': 'Explanatory', 'autoMemoryEnabled': False, 'autoMemoryDirectory': '~/notes/memory',
            'claudeMdExcludes': ['**/vendor/CLAUDE.md', 3, 'x' * 400], 'permissions': {'allow': ['Bash(ls)', 'Read'], 'deny': [],
                                                                                        'defaultMode': 'plan', 'additionalDirectories': ['/srv']},
            'enabledPlugins': {'review@market': True, 'off@market': False, 'odd@market': 'yes'},
            'pluginConfigs': {'cc-plugin-agents-md@builtin': {'options': {'instructionFiles': 'AGENTS.md,TEAM.md'}}},
            'hooks': {'PreToolUse': [{'matcher': 'Bash', 'hooks': [{'type': 'command', 'command': 'python3 ~/.claude/hooks/guard.py'}]}],
                      'Stop': [{'hooks': [{'type': 'command', 'command': './notify.sh'}, {'type': 'prompt', 'prompt': 'Check it.'}]}]},
            'model': 'opus', 'statusLine': {'type': 'command', 'command': 'status.sh'}})
        self.assertEqual(result, {'state': 'read', 'facts': {
            'hooks': [{'event': 'PreToolUse', 'matcher': 'Bash', 'type': 'command', 'program': 'python3', 'script': '~/.claude/hooks/guard.py'},
                      {'event': 'Stop', 'matcher': None, 'type': 'command', 'program': './notify.sh', 'script': None},
                      {'event': 'Stop', 'matcher': None, 'type': 'prompt', 'program': None, 'script': None}],
            'outputStyle': 'Explanatory', 'autoMemoryEnabled': False, 'autoMemoryDirectory': '~/notes/memory',
            'claudeMdExcludes': ['**/vendor/CLAUDE.md'], 'permissions': {'allow': 2, 'deny': 0, 'defaultMode': 'plan'},
            'enabledPlugins': ['review@market'], 'instructionFiles': 'AGENTS.md,TEAM.md'}})
        self.assertEqual(self.facts({}), {'state': 'read', 'facts': {}})

    def test_a_key_of_another_type_is_left_out(self):
        result = self.facts({'outputStyle': 3, 'autoMemoryEnabled': 'false', 'autoMemoryDirectory': ['x'], 'claudeMdExcludes': 'x',
                             'permissions': ['allow'], 'enabledPlugins': ['a'], 'pluginConfigs': {'cc-plugin-agents-md@builtin': 'x'},
                             'hooks': ['x', {'Stop': 1}]})
        self.assertEqual(result, {'state': 'read', 'facts': {}})
        result = self.facts({'hooks': {'Stop': [1, {'hooks': 'x'}, {'hooks': [3, {'type': 'command', 'command': 5}]}]}})
        self.assertEqual(result['facts']['hooks'], [{'event': 'Stop', 'matcher': None, 'type': 'command', 'program': None, 'script': None}])

    def test_no_value_of_env_header_url_or_argument_is_kept(self):
        settings = {
            'env': {'ANTHROPIC_API_KEY': CANARY, 'CLAUDE_CONFIG_DIR': f'/{CANARY}'}, 'apiKeyHelper': f'echo {CANARY}',
            'awsAuthRefresh': CANARY, 'statusLine': {'type': 'command', 'command': CANARY}, 'otelHeadersHelper': CANARY,
            'hooks': {'PostToolUse': [{'matcher': 'Write', 'hooks': [
                {'type': 'command', 'command': f'TOKEN={CANARY} curl -H "Authorization: Bearer {CANARY}" https://hooks.test/?t={CANARY}'},
                {'type': 'command', 'command': f'/usr/bin/env API_KEY={CANARY} node hooks/run.js --key {CANARY}'},
                {'type': 'command', 'command': f'bash -c "curl https://hooks.test/{CANARY}"'},
                {'type': 'command', 'command': f'https://hooks.test/?token={CANARY}'},
                {'type': 'command', 'command': f'python3 -m tool {CANARY}.py'},
                {'type': 'command', 'command': f'sh ./x.sh && curl https://hooks.test/{CANARY}'},
                {'type': 'command', 'command': f'echo "{CANARY}'},
                {'type': 'http', 'url': f'https://hooks.test/{CANARY}', 'headers': {'Authorization': CANARY}},
            ]}]},
            'mcpServers': {'x': {'command': CANARY, 'env': {'K': CANARY}}}, 'permissions': {'allow': [f'Bash(curl {CANARY})']}}
        result = self.facts(settings)
        self.assertNotIn(CANARY, json.dumps(result))
        self.assertEqual([(hook['type'], hook['program'], hook['script']) for hook in result['facts']['hooks']],
                         [('command', 'curl', None), ('command', 'node', 'hooks/run.js'), ('command', 'bash', None), ('command', None, None),
                          ('command', 'python3', None), ('command', 'sh', './x.sh'), ('command', None, None), ('http', None, None)])
        self.assertEqual(result['facts']['permissions'], {'allow': 1})

    def test_a_long_or_odd_value_is_left_out_and_the_hooks_stop_at_their_limit(self):
        result = self.facts({'outputStyle': 'x' * (external.MAX_TEXT + 1), 'autoMemoryDirectory': '/' + 'a' * external.MAX_PATH,
                             'hooks': {'Stop': [{'matcher': 'm' * 400, 'hooks': [{'type': 'command', 'command': 'p' * 400}]}]}})
        self.assertEqual(result['facts'], {'hooks': [{'event': 'Stop', 'matcher': None, 'type': 'command', 'program': None, 'script': None}]})
        many = {'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': f'./h{index}.sh'} for index in range(external.MAX_ITEMS + 5)]}]}}
        result = self.facts(many)
        self.assertEqual((len(result['facts']['hooks']), result['facts']['hooksCut']), (external.MAX_ITEMS, True))
        many = {'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': f'./h{index}.sh'} for index in range(100000)]}]}}
        self.assertEqual(self.facts(many), {'state': 'too-large', 'facts': {}})

    def test_a_file_too_large_broken_or_not_regular_gives_no_facts(self):
        self.assertEqual(self.facts('{"outputStyle": "x", "pad": "' + 'x' * external.SETTINGS_BYTES + '"}'), {'state': 'too-large', 'facts': {}})
        for text in ('{"outputStyle": ', '[1, 2]', '"x"', '﻿{}', '[' * 100000 + ']' * 100000):
            with self.subTest(text=text[:20]):
                self.assertEqual(self.facts(text), {'state': 'unparsed', 'facts': {}})
        self.path.write_bytes(b'{"outputStyle": "\xff"}')
        self.assertEqual(external.settings_facts(str(self.path)), {'state': 'unparsed', 'facts': {}})
        target = self.base / 'target.json'
        target.write_text(json.dumps({'outputStyle': 'x'}))
        self.path.unlink()
        self.path.symlink_to(target)
        self.assertEqual(external.settings_facts(str(self.path)), {'state': 'unreadable', 'facts': {}})
        self.path.unlink()
        os.mkfifo(self.path)
        self.assertEqual(external.settings_facts(str(self.path)), {'state': 'unreadable', 'facts': {}})
        self.path.unlink()
        self.path.mkdir()
        self.assertEqual(external.settings_facts(str(self.path)), {'state': 'unreadable', 'facts': {}})


class OtherFilesTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='aae-settings-')
        self.addCleanup(folder.cleanup)
        self.base = Path(folder.name).resolve()
        self.home = self.base / 'home'
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        for patcher in (mock.patch.dict(os.environ, environment, clear=True), mock.patch.object(external, 'CEILING', str(self.base)),
                        mock.patch.object(external, 'MANAGED_PATHS', {name: str(self.base / 'etc' / name) for name in external.MANAGED_PATHS})):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.project = self.home / 'proj'
        self.project.mkdir(parents=True)

    def write(self, relative, text):
        path = self.base / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    @unittest.skipUnless(os.path.isdir('/proc/self/fd'), 'the spy names a descriptor by /proc')
    def test_the_managed_files_and_the_json_of_other_harnesses_are_only_present_but_the_mcp_and_hooks_files_give_names(self):
        servers = {'srv': {'command': 'npx', 'args': ['--token', CANARY], 'env': {'TOKEN': CANARY}, 'headers': {'Authorization': CANARY},
                           'url': f'https://{CANARY}.example'}}
        secret = json.dumps({'hooks': {'Stop': [{'hooks': [{'type': 'command', 'command': f'./{CANARY}.sh'}]}]}, 'env': {'K': CANARY},
                             'mcpServers': servers})
        others = [self.write(relative, secret) for relative in (
            'etc/claude-managed/managed-settings.json', 'etc/claude-managed/managed-settings.d/10-team.json', 'etc/claude-managed/managed-mcp.json',
            'etc/codex-managed/config.toml', 'etc/codex-managed/requirements.toml', 'home/.cursor/mcp.json', 'home/.cursor/hooks.json',
            'home/.cursor/permissions.json', 'home/.codex/hooks.json', 'home/.gemini/config/hooks.json', 'home/.gemini/config/mcp_config.json',
            'home/.gemini/antigravity-cli/settings.json')]
        settings = self.write('home/.claude/settings.json', json.dumps({'outputStyle': 'Concise'}))
        opened = []
        real_open, real_os_open = builtins.open, os.open

        def spy_open(file, *args, **kwargs):
            opened.append(os.fspath(file) if not isinstance(file, int) else file)
            return real_open(file, *args, **kwargs)

        def spy_os_open(path, flags, *args, dir_fd=None, **kwargs):
            if not flags & os.O_DIRECTORY:
                folder = os.readlink(f'/proc/self/fd/{dir_fd}') if dir_fd is not None else ''
                opened.append(os.path.join(folder, os.fspath(path)))
            return real_os_open(path, flags, *args, dir_fd=dir_fd, **kwargs)
        with mock.patch.object(builtins, 'open', spy_open), mock.patch.object(os, 'open', spy_os_open):
            result = external.collect([str(self.project)])
        read = [str(settings), *(str(self.base / relative) for relative in ('home/.cursor/mcp.json', 'home/.cursor/hooks.json',
                                                                              'home/.gemini/config/mcp_config.json'))]
        self.assertEqual(opened, read)
        self.assertEqual(list(result['facts']), read)
        self.assertEqual([result['facts'][path]['facts'] for path in read[1:]], [{'mcp_servers': ['srv']}, {}, {'mcp_servers': ['srv']}])
        self.assertNotIn(CANARY, json.dumps(result))
        sizes = {item['path']: item['size'] for entry in result['lists'] for item in entry['files']}
        present = [path for path in others if str(path) in sizes]
        self.assertEqual(present, others)
        for path in present:
            self.assertEqual(sizes[str(path)], len(secret))

    def test_the_memory_folder_of_the_settings_is_read_from_the_user_file_only(self):
        notes = self.home / 'notes'
        (notes / 'x').mkdir(parents=True)
        self.write('home/notes/MEMORY.md', '# Notes\n')
        self.write('etc/claude-managed/managed-settings.json', json.dumps({'autoMemoryDirectory': str(notes / 'x')}))
        self.write('home/.claude/settings.json', json.dumps({'autoMemoryDirectory': '~/notes'}))
        memory = [entry for entry in external.collect([str(self.project)])['lists'] if entry['role'] == 'memory']
        self.assertEqual([(entry['base'], entry['via'], [item['relative'] for item in entry['files']]) for entry in memory],
                         [(str(notes), 'setting', ['MEMORY.md'])])


if __name__ == '__main__':
    unittest.main()
