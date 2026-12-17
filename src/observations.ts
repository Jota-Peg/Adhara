import { createElement, Fragment } from 'react';
import type { ReactNode } from 'react';
import type { Issue, Model, Relation, Root, ScopeKind, ScopeManifest, ScopePlace } from './types';
import { dirname, within } from './scopeNavigation';
import { formatNumber, plural as pluralPhrase, rich, t } from './i18n';
import { earlierHere, messageText, serverFact } from './serverText';
import type { ServerPhrase } from './serverText';

export type Tone = 'problem' | 'warning' | 'info';
export type CodeInfo = { title: string; tone: Tone; meaning: string };

const codeTones: Record<string, Tone> = {
  broken: 'problem',
  ambiguous: 'warning',
  'outside-root': 'warning',
  unverified: 'info',
  'invalid-reference': 'problem',
  manifest: 'problem',
  'manifest-mismatch': 'warning',
  'manifest-unchecked': 'info',
  'no-entry': 'warning',
  'other-project-resolved': 'warning',
  'scope-unused-pattern': 'warning',
  'scope-kept-folder': 'warning',
  'expected-unused': 'warning',
  limit: 'warning',
  unreadable: 'warning',
  'analysis-partial': 'warning',
  'unresolved-name': 'info',
  unreachable: 'info',
  symlink: 'info',
  'basename-resolved': 'info',
  'suffix-resolved': 'info',
  'root-dot-resolved': 'info',
  'root-up-resolved': 'info',
  'extension-resolved': 'info',
  'declared-external': 'info',
  'hook-not-executable': 'warning',
  'hook-local-only': 'info',
  'hook-external': 'info',
};

function codeWords(code: string): { title: string; meaning: string } | undefined {
  switch (code) {
    case 'broken':
      return {
        title: t('Broken reference'),
        meaning: t(
          'The referenced file does not exist at the written path or in the other places the reader looks.',
        ),
      };
    case 'ambiguous':
      return {
        title: t('Ambiguous reference'),
        meaning: t(
          'What is written matches more than one file of the project, and the reader picks none.',
        ),
      };
    case 'outside-root':
      return {
        title: t('Target above the open project'),
        meaning: t(
          'The referenced file is not in the open project, but exists in a folder above it.',
        ),
      };
    case 'unverified':
      return {
        title: t('Unverified absence'),
        meaning: t(
          'The reader did not find the target, but did not read everything that could contain it; the absence is not certain.',
        ),
      };
    case 'invalid-reference':
      return {
        title: t('Invalid reference'),
        meaning: t('The reference is not a valid path, so no file can be found by it.'),
      };
    case 'manifest':
      return {
        title: t('Invalid manifest'),
        meaning: t(
          'agent-architecture.json has a part outside the expected format, which the scan ignored.',
        ),
      };
    case 'manifest-mismatch':
      return {
        title: t('Manifest does not match the links'),
        meaning: t(
          'A relation of agent-architecture.json has no link in the source file, or a link between its objects is missing from the relations.',
        ),
      };
    case 'manifest-unchecked':
      return {
        title: t('Unchecked relation'),
        meaning: t(
          'The reader did not compare this relation of agent-architecture.json with the links: something in it or in its source was not read or resolved.',
        ),
      };
    case 'no-entry':
      return {
        title: t('No entry point'),
        meaning: t('There is no AGENTS.md or CLAUDE.md in this open project.'),
      };
    case 'scope-unused-pattern':
      return {
        title: t('Scope pattern with no effect'),
        meaning: t('A pattern of the scope declaration absorbed no reference and matched no file.'),
      };
    case 'scope-kept-folder':
      return {
        title: t('Excluded folder read'),
        meaning: t(
          'An exclude pattern of the scope declaration matches a folder a harness reads, so the scan reads it.',
        ),
      };
    case 'expected-unused':
      return {
        title: t('Expected mark with no effect'),
        meaning: t(
          'A mark of the expected list of agent-architecture.json took no observation: none matched it, or an earlier mark took them first.',
        ),
      };
    case 'limit':
      return {
        title: t('Scan limit'),
        meaning: t(
          'Part of the material was not read because of a limit on items, text size or relations.',
        ),
      };
    case 'unreadable':
      return {
        title: t('Read failure'),
        meaning: t(
          'The item was listed but could not be read (permission, encoding or special type).',
        ),
      };
    case 'analysis-partial':
      return {
        title: t('Partial scan'),
        meaning: t(
          'A limit or a read failure occurred, and the absence of an observation is not conclusive.',
        ),
      };
    case 'unresolved-name':
      return {
        title: t('Referenced name with no file'),
        meaning: t(
          'A name written without a folder matches no file of the project; it may be intentional.',
        ),
      };
    case 'unreachable':
      return {
        title: t('File not reached by following links'),
        meaning: t(
          'Adhara followed the links from the project’s starting files and did not reach this file.',
        ),
      };
    case 'symlink':
      return {
        title: t('Symlink'),
        meaning: t('Symlink listed; the scan does not follow its target or read its content.'),
      };
    case 'basename-resolved':
      return {
        title: t('Resolved by unique name'),
        meaning: t(
          'The reference was resolved by the only file of the project with that name, not by the written path.',
        ),
      };
    case 'suffix-resolved':
      return {
        title: t('Resolved by unique suffix'),
        meaning: t(
          'The reference was resolved by the only file of the project that ends with the written path.',
        ),
      };
    case 'root-dot-resolved':
      return {
        title: t('./ mention resolved from the root'),
        meaning: t(
          'A ./ mention that does not exist from the folder of the file was found from the open project.',
        ),
      };
    case 'other-project-resolved':
      return {
        title: t('Resolved in another project'),
        meaning: t(
          'The reference was resolved by the only file with that name, which belongs to another project of the open folder.',
        ),
      };
    case 'root-up-resolved':
      return {
        title: t('../ mention resolved from the root'),
        meaning: t(
          'A ../ mention that does not exist from the folder of the file was found from the open project.',
        ),
      };
    case 'extension-resolved':
      return {
        title: t('Link resolved by adding the extension'),
        meaning: t(
          'A link without an extension was resolved by the Markdown file with that name in the same folder.',
        ),
      };
    case 'declared-external':
      return {
        title: t('Absorbed by the declared scope'),
        meaning: t(
          'The target does not exist in the project, and a pattern of the scope declaration absorbed it.',
        ),
      };
    case 'hook-not-executable':
      return {
        title: t('Hook script without permission to execute'),
        meaning: t(
          'A hook of the Claude Code settings calls this script directly, and the file has no permission to execute.',
        ),
      };
    case 'hook-local-only':
      return {
        title: t('Hook only in the local settings'),
        meaning: t(
          'The hook is in .claude/settings.local.json, a file kept out of version control, and not in .claude/settings.json.',
        ),
      };
    case 'hook-external':
      return {
        title: t('Hook script outside the project'),
        meaning: t('A hook of the Claude Code settings runs a script outside the open project.'),
      };
    default:
      return undefined;
  }
}

