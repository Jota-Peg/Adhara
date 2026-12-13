"""Run discovery with -t . so this module isolates HOME before any server imports."""
import atexit
import os
import shutil
import tempfile

_home = tempfile.mkdtemp(prefix='aae-tests-home-')
atexit.register(shutil.rmtree, _home, ignore_errors=True)
os.environ['HOME'] = _home
os.environ.pop('AAE_PROTECTED_PATHS', None)
CLEARED = ('CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'CLAUDE_CODE_PROJECT_DIR_NAME')
for _name in CLEARED:
    os.environ.pop(_name, None)
