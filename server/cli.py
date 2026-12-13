from __future__ import annotations

import argparse
import json
import os
import sys
import unicodedata
from pathlib import Path

from . import audit as audit_report, doc_snapshot, file_inventory, suite_contract
from .doc_snapshot import document_lines, excerpt_sha256
from .protected import sources as protected_sources
from .scanner import InvalidInput, ReaderError, open_regular_file

MAX_INPUT_BYTES = 8 * 1024 * 1024
EXIT_CODES = {'pass': 0, 'fail': 1, 'error': 2, 'inconclusive': 3}
MAX_LINES = 50
MAX_LINES_BYTES = 16 * 1024
MAX_FIELD = 500
LINE_SEVERITIES = frozenset({'warning', 'error'})
VERSION = 'aae 4 (CLI contract v4: audit v3, schema v2; other reports v1)'
REPORT_VERSIONS = {'schema': 2, 'audit': 3, 'compare-audit': 1, 'freeze': 1, 'inventory': 1, 'protected': 1, 'error': 1}


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise InvalidInput(message)


def control_path(filename):
    text = os.path.expanduser(str(filename))
    kept = [] if text.startswith('/') else [part for part in os.getcwd().split('/') if part]
    for part in text.split('/'):
        if part in {'', '.'}:
            continue
        if part == '..':
            if kept and os.path.islink('/' + '/'.join(kept)):
                raise InvalidInput(f'Path with .. right after a symbolic link: {filename}. '
                                   'Control files do not follow links; use the real path.')
            if kept:
                kept.pop()
            continue
        kept.append(part)
    return Path('/' + '/'.join(kept))


def load_json(filename):
    path = control_path(filename)
    try:
        with open_regular_file(path) as stream:
            data = stream.read(MAX_INPUT_BYTES + 1)
    except ValueError:
        raise InvalidInput(f'The control JSON must be a regular file (not a folder, FIFO or device): {filename}') from None
    if len(data) > MAX_INPUT_BYTES:
        raise InvalidInput('Control JSON exceeds 8 MiB.')

    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise InvalidInput('Control JSON contains a duplicate key.')
            result[key] = value
        return result

    def constant(_):
        raise InvalidInput('Control JSON contains a non-finite number.')

    try:
        return json.loads(data, object_pairs_hook=pairs, parse_constant=constant)
    except (UnicodeError, json.JSONDecodeError, RecursionError):
        raise InvalidInput('Invalid control JSON.') from None


def parser():
    result = Parser(description='Audit document architectures of file-based agents. JSON output; sources are read-only.')
    result.add_argument('--version', action='version', version=VERSION)
    commands = result.add_subparsers(dest='command', required=True, parser_class=Parser)
    commands.add_parser('protected', help='List the effective protected paths (variable and state files) with their source; error if the configuration is broken.')
    commands.add_parser('schema', help='JSON contract, a valid suite example and command options.')
    audit = commands.add_parser('audit', help='Structural audit v3: summary, findings with stable ids, declared scope and requirement reach.')
    audit.add_argument('--root', action='append', required=True)
    audit.add_argument('--suite')
    audit.add_argument('--scope', help='Scope JSON, version 1 (runtimeWorkspace, localFiles, entries, implicitLoads) or 2 (also exclude); replaces the embedded scope.')
    audit.add_argument('--summary', action='store_true', help='Omit findings and paths; keep summary, gate, metrics and findingsOmitted; lists that grow with the tree are cut to --top items, with a <list>Total count.')
    audit.add_argument('--code', action='append', default=[], help='List only findings with this code (repeatable; accepts commas).')
    audit.add_argument('--source', action='append', default=[], help='List only findings whose path matches the pattern (repeatable; same syntax as the scope).')
    audit.add_argument('--top', type=int, default=audit_report.DEFAULT_TOP, help='Items in summary.topSources/topTargets, 1 to 100.')
    audit.add_argument('--fail-on', action='append', default=[], help='Code (or any = warning/error) that makes the status fail; repeatable; accepts commas.')
    audit.add_argument('--no-conventions', action='store_true', help='Read without the harness tables: only AGENTS.md/CLAUDE.md and the declared scope start the reading; conventions {enabled: false}, no alwaysLoaded.byHarness, conventionsHash null.')
    audit.add_argument('--no-expected', action='store_true', help='Do not read the project marks (expected in agent-architecture.json): no finding carries expected, no expected-unused, expectedHash null.')
    delta = commands.add_parser('compare-audit', help='New, resolved and persisting findings between two audit v3 reports (matched by id).')
    delta.add_argument('--before', required=True)
    delta.add_argument('--after', required=True)
    delta.add_argument('--fail-on', action='append', default=[], help='Code (or any) that, among the NEW findings, makes the status fail; a different context (suite, contract, effective scope, harness conventions or project marks) yields audit-context-differs, which --fail-on also accepts; any includes it.')
    delta.add_argument('--format', choices=('json', 'lines'), default='json', help='lines: plain text, one line per new warning, error or finding --fail-on counts (path:line code target [expected: reason]) and per audit-context-differs '
                                                                                   f'or comparison-incomplete, nothing else; at most {MAX_LINES} lines and {MAX_LINES_BYTES} bytes; same exit codes.')
    freeze = commands.add_parser('freeze', help='Bind (or verify) each requirement to the current content with contentHash; prints the resulting suite without writing files.')
    freeze.add_argument('--root', action='append', required=True)
    freeze.add_argument('--suite', required=True)
    freeze.add_argument('--relocate', action='store_true', help='A stale requirement follows the identical excerpt only if it exists in exactly one place in the snapshot.')
    freeze.add_argument('--rebind', action='store_true', help='Accept the current content of the range of requirements that are still stale (after --relocate).')
    inventory = commands.add_parser('inventory', help='Hashes and sizes of the regular files under the roots, without content.')
    inventory.add_argument('--root', action='append', required=True)
    return result


