import type { EditLimits, ExternalRoot, FileNode, Issue, Root } from './types';
import { externalLabel } from './context';

export const REREAD_MS = 1000;
export const DIFF_BUDGET = 1000;

export type DiffLine = {
  kind: 'same' | 'added' | 'removed';
  text: string;
  before?: number;
  after?: number;
};

export type Diff = {
  lines: DiffLine[];
  added: number;
  removed: number;
  replaced: boolean;
  finalNewline?: 'added' | 'removed';
  cursorLine?: number;
};

type Step = 'same' | 'added' | 'removed';
// Myers (1986). Bound the edit distance to cap the cost of comparing unrelated files.
function shortestScript(a: string[], b: string[], limit: number): Step[] | null {
  const n = a.length,
    m = b.length,
    max = Math.min(n + m, limit),
    offset = max + 1;
  const furthest = new Int32Array(2 * max + 3);
  const rounds: Int32Array[] = [];
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && furthest[offset + k - 1] < furthest[offset + k + 1]);
      let x = down ? furthest[offset + k + 1] : furthest[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[x] === b[y]) {
        x++;
        y++;
      }
      furthest[offset + k] = x;
      if (x >= n && y >= m) return script(rounds, d, n, m);
    }
    rounds.push(furthest.slice(offset - d, offset + d + 1));
  }
  return null;
}

function script(rounds: Int32Array[], last: number, n: number, m: number) {
  const steps: Step[] = [];
  let x = n,
    y = m;
  for (let d = last; d > 0; d--) {
    const previous = rounds[d - 1];
    const at = (k: number) => previous[k + d - 1];
    const k = x - y;
    const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
    const fromK = down ? k + 1 : k - 1;
    const fromX = at(fromK),
      fromY = fromX - fromK;
    while (x > fromX && y > fromY) {
      steps.push('same');
      x--;
      y--;
    }
    steps.push(down ? 'added' : 'removed');
    if (down) y--;
    else x--;
  }
  while (x > 0 && y > 0) {
    steps.push('same');
    x--;
    y--;
  }
  return steps.reverse();
}

// A final newline ends the last line. The editor keeps one more cursor position.
export function documentLineCount(rows: readonly string[]) {
  return rows.at(-1) === '' ? rows.length - 1 : rows.length;
}

export function documentLines(text: string) {
  const rows = text.split('\n');
  rows.length = documentLineCount(rows);
  return rows;
}

