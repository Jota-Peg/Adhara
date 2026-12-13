from __future__ import annotations

import os
import re
import stat
import unicodedata
from pathlib import Path
from typing import NamedTuple

try:
    from . import compat  # noqa: F401 - Path.resolve as on 3.13+; every entry point (server, CLI) loads this module.
    from .scanner import InvalidInput
    from .texts import say
except ImportError:
    import compat  # noqa: F401
    from scanner import InvalidInput
    from texts import say

ENVIRONMENT = 'AAE_PROTECTED_PATHS'
STATE_FILE = 'protected-paths.txt'
MAX_FILE_BYTES = 1024 * 1024
MESSAGE = say('This path is protected by {environment} or by {file}.', environment=ENVIRONMENT, file=STATE_FILE)
FORBIDDEN = set('"\'`“”‘’\\*?[')
INLINE_COMMENT = re.compile(r'\s#')

_state_dir: Path | None = None


class Source(NamedTuple):
    name: str
    entries: list[Path]
    present: bool


def legacy_state_dir() -> Path:
    return Path.home() / '.local/share/agent-architecture-explorer/state'


def default_state_dir() -> Path:
    current, legacy = Path.home() / '.local/share/adhara/state', legacy_state_dir()
    return legacy if not os.path.lexists(current) and os.path.isdir(legacy) else current


def configure_state_dir(path) -> None:
    global _state_dir
    _state_dir = None if path is None else Path(path).expanduser().resolve()


def _suspect(written: str, separator: bool) -> str:
    for c in written:
        if unicodedata.category(c).startswith('C'):
            return say('a control or invisible character (U+{code})', code=f'{ord(c):04X}')
        if c in FORBIDDEN:
            return say('the character {character} (quotes, glob or backslash)', character=repr(c))
        if separator and c == os.pathsep:
            return say('the character {character} (two paths on the same line?)', character=repr(c))
    return say('a # after a space (a comment only on a line of its own)') if INLINE_COMMENT.search(written) else ''


def _entry(raw: str, origin: str, separator: bool) -> Path:
    written = raw.strip()
    try:
        entry = Path(written).expanduser()
    except RuntimeError as exc:
        raise InvalidInput(say('{origin} has a ~ that could not be expanded.', origin=origin)) from exc
    if not entry.is_absolute():
        hint = _suspect(written, separator)
        raise InvalidInput(say('{origin} takes only absolute paths; fix the relative entry (likely cause: {hint}).', origin=origin, hint=hint) if hint else
                           say('{origin} takes only absolute paths; fix the relative entry.', origin=origin))
    if not os.path.lexists(entry):
        hint = _suspect(written, separator)
        raise InvalidInput(say('{origin}: the path {entry} does not exist; likely cause: {hint}. Fix the line or comment it out with # at the start.',
                                origin=origin, entry=entry, hint=hint) if hint else
                           say('{origin}: the path {entry} does not exist. Fix the line or comment it out with # at the start.', origin=origin, entry=entry))
    return entry


def _read(path: Path) -> str | None:
    origin = say('{file} ({path})', file=STATE_FILE, path=path)
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | getattr(os, 'O_CLOEXEC', 0))
    except FileNotFoundError:
        if os.path.lexists(path):
            raise InvalidInput(say('Could not read {origin}: the link is broken.', origin=origin)) from None
        return None
    except OSError as exc:
        raise InvalidInput(say('Could not read {origin}: {cause}.', origin=origin, cause=exc.strerror or type(exc).__name__)) from exc
    try:
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise InvalidInput(say('{origin} must be a regular text file (not a directory, FIFO or device).', origin=origin))
        with os.fdopen(fd, 'rb', closefd=False) as handle:
            raw = handle.read(MAX_FILE_BYTES + 1)
    except OSError as exc:
        raise InvalidInput(say('Could not read {origin}: {cause}.', origin=origin, cause=exc.strerror or type(exc).__name__)) from exc
    finally:
        os.close(fd)
    if len(raw) > MAX_FILE_BYTES:
        raise InvalidInput(say('{origin} is too large to be read (limit of 1 MiB).', origin=origin))
    try:
        return raw.decode('utf-8-sig')
    except UnicodeDecodeError as exc:
        raise InvalidInput(say('{origin} is not valid UTF-8 text.', origin=origin)) from exc


def _present(path: Path) -> bool:
    try:
        os.lstat(path)
    except (FileNotFoundError, NotADirectoryError):
        return False
    except OSError:
        pass
    return True


def _same_file(first: Path, second: Path) -> bool:
    try:
        return os.path.samefile(first, second)
    except OSError:
        return False


def _state_files() -> list[Path]:
    try:
        directories = [default_state_dir().resolve()]
        legacy = legacy_state_dir() / STATE_FILE
    except RuntimeError as exc:
        raise InvalidInput(say('Could not determine the default state directory.')) from exc
    if _state_dir is not None and _state_dir not in directories:
        directories.append(_state_dir)
    files = [directory / STATE_FILE for directory in directories]
    if _present(legacy) and not any(_same_file(legacy, file) for file in files):
        files.insert(1, legacy)
    return files


def sources(environ=None) -> list[Source]:
    value = (os.environ if environ is None else environ).get(ENVIRONMENT, '')
    raws = [raw for raw in value.split(os.pathsep) if raw.strip()]
    result = [Source(ENVIRONMENT, [_entry(raw, say('{source} (entry {number})', source=ENVIRONMENT, number=number), False) for number, raw in enumerate(raws, 1)],
                     bool(raws))]
    for path in _state_files():
        content = _read(path)
        entries = []
        for number, line in enumerate((content or '').splitlines(), 1):
            if line.strip() and not line.strip().startswith('#'):
                entries.append(_entry(line, say('{file} ({path}, line {number})', file=STATE_FILE, path=path, number=number), True))
        result.append(Source(str(path), entries, content is not None))
    return result


def _forms(path: Path) -> set[Path]:
    forms = {Path(os.path.normpath(path))}
    try:
        forms.add(path.resolve())
    except (OSError, RuntimeError):
        pass
    return forms


def protected_paths(environ=None) -> frozenset[Path]:
    return frozenset(form for source in sources(environ) for entry in source.entries for form in _forms(entry))


def contains(protected, path) -> bool:
    if not protected:
        return False
    candidate = Path(os.path.abspath(Path(path)))
    return any(form in protected or not protected.isdisjoint(form.parents) for form in _forms(candidate))


def is_protected(path, environ=None) -> bool:
    return contains(protected_paths(environ), path)


def describe(environ=None) -> list[str]:
    return [f'{source.name}: ' + (f'{len(source.entries)} {"entry" if len(source.entries) == 1 else "entries"}' if source.present else 'absent')
            for source in sources(environ)]
