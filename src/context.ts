import { plural, t } from './i18n';
import { dirname, within } from './scopeNavigation';
import { serverText } from './serverText';
import type {
  ConfigFacts,
  ContextCondition,
  ContextCut,
  ContextEntry,
  ContextHook,
  ContextKind,
  ContextHarness,
  ContextTrigger,
  ExternalRoot,
  FileNode,
  Model,
  SessionContext,
} from './types';

export function sizeText(bytes: number) {
  if (bytes < 1024) return t('{size} B', { size: bytes });
  if (bytes < 1024 * 1024) return t('{size} KB', { size: Math.round(bytes / 102.4) / 10 });
  return t('{size} MB', { size: Math.round(bytes / 104857.6) / 10 });
}

export const CONTEXT_HARNESSES: ContextHarness[] = [
  'claude-code',
  'codex',
  'cursor',
  'antigravity',
  'agents-md',
];

type Detected = { id: ContextHarness; detected: string[] }[];

export function defaultHarness(harnesses: Detected | undefined, root: string): ContextHarness {
  for (const id of CONTEXT_HARNESSES)
    if (harnesses?.some((item) => item.id === id && item.detected.includes(root))) return id;
  return 'claude-code';
}

export const MIN_BAR = 0.035;

export type Bar = {
  at: number;
  size: number;
  cut: number;
  open?: true;
};
export type Ruler = {
  mode: 'position' | 'size';
  bars: Map<string, Bar>;
  ceiling: number | null;
};

export function enteredBytes(entry: ContextEntry) {
  const bytes = entry.bytes ?? 0;
  const cut = entry.cut;
  if (!cut) return { entered: bytes, cut: 0 };
  let entered = bytes;
  if (cut.keptBytes !== null) entered = cut.keptBytes;
  else if (cut.by === 'lines' && cut.keptLines !== null && entry.lines)
    entered = Math.round((bytes * cut.keptLines) / entry.lines);
  entered = Math.max(0, Math.min(bytes, entered));
  return { entered, cut: bytes - entered };
}

export function rulerGeometry(
  entries: ContextEntry[],
  basis: SessionContext['orderBasis'],
  budget: SessionContext['budget'],
  minBar = MIN_BAR,
): Ruler {
  const bars = new Map<string, Bar>();
  const ceilingBytes = budget?.by === 'bytes' ? budget.limit : null;
  const placeable = entries.filter((entry) => !unknownConditions(entry).length);
  if (basis === 'none') {
    const sized = placeable.filter((entry) => entry.bytes !== null);
    const largest = Math.max(1, ...sized.map((entry) => entry.bytes ?? 0));
    for (const entry of sized)
      if (entry.bytes !== null)
        bars.set(entry.id, {
          at: 0,
          size: Math.max(entry.bytes / largest, minBar),
          cut: 0,
        });
    return { mode: 'size', bars, ceiling: null };
  }
  const ordered = placeable.filter(
    (entry) => (entry.order !== undefined || entry.via) && entry.bytes !== null,
  );
  const total = ordered.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0);
  const floor = Math.max(Math.max(total, ceilingBytes ?? 0) * minBar, 1);
  const placed: { id: string; at: number; size: number; cut: number; open?: true }[] = [];
  const cutAt = ordered.find((entry) => entry.cut?.scope === 'chain');
  const chainRule =
    cutAt?.rule ??
    ordered.find((entry) => !entry.via && entry.origin !== 'user' && entry.origin !== 'managed')
      ?.rule;
  let ceiling: number | null = null;
  let at = 0,
    end = 0;
  for (const entry of ordered) {
    const { entered, cut } = enteredBytes(entry);
    const size = entered > 0 || cut === 0 ? Math.max(entered, floor) : 0;
    const hollow = cut > 0 ? Math.max(cut, floor) : 0;
    placed.push({ id: entry.id, at, size, cut: hollow });
    if (ceilingBytes !== null && ceiling === null && !cutAt && entry.rule === chainRule)
      ceiling = at + ceilingBytes;
    if (ceilingBytes !== null && entry === cutAt) ceiling = at + size;
    end = Math.max(end, at + size + hollow);
    at += size;
  }
  if (ceilingBytes !== null && ceiling === null) ceiling = at + ceilingBytes;
  const hooks = entries.filter((entry) => entry.hook && entry.bytes === null);
  for (const entry of hooks) {
    placed.push({ id: entry.id, at, size: 2 * floor, cut: 0, open: true });
    end = Math.max(end, at + 2 * floor);
  }
  const scale = Math.max(end, ceiling ?? 0, 1);
  for (const item of placed)
    bars.set(item.id, {
      at: item.at / scale,
      size: item.size / scale,
      cut: item.cut / scale,
      ...(item.open ? { open: true } : {}),
    });
  return { mode: 'position', bars, ceiling: ceiling === null ? null : ceiling / scale };
}