export function diffLines(before: string, after: string, budget = DIFF_BUDGET): Diff {
  const a = documentLines(before),
    b = documentLines(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length,
    endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const lines: DiffLine[] = [];
  for (let index = 0; index < start; index++)
    lines.push({ kind: 'same', text: a[index], before: index + 1, after: index + 1 });
  const steps = shortestScript(a.slice(start, endA), b.slice(start, endB), budget);
  const replaced = !steps;
  const middle: DiffLine[] = [];
  let i = start,
    j = start;
  let added: DiffLine[] = [];
  const flush = () => {
    middle.push(...added);
    added = [];
  };
  for (const step of steps ??
    ([
      ...Array<Step>(endA - start).fill('removed'),
      ...Array<Step>(endB - start).fill('added'),
    ] as Step[])) {
    if (step === 'same') {
      flush();
      middle.push({ kind: 'same', text: a[i], before: i + 1, after: j + 1 });
      i++;
      j++;
    } else if (step === 'removed') {
      middle.push({ kind: 'removed', text: a[i], before: i + 1 });
      i++;
    } else {
      added.push({ kind: 'added', text: b[j], after: j + 1 });
      j++;
    }
  }
  flush();
  lines.push(...middle);
  for (let index = 0; index < a.length - endA; index++)
    lines.push({
      kind: 'same',
      text: a[endA + index],
      before: endA + index + 1,
      after: endB + index + 1,
    });
  return {
    lines,
    added: middle.filter((line) => line.kind === 'added').length,
    removed: middle.filter((line) => line.kind === 'removed').length,
    replaced: replaced && endA > start && endB > start,
    cursorLine: !after || after.endsWith('\n') ? b.length + 1 : undefined,
    finalNewline:
      !before || !after || before.endsWith('\n') === after.endsWith('\n')
        ? undefined
        : after.endsWith('\n')
          ? 'added'
          : 'removed',
  };
}

export type MarkRow =
  | { kind: 'same' | 'added'; text: string; line: number; changed?: [number, number] }
  | { kind: 'removed'; text: string; changed?: [number, number] }
  | { kind: 'block'; count: number };

export function changedSpan(a: string, b: string): [[number, number], [number, number]] {
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  return [
    [start, a.length - end],
    [start, b.length - end],
  ];
}

export function markRows(diff: Diff): MarkRow[] {
  const rows: MarkRow[] = [];
  const lines = diff.lines;
  let index = 0;
  while (index < lines.length) {
    const item = lines[index];
    if (item.kind === 'same') {
      rows.push({ kind: 'same', text: item.text, line: item.after! });
      index++;
      continue;
    }
    const removed: DiffLine[] = [];
    while (index < lines.length && lines[index].kind === 'removed') removed.push(lines[index++]);
    const added: DiffLine[] = [];
    while (index < lines.length && lines[index].kind === 'added') added.push(lines[index++]);
    if (diff.replaced && removed.length) {
      rows.push({ kind: 'block', count: removed.length });
      for (const each of added) rows.push({ kind: 'added', text: each.text, line: each.after! });
      continue;
    }
    const pairs = Math.min(removed.length, added.length);
    for (let k = 0; k < pairs; k++) {
      const [old, now] = changedSpan(removed[k].text, added[k].text);
      rows.push({ kind: 'removed', text: removed[k].text, changed: old });
      rows.push({ kind: 'added', text: added[k].text, line: added[k].after!, changed: now });
    }
    for (const each of removed.slice(pairs)) rows.push({ kind: 'removed', text: each.text });
    for (const each of added.slice(pairs))
      rows.push({ kind: 'added', text: each.text, line: each.after! });
  }
  // Keep the caret row aligned with the textarea without counting it as an edit.
  if (diff.cursorLine) rows.push({ kind: 'same', text: '', line: diff.cursorLine });
  return rows;
}

export function hunks(diff: Diff, context = 2): DiffLine[][] {
  const keep = new Set<number>();
  diff.lines.forEach((line, index) => {
    if (line.kind === 'same') return;
    for (let near = index - context; near <= index + context; near++) keep.add(near);
  });
  const groups: DiffLine[][] = [];
  let previous = -2;
  diff.lines.forEach((line, index) => {
    if (!keep.has(index)) return;
    if (index !== previous + 1) groups.push([]);
    groups.at(-1)!.push(line);
    previous = index;
  });
  return groups;
}

export function lineStart(text: string, line: number) {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return text.length;
    offset = next + 1;
  }
  return offset;
}