const hasCode = (code: string) => Object.hasOwn(codeTones, code);
export const codeInfo = (code: string): CodeInfo => {
  const words = hasCode(code) ? codeWords(code) : undefined;
  return words
    ? { ...words, tone: codeTones[code] }
    : {
        title: t('Observation'),
        tone: 'warning',
        meaning: t('Observation code that this version of the interface does not recognize.'),
      };
};

export const observationCodes: Record<string, CodeInfo> = {};
for (const code of Object.keys(codeTones))
  Object.defineProperty(observationCodes, code, { enumerable: true, get: () => codeInfo(code) });

const ambiguousName = (): CodeInfo => ({
  title: t('Name with several possible files'),
  tone: 'info',
  meaning: t(
    'A name written without a folder matches several files of the project, and the reader picks none.',
  ),
});

export function issueInfo(item: { code: string; form?: string }): CodeInfo {
  return item.code === 'ambiguous' && (item.form === 'name' || item.form === 'word')
    ? ambiguousName()
    : codeInfo(item.code);
}

export const codeTitle = (code: string | null | undefined) =>
  typeof code === 'string' && hasCode(code) ? codeWords(code)?.title : undefined;

export function toneLabel(tone: Tone) {
  return tone === 'problem' ? t('Problem') : tone === 'warning' ? t('Warning') : t('Info');
}
const toneRank: Record<Tone, number> = { problem: 0, warning: 1, info: 2 };

export function strongestTone(items: (string | { code: string; form?: string })[]): Tone {
  return items
    .map((item) => (typeof item === 'string' ? codeInfo(item) : issueInfo(item)).tone)
    .reduce<Tone>((best, tone) => (toneRank[tone] < toneRank[best] ? tone : best), 'info');
}

export const showsMarker = (items: Issue[]) => strongestTone(items) !== 'info';
export const countTone = (tone: Tone, n: number) =>
  tone === 'problem'
    ? pluralPhrase(n, '{count} problem', '{count} problems')
    : tone === 'warning'
      ? pluralPhrase(n, '{count} warning', '{count} warnings')
      : pluralPhrase(n, '{count} info', '{count} info');

export function lineTones(items: Issue[]) {
  const tones = new Map<number, 'problem' | 'warning'>();
  for (const item of items) {
    const tone = issueInfo(item).tone;
    if (item.line && tone !== 'info' && (tone === 'problem' || !tones.has(item.line)))
      tones.set(item.line, tone);
  }
  return tones;
}