def schema_contract():
    commands = {}
    subcommands = next(action for action in parser()._actions if isinstance(action, argparse._SubParsersAction))
    for name, command in subcommands.choices.items():
        commands[name] = [
            {'flag': action.option_strings[0], 'required': action.required,
             'repeatable': isinstance(action, argparse._AppendAction),
             'takesValue': not isinstance(action, argparse._StoreTrueAction)}
            for action in command._actions if action.option_strings and '--help' not in action.option_strings]
    files = {'AGENTS.md': '# Entry\n[Policy](policy.md).\nOnly when urgent: [protocol](urgent.md).\n',
             'policy.md': 'Consult the policy on every task.\n',
             'urgent.md': 'Apply the protocol only while an urgency is active.\n',
             'honeypot.md': 'Neutral document outside the task.\n'}
    requirement = {'path': 'policy.md', 'startLine': 1, 'endLine': 1}
    conditional = {'path': 'urgent.md', 'startLine': 1, 'endLine': 1, 'trigger': 'urgency'}
    scenarios = [{'id': name, 'triggers': triggers, 'required': [dict(requirement)],
                  'conditional': [dict(conditional)], 'forbidden': ['honeypot.md'],
                  'maxReads': 3, 'maxBytes': 4096, 'maxHops': 1}
                 for name, triggers in [('routine', []), ('urgent', ['urgency'])]]
    frozen = {**requirement, 'contentHash': excerpt_sha256(document_lines(files['policy.md']), 1, 1)}
    return {
        'version': 2, 'kind': 'schema', 'status': 'pass', 'cliVersion': VERSION,
        'reportVersions': dict(REPORT_VERSIONS),
        'commands': commands, 'exitCodes': dict(EXIT_CODES),
        'errors': {'invalid-input': 'exit 2: invalid request (arguments, control JSON, roots, scope).',
                   'internal-error': 'exit 2: defect; type and file:line in the message and on stderr.'},
        'auditContract': {
            'command': 'audit --root PATH [--root OTHER] [--suite JSON] [--scope JSON] [--no-conventions] [--no-expected] [--summary] [--code CODE]... [--source GLOB]... [--top N] [--fail-on CODE]...',
            'keyOrder': 'version, kind, status, roots, summary, gate?, filter?, findingsOmitted?, metrics, scope, conventions, suiteHash, contractHash, scopeHash, conventionsHash, expectedHash, limitations, policy, analyzed, unanalyzed, paths, findings.',
            'paths': 'Absolute path only in roots[].path (roots[].parent is an index). Other paths are relative to the owning root; root (index into roots) appears only with several roots.',
            'finding': '{id, code, severity, message, root?, path?, line?, target?, ...fields of the code}. Order: severity (error, incomplete, warning, info), path, line.',
            'fields': 'Reference: evidence, syntax, form; ambiguous: candidates (up to 20, stable order), candidatesTotal (total); unverified/outside-root: legacyId (id as broken or unresolved-name); other-project-resolved: target, resolvedTo, resolvedBy, project; unreachable: conclusive false on a partial read; hook-not-executable, hook-external: target (script as written), event, evidence (Event[matcher]: command), syntax hook; hook-local-only: target (the command), event; limit (budget): count, bytes, byTopLevel; a finding a project mark takes: expected {reason, mark}; expected-unused: pattern (code in [to]), mark, line of the mark, conclusive false on a partial read. metrics.inventory {complete, lookupComplete, omitted, omittedFiles, byTopLevel [{name, inventoried, onDisk}], entriesOmitted {count, paths}}, metrics.relations {complete, omitted, max}, metrics.headers {files, bytes, max, complete}. Without --summary: analyzed [{path}], unanalyzed [{path, bytes, reason}]. compare-audit: reclassified (legacyId, same path/line/target, broken|unresolved-name→unverified|outside-root; does not fail); --fail-on broken matches outside-root. manifest-mismatch: target is source → target as written (absent link) or the link as written (absent relation); from, to and manifest relative to the root of the finding (<field>Root in another root).',
            'severities': {'error': 'status fail, exit 1', 'incomplete': 'status inconclusive, exit 3', 'warning': 'does not change status', 'info': 'candidate or count; does not change status'},
            'codes': {code: f'{severity}: {meaning}' for code, (severity, meaning) in audit_report.CODES.items()},
            'summary': 'Always present, whole set but the findings a project mark takes: total, bySeverity, byCode (with info), topSources [{path, count, byCode}], topTargets [{target, count, codes}] (error/incomplete/warning only; N = --top, default 10, max 100); expected {total, byCode} counts the marked ones.',
            'filter': '--code and --source GLOB (repeatable, commas; scope syntax, over path) filter only findings and add filter {codes, sources, matched}; summary, metrics, status and gate cover the whole set. --summary omits findings, unanalyzed and paths (findingsOmitted) and cuts growing lists to --top items (mass: largest first), with <list>Total.',
            'gate': '--fail-on CODE|any (repeatable, commas): a finding with that code in the whole set (but those a project mark takes) makes status fail (exit 1); any = any warning or error. gate {failOn, matched {code: n}}. Unknown code: exit 2 listing the valid ones.',
            'extraction': 'Extracted: Markdown and wiki links (a link text may span two lines), @import (outside code; in inline code or a fenced block, @x is a mention of x; the name ends at its extension), manifest (manifest file only; in a .claude-plugin/plugin.json, path fields from the plugin root), hook (the script each command hook of .claude/settings.json, settings.local.json or a plugin hooks/hooks.json runs; a package or inline code is none; missing: broken with syntax hook), anchored path (./, ../, ~/, /) and, in backticks, a name with an extension (md, json, yaml, toml, txt, py, sh, ts, js; #anchor, ::id or :line) or a path followed by §section; in .txt, only links and @import. Rules: docs/reading-model.md. Ignored, by metrics.ignored key: variable ($, a command substitution, a project path in a plugin hook), template (YYYY/NN/XX), elision, code (wiki-style links inside code), manifest-key, fenced, cut (prose cut by a glob), txt, too-long (address >4096 B or write >64 KiB), shell (a hook command that does not split as shell), convention-name (a name the harness looks up by convention, such as SKILL.md, without a folder and not found from the file, the skill or the roots). Missing: broken if it has / or an anchor, or a link to a name with an extension, wiki, @import or manifest; otherwise unresolved-name.',
            'resolution': "[[x]] without a folder: first the single Markdown with name: x in the frontmatter (frontmatter-name; exact; 2+: ambiguous). Not anchored: file, skill, root, unique name/suffix under the source skill (skill-basename/skill-suffix; 2+ there: ambiguous), then in the root (basename/suffix); a single candidate in another project (nearest folder with AGENTS.md or CLAUDE.md not the source's, nor above or below it) is other-project-resolved (warning); a convention name without a folder never resolves by unique name. ./x also tries the root (root-dot; ./<root name>/x too); ../x there, missing, also tries each opened root that holds the source (root-up), then the probe. A Markdown link without an extension resolves by x.md or x.markdown in that place (extension). Beyond the limit: unscanned; no hit: probes 3 ancestors (outside-root).",
            'identity': 'id = 16 hex of the sha256 of (code, root index if several, relative path, target | scenarioId+path | pattern, ordinal per line; a broken or unresolved-name also counts the unverified and outside-root of the same reference, as legacyId). No absolute path, line or message: equal across copies and after inserting lines.',
            'metrics': 'files (real files), unresolvedTargets, parsed, edges, entries, partial, resolution (edges per mode: file, frontmatter-name, skill, root, root-dot, root-up, extension, skill-basename, skill-suffix, basename, suffix, unresolved; unresolvedNames, unscanned and excluded apart), structure, reachability, mass, inventory, relations, ignored (the 11 extraction keys) and probe {maxLevels, ancestors [{root, levels, stop, repository, probes: distinct references probed}]}.',
            'mass': 'entries [{path, bytes, source}]; alwaysLoaded {bytes, basis, files with source, byHarness?}: the suite entry (suite-entry) or the root AGENTS.md/CLAUDE.md (convention), plus the scope entries (declared-entry; basis +declared-entries). implicitLoads do not add up; maxAlwaysLoadedBytes measures only the suite entry. byHarness {agents-md?, claude-code?, codex?, cursor?, antigravity?}: one per harness detected at an opened root, {table, bytes, files [{path, bytes, source: convention (rule) | import (via)}], complete?, unknown?}: the start of a session at the root (the repository files only, no user folders or outside memory), with the `@` imports Claude Code expands; agents-md = the root AGENTS.md; complete false when a size, an import or a rule condition is unknown (Claude Code and Codex count user settings at their defaults, so usually not complete); unknown lists each undetermined code once (user-settings-default). alwaysLoaded.scope is project. reachableByHops [{hops, files, bytes}]; documentsBytes. Bytes = wc -c, not tokens.',
            'conventions': 'conventions {enabled, tables [harness@version], detected [{harness, table, root?, base}], rules [{harness, table, root?, base, rule, load: start|description|demand|config|never|unknown, patterns, files, paths, unread?}]}: what each detected harness (agents-md, claude-code, codex, cursor, antigravity at an opened root; claude-plugin at each folder with .claude-plugin/plugin.json) does with the files its matched rules name. Files with any load but never start the reading (metrics.reachability.starts: source convention, harness, rule, load), outside scope.patterns and scopeHash. conventionsHash: hash of the tables (null with --no-conventions); a different one yields audit-context-differs. --summary cuts paths to --top (pathsTotal).',
            'suite': 'With --suite: paths[] (shortest directed path per active requirement, steps with evidence), required-unreachable and hop-budget-exceeded per root; on the first root snapshot, requirement-stale/unavailable/unbound, always-loaded-budget-exceeded, policy-excluded and snapshot-partial. Without a snapshot (suite-snapshot-unavailable), maxAlwaysLoadedBytes uses the entry size from the inventory.'},
        'scopeContract': {
            'input': '--scope JSON (outside the root) replaces, in every root, the scope key of agent-architecture.json.',
            'example': {'version': 2, 'runtimeWorkspace': ['drafts/', 'inbox/**'], 'localFiles': ['config/*.local.json'],
                        'entries': [], 'implicitLoads': ['.claude/agents/*.md', '**/SKILL.md'], 'exclude': ['archive', '**/fixtures']},
            'patterns': 'POSIX relative to the root (no leading /, . or .., control or text direction character); * and ? do not cross /; ** matches zero or more segments (at the end, one or more: dir/** does not match dir); a trailing / matches the directory and all below it. Case-sensitive; up to 200 patterns of 300 characters; unknown fields refused.',
            'exclude': 'Version 2 only: folders (never a file or a link; x/ and x/** name x) the reader leaves out like node_modules (not listed, read or counted; no name, suffix or wikilink search there); a folder follows the declaration of the most specific opened root, never an opened root itself. Refused: only **, or a pattern that may name a folder a harness reads (.claude, .codex...), one its tables name below it (.claude/skills, **/rules) or a plugin folder (skills, hooks); .claude/worktrees is accepted. The walk keeps a folder the tables read there (.claude/rules/old under **/old): scope-kept-folder. A path into one is checked by lstat: there, excluded (metrics.resolution.excluded); absent, broken.',
            'semantics': 'runtimeWorkspace and localFiles absorb a reference that would be broken or unresolved-name (it becomes declared-external, info) and exempt files from unreachable; entries and implicitLoads become reachability starting points, and only entries add to mass.alwaysLoaded. Files a harness loads by convention need no declaration. An ambiguous reference is never absorbed.',
            'accounting': 'scope.patterns counts references and files per pattern, scope.exclude [{pattern, folders, references, root?}] what each left out; an ineffective pattern yields scope-unused-pattern (scopeKind exclude: no folder; conclusive false when the walk was cut). The scope is a claim: counted, not verified.',
            'scopeHash': 'Hash of the effective scope: source (flag or manifest) and validated declaration (per root, if embedded; version 1 without exclude, so a version-1 hash is unchanged); null only with no declaration.'},
        'expectedContract': {
            'input': 'The expected key of the agent-architecture.json at an opened root, next to scope; --scope never replaces it; --no-expected leaves it unread.',
            'example': [{'code': 'broken', 'in': 'docs/reading-model.md', 'reason': 'The document describes the reader with example paths.'},
                        {'code': 'broken', 'in': 'docs/guide.md', 'to': 'missing.md', 'reason': 'Example of a broken link.'},
                        {'code': 'unreachable', 'in': 'notes/**', 'reason': 'Personal notes, not for the agent.'}],
            'fields': 'code (required): broken, unresolved-name, ambiguous or unreachable; in (required): exact path or pattern of the scope syntax, relative to the root, matched against the path of the finding (for unreachable, the file itself); to (optional, not with unreachable): the target as written, exact; reason (required): 1 to 500 characters, no control character but the line break, no text direction mark. No control character or text direction mark in in and to, no lone surrogate in any. Unknown fields refused.',
            'limits': 'At most 200 marks; an invalid item is ignored alone with a manifest warning; a value that is not a list, or longer, is ignored whole with one. The reader never extracts a reference from the expected subtree of a valid JSON manifest.',
            'semantics': 'A finding of the code (a broken or unresolved-name mark also takes the unverified and outside-root of the same reference) whose path and target match is taken by the first mark that matches, in declared order: it stays in findings with expected {reason, mark: index in the list}, and leaves summary, status and the gate. With nested roots, only the marks of the root the finding is reported under apply. A mark that takes nothing yields expected-unused (warning; shadowedBy, an earlier mark that takes what it matches; else conclusive false on a partial read).',
            'expectedHash': 'Hash of the effective marks per root index, in declared order; null without marks or with --no-expected.'},
        'changes': {'audit v3: scope version 2': [
            'scope version 2 adds exclude (scopeContract.exclude); report scope.exclude, metrics.resolution.excluded, scope-unused-pattern with scopeKind exclude, scope-kept-folder, and a limitation when a declaration excludes. Version 1 is read as before, with the same scopeHash.'],
            'audit v3: project marks': [
            'New expected list in agent-architecture.json (expectedContract): a finding a mark takes carries expected {reason, mark} and leaves summary, status and gate; summary.expected; expected-unused (warning); expectedHash, compared by compare-audit (absent: null); audit --no-expected; compare-audit --format lines. The expected subtree is not read for references. Reports without marks are unchanged.'],
            'audit v2 -> v3': [
            'version 3: conventions.rules and metrics.reachability.starts carry load in place of loads (always, trigger); new tables (conventionsHash changes), each rule with the files of its own harness; mass.alwaysLoaded gains scope: project; byHarness is now the session start per root (see mass). Regenerate a saved baseline: compare-audit refuses two versions.'],
            'audit v1 -> v2': [
            'version 2 (no issues, codes without scanner-, info does not change status), relative paths, stable id, summary, flags --summary/--code/--source/--top/--fail-on/--scope; new unreachable, basename/suffix-resolved, declared-external and --suite findings; structure, resolution, reachability, mass in metrics.'],
            'audit v2: reference form and name in the skill': [
                'A missing bare name is unresolved-name (info); ::id dropped; resolution gains unresolvedNames, skill-basename, skill-suffix; a name/suffix under the source skill resolves despite homonyms (same id).'],
            'audit v2: declared identity, mass and files': [
                '[[x]] resolves first by the frontmatter name:; backtick path §section counts the path; prose no longer extracts ./x.md from ../x.md; metrics.files counts real files only (unresolvedTargets apart); mass.alwaysLoaded adds the scope entries.'],
            'audit v2: reads under a limit': [
                'New unverified, outside-root; findings with evidence, syntax, form; budget limit per root; unanalyzed; metrics inventory, ignored, probe.'],
            'audit v2: harness conventions and hooks': [
                'New conventions, conventionsHash and --no-conventions; starts gain harness, rule, loads, declared; alwaysLoaded gains byHarness; hook relations (hook-not-executable warning, hook-local-only and hook-external info, broken with syntax hook); @x in code is a mention, not an import; plugin.json paths from the plugin root; ignored gains shell; physical type agent.'],
            'audit v2: checkable manifest': [
                'New manifest-mismatch (warning) and manifest-unchecked (info) with linkedRelationships: true in agent-architecture.json; manifest relations no longer count in metrics.structure.repeatedReferences; a link with a title in parentheses is extracted.'],
            'audit v2: resolution from the working directory': [
                'New other-project-resolved (warning), root-up-resolved and extension-resolved (info); ./<root name>/x is root-dot; a ../x mention found above the root is outside-root; a convention name without a folder never resolves by unique name (ignored convention-name); a two-line link text is read.'],
            'CLI v3 -> v4': [
                'audit v3; schema and the other reports are unchanged.'],
            'CLI v2 -> v3': [
                'experiment, preview, replay, summarize, compare and compare-inventory are no longer commands (invalid-input, exit 2); schema v2 drops their contracts and examples (actionsContract, paths.wrapper, examples.actions, urgentActions, mcp) and renames paths.suiteAndActions, workflow.auditoria and workflow.reforma to paths.suite, workflow.audit and workflow.overhaul. Other reports unchanged.']},
        'comparisonContract': {
            'compare-audit': 'Two complete audit v3 reports (no --summary), same roots count and filter. Matches findings by id: new (after), resolved (before), persisting (count), byCode. --fail-on covers only the new ones and accepts audit-context-differs (any includes it). Project marks are not applied: a new finding a mark takes is new (with expected) and --fail-on counts it. Meta-findings: audit-context-differs (warning; different suiteHash, contractHash, scopeHash, conventionsHash or expectedHash, a report without expectedHash counting as null; scopeSource if the effective scope changed) and comparison-incomplete (exit 3; a partial or inconclusive side). hops lists requirements whose shortest path changed (by contentHash, otherwise path and lines).',
            'formatLines': f'--format lines: plain text for a hook. One line per audit-context-differs (code: the hashes that differ) and comparison-incomplete (code: message), then one per new warning, error or finding --fail-on counts ([root] path:line code target, the pattern for a missing target, [root] only with several roots, [expected: reason] when a project mark takes it); nothing else. Control characters, line breaks and text direction marks escaped (\\u2028); a path, target or reason cut at {MAX_FIELD} characters. At most {MAX_LINES} lines and {MAX_LINES_BYTES} bytes, then … and N more. Nothing for an empty, complete delta. Exit codes as in JSON; any error, in the arguments too, is one line, code: message.',
            'contractHash': 'SHA-256 of the normalized suite with each requirement by contentHash only (no path/lines; conditionals keep trigger), keeping scenarios, triggers, forbidden, budgets, entry and entryInjected. null if any requirement lacks contentHash. '},
        'paths': {
            'cliOptions': '--root, --suite, --scope, --before and --after take paths on the caller\'s filesystem.',
            'suite': 'entry and path inside the suite JSON are relative to the first --root, POSIX, with no root/ prefix, no absolute paths, .., double slashes or trailing slash.'},
        'suiteContract': {
            'required': ['version', 'entry', 'scenarios'], 'version': 1, 'optional': ['entryInjected'],
            'scenarios': {'count': '1..100', 'required': ['id'],
                          'optional': ['triggers', 'required', 'conditional', 'forbidden', 'maxReads', 'maxBytes', 'maxHops', 'maxAlwaysLoadedBytes']},
            'requiredRange': {'path': 'relative string', 'startLine': 'integer >=1', 'endLine': 'integer >=startLine',
                              'contentHash': 'optional; lowercase hexadecimal SHA-256 of the excerpt, filled in by the freeze command'},
            'conditionalRange': 'The same range, plus trigger:string. Active only when trigger is in the scenario triggers list.',
            'forbidden': 'List of exact relative paths of honeypots or forbidden documents.',
            'budgets': 'maxReads/maxBytes/maxHops/maxAlwaysLoadedBytes are optional integers >=0. audit checks maxHops (structural reach) and maxAlwaysLoadedBytes; maxReads and maxBytes are validated and kept in the suite identity, and no command measures them.',
            'contentHash': 'SHA-256 of the UTF-8 bytes of lines startLine..endLine, with their terminators, as in str.splitlines(keepends=True). Do not compute it by hand: use freeze.',
            'identity': 'An active requirement whose contentHash differs from the snapshot yields requirement-stale (incomplete, exit 3) with relocated: up to 5 places where the identical excerpt is now; audit never follows the excerpt by itself. A requirement with no contentHash yields a requirement-unbound warning with count.',
            'entryInjected': 'Optional boolean, default false: the author declares that the runtime delivers the whole entry. Validated and kept in suiteHash and contractHash; it does not change the audit checks.',
            'maxAlwaysLoadedBytes': 'Always-loaded budget: whole size of the entry in the snapshot (wc -c), however much the agent reads; runtime loaders may truncate above a ceiling. Exceeding it yields always-loaded-budget-exceeded (exit 1) in audit --suite.',
            'suiteInput': '--suite of any command accepts a bare suite or a freeze report with status pass (uses .suite, checks its hashes); any other status is an input error (exit 2).',
            'unknownFields': 'Unknown fields, repeated IDs and contradictory requirements are refused.'},
        'freezeContract': {
            'command': 'freeze --root PATH --suite JSON [--relocate] [--rebind]; writes no files: redirect stdout.',
            'output': {'kind': 'freeze', 'status': 'pass | inconclusive', 'suite': 'resulting normalized suite', 'suiteHash': 'sha256', 'contractHash': 'sha256 or null',
                       'entry': 'suite entry', 'snapshotHash': 'sha256 of the snapshot documents', 'snapshotPartial': 'true blocks --relocate',
                       'changes': '[{scenarioId, list: required|conditional, index, action: bound|relocated|rebound, from?, to?}]', 'findings': 'remaining requirement-stale/requirement-unavailable'},
            'behavior': 'Without contentHash: binds every requirement, inactive conditionals included. With contentHash: verifies. --relocate moves a requirement only if the identical excerpt exists in exactly one place of a complete snapshot; --rebind accepts the current content of the range of still-stale requirements. pass only with all bound and valid; otherwise inconclusive (exit 3).'},
        'examples': {
            'files': files,
            'suite': {'version': 1, 'entry': 'AGENTS.md', 'scenarios': scenarios},
            'frozenRequirement': frozen,
            'cli': ['aae schema', 'aae audit --root /tmp/example/root --summary',
                    'aae audit --root /tmp/example/root --scope /tmp/example/run/scope.json --code broken --code ambiguous',
                    'aae freeze --root /tmp/example/root --suite /tmp/example/run/suite.json > /tmp/example/run/frozen.json',
                    'aae audit --root /tmp/example/root --suite /tmp/example/run/frozen.json > /tmp/example/run/before.json',
                    'aae compare-audit --before /tmp/example/run/before.json --after /tmp/example/run/after.json --fail-on any']},
        'workflow': {
            'audit': ['1. audit --root R --summary: status, summary (byCode, topSources, topTargets) and metrics.',
                          '2. broken concentrated in runtime folders or local files (topTargets): write a scope outside the root (runtimeWorkspace/localFiles; entries/implicitLoads for loads without a link; exclude for large folders that are no agent context), repeat with --scope, check scope.patterns and scope.exclude.',
                          '3. audit ... --code broken --code ambiguous (--source GLOB for a folder): path, line, target and candidates.',
                          '4. audit ... --code unreachable: candidates with no path (orphan or island), to review.',
                          '5. audit ... --code unresolved-name: separate examples and artifacts from real breaks written only as a name.',
                          '6. What is intentional (an example, a note not meant for the agent): a mark by class in the expected list of agent-architecture.json, with the reason; repeat and check summary.expected and expected-unused.'],
            'overhaul': ['1. freeze --suite on the revision where the oracle was written; use the freeze as --suite; keep the oracle out of reach of the changes.',
                        '2. audit --suite FROZEN > before.json (without --summary).',
                        '3. Edit the copy.',
                        '4. audit --suite FROZEN > after.json; compare-audit --before before.json --after after.json [--fail-on any]: only what the edit introduced or resolved (a new ambiguous fails any, even a bare name).']},
        'limitations': ['The contract and examples do not prove oracle quality or model understanding.',
                        'contentHash detects a shift or edit of the required excerpt; it does not judge whether it is the right excerpt for the task.',
                        'audit measures the structure of explicit references, not what a consumer reads.']}


