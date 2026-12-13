import builtins
import http.client
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import types
import unittest
from http.server import ThreadingHTTPServer
from unittest import mock
from urllib.parse import quote

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import context  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
import workspace as workspace_module  # noqa: E402
from main import make_handler  # noqa: E402
from texts import spelled  # noqa: E402
from workspace import CONTEXT_CACHE, Workspace  # noqa: E402
from tests.server_pack import english  # noqa: E402

TOKEN = 'token-sintetico-de-teste'


class Fixture(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-api-context-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.home.mkdir()
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        variables = mock.patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        for name, value in (('CEILING', str(self.base)),
                            ('MANAGED_PATHS', {name: str(self.base / 'etc' / name) for name in external.MANAGED_PATHS})):
            patcher = mock.patch.object(external, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.state = self.base / 'state'
        protected.configure_state_dir(self.state)
        self.addCleanup(protected.configure_state_dir, None)
        log = mock.patch('sys.stderr', new=io.StringIO())
        log.start()
        self.addCleanup(log.stop)
        self.project = self.home / 'w' / 'proj'
        self.write(self.project / 'CLAUDE.md', '# Project\n')
        self.write(self.project / 'AGENTS.md', '# Agents\n')
        self.write(self.project / 'pkg' / 'CLAUDE.md', '# Package\n')
        self.write(self.home / 'w' / 'CLAUDE.md', '# Above\n')
        self.write(self.home / '.claude' / 'CLAUDE.md', '# User\n')
        self.memory = self.home / '.claude' / 'projects' / external.memory_slug(str(self.project)) / 'memory'
        self.write(self.memory / 'MEMORY.md', '# Memory\n')
        self.other = self.base / 'other'
        self.other.mkdir()
        self.ws = Workspace(self.state)
        self.ws.open(str(self.project))
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), make_handler(self.ws, self.base, TOKEN))
        thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        thread.start()

        def stop():
            self.server.shutdown()
            self.server.server_close()
            thread.join(timeout=5)
        self.addCleanup(stop)

    def write(self, path, text):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)

    def call(self, route, body=None, method='GET', token=TOKEN, headers=None):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=30)
        try:
            sent = {} if token is None else {'X-AAE-Token': token}
            data = None
            if method == 'POST':
                sent['Content-Type'] = 'application/json'
                data = json.dumps(body or {}).encode()
            sent.update(headers or {})
            connection.request(method, route, body=data, headers=sent)
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def context(self, harness='claude-code', path=None, **options):
        query = []
        if harness is not None:
            query.append(f'harness={quote(harness, safe="")}')
        if path is not None or 'missing' not in options:
            query.append(f'path={quote(str(self.project if path is None else path), safe="")}')
        return self.call('/api/context?' + '&'.join(query), token=options.get('token', TOKEN), headers=options.get('headers'))

    def assertRefused(self, answer, code):
        status, body = answer
        self.assertEqual((status, body.get('code')), (context.STATUS[code], code), body)
        self.assertEqual(set(body) - {'errorPhrase'}, {'error', 'code'})
        if 'errorPhrase' in body:
            self.assertEqual(english(body['errorPhrase']), body['error'])
        self.assertNotRegex(body['error'], r'Errno|Traceback|Error\b|Exception')
        return body['error']