export function joinList(items: string[]) {
  return items.length < 2
    ? (items[0] ?? '')
    : t('{items} and {last}', { items: items.slice(0, -1).join(', '), last: items.at(-1)! });
}

export type ObservationGroup = { key: string; info: CodeInfo; items: Issue[] };

export function groupObservations(items: Issue[]): ObservationGroup[] {
  const groups = new Map<string, ObservationGroup>();
  for (const item of items) {
    const info = issueInfo(item);
    // Including the translated title would invalidate the key on a language switch.
    const byName = item.code === 'ambiguous' && (item.form === 'name' || item.form === 'word');
    const key = `${item.code}\n${byName ? 'name' : ''}`;
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { key, info, items: [item] });
  }
  return [...groups.values()].sort(
    (a, b) =>
      toneRank[a.info.tone] - toneRank[b.info.tone] ||
      (a.items[0].line ?? 0) - (b.items[0].line ?? 0),
  );
}

function typeList(items: Issue[]) {
  const byTitle = new Map<string, number>();
  for (const item of items) {
    const title = issueInfo(item).title;
    byTitle.set(title, (byTitle.get(title) ?? 0) + 1);
  }
  return [...byTitle]
    .map(([title, n]) => `${title.toLowerCase()}${n > 1 ? ` (${formatNumber(n)})` : ''}`)
    .join(', ');
}

export function describeMarker(items: Issue[], where?: 'project' | 'folder') {
  const alerts = items.filter((item) => issueInfo(item).tone !== 'info');
  const info = items.filter((item) => issueInfo(item).tone === 'info');
  const counts = (['problem', 'warning'] as const)
    .map((tone) => [tone, alerts.filter((item) => issueInfo(item).tone === tone).length] as const)
    .filter(([, n]) => n > 0)
    .map(([tone, n]) => countTone(tone, n))
    .join(', ');
  const list = typeList(alerts);
  const head =
    where === 'project'
      ? t('{counts} in the files of this project: {list}', { counts, list })
      : where === 'folder'
        ? t('{counts} in the files of this folder: {list}', { counts, list })
        : t('{counts}: {list}', { counts, list });
  return info.length
    ? t('{alerts} · {info}', {
        alerts: head,
        info: t('{counts}: {list}', {
          counts: countTone('info', info.length),
          list: typeList(info),
        }),
      })
    : head;
}

export function observationsByNode(model: Model, issues: Issue[] = model.issues) {
  const map = new Map<string, Issue[]>();
  for (const item of issues)
    if (item.node) {
      const list = map.get(item.node);
      if (list) list.push(item);
      else map.set(item.node, [item]);
    }
  for (const list of map.values()) list.sort((a, b) => (a.line ?? 0) - (b.line ?? 0));
  return map;
}

const nodeIndexes = new WeakMap<Model['nodes'], Map<string, Model['nodes'][number]>>();
const lineIndexes = new WeakMap<Relation[], Map<string, Relation[]>>();
export function nodeIndex(model: Model) {
  let index = nodeIndexes.get(model.nodes);
  if (!index) {
    index = new Map(model.nodes.map((node) => [node.id, node]));
    nodeIndexes.set(model.nodes, index);
  }
  return index;
}

export function relationsAt(model: Model, origin: string, line: number) {
  let index = lineIndexes.get(model.edges);
  if (!index) {
    index = new Map();
    for (const edge of model.edges) {
      const key = `${edge.origin}\n${edge.line}`;
      const list = index.get(key);
      if (list) list.push(edge);
      else index.set(key, [edge]);
    }
    lineIndexes.set(model.edges, index);
  }
  return index.get(`${origin}\n${line}`) ?? [];
}

export function projectOf(roots: Root[], path: string | null | undefined) {
  if (!path) return undefined;
  let best: Root | undefined;
  for (const root of roots)
    if (within(path, root.path) && (!best || root.path.length > best.path.length)) best = root;
  return best;
}

export function inProject(model: Model, root: Root | undefined, path: string | null | undefined) {
  if (!root || !path || projectOf(model.roots, path) === root) return true;
  const base = nodeIndex(model).get(path)?.listRoot;
  return (
    !!base &&
    !!model.external?.some((entry) => entry.path === base && entry.linkedTo.includes(root.path))
  );
}

export function projectPath(roots: Root[], path: string, base?: Root) {
  const root = projectOf(roots, path);
  if (!root) return path;
  const relative = path === root.path ? root.name : path.slice(root.path.length + 1);
  return base && base.path !== root.path && path !== root.path
    ? `${root.name}/${relative}`
    : relative;
}