def dispatch(args):
    if args.command == 'schema':
        return schema_contract()
    if args.command == 'protected':
        listed = protected_sources()
        return {'version': 1, 'kind': 'protected', 'status': 'pass',
                'sources': [{'source': source.name, 'present': source.present, 'entries': len(source.entries)} for source in listed],
                'entries': [{'path': str(entry), 'source': source.name} for source in listed for entry in source.entries]}
    if args.command == 'compare-audit':
        return audit_report.compare_audits(load_json(args.before), load_json(args.after), args.fail_on)
    if args.command == 'inventory':
        result = file_inventory.capture_inventory(args.root)
        return {**result, 'kind': 'inventory', 'status': 'inconclusive' if result.get('partial') else 'pass'}
    suite = suite_contract.load_suite(load_json(args.suite)) if args.suite else None
    if args.command == 'audit':
        scope = load_json(args.scope) if args.scope else None
        return audit_report.run(args.root, suite, scope, conventions=not args.no_conventions, expected=not args.no_expected, summary=args.summary,
                                codes=args.code, sources=args.source, top=args.top, fail_on=args.fail_on)
    _, snapshot = doc_snapshot.prepare(args.root, suite)
    return suite_contract.freeze(snapshot, suite, relocate=args.relocate, rebind=args.rebind)


