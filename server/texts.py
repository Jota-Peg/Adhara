from __future__ import annotations

import re

PLACEHOLDER = re.compile(r'\{([A-Za-z]\w*)\}')
MAX_DEPTH = 4
MAX_PARAMS = 32
MAX_LENGTH = 8192


class Text(str):
    def __new__(cls, phrase, params=None):
        params = dict(params or {})
        self = super().__new__(cls, PLACEHOLDER.sub(lambda match: str(params[match[1]]) if match[1] in params else match[0], phrase))
        self.phrase, self.params = phrase, params
        return self

    def __copy__(self):
        return self

    def __deepcopy__(self, memo):
        return self

    def __reduce__(self):
        return Text, (self.phrase, self.params)

    def mapped(self, change):
        if hasattr(self, 'number'):
            return self
        return Text(self.phrase, {name: value.mapped(change) if is_text(value) else change(value) if isinstance(value, str) else value
                                  for name, value in self.params.items()})


def say(phrase, /, **params):
    return Text(phrase, params)


def plural(count, one, other, /, **params):
    return Text(one if count == 1 else other, {'count': count, **params})


def number(value):
    result = Text(f'{value:,}')
    result.number = value
    return result


def is_text(value):
    return isinstance(value, str) and isinstance(getattr(value, 'phrase', None), str) and isinstance(getattr(value, 'params', None), dict)


def of(exc):
    return exc.args[0] if len(exc.args) == 1 and is_text(exc.args[0]) else str(exc)


def wire(value):
    if type(getattr(value, 'number', None)) is int:
        return {'number': value.number}
    params = {name: wire(item) if is_text(item) else item if item is None or type(item) in (bool, int, float) else str(item)
              for name, item in value.params.items()}
    saved = getattr(value, 'earlier', None)
    return {'phrase': str(value.phrase), **({'params': params} if params else {}), **({'earlier': saved} if type(saved) is str else {})}


def unwire(value, depth=0):
    if type(value) is dict and set(value) == {'number'} and type(value['number']) is int and depth:
        return number(value['number'])
    if type(value) is not dict or set(value) - {'phrase', 'params'} or depth > MAX_DEPTH:
        return None
    phrase, params = value.get('phrase'), value.get('params', {})
    if type(phrase) is not str or len(phrase) > MAX_LENGTH or type(params) is not dict or len(params) > MAX_PARAMS:
        return None
    restored = {}
    for name, item in params.items():
        if type(name) is not str or len(name) > 100:
            return None
        if type(item) is dict:
            item = unwire(item, depth + 1)
            if item is None:
                return None
        elif not (item is None or type(item) in (bool, int) or (type(item) is str and len(item) <= MAX_LENGTH)
                  or (type(item) is float and item == item and abs(item) != float('inf'))):
            return None
        restored[name] = item
    return Text(phrase, restored)


EARLIER = 'reason recorded by an earlier version of the app'


def earlier(sentence):
    text = say(EARLIER)
    text.earlier = sentence
    return text


def restored(sentence, value):
    found = unwire(value)
    return found if found is not None and str(found) == sentence else earlier(sentence)


def spelled(data, skip=frozenset()):
    if type(data) is list:
        return [spelled(item, skip) for item in data]
    if type(data) is not dict:
        return data
    result = {}
    for key, value in data.items():
        if type(value) is dict or (type(value) is list and key not in skip):
            result[key] = spelled(value, skip)
            if type(value) is list and any(is_text(item) and item.params for item in value):
                result[f'{key}Phrase'] = [wire(item) if is_text(item) and item.params else None for item in value]
        else:
            result[key] = value
            if is_text(value) and value.params:
                result[f'{key}Phrase'] = wire(value)
    return result