export function shownPath(path: string, root: string, home: string, memory: string[] = []): string {
  if (path === root) return path.split('/').at(-1) || path;
  if (within(path, root)) return path.slice(root.length + (root.endsWith('/') ? 0 : 1));
  const folder = memory.find((base) => within(path, base));
  const projects = folder && dirname(dirname(folder));
  if (folder && projects && projects.split('/').at(-1) === 'projects')
    return `${shownPath(projects, root, home)}/…/${folder.split('/').at(-1)}${path.slice(folder.length)}`;
  if (home && path === home) return '~';
  if (home && within(path, home)) return `~${path.slice(home.length)}`;
  return path;
}

export const memoryFolders = (external: ExternalRoot[] | undefined) =>
  (external ?? []).filter((root) => root.role === 'memory').map((root) => root.path);

export function reasonText(
  entry: ContextEntry,
  show: (path: string) => string = (p) => p,
  budget: SessionContext['budget'] = null,
) {
  switch (entry.reason) {
    case 'masked': {
      if (!entry.maskedBy) return t('masked');
      const folder = entry.path.slice(0, entry.path.lastIndexOf('/') + 1);
      const by = entry.maskedBy.startsWith(folder)
        ? entry.maskedBy.slice(folder.length)
        : show(entry.maskedBy);
      return t('masked by {by}', { by });
    }
    case 'claude-memory-present': {
      if (!entry.maskedBy) return t('a CLAUDE.md takes precedence');
      const name = entry.maskedBy.split('/').at(-1) ?? '';
      return t('the {name} in {folder} takes precedence', {
        name,
        folder: show(dirname(entry.maskedBy)),
      });
    }
    case 'below-cwd':
      return t('below the opened folder');
    case 'no-trigger':
      return entry.kind === 'memory' ? t('not cited in MEMORY.md') : t('no trigger');
    case 'cited-past-cut':
      return t('cited in MEMORY.md only past the cut');
    case 'cut':
      return cutAwayText(entry);
    case 'disabled':
      return t('disabled');
    case 'excluded':
      return t('excluded');
    case 'untrusted':
      return t('project marked untrusted');
    case 'undecided':
      return t('no decision on trust');
    case 'not-selected':
      return t('not selected');
    case 'no-description':
      return t('no description');
    case 'wrong-extension':
      return t('extension outside the convention');
    case 'never-read':
      return t('not read automatically');
    case 'not-start-folder':
      return t('only valid in the opened folder');
    case 'no-name':
      return t('no name');
    case 'above-repository':
      return t('above the repository root');
    case 'import-elsewhere':
      return t('the import points to {path}', { path: show(entry.pointsTo ?? '') });
    case 'budget':
      return budget?.by === 'bytes' ? t('after the ceiling') : t('over the size limit');
    case undefined:
      return '';
  }
  return entry.reason satisfies never;
}

export function cutAwayText(entry: ContextEntry) {
  const lines = cutLines(entry);
  if (lines) return t('lines {from} to {to}', { from: String(lines.from), to: String(lines.to) });
  const { cut } = enteredBytes(entry);
  if (!cut) return t('past the cut');
  return entry.cut?.scope === 'chain'
    ? t('{size} after the ceiling', { size: sizeText(cut) })
    : t('{size} past the cut', { size: sizeText(cut) });
}

export function triggerText(trigger: ContextTrigger, show: (path: string) => string = (p) => p) {
  switch (trigger.kind) {
    case 'folder-read':
      return t('when {folder} is read', { folder: show(trigger.folder) });
    case 'paths':
      return t('paths: {patterns}', { patterns: trigger.patterns.join(', ') });
    case 'globs':
      return t('globs: {patterns}', { patterns: trigger.patterns.join(', ') });
    case 'model-decision':
      return t('chosen by the model');
    case 'mention':
      return t('when mentioned');
    case 'invoke':
      return t('when invoked');
    case 'listed':
      return t('cited in {by}', { by: trigger.by.split('/').at(-1) ?? trigger.by });
  }
}

