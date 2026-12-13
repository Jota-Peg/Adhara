import { expect, test } from '@playwright/test';
import {
  everyProject,
  extensionOf,
  folderFacts,
  inventoryCut,
  placeOf,
  referenceFacts,
  scanFacts,
} from '../../src/summary';
import type { FileNode, Issue, Model, Relation } from '../../src/types';

const node = (path: string, kind = 'file', extra: Partial<FileNode> = {}): FileNode => {
  const root = path.startsWith('/o') ? '/o' : '/r';
  return {
    id: path,
    path,
    name: path.split('/').at(-1)!,
    relative: path,
    kind,
    status: kind === 'unresolved' ? 'missing' : 'resolved',
    root,
    roots: [root],
    ...extra,
  };
};
let line = 0;
const edge = (
  source: string,
  target: string,
  kind = 'markdown',
  extra: Partial<Relation> = {},
): Relation => ({
  id: `${source}>${target}#${++line}`,
  source,
  target,
  kind,
  line,
  origin: source,
  raw: target,
  evidence: target,
  confidence: 'deterministic',
  resolvedBy: 'file',
  ...extra,
});
const issue = (code: string, extra: Partial<Issue>): Issue =>
  ({ id: `${code}#${++line}`, code, message: code, line: null, ...extra }) as Issue;

const rule = (harness: string, base: string, name: string, load: string, files: string[]) => ({
  harness,
  table: `${harness}@2`,
  base,
  root: base,
  rule: name,
  load,
  patterns: [],
  files,
});

const settings = '/r/.claude/settings.json';
const local = '/r/.claude/settings.local.json';

