from __future__ import annotations

import json
import os
import posixpath
import re
from datetime import datetime

try:
    from . import audit
    from .project_marks import hidden, normal
    from .scanner import MAX_BYTES, InvalidInput, below, open_regular_file
    from .scope import KINDS, _pattern, validate_scope
    from .texts import number, plural, say
except ImportError:
    import audit
    from project_marks import hidden, normal
    from scanner import MAX_BYTES, InvalidInput, below, open_regular_file
    from scope import KINDS, _pattern, validate_scope
    from texts import number, plural, say

KEY = re.compile(r'[0-9a-f]{16}')
MAX_REASON = 500
MAX_PER_ROOT = 5000
LIMIT_TEXT = number(MAX_PER_ROOT)
MAX_TEXT = 4096
MAX_CODE = 100
MAX_TIME = 64
ABSORBABLE = {'broken', 'unresolved-name'}


def _light(item, path, extra):
    return {'code': item['code'], '_root': None, 'path': path, 'line': item.get('line'), **extra}


def annotate(model):
    frame = audit._Frame(model['roots'])
    nodes = {node['id']: node for node in model['nodes']}
    manifests = {}

    def manifest(root):
        if root not in manifests:
            manifests[root] = manifest_state(root)
        return manifests[root]
    by_line = {}
    for edge in model['edges']:
        if edge['kind'] != 'scope':
            by_line.setdefault((edge['origin'], edge['line']), []).append(edge)
    per_root = {}
    for kind in ('issues', 'signals'):
        for index, item in enumerate(model[kind]):
            root, path = frame.locate(item.get('node'))
            if root is None:
                continue
            if kind == 'issues':
                extra = {field: item[field] for field in ('target', 'pattern') if item.get(field) is not None}
            else:
                target = _signal_target(item, frame, root)
                extra = {'target': target} if target is not None else {}
            per_root.setdefault(root, []).append((kind, index, _light(item, path, extra)))
    keys, facts = {'issues': {}, 'signals': {}}, {}
    for root, members in per_root.items():
        audit._identity([light for _, _, light in members], False)
        found = facts.setdefault(frame.roots[root], {})
        for kind, index, light in members:
            keys[kind][index] = light['id']
            target = light.get('target', light.get('pattern'))
            found[light['id']] = {'code': light['code'], 'path': _bounded(light['path']), 'target': _bounded(target)}
    issues = []
    for index, issue in enumerate(model['issues']):
        if index not in keys['issues']:
            issues.append(issue)
            continue
        hint = suggestion(issue, frame, nodes, by_line, manifest)
        issues.append({**issue, 'key': keys['issues'][index], **({'suggestion': hint} if hint else {})})
    signals = [{**signal, 'key': keys['signals'][index]} if index in keys['signals'] else signal
               for index, signal in enumerate(model['signals'])]
    return issues, signals, facts


def _signal_target(signal, frame, root):
    if signal['code'] != 'repeated-reference' or not isinstance(signal.get('to'), str):
        return None
    return posixpath.relpath(signal['to'], frame.roots[root])


def suggestion(issue, frame, nodes, by_line, manifest):
    code = issue['code']
    node = issue.get('node')
    if code not in ABSORBABLE and code != 'unreachable' or frame.locate(node)[0] is None:
        return None
    places = []
    for index in frame.order:
        if frame.inside(node, index) is None:
            continue
        root = frame.roots[index]
        hint = _hint(code, issue, root, nodes, by_line)
        if hint is None:
            continue
        places.append({'root': root, **hint, 'manifest': manifest(root)})
        if hint['pattern'] is None and len(places) == 1:
            break
    return {'places': places} if places else None


def _literal(text):
    return '*' not in text and '?' not in text


def _hint(code, issue, project, nodes, by_line):
    if code in ABSORBABLE:
        edge = next((edge for edge in by_line.get((issue['node'], issue.get('line')), ())
                     if edge['raw'] == issue.get('target')), None)
        destination = below(edge['target'], project) if edge else None
        if not destination:
            return None
        folder = posixpath.dirname(destination)
        if str(issue.get('target', '')).endswith('/'):
            basis, literal, pattern = 'directory', destination, destination + '/'
        elif not folder:
            basis, literal, pattern = 'root-file', destination, destination
        elif (nodes.get(f'{project}/{folder}') or {}).get('kind') == 'directory':
            basis, literal, pattern = 'existing-folder', destination, destination
        else:
            basis, literal, pattern = 'folder', folder, folder + '/'
        kinds = ['runtimeWorkspace', 'localFiles']
    else:
        relative = below(issue['node'], project)
        if not relative:
            return None
        folder, name = posixpath.split(relative)
        container = posixpath.dirname(folder)
        if name == 'SKILL.md' and folder and posixpath.basename(container) == 'skills':
            basis, literal, pattern, kinds = 'skills', container, f'{container}/*/SKILL.md', ['implicitLoads']
        elif name.endswith('.md') and (folder == '.claude/agents' or folder.endswith('/.claude/agents')):
            basis, literal, pattern, kinds = 'agents', folder, f'{folder}/*.md', ['implicitLoads']
        else:
            return {'basis': 'generic', 'pattern': None, 'kinds': []}
    if not _literal(literal):
        return {'basis': 'wildcard', 'pattern': None, 'kinds': []}
    try:
        for kind in kinds:
            _pattern(pattern, kind)
    except ValueError:
        return None
    return {'basis': basis, 'pattern': pattern, 'kinds': kinds}


