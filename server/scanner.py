from __future__ import annotations

import hashlib
import json
import os
import posixpath
import re
import stat
import traceback
from array import array
from bisect import bisect_left, bisect_right
from collections import deque
from contextlib import contextmanager
from itertools import chain as chained
from pathlib import Path, PurePosixPath
from statistics import median_low
from urllib.parse import unquote, urlsplit

try:
    from . import harness, project_marks
    from .scope import Declaration, Exclusion, harness_folder, pattern_regex, validate_scope
    from .texts import number, of, say
except ImportError:
    import harness
    import project_marks
    from scope import Declaration, Exclusion, harness_folder, pattern_regex, validate_scope
    from texts import number, of, say

EXCLUDED = {'.git', 'node_modules', '.venv', 'venv', '__pycache__', 'dist', 'build', 'target', '.cache', '.next', '.local-state', '.tmp-suites', '.pytest_cache', 'coverage'}
TEXT = {'.md', '.markdown', '.mdc', '.txt', '.json', '.yaml', '.yml', '.toml'}
SERVER_DIR = os.path.dirname(os.path.abspath(__file__))
MAX_FILES = 20000
MAX_ROOTS = 12
MAX_LOOKUP = 200_000
MAX_BYTES = 1024 * 1024
MAX_TEXT_TOTAL = 32 * 1024 * 1024
MAX_EDGES = 100_000
LIST_TEXT = frozenset({'.md', '.mdc'})
MAX_EXTERNAL_TEXT = 8 * 1024 * 1024
MAX_EXTERNAL_EDGES = 20_000
ENTRY = {'AGENTS.md', 'CLAUDE.md'}
HIGH_FANOUT = 12
DOCUMENTS = {'.md', '.markdown', '.txt'}
MAX_CANDIDATES = 20
RESOLUTION_MODES = ('file', 'frontmatter-name', 'skill', 'root', 'root-dot', 'root-up', 'extension', 'skill-basename', 'skill-suffix', 'basename', 'suffix')
NAME_STEP = frozenset({'skill-basename', 'skill-suffix', 'basename', 'suffix'})
CONVENTION_NAMES = frozenset({'AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GEMINI.md', 'SKILL.md', 'README.md', 'settings.json', 'settings.local.json',
                              'plugin.json', 'hooks.json', '.mcp.json', 'agent-architecture.json', 'package.json'})
MARKDOWN = {'.md', '.markdown', '.mdc'}
FRONTMATTER_MAX_LINES = 200
FRONTMATTER_MAX_BYTES = 16 * 1024
YAML_NULL = {'~', 'null', 'Null', 'NULL'}
TEST_ID = re.compile(r'(.*?\.[^\W_]+)::')
EXTENSION = re.compile(r'\.[^\W_]+$')
NAME_FORMS = {'path': {'name', 'word'}, 'markdown': {'word'}, 'markdown-reference': {'word'}}
PROBE_LEVELS = 3
IGNORED_REASONS = ('variable', 'template', 'elision', 'code', 'manifest-key', 'fenced', 'cut', 'txt', 'too-long', 'shell', 'convention-name')
MAX_REFERENCE_BYTES = 4096
MAX_WRITTEN_BYTES = 64 * 1024
MAX_HEADER_BYTES = 8 * 1024 * 1024
HEADER_FIRST_BLOCK = 512
HEADER_CLOSE = re.compile(rb'\n---[ \t]*\r?\n')
MANIFEST_KEYS = {'path', 'file', 'entry', 'entrypoint', 'source', 'target', 'skills', 'instructions', 'memory', 'manifest'}
LINE_BREAKS = frozenset('\n\r\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029')
LINK_SYNTAX = frozenset({'markdown', 'markdown-reference', 'wiki', 'path', 'import', 'manifest'})
KEYED_MANIFESTS = {'marketplace.json', 'gemini-extension.json'}
SHELL_LANGUAGES = {'sh', 'bash', 'zsh', 'shell', 'console', 'terminal', 'sh-session', 'shell-session', 'powershell', 'pwsh', 'fish'}
FENCE = re.compile(r' {0,3}(`{3,}|~{3,})(.*)')
TEMPLATE = re.compile(r'(?<![^\W_])(?:YYYY|AAAA|N{2,}|X{2,})(?![^\W_])')
ELISION_START = re.compile(r'(?:…|\.\.\.)/')
ELISION_PARTS = {'…', '...'}
LINE_EXTENSIONS = 'md|markdown|json|yaml|yml|toml|txt|py|sh|ts|js'
# Keep the address group flat to bound backtracking on long lists of line numbers.
LINE_SUFFIX = re.compile(rf'(.*\.(?:{LINE_EXTENSIONS})):([\d,-]+)')
PROSE_CUT = frozenset('*<$[{')
LEGACY_MESSAGES = {'broken': 'Target not found: {raw}',
                   'unresolved-name': 'A name written without a folder matches no inventoried file: {raw}. '
                                      'It may be a runtime artifact, an example or a placeholder; it is not treated as a broken path.'}
INVENTORY_LIMIT = {
    (False, False): 'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; '
                    'folders not read: {unread}; items left out of the inventory: {omitted}. '
                    'The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. '
                    'Open a subfolder for a complete scan.',
    (True, False): 'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; '
                   'folders not read: {unread}; items left out of the inventory: at least {omitted}. '
                   'The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. '
                   'Open a subfolder for a complete scan.',
    (False, True): 'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; '
                   'folders not read: {unread}; items left out of the inventory: {omitted}. '
                   'Entry or skill files (AGENTS.md, CLAUDE.md, SKILL.md) left out: {entries}, such as {example}. '
                   'The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. '
                   'Open a subfolder for a complete scan.',
    (True, True): 'Inventory limit reached in {root} ({budget} items per root in this workspace): folders read in part: {partial}; '
                  'folders not read: {unread}; items left out of the inventory: at least {omitted}. '
                  'Entry or skill files (AGENTS.md, CLAUDE.md, SKILL.md) left out: {entries}, such as {example}. '
                  'The cut affects both sides: findings may be missing in those folders, and references into them are checked only for existence. '
                  'Open a subfolder for a complete scan.',
}
KEEP = {'resolved', 'unscanned', 'excluded', 'declared'}
PLACEHOLDER_RANK = {'declared': 0, 'unverified': 1, 'missing': 2}


class Candidates(list):
    def __init__(self, listed, total, hidden):
        super().__init__(listed)
        self.total, self.hidden = total, hidden


EXCERPT = 500


def excerpt(stripped, at, size):
    if len(stripped) <= EXCERPT:
        return stripped
    at = min(max(at, 0), len(stripped))
    start = max(0, at - 200)
    if at + size > start + EXCERPT - 2:
        start = min(at, max(0, at + size - (EXCERPT - 2)))
    end = start + EXCERPT - (start > 0)
    if end < len(stripped):
        end -= 1
    return ('…' if start > 0 else '') + stripped[start:end] + ('…' if end < len(stripped) else '')


IMPORT = re.compile(r'(?:^|\s)@((?:[\w.~/-]+/)?[\w.-]+\.(?:md|txt|json))(?![\w@/-]|\.[\w/-])')
DEFINITION = re.compile(r'\s{0,3}\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))(?:\s+["\'(].*)?\s*')
WRITTEN_DESTINATION = re.compile(r'\]\(\s*(?:<([^<>\n]+)>|((?:[^\s()]|\([^()]*\))+))')
# Exclude each opening delimiter from its own span to avoid rescanning long malformed lines.
INLINE_LINK = re.compile(r'!?\[[^\[\]]*\]\(\s*(?:<([^<>]+)>|((?:[^\s()]|\([^()]*\))+))(?:\s+(?:"[^"\n]*"|\'[^\'\n]*\'|\([^()\n]*\)))?\s*\)')
LINK_TAIL = re.compile(INLINE_LINK.pattern.replace(r'!?\[[^\[\]]*\]\(', r'[^\[\]]*\]\(', 1))
ATX_HEADING = re.compile(r' {0,3}#{1,6}(?:[ \t]|$)')
SETEXT_UNDERLINE = re.compile(r' {0,3}(?:=+|-+)[ \t]*$')
THEMATIC_BREAK = re.compile(r' {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$')
HTML_START = re.compile(r' {0,3}<')
LIST_MARKER = re.compile(r'[ \t]*(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)')
QUOTE_MARKER = re.compile(r' {0,3}>[ \t]?')


def link_label(text):
    return ' '.join(text.split()).casefold()


def line_address(text):
    return all(re.fullmatch(r'\d+(?:-\d+)?', part) for part in text.split(','))


def printable(text):
    return text.encode('utf-8', 'backslashreplace').decode('utf-8')


SURROGATE_ESCAPE = re.compile(r'\\u[dD][89a-fA-F]')


class Escaped(str):
    """Preserve the distinction between a lone surrogate and a literal escape when resolving paths."""
    __slots__ = ()


def printable_json(value, text=None):
    def clean(item):
        shown = printable(item)
        return item if shown == item else Escaped(shown)

    if text is not None and not SURROGATE_ESCAPE.search(text):
        return value
    if isinstance(value, str):
        return clean(value)
    pending = [value]
    while pending:
        holder = pending.pop()
        if isinstance(holder, dict):
            items = list(holder.items())
            holder.clear()
            for key, item in items:
                holder[clean(key)] = clean(item) if isinstance(item, str) else item
                pending.append(item)
        elif isinstance(holder, list):
            for index, item in enumerate(holder):
                if isinstance(item, str):
                    holder[index] = clean(item)
                else:
                    pending.append(item)
    return value


def utf8(text):
    if isinstance(text, Escaped):
        return False
    try:
        text.encode('utf-8')
    except UnicodeEncodeError:
        return False
    return True


def too_long(raw):
    if len(raw) <= MAX_REFERENCE_BYTES // 4:
        return False
    return len(raw.encode('utf-8', 'surrogatepass')) > MAX_WRITTEN_BYTES or address_bytes(raw) > MAX_REFERENCE_BYTES


def address_bytes(raw):
    address = raw.strip().split('#', 1)[0].split('?', 1)[0].split('::', 1)[0]
    head, colon, tail = address.rpartition(':')
    if colon and tail and line_address(tail):
        address = head
    return len(unquote(address).encode('utf-8', 'surrogatepass'))


def code_wikilink(address):
    first = address.split(None, 1)[0] if address.strip() else ''
    return (any(char in address for char in '$"=<>{}`\\^') or re.fullmatch(r':\w+:', address) is not None
            or not any(char.isalnum() for char in address)
            or first == '!' or re.fullmatch(r'-[A-Za-z]', first) is not None or ("'" in address and ',' in address))


def soft_reason(raw, fence, form, code=False):
    written = raw.split('#')[0]
    if code:
        return 'code'
    if '$' in raw:
        return 'variable'
    if TEMPLATE.search(written):
        return 'template'
    if any(part in ELISION_PARTS for part in written.split('/')[1:]):
        return 'elision'
    if fence == 'other' or (fence == 'shell' and form != 'path'):
        return 'fenced'
    return None


DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW


@contextmanager
def pinned_directory(path):
    """Callers must supply an absolute path without '..'. Open each child relative to its pinned parent."""
    directory = os.open('/', DIRECTORY_FLAGS)
    try:
        for part in Path(path).parts[1:]:
            child = os.open(part, DIRECTORY_FLAGS, dir_fd=directory)
            os.close(directory)
            directory = child
        yield directory
    finally:
        os.close(directory)