function fixture(): Model {
  const nodes = [
    node('/r', 'directory'),
    node('/r/AGENTS.md', 'entry', { analysis: 'parsed', bytes: 100 }),
    node('/r/CLAUDE.md', 'entry', { analysis: 'parsed', bytes: 50 }),
    node('/r/a.md', 'file', { analysis: 'parsed', bytes: 10 }),
    node('/r/big.md', 'file', { analysis: 'skipped', skippedBy: 'size' }),
    node('/r/bad.md', 'file', { analysis: 'skipped', skippedBy: 'unreadable' }),
    node('/r/x.png'),
    node('/r/y.png'),
    node('/r/Makefile'),
    node('/r/c.json', 'file', { analysis: 'partial' }),
    node('/r/link.md', 'symlink'),
    node('/r/docs', 'directory'),
    node('/r/docs/d.md', 'file', { analysis: 'parsed' }),
    node('/r/.claude', 'directory'),
    node(settings, 'manifest', { analysis: 'parsed' }),
    node(local, 'manifest', { analysis: 'parsed' }),
    node('/r/.claude/hooks', 'directory'),
    node('/r/.claude/hooks/guard.sh'),
    node('/r/.claude/skills', 'directory'),
    node('/r/.claude/skills/s', 'directory'),
    node('/r/.claude/skills/s/SKILL.md', 'skill', { analysis: 'parsed' }),
    node('/r/missing.md', 'unresolved'),
    node('/r/.claude/hooks/missing.sh', 'unresolved'),
    node('/o', 'directory'),
    node('/o/AGENTS.md', 'entry', { analysis: 'parsed' }),
    node('/o/z.ts'),
    node('/o/gone.md', 'unresolved'),
  ];
  const edges = [
    edge('/r/AGENTS.md', '/r/a.md'),
    edge('/r/AGENTS.md', '/r/missing.md'),
    edge('/r/a.md', '/r/missing.md', 'path'),
    edge('/r/CLAUDE.md', '/r/AGENTS.md', 'import'),
    edge('/r', '/r/a.md', 'scope'),
    edge('/o/AGENTS.md', '/r/a.md'),
    edge('/o/AGENTS.md', '/o/gone.md'),
    edge(settings, '/r/.claude/hooks/missing.sh', 'hook', {
      line: 10,
      raw: '.claude/hooks/missing.sh',
      evidence: 'SessionStart: bash .claude/hooks/missing.sh',
    }),
    edge(settings, '/r/.claude/hooks/guard.sh', 'hook', {
      line: 4,
      raw: '$CLAUDE_PROJECT_DIR/.claude/hooks/guard.sh',
      evidence: 'PreToolUse[Bash]: $CLAUDE_PROJECT_DIR/.claude/hooks/guard.sh',
    }),
    edge(local, '/r/.claude/hooks/guard.sh', 'hook', {
      line: 3,
      raw: '.claude/hooks/guard.sh',
      evidence: '…/.claude/hooks/guard.sh --with a very long list of arguments',
    }),
  ];
  const issues = [
    issue('broken', { node: settings, line: 10, target: '.claude/hooks/missing.sh' }),
    issue('broken', { node: settings, line: 10, target: 'other.sh' }),
    issue('hook-not-executable', {
      node: settings,
      line: 4,
      target: '$CLAUDE_PROJECT_DIR/.claude/hooks/guard.sh',
      event: 'PreToolUse',
    }),
    issue('hook-local-only', { node: local, line: 3, target: 'bash guard.sh', event: 'Stop' }),
    issue('unreadable', { node: '/r/bad.md' }),
    issue('unreadable', { node: '/r/docs' }),
  ];

  return {
    roots: ['/r', '/o'].map((path) => ({
      path,
      name: path.slice(1),
      parent: null,
      level: 0,
      entries: [],
    })),
    nodes,
    edges,
    issues,
    savedCases: [],
    objects: [],
    signals: [],
    scope: { source: null, patterns: [] },
    notes: {},
    expected: {},
    restoreErrors: [],
    delta: null,
    editing: {},
    stats: {
      files: 12,
      parsed: 6,
      edges: edges.length,
      inventory: {
        complete: false,
        lookupComplete: true,
        omitted: 9,
        omittedFiles: 7,
        byTopLevel: [
          { root: '/r', name: 'docs', inventoried: 3, onDisk: 8 },
          { root: '/r', name: '.claude', inventoried: 6, onDisk: 6 },
        ],
      },
      conventions: {
        enabled: true,
        tables: ['agents-md@1', 'claude-code@1'],
        detected: [
          { harness: 'agents-md', base: '/o', root: '/o' },
          { harness: 'agents-md', base: '/r', root: '/r' },
          { harness: 'claude-code', base: '/r', root: '/r' },
        ],
        rules: [
          rule('claude-code', '/r', 'memory', 'start', ['/r/CLAUDE.md']),
          rule('claude-code', '/r', 'skills', 'description', ['/r/.claude/skills/s/SKILL.md']),
          rule('claude-code', '/r', 'agents', 'description', []),
          rule('agents-md', '/r', 'instructions', 'start', ['/r/AGENTS.md']),
        ],
      },
    },
    policy: { excluded: [], maxNodes: 20000, maxFileBytes: 1, maxTextBytes: 1, ai: false },
  } as unknown as Model;
}

test('summary logic: the extension of a name, as the Scan tab groups files', () => {
  expect(extensionOf('logo.PNG')).toBe('.png');
  expect(extensionOf('archive.tar.gz')).toBe('.gz');
  expect(extensionOf('Makefile')).toBe('');
  expect(extensionOf('.env')).toBe('');
});

test('summary logic: the scan of one project adds up to the files listed, without the symlink and the other project', () => {
  const facts = scanFacts(fixture(), '/r');
  expect(facts).toEqual({
    listed: 14,
    read: 8,
    partlyRead: 1,
    otherTypes: 4,
    extensions: [
      { extension: '.png', count: 2 },
      { extension: '', count: 1 },
      { extension: '.sh', count: 1 },
    ],
    limited: 1,
    limitedBy: ['size'],
    failed: 1,
    unlisted: 1,
    symlinks: 1,
  });
  expect(facts.read + facts.otherTypes + facts.limited + facts.failed).toBe(facts.listed);
});

test('summary logic: every project together counts the files of both', () => {
  const facts = scanFacts(fixture(), everyProject);
  expect([facts.listed, facts.read, facts.otherTypes, facts.symlinks]).toEqual([16, 9, 5, 1]);
  expect(facts.extensions.map((item) => item.extension)).toEqual(['.png', '', '.sh', '.ts']);
});