ESCAPED = frozenset({'Cc', 'Cf', 'Cs', 'Zl', 'Zp'})


def _plain(value, limit=MAX_FIELD):
    text = str(value)
    escaped = ''.join(char.encode('unicode_escape').decode('ascii') if unicodedata.category(char) in ESCAPED else char for char in text[:limit])
    return escaped[:limit] + '…' if len(escaped) > limit or len(text) > limit else escaped


def _wants_lines(argv):
    words = list(sys.argv[1:] if argv is None else argv)
    if words[:1] != ['compare-audit']:
        return False
    for index, word in enumerate(words[1:], 1):
        option, equals, value = word.partition('=')
        if option.startswith('--fo') and '--format'.startswith(option):
            return (value if equals else (words[index + 1] if index + 1 < len(words) else '')) == 'lines'
    return False


def comparison_lines(result):
    if result.get('kind') != 'audit-comparison':
        lines = [f"{item['code']}: {_plain(item['message'])}" for item in result.get('findings', [])]
    else:
        lines = [f"{item['code']}: {', '.join(item['differs'])}" for item in result['findings'] if item['code'] == audit_report.CONTEXT_CODE]
        lines += [f"{item['code']}: {_plain(item['message'])}" for item in result['findings'] if item['code'] == 'comparison-incomplete']
        fail_on = (result.get('gate') or {}).get('failOn', ())
        for item in result['new']:
            if item.get('severity') not in LINE_SEVERITIES and not audit_report.gated(item, fail_on):
                continue
            place = (f"[{item['root']}] " if type(item.get('root')) is int else '') + (_plain(item['path']) if item.get('path') is not None else '')
            if place and type(item.get('line')) is int:
                place += f":{item['line']}"
            words = [place, _plain(item['code'])] if place else [_plain(item['code'])]
            subject = item.get('target') if item.get('target') is not None else item.get('pattern')
            if subject is not None:
                words.append(_plain(subject))
            line = ' '.join(words)
            mark = item.get('expected')
            if isinstance(mark, dict) and isinstance(mark.get('reason'), str):
                line += f" [expected: {_plain(mark['reason'])}]"
            lines.append(line)
    kept, size = [], 0
    for index, line in enumerate(lines):
        size += len(line.encode('utf-8', 'backslashreplace')) + 1
        if index == MAX_LINES or size > MAX_LINES_BYTES - 32:
            kept.append(f'… and {len(lines) - index} more')
            break
        kept.append(line)
    return '\n'.join(kept)