class RouteTests(Fixture):
    def test_the_answer_is_the_session_context_of_the_model_with_its_phrases(self):
        status, body = self.context()
        self.assertEqual(status, 200)
        expected = json.loads(json.dumps(spelled(context.resolve(self.ws.model, 'claude-code', str(self.project)))))
        self.assertEqual(body, expected)
        self.assertEqual((body['version'], body['harness'], body['cwd'], body['root'], body['home']),
                         (1, 'claude-code', str(self.project), str(self.project), str(self.home)))
        started = [entry['path'] for entry in body['start']]
        for path in (self.home / '.claude' / 'CLAUDE.md', self.home / 'w' / 'CLAUDE.md', self.project / 'CLAUDE.md', self.memory / 'MEMORY.md'):
            self.assertIn(str(path), started)
        for section in context.SECTIONS:
            self.assertIsInstance(body[section], list)
        self.assertEqual(set(body['totals']), set(context.COUNTED))

    def test_every_harness_and_a_folder_below_the_root(self):
        for harness in context.HARNESSES:
            with self.subTest(harness=harness):
                status, body = self.context(harness)
                self.assertEqual((status, body['harness']), (200, harness))
        status, body = self.context(path=self.project / 'pkg')
        self.assertEqual((status, body['cwd'], body['root']), (200, str(self.project / 'pkg'), str(self.project)))
        self.assertIn(str(self.project / 'pkg' / 'CLAUDE.md'), [entry['path'] for entry in body['start']])

    def test_an_unknown_harness_is_refused(self):
        for harness in ['nope', 'claude-plugin', 'Claude-Code', '', None]:
            with self.subTest(harness=harness):
                self.assertRefused(self.context(harness), 'unknown-harness')

    def test_a_file_is_not_a_folder(self):
        for path in (self.project / 'CLAUDE.md', self.project / 'pkg' / 'CLAUDE.md'):
            with self.subTest(path=path):
                self.assertRefused(self.context(path=path), 'not-a-folder')

    def test_a_path_that_is_no_folder_of_an_open_project_is_outside_the_workspace(self):
        paths = [self.other, self.home, self.home / 'w', self.base, '/', self.home / '.claude', self.memory,
                 self.home / '.claude' / 'CLAUDE.md', self.memory / 'MEMORY.md', f'{self.project}/', f'{self.project}/../proj',
                 f'{self.project}/./pkg', 'w/proj', '~/w/proj', self.project / 'absent', self.project / 'pkg' / '..', '']
        for path in paths:
            with self.subTest(path=path):
                self.assertRefused(self.context(path=path), 'outside-workspace')
        self.assertRefused(self.context(missing=True), 'outside-workspace')

    def test_without_conventions_the_route_says_so(self):
        real = workspace_module.scan
        with mock.patch.object(workspace_module, 'scan', side_effect=lambda *args, **kwargs: real(*args, **{**kwargs, 'conventions': False})):
            self.assertEqual(self.call('/api/refresh', {}, method='POST')[0], 200)
        self.assertRefused(self.context(), 'conventions-off')

    def test_the_refusal_comes_before_any_reading_of_the_disk(self):
        touched = []

        def spy(real):
            def call(path, *args, **kwargs):
                if isinstance(path, (str, bytes, os.PathLike)) and str(self.base) in os.fsdecode(path):
                    touched.append(os.fsdecode(path))
                return real(path, *args, **kwargs)
            return call
        calls = [(os, 'stat'), (os, 'lstat'), (os, 'open'), (os, 'scandir'), (os, 'listdir'), (builtins, 'open')]
        with mock.patch.multiple(os, **{name: spy(getattr(os, name)) for module, name in calls if module is os}), \
                mock.patch.object(builtins, 'open', spy(builtins.open)):
            for harness, path in [('claude-code', self.other / 'secret'), ('claude-code', self.home / '.claude' / '.credentials.json'),
                                  ('nope', self.project), ('codex', self.project / 'pkg'), ('claude-code', self.project)]:
                with self.subTest(path=path):
                    try:
                        self.ws.context(harness, str(path))
                    except context.Refused:
                        pass
        self.assertEqual(touched, [])

    def test_the_route_needs_the_session_and_the_origin_of_the_app(self):
        self.assertEqual(self.context(token=None)[1].get('code'), 'session')
        self.assertEqual(self.context(token='outro')[1].get('code'), 'session')
        for headers in ({'Origin': 'http://evil.example'}, {'Sec-Fetch-Site': 'cross-site'}, {'Host': 'evil.example'}):
            with self.subTest(headers=headers):
                status, body = self.context(headers=headers)
                self.assertEqual((status, body), (403, {'error': 'Unauthorized origin.'}))
        self.assertEqual(self.call('/api/context', method='POST')[0], 404)


class CacheTests(Fixture):
    def setUp(self):
        super().setUp()
        self.resolved = []
        real = context.resolve

        def counted(model, harness, cwd, *args, **kwargs):
            self.resolved.append((harness, cwd))
            return real(model, harness, cwd, *args, **kwargs)
        patcher = mock.patch.object(workspace_module, 'sessions', types.SimpleNamespace(resolve=counted))
        patcher.start()
        self.addCleanup(patcher.stop)

    def test_the_same_question_is_answered_once_per_scan(self):
        first = self.context()
        self.assertEqual(self.context(), first)
        self.assertEqual(self.resolved, [('claude-code', str(self.project))])
        self.context('codex')
        self.context(path=self.project / 'pkg')
        self.assertEqual(len(self.resolved), 3)
        self.assertEqual(self.call('/api/refresh', {}, method='POST')[0], 200)
        self.assertEqual(self.context(), first)
        self.assertEqual(len(self.resolved), 4)

    def test_an_answer_reflects_the_files_after_a_new_scan(self):
        before = self.context()[1]
        self.write(self.project / '.claude' / 'CLAUDE.md', '# Dot\n')
        self.assertEqual(self.context()[1], before)
        self.call('/api/refresh', {}, method='POST')
        after = self.context()[1]
        self.assertIn(str(self.project / '.claude' / 'CLAUDE.md'), [entry['path'] for entry in after['start']])

    def test_only_the_last_answers_are_kept_and_a_refusal_never_is(self):
        folders = [self.project / f'd{number}' for number in range(7)]
        for folder in folders:
            self.write(folder / 'note.md', '# Note\n')
        self.call('/api/refresh', {}, method='POST')
        keys = [(harness, folder) for folder in [self.project, *folders] for harness in context.HARNESSES][:CONTEXT_CACHE + 1]
        for harness, folder in keys[:CONTEXT_CACHE]:
            self.assertEqual(self.context(harness, folder)[0], 200)
        self.assertEqual(len(self.resolved), CONTEXT_CACHE)
        self.context(*keys[0])
        self.assertEqual(len(self.resolved), CONTEXT_CACHE)
        self.context(*keys[CONTEXT_CACHE])
        self.assertEqual(len(self.resolved), CONTEXT_CACHE + 1)
        self.context(*keys[0])
        self.assertEqual(len(self.resolved), CONTEXT_CACHE + 1)
        self.context(*keys[1])
        self.assertEqual(len(self.resolved), CONTEXT_CACHE + 2)
        self.assertEqual(len(self.ws._contexts[1]), CONTEXT_CACHE)
        for _ in range(2):
            self.assertRefused(self.context('nope'), 'unknown-harness')
        self.assertEqual(len(self.resolved), CONTEXT_CACHE + 4)


if __name__ == '__main__':
    unittest.main()