test('summary logic: files outside the projects are not counted in any view', () => {
  const model = fixture();
  const before = [scanFacts(model, everyProject), referenceFacts(model, everyProject, new Set())];
  const home = '/home/u/.claude';
  model.nodes.push(
    node(`${home}/CLAUDE.md`, 'entry', {
      analysis: 'parsed',
      root: null,
      roots: [],
      listRoot: home,
    }),
    node(`${home}/agents/a.md`, 'file', {
      analysis: 'parsed',
      root: null,
      roots: [],
      listRoot: home,
    }),
  );
  model.edges.push(edge(`${home}/CLAUDE.md`, '/r/a.md'));
  const after = [scanFacts(model, everyProject), referenceFacts(model, everyProject, new Set())];
  expect(after).toEqual(before);
});

test('summary logic: the items left out by the inventory limit, of one project or of all', () => {
  const model = fixture();
  expect(inventoryCut(model, '/r')).toEqual({ omitted: 5, atLeast: false });
  expect(inventoryCut(model, '/o')).toBeNull();
  expect(inventoryCut(model, everyProject)).toEqual({ omitted: 9, atLeast: false });
  const one = { ...model, roots: model.roots.slice(0, 1) } as Model;
  one.stats = {
    ...model.stats,
    inventory: { ...model.stats.inventory, lookupComplete: false, byTopLevel: [] },
  };
  expect(inventoryCut(one, '/r')).toEqual({ omitted: 9, atLeast: true });
  model.stats.inventory.complete = true;
  expect(inventoryCut(model, everyProject)).toBeNull();
});

test('summary logic: the references written in a project, by syntax, and the distinct targets not found', () => {
  const model = fixture();
  const facts = referenceFacts(model, '/r', new Set());
  expect(facts).toEqual({
    written: 7,
    bySyntax: [
      { kind: 'hook', count: 3 },
      { kind: 'markdown', count: 2 },
      { kind: 'import', count: 1 },
      { kind: 'path', count: 1 },
    ],
    notFound: 2,
    expected: 0,
  });
  const all = referenceFacts(model, everyProject, new Set(['/o/gone.md']));
  expect([all.written, all.notFound, all.expected]).toEqual([9, 2, 1]);
});

test('summary logic: the items of a folder by kind', () => {
  const { folders, files, symlinks, sums } = folderFacts(fixture(), '/r');
  expect([folders, files, symlinks]).toEqual([2, 9, 1]);
  expect(sums.items).toHaveLength(12);
});

test('summary logic: the lists of a folder, what leaves it and what arrives, leave out the scope relations', () => {
  const model = fixture();
  model.edges.push(
    edge('/r/AGENTS.md', '/r/docs/d.md', 'scope'),
    edge('/r/docs/d.md', '/r/AGENTS.md', 'scope'),
    edge('/r/docs/d.md', '/r/a.md'),
  );
  const { sums } = folderFacts(model, '/r/docs');
  const kinds = (groups: { relations: Relation[] }[]) =>
    groups.flatMap((group) => group.relations.map((relation) => relation.kind));
  expect(kinds(sums.outside)).toEqual(['markdown']);
  expect(kinds(sums.inbound)).toEqual([]);
  expect([sums.totals.written, sums.totals.outside, sums.totals.inbound]).toEqual([1, 1, 0]);
});

test('summary logic: a path from its project, with the name of another one', () => {
  const model = fixture();
  expect(placeOf(model, '/r/docs/d.md', '/r')).toBe('docs/d.md');
  expect(placeOf(model, '/o/AGENTS.md', '/r')).toBe('o/AGENTS.md');
  expect(placeOf(model, '/r/docs/d.md', everyProject)).toBe('r/docs/d.md');
  expect(placeOf(model, '/r', '/r')).toBe('r');
  expect(placeOf(model, '/o', '/r')).toBe('o');
  expect(placeOf(model, '/elsewhere/x.md', '/r')).toBe('/elsewhere/x.md');
});
