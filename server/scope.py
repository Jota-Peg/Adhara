from __future__ import annotations

import re
import unicodedata
from functools import lru_cache

try:
    from .texts import say
except ImportError:
    from texts import say

KINDS = ('runtimeWorkspace', 'localFiles', 'entries', 'implicitLoads')
ABSORBING = frozenset(KINDS[:2])
STARTING = frozenset(KINDS[2:])
MAX_PATTERNS = 200
MAX_PATTERN_LENGTH = 300
BIDI = frozenset(range(0x202A, 0x202F)) | frozenset(range(0x2066, 0x206A)) | {0x200E, 0x200F, 0x061C}


def _pattern(value, kind):
    if not isinstance(value, str) or not 1 <= len(value) <= MAX_PATTERN_LENGTH:
        raise ValueError(say('{kind}: each pattern must be a text of 1 to {max} characters.', kind=kind, max=MAX_PATTERN_LENGTH))
    if '\\' in value or any(ord(c) in BIDI or unicodedata.category(c) == 'Cc' for c in value):
        raise ValueError(say('{kind}: a pattern with a backslash, a control character or a text direction mark is not accepted.', kind=kind))
    if any('\ud800' <= c <= '\udfff' for c in value):
        raise ValueError(say('{kind}: a pattern with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.', kind=kind))
    if value.startswith('/'):
        raise ValueError(say('{kind}: the pattern {pattern} must be relative to the root, without a leading /.', kind=kind, pattern=value))
    segments = (value[:-1] if value.endswith('/') else value).split('/')
    if any(segment in {'', '.', '..'} for segment in segments):
        raise ValueError(say('{kind}: the pattern {pattern} has an empty, "." or ".." segment.', kind=kind, pattern=value))
    return value


def _harness_folders():
    try:
        from .harness import CONFIG_FOLDERS, CONFIG_PATHS
    except ImportError:
        from harness import CONFIG_FOLDERS, CONFIG_PATHS
    return CONFIG_FOLDERS, CONFIG_PATHS


GLOB = re.compile('[*?]')


def _meets(mine, theirs):
    if not GLOB.search(theirs):
        return re.fullmatch(_segment(mine), theirs) is not None
    if not GLOB.search(mine):
        return re.fullmatch(_segment(theirs), mine) is not None
    return True


def _names(segments, path):
    @lru_cache(maxsize=None)
    def ends(mine, theirs, named):
        if theirs == 0:
            return named
        if mine == 0:
            return False
        if segments[mine - 1] == '**':
            return any(ends(mine - 1, rest, named) for rest in range(theirs + 1))
        if path[theirs - 1] == '**':
            return any(ends(rest, theirs - 1, named) for rest in range(mine + 1))
        return (_meets(segments[mine - 1], path[theirs - 1])
                and ends(mine - 1, theirs - 1, named or not GLOB.search(path[theirs - 1])))
    return ends(len(segments), len(path), False)


def folder_form(pattern):
    segments = (pattern[:-1] if pattern.endswith('/') else pattern).split('/')
    while len(segments) > 1 and segments[-1] == '**':
        segments.pop()
    return '/'.join(segments)


def _exclude(value):
    value = _pattern(value, 'exclude')
    segments = folder_form(value).split('/')
    if all(segment == '**' for segment in segments):
        raise ValueError(say('exclude: the pattern {pattern} would leave out the whole root.', pattern=value))
    folders, paths = _harness_folders()
    last = re.compile(_segment(segments[-1]))
    folder = next((name for name in sorted(folders, key=lambda name: (name != '.claude', name)) if last.fullmatch(name)), None)
    folder = folder or next(('/'.join(path) for path in sorted(paths, key=lambda path: (path[0] != '.claude', path)) if _names(tuple(segments), path)), None)
    if folder is not None:
        raise ValueError(say('exclude: the pattern {pattern} may leave out {folder}, a folder a harness reads.', pattern=value, folder=folder))
    return value


def validate_scope(value):
    if not isinstance(value, dict):
        raise ValueError(say('The scope declaration must be a JSON object.'))
    version = value.get('version') if type(value.get('version')) is int else None
    if version not in {1, 2} and 'exclude' in value:
        raise ValueError(say('Incompatible scope version; use version: 1 or 2.'))
    fields = {'version', *KINDS, *(('exclude',) if version == 2 else ())}
    unknown = sorted(str(key) for key in value if key not in fields)
    if unknown:
        sample = ', '.join(repr(key[:60]) if len(key) <= 60 else repr(key[:60]) + '…' for key in unknown[:5])
        if len(unknown) > 5:
            raise ValueError(say('Unknown field in the scope declaration: {sample} (and {more} more).', sample=sample, more=len(unknown) - 5))
        raise ValueError(say('Unknown field in the scope declaration: {sample}.', sample=sample))
    if version not in {1, 2}:
        raise ValueError(say('Incompatible scope version; use version: 1 or 2.'))
    result, total = {'version': version}, 0
    for kind in (*KINDS, 'exclude') if version == 2 else KINDS:
        patterns = value.get(kind, [])
        if not isinstance(patterns, list):
            raise ValueError(say('{kind} must be a list of patterns.', kind=kind))
        total += len(patterns)
        if total > MAX_PATTERNS:
            raise ValueError(say('The scope declaration takes at most {max} patterns in all.', max=MAX_PATTERNS))
        result[kind] = [_exclude(pattern) if kind == 'exclude' else _pattern(pattern, kind) for pattern in patterns]
        if len(set(map(folder_form, result[kind]) if kind == 'exclude' else result[kind])) != len(result[kind]):
            raise ValueError(say('{kind}: repeated pattern.', kind=kind))
    return result


