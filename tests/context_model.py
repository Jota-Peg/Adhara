import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest import mock

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / 'server'))
import context  # noqa: E402
import external  # noqa: E402
import protected  # noqa: E402
import scanner  # noqa: E402


class Tree(unittest.TestCase):
    harness = None

    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='aae-context-')
        self.addCleanup(temporary.cleanup)
        self.base = Path(temporary.name).resolve()
        self.home = self.base / 'home'
        self.work = self.home / 'w'
        self.work.mkdir(parents=True)
        self.state = self.base / 'state'
        self.state.mkdir()
        environment = {key: value for key, value in os.environ.items() if key not in external.ENV_VARS and key != protected.ENVIRONMENT}
        environment['HOME'] = str(self.home)
        variables = mock.patch.dict(os.environ, environment, clear=True)
        variables.start()
        self.addCleanup(variables.stop)
        self.managed = {name: self.base / 'etc' / name for name in external.MANAGED_PATHS}
        for name, value in (('CEILING', str(self.base)), ('MANAGED_PATHS', {name: str(path) for name, path in self.managed.items()})):
            patcher = mock.patch.object(external, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def write(self, path, text='x\n'):
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(text if isinstance(text, bytes) else text.encode())
        return path

    def folder(self, path, git=False):
        path = Path(path)
        (path / '.git' if git else path).mkdir(parents=True, exist_ok=True)
        return path

    def model(self, *roots, **options):
        return scanner.scan([str(root) for root in roots], external=True, state_dirs=[str(self.state)], **options)

    def resolve(self, cwd, *roots, name=None, model=None):
        model = self.model(*(roots or [cwd])) if model is None else model
        return context.resolve(model, name or self.harness, str(cwd))

    def memory(self, source):
        return self.home / '.claude' / 'projects' / external.memory_slug(str(source)) / 'memory'

    def names(self, entries, top=None):
        top = str(top or self.work)
        return [os.path.relpath(entry['path'], top) for entry in entries]

    def by_path(self, result, path):
        return {section: entry for section in context.SECTIONS for entry in result[section] if entry['path'] == str(path)}

    def codes(self, notices):
        return [notice['code'] for notice in notices]