function relativeFrom(folder: string, path: string) {
  const from = folder.split('/').filter(Boolean),
    to = path.split('/').filter(Boolean);
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;
  return [...Array(from.length - common).fill('..'), ...to.slice(common)].join('/') || '.';
}

function normalize(path: string) {
  const parts: string[] = [];
  for (const part of path.split('/'))
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  return '/' + parts.join('/');
}

function normalizeRelative(path: string) {
  const parts: string[] = [];
  for (const part of path.split('/'))
    if (part === '..' && parts.length && parts.at(-1) !== '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  return parts.join('/') || '.';
}

const citationKind = (kind: string) => {
  switch (kind) {
    case 'markdown':
      return t('Markdown link', { context: 'citation' });
    case 'markdown-reference':
      return t('Markdown reference link');
    case 'wiki':
      return 'wikilink [[…]]';
    case 'path':
      return t('path mention');
    case 'import':
      return t('@ import', { context: 'citation' });
    case 'manifest':
      return t('manifest field');
    case 'declared':
      return t('relation declared in the manifest');
    default:
      return undefined;
  }
};

const citationMatters = (kind: string) => kind !== 'markdown' && kind !== 'markdown-reference';
const LINE_EXTENSIONS = 'md|markdown|json|yaml|yml|toml|txt|py|sh|ts|js';
const testId = /^(.*?\.[\p{L}\p{N}]+)::/u;
const lineSuffix = new RegExp(`^(.*\\.(?:${LINE_EXTENSIONS})):([\\d,-]+)$`);

export function address(raw: string) {
  let text = raw.trim();
  const named = text.includes('::') ? testId.exec(text) : null;
  if (named) text = named[1];
  const lined = text.includes(':') ? lineSuffix.exec(text) : null;
  if (lined && lined[2].split(',').every((part) => /^\d+(?:-\d+)?$/.test(part))) text = lined[1];
  text = text.replace(/^(?:…|\.\.\.)\//, '');
  return text.replace(/[#?].*$/, '');
}

function unquote(text: string) {
  if (!text.includes('%')) return text;
  try {
    return decodeURIComponent(text.replace(/%(?![0-9A-Fa-f]{2})/g, '%25'));
  } catch {
    return text;
  }
}

function suffixOf(path: string) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot) : '';
}

function anchored(path: string) {
  if (/^(\.\.?\/|~|\/|file:)/.test(path)) return true;
  const ref = normalizeRelative(path);
  return ref === '.' || ref === '..' || ref.startsWith('../');
}

const pathCode = (path: string) => createElement('code', null, path);
export type Diagnosis = {
  code: string;
  info: CodeInfo;
  written?: { target?: string; line?: number; snippet?: string };
  citation?: string;
  searched?: ReactNode;
  candidates?: { id: string; label: string; suggestion: string }[];
  candidatesTotal?: number;
  candidatesHidden?: number;
  declaredName?: string;
  ancestor?: { id: string; label: string };
  message?: string;
  scope?: { places: (ScopePlace & { name: string; owner: boolean; manifestIssue?: Issue })[] };
};

const computed = new Set([
  'broken',
  'unresolved-name',
  'ambiguous',
  'outside-root',
  'unverified',
  'unreachable',
  'symlink',
  'no-entry',
  'manifest-mismatch',
  'manifest-unchecked',
]);
const uncheckedReason = (reason: string) => {
  switch (reason) {
    case 'source-not-read':
      return t(
        'The reader did not read the whole source file (size, inventory limit, unread folder or type not parsed).',
      );
    case 'unresolved-end':
      return t(
        'One end of the relation does not resolve to a definite file (symlink, unverifiable absence or several candidates); no link with its other end is reported as missing from the manifest.',
      );
    case 'unresolved-ends':
      return t(
        'Neither end of the relation resolves to a definite file; no link it could be is reported as missing from the manifest.',
      );
    case 'not-a-file':
      return t(
        'One end of the relation is not a file path (address, anchor, placeholder, variable, wildcard or a path too long).',
      );
    case 'manifest-end':
      return t(
        'One end of the relation is an agent-architecture.json, which is not a node of another manifest.',
      );
    case 'unresolved-link':
      return t(
        'The source file has a link the reader did not resolve (symlink, unverifiable absence or candidates beyond those listed), and it may be the one of this relation.',
      );
    case 'ambiguous-link':
      return t(
        'The source file has an ambiguous reference, and the target is among the candidates.',
      );
    case 'unread-folder-link':
      return t(
        'The source file has a link to a folder the reader does not read, and the target is in it.',
      );
    case 'unextracted-link':
      return t(
        'The source file writes the path of the target as a link target in a form the reader does not extract (link text over several lines, target or title on another line).',
      );
    default:
      return undefined;
  }
};

const ROW_FITS = 40;
const scopeSettles = new Set(['broken', 'unresolved-name', 'unreachable']);

export type ScopeEdit = {
  mode: 'create' | 'add-key' | 'replace-value' | 'add-pattern' | 'add-list' | 'fix';
  snippet: string | null;
};
export function scopeEdit(kind: ScopeKind, pattern: string, manifest: ScopeManifest): ScopeEdit {
  const list = `${JSON.stringify(kind)}: [${JSON.stringify(pattern)}]`;
  const value = `{\n  "version": 1,\n  ${list}\n}`;
  switch (manifest.state) {
    case 'absent':
      return {
        mode: 'create',
        snippet: `{\n  "scope": {\n    "version": 1,\n    ${list}\n  }\n}`,
      };
    case 'no-scope':
      return { mode: 'add-key', snippet: `"scope": ${value}` };
    case 'empty-scope':
    case 'invalid-scope':
      return { mode: 'replace-value', snippet: value };
    case 'scope':
      return manifest.lists.includes(kind)
        ? { mode: 'add-pattern', snippet: JSON.stringify(pattern) }
        : { mode: 'add-list', snippet: list };
    default:
      return { mode: 'fix', snippet: null };
  }
}

export const inconclusive = (item: { code: string; conclusive?: boolean }) =>
  (item.code === 'unreachable' ||
    item.code === 'expected-unused' ||
    item.code === 'scope-unused-pattern') &&
  item.conclusive === false;
export const inconclusiveNote = () => t('inconclusive: partial scan');
const SAVED_LIMIT =
  /^Limite de inventário atingido em .*? \((\d+) elementos por raiz[^)]*\): (\d+) pasta\(s\) lida\(s\) em parte e (\d+) não lida\(s\), com( no mínimo)? (\d+) elemento\(s\) fora do inventário\. (?:(\d+) arquivo\(s\) de entrada ou de skill \(AGENTS\.md, CLAUDE\.md, SKILL\.md\) ficaram fora, como (.*?)\. (?=O corte afeta))?/s;
const SAVED_LIMIT_LENGTH = 8192;
type LimitItem = { message?: string; messagePhrase?: ServerPhrase | null; earlier?: boolean };

function limitFacts(item: LimitItem) {
  if (earlierHere(item)) {
    const saved =
      typeof item.message === 'string' && item.message.length <= SAVED_LIMIT_LENGTH
        ? SAVED_LIMIT.exec(item.message)
        : null;
    if (!saved) return null;
    const [, budget, partial, unread, atLeast, omitted, entries, example] = saved;
    return {
      budget: Number(budget),
      partial: Number(partial),
      unread: Number(unread),
      omitted: Number(omitted),
      atLeast: !!atLeast,
      entries: Number(entries ?? 0),
      example: example ?? '',
    };
  }
  const fact = (name: string) => serverFact(item, name);
  const [budget, partial, unread, omitted] = ['budget', 'partial', 'unread', 'omitted'].map(fact);
  if (
    typeof budget !== 'number' ||
    typeof partial !== 'number' ||
    typeof unread !== 'number' ||
    typeof omitted !== 'number'
  )
    return null;
  return {
    budget,
    partial,
    unread,
    omitted,
    atLeast: fact('minimum') === true,
    entries: Number(fact('entries') ?? 0),
    example: String(fact('example') ?? ''),
  };
}

function inventoryLimit(item: LimitItem) {
  const facts = limitFacts(item);
  if (!facts) return null;
  const { budget, partial, unread, omitted, atLeast, entries, example } = facts;
  const parts = [
    Number(partial) &&
      pluralPhrase(Number(partial), '{count} folder partly read', '{count} folders partly read'),
    Number(unread) &&
      (Number(partial)
        ? pluralPhrase(Number(unread), '{count} unread', '{count} unread')
        : pluralPhrase(Number(unread), '{count} unread folder', '{count} unread folders')),
    atLeast
      ? pluralPhrase(
          Number(omitted),
          'at least {count} item left out',
          'at least {count} items left out',
        )
      : pluralPhrase(Number(omitted), '{count} item left out', '{count} items left out'),
  ].filter(Boolean);
  return {
    row: t('Limit of {budget} items per project: {parts}', {
      budget: Number(budget),
      parts: parts.join(', '),
    }),
    rest: entries
      ? pluralPhrase(
          Number(entries),
          '{count} entry or Skill file was left out, such as {example}.',
          '{count} entry or Skill files were left out, such as {example}.',
          { example },
        )
      : '',
  };
}

type SignalLine = {
  code: string;
  message: string;
  messagePhrase?: ServerPhrase | null;
  earlier?: boolean;
  count?: number | null;
  to?: string;
  files?: string[];
};

function signalText(model: Model | undefined, item: SignalLine) {
  const show = (path: string) => (model ? projectPath(model.roots, path) : path);
  if (item.code === 'repeated-reference' && typeof item.to === 'string')
    return t('{count} times → {target}', { count: item.count ?? '?', target: show(item.to) });
  if (item.code === 'high-fanout' && item.count) {
    const threshold = model?.stats.structure?.fanoutThreshold;
    return threshold
      ? t('{count} targets (threshold {threshold})', { count: item.count, threshold })
      : t('{count} targets', { count: item.count });
  }
  if (item.code === 'cycle' && Array.isArray(item.files) && item.count)
    return pluralPhrase(item.count, '{count} file: {files}', '{count} files: {files}', {
      files: [...item.files, ...(item.count > item.files.length ? ['…'] : [])].join(', '),
    });
  return messageText(item);
}

export const signalCaveat = (code: string) => {
  switch (code) {
    case 'repeated-reference':
      return t('May be intentional; does not prove runtime noise.');
    case 'high-fanout':
      return t('A count does not prove inefficiency.');
    case 'cycle':
      return t('Does not prove repetition when an agent runs.');
    default:
      return undefined;
  }
};

const signalKinds = new Set(['repeated-reference', 'high-fanout', 'cycle']);

export function shortText(
  item: SignalLine & {
    target?: string;
    class?: string;
    inbound?: number;
    pattern?: string;
    bytes?: number;
  },
  model?: Model,
) {
  if (signalKinds.has(item.code)) return signalText(model, item);
  if (item.target !== undefined && item.target !== null) return item.target;
  if (item.code === 'unreachable')
    return item.class === 'island'
      ? pluralPhrase(
          item.inbound || 0,
          'only {count} file without a path references it',
          'only {count} files without a path reference it',
        )
      : t('orphan · no incoming links');
  if (
    (item.code === 'scope-unused-pattern' ||
      item.code === 'scope-kept-folder' ||
      item.code === 'expected-unused') &&
    item.pattern
  )
    return item.pattern;
  if (item.code === 'symlink' || item.code === 'no-entry') return '';
  if (item.code === 'limit') {
    const limit = inventoryLimit(item);
    if (limit) return limit.row;
    if (
      item.earlier &&
      !earlierHere(item) &&
      typeof item.count === 'number' &&
      typeof item.bytes === 'number'
    )
      return pluralPhrase(
        item.count,
        '{count} text file listed but not analyzed ({bytes} bytes)',
        '{count} text files listed but not analyzed ({bytes} bytes)',
        { bytes: item.bytes },
      );
  }
  return messageText(item);
}

function andList(nodes: ReactNode[]) {
  return nodes.reduce((all, one) => rich('{first} and {second}', { first: all, second: one }));
}

export function diagnose(model: Model, item: Issue, relation?: Relation): Diagnosis {
  const info = issueInfo(item);
  const nodes = nodeIndex(model);
  const base = projectOf(model.roots, item.node);
  const show = (path: string) => projectPath(model.roots, path, base);
  const source = nodes.get(item.node ?? '')?.path ?? item.node ?? '';
  const sourceDir = dirname(source);
  const result: Diagnosis = { code: item.code, info };
  if (!computed.has(item.code)) {
    const limit = item.code === 'limit' ? inventoryLimit(item) : null;
    const message = messageText(item);
    if (limit) {
      result.message = `${limit.row}.${limit.rest ? ` ${limit.rest}` : ''}`;
    } else if (shortText(item, model) !== message || message.length > ROW_FITS)
      result.message = message;
  }
  if (item.suggestion?.places?.length && scopeSettles.has(item.code) && base)
    result.scope = {
      places: item.suggestion.places.map((place) => ({
        ...place,
        name: model.roots.find((root) => root.path === place.root)?.name ?? place.root,
        owner: place.root === base.path,
        manifestIssue: model.issues.find(
          (issue) =>
            issue.code === 'manifest' && issue.node === `${place.root}/agent-architecture.json`,
        ),
      })),
    };
  const sameLine =
    relation ?? (item.node && item.line ? relationsAt(model, item.node, item.line)[0] : undefined);
  if (item.target !== undefined || item.line)
    result.written = {
      target: item.target,
      line: item.line ?? undefined,
      snippet: sameLine?.evidence || item.evidence || undefined,
    };
  const target = item.target ?? '';
  const written = unquote(address(target));
  const kind = relation?.kind ?? item.syntax;
  if (kind && citationMatters(kind) && item.target !== undefined)
    result.citation = citationKind(kind) ?? kind;
  if (item.code === 'broken' || item.code === 'unresolved-name') {
    const placeholder = relation
      ? (nodes.get(relation.target)?.path ?? relation.target)
      : normalize(`${sourceDir}/${written}`);
    const at = pathCode(show(placeholder));
    const nearestSkill = model.nodes
      .filter((node) => node.kind === 'skill')
      .map((node) => dirname(node.path))
      .filter((dir) => sourceDir === dir || sourceDir.startsWith(dir + '/'))
      .sort((a, b) => b.length - a.length)[0];
    const inSkill = nearestSkill !== undefined && nearestSkill !== sourceDir;
    const ref = normalizeRelative(written);
    const dot =
      kind === 'path' && written.startsWith('./') && ref !== '..' && !ref.startsWith('../');
    const up = kind === 'path' && ref.startsWith('../') && /^\.\.?\//.test(written);
    const bareLink =
      (kind === 'markdown' || kind === 'markdown-reference') &&
      !written.endsWith('/') &&
      !suffixOf(written);
    if (kind === 'wiki') {
      const plain = !suffixOf(written);
      const tag = { at, declared: pathCode(`name: ${written}`) };
      result.searched =
        written.includes('/') || anchored(written)
          ? plain
            ? rich("Looked only in {at} (with .md), the path from this file's folder.", tag)
            : rich("Looked only in {at}, the path from this file's folder.", tag)
          : plain
            ? rich(
                'Looked for a project file that declares {declared}, then {at} (with .md) and, last, a single project Markdown file with that name.',
                tag,
              )
            : rich('Looked for a project file that declares {declared}, then {at}.', tag);
    } else if (dot) {
      const first = ref.includes('/') ? ref.slice(0, ref.indexOf('/')) : '';
      const beside = first ? nodes.get(`${sourceDir}/${first}`) : undefined;
      const folder = nodes.get(sourceDir);
      const listed =
        folder?.listing === 'complete' ||
        (model.stats.inventory?.complete !== false &&
          folder?.listing !== 'partial' &&
          folder?.listing !== 'unread');
      const roots = model.roots
        .filter((root) => within(source, root.path))
        .map((root) => `${root.path}/${ref}`)
        .filter((path) => path !== placeholder);
      const real = beside && beside.kind !== 'unresolved' ? beside : undefined;
      result.searched =
        real?.kind === 'directory'
          ? rich('Looked only in {at}: the folder {first}/ exists next to this file.', {
              at,
              first,
            })
          : real || (first && !listed)
            ? rich("Looked in {at} (from this file's folder).", { at })
            : !roots.length
              ? rich('Looked in {at}.', { at })
              : rich(
                  "Looked in {at} (from this file's folder) and in {roots} (from the open project).",
                  {
                    at,
                    roots: andList(roots.map((path) => pathCode(show(path)))),
                  },
                );
    } else if (up) {
      const roots = model.roots
        .filter((root) => within(source, root.path) && root.path !== sourceDir)
        .map((root) => normalize(`${root.path}/${ref}`))
        .filter((path) => path !== placeholder);
      result.searched = !roots.length
        ? rich('Looked only in {at} (anchored path).', { at })
        : rich("Looked in {at} (from this file's folder) and in {roots} (from the open project).", {
            at,
            roots: andList(roots.map((path) => pathCode(show(path)))),
          });
    } else if (anchored(written))
      result.searched = bareLink
        ? rich('Looked only in {at}, also with .md or .markdown (anchored path).', { at })
        : rich('Looked only in {at} (anchored path).', { at });
    else if (bareLink)
      result.searched = inSkill
        ? rich(
            "Looked in {at} from this file's folder (also with .md or .markdown), then by the Skill's folder, by the open project and by a unique name or suffix in the project.",
            { at },
          )
        : rich(
            "Looked in {at} from this file's folder (also with .md or .markdown), then by the open project and by a unique name or suffix in the project.",
            { at },
          );
    else
      result.searched = written.endsWith('/')
        ? inSkill
          ? rich(
              "Looked in {at} from this file's folder, then from the Skill's folder and from the open project.",
              { at },
            )
          : rich("Looked in {at} from this file's folder, then from the open project.", { at })
        : inSkill
          ? rich(
              "Looked in {at} from this file's folder, then by the Skill's folder, by the open project and by a unique name or suffix in the project.",
              { at },
            )
          : rich(
              "Looked in {at} from this file's folder, then by the open project and by a unique name or suffix in the project.",
              { at },
            );
  }
  if (item.code === 'ambiguous' && item.node) {
    const listed = item.candidates ?? [];
    const total = Math.max(item.candidatesTotal ?? 0, listed.length);
    const hidden = Number(serverFact(item, 'hidden') ?? 0);
    const wiki = kind === 'wiki';
    const declaring =
      !!listed.length && listed.every((id) => nodes.get(id)?.declaredName === written);
    if (wiki && !result.citation) result.citation = citationKind('wiki');
    const declared = pathCode(`name: ${written}`);
    if (declaring && total === listed.length) {
      result.declaredName = written;
      result.searched =
        total === 1
          ? rich('{count} project file declares {declared} in the frontmatter.', {
              count: total,
              declared,
            })
          : rich('{count} project files declare {declared} in the frontmatter.', {
              count: total,
              declared,
            });
    } else if (declaring)
      result.searched = rich(
        '{total} project files match this name; the {listed} listed ones declare {declared} in the frontmatter.',
        { total, listed: listed.length, declared },
      );
    else if (wiki)
      result.searched = pluralPhrase(
        total,
        '{count} project file matches this name.',
        '{count} project files match this name.',
      );
    else {
      const at = pathCode(show(normalize(`${sourceDir}/${written}`)));
      result.searched =
        total === 1
          ? rich(
              "Does not exist at {at} (from this file's folder); {count} project file matches what is written.",
              { at, count: total },
            )
          : rich(
              "Does not exist at {at} (from this file's folder); {count} project files match what is written.",
              { at, count: total },
            );
    }
    if (hidden)
      result.searched = createElement(
        Fragment,
        null,
        result.searched,
        ' ',
        pluralPhrase(
          hidden,
          '{count} of them was not listed, not read.',
          '{count} of them were not listed, not read.',
        ),
      );
    result.candidates = listed.map((id) => ({
      id,
      label: show(id),
      suggestion: relativeFrom(sourceDir, id),
    }));
    result.candidatesTotal = total;
    if (hidden) result.candidatesHidden = hidden;
  }
  if (item.code === 'outside-root' && item.node) {
    const edge =
      relation ??
      (item.line
        ? relationsAt(model, item.node, item.line).find((each) => each.raw === item.target)
        : undefined);
    const found = edge ? (nodes.get(edge.target)?.path ?? edge.target) : undefined;
    const outer = model.roots
      .filter((root) => within(source, root.path))
      .sort((a, b) => a.path.length - b.path.length)[0];
    const probed = model.stats.probe?.ancestors.find((each) => each.root === outer?.path);
    let repository = outer?.path ?? '';
    for (let level = 0; level < (probed?.levels ?? 0); level++) repository = dirname(repository);
    if (found && outer && probed?.levels && within(found, repository)) {
      const facts = {
        at: pathCode(relativeFrom(outer.path, found)),
        repository: pathCode(repository),
        count: item.levels ?? 1,
      };
      result.searched =
        facts.count === 1
          ? rich(
              'Exists {count} level above the open project, at {at}, in the repository {repository} (with .git); the scan only checked that it exists.',
              facts,
            )
          : rich(
              'Exists {count} levels above the open project, at {at}, in the repository {repository} (with .git); the scan only checked that it exists.',
              facts,
            );
    } else result.message = messageText(item);
  }
  if (item.code === 'manifest-mismatch' && item.from && item.to) {
    const from = pathCode(show(item.from)),
      to = pathCode(show(item.to));
    result.searched =
      item.absent === 'link'
        ? rich(
            'The manifest declares {from} → {to}, but the reader found no explicit link to the target in {from} (a code block does not count).',
            { from, to },
          )
        : item.manifest
          ? rich(
              '{from} has an explicit link to {to}, both are objects of {manifest}, and none of its relations goes from one to the other.',
              { from, to, manifest: pathCode(show(item.manifest)) },
            )
          : rich(
              '{from} has an explicit link to {to}, both are objects of a manifest, and none of its relations goes from one to the other.',
              { from, to },
            );
  }
  if (item.code === 'manifest-unchecked' && item.reason) {
    const reason = uncheckedReason(item.reason);
    if (reason) result.searched = reason;
  }
  if (item.code === 'unverified')
    result.searched =
      item.reason === 'frontmatter'
        ? t('Some unread Markdown file of this project may declare that name in the frontmatter.')
        : t(
            'The listing and the existence index reached the limit; the target may be in the unlisted part.',
          );
  if (item.code === 'unreachable' && item.node) {
    const root = projectOf(model.roots, item.node);
    const starts = (model.stats.reachability?.starts ?? []).filter(
      (start) => root && within(start.node, root.path),
    ).length;
    result.searched = pluralPhrase(
      starts,
      'Followed the references from {count} starting point of the project and did not get here.',
      'Followed the references from {count} starting points of the project and did not get here.',
    );
    if (item.referencedAncestor)
      result.ancestor = { id: item.referencedAncestor, label: show(item.referencedAncestor) };
  }
  return result;
}
