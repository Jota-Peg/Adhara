import os
from pathlib import Path
import random
import sys
import tempfile
import unittest

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
from server import external  # noqa: E402

try:
    import tomllib
except ImportError:
    tomllib = None


def oracle(document):
    try:
        data = tomllib.loads(document)
    except tomllib.TOMLDecodeError:
        return None

    def get(*path):
        value = data
        for key in path:
            if not isinstance(value, dict) or key not in value:
                return None
            value = value[key]
        return value
    projects = get('projects')
    strings = lambda value: value if isinstance(value, list) and all(isinstance(item, str) for item in value) else None  # noqa: E731
    flag = lambda value: value if isinstance(value, bool) else None  # noqa: E731
    servers = get('mcp_servers')
    return {'projects': {path: table['trust_level'] for path, table in projects.items()
                         if isinstance(table, dict) and isinstance(table.get('trust_level'), str)} if isinstance(projects, dict) else {},
            'features.memories': flag(get('features', 'memories')), 'memories.use_memories': flag(get('memories', 'use_memories')),
            'project_doc_max_bytes': value if isinstance(value := get('project_doc_max_bytes'), int) and not isinstance(value, bool) else None,
            'project_doc_fallback_filenames': strings(get('project_doc_fallback_filenames')),
            'project_root_markers': strings(get('project_root_markers')), 'developer_instructions': 'developer_instructions' in data,
            'model_instructions_file': 'model_instructions_file' in data,
            'mcp_servers': sorted(servers) if isinstance(servers, dict) else []}


FRAGMENTS = (
    'project_doc_max_bytes = 65536', 'project_doc_max_bytes = 0x10000', 'project_doc_max_bytes = 1_000', 'project_doc_max_bytes = +7',
    'project_doc_max_bytes = 1.5', 'project_doc_max_bytes = "big"', 'project_doc_fallback_filenames = ["TEAM.md", \'NOTES.md\']',
    'project_doc_fallback_filenames = []', 'project_doc_fallback_filenames = ["A.md", 1]', 'project_doc_fallback_filenames = [\n  "A.md",\n]',
    'project_root_markers = [".git", ".hg"]', 'project_root_markers = [] # none', 'developer_instructions = """\nBe [projects] brief.\n"""',
    "developer_instructions = '''x'''", 'developer_instructions = "say \\"hi\\" \\u00e9"', 'model_instructions_file = "~/i.md"',
    'model = "gpt"', 'approval_policy = "never"', 'when = 1979-05-27T07:32:00Z', 'ratio = 6.02e23', 'nothing = nan', 'deep = [[1, 2], ["a"]]',
    'table = { a = 1, b = { c = [1, 2] } }', '"quoted key" = true', "'literal key' = false", 'a.b.c = 1', 'features.memories = true',
    '# [projects."/c"] in a comment', 'text = "[projects.\\"/d\\"]"', '', '   ',
    '[projects."/home/u/a"]\ntrust_level = "trusted"', "[projects.'/srv/b']\ntrust_level = 'untrusted'", '[projects."/x"]\ntrust_level = 1',
    '[projects."/y"]\ntrust_level = "trusted"\nother = 2', '[projects]\n"/z" = { trust_level = "trusted" }', '[projects."/w".trust_level]\nx = 1',
    '[features]\nmemories = true', '[features]\nmemories = "yes"', '[features]\nother = true', '[memories]\nuse_memories = false',
    '[memories]\nuse_memories = true\nmax = 3', '[mcp_servers.docs]\ncommand = "npx"\nargs = ["-y", "docs"]',
    '[mcp_servers.search]\nurl = "https://example.test/mcp"\nbearer_token_env_var = "TOKEN"', '[mcp_servers]\nlocal = { command = "x" }',
    '[[profiles]]\nname = "a"', '[[profiles]]\nname = "b"', '[profiles.x]\nmodel = "m"', '[tui]\nnotifications = true',
    '[features.memories]\nx = 1', '[[projects]]\npath = "/v"', '[a]\nb = 1', '[a.b]\nc = 1', '[a]\nb.d = 1', '[fruit]\napple.color = "red"',
    '[fruit.apple]\nx = 1', '[fruit.apple.texture]\nsmooth = true', 'project_doc_max_bytes = 2',
    '[ projects . "/s" ]\ntrust_level = "trusted"', '[features]\r\nmemories = false', 's = """a\\\n   b"""', 'k = "\\U0001F600"',
    'project_root_markers = [ ".git" , ]', 'project_root_markers = ["a" "b"]', "x = '''a''''", 'y = """"""', 'd = 1979-05-27',
    't = 07:32:00', 'dt = 1979-05-27 07:32:00', 'i = -0', 'h = 0xDEAD_BEEF', 'e = 1e1_0', 'f = .5', 'g = 5.', 'b = True', '\tmodel = "x"',
    'u = "\\uD800"', 'project_doc_max_bytes = 9223372036854775807', '[mcp_servers."a.b"]\ncommand = "x"', 'mcp_servers.c.command = "x"',
)


class TomlTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory(prefix='aae-codex-')
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / 'config.toml'

    def read(self, document):
        self.path.write_bytes(document if isinstance(document, bytes) else document.encode())
        return external.codex_config(str(self.path))

    def test_a_config_gives_its_facts(self):
        result = self.read('model = "gpt"\nproject_doc_max_bytes = 0x8000  # 32 KiB\nproject_doc_fallback_filenames = ["TEAM.md", \'docs/A.md\']\n'
                           'project_root_markers = [".git"]\ndeveloper_instructions = """\n[projects."/fake"]\ntrust_level = "trusted"\n"""\n\n'
                           '[projects."/home/u/a"]\ntrust_level = "trusted"\n\n[projects.\'/srv/b\']\ntrust_level = "untrusted"\n\n'
                           '[features]\nmemories = true\n\n[memories]\nuse_memories = false\n\n[mcp_servers.docs]\ncommand = "npx"\n'
                           'env = { API_KEY = "secret-value" }\n\n[mcp_servers."web search"]\nurl = "https://example.test/mcp?key=secret-value"\n')
        self.assertEqual(result, {'state': 'read', 'unknown': [], 'codes': [], 'facts': {
            'projects': {'/home/u/a': 'trusted', '/srv/b': 'untrusted'}, 'features.memories': True, 'memories.use_memories': False,
            'project_doc_max_bytes': 32768, 'project_doc_fallback_filenames': ['TEAM.md', 'docs/A.md'], 'project_root_markers': ['.git'],
            'developer_instructions': True, 'model_instructions_file': False, 'mcp_servers': ['docs', 'web search']}})
        self.assertNotIn('secret-value', repr(result))
        self.assertEqual(self.read(''), {'state': 'read', 'facts': external.CODEX_EMPTY, 'unknown': [], 'codes': []})

    def test_what_the_reader_cannot_conclude_is_unknown_and_named(self):
        cases = {'features.memories = true\n': ['features.memories'], '[features]\nmemories = "yes"\n': ['features.memories'],
                 '[features.memories]\nx = 1\n': ['features.memories'], 'features = { memories = true }\n': ['features.memories'],
                 'project_doc_max_bytes = 1.5\n': ['project_doc_max_bytes'], 'project_doc_fallback_filenames = ["A.md", 1]\n':
                 ['project_doc_fallback_filenames'], 'project_doc_fallback_filenames = [\n  "A.md",\n]\n': ['project_doc_fallback_filenames'],
                 '[projects]\n"/z" = { trust_level = "trusted" }\n': ['projects'], '[[projects]]\npath = "/v"\n': ['projects'],
                 '[projects."/x"]\ntrust_level = 1\n': ['projects'], 'mcp_servers = { a = { command = "x" } }\n': ['mcp_servers'],
                 '[[mcp_servers]]\nname = "a"\n': ['mcp_servers']}
        for document, unknown in cases.items():
            with self.subTest(document=document):
                result = self.read(document)
                self.assertEqual((result['state'], result['unknown'], result['codes']), ('read', unknown, ['codex-config-unparsed']))
                self.assertFalse(set(unknown) & set(result['facts']))
        everything = sorted(external.CODEX_EMPTY)
        for document, state in (('a = 1\na = 2\n', 'unparsed'), ('[a]\n[a]\n', 'unparsed'), ('a = "open\n', 'unparsed'), ('a = \n', 'unparsed'),
                                ('[projects."/x"] trust_level = "t"\n', 'unparsed'), ('a = 1 b = 2\n', 'unparsed'), ('a = 01\n', 'unparsed'),
                                ('a = "\\q"\n', 'unparsed'), ('a = "\x01"\n', 'unparsed'), (b'a = "\xff"\n', 'unparsed'), ('a = ' + '[' * 200, 'unparsed'),
                                ('a = "' + 'x' * external.TOML_BYTES + '"\n', 'too-large')):
            with self.subTest(document=document[:40]):
                self.assertEqual(self.read(document), {'state': state, 'facts': {}, 'unknown': everything, 'codes': ['codex-config-unparsed']})
        self.path.unlink()
        os.mkfifo(self.path)
        self.assertEqual(external.codex_config(str(self.path))['state'], 'unreadable')
        self.path.unlink()
        self.path.symlink_to('/etc/hostname')
        self.assertEqual(external.codex_config(str(self.path))['state'], 'unreadable')

    @unittest.skipIf(tomllib is None, 'tomllib comes with Python 3.11')
    def test_every_fact_concluded_is_the_one_toml_gives(self):
        documents = [fragment + '\n' for fragment in FRAGMENTS]
        generator = random.Random(20261206)
        for _ in range(4000):
            documents.append('\n'.join(generator.sample(FRAGMENTS, generator.randint(2, 7))) + '\n')
        refused = concluded = 0
        for document in documents:
            expected = oracle(document)
            self.path.write_text(document)
            result = external.codex_config(str(self.path))
            with self.subTest(document=document):
                if expected is None:
                    refused += 1
                    self.assertEqual(result['state'], 'unparsed', 'the reader read a document TOML refuses')
                    continue
                self.assertEqual(result['state'], 'read', 'the reader refused a document TOML reads')
                for name, value in result['facts'].items():
                    self.assertEqual(value, expected[name], name)
                concluded += len(result['facts'])
        self.assertGreater(refused, 100)
        self.assertGreater(concluded, 10000)


if __name__ == '__main__':
    unittest.main()