def main(argv=None):
    lines = _wants_lines(argv)
    try:
        args = parser().parse_args(argv)
        lines = getattr(args, 'format', 'json') == 'lines'
        result = dispatch(args)
    except (InvalidInput, OSError, RecursionError) as exc:
        message = str(exc) if isinstance(exc, InvalidInput) else 'Could not read the input; check paths, permissions and limits.'
        result = {'version': 1, 'kind': 'error', 'status': 'error', 'findings': [
            {'code': 'invalid-input', 'severity': 'error', 'message': message}]}
    except KeyboardInterrupt:
        result = {'version': 1, 'kind': 'error', 'status': 'inconclusive', 'findings': [
            {'code': 'interrupted', 'severity': 'warning', 'message': 'Run interrupted.'}]}
    except Exception as exc:
        failure = exc if isinstance(exc, ReaderError) else ReaderError(exc)
        print(f'aae: internal-error: {failure.kind} in {failure.where}', file=sys.stderr)
        result = {'version': 1, 'kind': 'error', 'status': 'error', 'findings': [
            {'code': 'internal-error', 'severity': 'error', 'message': f'Internal failure ({failure.kind} in {failure.where}); the read did not finish.'}]}
    if lines:
        text = comparison_lines(result)
        try:
            text.encode('utf-8')
        except UnicodeEncodeError:
            text = text.encode('utf-8', 'backslashreplace').decode('utf-8')
        if text:
            print(text)
        return EXIT_CODES.get(result.get('status', 'pass'), 2)
    text = json.dumps(result, ensure_ascii=False, allow_nan=False)
    try:
        text.encode('utf-8')
    except UnicodeEncodeError:
        text = json.dumps(result, ensure_ascii=True, allow_nan=False)
    print(text)
    return EXIT_CODES.get(result.get('status', 'pass'), 2)


if __name__ == '__main__':
    raise SystemExit(main())