export function cutText(cut: ContextCut, lines: number | null) {
  if (cut.scope === 'chain') return t('cut at the ceiling');
  if (cut.by === 'lines')
    return cut.keptLines !== null && lines
      ? t('{kept} of {total} lines enter', { kept: cut.keptLines, total: lines })
      : t('cut at {limit} lines', { limit: cut.limit });
  return t('cut at {limit} bytes', { limit: cut.limit });
}

export function cutLines(entry: ContextEntry, text?: string): { from: number; to: number } | null {
  const { cut } = entry;
  const lines = text === undefined ? entry.lines : countLines(text);
  if (!cut || !lines) return null;
  let kept = cut.by === 'lines' ? cut.keptLines : null;
  if (cut.by === 'bytes' && cut.keptBytes !== null && text !== undefined)
    kept = lineOfByte(text, cut.keptBytes);
  if (kept === null || kept >= lines) return null;
  return { from: kept + 1, to: lines };
}

export function countLines(text: string) {
  if (!text) return 0;
  const count = text.split('\n').length;
  return text.endsWith('\n') ? count - 1 : count;
}

export function lineOfByte(text: string, bytes: number) {
  if (bytes <= 0) return 0;
  const encoder = new TextEncoder();
  let total = 0;
  const lines = text.split('\n');
  const count = countLines(text);
  for (let index = 0; index < count; index++) {
    total += encoder.encode(lines[index]).length + 1;
    if (total >= bytes) return index + 1;
  }
  return count;
}

const KIND_FOLDERS: Partial<Record<ContextKind, string>> = {
  skill: 'skills',
  agent: 'agents',
  command: 'commands',
  rule: 'rules',
  memory: 'memory',
  workflow: 'workflows',
  'output-style': 'output-styles',
};

export function rowKind(entry: ContextEntry, shown: string) {
  const folder = KIND_FOLDERS[entry.kind];
  return folder && shown.split('/').slice(0, -1).includes(folder) ? '' : kindText(entry.kind);
}

export function kindText(kind: ContextKind) {
  switch (kind) {
    case 'instructions':
      return t('instructions');
    case 'rule':
      return t('rule');
    case 'memory':
      return t('memory');
    case 'skill':
      return t('skill');
    case 'agent':
      return t('agent');
    case 'command':
      return t('command');
    case 'output-style':
      return t('output style');
    case 'workflow':
      return t('workflow');
    case 'settings':
      return t('settings');
    case 'hooks':
      return t('hooks');
    case 'mcp':
      return t('MCP servers');
    case 'permissions':
      return t('permissions');
    case 'other':
      return '';
  }
}

export function factsText(facts: ContextEntry['facts']) {
  const shown = (value: unknown): string =>
    Array.isArray(value)
      ? value.map(shown).join(', ')
      : value && typeof value === 'object'
        ? Object.entries(value)
            .map(([key, item]) => `${key} ${shown(item)}`)
            .join(', ')
        : String(value);
  const names = (value: unknown) => (Array.isArray(value) ? value.join(', ') : '');
  const said: Record<string, (value: unknown) => string> = {
    trust: (value) =>
      value === 'trusted'
        ? t('project trusted')
        : value === 'untrusted'
          ? t('project marked untrusted')
          : t('no decision on trust'),
    mcpApproved: (value) => t('approved in the settings: {names}', { names: names(value) }),
    mcpApprovedIfTrusted: (value) =>
      t('approved by the project, once the folder is trusted: {names}', { names: names(value) }),
    mcpPending: (value) => t('asked for at the start: {names}', { names: names(value) }),
    mcpRejected: (value) => t('rejected in the settings: {names}', { names: names(value) }),
    mcpApproval: () => t('the settings that approve servers were not all read'),
    mcpOff: (value) => t('turned off: {names}', { names: names(value) }),
    hooksLeftOut: (value) => {
      const left = value as { count: number; events: string[] };
      return plural(
        left.count,
        '{count} hook of an event the harness does not run: {events}',
        '{count} hooks of events the harness does not run: {events}',
        { events: left.events.join(', ') },
      );
    },
  };
  return Object.entries(facts ?? {})
    .filter(([key]) => key !== 'hooks' && key !== 'hooksCut' && key !== 'mcpServers')
    .map(([key, value]) => (said[key] ? said[key](value) : `${key}: ${shown(value)}`));
}