def _literal(chunk):
    return ''.join('[^/]' if c == '?' else re.escape(c) for c in chunk)


def _leftmost(unit, chunk):
    return f'(?:(?!{chunk}){unit})*{chunk}'


def _segment(segment):
    """Translating each star to .* makes *a*a*a*c backtrack exponentially on a long run of a's."""
    chunks = segment.split('*')
    if len(chunks) == 1:
        return _literal(segment)
    result = _literal(chunks[0])
    for chunk in chunks[1:-1]:
        if chunk[:1] not in {'', '?'}:
            first, rest = re.escape(chunk[0]), _literal(chunk[1:])
            result += f'(?:[^/{first}]|{first}(?!{rest}))*' if rest else f'[^/{first}]*'
            result += first + rest
        elif chunk:
            result += _leftmost('[^/]', _literal(chunk))
    return result + '[^/]*' + _literal(chunks[-1])


def pattern_regex(pattern):
    directory = pattern.endswith('/')
    segments = []
    for segment in (pattern[:-1] if directory else pattern).split('/'):
        if not (segment == '**' and segments and segments[-1] == '**'):
            segments.append(segment)
    if directory and segments[-1] == '**':
        directory = False
    groups = [[]]
    for segment in segments:
        if segment == '**':
            groups.append([])
        else:
            groups[-1].append(segment)

    def sequence(chunk):
        return ''.join('/' + _segment(segment) for segment in chunk)

    result = sequence(groups[0])
    if len(groups) > 1:
        for chunk in groups[1:-1]:
            # Anchor the last glob to the segment end so _leftmost cannot accept a prefix.
            result += _leftmost('/[^/]+', sequence(chunk) + '(?![^/])')
        result += '(?:/[^/]+)*' + sequence(groups[-1]) if groups[-1] else '(?:/[^/]+)+'
    if directory:
        result += '(?:/[^/]+)*'
    return result


def matches(pattern, relative):
    return re.fullmatch(pattern_regex(pattern), '/' + relative) is not None


class Declaration:
    def __init__(self, scope, root=None):
        self.patterns = [{'kind': kind, 'pattern': pattern, 'references': 0, 'files': 0, **({'root': root} if root else {})}
                         for kind in KINDS for pattern in scope[kind]]
        self.absorbing = self._group(ABSORBING)
        self.starting = self._group(STARTING)

    def _group(self, kinds):
        indexes = [index for index, item in enumerate(self.patterns) if item['kind'] in kinds]
        if not indexes:
            return None
        return re.compile('|'.join(f'(?P<p{index}>{pattern_regex(self.patterns[index]["pattern"])})' for index in indexes))

    def first(self, group, relatives):
        found = None
        for relative in relatives:
            match = group.fullmatch('/' + relative) if group is not None and relative else None
            if match:
                index = int(match.lastgroup[1:])
                found = index if found is None else min(found, index)
        return found


class Exclusion:
    def __init__(self, patterns, root=None):
        self.items = [{'pattern': pattern, 'folders': 0, 'references': 0, **({'root': root} if root else {})} for pattern in patterns]
        self.group = re.compile('|'.join(f'(?P<p{index}>{pattern_regex(folder_form(pattern))})' for index, pattern in enumerate(patterns))) if patterns else None

    def first(self, relative):
        match = self.group.fullmatch('/' + relative) if self.group is not None else None
        return self.items[int(match.lastgroup[1:])] if match else None

    def leaves(self, relative, plugin=None):
        item = self.first(relative)
        return None if item is None or harness_folder(relative.split('/'), plugin) else item


def _within(rest, path):
    if path[-1] == '**':
        path = path[:-1]
        if len(rest) <= len(path):
            return False
    elif len(rest) != len(path):
        return False
    return all(theirs == '*' or theirs == mine for mine, theirs in zip(rest, path))


def harness_folder(segments, plugin=None):
    folders, paths = _harness_folders()
    for start, name in enumerate(segments):
        if name not in folders and (plugin is None or not any(path[0] == name for path in paths) or not plugin(start)):
            continue
        for path in paths:
            if path[0] == name and _within(segments[start:], path):
                return '/'.join(path)
    return None
