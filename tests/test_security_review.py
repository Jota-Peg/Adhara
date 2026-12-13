import hashlib
import http.client
import io
import json
import os
from pathlib import Path
import re
import shutil
import socket
import subprocess
import sys
import textwrap
import threading
import time
import tracemalloc
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import context  # noqa: E402
import delta  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
import scanner  # noqa: E402
import scope  # noqa: E402
import workspace as workspace_module  # noqa: E402
import main as main_module  # noqa: E402
from main import make_handler  # noqa: E402
from workspace import Workspace  # noqa: E402
from tests.test_adversarial_external import Home, SECRET  # noqa: E402
from tests.test_api_context import Fixture as ServerFixture, TOKEN  # noqa: E402
from tests.test_external_paths import Spy, within  # noqa: E402

CATASTROPHIC = '((((((.*)*)*)*)*)*)*x'


def session_start(matcher):
    return json.dumps({'hooks': {'SessionStart': [{'matcher': matcher, 'hooks': [{'type': 'command', 'command': 'true'}]}]}})


class ReaderFindings(Home):
    def test_S1_a_session_start_matcher_of_a_project_is_answered_in_bounded_time(self):
        self.write(self.project / 'CLAUDE.md', '# Project\n')
        self.write(self.project / '.claude' / 'settings.json', session_start(CATASTROPHIC))
        program = textwrap.dedent(f'''
            import sys
            sys.path.insert(0, {str(REPO / 'server')!r})
            import external, harness, scanner
            external.CEILING = {str(self.base)!r}
            external.MANAGED_PATHS = {{name: {str(self.base / 'etc')!r} + '/' + name for name in external.MANAGED_PATHS}}
            model = scanner.scan([{str(self.project)!r}], external=True)
            harness.always_loaded(model)
            print('answered')
        ''')
        try:
            done = subprocess.run([sys.executable, '-I', '-c', program], env=self.subprocess_env(), capture_output=True, text=True, timeout=10)
        except subprocess.TimeoutExpired:
            self.fail('the start of a session was not answered in 10 s')
        self.assertEqual(done.stdout.strip(), 'answered', done.stderr)

    def test_S1_a_matcher_that_python_cannot_compile_stops_no_opening(self):
        self.write(self.project / 'CLAUDE.md', '# Project\n')
        self.write(self.project / '.claude' / 'settings.json', session_start('a{99999999999999999999}'))
        answer = context.resolve(self.scan(), 'claude-code', str(self.project))
        self.assertEqual(answer['harness'], 'claude-code')

    def test_S2_a_lone_surrogate_in_a_local_hook_command_stops_no_reading(self):
        self.write(self.project / '.claude' / 'settings.local.json',
                   '{"hooks": {"PreToolUse": [{"hooks": [{"type": "command", "command": "\\ud800"}]}]}}')
        model = self.scan()
        self.assertTrue(model['nodes'])
        found = [issue for issue in model['issues'] if issue['code'] == 'hook-local-only']
        self.assertEqual([issue['target'] for issue in found], ['\\ud800'])
        json.dumps(model, ensure_ascii=False).encode('utf-8')

    def test_S2_a_text_with_a_lone_surrogate_is_shown_with_its_escape_and_never_resolved_as_a_path(self):
        self.write(self.project / 'scripts' / 'h\\ud800.py', 'pass\n')
        self.write(self.project / 'scripts' / 'hud800.py', 'pass\n')
        self.write(self.project / '.claude' / 'settings.json',
                   '{"autoMemoryDirectory": "~/m\\udcff", "hooks": {"PreToolUse": [{"hooks": [{"type": "command", "command": "python3 scripts/h\\ud800.py"}]}]}}')
        model = self.scan()
        self.assertEqual([edge for edge in model['edges'] if edge['kind'] == 'hook'], [])
        self.assertEqual([(issue['code'], issue['target']) for issue in model['issues'] if issue.get('syntax') == 'hook'],
                         [('invalid-reference', 'python3 scripts/h\\ud800.py')])
        self.assertNotIn('autoMemoryDirectory', external.settings_text((self.project / '.claude' / 'settings.json').read_text())['facts'])
        self.assertFalse(scanner.utf8(scanner.printable_json('a\ud800')))
        self.assertTrue(scanner.utf8(scanner.printable_json('a\U0001f600')))
        self.write(self.project / '.claude-plugin' / 'plugin.json', '{"name": "p", "skills": ["./s\\udcff"]}')
        self.assertEqual([issue['target'] for issue in self.scan()['issues'] if issue['code'] == 'invalid-reference' and issue.get('syntax') != 'hook'],
                         ['./s\\udcff'])

    def test_S2_every_text_a_json_file_gives_the_model_is_valid_utf8(self):
        self.write(self.project / 'scripts' / 'h.py', 'pass\n')
        self.write(self.project / 'CLAUDE.md', '# Project\n')
        hooks = '{"hooks": {"%s": [{"matcher": "%s", "hooks": [{"type": "command", "command": "python3 scripts/h.py %s"}]}]}}'
        files = {
            '.claude/settings.json': hooks, '.claude/settings.local.json': hooks, 'hooks/hooks.json': hooks, '.codex/hooks.json': hooks,
            '.cursor/hooks.json': '{"version": 1, "hooks": {"%s": [{"command": "./h.sh %s", "matcher": "%s"}]}}',
            '.mcp.json': '{"mcpServers": {"%s": {"command": "%s", "args": ["%s"]}}}',
            '.claude-plugin/plugin.json': '{"name": "%s", "skills": ["./%s"], "hooks": "./%s"}',
        }
        for rel, template in files.items():
            for mark in ('\\ud800', '\\udcff', 'x\\ud800y', '\\ud83d\\ude00', '\\ud83d'):
                for place in range(3):
                    with self.subTest(file=rel, mark=mark, place=place):
                        values = ['SessionStart' if 'ooks' in rel else 'a'] * 3
                        values[place] = mark
                        target = self.write(self.project / rel, template % tuple(values))
                        state = self.base / f'state-{place}'
                        workspace = Workspace(state)
                        snapshot = workspace.open(str(self.project))
                        json.dumps(snapshot, ensure_ascii=False).encode('utf-8')
                        for name in context.HARNESSES:
                            json.dumps(workspace.context(name, str(self.project)), ensure_ascii=False).encode('utf-8')
                        self.assertEqual(workspace.refresh()['restoreErrors'], [])
                        self.assertEqual([root['path'] for root in Workspace(state).snapshot()['roots']], [str(self.project)])
                        shutil.rmtree(state)
                        target.unlink()
        self.assertEqual(scanner.printable_json(json.loads('{"\\ud83d\\ude00": ["\\ud83d\\ude00", "\\ud800"]}')), {'\U0001f600': ['\U0001f600', '\\ud800']})

    def test_S2_a_project_whose_scan_fails_is_left_out_and_the_server_starts_with_the_others(self):
        other = self.home / 'w' / 'other'
        self.write(other / 'AGENTS.md', '# Other\n')
        real, failing = workspace_module.scan, {str(other)}

        def scan(roots, **options):
            if failing & set(roots):
                try:
                    raise OverflowError('a defect of the reader')
                except OverflowError as exc:
                    raise scanner.ReaderError(exc) from exc
            return real(roots, **options)
        self.write(self.state / 'workspace.json', json.dumps({'roots': [str(other), str(self.project)], 'savedCases': [str(other), str(self.project)]}))
        with mock.patch.object(workspace_module, 'scan', scan), mock.patch('sys.stderr', new=io.StringIO()) as log:
            workspace = Workspace(self.state)
            snapshot = workspace.snapshot()
            self.assertEqual([root['path'] for root in snapshot['roots']], [str(self.project)])
            self.assertEqual([(case['path'], case['available']) for case in snapshot['savedCases']], [(str(other), True), (str(self.project), True)])
            self.assertEqual(snapshot['restoreErrors'], [f'The scan of {other} failed (OverflowError); the project was not opened.'])
            self.assertIn('internal-error: OverflowError in ', log.getvalue())
            self.assertNotIn(str(other), log.getvalue())
            with self.assertRaises(scanner.ReaderError):
                workspace.open(str(other))
            self.assertEqual([root['path'] for root in workspace.snapshot()['roots']], [str(self.project)])
            failing.clear()
            self.assertEqual([root['path'] for root in workspace.open(str(other))['roots']], [str(self.project), str(other)])
            failing.add(str(self.project))
            reread = workspace.refresh()
            self.assertEqual([root['path'] for root in reread['roots']], [str(other)])
            self.assertEqual(reread['restoreErrors'], [f'The scan of {self.project} failed (OverflowError); the project was not opened.'])
            failing.add(str(other))
            started = Workspace(self.state).snapshot()
            self.assertEqual(started['roots'], [])
            self.assertEqual(len(started['restoreErrors']), 1)
            self.assertEqual(len(Workspace(self.state).snapshot()['savedCases']), 2)
            failing.clear()
            workspace = Workspace(self.state)
            self.assertEqual([root['path'] for root in workspace.snapshot()['roots']], [str(other)])
            workspace.enable_editing(str(other))
            failing.add(str(self.project))
            forgotten = workspace.forget(str(self.project))
            self.assertEqual([case['path'] for case in forgotten['savedCases']], [str(other)])
            failing.clear()
            third = self.home / 'w' / 'third'
            self.write(third / 'AGENTS.md', '# Third\n')
            workspace.open(str(self.project))
            workspace.open(str(third))
            failing.add(str(self.project))
            closed = workspace.close(str(third))
            self.assertEqual([root['path'] for root in closed['roots']], [str(other)])
            self.assertEqual(len(closed['restoreErrors']), 1)

    def cut_scan(self, files, cap=50):
        for rel, text in files.items():
            self.write(self.project / rel, text)
        with mock.patch.object(scanner, 'MAX_EDGES', cap):
            return self.scan()

    def test_R2_no_form_of_reference_adds_a_node_or_an_observation_past_the_cap_of_relations(self):
        count = 400
        forms = {
            'links': {'docs/a.md': ''.join(f'[y](m{n}.md)\n' for n in range(count))},
            'one target': {'docs/a.md': '[y](m.md)\n' * count},
            'wikilinks': {'docs/a.md': ''.join(f'[[name{n}]]\n' for n in range(count))},
            'imports': {'CLAUDE.md': ''.join(f'@docs/m{n}.md\n' for n in range(count))},
            'hooks': {'.claude/settings.json': json.dumps({'hooks': {'PreToolUse': [{'hooks': [
                {'type': 'command', 'command': f'python3 scripts/h{n}.py'} for n in range(count)]}]}})},
            'objects': {'agent-architecture.json': json.dumps({'objects': [{'path': f'o{n}.md'} for n in range(count)], 'relationships': []})},
            'relationships': {'agent-architecture.json': json.dumps({'linkedRelationships': True, 'objects': [], 'relationships': [
                {'source': f'a{n}.md', 'target': f'b{n}.md'} for n in range(count)]})},
        }
        for name, files in forms.items():
            with self.subTest(form=name):
                model = self.cut_scan(files)
                self.assertLessEqual(len([node for node in model['nodes'] if node['kind'] == 'unresolved']), 50)
                self.assertEqual(len(model['edges']), 50)
                self.assertLessEqual(len([issue for issue in model['issues'] if issue['code'] not in {'limit', 'unreachable'}]), 50)
                relations = model['stats']['relations']
                self.assertFalse(relations['complete'])
                self.assertGreaterEqual(relations['omitted'], count - 50)
                self.assertEqual([issue.get('cut') for issue in model['issues'] if issue['code'] == 'limit'], [None])
                self.assertEqual({edge['target'] for edge in model['edges']} - {node['id'] for node in model['nodes']}, set())
                for rel in files:
                    (self.project / rel).unlink()

    def test_R2_the_observations_no_relation_carries_have_a_cap_and_the_cut_is_reported(self):
        count = 400
        self.write(self.project / 'p' / 'x.md', '# x\n')
        self.write(self.project / 'q' / 'x.md', '# x\n')
        forms = {
            'ambiguous': ('ambiguous', {'docs/a.md': '[[x]]\n' * count}),
            'invalid': ('invalid-reference', {'docs/a.md': ''.join(f'[y](~nobody{n}here/a.md)\n' for n in range(count))}),
            'local hooks': ('hook-local-only', {'.claude/settings.local.json': json.dumps({'hooks': {'PreToolUse': [{'hooks': [
                {'type': 'command', 'command': f'echo {n}'} for n in range(count)]}]}})}),
        }
        for name, (code, files) in forms.items():
            with self.subTest(form=name):
                model = self.cut_scan(files)
                self.assertEqual(len([issue for issue in model['issues'] if issue['code'] == code]), 50)
                self.assertEqual(model['stats']['observations'], {'complete': False, 'omitted': count - 50, 'max': 50})
                limit = [issue for issue in model['issues'] if issue['code'] == 'limit']
                self.assertEqual([(issue['node'], issue['cut']) for issue in limit], [(None, 'observations')])
                self.assertIn(f'left out of the scan: {count - 50}.', limit[0]['message'])
                for rel in files:
                    (self.project / rel).unlink()
        self.assertEqual(self.scan()['stats']['observations'], {'complete': True, 'omitted': 0, 'max': scanner.MAX_EDGES})
        both = self.cut_scan({'docs/a.md': '[[x]]\n' * count + ''.join(f'[y](m{n}.md)\n' for n in range(count))})
        cuts = [issue for issue in both['issues'] if issue['code'] == 'limit']
        self.assertEqual(sorted(str(issue.get('cut')) for issue in cuts), ['None', 'observations'])
        root = str(self.project)
        self.assertEqual(len({delta._finding_key({**issue, 'node': None}, root) for issue in cuts}), 2)

    @unittest.expectedFailure
    def test_S6_the_memory_of_a_scan_does_not_grow_with_the_references_past_the_cap(self):
        def peak(count):
            target = self.write(self.project / 'docs' / 'a.md', ''.join(f'[y](m{n}.md)\n' for n in range(count)))
            tracemalloc.start()
            try:
                with mock.patch.object(scanner, 'MAX_EDGES', 50):
                    self.scan()
                return tracemalloc.get_traced_memory()[1] - target.stat().st_size * 4
            finally:
                tracemalloc.stop()
        small, large = peak(2_000), peak(20_000)
        self.assertLess(large / small, 3, f'{small / 1e6:.1f} MB for 2,000 references past the cap, {large / 1e6:.1f} MB for 20,000')

    @unittest.expectedFailure
    def test_S4_the_cost_of_reading_nested_folders_grows_with_their_number(self):
        def seconds(depth):
            root = self.home / 'w' / f'deep{depth}'
            folder = root
            for _ in range(depth):
                folder = folder / 'd'
                self.write(folder / 'CLAUDE.md', '# x\n')
            self.write(root / 'CLAUDE.md', '# x\n')
            best = None
            for _ in range(2):
                start = time.perf_counter()
                self.scan(root)
                spent = time.perf_counter() - start
                best = spent if best is None else min(best, spent)
            return best
        small, large = seconds(150), seconds(300)
        self.assertLess(large / small, 3, f'{small:.2f}s for 150 folders, {large:.2f}s for 300')


