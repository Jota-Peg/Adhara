from __future__ import annotations

import json
import re
import unicodedata
from bisect import bisect_right

try:
    from .scope import BIDI, _pattern, pattern_regex
    from .texts import of, say
except ImportError:
    from scope import BIDI, _pattern, pattern_regex
    from texts import of, say

KEY = 'expected'
# A mark on a name-only resolution could silently follow it to a different file.
CODES = ('broken', 'unresolved-name', 'ambiguous', 'unreachable')
FIELDS = ('code', 'in', 'to', 'reason')
MAX_MARKS = 200
MAX_REASON = 500
MAX_TARGET = 4096
SHADOW_BUDGET = 20_000
WHITESPACE = json.decoder.WHITESPACE


def normal(text):
    return text.replace('\r\n', '\n').replace('\r', '\n').replace('\t', ' ').strip()


def hidden(text, breaks=True):
    return any(ord(char) in BIDI or unicodedata.category(char) == 'Cc' and not (breaks and char == '\n') for char in text)


def _text(value, field):
    if any('\ud800' <= char <= '\udfff' for char in value):
        raise ValueError(say('{field}: a text with a character that is not valid UTF-8 (a JSON escape such as \\udcff) is not accepted.', field=field))
    return value


def locate(text):
    decoder = json.JSONDecoder()

    def skip(cursor):
        return WHITESPACE.match(text, cursor).end()
    try:
        json.loads(text)
        cursor = skip(0)
        if text[cursor] != '{':
            return (), []
        cursor = skip(cursor + 1)
        spans, items = [], []
        while text[cursor] != '}':
            key, cursor = decoder.raw_decode(text, cursor)
            cursor = skip(skip(cursor) + 1)
            start = cursor
            if key == KEY and text[cursor] == '[':
                items, cursor = [], skip(cursor + 1)
                while text[cursor] != ']':
                    items.append(cursor)
                    cursor = skip(decoder.raw_decode(text, cursor)[1])
                    if text[cursor] == ',':
                        cursor = skip(cursor + 1)
                end = cursor + 1
            else:
                end = decoder.raw_decode(text, cursor)[1]
                if key == KEY:
                    items = []
            if key == KEY:
                spans.append((start, end))
            cursor = skip(end)
            if text[cursor] == ',':
                cursor = skip(cursor + 1)
        return tuple(spans), items
    except (ValueError, IndexError, RecursionError):
        return (), []


def _item(item):
    if not isinstance(item, dict):
        raise ValueError(say('a mark must be a JSON object.'))
    unknown = sorted(str(key) for key in item if key not in FIELDS)
    if unknown:
        sample = ', '.join(repr(key[:60]) + ('…' if len(key) > 60 else '') for key in unknown[:5])
        raise ValueError(say('unknown field {sample}; a mark has code, in, to and reason.', sample=sample))
    code = item.get('code')
    if not isinstance(code, str) or code not in CODES:
        raise ValueError(say('code must be one of {codes}.', codes=', '.join(CODES)))
    if 'in' not in item:
        raise ValueError(say('in is required: the path or the pattern of the files.'))
    if isinstance(item['in'], str) and hidden(item['in'], breaks=False):
        raise ValueError(say('{field} cannot have control characters or text direction marks.', field='in'))
    mark = {'code': code, 'in': _pattern(item['in'], 'in')}
    if 'to' in item:
        if code == 'unreachable':
            raise ValueError(say('to does not apply to unreachable, which has no target.'))
        if not isinstance(item['to'], str) or not 1 <= len(item['to']) <= MAX_TARGET:
            raise ValueError(say('to must be a text of 1 to {max} characters.', max=MAX_TARGET))
        if hidden(_text(item['to'], 'to'), breaks=False):
            raise ValueError(say('{field} cannot have control characters or text direction marks.', field='to'))
        mark['to'] = item['to']
    reason = normal(item['reason']) if isinstance(item.get('reason'), str) else ''
    if not 1 <= len(reason) <= MAX_REASON:
        raise ValueError(say('reason is required: a text of 1 to {max} characters.', max=MAX_REASON))
    if hidden(_text(reason, 'reason')):
        raise ValueError(say('The reason cannot have control characters or text direction marks; only line breaks are accepted.'))
    mark['reason'] = reason
    return mark


def read(text, value):
    spans, starts = locate(text)
    newlines = [match.start() for match in re.finditer('\n', text)]

    def line(offset):
        return bisect_right(newlines, offset) + 1
    whole = line(spans[-1][0]) if spans else None
    if not isinstance(value, list):
        return [], [(whole, say('The expected list must be a list of marks; it was ignored.'))]
    if len(value) > MAX_MARKS:
        return [], [(whole, say('The expected list takes at most {max} marks; it has {count} and was ignored whole.', max=MAX_MARKS, count=len(value)))]
    marks, problems = [], []
    for index, item in enumerate(value):
        where = line(starts[index]) if index < len(starts) else whole
        try:
            marks.append({'mark': index, **_item(item), 'line': where})
        except ValueError as exc:
            problems.append((where, say('Invalid expected mark {index}, ignored: {reason}', index=index, reason=of(exc))))
    return marks, problems


def label(mark):
    return ' '.join([mark['code'], mark['in']] + ([mark['to']] if 'to' in mark else []))


class Marks:
    def __init__(self, marks):
        self.marks = marks
        self.matched = [0] * len(marks)
        self.taken = {}
        groups = {}
        for position, mark in enumerate(marks):
            groups.setdefault((mark['code'], mark.get('to')), []).append(position)
        self.groups = {key: re.compile('|'.join(f'(?P<m{position}>{pattern_regex(marks[position]["in"])})' for position in positions))
                       for key, positions in groups.items()}

    def match(self, code, relative, target):
        found = None
        for key in {(code, None), (code, target)}:
            group = self.groups.get(key)
            hit = group.fullmatch('/' + relative) if group is not None else None
            if hit:
                position = int(hit.lastgroup[1:])
                found = position if found is None else min(found, position)
        if found is None:
            return None
        self.matched[found] += 1
        for key in {(code, None), (code, target)}:
            self.taken.setdefault(key, {}).setdefault(relative, found)
        return self.marks[found]

    def shadowed_by(self, position, budget):
        mark = self.marks[position]
        own = re.compile(pattern_regex(mark['in']))
        for relative, taker in self.taken.get((mark['code'], mark.get('to')), {}).items():
            if budget[0] <= 0:
                return None, False
            budget[0] -= 1
            if own.fullmatch('/' + relative):
                return taker, True
        return None, True