@contextmanager
def open_regular_file(path):
    path = Path(path)
    if not path.is_absolute() or '..' in path.parts:
        raise ValueError(say('The file must have a normalized absolute path.'))
    with pinned_directory(path.parent) as directory:
        descriptor = os.open(path.name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            raise ValueError(say('Listed, but not read: it is not a regular file.'))
        with os.fdopen(descriptor, 'rb', closefd=False) as stream:
            yield stream
    finally:
        os.close(descriptor)


def embedded_scope(root):
    try:
        with open_regular_file(Path(root) / 'agent-architecture.json') as stream:
            data = stream.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            return None
        manifest = json.loads(data.decode('utf-8').replace('\r\n', '\n').replace('\r', '\n'))
        return validate_scope(manifest['scope']) if isinstance(manifest, dict) and 'scope' in manifest else None
    except (OSError, ValueError, RecursionError):
        return None


def json_string_locations(text):
    decoder = json.JSONDecoder()
    cursor = 0

    def whitespace():
        nonlocal cursor
        while cursor < len(text) and text[cursor].isspace():
            cursor += 1

    def value(route):
        nonlocal cursor
        whitespace()
        if text[cursor] == '{':
            cursor += 1
            whitespace()
            while text[cursor] != '}':
                key, cursor = decoder.raw_decode(text, cursor)
                whitespace()
                cursor += 1
                yield from value((*route, key))
                whitespace()
                if text[cursor] != ',':
                    break
                cursor += 1
                whitespace()
            cursor += 1
        elif text[cursor] == '[':
            cursor += 1
            whitespace()
            index = 0
            while text[cursor] != ']':
                yield from value((*route, index))
                index += 1
                whitespace()
                if text[cursor] != ',':
                    break
                cursor += 1
                whitespace()
            cursor += 1
        else:
            offset = cursor
            item, cursor = decoder.raw_decode(text, cursor)
            if isinstance(item, str):
                yield route, item, offset

    yield from value(())


def parsed_json(text):
    if text is None:
        return None
    try:
        data = printable_json(json.loads(text), text)
        locations = list(json_string_locations(text))
    except (ValueError, RecursionError):
        return None
    if SURROGATE_ESCAPE.search(text):
        locations = [(tuple(printable_json(key) if isinstance(key, str) else key for key in route), item, offset)
                     for route, item, offset in locations]
    return data, locations, [match.start() for match in re.finditer('\n', text)]


def plugin_patterns(plugin, nodes, texts):
    parsed = parsed_json(texts.get(plugin + '/' + harness.PLUGIN_MANIFEST))
    skills = nodes.get(plugin + '/skills')
    folder = skills is not None and (skills['kind'] == 'symlink' or skills['kind'] == 'directory' and skills['status'] == 'resolved')
    return harness.plugin_rules(parsed[0] if parsed else None, harness.plugin_fields(*parsed[:2]) if parsed else [], folder)


def regular(entry):
    try:
        return entry.is_file(follow_symlinks=False)
    except OSError:
        return False


def plugin_folder(root, relative, index):
    folder = os.path.join(root, *relative.split('/')[:index], harness.PLUGIN_MANIFEST.split('/')[0])
    try:
        return stat.S_ISDIR(os.lstat(folder).st_mode) and stat.S_ISREG(os.lstat(os.path.join(folder, 'plugin.json')).st_mode)
    except OSError:
        return False


def executable(path):
    try:
        mode = os.lstat(path).st_mode
    except OSError:
        return True
    return not stat.S_ISREG(mode) or bool(mode & stat.S_IXUSR)


def line_count(text):
    return text.count('\n') + (0 if not text or text.endswith('\n') else 1)


def line_bytes(data, lines):
    wanted, found = sorted(lines), {}
    if not wanted:
        return found
    for number, match in enumerate(re.finditer(rb'\r\n|\n|\r', data), 1):
        if number in wanted:
            found[str(number)] = match.end()
            if number == wanted[-1]:
                break
    return found


def within(path: Path, parent: Path) -> bool:
    return path == parent or parent in path.parents


def below(path: str, root: str):
    prefix = root if root.endswith('/') else root + '/'
    return path[len(prefix):] if path.startswith(prefix) else None


def identity(*parts):
    return hashlib.sha256('\0'.join(map(str, parts)).encode()).hexdigest()[:20]


def is_entry(node):
    return node['kind'] == 'entry' and node['id'].rsplit('/', 1)[-1] in ENTRY


def kind(path, parts=None):
    if path.name in harness.INSTRUCTION_NAMES:
        return 'entry'
    if path.name == 'SKILL.md':
        return 'skill'
    if path.name in {'agent-architecture.json', '.mcp.json', 'plugin.json', 'manifest.json'}:
        return 'manifest'
    parts = path.parts if parts is None else parts
    if path.suffix == '.md' and any(parts[index] == '.claude' and parts[index + 1] == 'agents' for index in range(len(parts) - 2)):
        return 'agent'
    if any(p.lower() in {'memory', 'memoria', 'memória', 'memories'} for p in parts):
        return 'memory'
    return 'file'


QUOTED_BODY = {'"': re.compile(r'(?:[^"\\]|\\.)*'), "'": re.compile(r"(?:[^']|'')*")}
FLOW_SIGNIFICANT = re.compile(r'["\'\[\]{}#]')
MAX_FLOW_DEPTH = 64


def _advance(text, quote, depth):
    index = 0
    while True:
        if quote is not None:
            index = QUOTED_BODY[quote].match(text, index).end()
            if index >= len(text) or text[index] != quote:
                return quote, depth, None
            index, quote = index + 1, None
            if not depth:
                return None, 0, index
            continue
        found = FLOW_SIGNIFICANT.search(text, index)
        if found is None:
            return None, depth, None
        char, at = found[0], found.start()
        index = at + 1
        if char in '[{':
            depth += 1
            if depth > MAX_FLOW_DEPTH:
                return None, -1, None
        elif char in ']}':
            depth -= 1
            if depth <= 0:
                return None, 0, index
        elif char == '#':
            if at == 0 or text[at - 1] in ' \t':
                return None, depth, None
        else:
            back = at - 1
            while back >= 0 and text[back] in ' \t':
                back -= 1
            if back < 0 or text[back] in '[{,:':
                quote = char


def _unescape(match, invalid):
    if match[1] not in '\\"/':
        invalid.append(match[1])
    return match[1]


def _scalar(value):
    if not value:
        return None
    first = value[0]
    if first in '"\'':
        _, _, end = _advance(value[1:], first, 0)
        if end is None:
            return None
        rest = value[1 + end:]
        trailing = rest.lstrip(' \t')
        if trailing and not (trailing[0] == '#' and len(trailing) < len(rest)):
            return None
        text = value[1:end]
        if first == "'":
            text = text.replace("''", "'")
        elif '\\' in text:
            invalid = []
            text = re.sub(r'\\(.)', lambda match: _unescape(match, invalid), text)
            if invalid:
                return None
        return text.strip(' \t') or None
    if first in '[]{}#&*!|>%@`,' or (first in '-?:' and (len(value) == 1 or value[1] in ' \t')):
        return None
    comment = re.search(r'[ \t]#', value)
    text = (value[:comment.start()] if comment else value).strip(' \t')
    if re.search(r':(?:[ \t]|$)', text) or text in YAML_NULL:
        return None
    return text or None


def frontmatter(text):
    head = text[:FRONTMATTER_MAX_BYTES + 1]
    size = 0
    if head.startswith('\ufeff'):
        head, size = head[1:], 3
    lines = head.split('\n', FRONTMATTER_MAX_LINES)
    if lines[0].rstrip(' \t') != '---':
        return None
    size += len(lines[0].encode())
    state, keys = None, []
    for line in lines[1:FRONTMATTER_MAX_LINES]:
        size += 1 + len(line.encode())
        if size > FRONTMATTER_MAX_BYTES:
            return None
        if line.rstrip(' \t') == '---':
            return keys if state is None else None
        if state is not None:
            quote, depth, end = _advance(line, *state)
            if depth < 0:
                return None
            state = None if end is not None else (quote, depth)
            continue
        if not line or line[0] in ' \t#':
            continue
        colon = re.search(r':(?=[ \t]|$)', line)
        if colon is None:
            continue
        key, value = line[:colon.start()], line[colon.end():].strip(' \t')
        if value[:1] in {'"', "'", '[', '{'}:
            quote, depth, end = _advance(value[1:], value[0], 0) if value[0] in '"\'' else _advance(value, None, 0)
            if depth < 0:
                return None
            if end is None:
                state = (quote, depth)
        keys.append((key, value, state is not None))
    return None


def declared_name(text):
    keys = frontmatter(text)
    names = [None if continued else _scalar(value) for key, value, continued in keys or () if key == 'name']
    return names[0] if len(names) == 1 else None


FRONTMATTER_FIELDS = {'paths': 'paths', 'globs': 'globs', 'alwaysApply': 'alwaysApply', 'description': 'description',
                      'trigger': 'trigger', 'name': 'name', 'disable-model-invocation': 'disableModelInvocation'}
FRONTMATTER_LISTS = frozenset({'paths', 'globs'})
FRONTMATTER_FLAGS = frozenset({'alwaysApply', 'disable-model-invocation'})
MAX_FRONTMATTER_ITEMS = 50
MAX_FRONTMATTER_ITEM = 300


def _blocks(text):
    head = text[:FRONTMATTER_MAX_BYTES + 1].lstrip('﻿')
    blocks, current = {}, None
    for line in head.split('\n', FRONTMATTER_MAX_LINES)[1:FRONTMATTER_MAX_LINES]:
        if line.rstrip(' \t') == '---':
            break
        if line and line[0] not in ' \t#-':
            colon = re.search(r':(?=[ \t]|$)', line)
            current = line[:colon.start()] if colon else None
            if current is not None:
                blocks.setdefault(current, [])
        elif current is not None and line.strip(' \t') and not line.lstrip(' \t').startswith('#'):
            blocks[current].append(line)
    return blocks


def _item(text):
    text = text.strip(' \t')
    if text[:1] in {'"', "'"}:
        if len(text) < 2 or text[-1] != text[0]:
            return None
        return text[1:-1].replace("''", "'") if text[0] == "'" else text[1:-1]
    comment = re.search(r'[ \t]#', text)
    return (text[:comment.start()] if comment else text).strip(' \t')


def _items(value):
    if value.startswith('['):
        _, depth, end = _advance(value, None, 0)
        if end is None or depth or value[end:].strip(' \t')[:1] not in {'', '#'}:
            return None
        value = value[1:end - 1]
    else:
        comment = re.search(r'(?:^|[ \t])#', value)
        value = value[:comment.start()] if comment else value
    parts, current, quote, depth = [], '', None, 0
    for char in value:
        if quote is None and char == ',' and not depth:
            parts.append(current)
            current = ''
            continue
        if quote is None and char in '"\'':
            quote = char
        elif char == quote:
            quote = None
        elif quote is None and char in '{}':
            depth += 1 if char == '{' else -1
        current += char
    if quote is not None or depth:
        return None
    items = [_item(part) for part in parts + [current]]
    return None if any(item is None for item in items) else [item for item in items if item]


def _patterns(value, continued, block):
    if continued:
        return None
    if not block and (not value or value in YAML_NULL):
        return []
    if value:
        items = _items(value)
    elif block and all(line.lstrip(' \t').startswith('- ') or line.strip(' \t') == '-' for line in block):
        items = [_item(line.lstrip(' \t')[1:]) for line in block]
        items = None if any(item is None for item in items) else [item for item in items if item]
    else:
        return None
    if items is None or len(items) > MAX_FRONTMATTER_ITEMS or any(len(item) > MAX_FRONTMATTER_ITEM for item in items):
        return None
    return items


def frontmatter_fields(text):
    keys = frontmatter(text)
    if not keys:
        return None
    found = {}
    for key, value, continued in keys:
        if key in FRONTMATTER_FIELDS:
            found.setdefault(key, []).append((value, continued))
    if not found:
        return None
    blocks = _blocks(text)
    result = {}
    for key, name in FRONTMATTER_FIELDS.items():
        if key not in found:
            continue
        if len(found[key]) > 1:
            result[name] = None
            continue
        value, continued = found[key][0]
        if key in FRONTMATTER_LISTS:
            result[name] = _patterns(value, continued, blocks.get(key))
        elif key in FRONTMATTER_FLAGS:
            scalar = None if continued else _scalar(value)
            result[name] = {'true': True, 'false': False}.get(scalar.lower()) if scalar else None
        elif key == 'description':
            empty = value in {'', '""', "''"} or value in YAML_NULL
            result[name] = not empty or bool(blocks.get(key)) if value[:1] not in {'|', '>'} else bool(blocks.get(key))
        else:
            result[name] = None if continued else _scalar(value)
    return result


_frontmatter_rules = None


def rule_frontmatter(path, text):
    global _frontmatter_rules
    if PurePosixPath(path).suffix.lower() not in MARKDOWN:
        return None
    fields = frontmatter_fields(text)
    if fields is None:
        return None
    if _frontmatter_rules is None:
        patterns = {pattern[3:] if pattern.startswith('**/') else pattern
                    for table in harness.TABLES.values() for rule in table['rules'] if rule['anchor'] != 'memory'
                    for pattern in rule['patterns'] if PurePosixPath(pattern).suffix in MARKDOWN}
        patterns.update(pattern for items in _external().EXTRA_PATTERNS.values() for pattern in items)
        _frontmatter_rules = re.compile('|'.join(f'(?:{pattern_regex(pattern)})' for pattern in sorted(patterns)))
    parts = path.split('/')
    return fields if any(_frontmatter_rules.fullmatch('/' + '/'.join(parts[index:])) for index in range(len(parts) - 1, 0, -1)) else None


_sized_names = None


def sized_names():
    global _sized_names
    if _sized_names is None:
        names = {pattern.rsplit('/', 1)[-1] for table in harness.TABLES.values() for rule in table['rules']
                 if rule['anchor'] in LABEL_ANCHORS for pattern in rule['patterns']}
        _sized_names = frozenset(name for name in names if not re.search(r'[*?\[]', name) and PurePosixPath(name).suffix.lower() not in TEXT)
    return _sized_names


def _external():
    try:
        from . import external
    except ImportError:
        import external
    return external


def references(text, suffix, manifest=True, ignored=None):
    for raw, source, line, evidence, _, _ in extract(text, suffix, manifest, ignored):
        yield raw, source, line, evidence


def fence_contexts(lines):
    count = len(lines)
    closers = [None] * count
    for index, line in enumerate(lines):
        stripped = line.strip()
        if len(stripped) >= 3 and stripped[0] in '`~' and stripped.count(stripped[0]) == len(stripped):
            expanded = line.expandtabs(4)
            closers[index] = (stripped[0], len(stripped), len(expanded) - len(expanded.lstrip()))
    longest = {(char, limit): [0] * (count + 1) for char in '`~' for limit in range(3, 7)}
    for index in range(count - 1, -1, -1):
        for values in longest.values():
            values[index] = values[index + 1]
        if closers[index]:
            char, size, indent = closers[index]
            for limit in range(max(3, indent), 7):
                values = longest[(char, limit)]
                values[index] = max(values[index], size)
    contexts = [None] * count
    index = 0
    while index < count:
        marker = FENCE.fullmatch(lines[index])
        if marker:
            char, size = marker[1][0], len(marker[1])
            limit = len(lines[index]) - len(lines[index].lstrip(' ')) + 3
        if marker and not (char == '`' and '`' in marker[2]) and longest[(char, limit)][index + 1] >= size:
            info = marker[2].strip().split(None, 1)
            language = info[0].strip('{}.').lower() if info else ''
            context = 'shell' if not language or language in SHELL_LANGUAGES else 'other'
            contexts[index] = 'fence'
            index += 1
            while not (closers[index] and closers[index][0] == char and closers[index][1] >= size and closers[index][2] <= limit):
                contexts[index] = context
                index += 1
            contexts[index] = 'fence'
        index += 1
    return contexts


def frontmatter_lines(lines):
    if lines and lines[0].lstrip('﻿').rstrip(' \t') == '---':
        for index in range(1, min(len(lines), FRONTMATTER_MAX_LINES)):
            if lines[index].rstrip(' \t') == '---':
                return index + 1
    return 0


def outside_code(text):
    return re.sub(r'`[^`]*`', '', text.replace('\\|', ''))


def wrapped_links(lines, contexts):
    found = {}
    if contexts is None:
        return found
    start = frontmatter_lines(lines)
    content, depth, listed = [], [], []
    for index, line in enumerate(lines):
        at, level = 0, 0
        while (marker := QUOTE_MARKER.match(line, at)) is not None:
            at, level = marker.end(), level + 1
        body = line[at:]
        listed.append(bool(LIST_MARKER.match(body)) or bool(
            index and listed[-1] and body.strip() and content[-1].strip() and depth[-1] == level))
        content.append(body)
        depth.append(level)
    for index in range(start, len(lines) - 1):
        first, second = content[index], content[index + 1]
        if contexts[index] or contexts[index + 1] or not first.strip() or not second.strip() or depth[index] != depth[index + 1]:
            continue
        if '|' in outside_code(first) or '|' in outside_code(second):
            continue
        if any(len(text.expandtabs(4)) - len(text.expandtabs(4).lstrip(' ')) >= 4 and not listed[at]
               for at, text in ((index, first), (index + 1, second))):
            continue
        if THEMATIC_BREAK.match(first) or SETEXT_UNDERLINE.match(first):
            continue
        marker = LIST_MARKER.match(first)
        text = first[marker.end():] if marker else first
        if ATX_HEADING.match(text) or HTML_START.match(text) or DEFINITION.fullmatch(first):
            continue
        if (LIST_MARKER.match(second) or ATX_HEADING.match(second) or SETEXT_UNDERLINE.match(second) or THEMATIC_BREAK.match(second)
                or HTML_START.match(second) or DEFINITION.fullmatch(second)):
            continue
        opening = first.rfind('[')
        if opening < 0 or ']' in first[opening:] or (opening and first[opening - 1] in '\\[') or first[:opening].count('`') % 2:
            continue
        rest = second.lstrip()
        tail = LINK_TAIL.match(rest)
        if tail is None or (first[opening:].count('`') + rest[:rest.index(']')].count('`')) % 2:
            continue
        column = len(lines[index + 1]) - len(rest) + (tail.start(1) if tail[1] else tail.start(2))
        found[index + 1] = (tail[1] or tail[2], column)
    return found


def masked(text, spans):
    parts, cursor = [], 0
    for start, end in sorted(spans):
        parts += [text[cursor:start], ''.join(char if char in LINE_BREAKS else ' ' for char in text[start:end])]
        cursor = end
    return ''.join(parts) + text[cursor:]


def extract(text, suffix, manifest=True, ignored=None, hidden=()):
    ignored = {} if ignored is None else ignored

    def skip(reason):
        ignored[reason] = ignored.get(reason, 0) + 1

    lower = suffix.lower()
    data = lower == '.txt'
    written = text.splitlines()
    lines = masked(text, hidden).splitlines() if hidden else written
    contexts = fence_contexts(lines) if lower in MARKDOWN else None
    wrapped = wrapped_links(lines, contexts)
    definitions, own = {}, {}
    for n, line in enumerate(lines, 1):
        m = DEFINITION.fullmatch(line)
        if m:
            own[n] = m[2] or m[3]
            if not (contexts and contexts[n - 1]):
                definitions.setdefault(link_label(m[1]), own[n])
    for n, line in enumerate(lines, 1):
        context = contexts[n - 1] if contexts else None
        if context == 'fence':
            continue
        seen = set()
        found = [(wrapped[n - 1][0], 'markdown', wrapped[n - 1][1])] if n - 1 in wrapped else []
        for m in INLINE_LINK.finditer(line):
            found.append((m[1] or m[2], 'markdown', m.start(1) if m[1] else m.start(2)))
        definition = DEFINITION.fullmatch(line) if n in own else None
        if definition:
            found.append((own[n], 'markdown-reference', definition.start(2) if definition[2] else definition.start(3)))
        for m in re.finditer(r'(?<!!)\[([^\[\]]+)\](?:\[([^\[\]]*)\])?(?!\()', line):
            if definition and m.start() == definition.start(1) - 1:
                continue
            label = link_label(m[2] or m[1])
            if label in definitions:
                found.append((definitions[label], 'markdown-reference', m.start()))
        codes = set()
        for m in re.finditer(r'\[\[([^\[\]|]+)(?:\|[^\[\]]+)?\]\]', line):
            content = m[1]
            if content.endswith('\\') and len(m[0]) > len(content) + 4:
                content = content[:-1]
            content = content.strip()
            if not content:
                continue
            if code_wikilink(content.split('#')[0].strip()):
                codes.add(content)
            found.append((content, 'wiki', m.start(1)))
        spans = []
        for m in re.finditer(r'`([^`\n]+)`', line):
            spans.append(m.span())
            raw = m[1].strip()
            at = m.start(1) + len(m[1]) - len(m[1].lstrip())
            if raw.startswith('@'):
                raw, at = raw[1:], at + 1
            if too_long(raw):
                skip('too-long')
                continue
            if re.search(r'\s', raw):
                parts = raw.split(None, 1)
                if len(parts) != 2 or not parts[1].startswith('§'):
                    continue
                raw = parts[0]
            # Splitting at whitespace first prevents quadratic backtracking on repeated 'a.md#' prefixes.
            named = re.fullmatch(rf'[^\s]+\.(?:{LINE_EXTENSIONS})(?:#[^\s]+|::[^\s]+|:([\d,-]+))?', raw)
            if named and named[1] is not None and not line_address(named[1]):
                named = None
            if named or (re.match(r'^(?:\./|\.\./|~/|/)', raw) and not re.search(r'[=*{}<>]', raw)):
                found.append((raw, 'path', at))
        for m in IMPORT.finditer(line):
            code_span = context is not None or any(start <= m.start(1) < end for start, end in spans)
            found.append((m[1], 'path' if code_span else 'import', m.start(1)))
        url_spans = [m.span() for m in re.finditer(r'\b[a-zA-Z][a-zA-Z0-9+.-]*://[^\s<>`]+', line)]
        for m in re.finditer(r'(?<![\w`(/.])((?:…|\.\.\.)/[\w./-]+|(?:\./|\.\./|~/)[\w./-]+|/[\w.-]+/[\w./-]+)', line):
            if any(start <= m.start() < end for start, end in url_spans):
                continue
            if too_long(m[1]):
                skip('too-long')
                continue
            if not any(m[1] in raw for raw, _, _ in found):
                raw = m[1].rstrip('.,;:')
                if line[m.end():m.end() + 1] in PROSE_CUT and not re.search(r'\.\w+$', raw):
                    if not data:
                        skip('cut')
                    continue
                found.append((raw, 'path', m.start(1)))
        stripped = written[n - 1].strip() if found else ''
        lead = len(written[n - 1]) - len(written[n - 1].lstrip()) if found else 0
        for raw, source, at in found:
            if raw not in seen:
                seen.add(raw)
                if data and source in {'wiki', 'path'}:
                    skip('txt')
                    continue
                yield raw, source, n, excerpt(stripped, at - lead, len(raw)), context, source == 'wiki' and raw in codes
    if lower == '.json':
        try:
            json.loads(text)
        except ValueError:
            return
        newlines = [match.start() for match in re.finditer('\n', text)]
        starts, ends = [start for start, _ in sorted(hidden)], [end for _, end in sorted(hidden)]
        for route, value, offset in json_string_locations(text):
            span = bisect_right(starts, offset) - 1
            if span >= 0 and offset < ends[span]:
                continue
            key = next((part for part in reversed(route) if isinstance(part, str)), '')
            if key in MANIFEST_KEYS and value and not value.startswith('-'):
                if not manifest:
                    skip('manifest-key')
                    continue
                yield value, 'manifest', bisect_right(newlines, offset) + 1, excerpt(f'{key}: {value}', len(key) + 2, len(value)), None, False


def structural_observations(edges, signal, endpoints=frozenset()):
    adjacency, reverse, pairs = {}, {}, {}
    for edge in edges:
        if edge['kind'] == 'scope':
            continue
        source, target = edge['source'], edge['target']
        adjacency.setdefault(source, set()).add(target)
        adjacency.setdefault(target, set())
        reverse.setdefault(target, set()).add(source)
        reverse.setdefault(source, set())
        pairs.setdefault((source, target), []).append(edge)
    structure = {'cycles': 0, 'selfReferences': sum(source in targets for source, targets in adjacency.items()),
                 'repeatedReferences': 0, 'highFanout': 0, 'fanoutThreshold': HIGH_FANOUT, 'maxFanout': None}
    for (source, target), references_ in pairs.items():
        counted = [edge for edge in references_
                   if edge['kind'] != 'declared' and (edge['origin'], edge['line'], edge.get('raw')) not in endpoints]
        locations = {(edge['origin'], edge['line']) for edge in counted}
        if len(locations) >= 2:
            structure['repeatedReferences'] += 1
            first = counted[0]
            signal('repeated-reference', say('Reference repeated in {count} evidence locations: {source} → {target}. It may be intentional; it does not prove runtime noise.',
                                              count=len(locations), source=Path(source).name, target=target), first['origin'], first['line'], len(locations), to=target)
    for source, targets in adjacency.items():
        if targets and (structure['maxFanout'] is None or (-len(targets), source) < (-structure['maxFanout']['count'], structure['maxFanout']['node'])):
            structure['maxFanout'] = {'node': source, 'count': len(targets)}
        if len(targets) >= HIGH_FANOUT:
            structure['highFanout'] += 1
            signal('high-fanout', say('Concentration of references: {count} distinct explicit targets (threshold: {threshold}). Review the organization; a count does not prove inefficiency.',
                                       count=len(targets), threshold=HIGH_FANOUT), source, None, len(targets))

    # Iterative Kosaraju avoids Python recursion limits on long instruction chains.
    seen, finished = set(), []
    for start in adjacency:
        if start in seen:
            continue
        seen.add(start)
        stack = [(start, iter(adjacency[start]))]
        while stack:
            current, neighbors = stack[-1]
            neighbor = next(neighbors, None)
            if neighbor is None:
                finished.append(current)
                stack.pop()
            elif neighbor not in seen:
                seen.add(neighbor)
                stack.append((neighbor, iter(adjacency[neighbor])))
    assigned = set()
    for start in reversed(finished):
        if start in assigned:
            continue
        component, pending = set(), [start]
        assigned.add(start)
        while pending:
            current = pending.pop()
            component.add(current)
            for neighbor in reverse[current]:
                if neighbor not in assigned:
                    assigned.add(neighbor)
                    pending.append(neighbor)
        if len(component) < 2:
            continue
        structure['cycles'] += 1
        anchor = min(component)
        target = min(adjacency[anchor] & component)
        evidence = pairs[(anchor, target)][0]
        files = [Path(node).name for node in sorted(component)[:5]]
        sample = ', '.join(files) + (', …' if len(component) > 5 else '')
        signal('cycle', say('Structural cycle: {count} files in a group with a way back through explicit references ({sample}). It does not prove repetition when an agent runs.',
                             count=len(component), sample=sample), evidence['origin'], evidence['line'], len(component), files=files)
    return structure


def account_home():
    try:
        import pwd
        return pwd.getpwuid(os.getuid()).pw_dir
    except (ImportError, KeyError, OSError):
        return None


class InvalidInput(ValueError):
    """Invalid scan arguments or control files can be reported directly to the caller."""


class ReaderError(Exception):
    """Exception messages may contain document text. Report only the type and location."""

    def __init__(self, exc):
        frames = traceback.extract_tb(exc.__traceback__)
        own = [frame for frame in frames if os.path.dirname(os.path.abspath(frame.filename)) == SERVER_DIR] or frames
        self.kind = type(exc).__name__
        self.where = f'{os.path.basename(own[-1].filename)}:{own[-1].lineno}' if own else 'unknown'
        super().__init__(f'{self.kind} in {self.where}')


def scan(root_strings, scope=None, conventions=True, external=False, state_dirs=(), expected=True):
    try:
        scope = validate_scope(scope) if scope is not None else None
    except ValueError as exc:
        raise InvalidInput(of(exc)) from None
    roots = list(dict.fromkeys(str(Path(p).expanduser().resolve(strict=True)) for p in root_strings))
    if len(roots) > MAX_ROOTS:
        raise InvalidInput(say('Open at most {max} folders per workspace.', max=MAX_ROOTS))
    for p in roots:
        if not utf8(p):
            shown = p.encode('utf-8', 'surrogateescape').decode('utf-8', 'backslashreplace')
            raise InvalidInput(say('Folder with a name that is not valid UTF-8: {path}', path=shown))
        if not Path(p).is_dir():
            raise InvalidInput(say('Not a folder: {path}', path=p))
    try:
        model = read(roots, scope, conventions, expected)
        if not external:
            return model
        return with_external(model, _external().collect(roots, state_dirs) if roots else dict(NOTHING_LISTED))
    except Exception as exc:
        raise ReaderError(exc) from exc


def read(roots, scope, conventions=True, expected=True):
    root_paths = [Path(p) for p in roots]
    nodes, edges, issues, signals, texts, objects = {}, [], [], [], {}, []
    pending_text = []
    pending_size = []
    total_bytes = 0
    edge_keys, cut_keys = set(), set()
    unrelated = {'kept': 0, 'omitted': 0}
    def issue(code, message, node=None, line=None, *, discriminator=None, **details):
        parts = (code, message, node, line) + (() if discriminator is None else (discriminator,))
        issues.append({'id': identity(*parts), 'code': code, 'message': message, 'node': node, 'line': line, **details})
    def observe(code, message, node=None, line=None, **details):
        if unrelated['kept'] >= MAX_EDGES:
            unrelated['omitted'] += 1
            return
        unrelated['kept'] += 1
        issue(code, message, node, line, **details)
    def signal(code, message, node=None, line=None, count=None, **details):
        signals.append({'id': identity(code, message, node, line), 'code': code, 'message': message, 'node': node, 'line': line, 'count': count, **details})
    def add_node(p, typ=None, status='resolved'):
        key = str(p)
        memberships = [r for r in roots if within(p, Path(r))]
        owner = max(memberships, key=len) if memberships else None
        if key not in nodes:
            outer = min(memberships, key=len) if memberships else None
            nodes[key] = {'id': key, 'path': key, 'name': p.name or key, 'relative': str(p.relative_to(owner)) if owner else key,
                          'kind': typ or kind(p, (os.path.basename(outer), *(below(key, outer) or '').split('/')) if outer else None),
                          'status': status, 'root': owner, 'roots': memberships}
        return key
    def beyond_cap(source, target, typ, line=0, raw='', origin=None):
        key = (source, target, typ, line, origin or source, raw if typ == 'declared' else '')
        if key in edge_keys or len(edges) < MAX_EDGES:
            return False
        cut_keys.add(key)
        return True

    def add_edge(source, target, typ, line=0, evidence='', raw='', origin=None, resolved_by=None, declared=None, project=None):
        key = (source, target, typ, line, origin or source, raw if typ == 'declared' else '')
        if key in edge_keys:
            return
        if len(edges) >= MAX_EDGES:
            cut_keys.add(key)
            return
        edge_keys.add(key)
        edges.append({'id': identity(*key), 'source': source, 'target': target, 'kind': typ,
                      'line': line, 'evidence': evidence, 'raw': raw, 'origin': origin or source, 'confidence': 'deterministic',
                      'resolvedBy': resolved_by, **({'declared': {'kind': declared['kind'], 'pattern': declared['pattern']}} if declared else {}),
                      **({'otherProject': project} if project else {})})
    def walk_error(exc):
        issue('unreadable', str(exc), exc.filename)
    per_root_budget = max(1, MAX_FILES // max(1, len(root_paths)))
    lookup_dirs, lookup_names, lookup_top = {}, {}, set()
    unlisted = {}
    illegible = {}
    unlistable = set()
    git_entries = {}
    truncated_roots = []
    lookup = {'count': 0, 'complete': True, 'size': 0}
    root_set = set(roots)
    base = os.path.commonpath(roots) if roots else '/'
    base_text = '' if base == '/' else base
    specific_roots = sorted(roots, key=len, reverse=True)
    if scope is not None:
        flagged = Exclusion(scope.get('exclude', ()))
        exclusions = dict.fromkeys(roots, flagged) if flagged.items else {}
    else:
        exclusions = {}
        for root in roots:
            embedded = embedded_scope(root)
            if embedded and embedded.get('exclude'):
                exclusions[root] = Exclusion(embedded['exclude'], root)
    excluded_at = {}
    elsewhere = {}
    kept = {}

    def leaving(holder, key):
        if holder not in exclusions:
            return None
        relative = below(key, holder)
        item = exclusions[holder].first(relative)
        if item is not None and harness_folder(relative.split('/'), lambda index: plugin_folder(holder, relative, index)):
            kept.setdefault(id(item), {}).setdefault(key, relative)
            return None
        return item

    def declared_out(folder, name, key):
        if key in excluded_at:
            return True
        holders = [r for r in specific_roots if folder == r or below(folder, r) is not None]
        item, outer = (None, holders) if key in root_set else (leaving(holders[0], key) if holders else None, holders[1:])
        if item is None:
            for holder in outer:
                other = leaving(holder, key)
                if other is not None:
                    elsewhere[id(other)] = elsewhere.get(id(other), 0) + 1
            return False
        item['folders'] += 1
        excluded_at[key] = item
        return True

    def folder_key(folder):
        if folder == base:
            return ''
        return folder[len(base_text) + 1:] if folder.startswith(base_text + '/') else None

    def child_key(folder, name):
        return f'{folder}/{name}' if folder else name

    def lookup_path(folder, name):
        return f'{base_text}/{folder}/{name}' if folder else f'{base_text}/{name}'

    def owners(path):
        return [r for r in roots if path == r or below(path, r) is not None]

    def holds(folder, name):
        found = lookup_dirs.get(folder)
        return found is not None and (found == name if type(found) is str else name in found)

    def lookup_put(folder, name):
        found = lookup_dirs.get(folder)
        if found is None:
            lookup_dirs[folder] = name
        elif type(found) is str:
            lookup_dirs[folder] = {found, name}
        else:
            found.add(name)

    def held(folder):
        found = lookup_dirs.get(folder)
        return 0 if found is None else 1 if type(found) is str else len(found)

    def lookup_drop(folder, name):
        found = lookup_dirs.get(folder)
        if type(found) is str:
            if found == name:
                del lookup_dirs[folder]
        elif found is not None:
            found.discard(name)

    def in_lookup(path):
        folder = folder_key(os.path.dirname(path))
        return folder is not None and holds(folder, os.path.basename(path))

    def lookup_folders(name):
        found = lookup_names.get(name)
        folders = () if found is None else (found,) if type(found) is str else found[1:]
        return [folder for folder in folders if holds(folder, name)]

    def lookup_add(name, folder):
        found = lookup_names.get(name)
        if found is None:
            lookup_names[name] = folder
        elif type(found) is str:
            lookup_names[name] = [name, found, folder]
        else:
            found.append(folder)
            return found[0]
        return name

    def lookup_files_named(name):
        return [lookup_path(folder, name) for folder in lookup_folders(name)]

    def listing_of(folder, cut):
        listing, bad = [], []
        try:
            with os.scandir(folder) as handle:
                for entry in handle:
                    name = entry.name
                    try:
                        link = entry.is_symlink()
                    except OSError:
                        link = False
                    try:
                        is_dir = entry.is_dir(follow_symlinks=False)
                    except OSError:
                        is_dir = False
                    try:
                        name.encode('utf-8')
                    except UnicodeEncodeError:
                        shown = name.encode('utf-8', 'surrogateescape').decode('utf-8', 'backslashreplace')
                        issue('unreadable', say('A name that is not valid UTF-8, left out of the scan: {name}', name=shown), folder)
                        if cut:
                            lookup['complete'] = False
                        bad.append(2 if link else 1 if is_dir else 0)
                        continue
                    if name == '.git':
                        git_entries[folder] = 'link' if link else 'folder' if is_dir else 'file' if regular(entry) else 'other'
                    if not ((is_dir or link) and name in EXCLUDED or is_dir and exclusions and declared_out(folder, name, os.path.join(folder, name))):
                        listing.append((name, 2 if link else 1 if is_dir else 0))
        except OSError as exc:
            walk_error(exc)
            unlistable.add(folder)
            if cut:
                lookup['complete'] = False
            return None, None
        listing.sort()
        return listing, bad

    def walk(root):
        truncated = False
        root_start = len(nodes)
        parent, name = folder_key(os.path.dirname(str(root))), os.path.basename(str(root))
        if str(root) not in nodes and parent is not None and holds(parent, name):
            lookup_drop(parent, name)
            lookup['size'] -= 1
        level = [nodes[add_node(root, 'directory')]]
        while level:
            following = []
            for item in level:
                if type(item) is dict:
                    folder = item['id']
                    at = '' if folder == base else item['relative'] if item['root'] == base else folder_key(folder)
                else:
                    at = item
                    folder = f'{base_text}/{at}' if at else base
                listing, bad = listing_of(folder, truncated)
                if listing is None:
                    continue
                if folder in nodes:
                    nodes[folder]['listing'] = 'complete'
                unlisted.pop(at, None)
                if bad:
                    illegible[at] = bad
                for index, (name, flags) in enumerate(listing):
                    key = os.path.join(folder, name)
                    link, directory = flags == 2, flags == 1
                    if key in nodes:
                        if directory:
                            following.append(nodes[key])
                        continue
                    if not truncated and (len(nodes) >= MAX_FILES or len(nodes) - root_start >= per_root_budget):
                        truncated = True
                        truncated_roots.append(str(root))
                    seen = holds(at, name)
                    if not truncated:
                        if seen:
                            lookup_drop(at, name)
                            lookup['size'] -= 1
                        p = Path(key)
                        if link:
                            add_node(p, 'symlink', 'skipped')
                            issue('symlink', say('Symbolic link listed without following its target.'), key)
                            continue
                        node_key = add_node(p, 'directory' if directory else None)
                        if directory:
                            following.append(nodes[node_key])
                        elif p.suffix.lower() in TEXT:
                            pending_text.append(p)
                        elif p.name in sized_names():
                            pending_size.append(p)
                        continue
                    if seen:
                        if directory:
                            following.append(child_key(at, name))
                        continue
                    if lookup['count'] >= MAX_LOOKUP:
                        lookup['complete'] = False
                        unlisted[at] = listing[index:]
                        return
                    lookup['count'] += 1
                    lookup['size'] += 1
                    if not (link or directory):
                        name = lookup_add(name, at)
                    lookup_put(at, name)
                    if link:
                        continue
                    if directory:
                        following.append(child_key(at, name))
                        if folder in root_set:
                            lookup_top.add(key)
            level = following
    for root in root_paths:
        start = len(nodes)
        walk(root)
        if str(root) not in truncated_roots:
            def depth_first(key, root=str(root)):
                relative = below(key, root)
                if relative is None:
                    return (0,)
                parent, _, name = relative.rpartition('/')
                return (1, tuple(parent.split('/')) if parent else (), name)
            keys = list(nodes)
            ordered = keys[:start] + sorted(keys[start:], key=depth_first)
            if ordered != keys:
                records = dict(nodes)
                nodes.clear()
                nodes.update((key, records[key]) for key in ordered)
    inventory_complete = not truncated_roots
    in_direct = {}
    for key in nodes:
        parent = os.path.dirname(key)
        parent = nodes[parent]['id'] if parent in nodes else parent
        in_direct[parent] = in_direct.get(parent, 0) + 1
    cut_short = {}
    for at, rest in unlisted.items():
        folder = f'{base_text}/{at}' if at else base
        left = [flags for name, flags in rest if os.path.join(folder, name) not in nodes and not holds(at, name)]
        if left:
            cut_short[at] = left
    omitted_below = {}
    limit_below = {}
    minimum_below = set()
    for folder in dict.fromkeys([*lookup_dirs, *cut_short, *illegible]):
        by_limit = held(folder) + len(cut_short.get(folder, ()))
        bad = illegible.get(folder, ())
        if not (by_limit or bad):
            continue
        outer, current = folder_key(min(owners(f'{base_text}/{folder}' if folder else base), key=len)), folder
        while True:
            omitted_below[current] = omitted_below.get(current, 0) + by_limit + len(bad)
            limit_below[current] = limit_below.get(current, 0) + by_limit
            if 1 in bad:
                minimum_below.add(current)
            if current == outer:
                break
            current = current.rpartition('/')[0]
    for key, record in nodes.items():
        if record['kind'] != 'directory':
            continue
        at = folder_key(key)
        by_limit, bad = held(at) + len(cut_short.get(at, ())), len(illegible.get(at, ()))
        never = 'listing' not in record
        record['listing'] = 'unread' if never or ((by_limit or bad) and not in_direct.get(key)) else 'partial' if by_limit or bad else 'complete'
        record['omitted'] = omitted_below.get(at, 0)
        if record['listing'] != 'complete':
            record['leftOutBy'] = [cause for cause, applies in (('limit', by_limit or (never and key not in unlistable)),
                                                                ('unreadable', bad or key in unlistable)) if applies]
        if at in minimum_below:
            record['omittedMinimum'] = True
    top_level = []
    for root in roots:
        inside, names = {}, set()
        for key, record in nodes.items():
            if key == root or root not in record['roots']:
                continue
            first, _, rest = below(key, root).partition('/')
            if rest:
                inside[first] = inside.get(first, 0) + 1
            elif record['kind'] == 'directory':
                names.add(first)
        names.update(os.path.basename(key) for key in lookup_top if os.path.dirname(key) == root and in_lookup(key))
        for name in sorted(names):
            count = inside.get(name, 0)
            top_level.append({'root': root, 'name': name, 'inventoried': count, 'onDisk': count + omitted_below.get(child_key(folder_key(root), name), 0)})
    # A name seen past the budget and inventoried later by a nested root is no longer a lookup.
    lookup_skill_dirs = {Path(os.path.dirname(path)) for path in lookup_files_named('SKILL.md')}
    lookup_files = sum(len(lookup_folders(name)) for name in lookup_names)
    cut_omitted = sum(len(left) for left in [*cut_short.values(), *illegible.values()])
    lookup_files += sum(1 for left in [*cut_short.values(), *illegible.values()] for flags in left if flags == 0)
    entries_omitted = sorted(path for name in ('AGENTS.md', 'CLAUDE.md', 'SKILL.md') for path in lookup_files_named(name))
    for root in truncated_roots:
        folders = [nodes[key]['listing'] for key in nodes if nodes[key]['kind'] == 'directory' and root in nodes[key]['roots']
                   and 'limit' in nodes[key].get('leftOutBy', ())]
        partial, unread = folders.count('partial'), folders.count('unread')
        minimum = not lookup['complete']
        mine = [path for path in entries_omitted if below(path, root) is not None]
        issue('limit', say(INVENTORY_LIMIT[minimum, bool(mine)], root=root, budget=per_root_budget, partial=partial, unread=unread,
                            omitted=limit_below.get(folder_key(root), 0), minimum=minimum,
                            **({'entries': len(mine), 'example': below(mine[0], root)} if mine else {})), root)
    del in_direct, omitted_below, limit_below, minimum_below, unlisted, illegible, cut_short
    plugin_suffix = '/' + harness.PLUGIN_MANIFEST
    plugin_roots = sorted(key[:-len(plugin_suffix)] for key, record in nodes.items()
                          if key.endswith(plugin_suffix) and record['kind'] == 'manifest')
    if plugin_roots:
        prefixes = tuple(root + '/agents/' for root in plugin_roots)
        for key, record in nodes.items():
            if record['kind'] in {'file', 'memory'} and key.endswith('.md') and key.startswith(prefixes):
                record['kind'] = 'agent'
    priorities = {'entry': 0, 'manifest': 1, 'skill': 2, 'agent': 2, 'memory': 3}
    budget = {}

    def left_out(p, size):
        record = nodes[str(p)]
        if size > MAX_BYTES:
            record['skippedBy'] = 'size'
            issue('limit', say('File listed, but not analyzed: text size limit.'), str(p))
            return
        record['skippedBy'] = 'budget'
        owner = record['root']
        item = budget.setdefault(owner, {'count': 0, 'bytes': 0, 'byTopLevel': {}})
        item['count'] += 1
        item['bytes'] += size
        relative = below(str(p), owner) or ''
        top = relative.split('/', 1)[0] if '/' in relative else '.'
        item['byTopLevel'][top] = item['byTopLevel'].get(top, 0) + 1
    for p in pending_size:
        try:
            with open_regular_file(p) as stream:
                nodes[str(p)]['bytes'] = os.fstat(stream.fileno()).st_size
        except OSError:
            pass
    for p in sorted(pending_text, key=lambda p: (priorities.get(nodes[str(p)]['kind'], 4 if p.suffix.lower() in MARKDOWN else 5), len(p.parts), str(p))):
        nodes[str(p)]['analysis'] = 'skipped'
        try:
            with open_regular_file(p) as stream:
                available = MAX_TEXT_TOTAL - total_bytes
                size = os.fstat(stream.fileno()).st_size
                if size > MAX_BYTES or size > available:
                    nodes[str(p)]['bytes'] = size
                    left_out(p, size)
                    continue
                data = stream.read(min(MAX_BYTES, available) + 1)
            if len(data) > min(MAX_BYTES, available):
                left_out(p, len(data))
                continue
            text = data.decode('utf-8').replace('\r\n', '\n').replace('\r', '\n')
            total_bytes += len(data)
            texts[str(p)] = text
            nodes[str(p)]['analysis'] = 'parsed'
            nodes[str(p)]['bytes'] = len(data)
            nodes[str(p)]['sha256'] = hashlib.sha256(data).hexdigest()
            nodes[str(p)]['lines'] = line_count(text)
            if not text.strip():
                nodes[str(p)]['blank'] = True
            heading = re.search(r'^#\s+(.+)', text, re.M)
            if heading:
                nodes[str(p)]['title'] = heading[1][:160]
            if p.suffix.lower() in MARKDOWN:
                name = declared_name(text)
                if name is not None:
                    nodes[str(p)]['declaredName'] = name
        except (OSError, UnicodeError, ValueError) as exc:
            nodes[str(p)]['skippedBy'] = 'unreadable'
            issue('unreadable', say('Could not analyze: {reason}', reason=of(exc)), str(p))
    for owner in roots:
        if owner in budget:
            item = budget[owner]
            item['byTopLevel'] = dict(sorted(item['byTopLevel'].items()))
            issue('limit', say('Text budget of the scan reached: text files listed but not analyzed: {count} ({bytes} bytes). '
                                'References and findings inside them are not in this scan; '
                                'each one has analysis “skipped” and the full list is in the audit report.', count=item['count'], bytes=item['bytes']),
                  owner, **item)
    for key, text in texts.items():
        fields = rule_frontmatter(key, text)
        if fields is not None:
            nodes[key]['frontmatter'] = fields
    # Missing targets added during resolution must never count as evidence for later links.
    inventoried_paths = frozenset(nodes)

    headers, hidden_names = {}, {}
    header_use = {'files': 0, 'bytes': 0, 'complete': True}

    def header_name(path):
        if path not in headers:
            headers[path] = False
            left = MAX_HEADER_BYTES - header_use['bytes']
            try:
                with open_regular_file(path) as stream:
                    descriptor = stream.fileno()
                    size = os.fstat(descriptor).st_size
                    if left < 8 and size > left:
                        header_use['complete'] = False
                        return False
                    data = os.read(descriptor, min(HEADER_FIRST_BLOCK, left, max(size, 1)))
                    header_use['files'] += 1
                    header_use['bytes'] += len(data)
                    if not data.startswith((b'---', b'\xef\xbb\xbf---')):
                        headers[path] = None
                        return None
                    while len(data) < FRONTMATTER_MAX_BYTES + 4 and not HEADER_CLOSE.search(data, 3) and len(data) < size:
                        left = MAX_HEADER_BYTES - header_use['bytes']
                        if left <= 0:
                            header_use['complete'] = False
                            return False
                        chunk = os.read(descriptor, min(4096, FRONTMATTER_MAX_BYTES + 4 - len(data), left))
                        if not chunk:
                            break
                        header_use['bytes'] += len(chunk)
                        data += chunk
                try:
                    text = data.decode('utf-8')
                except UnicodeDecodeError as exc:
                    if exc.start < len(data) - 3:
                        raise
                    text = data[:exc.start].decode('utf-8')
                headers[path] = declared_name(text.replace('\r\n', '\n').replace('\r', '\n'))
            except (OSError, UnicodeError, ValueError):
                headers[path] = False
        return headers[path]

    def hidden_declarers(owner):
        if owner not in hidden_names:
            prefix, names, complete = owner + '/', {}, True
            paths = [key for key, record in nodes.items() if record.get('analysis') not in {None, 'parsed'}
                     and Path(key).suffix.lower() in MARKDOWN and key.startswith(prefix)]
            paths += sorted(path for name in lookup_names if os.path.splitext(name)[1].lower() in MARKDOWN
                            for path in lookup_files_named(name) if path.startswith(prefix))
            for path in paths:
                name = header_name(path)
                if name is False:
                    complete = False
                elif name is not None:
                    names.setdefault(name, []).append(path)
            hidden_names[owner] = ({name: sorted(found) for name, found in names.items()}, complete)
        return hidden_names[owner]

    def known(path):
        return path in inventoried_paths or in_lookup(path)
    lookup_entries = {}

    def lookup_entry(owner, name):
        if (owner, name) not in lookup_entries:
            at = folder_key(owner)
            prefix = at + '/'
            lookup_entries[(owner, name)] = sorted(folder for folder in lookup_folders(name) if not at or folder == at or folder.startswith(prefix))
        return lookup_entries[(owner, name)]

    def tail_of(folder, root, size):
        if root:
            if not folder.startswith(root + '/'):
                return None
            relative = folder[len(root) + 1:]
        elif not folder:
            return None
        else:
            relative = folder
        parts = relative.rsplit('/', size)
        return relative if len(parts) == size else relative[len(parts[0]) + 1:] if len(parts) > size else None

    def lookup_tails(owner, name, size):
        if (owner, name, size) not in lookup_entries:
            folders, root = lookup_entry(owner, name), folder_key(owner)
            keys = [tail_of(folder, root, size) for folder in folders]
            order = sorted((index for index, key in enumerate(keys) if key is not None), key=keys.__getitem__)
            lookup_entries[(owner, name, size)] = array('I', order)
        return lookup_entries[(owner, name, size)]

    def lookup_matches(owner, ref):
        directory, _, name = ref.rpartition('/')
        folders = lookup_entry(owner, name)
        if not directory:
            return len(folders), [lookup_path(folder, ref) for folder in folders[:MAX_CANDIDATES]]
        size, root = directory.count('/') + 1, folder_key(owner)
        order = lookup_tails(owner, name, size)

        def key(index):
            return tail_of(folders[index], root, size)
        lo, hi = bisect_left(order, directory, key=key), bisect_right(order, directory, key=key)
        return hi - lo, [lookup_path(folders[order[index]], name) for index in range(lo, min(hi, lo + MAX_CANDIDATES))]
    wiki_index, name_index, suffix_index, skill_dirs = {}, {}, {}, set()
    for n, record in nodes.items():
        path = Path(n)
        if path.suffix == '.md':
            for root in record['roots']:
                wiki_index.setdefault((root, path.stem), []).append(path)
        if 'declaredName' in record:
            for root in record['roots']:
                name_index.setdefault((root, record['declaredName']), []).append(n)
        if record['kind'] == 'skill':
            skill_dirs.add(path.parent)
        if record['status'] == 'resolved' and record['kind'] != 'directory':
            for root in record['roots']:
                parts = path.relative_to(root).parts
                for index in range(len(parts)):
                    suffix_index.setdefault((root, '/'.join(parts[index:])), []).append(n)
    for declarers in name_index.values():
        declarers.sort()
    skill_dirs |= lookup_skill_dirs
    declarations, scope_source, scope_patterns = {}, None, []
    if scope is not None:
        shared = Declaration(scope)
        declarations = dict.fromkeys(roots, shared)
        scope_source, scope_patterns = 'flag', shared.patterns
    root_marks = {}
    for root in roots:
        manifest_path = str(Path(root) / 'agent-architecture.json')
        if manifest_path not in texts:
            continue
        try:
            manifest = json.loads(texts[manifest_path])
        except (ValueError, RecursionError):
            continue
        if not isinstance(manifest, dict):
            continue
        if expected and project_marks.KEY in manifest:
            found, problems = project_marks.read(texts[manifest_path], manifest[project_marks.KEY])
            for line, message in problems:
                issue('manifest', message, manifest_path, line)
            if found:
                root_marks[root] = (manifest_path, project_marks.Marks(found))
        if 'scope' not in manifest:
            continue
        try:
            embedded = validate_scope(manifest['scope'])
        except ValueError as exc:
            issue('manifest', say('Invalid scope declaration, ignored: {reason}', reason=of(exc)), manifest_path)
            continue
        if scope is None:
            declarations[root] = Declaration(embedded, root)
            scope_source = 'manifest'
            scope_patterns += declarations[root].patterns
    scope_source = scope_source or ('manifest' if exclusions else None)
    scope_exclude = list({id(item): item for exclusion in exclusions.values() for item in exclusion.items}.values())
    def containing(roots_):
        return sorted(roots_, key=len, reverse=True)
    absorbed_files, declared_starts = set(), {}
    if declarations:
        for n, record in list(nodes.items()):
            if record['status'] != 'resolved' or record['kind'] == 'directory':
                continue
            absorbed = started = False
            for root in containing(record['roots']):
                declaration = declarations.get(root)
                if declaration is None:
                    continue
                relative = below(n, root)
                index = None if absorbed else declaration.first(declaration.absorbing, [relative])
                if index is not None:
                    declaration.patterns[index]['files'] += 1
                    absorbed_files.add(n)
                    absorbed = True
                index = None if started else declaration.first(declaration.starting, [relative])
                if index is not None:
                    declaration.patterns[index]['files'] += 1
                    declared_starts[n] = 'declared-entry' if declaration.patterns[index]['kind'] == 'entries' else 'implicit-load'
                    started = True
    convention_starts, conventions_stats = harness_conventions(nodes, texts, roots, plugin_roots) if conventions else ({}, None)
    def absorb(source, clean, p):
        written = None
        if not clean.startswith(('/', '~')):
            normalized = posixpath.normpath(clean)
            if normalized not in {'.', '..'} and not normalized.startswith('../'):
                written = normalized
        for root in containing(nodes[source]['roots']):
            declaration = declarations.get(root)
            if declaration is None:
                continue
            index = declaration.first(declaration.absorbing, [written, below(str(p), root)])
            if index is not None:
                return declaration.patterns[index]
        return None
    status_cache = {}
    def placeholder_status(p):
        target = str(p)  # keyed by the string: a cached Path would keep its parsed parts alive
        if target not in status_cache:
            owner = next((r for r in specific_roots if target == r or below(target, r) is not None), None)
            if owner is None:
                status_cache[target] = 'external'
                return 'external'
            relative = below(target, owner) or ''
            parts = relative.split('/') if relative else []
            status, current, inside = 'unscanned', owner, False
            if not any(part in EXCLUDED for part in parts):
                for part in parts:
                    current = os.path.join(current, part)
                    inside = inside or current in excluded_at
                    try:
                        mode = os.lstat(current).st_mode
                    except PermissionError:
                        listed = nodes.get(os.path.dirname(current), {}).get('listing') == 'complete'
                        if not listed:
                            break
                        if current not in inventoried_paths:
                            status = 'missing'
                            break
                        if nodes[current]['kind'] == 'symlink':
                            break
                        continue
                    except OSError:
                        status = 'missing'
                        break
                    if stat.S_ISLNK(mode):
                        break
                else:
                    status = 'excluded' if inside else status
            status_cache[target] = status
        return status_cache[target]

    def present(path):
        return known(path) or bool(excluded_at) and placeholder_status(Path(path)) == 'excluded'

    def unread(target):
        return 'excluded' if excluded_at and placeholder_status(Path(target)) == 'excluded' else 'unscanned'
    skill_cache = {}
    def nearest_skill(folder, source):
        if folder not in skill_cache:
            outer = Path(min(nodes[source]['roots'], key=len))
            skill_cache[folder] = next((d for d in [folder, *folder.parents] if within(d, outer) and d in skill_dirs), None) if within(folder, outer) else None
        return skill_cache[folder]
    # A dotfiles repository at either home must not let a project probe arbitrary personal files.
    homes = set()
    for find in (Path.home, account_home):
        try:
            found = find()
        except (RuntimeError, KeyError, OSError):
            continue
        if found:
            homes.add(os.path.realpath(found))
    ancestors_of, probe_stats = {}, []
    for root in roots:
        chain, current, stop = [], os.path.dirname(root), 'none'
        while current not in {'', '/'} and len(chain) < PROBE_LEVELS:
            chain.append(current)
            if os.path.lexists(os.path.join(current, '.git')):
                stop = 'home' if any(home == current or below(home, current) is not None for home in homes) else 'git'
                break
            current = os.path.dirname(current)
        ancestors_of[root] = chain if stop == 'git' else []
        if not any(other != root and below(root, other) is not None for other in roots):
            levels = len(ancestors_of[root])
            probe_stats.append({'root': root, 'levels': levels, 'stop': stop, 'repository': '/'.join(['..'] * levels) or None, 'probes': 0})
    probe_cache, probe_counts = {}, {}

    def probe(source, ref):
        outer = min(nodes[source]['roots'], key=len)
        if (outer, ref) not in probe_cache:
            probe_cache[(outer, ref)] = None
            clean = posixpath.normpath(ref)
            if not ancestors_of[outer] or clean.startswith(('/', '~')) or '..' in clean.split('/'):
                return None
            probe_counts[outer] = probe_counts.get(outer, 0) + 1
            for levels, ancestor in enumerate(ancestors_of[outer], 1):
                candidate = posixpath.join(ancestor, clean)
                if below(candidate, ancestor) is None or owners(candidate):
                    continue
                current, linked, present = ancestor, False, True
                for part in clean.split('/'):
                    current = posixpath.join(current, part)
                    if os.path.islink(current):
                        linked = True
                        break
                    if not os.path.lexists(current):
                        present = False
                        break
                if not linked and present:
                    probe_cache[(outer, ref)] = {'path': candidate, 'ancestor': ancestor, 'levels': levels,
                                                 'repository': ancestors_of[outer][-1], 'relative': posixpath.relpath(candidate, outer)}
                    break
        return probe_cache[(outer, ref)]

    def self_named(source, ref, dot=False):
        outer = min(nodes[source]['roots'], key=len)
        first, _, rest = ref.partition('/')
        if rest and first == os.path.basename(outer) and present(posixpath.join(outer, rest)):
            return posixpath.join(outer, rest), 'root-dot' if dot else 'root'
        return None, None

    def cascade(source, folder, ref, directory, dot=False, convention=False):
        skill = None if dot else nearest_skill(folder, source)
        if skill is not None and skill != folder and present(str(skill / ref)):
            return str(skill / ref), 'skill', None
        for root in containing(nodes[source]['roots']):
            if present(str(Path(root) / ref)):
                return str(Path(root) / ref), 'root-dot' if dot else 'root', None
        if directory or dot or convention:
            return None, None, None
        owner = nodes[source]['root']
        _, listed = suffix_options(owner, ref)
        if skill is not None:
            local = skill_options(owner, ref, str(skill))
            if len(local) == 1:
                return local[0], 'skill-suffix' if '/' in ref else 'skill-basename', None
            if local:
                return None, None, listed
        if listed.total == 1:
            return listed[0], 'suffix' if '/' in ref else 'basename', None
        return None, None, listed if listed.total else None
    def unread_step(source, folder, ref, dot):
        steps = []
        skill = None if dot else nearest_skill(folder, source)
        if skill is not None and skill != folder:
            steps.append(str(skill / ref))
        steps += [str(Path(root) / ref) for root in containing(nodes[source]['roots'])]
        outer = min(nodes[source]['roots'], key=len)
        first, _, rest = ref.partition('/')
        if rest and first == os.path.basename(outer):
            steps.append(posixpath.join(outer, rest))
        return next((step for step in steps if placeholder_status(Path(step)) == 'unscanned'), None)

    def root_up(source, folder, ref):
        unread = None
        for root in containing(nodes[source]['roots']):
            candidate = posixpath.normpath(posixpath.join(root, ref))
            if root == str(folder) or not owners(candidate):
                continue
            if present(candidate):
                return candidate, 'root-up', None
            if unread is None and placeholder_status(Path(candidate)) == 'unscanned':
                unread = candidate
        return None, None, unread
    up_probed = set()

    def up_probe(source, folder, ref):
        outer = min(nodes[source]['roots'], key=len)
        chain = ancestors_of[outer]
        for root in containing(nodes[source]['roots']):
            candidate = posixpath.normpath(posixpath.join(root, ref))
            if root == str(folder) or owners(candidate):
                continue
            for levels, ancestor in enumerate(chain, 1):
                rest = below(candidate, ancestor)
                if rest is None:
                    continue
                if (outer, candidate) not in up_probed:
                    up_probed.add((outer, candidate))
                    probe_counts[outer] = probe_counts.get(outer, 0) + 1
                current, present = ancestor, True
                for part in rest.split('/'):
                    current = posixpath.join(current, part)
                    if os.path.islink(current) or not os.path.lexists(current):
                        present = False
                        break
                if present:
                    return {'path': candidate, 'ancestor': ancestor, 'levels': levels, 'repository': chain[-1],
                            'relative': posixpath.relpath(candidate, outer)}
                break
        return None
    instruction_cache = {}

    def instructions_of(folder, root):
        chain, current, found = [], folder, None
        while True:
            if (current, root) in instruction_cache:
                found = instruction_cache[(current, root)]
                break
            chain.append(current)
            if any(known(posixpath.join(current, name)) for name in ENTRY):
                found = current
                break
            if current == root or below(current, root) is None:
                break
            current = os.path.dirname(current)
        for item in chain:
            instruction_cache[(item, root)] = found
        return found

    def other_project(source, folder, target):
        owner = nodes[source]['root']
        mine, theirs = instructions_of(str(folder), owner), instructions_of(os.path.dirname(target), owner)
        if mine and theirs and mine != theirs and below(mine, theirs) is None and below(theirs, mine) is None:
            return theirs
        return None
    resolution_cache, option_cache, hidden_counts = {}, {}, {}

    def suffix_options(owner, ref):
        if ('suffix', owner, ref) not in option_cache:
            inventoried = sorted(suffix_index.get((owner, ref), []))
            count, paths = lookup_matches(owner, ref)
            shown = inventoried[:MAX_CANDIDATES]
            option_cache[('suffix', owner, ref)] = (inventoried, Candidates(shown + paths[:MAX_CANDIDATES - len(shown)], len(inventoried) + count, count))
        return option_cache[('suffix', owner, ref)]

    def skill_options(owner, ref, skill):
        if ('skill', owner, ref, skill) not in option_cache:
            inventoried, _ = suffix_options(owner, ref)
            prefix = skill + '/'
            local = inventoried[bisect_left(inventoried, prefix):bisect_left(inventoried, skill + '0')]
            name = ref.rsplit('/', 1)[-1]
            folders, at = lookup_entry(owner, name), folder_key(skill)
            tail = '/' + ref
            for folder in folders[bisect_left(folders, at):bisect_left(folders, at + '0')] if at else folders:
                path = lookup_path(folder, name)
                if (not at or folder == at or folder.startswith(at + '/')) and (path[len(owner) + 1:] == ref or path.endswith(tail)):
                    local.append(path)
            option_cache[('skill', owner, ref, skill)] = local
        return option_cache[('skill', owner, ref, skill)]

    def wiki_options(owner, name):
        if ('wiki', owner, name) not in option_cache:
            inventoried = sorted({str(path) for path in wiki_index.get((owner, name), []) if known(str(path))})
            folders = lookup_entry(owner, name + '.md')
            shown = inventoried[:MAX_CANDIDATES]
            more = [lookup_path(folder, name + '.md') for folder in folders[:MAX_CANDIDATES - len(shown)]]
            option_cache[('wiki', owner, name)] = (set(inventoried), folders, Candidates(shown + more, len(inventoried) + len(folders), len(folders)))
        return option_cache[('wiki', owner, name)]

    def frontmatter_declarers(owner, name):
        if ('name', owner, name) not in option_cache:
            hidden, complete = hidden_declarers(owner)
            shown = name_index.get((owner, name), [])
            option_cache[('name', owner, name)] = (sorted(shown + hidden[name]) if name in hidden else shown, complete)
        return option_cache[('name', owner, name)]

    def hidden_count(candidates):
        key = id(candidates)
        if key not in hidden_counts or hidden_counts[key][0] is not candidates:
            hidden_counts[key] = (candidates, sum(candidate not in inventoried_paths for candidate in candidates))
        return hidden_counts[key][1]

    def resolve(source, raw, typ, line=None, evidence=None, quiet=False, start=None, as_written=None):
        raw = raw.strip()
        if too_long(raw):
            return None
        shown = raw if as_written is None else as_written.strip()

        def invalid(message):
            if quiet:
                return
            anchored_ = shown.startswith(('file:', '/', './', '../', '~'))
            form_ = 'path' if anchored_ or '/' in shown else 'name' if EXTENSION.search(shown.split('#')[0]) else 'word'
            observe('invalid-reference', message, source, line, target=printable(shown),
                  **({'evidence': printable(evidence)} if evidence is not None else {}), syntax=typ, form=form_)
        if not utf8(raw):
            invalid(say('Reference with a character that is not valid UTF-8: {raw}', raw=printable(shown)))
            return None
        if typ in {'markdown', 'markdown-reference'} and raw.startswith('//'):
            return None
        named = TEST_ID.match(raw) if '::' in raw else None
        address = named[1] if named else raw
        lined = LINE_SUFFIX.fullmatch(address) if ':' in address else None
        address = lined[1] if lined and line_address(lined[2]) else address
        elided = ELISION_START.match(address)
        address = address[elided.end():] if elided else address
        if not address or address.startswith('#') or re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', address) and not address.startswith('file:'):
            return None
        try:
            clean = unquote(urlsplit(address).path) if address.startswith('file:') else unquote(address.split('#')[0].split('?')[0])
        except ValueError:
            invalid(say('Invalid file URI: {raw}', raw=shown))
            return None
        if not clean or any(c in clean for c in ('*', '{', '}', '<', '>')):
            return None
        if '\x00' in clean:
            invalid(say('The reference contains an invalid NUL character.'))
            return None
        folder = Path(start) if start else Path(source).parent
        ref = posixpath.normpath(clean)
        dot = typ == 'path' and clean.startswith('./') and ref != '..' and not ref.startswith('../')
        dot = dot and not ('/' in ref and present(str(folder / ref.split('/', 1)[0])))
        group = typ if typ in {'path', 'wiki'} else 'link' if typ in {'markdown', 'markdown-reference'} else 'other'
        up = group == 'path' and ref.startswith('../') and clean.startswith(('../', './'))
        convention = group == 'path' and clean in CONVENTION_NAMES
        cache_key = (str(folder), clean, group, raw.startswith('file:'), dot)
        if cache_key in resolution_cache:
            return resolution_cache[cache_key]
        try:
            p = Path(clean).expanduser()
        except RuntimeError:
            invalid(say('Could not resolve the home folder: {raw}', raw=shown))
            return None
        anchored = raw.startswith('file:') or p.is_absolute() or clean.startswith(('./', '../'))
        if not p.is_absolute():
            p = folder / p
        # Lexical normalization avoids following any symlink during resolution.
        p = Path(os.path.abspath(p))
        anchored = anchored or ref in {'.', '..'} or ref.startswith('../')
        form = 'path' if anchored or '/' in clean or clean.startswith('~') else 'name' if EXTENSION.search(clean) else 'word'
        mode, target, candidates = None, None, None
        bare_wiki = typ == 'wiki' and not anchored and '/' not in clean
        declarers, hidden_complete = frontmatter_declarers(nodes[source]['root'], clean) if bare_wiki else (None, True)
        if declarers:
            if len(declarers) == 1:
                mode, target = 'frontmatter-name', declarers[0]
            else:
                candidates = declarers
        elif str(p) in inventoried_paths:
            mode, target = 'file', str(p)
        elif typ == 'wiki':
            if not p.suffix and p.name:
                direct = str(p.with_suffix('.md'))
                found_direct = present(direct) or (not lookup['complete'] and placeholder_status(Path(direct)) == 'unscanned')
                # A stale explicit path must never resolve to an unrelated file with the same name.
                if '/' not in clean and not anchored:
                    inventoried, folders, listed = wiki_options(nodes[source]['root'], clean)
                    parent = folder_key(str(p.parent))
                    at = bisect_left(folders, parent) if parent is not None else len(folders)
                    counted = direct in inventoried or (at < len(folders) and folders[at] == parent)
                    if found_direct and not counted:
                        listed = Candidates(sorted(listed + [direct]), listed.total + 1, listed.hidden + (direct not in inventoried_paths))
                    if listed.total == 1:
                        target = listed[0]
                        mode = 'file' if target == direct else 'basename'
                    elif listed.total > 1:
                        candidates = listed
                elif found_direct:
                    mode, target = 'file', direct
        status = None
        cascaded = typ != 'wiki' and (not anchored or dot)
        if mode is None and candidates is None:
            status = placeholder_status(p)
            if status == 'missing' and group == 'link' and p.name and not clean.endswith('/') and '.' not in p.name:
                written = [option for option in (str(p) + '.md', str(p) + '.markdown')
                           if present(option) or (not lookup['complete'] and placeholder_status(Path(option)) == 'unscanned')]
                if len(written) == 1:
                    mode, target = 'extension', written[0]
            if mode is None and status == 'missing' and up:
                target, mode, hidden = root_up(source, folder, ref)
                if hidden is not None:
                    status, p = 'unscanned', Path(hidden)
            if mode is None and status == 'missing' and cascaded:
                target, mode, candidates = cascade(source, folder, ref, clean.endswith('/'), dot, convention)
                if mode is None and candidates is None:
                    target, mode = self_named(source, ref, dot)
                if mode is None and candidates is None:
                    hidden = unread_step(source, folder, ref, dot)
                    if hidden is not None:
                        status, p = 'unscanned', Path(hidden)
        if candidates is not None:
            listed = candidates if isinstance(candidates, Candidates) else Candidates(candidates[:MAX_CANDIDATES], len(candidates), hidden_count(candidates))
            result = (None, None, None, 'ambiguous', listed, form, {'hidden': listed.hidden, 'total': listed.total})
        elif mode is not None:
            other = other_project(source, folder, target) if mode in NAME_STEP else None
            result = (target, mode, None, 'resolved' if target in inventoried_paths else unread(target), None, form,
                      {'project': other} if other else None)
        else:
            declaration = absorb(source, clean, p) if status == 'missing' and declarations else None
            outcome, extra, target = ('declared' if declaration else status), None, str(p)
            if outcome == 'missing':
                # For ./ paths, a root matching the source folder adds no candidate beyond the one checked on disk.
                retreats = not dot or any(os.path.join(root, ref) != str(p) for root in nodes[source]['roots'])
                if convention:
                    outcome = 'convention-name'
                elif (cascaded and retreats or bare_wiki) and not lookup['complete']:
                    outcome, extra = 'unverified', {'reason': 'lookup'}
                elif not hidden_complete:
                    outcome, extra = 'unverified', {'reason': 'frontmatter'}
                elif cascaded or up:
                    found = probe(source, ref) if cascaded else up_probe(source, folder, ref)
                    if found:
                        outcome, extra, target = 'outside-root', found, found['path']
            result = (target, None, declaration, outcome, None, form, extra)
        resolution_cache[cache_key] = result
        return result

    def settle(result):
        target, outcome = result[0], result[3]
        if target is None or outcome == 'resolved':
            return target
        status = placeholder_status(Path(target)) if outcome == 'outside-root' else outcome
        if target not in nodes:
            add_node(Path(target), 'unresolved', status)
        elif nodes[target]['kind'] == 'unresolved':
            current = nodes[target]['status']
            if current in PLACEHOLDER_RANK and status in PLACEHOLDER_RANK and PLACEHOLDER_RANK[status] > PLACEHOLDER_RANK[current]:
                nodes[target]['status'] = status
        return target

    def unplaced(result):
        return bool(result) and result[0] is not None and result[3] != 'resolved' and result[0] not in nodes and len(edges) >= MAX_EDGES

    ignored = dict.fromkeys(IGNORED_REASONS, 0)

    def usable(raw, result, fence=None, count=True, code=False):
        if result is None or result[3] in KEEP:
            return result
        reason = soft_reason(raw.strip(), fence, result[5], code) or (result[3] if result[3] == 'convention-name' else None)
        if reason:
            ignored[reason] += count
            return None
        return result
    unresolved_names = 0

    def reach(result):
        if not result:
            return 'none', None
        target, outcome, candidates = result[0], result[3], result[4]
        if outcome == 'ambiguous':
            return ('candidates', frozenset(candidates)) if len(candidates) == candidates.total else ('any', None)
        if outcome == 'unverified':
            return 'any', None
        if target in nodes and nodes[target]['kind'] == 'symlink':
            return 'any', None
        if outcome == 'unscanned' and not known(target):
            child, folder = target, os.path.dirname(target)
            while True:
                record = nodes.get(folder)
                if record and record['kind'] == 'symlink':
                    rest = below(target, folder)
                    parts = rest.split('/')
                    for size in range(1, len(parts) + 1):
                        lead = '/'.join(parts[:size])
                        if any(other != folder and ends_with(other, lead) for other in symlink_names().get(parts[size - 1], ())):
                            return 'any', None
                    return 'suffix', (target, rest)
                if record and record['kind'] == 'directory':
                    return 'region', (target, child)
                if os.path.dirname(folder) == folder:
                    return 'any', None
                child, folder = folder, os.path.dirname(folder)
        return 'file', target
    links, doubt, linked, endpoints = {}, {}, [], set()

    symlinks = []

    def symlink_names():
        if not symlinks:
            names = {}
            for key, record in nodes.items():
                if record['kind'] == 'symlink':
                    names.setdefault(os.path.basename(key), []).append(key)
            symlinks.append(names)
        return symlinks[0]

    def doubt_of(source, kind, value):
        entry = doubt.setdefault(source, {'any': False, 'paths': set(), 'regions': set(), 'suffixes': set()})
        if kind == 'any':
            entry['any'] = True
        elif kind == 'candidates':
            entry['paths'].update(value)
        elif kind == 'region':
            entry['regions'].add(value[1])
        elif kind == 'suffix':
            entry['suffixes'].add(value[1])
    hook_files = {}
    for key in texts:
        for setting in harness.SETTINGS:
            if key.endswith('/' + setting):
                hook_files[key] = (key[:-len(setting) - 1], None)
    plugin_of = {root + plugin_suffix: root for root in plugin_roots}
    for root in plugin_roots:
        hook_files[root + '/hooks/hooks.json'] = (root, root)
        hook_files[root + plugin_suffix] = (root, root)
        parsed = parsed_json(texts.get(root + plugin_suffix))
        fields = harness.plugin_fields(*parsed[:2]) if parsed else []
        for field, value, _ in fields:
            folder = harness.plugin_folder(value) if field == 'hooks' else None
            if folder:
                hook_files.setdefault(posixpath.join(root, folder), (root, root))
        if any(field == 'agents' for field, _, _ in fields):
            agents = plugin_patterns(root, nodes, texts)['agents']
            for key, record in nodes.items():
                relative = below(key, root) if record['kind'] in {'file', 'memory'} and key.endswith('.md') else None
                if relative and harness.matches(agents, relative):
                    record['kind'] = 'agent'

    def harness_reading(source, text):
        if source not in hook_files and source not in plugin_of:
            return frozenset(), [], []
        parsed = parsed_json(text)
        if parsed is None:
            return frozenset(), [], []
        data, locations, newlines = parsed
        fields = []
        if source in plugin_of:
            for field, value, offset in harness.plugin_fields(data, locations):
                fields.append((value, bisect_right(newlines, offset) + 1, excerpt(f'{field}: {value}', len(field) + 2, len(value)), plugin_of[source]))
        hooks = [(event, matcher, command, bisect_right(newlines, offset) + 1)
                 for event, matcher, command, offset in (harness.hook_commands(data, locations) if source in hook_files else ())]
        return frozenset(line for _, line, _, _ in fields) | frozenset(hook[3] for hook in hooks), fields, hooks

    def shared_hooks(project):
        parsed = parsed_json(texts.get(project + '/' + harness.SETTINGS[0]))
        return {(event, command) for event, _, command, _ in harness.hook_commands(*parsed[:2])} if parsed else set()

    def hook_relations(source, hooks):
        project, plugin = hook_files[source]
        local = source == project + '/' + harness.LOCAL_SETTINGS
        shared = shared_hooks(project) if local else set()
        for event, matcher, command, line in hooks:
            said = harness.hook_evidence(event, matcher, command)
            evidence = excerpt(said, len(said) - len(command), len(command))
            if local and (event, command) not in shared:
                observe('hook-local-only', say('Hook only in .claude/settings.local.json, a file kept out of version control: {command}', command=command),
                      source, line, target=command, event=event, evidence=evidence)
            if not utf8(command):
                observe('invalid-reference', say('Reference with a character that is not valid UTF-8: {raw}', raw=command),
                        source, line, target=command, evidence=evidence, syntax='hook', form='path')
                continue
            why, token, path, direct = harness.hook_target(command, project, plugin)
            if why in IGNORED_REASONS:
                ignored[why] += 1
            if why != 'target':
                continue
            result = resolve(source, path, 'hook', line, evidence, as_written=token)
            if result is None or result[3] == 'ambiguous':
                if result is None:
                    ignored['too-long'] += too_long(path)
                continue
            _, mode, declaration, outcome, _, _, _ = result
            if beyond_cap(source, result[0], 'hook', line):
                continue
            target = settle(result)
            add_edge(source, target, 'hook', line, evidence, token, resolved_by=mode, declared=declaration)
            if outcome == 'missing':
                issue('broken', say(LEGACY_MESSAGES['broken'], raw=token), source, line, target=token, evidence=evidence, syntax='hook', form='path')
            elif outcome == 'declared':
                declaration['references'] += 1
            if below(target, project) is None:
                issue('hook-external', say('Hook script outside the project: {target}', target=token),
                      source, line, target=token, event=event, evidence=evidence, syntax='hook', form='path')
            elif outcome == 'resolved' and direct and nodes[target]['kind'] != 'symlink' and not executable(target):
                issue('hook-not-executable', say('Hook script called directly, without permission to execute: {target}', target=token),
                      source, line, target=token, event=event, evidence=evidence, syntax='hook', form='path')
    for source, text in texts.items():
        try:
            keyed = nodes[source]['kind'] == 'manifest' or Path(source).name in KEYED_MANIFESTS
            own_lines, fields, hooks = harness_reading(source, text)
            hidden = project_marks.locate(text)[0] if Path(source).name == 'agent-architecture.json' else ()
            extracted = ((raw, typ, line, evidence, fence, code, None) for raw, typ, line, evidence, fence, code in extract(text, Path(source).suffix, keyed, ignored, hidden)
                         if not (line in own_lines and typ in {'path', 'manifest'}))
            for raw, typ, line, evidence, fence, code, from_folder in chained(extracted, ((raw, 'manifest', line, evidence, None, False, plugin) for raw, line, evidence, plugin in fields)):
                if too_long(raw):
                    ignored['too-long'] += 1
                    continue
                result = usable(raw, resolve(source, raw, typ, line, evidence, start=from_folder), fence, code=code)
                if not result:
                    continue
                target, mode, declaration, outcome, candidates, form, extra = result
                details = {'evidence': evidence, 'syntax': typ, 'form': form}
                link = typ in LINK_SYNTAX and fence is None
                lead = reach(result) if link else ('none', None)
                if lead[0] in {'any', 'candidates', 'region', 'suffix'}:
                    doubt_of(source, *lead)
                link = lead[0] in {'file', 'region'}
                if outcome == 'ambiguous':
                    hidden, total = extra['hidden'], extra['total']
                    message = (say('Ambiguous wiki reference: {raw}', raw=raw) if typ == 'wiki' else
                               say('Ambiguous reference: {raw} ({total} candidates in the inventory; none was chosen).', raw=raw, total=total) if not hidden else
                               say('Ambiguous reference: {raw} ({total} candidates, {hidden} beyond the inventory; none was chosen).', raw=raw, total=total, hidden=hidden))
                    observe('ambiguous', message, source, line, target=raw, candidates=list(candidates[:MAX_CANDIDATES]),
                          candidatesTotal=total, **details)
                    continue
                if outcome != 'resolved' and beyond_cap(source, target, typ, line):
                    continue
                target = settle(result)
                if link:
                    links.setdefault(source, {}).setdefault(target, (line, raw, evidence, typ))
                count = len(edges)
                add_edge(source, target, typ, line, evidence, raw, resolved_by=mode, declared=declaration,
                         project=extra['project'] if outcome in KEEP and extra else None)
                legacy = 'unresolved-name' if form in NAME_FORMS.get(typ, ()) else 'broken'
                if outcome == 'missing' and legacy == 'unresolved-name':
                    unresolved_names += len(edges) > count
                    issue('unresolved-name', say(LEGACY_MESSAGES[legacy], raw=raw), source, line, target=raw, **details)
                elif outcome == 'missing':
                    issue('broken', say(LEGACY_MESSAGES[legacy], raw=raw), source, line, target=raw, **details)
                elif outcome == 'declared':
                    declaration['references'] += 1
                elif outcome in {'unverified', 'outside-root'}:
                    legacy_id = identity(legacy, say(LEGACY_MESSAGES[legacy], raw=raw), source, line)
                    if outcome == 'outside-root':
                        levels = extra['levels']
                        above = '/'.join(['..'] * levels)
                        where = {'raw': raw, 'repository': os.path.basename(extra['repository']), 'ancestor': os.path.basename(extra['ancestor']),
                                 'above': above, 'levels': levels, 'relative': extra['relative']}
                        issue('outside-root',
                              say('The reference {raw} does not resolve inside the open folder, but the target exists in the same repository '
                                   '(that of {repository}, with .git), outside the open folder: in the ancestor '
                                   '{ancestor} ({above}, {levels} level above the open folder), '
                                   'at {relative}. If this folder is used on its own, the reference is broken; '
                                   'if it is used inside the repository, open its root.', **where) if levels == 1 else
                              say('The reference {raw} does not resolve inside the open folder, but the target exists in the same repository '
                                   '(that of {repository}, with .git), outside the open folder: in the ancestor '
                                   '{ancestor} ({above}, {levels} levels above the open folder), '
                                   'at {relative}. If this folder is used on its own, the reference is broken; '
                                   'if it is used inside the repository, open its root.', **where),
                              source, line, target=raw, **details, ancestor=extra['ancestor'], levels=levels, legacyId=legacy_id)
                    elif extra['reason'] == 'lookup':
                        issue('unverified', say('Unverifiable absence: {raw}. The inventory and the existence index reached their limit '
                                                 '({files} and {lookup} items), and the target may be in the part not listed; open a subfolder for a complete scan.',
                                                 raw=raw, files=MAX_FILES, lookup=MAX_LOOKUP),
                              source, line, target=raw, **details, reason='lookup', legacyId=legacy_id)
                    else:
                        issue('unverified', say('Unverifiable absence: [[{raw}]]. The header of some Markdown file of this root that was not analyzed could not be read, '
                                                 'and it may declare that name in the frontmatter (name:).', raw=raw),
                              source, line, target=raw, **details, reason='frontmatter', legacyId=legacy_id)
            hook_relations(source, hooks) if hooks else None
        except RecursionError:
            nodes[source]['analysis'] = 'partial'
            issue('limit', say('Partial analysis: the JSON exceeded the depth limit of the parser.'), source)
            continue
        if Path(source).name == 'agent-architecture.json':
            try:
                manifest = json.loads(text)
                if not isinstance(manifest, dict):
                    raise ValueError(say('The root of the manifest must be an object.'))
                strings = list(json_string_locations(text))
                locations = {route: offset for route, _, offset in strings}
                newlines = [match.start() for match in re.finditer('\n', text)]
                endpoints.update((source, bisect_right(newlines, offset) + 1, value) for route, value, offset in strings
                                 if len(route) == 3 and route[0] == 'relationships' and type(route[1]) is int and route[2] in {'source', 'target'})
                if not isinstance(manifest.get('objects', []), list) or not isinstance(manifest.get('relationships', []), list):
                    raise ValueError(say('objects and relationships must be lists.'))
                members = set()
                for obj in manifest.get('objects', []):
                    if not isinstance(obj, dict) or not isinstance(obj.get('path'), str):
                        raise ValueError(say('Logical object without a valid path.'))
                    found = usable(obj['path'], resolve(source, obj['path'], 'manifest', quiet=True), count=False)
                    target = settle(found) if found and not unplaced(found) else None
                    if target:
                        objects.append({'id': identity(source, obj['path']), 'name': printable(str(obj.get('name', Path(target).stem))), 'type': printable(str(obj.get('type', 'document'))), 'node': target, 'manifest': source})
                        members.add(target)
                compared, unchecked, suspended = [], [], Suspension()
                for index, rel in enumerate(manifest.get('relationships', [])):
                    if not isinstance(rel, dict) or not isinstance(rel.get('source'), str) or not isinstance(rel.get('target'), str):
                        raise ValueError(say('Relationship without a valid source/target.'))
                    if not isinstance(rel.get('type', 'references'), str):
                        raise ValueError(say('Relationship with an invalid type: it must be text.'))
                    a = usable(rel['source'], resolve(source, rel['source'], 'manifest', quiet=True), count=False)
                    b = usable(rel['target'], resolve(source, rel['target'], 'manifest', quiet=True), count=False)
                    offset = locations[('relationships', index, 'source')]
                    line = bisect_right(newlines, offset) + 1
                    if a and b and (unplaced(a) or a[0] is not None and unplaced(b)):
                        beyond_cap(a[0], b[0], 'declared', line, printable(rel.get('type', 'references')), origin=source)
                        continue
                    start = settle(a) if a and b else None
                    end = settle(b) if start else None
                    evidence = f'{rel["source"]} → {rel["target"]} ({printable(rel.get("type", "references"))})'
                    if start and end:
                        add_edge(start, end, 'declared', line, evidence, printable(rel.get('type', 'references')), origin=source,
                                 resolved_by=b[1], declared=b[2], project=b[6]['project'] if b[3] in KEEP and b[6] else None)
                    starts, ends = reach(a), reach(b)
                    named = {'file', 'region'}
                    if starts[0] in named and ends[0] in named:
                        compared.append((start, end, line, rel['source'], rel['target'], evidence))
                        continue
                    file_of = lambda lead: (lead[1][0] if lead[0] in {'region', 'suffix'} else lead[1]) if lead[0] in named else None  # noqa: E731
                    if 'none' in {starts[0], ends[0]}:
                        reason = 'not-a-file'
                    else:
                        reason = 'unresolved-end' if starts[0] in named or ends[0] in named else 'unresolved-ends'
                        suspended.add(starts, ends)
                    unchecked.append((line, rel['source'], rel['target'], evidence, reason, file_of(starts), file_of(ends)))
                if manifest.get('linkedRelationships') is True:
                    linked.append((source, members, compared, unchecked, suspended))
            except (ValueError, TypeError) as exc:
                issue('manifest', say('Invalid manifest: {reason}', reason=of(exc)), source)
    written_cache = {}

    def written_destinations(source):
        if source not in written_cache:
            text, found = texts.get(source, ''), set()
            lines = text.splitlines(keepends=True)
            contexts = fence_contexts([line.rstrip('\r\n') for line in lines]) if Path(source).suffix.lower() in MARKDOWN else None
            starts = [0]
            for line in lines:
                starts.append(starts[-1] + len(line))
            folder = os.path.dirname(source)
            for match in WRITTEN_DESTINATION.finditer(text):
                if contexts and contexts[min(bisect_right(starts, match.start()) - 1, len(contexts) - 1)]:
                    continue
                written = unquote((match[1] or match[2]).split('#')[0].split('?')[0]).strip()
                if not written or re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', written) or '\x00' in written:
                    continue
                if written.startswith('/'):
                    found.add(posixpath.normpath(written))
                    continue
                found.add(posixpath.normpath(posixpath.join(folder, written)))
                if not written.startswith(('./', '../')):
                    found.update(posixpath.normpath(posixpath.join(root, written)) for root in nodes[source]['roots'])
            written_cache[source] = found
        return written_cache[source]
    mirror_checks(linked, links, doubt, nodes, observe, written_destinations)
    for table in (lookup_entries, option_cache, resolution_cache, hidden_counts, status_cache, skill_cache, headers,
                  hidden_names, wiki_index, name_index, suffix_index, lookup_dirs, lookup_names):
        table.clear()
    entries = [n for n in nodes if is_entry(nodes[n])]
    entries_by_directory = {}
    for entry in entries:
        entries_by_directory.setdefault(Path(entry).parent, []).append(entry)
    for child in entries:
        for ancestor in Path(child).parent.parents:
            parents = entries_by_directory.get(ancestor)
            if parents:
                for parent in parents:
                    add_edge(parent, child, 'scope', evidence=say('Convention: instructions file in an ancestor folder. It does not affirm the precedence of a runtime.'))
                break
    for n in list(nodes.values()):
        if n['kind'] == 'skill':
            objects.append({'id': identity(n['id'], 'skill'), 'name': n.get('title', Path(n['path']).parent.name), 'type': 'skill', 'node': n['id'], 'manifest': None})
        elif n['kind'] == 'agent' and n['status'] == 'resolved':
            objects.append({'id': identity(n['id'], 'agent'), 'name': n.get('declaredName') or Path(n['path']).stem, 'type': 'agent', 'node': n['id'], 'manifest': None})
    root_info = []
    for root in roots:
        parents = [r for r in roots if r != root and within(Path(root), Path(r))]
        parent = max(parents, key=len) if parents else None
        root_info.append({'path': root, 'name': Path(root).name, 'parent': parent,
                          'level': len(Path(root).relative_to(parent).parts) if parent else 0,
                          'entries': [e for e in entries if root in nodes[e]['roots']]})
        if not any(root in nodes[e]['roots'] for e in entries) and not any(
                below(path, root) is not None and os.path.basename(path) in ENTRY for path in entries_omitted) and not any(
                root in nodes[n]['roots'] for n in chained(declared_starts, convention_starts)) and not any(
                conventions and (plugin == root or below(plugin, root) is not None) for plugin in plugin_roots):
            issue('no-entry', say('No AGENTS.md or CLAUDE.md in {root}.', root=root), root)
    if cut_keys:
        issue('limit', say('Limit of {max} relations reached: relations beyond it left out of the scan: {omitted}; '
                            'reachability, the signals and the resolution counts are computed without them.',
                            max=number(MAX_EDGES), omitted=number(len(cut_keys))))
    if unrelated['omitted']:
        issue('limit', say('Limit of {max} observations on references without a relation reached: observations beyond it left out of the scan: {omitted}.',
                           max=number(MAX_EDGES), omitted=number(unrelated['omitted'])), cut='observations')
    structure = structural_observations(edges, signal, endpoints)
    for item in scope_patterns:
        if not item['references'] and not item['files']:
            origin = str(Path(item['root']) / 'agent-architecture.json') if 'root' in item else roots[0] if roots else None
            issue('scope-unused-pattern', say('Scope pattern without effect ({kind}: {pattern}): no reference absorbed and no inventoried file matched. Review or remove the declaration.',
                                               kind=item['kind'], pattern=item['pattern']),
                  origin, None, pattern=item['pattern'], scopeKind=item['kind'])
    for item in scope_exclude:
        origin = str(Path(item['root']) / 'agent-architecture.json') if 'root' in item else roots[0] if roots else None
        if kept.get(id(item)):
            folders = list(kept[id(item)].values())
            issue('scope-kept-folder', say('Exclude pattern {pattern} matches folders a harness reads, such as {folder}: the reading keeps them ({count}). '
                                           'Narrow the pattern to the folders to leave out.', pattern=item['pattern'], folder=folders[0], count=number(len(folders))),
                  origin, None, pattern=item['pattern'], scopeKind='exclude', folder=folders[0], kept=len(folders))
        elif not item['folders']:
            if elsewhere.get(id(item)):
                issue('scope-unused-pattern', say('Exclude pattern without effect in this scan ({pattern}): the folders it matches belong to another open project, '
                                                  'which reads them by its own declaration; opened alone, this project leaves them out.', pattern=item['pattern']),
                      origin, None, pattern=item['pattern'], scopeKind='exclude')
                continue
            message = say('Exclude pattern without effect ({pattern}): no folder matched. Review or remove the declaration.', pattern=item['pattern'])
            if not lookup['complete']:
                message = say('{finding} Not conclusive: the scan did not list every folder, and the one the pattern names may be among them.', finding=message)
            issue('scope-unused-pattern', message, origin, None, pattern=item['pattern'], scopeKind='exclude',
                  **({} if lookup['complete'] else {'conclusive': False}))
    partial_roots = set(truncated_roots) | (set(roots) if cut_keys else set())
    for record in nodes.values():
        if record.get('analysis') in {'skipped', 'partial'}:
            partial_roots.update(record['roots'])
    for item in issues:
        if item['code'] == 'unreadable' and item['node']:
            partial_roots.update(owners(item['node']))
    reach = reachability(nodes, edges, inventoried_paths, declared_starts, absorbed_files, issue, partial_roots, convention_starts)
    resolution = dict.fromkeys((*RESOLUTION_MODES, 'unresolved'), 0)
    unscanned = excluded = 0
    for edge in edges:
        if edge['kind'] != 'scope':
            resolution[edge['resolvedBy'] or 'unresolved'] += 1
            status = nodes[edge['target']]['status']
            unscanned += status == 'unscanned'
            if status == 'excluded':
                excluded += 1
                current = edge['target']
                while current not in excluded_at and os.path.dirname(current) != current:
                    current = os.path.dirname(current)
                if current in excluded_at:
                    excluded_at[current]['references'] += 1
    resolution['unresolvedNames'] = unresolved_names
    resolution['unscanned'] = unscanned
    resolution['excluded'] = excluded
    if conventions_stats is not None:
        conventions_stats['harnesses'] = context_harnesses(nodes, roots)
        conventions_stats['facts'] = project_facts(nodes, texts, git_entries, homes, truncated_roots)
    marks = apply_marks(issues, nodes, root_marks, issue)
    return {'roots': root_info, 'nodes': list(nodes.values()), 'edges': edges, 'objects': objects,
            'issues': issues, 'signals': signals, 'scope': {'source': scope_source, 'patterns': scope_patterns, 'exclude': scope_exclude}, 'marks': marks,
            'stats': {'files': sum(n['kind'] not in {'directory', 'symlink', 'unresolved'} for n in nodes.values()),
                      'unresolvedTargets': sum(n['kind'] == 'unresolved' for n in nodes.values()),
                      'parsed': len(texts), 'edges': len(edges), 'entries': len(entries),
                      'resolution': resolution, 'structure': structure, 'reachability': reach,
                      'inventory': {'complete': inventory_complete, 'lookupComplete': lookup['complete'], 'omitted': lookup['size'] + cut_omitted,
                                    'omittedFiles': lookup_files, 'byTopLevel': top_level,
                                    'entriesOmitted': {'count': len(entries_omitted), 'paths': entries_omitted}},
                      'conventions': conventions_stats if conventions_stats is not None else {'enabled': False},
                      'ignored': ignored, 'probe': {'maxLevels': PROBE_LEVELS, 'ancestors': [{**item, 'probes': probe_counts.get(item['root'], 0)} for item in probe_stats]},
                      'relations': {'complete': not cut_keys, 'omitted': len(cut_keys), 'max': MAX_EDGES},
                      'observations': {'complete': not unrelated['omitted'], 'omitted': unrelated['omitted'], 'max': MAX_EDGES},
                      'headers': {**header_use, 'max': MAX_HEADER_BYTES}},
            'policy': {'excluded': sorted(EXCLUDED), 'maxNodes': MAX_FILES, 'maxLookup': MAX_LOOKUP, 'maxFileBytes': MAX_BYTES, 'maxTextBytes': MAX_TEXT_TOTAL, 'ai': False}}


UNCHECKED = {
    'source-not-read': 'the source file was not read whole (size, inventory limit, folder not read or type not analyzed)',
    'unresolved-end': 'one end does not resolve to a definite file (symbolic link, unverifiable absence or several candidates); '
                      'no link with its other end is reported as missing from the manifest',
    'unresolved-ends': 'neither end resolves to a definite file (symbolic link, unverifiable absence or several candidates); '
                       'no link it could be is reported as missing from the manifest',
    'not-a-file': 'one end is not a file path (address, anchor, placeholder, variable, wildcard or a path too long)',
    'manifest-end': 'one end is an agent-architecture.json, which is not a node of another manifest',
    'unresolved-link': 'the source has a link the reader did not resolve (symbolic link, unverifiable absence or candidates beyond those listed), and it may be the one of this relation',
    'ambiguous-link': 'the source has an ambiguous reference, and the target is among the candidates',
    'unread-folder-link': 'the source has a link to a folder the reader does not read, and the target is in it',
    'unextracted-link': 'the source writes the path of the target as a link target in a form the reader does not extract (link text over several lines, target or title on another line)',
}


def manifest_file(path):
    return os.path.basename(path) == 'agent-architecture.json'


def within_any(path, folders):
    while True:
        if path in folders:
            return True
        parent = os.path.dirname(path)
        if parent == path:
            return False
        path = parent


def ends_with(path, rest):
    return path == rest or path.endswith('/' + rest)


def tails(path):
    parts = path.split('/')
    return ['/'.join(parts[index:]) for index in range(len(parts) - 1, 0, -1)] + ([path] if parts[0] else [])


class Ends:
    def __init__(self):
        self.any, self.files, self.suffixes = False, set(), set()

    def add(self, matcher):
        kind, value = matcher
        if kind == 'any':
            self.any = True
        elif kind == 'files':
            self.files.update(value)
        else:
            self.suffixes.add(value)

    def matches(self, path):
        return self.any or path in self.files or bool(self.suffixes) and any(tail in self.suffixes for tail in tails(path))


class Suspension:
    def __init__(self):
        self.by_start, self.by_end, self.by_start_part, self.end_parts, self.everything = {}, {}, {}, set(), False

    @staticmethod
    def matcher(lead):
        kind, value = lead
        if kind in {'file', 'region'}:
            return 'files', frozenset((value[0] if kind == 'region' else value,))
        if kind == 'candidates':
            return 'files', value
        if kind == 'suffix':
            return 'suffix', value[1]
        return 'any', None

    def add(self, starts, ends):
        start, end = self.matcher(starts), self.matcher(ends)
        if start[0] == 'files':
            for each in start[1]:
                self.by_start.setdefault(each, Ends()).add(end)
        elif end[0] == 'files':
            for each in end[1]:
                self.by_end.setdefault(each, Ends()).add(start)
        elif start[0] == 'suffix':
            self.by_start_part.setdefault(start[1], Ends()).add(end)
        elif end[0] == 'suffix':
            self.end_parts.add(end[1])
        else:
            self.everything = True

    def covers(self, start, end):
        return (self.everything or start in self.by_start and self.by_start[start].matches(end)
                or end in self.by_end and self.by_end[end].matches(start)
                or bool(self.by_start_part) and any(tail in self.by_start_part and self.by_start_part[tail].matches(end) for tail in tails(start))
                or bool(self.end_parts) and any(tail in self.end_parts for tail in tails(end)))


def mirror_checks(linked, links, doubt, nodes, issue, written):
    for manifest, members, compared, unchecked, suspended in linked:
        declared, said = set(), set()

        def not_compared(line, written_start, written_end, evidence, reason, start, end):
            key = (start or written_start, end or written_end)
            if key in said:
                return
            said.add(key)
            pair = f'{printable(written_start)} → {printable(written_end)}'
            issue('manifest-unchecked', say('Manifest relation not checked against the links: {pair}. Reason: {reason}.', pair=pair, reason=say(UNCHECKED[reason])),
                  manifest, line, target=pair, reason=reason, evidence=evidence,
                  **({'from': start} if start else {}), **({'to': end} if end else {}), manifest=manifest)
        for start, end, line, written_start, written_end, evidence in compared:
            if (start, end) in declared:
                continue
            declared.add((start, end))
            if manifest_file(start) or manifest_file(end):
                not_compared(line, written_start, written_end, evidence, 'manifest-end', start, end)
                continue
            if end in links.get(start, ()) or nodes[start].get('status') in {'missing', 'declared'}:
                continue
            doubts = doubt.get(start, {'any': False, 'paths': (), 'regions': (), 'suffixes': ()})
            reason = ('source-not-read' if nodes[start].get('analysis') != 'parsed' else
                      'unresolved-link' if doubts['any'] or doubts['suffixes'] and any(tail in doubts['suffixes'] for tail in tails(end)) else
                      'ambiguous-link' if end in doubts['paths'] else
                      'unread-folder-link' if doubts['regions'] and within_any(end, doubts['regions']) else
                      'unextracted-link' if end in written(start) else None)
            if reason:
                not_compared(line, written_start, written_end, evidence, reason, start, end)
                continue
            pair = f'{printable(written_start)} → {printable(written_end)}'
            issue('manifest-mismatch', say('Manifest relation without a link in the source file: {pair}. With linkedRelationships, '
                                            'each relation has an explicit link from the source file to the target, outside a code block.', pair=pair),
                  manifest, line, target=pair, absent='link', evidence=evidence, **{'from': start, 'to': end, 'manifest': manifest})
        for item in unchecked:
            not_compared(*item)
        for start in sorted(members):
            if manifest_file(start):
                continue
            for end, (line, raw, evidence, syntax) in links.get(start, {}).items():
                if (end == start or end not in members or manifest_file(end) or (start, end) in declared
                        or suspended.covers(start, end)):
                    continue
                where = os.path.relpath(manifest, os.path.dirname(start))
                issue('manifest-mismatch', say('Link without a relation in the manifest {manifest}: {raw}. With linkedRelationships, '
                                                'each explicit link between two objects of the manifest is one of its relations.', manifest=where, raw=printable(raw)),
                      start, line, target=printable(raw), absent='relation', evidence=evidence, syntax=syntax,
                      **{'from': start, 'to': end, 'manifest': manifest})


def harness_conventions(nodes, texts, roots, plugin_roots):
    files = sorted(n for n, record in nodes.items() if record['status'] == 'resolved' and record['kind'] not in NOT_FILES)

    def under(base):
        return files[bisect_left(files, base + '/'):bisect_left(files, base + '0')]
    bases, undetected = [], set()
    for root in roots:
        for name in harness.HARNESSES:
            if harness.TABLES[name]['detect']['at'] == 'root':
                found = detects(nodes, root, harness.TABLES[name])
                bases.append((name, root, root, None))
                if not found:
                    undetected.add((name, root))
    for plugin in plugin_roots:
        bases.append(('claude-plugin', plugin, nodes[plugin + '/' + harness.PLUGIN_MANIFEST]['root'], plugin_patterns(plugin, nodes, texts)))
    matched, best, plain, covers = {}, {}, set(), {}
    for name, base, root, patterns in bases:
        quiet = (name, base) in undetected
        rules = [(rule, tuple(patterns.get(rule['id'], rule['patterns']) if patterns else rule['patterns']))
                 for rule in harness.TABLES[name]['rules'] if rule['anchor'] in LABEL_ANCHORS]
        rank = (quiet, harness.HARNESSES.index(name), -len(base))
        for n in under(base):
            relative = below(n, base)
            record = nodes[n]
            fields = record.get('frontmatter') or {} if record.get('analysis') == 'parsed' else None
            for rule, rule_patterns in rules:
                if rule['anchor'] in {'below', 'below-root'} and '/' not in relative or not harness.matches(rule_patterns, relative):
                    continue
                selectors = [harness.SELECTORS[code] for code in rule['condition'] if code in harness.SELECTORS]
                if fields is not None and not all(test(fields) for test in selectors):
                    continue
                if rule['reach'] and rule['load'] == 'never':
                    plain.add(n)
                if rule['reach'] or rule['load'] != 'never':
                    covers.setdefault(n, set()).add('claude-code' if name == 'claude-plugin' else name)
                if quiet:
                    if rule['reach'] and rule['load'] != 'never' and (n not in best or rank < best[n][0]):
                        best[n] = (rank, {'harness': name, 'rule': rule['id'], 'load': rule['load']})
                    break
                item = matched.setdefault((name, base, rule['id']), {'harness': name, 'table': harness.table(name), 'base': base, 'root': root,
                                                                     'rule': rule['id'], 'load': rule['load'], 'patterns': list(rule_patterns),
                                                                     'files': [], 'unread': []})
                item['files'].append(n)
                if fields is None and selectors:
                    item['unread'].append(n)
                if rule['reach'] and rule['load'] != 'never' and (n not in best or rank < best[n][0]):
                    best[n] = (rank, {'harness': name, 'rule': rule['id'], 'load': rule['load']})
                break
    order = {name: [rule['id'] for rule in harness.TABLES[name]['rules']] for name in harness.HARNESSES}
    listed = sorted(matched.values(), key=lambda item: (harness.HARNESSES.index(item['harness']), item['base'], order[item['harness']].index(item['rule'])))
    stats = {'enabled': True, 'tables': [harness.table(name) for name in harness.HARNESSES],
             'detected': [{'harness': name, 'base': base, 'root': root} for name, base, root, _ in bases if (name, base) not in undetected],
             'rules': [{key: value for key, value in item.items() if key != 'unread' or value} for item in listed],
             'covers': {n: [name for name in HARNESS_TABS if name in found] for n, found in sorted(covers.items())}}
    return {**dict.fromkeys(plain, {}), **{n: value for n, (_, value) in best.items()}}, stats


def detects(nodes, root, table):
    for item in table['detect']['any']:
        record = nodes.get(posixpath.join(root, item.rstrip('/')))
        if record is not None and record['kind'] != 'unresolved' and (record['kind'] == 'symlink' or (record['kind'] == 'directory') == item.endswith('/')):
            return True
    return False


HARNESS_TABS = ('claude-code', 'codex', 'cursor', 'antigravity', 'agents-md')
INSTALLED_BY = {'claude-code': 'claude', 'codex': 'codex', 'cursor': 'cursor', 'antigravity': 'gemini', 'agents-md': None}
CODEX_CONFIG = '/.codex/config.toml'
NOT_FILES = frozenset({'directory', 'symlink', 'unresolved'})
PROJECT_FACTS = ('repositories', 'truncated', 'settings', 'codex')
PROJECT_ANCHORS = frozenset({'cwd', 'repo', 'repo-cwd', 'disk-cwd', 'below', 'root', 'below-root'})
LABEL_ANCHORS = PROJECT_ANCHORS | {'plugin'}
LIST_ROLES = ('memory', 'above', 'user')
NOTHING_LISTED = {'lists': [], 'facts': {}, 'repositories': {}, 'refused': [], 'merged': [], 'unknown': []}


def context_harnesses(nodes, roots, installed=None):
    result = []
    for name in HARNESS_TABS:
        table = harness.TABLES[name]
        detected = [root for root in roots if detects(nodes, root, table)]
        result.append({'id': name, 'label': table['label'], 'detected': detected,
                       'installed': None if installed is None else INSTALLED_BY[name] in installed})
    return result


def config_facts(record, text):
    found = _external()
    codex = record['id'].endswith(CODEX_CONFIG)
    if text is None:
        state = 'too-large' if record.get('skippedBy') == 'size' else 'unreadable'
    else:
        state = 'too-large' if codex and record['bytes'] > found.TOML_BYTES else 'read'
    return found.codex_text(text, state) if codex else found.json_text(record['id'], text, state, whole=True)


def fact_file(path):
    return path.endswith(CODEX_CONFIG) or _external().json_kind(path) is not None


def project_facts(nodes, texts, git_entries, homes, truncated_roots):
    repositories = [{'path': folder, 'git': found} for folder, found in sorted(git_entries.items())
                    if not any(folder == home or below(home, folder) is not None for home in homes)]
    settings, codex = {}, {}
    for key in sorted(key for key in nodes if fact_file(key)):
        record = nodes[key]
        if record['kind'] not in NOT_FILES and record['root'] is not None:
            (codex if key.endswith(CODEX_CONFIG) else settings)[key] = config_facts(record, texts.get(key))
    return {'repositories': repositories, 'truncated': list(dict.fromkeys(truncated_roots)), 'settings': settings, 'codex': codex}


def lexical(source, raw, typ, linked=()):
    """Resolve references from outside the project lexically. Never probe the paths they name."""
    raw = raw.strip()
    if not raw or too_long(raw) or not utf8(raw) or typ in {'markdown', 'markdown-reference'} and raw.startswith('//'):
        return None
    named = TEST_ID.match(raw) if '::' in raw else None
    address = named[1] if named else raw
    lined = LINE_SUFFIX.fullmatch(address) if ':' in address else None
    address = lined[1] if lined and line_address(lined[2]) else address
    elided = ELISION_START.match(address)
    address = address[elided.end():] if elided else address
    if not address or address.startswith('#') or re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:', address) and not address.startswith('file:'):
        return None
    try:
        clean = unquote(urlsplit(address).path) if address.startswith('file:') else unquote(address.split('#')[0].split('?')[0])
    except ValueError:
        return None
    if not clean or '\x00' in clean or not utf8(clean) or any(char in clean for char in '*{}<>'):
        return None
    anchored = raw.startswith('file:') or clean.startswith(('/', './', '../', '~'))
    form = 'path' if anchored or '/' in clean else 'name' if EXTENSION.search(clean) else 'word'
    if clean == '~' or clean.startswith('~/'):
        clean = str(Path.home()) + clean[1:]
    elif clean.startswith('~'):
        return None
    name = posixpath.basename(clean.rstrip('/'))
    if typ == 'wiki' and name and not EXTENSION.search(name):
        names = [clean + '.md']
    elif typ in {'markdown', 'markdown-reference'} and name and '.' not in name:
        names = [clean, clean + '.md']
    else:
        names = [clean]
    starts = [(None, 'file')] if posixpath.isabs(clean) else [(posixpath.dirname(source), 'file'), *((root, 'root') for root in linked)]
    candidates = []
    for folder, mode in starts:
        for written in names:
            path = posixpath.normpath(written if folder is None else posixpath.join(folder, written))
            if (path, mode) not in candidates:
                candidates.append((path, mode))
    return candidates, form


def with_external(model, collected):
    found = _external()
    roots = [item['path'] for item in model['roots']]
    stats = model['stats']
    counts = {'nodes': len(model['nodes']), 'edges': len(model['edges']), 'issues': len(model['issues']), 'signals': len(model['signals'])}
    node_list = list(model['nodes'])
    position = {record['id']: index for index, record in enumerate(node_list)}
    nodes = {record['id']: record for record in node_list}
    replaced, added, edges, issues, texts = [], [], [], [], {}
    budget = {'bytes': 0, 'skipped': 0}
    relations = {'keys': set(), 'omitted': 0}

    def issue(code, message, node, line=None, **details):
        issues.append({'id': identity(code, message, node, line), 'code': code, 'message': message, 'node': node, 'line': line, **details})

    def inside(path):
        return any(path == root or below(path, root) is not None for root in roots)

    def put(record):
        key = record['id']
        if key in position:
            replaced.append(node_list[position[key]])
            node_list[position[key]] = record
        else:
            added.append(record)
        nodes[key] = record

    def left_out(record, size):
        if size > MAX_BYTES:
            record['skippedBy'] = 'size'
            issue('limit', say('File listed, but not analyzed: text size limit.'), record['id'])
        else:
            record['skippedBy'] = 'budget'
            budget['skipped'] += 1

    def read_text(record):
        path, suffix = record['id'], PurePosixPath(record['id']).suffix.lower()
        record['analysis'] = 'skipped'
        try:
            with open_regular_file(path) as stream:
                available = MAX_EXTERNAL_TEXT - budget['bytes']
                size = os.fstat(stream.fileno()).st_size
                if size > MAX_BYTES or size > available:
                    record['bytes'] = size
                    left_out(record, size)
                    return
                data = stream.read(min(MAX_BYTES, available) + 1)
            if len(data) > min(MAX_BYTES, available):
                left_out(record, len(data))
                return
            text = data.decode('utf-8').replace('\r\n', '\n').replace('\r', '\n')
        except (OSError, UnicodeError, ValueError) as exc:
            record['skippedBy'] = 'unreadable'
            issue('unreadable', say('Could not analyze: {reason}', reason=of(exc)), path)
            return
        budget['bytes'] += len(data)
        texts[path] = text
        record.update(analysis='parsed', bytes=len(data), sha256=hashlib.sha256(data).hexdigest(), lines=line_count(text))
        if not text.strip():
            record['blank'] = True
        if suffix in MARKDOWN:
            cuts = line_bytes(data, [value for value in harness.START_LINE_CUTS if record['lines'] > value])
            if cuts:
                record['lineBytes'] = cuts
            heading = re.search(r'^#\s+(.+)', text, re.M)
            if heading:
                record['title'] = heading[1][:160]
            name = declared_name(text)
            if name is not None:
                record['declaredName'] = name
            fields = rule_frontmatter(path, text)
            if fields is not None:
                record['frontmatter'] = fields

    def add_edge(source, target, typ, line, evidence, raw, mode, placeholder=None):
        key = (source, target, typ, line, source, '')
        if key in relations['keys']:
            return
        if len(edges) >= MAX_EXTERNAL_EDGES:
            relations['omitted'] += 1
            return
        if placeholder is not None:
            put(placeholder)
        relations['keys'].add(key)
        edges.append({'id': identity(*key), 'source': source, 'target': target, 'kind': typ, 'line': line, 'evidence': evidence,
                      'raw': raw, 'origin': source, 'confidence': 'deterministic', 'resolvedBy': mode})

    lists = sorted((item for item in collected['lists'] if item['role'] in LIST_ROLES), key=lambda item: LIST_ROLES.index(item['role']))
    members, patterns = {}, {}
    for item in lists:
        base, own = item['base'], members.setdefault(item['base'], [])
        for listed in item['files']:
            path = listed['path']
            if inside(path) or path in nodes and nodes[path]['kind'] != 'unresolved':
                continue
            link = listed['kind'] == 'symlink'
            relative = listed['relative']
            record = {'id': path, 'path': path, 'name': posixpath.basename(path), 'relative': relative,
                      'kind': 'symlink' if link else 'memory' if item['role'] == 'memory' and path.endswith('.md')
                      else kind(Path(path), (posixpath.basename(base), *relative.split('/'))),
                      'status': 'skipped' if link else 'resolved', 'root': None, 'roots': [], 'listRoot': base}
            put(record)
            own.append(path)
            patterns[path] = listed['pattern']
            if link:
                issue('symlink', say('Symbolic link listed without following its target.'), path)
            elif PurePosixPath(path).suffix.lower() in LIST_TEXT:
                read_text(record)
            if 'bytes' not in record and listed['size'] is not None and not link:
                record['bytes'] = listed['size']

    user = [(item['name'], item['base']) for item in collected['lists'] if item['role'] in {'user', 'managed'}]

    def forbidden(path):
        if inside(path):
            return True
        for name, base in user:
            relative = below(path, base)
            if relative is not None:
                return found.denied(name, relative)
        return found.denied(None, path.lstrip('/'))

    def linked_roots(item):
        return list(roots) if item['linkedTo'] == 'all' else [root for root in roots if root in item['linkedTo']]

    for item in lists:
        linked = []
        if item['role'] == 'memory':
            repositories = [(collected['repositories'].get(root) or {}).get('root') for root in linked_roots(item)]
            linked = list(dict.fromkeys(folder for folder in (*linked_roots(item), *repositories, item.get('source')) if folder))
        for source in members[item['base']]:
            suffix = PurePosixPath(source).suffix.lower()
            if source not in texts or suffix not in MARKDOWN:
                continue
            for raw, typ, line, evidence, fence, code in extract(texts[source], suffix, False, {}):
                written = lexical(source, raw, typ, linked)
                if written is None:
                    continue
                candidates, form = written
                target, mode = next(((path, mode) for path, mode in candidates if path in nodes), (None, None))
                placeholder = None
                if target is None:
                    if soft_reason(raw.strip(), fence, form, code) or typ == 'path' and raw.strip() in CONVENTION_NAMES:
                        continue
                    target = candidates[0][0]
                    if forbidden(target):
                        continue
                    placeholder = {'id': target, 'path': target, 'name': posixpath.basename(target) or target, 'relative': target,
                                   'kind': 'unresolved', 'status': 'external', 'root': None, 'roots': []}
                elif nodes[target]['kind'] == 'unresolved':
                    mode = None
                add_edge(source, target, typ, line, evidence, raw, mode, placeholder)

    reach = {}
    for table in harness.TABLES.values():
        for rule in table['rules']:
            if rule['reach']:
                reach.setdefault(rule['anchor'], set()).update(rule['patterns'])
    external_roots = []
    for item in lists:
        base, own = item['base'], members[item['base']]
        if not own and not item['truncated']:
            continue
        anchors = {'memory'} if item['role'] == 'memory' else PROJECT_ANCHORS if item['role'] == 'above' else {'user:' + item['name']}
        allowed = set().union(*(reach.get(anchor, ()) for anchor in anchors), found.EXTRA_PATTERNS.get(item['name'], ()) if item['role'] == 'user' else ())
        mine = set(own)
        starts = [path for path in own if nodes[path]['kind'] == 'entry' or patterns[path] in allowed]
        adjacency, inbound = {}, {}
        for edge in edges:
            if edge['source'] in mine and edge['target'] in mine and edge['resolvedBy']:
                adjacency.setdefault(edge['source'], []).append(edge['target'])
                if edge['source'] != edge['target']:
                    inbound.setdefault(edge['target'], set()).add(edge['source'])
        hops = dict.fromkeys(starts, 0)
        queue = deque(hops)
        while queue:
            current = queue.popleft()
            for target in adjacency.get(current, ()):
                if target not in hops and nodes[target]['status'] == 'resolved':
                    hops[target] = hops[current] + 1
                    queue.append(target)
        for path, count in hops.items():
            nodes[path]['hops'] = count
        partial = item['truncated'] or relations['omitted'] or any(nodes[path].get('analysis') == 'skipped' for path in own)
        for path in own:
            record = nodes[path]
            if path in hops or record['status'] != 'resolved' or PurePosixPath(path).suffix.lower() not in DOCUMENTS:
                continue
            message, details = unreached_finding(len(inbound.get(path, ())))
            if partial:
                details['conclusive'] = False
                message = partial_finding(message)
            issue('unreachable', message, path, None, **details)
        external_roots.append({'path': base, 'name': posixpath.basename(base), 'role': item['role'],
                               'harness': [name for name in item['harness'] if name in HARNESS_TABS], 'linkedTo': linked_roots(item),
                               **({'truncated': True} if item['truncated'] else {})})

    conventions = stats['conventions']
    if conventions.get('enabled'):
        bases = {item['name']: item['base'] for item in collected['lists'] if item['role'] in {'user', 'managed'}}
        bases.update((item['name'], item['path']) for item in collected['merged'] if item['role'] in {'user', 'managed'})
        bases = {name: bases[name] for name in (*harness.USER_BASES, *harness.MANAGED_BASES) if name in bases}
        conventions['harnesses'] = [{**item, 'installed': INSTALLED_BY[item['id']] in bases} for item in conventions['harnesses']]
        facts = conventions['facts']
        outside = dict(collected['facts'])
        for path in members.values():
            for key in path:
                if key not in outside and fact_file(key) and nodes[key]['kind'] not in NOT_FILES:
                    outside[key] = found.codex_config(key) if key.endswith(CODEX_CONFIG) else found.json_facts(key)
        for key in sorted(outside):
            (facts['codex'] if key.endswith('.toml') else facts['settings'])[key] = outside[key]
        facts['repository'] = {root: collected['repositories'][root] for root in roots if root in collected['repositories']}
        facts['bases'] = bases
        # An open root may already own the memory directory. Reuse its inventory without a second read or grant.
        if collected.get('openedMemory'):
            mapped = {base: {'folder': base, 'linkedTo': linked, 'files': []}
                      for base, linked in collected['openedMemory'].items()}
            for record in model['nodes']:
                folder, name = posixpath.split(record['path'])
                if (folder in mapped and record.get('root') and record['status'] == 'resolved' and record['kind'] not in NOT_FILES
                        and name.endswith('.md') and not name.startswith('.') and not found.denied(None, name)):
                    mapped[folder]['files'].append(record['id'])
            facts['openedMemory'] = list(mapped.values())
        if collected.get('emptyMemorySlugs'):
            facts['emptyMemorySlugs'] = collected['emptyMemorySlugs']
        facts['memory'] = [{'folder': item['base'], 'linkedTo': linked_roots(item), 'source': item.get('source'), 'slug': item.get('slug'),
                            'via': item.get('via'), 'grade': item.get('grade')} for item in collected['lists'] if item['role'] == 'memory']
        facts['managed'] = [{'name': item['name'], 'base': item['base'], 'harness': [name for name in item['harness'] if name in HARNESS_TABS],
                             'files': [{key: listed[key] for key in ('path', 'relative', 'kind', 'size')} for listed in item['files']],
                             'truncated': item['truncated']} for item in collected['lists'] if item['role'] == 'managed']
        facts['aboveUnread'] = next((list(item['paths']) for item in collected['unknown'] if item['code'] == 'above-unread'), [])
        facts['unknown'] = collected['unknown']
    stats['external'] = {'project': counts, 'replaced': replaced, 'refused': collected['refused'], 'merged': collected['merged'],
                         'truncated': [item['base'] for item in collected['lists'] if item['truncated']],
                         'text': {'bytes': budget['bytes'], 'max': MAX_EXTERNAL_TEXT, 'skipped': budget['skipped']},
                         'relations': {'complete': not relations['omitted'], 'omitted': relations['omitted'], 'max': MAX_EXTERNAL_EDGES}}
    return {**model, 'nodes': node_list + added, 'edges': model['edges'] + edges, 'issues': model['issues'] + issues,
            'external': external_roots}


def opened_only(model):
    if 'external' not in model:
        return model
    stats = model['stats']
    counts = stats['external']['project']
    replaced = {record['id']: record for record in stats['external']['replaced']}
    roots = [item['path'] for item in model['roots']]
    projected = {key: value for key, value in stats.items() if key != 'external'}
    conventions = projected['conventions']
    if conventions.get('enabled'):
        facts = {key: conventions['facts'][key] for key in PROJECT_FACTS}
        for key in ('settings', 'codex'):
            facts[key] = {path: value for path, value in facts[key].items() if any(path == root or below(path, root) is not None for root in roots)}
        projected['conventions'] = {**conventions, 'harnesses': [{**item, 'installed': None} for item in conventions['harnesses']], 'facts': facts}
    result = {**model, 'nodes': [replaced.get(record['id'], record) for record in model['nodes'][:counts['nodes']]],
              'edges': model['edges'][:counts['edges']], 'issues': model['issues'][:counts['issues']],
              'signals': model['signals'][:counts['signals']], 'stats': projected}
    del result['external']
    return result


def unreached_finding(inbound):
    if inbound:
        return (say('No path by explicit reference from the entries considered: referenced only by files that have no path either: {inbound}. '
                    'Candidate for review: the file can still be found by search, and the tool does not observe execution.', inbound=inbound),
                {'class': 'island', 'inbound': inbound})
    return (say('No path by explicit reference from the entries considered: no other file references it. '
                'Candidate for review: the file can still be found by search, and the tool does not observe execution.'),
            {'class': 'orphan', 'inbound': 0})


def legacy_code(item):
    if item['code'] not in {'unverified', 'outside-root'} or 'legacyId' not in item or 'syntax' not in item:
        return None
    return 'unresolved-name' if item.get('form') in NAME_FORMS.get(item['syntax'], ()) else 'broken'


def apply_marks(issues, nodes, root_marks, issue):
    if not root_marks:
        return []
    partial = (any(item['code'] in {'limit', 'unreadable'} for item in issues)
               or any(record.get('analysis') in {'partial', 'skipped'} for record in nodes.values()))
    for item in issues:
        code = item['code'] if item['code'] in project_marks.CODES else legacy_code(item)
        record = nodes.get(item['node']) if code and isinstance(item.get('node'), str) else None
        if record is None or record.get('root') not in root_marks:
            continue
        relative = below(item['node'], record['root'])
        mark = root_marks[record['root']][1].match(code, relative, item.get('target')) if relative else None
        if mark:
            item['expected'] = {'reason': mark['reason'], 'mark': mark['mark']}
    result, budget = [], [project_marks.SHADOW_BUDGET]
    for root, (manifest, marks) in root_marks.items():
        for position, (mark, matched) in enumerate(zip(marks.marks, marks.matched)):
            result.append({'root': root, **mark, 'matched': matched})
            if matched:
                continue
            pattern = project_marks.label(mark)
            shadow, checked = marks.shadowed_by(position, budget)
            if shadow is not None:
                message = say('Expected mark without effect ({pattern}): every observation it matches is taken first by an earlier mark, such as mark {mark}. '
                              'Review or remove the mark.', pattern=pattern, mark=marks.marks[shadow]['mark'])
                issue('expected-unused', message, manifest, mark['line'], discriminator=mark['mark'], pattern=pattern, mark=mark['mark'],
                      shadowedBy=marks.marks[shadow]['mark'])
                continue
            message = say('Expected mark without effect ({pattern}): no observation of this project matched it. Review or remove the mark.', pattern=pattern)
            if not checked:
                message = say('Expected mark without effect ({pattern}): it took no observation. Whether an earlier mark takes first what it matches '
                              'was not checked, past the limit of {max} comparisons in a scan. Review or remove the mark.',
                              pattern=pattern, max=number(project_marks.SHADOW_BUDGET))
            if partial:
                message = say('{finding} Not conclusive: the scan is partial, and what the mark covers may be in what was not read.', finding=message)
            issue('expected-unused', message, manifest, mark['line'], discriminator=mark['mark'], pattern=pattern, mark=mark['mark'],
                  **({'conclusive': False} if partial else {}))
    return result


def partial_finding(message):
    return say('{finding} Not conclusive: the scan of this root is partial (inventory cut, text not analyzed or relations cut).',
               finding=message, partial='root')


def reachability(nodes, edges, inventoried, declared_starts, exempt_files, issue, partial_roots=frozenset(), convention_starts=None):
    convention_starts = convention_starts or {}
    starts = {n: 'convention' for n in sorted(inventoried) if is_entry(nodes[n]) and nodes[n]['status'] == 'resolved'}
    for n in sorted(convention_starts):
        starts.setdefault(n, 'convention')
    for n in sorted(declared_starts):
        starts.setdefault(n, declared_starts[n])
    if not starts:
        return None
    adjacency, inbound = {}, {}
    for edge in edges:
        if edge['kind'] == 'scope':
            continue
        adjacency.setdefault(edge['source'], []).append(edge['target'])
        if edge['source'] != edge['target']:
            inbound.setdefault(edge['target'], set()).add(edge['source'])
    hops = dict.fromkeys(starts, 0)
    queue = deque(hops)
    while queue:
        current = queue.popleft()
        for target in adjacency.get(current, ()):
            if target not in hops and nodes[target]['status'] == 'resolved':
                hops[target] = hops[current] + 1
                queue.append(target)
    for n, count in hops.items():
        nodes[n]['hops'] = count
    referenced_directories = {target for source in hops for target in adjacency.get(source, ()) if nodes[target]['kind'] == 'directory'}
    documents, unreached, exempt = [], [], 0
    for n in sorted(inventoried):
        record = nodes[n]
        if record['status'] != 'resolved' or record['kind'] == 'directory' or Path(n).suffix.lower() not in DOCUMENTS:
            continue
        if n in starts:
            documents.append(n)
        elif n in exempt_files:
            exempt += 1
        else:
            documents.append(n)
            if n not in hops:
                unreached.append(n)
    orphans = islands = 0
    for n in unreached:
        sources = inbound.get(n, ())
        message, details = unreached_finding(len(sources))
        islands += bool(sources)
        orphans += not sources
        outer, current = min(nodes[n]['roots'], key=len), os.path.dirname(n)
        while current not in referenced_directories and current != outer and len(current) > len(outer):
            current = os.path.dirname(current)
        if current in referenced_directories:
            details['referencedAncestor'] = current
        if partial_roots.intersection(nodes[n]['roots']):
            details['conclusive'] = False
            message = partial_finding(message)
        elif partial_roots:
            details['conclusive'] = False
            message = say('{finding} Not conclusive: the scan of another root of the workspace is partial, and a file of it may reference this one.',
                           finding=message, partial='other-root')
        issue('unreachable', message, n, None, **details)
    reached = [hops[n] for n in documents if n in hops]
    return {'starts': [{'node': n, 'source': source, **(convention_starts.get(n, {}) if source == 'convention' else {}),
                        **({'declared': declared_starts[n]} if source != declared_starts.get(n, source) else {})}
                       for n, source in starts.items()],
            'documents': len(documents), 'reachable': len(reached), 'unreachable': len(unreached),
            'orphans': orphans, 'islands': islands, 'exempt': exempt,
            'hops': {'max': max(reached) if reached else None, 'median': median_low(reached) if reached else None}}


def find_path(model, start, end, direction='directed', conventions=False):
    ids = {n['id'] for n in model['nodes']}
    if start not in ids or end not in ids:
        raise ValueError(say('Select two files of the workspace.'))
    if direction not in {'directed', 'undirected'}:
        raise ValueError(say('Invalid direction.'))
    adjacency = {}
    for edge in model['edges']:
        if edge['kind'] == 'scope' and not conventions:
            continue
        adjacency.setdefault(edge['source'], []).append((edge['target'], edge['id'], False))
        if direction == 'undirected':
            adjacency.setdefault(edge['target'], []).append((edge['source'], edge['id'], True))
    parents = {start: None}
    queue = deque([start])
    while queue:
        current = queue.popleft()
        if current == end:
            steps, node_ids = [], [end]
            while parents[current] is not None:
                previous, edge, reverse = parents[current]
                steps.append({'edge': edge, 'reverse': reverse})
                node_ids.append(previous)
                current = previous
            return {'found': True, 'nodes': node_ids[::-1], 'steps': steps[::-1]}
        for neighbor, edge, reverse in adjacency.get(current, []):
            if neighbor not in parents:
                parents[neighbor] = (current, edge, reverse)
                queue.append(neighbor)
    return {'found': False, 'nodes': [], 'steps': []}