class ServerFindings(ServerFixture):
    def raw(self, method, route, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=30)
        try:
            connection.request(method, route, headers=headers or {})
            response = connection.getresponse()
            return response.status, response.read().decode('utf-8', 'replace'), dict(response.getheaders())
        finally:
            connection.close()

    def test_S3_the_log_names_only_the_routes_of_the_server(self):
        other_site = {'Origin': 'http://evil.example', 'Sec-Fetch-Site': 'cross-site'}
        (self.base / 'index.html').write_text('<!doctype html>')
        (self.base / 'app.js').write_text('1')
        for method in ('HEAD', 'OPTIONS', 'PUT', 'DELETE', 'PATCH', 'TRACE', 'PROPFIND'):
            status, body, headers = self.raw(method, f'/text-chosen-by-the-page-{method}', other_site)
            self.assertEqual((status, body), (501, ''))
            self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
            self.assertEqual((headers['X-Content-Type-Options'], headers['Server']), ('nosniff', 'adhara'))
        self.assertEqual(self.raw('GET', '/text-chosen-by-the-page-GET', other_site)[0], 403)
        self.assertEqual(self.raw('GET', '/text-chosen-by-the-page-same-site', {'Sec-Fetch-Site': 'same-site'})[0], 200)
        self.assertEqual(self.raw('GET', '/text-chosen-by-the-page-old-browser')[0], 200)
        self.assertEqual(self.raw('GET', '/api/text-chosen-by-the-page', {'X-AAE-Token': TOKEN})[0], 404)
        self.assertEqual(self.raw('POST', '/api/text-chosen-by-the-page', {'X-AAE-Token': TOKEN, 'Content-Type': 'application/json'})[0], 400)
        with socket.create_connection(('127.0.0.1', self.server.server_port), timeout=30) as connection:
            connection.sendall(b'text-chosen-by-the-page no request at all\r\n\r\n')
            while connection.recv(65536):
                pass
        self.assertEqual(self.raw('GET', '/api/workspace', {'X-AAE-Token': TOKEN})[0], 200)
        self.assertEqual(self.raw('GET', '/app.js')[0], 200)
        self.assertEqual(self.raw('PUT', '/api/workspace', other_site)[0], 501)
        log = sys.stderr.getvalue()
        self.assertNotIn('text-chosen-by-the-page', log)
        self.assertIn('"GET /api/workspace" 200', log)
        self.assertIn('"GET /app.js" 200', log)
        self.assertIn('"PUT /api/workspace" 501', log)
        self.assertIn('"PUT -" 501', log)
        self.assertIn('"GET -" 200', log)

    def test_S3_a_request_refused_by_its_origin_names_no_route_even_a_real_one(self):
        (self.base / 'app.js').write_text('1')
        other_site = {'Origin': 'http://evil.example', 'Sec-Fetch-Site': 'cross-site'}
        for headers in (other_site, {'Sec-Fetch-Site': 'cross-site'}, {'Origin': 'http://evil.example'}, {'Host': 'evil.example'}):
            for route in ('/api/workspace', '/api/session', '/app.js', '/'):
                self.assertEqual(self.raw('GET', route, headers)[0], 403)
            self.assertEqual(self.raw('POST', '/api/open', {**headers, 'Content-Type': 'application/json', 'X-AAE-Token': TOKEN})[0], 403)
        log = sys.stderr.getvalue()
        self.assertEqual(len(re.findall(r'"GET -" 403', log)), 16)
        self.assertEqual(len(re.findall(r'"POST -" 403', log)), 4)
        self.assertNotIn('/api/', log)
        self.assertNotIn('app.js', log)
        self.assertEqual(self.raw('GET', '/api/workspace', {'X-AAE-Token': 'wrong'})[0], 403)
        self.assertIn('"GET /api/workspace" 403', sys.stderr.getvalue())

    def test_S3_every_route_the_handlers_answer_is_one_the_log_names(self):
        source = (REPO / 'server' / 'main.py').read_text(encoding='utf-8')
        handlers = source[source.index('        def do_GET(self):'):source.index('def main():')]
        named = set(re.findall(r"route(?:\.path)? == '(/api/[a-z/]+)'", handlers)) | {main_module.SAVE_ROUTE, '/'}
        self.assertEqual(named, set(main_module.ROUTES))
        self.assertGreater(len(named), 15)

    def test_S5_a_nul_in_a_static_path_is_answered_with_a_phrase_of_the_server(self):
        with socket.create_connection(('127.0.0.1', self.server.server_port), timeout=30) as connection:
            connection.sendall(b'GET /a\x00b HTTP/1.0\r\nHost: 127.0.0.1:%d\r\n\r\n' % self.server.server_port)
            answer = b''
            while chunk := connection.recv(65536):
                answer += chunk
        self.assertEqual(answer.split(b' ', 2)[1], b'400')
        self.assertNotIn(b'null', answer)
        self.assertIn(b'Invalid request: a field has an unexpected type or format.', answer)

    def test_S5_only_a_phrase_of_the_server_passes_as_the_text_of_an_error(self):
        said = main_module.public_error(ValueError(main_module.say('Give a folder.')))
        self.assertEqual(said, ('Give a folder.', None))
        for exc in (ValueError('embedded null byte in /home/someone/private'), ValueError('invalid literal for int() with base 10: \'secret\''),
                    UnicodeDecodeError('utf-8', b'secret\xff', 6, 7, 'invalid start byte'), ValueError('a', 'b'), ValueError()):
            with self.subTest(error=repr(exc)):
                try:
                    raise exc
                except ValueError as raised:
                    message, detail = main_module.public_error(raised)
                self.assertEqual(message, 'Invalid request: a field has an unexpected type or format.')
                self.assertNotIn('secret', message + detail)
                self.assertNotIn('private', message + detail)

    def test_the_state_folder_of_the_user_is_kept_to_its_owner_when_the_server_takes_it(self):
        for name, mode in (('new', None), ('wide', 0o755), ('group', 0o770), ('private', 0o700)):
            with self.subTest(folder=name):
                folder = self.base / 'states' / name
                if mode is not None:
                    folder.mkdir(parents=True)
                    folder.chmod(mode)
                    (folder / 'workspace.json').write_text('{}')
                    (folder / 'workspace.json').chmod(0o644)
                descriptor = workspace_module.hold_state(folder)
                self.addCleanup(os.close, descriptor)
                self.assertEqual(folder.stat().st_mode & 0o777, 0o700)
                if mode is not None:
                    self.assertEqual((folder / 'workspace.json').stat().st_mode & 0o777, 0o644)