export const withheldText = (node: FileNode | undefined) =>
  !!node?.listRoot && !/\.(md|mdc)$/i.test(node.path);

const COMMAND_MAX = 80;

export function commandText(hook: Pick<ContextHook, 'command'> & { program: string | null }) {
  const text = hook.command || hook.program || '';
  return text.length > COMMAND_MAX ? `${text.slice(0, COMMAND_MAX - 1)}…` : text;
}

export const hookText = (hook: Omit<ContextHook, 'program'> & { program: string | null }) =>
  [hook.event, hook.matcher, commandText(hook)].filter(Boolean).join(' · ');

export function configFacts(model: Model, path: string) {
  const all = model.stats.conventions?.facts;
  const found: ConfigFacts | undefined = all?.settings?.[path] ?? all?.codex?.[path];
  if (!found) return undefined;
  const { hooks = [], mcp_servers: servers = [], hooksCut, ...rest } = found.facts;
  const lines = hooks.map(hookText);
  if (hooksCut) lines.push(t('more hooks, not listed'));
  if (servers.length) lines.push(t('MCP servers: {names}', { names: servers.join(', ') }));
  const said = Object.entries(rest).filter(
    ([key, value]) =>
      key !== 'projects' &&
      value !== null &&
      value !== false &&
      !(Array.isArray(value) && !value.length),
  );
  lines.push(...factsText(Object.fromEntries(said)));
  const state = {
    read: '',
    'too-large': t('too large to read'),
    unparsed: t('not valid: nothing read'),
    unreadable: t('could not be read'),
  }[found.state];
  return { state, lines };
}

export function demandText(entry: ContextEntry, show: (path: string) => string = (p) => p) {
  if (entry.kind === 'memory') {
    if (entry.reason === 'no-trigger') return t('outside the index');
    if (entry.reason === 'cited-past-cut') return t('in the index, past the cut');
    if (entry.trigger?.kind === 'listed') return t('in the index');
  }
  if (entry.reason) return reasonText(entry, show);
  return entry.trigger ? triggerText(entry.trigger, show) : '';
}

export const unknownConditions = (entry: ContextEntry) =>
  (entry.conditions ?? []).filter((condition) => condition.state === 'unknown');

export const conditionText = (condition: ContextCondition) =>
  condition.message ? serverText(condition.message, condition.messagePhrase) : condition.code;

export const conditionTip = (entry: ContextEntry) =>
  [...new Set(unknownConditions(entry).map(conditionText))].join('\n');

const SECTIONS = ['start', 'description', 'demand', 'config', 'never'] as const;

export function folderNotices(context: SessionContext) {
  const rows = new Set(SECTIONS.flatMap((section) => context[section].map((entry) => entry.path)));
  return context.unknown.filter(
    (notice) => !notice.paths?.length || notice.paths.some((path) => !rows.has(path)),
  );
}

export function conventionOf(shown: string) {
  const parts = shown.split('/');
  const at = parts.findIndex(
    (part, index) => part.startsWith('.') && !/^\.\.?$/.test(part) && index < parts.length - 1,
  );
  return at >= 0 ? parts.slice(at, at + 2).join('/') : (parts.at(-1) ?? shown);
}

export type NeverConvention = { name: string; paths: string[] };
export type NeverGroup = { reason: string } & (
  | { conventions: NeverConvention[] }
  | { entries: ContextEntry[] }
);

export function neverGroups(
  entries: ContextEntry[],
  show: (path: string) => string = (p) => p,
  budget: SessionContext['budget'] = null,
): NeverGroup[] {
  const files = entries.filter((entry) => entry.reason !== 'cut');
  const groups: NeverGroup[] = [];
  const foreign = files.filter((entry) => entry.reason === 'never-read');
  if (foreign.length) {
    const byName = new Map<string, string[]>();
    for (const entry of foreign) {
      const name = conventionOf(show(entry.path));
      byName.set(name, [...(byName.get(name) ?? []), entry.path]);
    }
    const conventions = [...byName].map(([name, paths]) => ({ name, paths }));
    conventions.sort((a, b) => b.paths.length - a.paths.length || a.name.localeCompare(b.name));
    groups.push({ reason: reasonText(foreign[0]), conventions });
  }
  const byReason = new Map<string, ContextEntry[]>();
  for (const entry of files) {
    if (entry.reason === 'never-read') continue;
    const reason = reasonText(entry, show, budget) || t('not read automatically');
    byReason.set(reason, [...(byReason.get(reason) ?? []), entry]);
  }
  for (const [reason, items] of byReason) groups.push({ reason, entries: items });
  return groups;
}