export function lineColumn(text: string, offset: number) {
  let line = 1,
    start = 0;
  for (let at = text.indexOf('\n'); at >= 0 && at < offset; at = text.indexOf('\n', at + 1)) {
    line++;
    start = at + 1;
  }
  return { line, column: offset - start + 1 };
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function targetRanges(
  text: string,
  target: string,
  syntax = '',
  exactSyntax = false,
): [number, number][] {
  if (!target || syntax === 'declared' || syntax === 'scope') return [];
  const around: Record<string, [string, string]> = {
    markdown: [String.raw`\]\(\s*<?`, String.raw`(?=>|\)|\s)`],
    'markdown-reference': [String.raw`\]:\s*<?`, String.raw`(?=>|\s|$)`],
    wiki: [String.raw`\[\[\s*`, String.raw`(?=\s*(?:\\?\||\]\]))`],
    import: [String.raw`(?:^|\s)@`, String.raw`(?![\w./~-])`],
  };
  const find = ([before, after]: [string, string]) =>
    [...text.matchAll(new RegExp(`${before}(${escaped(target)})${after}`, 'g'))].map((match) => {
      const start = match.index! + match[0].length - match[1].length;
      return [start, start + target.length] as [number, number];
    });
  const placed = around[syntax] ? find(around[syntax]) : [];
  return placed.length || exactSyntax ? placed : find(['', '']);
}

// Mark only destinations in the scanned link syntax, never plain mentions of the same name.
export function brokenTargets(issues: readonly Issue[], path: string, title: string) {
  const byLine = new Map<number, Issue[]>();
  for (const issue of issues) {
    if (issue.code !== 'broken' || !issue.line || !issue.target || issue.node !== path) continue;
    const items = byLine.get(issue.line) ?? [];
    items.push(issue);
    byLine.set(issue.line, items);
  }
  return (number: number, text: string) => {
    const ranges = byLine
      .get(number)
      ?.flatMap((issue) => targetRanges(text, issue.target!, issue.syntax, true));
    return ranges?.length ? { ranges, title } : undefined;
  };
}

export function placeAt(text: string, line: number, target = '', syntax = '') {
  const start = lineStart(text, Math.max(1, line));
  const end = text.indexOf('\n', start);
  const ranges = targetRanges(text.slice(start, end < 0 ? text.length : end), target, syntax);
  return ranges.length
    ? { start: start + ranges[0][0], end: start + ranges[0][1] }
    : { start, end: start };
}

export type Known = { text: string; sha256: string };
// Undo is safe only when the server confirms the hash of the bytes it replaced.
export function previousText(known: Known[], previousSha256: string) {
  return known.find((item) => item.sha256 === previousSha256)?.text;
}

export function settleUnknown(disk: Known, intended: string, baseSha256: string) {
  if (disk.text === intended) return 'saved' as const;
  if (disk.sha256 === baseSha256) return 'not-saved' as const;
  return 'conflict' as const;
}

export type Flow = 'conflict' | 'missing' | 'unknown' | 'not-granted' | 'session' | 'message';
export function flowOf(error: unknown): Flow {
  const { status, code } = (error ?? {}) as { status?: unknown; code?: unknown };
  if (typeof status !== 'number') return 'unknown';
  if (code === 'conflict') return 'conflict';
  if (code === 'missing') return 'missing';
  if (code === 'unconfirmed') return 'unknown';
  if (code === 'edit-not-granted') return 'not-granted';
  if (code === 'session') return 'session';
  if (typeof code === 'string') return 'message';
  return status >= 500 ? 'unknown' : 'message';
}

export const shouldReread = (lastMs: number | undefined) =>
  lastMs === undefined || lastMs <= REREAD_MS;

export function ownerRoot(roots: Root[], path: string) {
  let best: string | undefined;
  for (const root of roots)
    if (path.startsWith(`${root.path}/`) && (!best || root.path.length > best.length))
      best = root.path;
  return best;
}

export type NotEditable =
  | { reason: 'type'; extension: string }
  | { reason: 'size'; maxBytes: number }
  | { reason: 'symlink' }
  | { reason: 'status' };
export function notEditable(node: FileNode, limits: EditLimits): NotEditable | null {
  if (node.kind === 'symlink') return { reason: 'symlink' };
  if (node.status !== 'resolved' || node.kind === 'directory' || node.kind === 'unresolved')
    return { reason: 'status' };
  const dot = node.name.lastIndexOf('.');
  const extension = dot > 0 ? node.name.slice(dot).toLowerCase() : '';
  if (!limits.extensions.includes(extension) && !limits.names?.includes(node.name))
    return { reason: 'type', extension };
  if (node.bytes !== undefined && node.bytes > limits.maxBytes)
    return { reason: 'size', maxBytes: limits.maxBytes };
  return null;
}

export function editRoot(model: { roots: Root[]; nodes: FileNode[] }, path: string) {
  const node = model.nodes.find((item) => item.id === path);
  return node?.listRoot ?? ownerRoot(model.roots, path);
}

export function placeName(
  model: { roots: Root[]; external?: ExternalRoot[] } | undefined,
  root: string,
) {
  const project = model?.roots.find((item) => item.path === root);
  if (project) return project.name;
  const base = model?.external?.find((item) => item.path === root);
  return base ? externalLabel(base) : root;
}

export function editableCount(roots: Root[], nodes: FileNode[], root: string, limits: EditLimits) {
  return nodes.filter(
    (node) => (node.listRoot ?? ownerRoot(roots, node.path)) === root && !notEditable(node, limits),
  ).length;
}

export type ObservationChange = {
  resolved: Issue[];
  added: Issue[];
  resolvedElsewhere: number;
  addedElsewhere: number;
};

export const observationKey = (item: Issue) => item.key ?? `id:${item.id}`;

export function compareObservations(before: Issue[], after: Issue[], path: string) {
  const identity = observationKey;
  const was = new Set(before.map(identity)),
    is = new Set(after.map(identity));
  const change: ObservationChange = {
    resolved: [],
    added: [],
    resolvedElsewhere: 0,
    addedElsewhere: 0,
  };
  for (const item of before)
    if (!is.has(identity(item))) {
      if (item.node === path) change.resolved.push(item);
      else change.resolvedElsewhere++;
    }
  for (const item of after)
    if (!was.has(identity(item))) {
      if (item.node === path) change.added.push(item);
      else change.addedElsewhere++;
    }
  return change;
}