class DocumentFindings(unittest.TestCase):
    def test_C1_the_security_document_names_what_editing_writes(self):
        text = (REPO / 'SECURITY.md').read_text(encoding='utf-8')
        for said in ('JSON settings files', 'places outside it', 'each place needs its own permission', 'only the paths and patterns that each coding-agent harness documents',
                     'edit Markdown and JSON settings files', 'a hook, a command the harness runs'):
            with self.subTest(said=said):
                self.assertIn(said, text)
        self.assertNotIn('it changes existing Markdown documents', text)


class PatternGuarantees(unittest.TestCase):
    def test_the_globs_that_come_from_files_are_answered_in_bounded_time(self):
        long_name, deep = 'a' * 4000, '/'.join(['aaaa'] * 250) + '/y'
        cases = [('**/' * 99 + 'x', deep), ('**/a/' * 80 + 'x', deep), ('**/*a*/' * 60 + 'x', deep), ('*a' * 300 + 'b', long_name),
                 ('a*/' * 60 + '**/' + 'a*/' * 60 + 'x', deep), ('**/*a*a*a*/' * 30 + 'x', deep), ('*?' * 150 + 'b', long_name),
                 ('**/*' * 100 + '/x', deep)]
        start = time.perf_counter()
        for pattern, path in cases:
            with self.subTest(pattern=pattern[:24]):
                self.assertFalse(scope.matches(pattern, path))
                glob = context._glob(pattern)
                if glob is not None:
                    bits = glob[1][0]
                    for name in path.split('/'):
                        bits = context._glob_step(glob, bits, name)
                    self.assertFalse(bits >> len(glob[0]) & 1)
        self.assertLess(time.perf_counter() - start, 5)