def manifest_state(root):
    try:
        with open_regular_file(os.path.join(root, 'agent-architecture.json')) as stream:
            data = stream.read(MAX_BYTES + 1)
    except FileNotFoundError:
        return {'state': 'absent', 'lists': []}
    except (OSError, ValueError):
        return {'state': 'unreadable', 'lists': []}
    try:
        if len(data) > MAX_BYTES:
            raise ValueError
        manifest = json.loads(data.decode('utf-8'))
    except (ValueError, RecursionError):
        return {'state': 'broken', 'lists': []}
    if not isinstance(manifest, dict):
        return {'state': 'broken', 'lists': []}
    if 'scope' not in manifest:
        return {'state': 'no-scope', 'lists': []}
    try:
        validate_scope(manifest['scope'])
    except ValueError:
        return {'state': 'invalid-scope', 'lists': []}
    lists = [kind for kind in KINDS if kind in manifest['scope']]
    return {'state': 'scope' if lists or manifest['scope'].get('exclude') else 'empty-scope', 'lists': lists}


def _bounded(value):
    return value[:MAX_TEXT] if isinstance(value, str) else None


def _text(value, limit):
    return value if isinstance(value, str) and len(value) <= limit else None


def _mark(key, entry):
    if not isinstance(key, str) or not KEY.fullmatch(key) or not isinstance(entry, dict):
        return None
    reason = normal(entry['reason']) if isinstance(entry.get('reason'), str) else None
    code, reason, at = _text(entry.get('code'), MAX_CODE), _text(reason, MAX_REASON), _text(entry.get('at'), MAX_TIME)
    path, target = entry.get('path'), entry.get('target')
    if not code or reason is None or hidden(reason) or not at:
        return None
    if path is not None and _text(path, MAX_TEXT) is None or target is not None and _text(target, MAX_TEXT) is None:
        return None
    return {'code': code, 'path': path, 'target': target, 'reason': reason, 'at': at}


def _moment(mark):
    try:
        return datetime.fromisoformat(mark['at']).timestamp()
    except (ValueError, OverflowError, OSError):
        return float('-inf')


def restore(value):
    report = {'invalid': 0, 'over': 0, 'normalized': 0}
    if value is None:
        return {}, report
    if not isinstance(value, dict):
        report['invalid'] = 1
        return {}, report
    marks = {}
    for root, entries in value.items():
        if not isinstance(root, str) or not root or '\x00' in root or not os.path.isabs(root) or not isinstance(entries, dict):
            report['invalid'] += len(entries) if isinstance(entries, dict) else 1
            continue
        canonical = os.path.normpath(root)
        if canonical != root:
            report['normalized'] += 1
        kept = marks.setdefault(canonical, {})
        for key, entry in entries.items():
            mark = _mark(key, entry)
            if mark is None:
                report['invalid'] += 1
            elif key not in kept or _moment(mark) > _moment(kept[key]):
                kept[key] = mark
    for root, kept in list(marks.items()):
        if len(kept) > MAX_PER_ROOT:
            ordered = sorted(kept.items(), key=lambda pair: (-_moment(pair[1]), pair[0]))
            report['over'] += len(kept) - MAX_PER_ROOT
            marks[root] = dict(ordered[:MAX_PER_ROOT])
        elif not kept:
            del marks[root]
    return marks, report


def restore_messages(report):
    messages = []
    if report['invalid']:
        messages.append(plural(report['invalid'], 'An invalid mark of an expected observation in the saved state was ignored.',
                               '{count} invalid marks of expected observations in the saved state were ignored.'))
    if report['over']:
        messages.append(plural(report['over'], 'A mark of an expected observation above the ceiling of {limit} per project was left out; the most recent ones stayed.',
                               '{count} marks of expected observations above the ceiling of {limit} per project were left out; the most recent ones stayed.',
                               limit=LIMIT_TEXT))
    if report['normalized']:
        messages.append(plural(report['normalized'], 'The path of a project with marks was in a non-canonical form (with a trailing slash, for example) and was normalized.',
                               'The paths of {count} projects with marks were in a non-canonical form (with a trailing slash, for example) and were normalized.'))
    return messages


def limit_message(orphans):
    return say('Limit of {limit} marks in this project reached. Marks without a matching observation count too '
               '({orphans} now) and can be removed in the Audit; remove marks before creating others.', limit=LIMIT_TEXT, orphans=orphans)


def validate(root, key, expected, reason, open_roots):
    if not isinstance(root, str) or root not in open_roots:
        raise InvalidInput(say('The project is not open: open the folder before marking observations.'))
    if not isinstance(key, str) or not KEY.fullmatch(key):
        raise InvalidInput(say('Malformed observation key.'))
    if expected is None:
        expected = True
    if not isinstance(expected, bool):
        raise InvalidInput(say('The expected option must be a boolean.'))
    if reason is None:
        reason = ''
    if not isinstance(reason, str):
        raise InvalidInput(say('The reason must be a text of up to {max} characters.', max=MAX_REASON))
    reason = normal(reason)
    if len(reason) > MAX_REASON:
        raise InvalidInput(say('The reason must be a text of up to {max} characters.', max=MAX_REASON))
    if hidden(reason):
        raise InvalidInput(say('The reason cannot have control characters or text direction marks; only line breaks are accepted.'))
    return expected, reason