export type ConfigLine =
  | { kind: 'note'; text: string }
  | { kind: 'hook'; hook: Omit<ContextHook, 'program'> & { program: string | null } }
  | { kind: 'mcp'; servers: McpServer[] }
  | { kind: 'key'; text: string };
export type McpServer = { name: string; state?: 'rejected' | 'off' | 'pending' | 'if-trusted' };

const INTERPRETED = new Set([
  'hooks',
  'hooksCut',
  'hooksLeftOut',
  'trust',
  'mcpServers',
  'mcpRejected',
  'mcpApproved',
  'mcpApprovedIfTrusted',
  'mcpPending',
  'mcpApproval',
  'mcpOff',
  'enabledMcpjsonServers',
  'disabledMcpjsonServers',
  'enableAllProjectMcpServers',
]);

export function configLines(facts: ContextEntry['facts']): ConfigLine[] {
  const lines: ConfigLine[] = [];
  if (!facts) return lines;
  const { trust, hooksLeftOut } = facts;
  if (trust) lines.push({ kind: 'note', text: factsText({ trust })[0] });
  for (const hook of facts.hooks ?? []) lines.push({ kind: 'hook', hook });
  if (facts.hooksCut) lines.push({ kind: 'note', text: t('more hooks, not listed') });
  if (hooksLeftOut) lines.push({ kind: 'note', text: factsText({ hooksLeftOut })[0] });
  if (facts.mcpServers?.length) {
    const among = (key: string) => {
      const value = facts[key];
      return new Set(Array.isArray(value) ? value : []);
    };
    const [rejected, off, pending, ifTrusted] = [
      among('mcpRejected'),
      among('mcpOff'),
      among('mcpPending'),
      among('mcpApprovedIfTrusted'),
    ];
    const servers = facts.mcpServers.map((name): McpServer => {
      const state = rejected.has(name)
        ? 'rejected'
        : off.has(name)
          ? 'off'
          : pending.has(name)
            ? 'pending'
            : ifTrusted.has(name)
              ? 'if-trusted'
              : undefined;
      return state ? { name, state } : { name };
    });
    lines.push({ kind: 'mcp', servers });
  }
  if (facts.mcpApproval === 'unknown')
    lines.push({ kind: 'note', text: t('the settings that approve servers were not all read') });
  const rest = Object.fromEntries(Object.entries(facts).filter(([key]) => !INTERPRETED.has(key)));
  for (const text of factsText(rest)) lines.push({ kind: 'key', text });
  return lines;
}

export function harnessName(id: ContextHarness) {
  switch (id) {
    case 'claude-code':
      return t('Claude Code');
    case 'codex':
      return t('Codex');
    case 'cursor':
      return t('Cursor');
    case 'antigravity':
      return t('Antigravity');
    case 'agents-md':
      return t('AGENTS.md convention');
  }
}

export function externalLabel(root: Pick<ExternalRoot, 'role' | 'harness'>) {
  const role =
    root.role === 'memory'
      ? t('Memory')
      : root.role === 'user'
        ? t('User')
        : t('Above the project');
  return `${role} · ${root.harness.map(harnessName).join(', ')}`;
}

export function conventionsText(model: Model | undefined, node: string) {
  const tabs = model?.stats.conventions?.covers?.[node];
  return tabs?.length
    ? t('Conventions: {names}', {
        names: tabs.map((id) => (id === 'agents-md' ? 'AGENTS.md' : harnessName(id))).join(', '),
      })
    : undefined;
}

let shown: SessionContext | null | undefined;
const listeners = new Set<() => void>();
export const shownContext = {
  get: () => shown,
  set(context: SessionContext | null | undefined) {
    if (context === shown) return;
    shown = context;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};