class ReadingGuarantees(Home):
    def test_the_shapes_of_a_project_config_toml_cost_memory_in_proportion_to_its_size(self):
        size = 250_000
        shapes = {
            'nested arrays': 'x = ' + '[' * (size // 2) + ']' * (size // 2) + '\n',
            'nested inline tables': 'x = ' + '{a = ' * (size // 6) + '1' + '}' * (size // 6) + '\n',
            'headers': ''.join(f'[t{index}]\nk = 1\n' for index in range(size // 14)),
            'array of tables': '[[t]]\nk = 1\n' * (size // 12),
            'dotted headers': ''.join(f'[a.b.c.d.e.f.g.h.t{index}]\n' for index in range(size // 24)),
            'quoted dotted key': '.'.join(['"a"'] * (size // 4)) + ' = 1\n',
            'one long string': 'x = "' + '\\u0041' * (size // 6) + '"\n',
        }
        for name, text in shapes.items():
            with self.subTest(shape=name):
                self.write(self.project / '.codex' / 'config.toml', text)
                tracemalloc.start()
                try:
                    start = time.perf_counter()
                    self.scan()
                    spent, peak = time.perf_counter() - start, tracemalloc.get_traced_memory()[1]
                finally:
                    tracemalloc.stop()
                self.assertLess(peak, 64 * 1024 * 1024)
                self.assertLess(spent, 20)

    def test_a_git_file_that_reaches_outside_through_a_link_or_dots_opens_nothing_there(self):
        outside = self.base / 'net' / 'host'
        self.write(outside / '.git' / 'worktrees' / 'w' / 'gitdir', str(self.project / '.git') + '\n')
        os.symlink(outside, self.home / 'mirror')
        os.symlink(outside, self.project / 'vendor')
        for gitdir in (f'{self.home}/mirror/.git/worktrees/w', f'{self.project}/vendor/.git/worktrees/w', 'vendor/.git/worktrees/w',
                       f'{self.home}/../net/host/.git/worktrees/w', '../../../net/host/.git/worktrees/w'):
            with self.subTest(gitdir=gitdir):
                self.write(self.project / '.git', f'gitdir: {gitdir}\n')
                with Spy() as spy:
                    model = self.scan()
                self.assertEqual([path for path in spy.paths() if within(path, str(self.base / 'net'))], [])
                self.assertFalse(any('host' in base['path'] for base in model.get('external', [])))

    def test_the_users_folder_of_a_harness_opened_as_a_project_is_read_like_any_folder(self):
        claude = self.home / '.claude'
        self.write(claude / '.credentials.json', json.dumps({'claudeAiOauth': {'accessToken': SECRET}}))
        self.write(claude / 'settings.json', json.dumps({'env': {'API_TOKEN': SECRET}}))
        self.write(claude / 'history.jsonl', json.dumps({'display': SECRET}) + '\n')
        self.write(claude / 'CLAUDE.md', '# User\n')
        workspace = Workspace(self.state)
        beside = workspace.open(str(self.project))
        self.assertNotIn(SECRET, json.dumps(beside))
        self.assertNotIn(str(claude / '.credentials.json'), {node['path'] for node in beside['nodes']})
        opened = workspace.open(str(claude), replace=True)
        self.assertNotIn(SECRET, json.dumps(opened))
        nodes = {node['path']: node['id'] for node in opened['nodes']}
        for name in ('.credentials.json', 'settings.json', 'history.jsonl'):
            with self.subTest(name=name):
                self.assertIn(SECRET, workspace.content(nodes[str(claude / name)])['text'])
        workspace.enable_editing(str(claude))
        self.assertIn(SECRET, json.dumps(workspace.edit_read(str(claude / 'settings.json'))))
        with self.assertRaises(Exception) as refused:
            workspace.edit_read(str(claude / '.credentials.json'))
        self.assertEqual(getattr(refused.exception, 'code', None), 'not-editable-type')


class GuardGuarantees(ServerFixture):
    def setUp(self):
        super().setUp()
        self.static = self.base / 'static'
        self.write(self.static / 'index.html', '<!doctype html><title>app</title>')
        self.write(self.static / 'assets' / 'app.js', '// app')
        self.site = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.ws, self.static, TOKEN))
        thread = threading.Thread(target=self.site.serve_forever, daemon=True)
        thread.start()

        def stop():
            self.site.shutdown()
            self.site.server_close()
            thread.join(timeout=5)
        self.addCleanup(stop)

    def answer(self, method='GET', route='/api/workspace', headers=None, body=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.site.server_port, timeout=30)
        try:
            connection.request(method, route, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, response.read(), dict(response.getheaders())
        finally:
            connection.close()

    def test_no_other_name_origin_or_site_reaches_a_route(self):
        port = self.site.server_port
        token = {'X-AAE-Token': TOKEN}
        for route in ('/api/session', '/api/workspace', '/'):
            self.assertEqual(self.answer(route=route, headers=token)[0], 200)
        refused = [{'Host': f'evil.example:{port}'}, {'Host': f'rebind.localhost:{port}'}, {'Host': f'LOCALHOST.:{port}'},
                   {'Host': f'127.1:{port}'}, {'Host': f'[::1]:{port}'}, {'Host': '127.0.0.1'}, {'Host': f'127.0.0.1:{port + 1}'},
                   {'Origin': 'null'}, {'Origin': 'http://evil.example'}, {'Origin': f'https://127.0.0.1:{port}'},
                   {'Origin': f'http://127.0.0.1:{port + 1}'}, {'Origin': f'http://localhost.evil.example:{port}'},
                   {'Sec-Fetch-Site': 'cross-site'}]
        for headers in refused:
            for route in ('/api/session', '/api/workspace', '/', '/assets/app.js'):
                with self.subTest(headers=headers, route=route):
                    self.assertEqual(self.answer(route=route, headers={**token, **headers})[0], 403)

    def test_the_token_is_taken_only_from_its_header_and_a_post_only_as_json(self):
        token = json.loads(self.answer(route='/api/session')[1])['token']
        self.assertEqual(self.answer(headers={'X-AAE-Token': token})[0], 200)
        for route, headers in ((f'/api/workspace?token={token}', {}), (f'/api/workspace?X-AAE-Token={token}', {}),
                               ('/api/workspace', {'Cookie': f'X-AAE-Token={token}'}), ('/api/workspace', {'Authorization': f'Bearer {token}'})):
            with self.subTest(route=route, headers=headers):
                self.assertEqual(self.answer(route=route, headers=headers)[0], 403)
        for kind in ('text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', None):
            with self.subTest(kind=kind):
                headers = {'X-AAE-Token': token, **({'Content-Type': kind} if kind else {})}
                self.assertEqual(self.answer('POST', '/api/refresh', headers, b'{}')[0], 400)

    def test_no_answer_allows_another_origin_to_read_or_frame_it(self):
        for route in ('/api/session', '/'):
            with self.subTest(route=route):
                status, _, headers = self.answer(route=route)
                found = {name.lower(): value for name, value in headers.items()}
                self.assertEqual(status, 200)
                self.assertNotIn('access-control-allow-origin', found)
                self.assertEqual(found.get('x-content-type-options'), 'nosniff')
                self.assertEqual(found.get('x-frame-options'), 'DENY')
                self.assertIn("frame-ancestors 'none'", found.get('content-security-policy', ''))
                self.assertIn('no-store', found.get('cache-control', ''))
        status, _, headers = self.answer('OPTIONS', '/api/open', {'Origin': 'http://evil.example', 'Access-Control-Request-Method': 'POST'})
        self.assertEqual(status, 501)
        self.assertFalse([name for name in headers if name.lower().startswith('access-control-')])

    def test_a_static_path_never_leaves_the_static_folder(self):
        outside = self.base / 'secret.txt'
        outside.write_text(SECRET)
        self.assertEqual(self.answer(route='/assets/app.js')[1], b'// app')
        for route in ('/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/../../secret.txt', '/assets/..//../secret.txt',
                      '//' + str(outside), '/' + str(outside), '/..\\secret.txt'):
            with self.subTest(route=route):
                self.assertNotIn(SECRET.encode(), self.answer(route=route)[1])


class CliGuarantees(Home):
    def run_cli(self, *arguments):
        return subprocess.run([sys.executable, '-B', str(REPO / 'scripts' / 'aae.py'), *arguments], env=self.subprocess_env(),
                              cwd=str(self.base), capture_output=True, text=True, timeout=60)

    def tree(self):
        found = {}
        for folder, folders, files in os.walk(self.base):
            for name in folders + files:
                path = os.path.join(folder, name)
                info = os.lstat(path)
                found[path] = (info.st_mtime_ns, info.st_size, info.st_ino)
        return found

    def test_the_commands_write_nothing_and_follow_no_link_of_the_project(self):
        outside = self.base / 'outside'
        self.write(outside / 'secret.md', f'# {SECRET}\n')
        self.write(self.project / 'AGENTS.md', '# P\n[l](link.md) [o](../../../outside/secret.md) [f](fifo.md)\n')
        os.symlink(outside / 'secret.md', self.project / 'link.md')
        os.symlink(outside, self.project / 'linkdir')
        os.mkfifo(self.project / 'fifo.md')
        scope_file = self.write(self.base / 'scope.json', json.dumps({'version': 1, 'runtimeWorkspace': ['**/' * 200 + 'x'], 'localFiles': ['(((.*)*)*)*x'],
                                                                      'entries': ['../../../outside/secret.md'], 'implicitLoads': []}))
        before = self.tree()
        digest = hashlib.sha256((outside / 'secret.md').read_bytes()).hexdigest()
        for arguments in (('schema',), ('audit', '--root', str(self.project)), ('inventory', '--root', str(self.project)),
                          ('audit', '--root', str(self.project), '--scope', str(scope_file))):
            with self.subTest(arguments=arguments[:1] + arguments[3:4]):
                done = self.run_cli(*arguments)
                self.assertIn(done.returncode, {0, 2, 3}, done.stderr)
                self.assertNotIn(SECRET, done.stdout + done.stderr)
                self.assertNotIn(digest, done.stdout)
        self.assertEqual(self.tree(), before)


if __name__ == '__main__':
    unittest.main()
