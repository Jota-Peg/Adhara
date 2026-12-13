import { expect, test } from '@playwright/test';
import {
  MIN_BAR,
  commandText,
  conditionTip,
  configLines,
  conventionsText,
  cutAwayText,
  countLines,
  cutLines,
  cutText,
  defaultHarness,
  demandText,
  enteredBytes,
  factsText,
  folderNotices,
  hookText,
  neverGroups,
  reasonText,
  rowKind,
  rulerGeometry,
  shownPath,
  triggerText,
} from '../../src/context';
import { getLanguage, setLanguage } from '../../src/i18n';
import { CONTEXT_REASONS } from '../../src/types';
import type { ContextEntry, Model, SessionContext } from '../../src/types';

const before = getLanguage();
test.beforeAll(() => setLanguage('en'));
test.afterAll(() => setLanguage(before));

const entry = (id: string, extra: Partial<ContextEntry> = {}): ContextEntry => ({
  id,
  path: `/w/shop/${id}`,
  node: id,
  rule: 'rule',
  kind: 'instructions',
  origin: 'project',
  load: 'start',
  grade: 'documented',
  source: 'test:claude-code:x',
  bytes: null,
  lines: null,
  ...extra,
});
const close = (value: number | undefined, expected: number) =>
  expect(value).toBeCloseTo(expected, 6);

test.describe('ruler', () => {
  test('position: each bar starts where the previous one ended', () => {
    const entries = [
      entry('a', { order: 1, bytes: 1000 }),
      entry('b', { order: 2, bytes: 3000 }),
      entry('c', { order: 3, bytes: 1000 }),
    ];
    const ruler = rulerGeometry(entries, 'documented', null);
    expect(ruler.mode).toBe('position');
    expect(ruler.ceiling).toBeNull();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => ruler.bars.get(id)!);
    close(a.at, 0);
    close(a.size, 0.2);
    close(b.at, 0.2);
    close(b.size, 0.6);
    close(c.at, 0.8);
    close(c.size, 0.2);
  });

  test('a file an import brings takes its place right after the file that imports it', () => {
    const entries = [
      entry('a', { order: 1, bytes: 1000 }),
      entry('imported', { bytes: 3000, via: { importedBy: '/w/shop/a', hops: 1 } }),
      entry('b', { order: 2, bytes: 1000 }),
    ];
    const ruler = rulerGeometry(entries, 'documented', null);
    const [a, imported, b] = ['a', 'imported', 'b'].map((id) => ruler.bars.get(id)!);
    close(a.size, 0.2);
    close(imported.at, 0.2);
    close(imported.size, 0.6);
    close(b.at, 0.8);
    close(b.size, 0.2);
  });

  test('a ceiling in bytes is a line; the ruler grows to hold it', () => {
    const entries = [entry('a', { order: 1, bytes: 1000 }), entry('b', { order: 2, bytes: 1000 })];
    const ruler = rulerGeometry(entries, 'documented', {
      by: 'bytes',
      limit: 4000,
      measured: true,
    });
    close(ruler.ceiling!, 1);
    close(ruler.bars.get('b')!.at, 0.25);
    close(ruler.bars.get('b')!.size, 0.25);
  });

  test('a ceiling in tokens is not drawn', () => {
    const entries = [entry('a', { order: 1, bytes: 1000 })];
    const ruler = rulerGeometry(entries, 'documented', {
      by: 'tokens',
      limit: 20000,
      measured: false,
    });
    expect(ruler.ceiling).toBeNull();
  });

  test('a small file keeps a minimum width', () => {
    const entries = [entry('a', { order: 1, bytes: 10000 }), entry('b', { order: 2, bytes: 10 })];
    const bar = rulerGeometry(entries, 'documented', null).bars.get('b')!;
    close(bar.size, 350.35 / 10350.35);
    close(bar.size * 10350.35, MIN_BAR * 10010);
  });

  test('the cut part is hollow and a file cut whole has no solid part', () => {
    const entries = [
      entry('a', { order: 1, bytes: 20000 }),
      entry('b', {
        order: 2,
        bytes: 20000,
        cut: {
          by: 'bytes',
          limit: 32768,
          scope: 'chain',
          keptLines: null,
          keptBytes: 12000,
          grade: 'documented',
        },
      }),
      entry('c', {
        order: 3,
        bytes: 5000,
        cut: {
          by: 'bytes',
          limit: 32768,
          scope: 'chain',
          keptLines: null,
          keptBytes: 0,
          grade: 'documented',
        },
      }),
    ];
    const ruler = rulerGeometry(entries, 'documented', {
      by: 'bytes',
      limit: 32768,
      measured: true,
    });
    const b = ruler.bars.get('b')!;
    const c = ruler.bars.get('c')!;
    close(b.at, 0.5);
    close(b.size, 0.3);
    close(b.cut, 0.2);
    close(c.at, 0.8);
    close(c.size, 0);
    close(c.cut, 0.125);
    close(ruler.ceiling!, 0.8);
  });

  test("the ceiling counts from the start of its chain, not from the user's file", () => {
    const entries = [
      entry('u', { order: 1, bytes: 1000, origin: 'user', rule: 'user' }),
      entry('p', { order: 2, bytes: 1000, rule: 'chain' }),
    ];
    const ruler = rulerGeometry(
      entries,
      'documented',
      { by: 'bytes', limit: 4000, measured: true },
      0,
    );
    close(ruler.ceiling!, 1);
    close(ruler.bars.get('p')!.at, 0.2);
  });

  test('with a ceiling far past the files, the floor is of the ceiling', () => {
    const entries = [
      entry('u', { order: 1, bytes: 34, origin: 'user', rule: 'user' }),
      entry('p', { order: 2, bytes: 28, rule: 'chain' }),
    ];
    const ruler = rulerGeometry(entries, 'documented', {
      by: 'bytes',
      limit: 32768,
      measured: true,
    });
    close(ruler.bars.get('p')!.size, 1146.88 / 33914.88);
    close(ruler.ceiling!, 1);
  });

  test('with no order there is only size, against the largest', () => {
    const entries = [entry('a', { bytes: 1000 }), entry('b', { bytes: 4000 }), entry('c')];
    const ruler = rulerGeometry(entries, 'none', { by: 'bytes', limit: 5000, measured: true });
    expect(ruler.mode).toBe('size');
    expect(ruler.ceiling).toBeNull();
    close(ruler.bars.get('a')!.size, 0.25);
    close(ruler.bars.get('a')!.at, 0);
    close(ruler.bars.get('b')!.size, 1);
    expect(ruler.bars.has('c')).toBe(false);
  });
  test('a row the harness may not read has no bar, and does not set the largest', () => {
    const unknown = (code: string) => ({ conditions: [{ code, state: 'unknown' as const }] });
    const entries = [
      entry('a', { bytes: 1000 }),
      entry('below', { bytes: 8000, rule: 'below-unknown', ...unknown('below-undocumented') }),
      entry('above', { bytes: 500, rule: 'above-unknown', ...unknown('above-undocumented') }),
    ];
    const ruler = rulerGeometry(entries, 'none', null);
    close(ruler.bars.get('a')!.size, 1);
    expect([...ruler.bars.keys()]).toEqual(['a']);
    const placed = rulerGeometry(
      entries.map((item, index) => (index ? item : { ...item, order: 1 })),
      'documented',
      null,
    );
    expect([...placed.bars.keys()]).toEqual(['a']);
  });

  test('a conditional import has no bar, and the next file starts where the one before it ended', () => {
    const waiting = { code: 'import-approval', state: 'unknown' as const };
    const via = { importedBy: '/w/shop/a', hops: 1 };
    const entries = [
      entry('a', { order: 1, bytes: 1000 }),
      entry('imported', { bytes: 3000, via, conditions: [waiting] }),
      entry('b', { order: 2, bytes: 1000 }),
    ];
    const ruler = rulerGeometry(entries, 'documented', null);
    expect([...ruler.bars.keys()]).toEqual(['a', 'b']);
    close(ruler.bars.get('a')!.size, 0.5);
    close(ruler.bars.get('b')!.at, 0.5);
    const certain = rulerGeometry(
      entries.map((item) =>
        item.id === 'imported'
          ? { ...item, conditions: [{ ...waiting, state: 'met' as const }] }
          : item,
      ),
      'documented',
      null,
    );
    expect([...certain.bars.keys()]).toEqual(['a', 'imported', 'b']);
    close(certain.bars.get('b')!.at, 0.8);
  });

  test('what enters of a file cut by lines is proportional to its bytes', () => {
    const cut = {
      by: 'lines',
      limit: 200,
      scope: 'file',
      keptLines: 200,
      keptBytes: null,
      grade: 'documented',
    } as const;
    expect(enteredBytes(entry('a', { bytes: 3400, lines: 340, cut }))).toEqual({
      entered: 2000,
      cut: 1400,
    });
    expect(enteredBytes(entry('a', { bytes: 3400, lines: 340 }))).toEqual({
      entered: 3400,
      cut: 0,
    });
  });
});

test.describe('paths', () => {
  const root = '/w/shop';
  const home = '/h/u';
  test('inside the opened root they are relative to it', () => {
    expect(shownPath('/w/shop/api/CLAUDE.md', root, home)).toBe('api/CLAUDE.md');
    expect(shownPath('/w/shop', root, home)).toBe('shop');
  });
  test('inside the home folder they start with ~', () => {
    expect(shownPath('/h/u/.claude/CLAUDE.md', root, home)).toBe('~/.claude/CLAUDE.md');
    expect(shownPath('/h/u', root, home)).toBe('~');
  });
  test('the opened root wins over the home folder that holds it', () => {
    expect(shownPath('/h/u/work/shop/x.md', '/h/u/work/shop', home)).toBe('x.md');
  });
  test('anything else stays whole, and a sibling that shares a prefix is not inside', () => {
    expect(shownPath('/w/CLAUDE.md', root, home)).toBe('/w/CLAUDE.md');
    expect(shownPath('/w/shop2/x.md', root, home)).toBe('/w/shop2/x.md');
    expect(shownPath('/h/user2/x.md', root, home)).toBe('/h/user2/x.md');
  });
});

test.describe('default harness', () => {
  const list = [
    { id: 'claude-code' as const, detected: ['/w/other'] },
    { id: 'codex' as const, detected: ['/w/shop'] },
    { id: 'cursor' as const, detected: ['/w/shop'] },
  ];
  test('the first detected at the root, in the order of the tabs', () => {
    expect(defaultHarness(list, '/w/shop')).toBe('codex');
  });
  test('Claude Code when nothing is detected there, or there is no list', () => {
    expect(defaultHarness(list, '/w/none')).toBe('claude-code');
    expect(defaultHarness(undefined, '/w/shop')).toBe('claude-code');
  });
});

test.describe('phrases', () => {
  test('the reason a file does not enter', () => {
    expect(
      reasonText(
        entry('a', { reason: 'masked', maskedBy: '/w/shop/AGENTS.override.md' }),
        (p) => p.split('/').at(-1)!,
      ),
    ).toBe('masked by AGENTS.override.md');
    expect(
      reasonText(
        entry('web', {
          path: '/w/shop/web/AGENTS.md',
          reason: 'masked',
          maskedBy: '/w/shop/web/AGENTS.override.md',
        }),
        (p) => p.replace('/w/shop/', ''),
      ),
    ).toBe('masked by AGENTS.override.md');
    expect(
      reasonText(
        entry('web', { path: '/w/shop/web/AGENTS.md', reason: 'masked', maskedBy: '/w/AGENTS.md' }),
        (p) => p.replace('/w/', '~/w/'),
      ),
    ).toBe('masked by ~/w/AGENTS.md');
    expect(
      reasonText(
        entry('a', { reason: 'claude-memory-present', maskedBy: '/w/shop/CLAUDE.md' }),
        (p) => p.split('/').at(-1)!,
      ),
    ).toBe('the CLAUDE.md in shop takes precedence');
    expect(reasonText(entry('a', { reason: 'claude-memory-present' }))).toBe(
      'a CLAUDE.md takes precedence',
    );
    expect(reasonText(entry('a', { reason: 'no-trigger', kind: 'memory' }))).toBe(
      'not cited in MEMORY.md',
    );
    expect(
      reasonText(entry('a', { reason: 'budget' }), undefined, {
        by: 'bytes',
        limit: 32768,
        measured: true,
      }),
    ).toBe('after the ceiling');
    expect(reasonText(entry('a', { reason: 'budget' }))).toBe('over the size limit');
    expect(reasonText(entry('a', { reason: 'below-cwd' }))).toBe('below the opened folder');
    expect(reasonText(entry('a', { reason: 'no-trigger' }))).toBe('no trigger');
    expect(reasonText(entry('a'))).toBe('');
  });
  test('the trigger of a file', () => {
    expect(triggerText({ kind: 'paths', patterns: ['src/**', 'lib/**'], base: '/w/shop' })).toBe(
      'paths: src/**, lib/**',
    );
    expect(triggerText({ kind: 'globs', patterns: ['*.ts'], base: '/w/shop' })).toBe('globs: *.ts');
    expect(triggerText({ kind: 'folder-read', folder: '/w/shop/api' }, () => 'api')).toBe(
      'when api is read',
    );
    expect(triggerText({ kind: 'model-decision' })).toBe('chosen by the model');
    expect(triggerText({ kind: 'invoke' })).toBe('when invoked');
    expect(triggerText({ kind: 'listed', by: 'MEMORY.md' })).toBe('cited in MEMORY.md');
  });
  test('the cut of a file and the lines that do not enter', () => {
    const cut = {
      by: 'lines',
      limit: 200,
      scope: 'file',
      keptLines: 200,
      keptBytes: null,
      grade: 'documented',
    } as const;
    expect(cutText(cut, 340)).toBe('200 of 340 lines enter');
    expect(cutLines(entry('a', { lines: 340, cut }))).toEqual({ from: 201, to: 340 });
    expect(cutLines(entry('a', { lines: 150, cut: { ...cut, keptLines: 150 } }))).toBeNull();
    expect(cutLines(entry('a', { lines: 340 }))).toBeNull();
    expect(cutText({ ...cut, by: 'bytes', limit: 500, keptLines: null }, null)).toBe(
      'cut at 500 bytes',
    );
    expect(cutAwayText(entry('a', { lines: 340, cut }))).toBe('lines 201 to 340');
    const chain = {
      by: 'bytes',
      limit: 32768,
      scope: 'chain',
      keptLines: null,
      keptBytes: 6,
      grade: 'documented',
    } as const;
    expect(cutText(chain, null)).toBe('cut at the ceiling');
    expect(cutAwayText(entry('a', { bytes: 2054, cut: chain }))).toBe('2 KB after the ceiling');
    expect(cutLines(entry('a', { cut: chain }), 'ab\ncé\nd\ne')).toEqual({ from: 3, to: 4 });
    expect(cutLines(entry('a', { cut: { ...chain, keptBytes: 3 } }), 'ab\ncé\nd\ne')).toEqual({
      from: 2,
      to: 4,
    });
  });
  test('lines are counted as an editor does', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\nb\n')).toBe(2);
    expect(countLines('\n')).toBe(1);
    const cut = { by: 'lines', limit: 2, scope: 'file', keptLines: 2, keptBytes: null } as const;
    expect(cutLines(entry('a', { cut: cut as never }), 'a\nb\n')).toBeNull();
    expect(cutLines(entry('a', { cut: cut as never }), 'a\nb\nc\n')).toEqual({ from: 3, to: 3 });
    expect(cutLines(entry('a', { cut: cut as never }), '')).toBeNull();
    const bytes = { ...cut, by: 'bytes', keptLines: null, keptBytes: 100 } as const;
    expect(cutLines(entry('a', { cut: bytes as never }), 'a\nb\n')).toBeNull();
  });
  test('the new reasons of what does not enter', () => {
    for (const [reason, text] of [
      ['not-start-folder', 'only valid in the opened folder'],
      ['cited-past-cut', 'cited in MEMORY.md only past the cut'],
      ['no-name', 'no name'],
      ['above-repository', 'above the repository root'],
    ] as const)
      expect(reasonText(entry('a', { reason }))).toBe(text);
    expect(
      reasonText(
        entry('a', { reason: 'import-elsewhere', pointsTo: '/w/shop/docs/docs/naming.md' }),
        (p) => p.replace('/w/shop/', ''),
      ),
    ).toBe('the import points to docs/docs/naming.md');
  });
  test('a project marked untrusted and one with no decision read apart, as reason and as fact', () => {
    expect(reasonText(entry('a', { reason: 'untrusted' }))).toBe('project marked untrusted');
    expect(reasonText(entry('a', { reason: 'undecided' }))).toBe('no decision on trust');
    expect(factsText({ trust: 'untrusted' })).toEqual(['project marked untrusted']);
    expect(factsText({ trust: 'undecided' })).toEqual(['no decision on trust']);
    expect(factsText({ trust: 'trusted' })).toEqual(['project trusted']);
  });
  test('every reason the server sends has its phrase, and no two read the same', () => {
    const phrases = CONTEXT_REASONS.map((reason) =>
      reasonText(
        entry('a', { reason, maskedBy: '/w/shop/AGENTS.md', pointsTo: '/w/shop/a/a.md' }),
        undefined,
        {
          by: 'bytes',
          limit: 32768,
          measured: true,
        },
      ),
    );
    for (const [index, phrase] of phrases.entries())
      expect(phrase, CONTEXT_REASONS[index]).not.toBe('');
    expect(new Set(phrases).size).toBe(phrases.length);
    expect(reasonText(entry('a', { reason: 'below-cwd' }))).toBe('below the opened folder');
  });
  test('the row of a memory topic says where it stands in the index: in it, outside it, or in it past the cut', () => {
    const topic = (extra: Partial<ContextEntry>) =>
      entry('a', { load: 'demand', kind: 'memory', trigger: { kind: 'model-decision' }, ...extra });
    const rows = [
      topic({ trigger: { kind: 'listed', by: '/m/MEMORY.md' } }),
      topic({ reason: 'no-trigger' }),
      topic({ reason: 'cited-past-cut' }),
    ];
    expect(rows.map((row) => demandText(row))).toEqual([
      'in the index',
      'outside the index',
      'in the index, past the cut',
    ]);
    expect(
      demandText(
        entry('b', {
          load: 'demand',
          kind: 'rule',
          trigger: { kind: 'paths', patterns: ['a/**'], base: '/w' },
        }),
      ),
    ).toBe('paths: a/**');
  });
  test('a hook reads as event, matcher and its command, else its program; a long command ends in an ellipsis', () => {
    expect(hookText({ event: 'PreToolUse', matcher: 'Bash', program: 'node' })).toBe(
      'PreToolUse · Bash · node',
    );
    expect(
      hookText({
        event: 'SessionStart',
        matcher: '',
        program: 'bash',
        command: 'bash scripts/ctx.sh',
      }),
    ).toBe('SessionStart · bash scripts/ctx.sh');
    const long = commandText({ program: 'node', command: `node ${'x'.repeat(200)}` });
    expect(long).toHaveLength(80);
    expect(long.endsWith('…')).toBe(true);
    const hook = entry('hook', {
      bytes: null,
      kind: 'hooks',
      rule: 'session-start-hook',
      hook: { event: 'SessionStart', matcher: '', program: 'bash', command: 'bash scripts/ctx.sh' },
    });
    const ruler = rulerGeometry([entry('a', { order: 1, bytes: 100 }), hook], 'documented', null);
    expect([...ruler.bars.keys()]).toEqual(['a', 'hook']);
    const mark = ruler.bars.get('hook')!;
    expect(mark.open).toBe(true);
    close(ruler.bars.get('a')!.size, 100 / 107);
    close(mark.at, 100 / 107);
    close(mark.size, 7 / 107);
    expect(rulerGeometry([entry('a', { bytes: 100 }), hook], 'none', null).bars.has('hook')).toBe(
      false,
    );
  });
  test('outside the view, the tabs whose table names a file, in the order of the tabs', () => {
    const model = {
      stats: {
        conventions: {
          enabled: true,
          covers: { '/w/AGENTS.md': ['claude-code', 'codex', 'agents-md'] },
        },
      },
    } as unknown as Model;
    expect(conventionsText(model, '/w/AGENTS.md')).toBe(
      'Conventions: Claude Code, Codex, AGENTS.md',
    );
    expect(conventionsText(model, '/w/notes.md')).toBeUndefined();
    expect(conventionsText(undefined, '/w/AGENTS.md')).toBeUndefined();
  });
  test('two values of a fact read as a list', () => {
    expect(factsText({ instructionFiles: ['AGENTS.md', 'CLAUDE.md'] })).toEqual([
      'instructionFiles: AGENTS.md, CLAUDE.md',
    ]);
  });
  test('what a configuration file declares: trust, hooks, then its MCP servers once each, then the other keys', () => {
    expect(
      configLines({
        trust: 'trusted',
        hooks: [{ event: 'Stop', matcher: '', program: 'notify-send' }],
        hooksCut: true,
        mcpServers: ['github', 'postgres', 'sentry', 'db', 'docs'],
        mcpRejected: ['postgres'],
        mcpOff: ['db'],
        mcpPending: ['docs'],
        mcpApprovedIfTrusted: ['sentry', 'docs'],
        outputStyle: 'concise',
        permissions: { allow: 3, deny: 1 },
      }),
    ).toEqual([
      { kind: 'note', text: 'project trusted' },
      { kind: 'hook', hook: { event: 'Stop', matcher: '', program: 'notify-send' } },
      { kind: 'note', text: 'more hooks, not listed' },
      {
        kind: 'mcp',
        servers: [
          { name: 'github' },
          { name: 'postgres', state: 'rejected' },
          { name: 'sentry', state: 'if-trusted' },
          { name: 'db', state: 'off' },
          { name: 'docs', state: 'pending' },
        ],
      },
      { kind: 'key', text: 'outputStyle: concise' },
      { kind: 'key', text: 'permissions: allow 3, deny 1' },
    ]);
    expect(configLines(undefined)).toEqual([]);
    expect(factsText({ hooks: [], hooksCut: true, mcpServers: ['db'] })).toEqual([]);
  });
  test('does not enter: the files of other conventions by convention, with the reason once; the others by reason', () => {
    const never = (id: string, extra: Partial<ContextEntry>) =>
      entry(id, { load: 'never', path: `/w/shop/${id}`, ...extra });
    const groups = neverGroups(
      [
        never('CLAUDE.md', { reason: 'never-read' }),
        never('.cursor/rules/a.mdc', { reason: 'never-read' }),
        never('api/AGENTS.md', { reason: 'below-cwd' }),
        never('.cursor/rules/b.mdc', { reason: 'never-read' }),
        never('MEMORY.md#cut', { reason: 'cut' }),
        never('web/CLAUDE.md', { reason: 'never-read' }),
        never('.cursor/rules/c.mdc', { reason: 'never-read' }),
        never('web/AGENTS.md', { reason: 'below-cwd' }),
        never('notes.txt', {}),
      ],
      (p) => p.replace('/w/shop/', ''),
    );
    expect(
      groups.map((group) =>
        'conventions' in group
          ? [group.reason, group.conventions.map((item) => `${item.name} · ${item.paths.length}`)]
          : [group.reason, group.entries.map((item) => item.id)],
      ),
    ).toEqual([
      ['not read automatically', ['.cursor/rules · 3', 'CLAUDE.md · 2']],
      ['below the opened folder', ['api/AGENTS.md', 'web/AGENTS.md']],
      ['not read automatically', ['notes.txt']],
    ]);
  });
  test('a conditional row: what it depends on, one per line, the server sentence else its code', () => {
    const row = entry('a', {
      conditions: [
        { code: 'met', state: 'met' },
        { code: 'import-approval', state: 'unknown' },
        { code: 'above-undocumented', state: 'unknown', message: 'Not documented.' },
        { code: 'again', state: 'unknown', message: 'Not documented.' },
      ],
    });
    expect(conditionTip(row)).toBe('import-approval\nNot documented.');
    expect(conditionTip(entry('b', { conditions: [{ code: 'x', state: 'unmet' }] }))).toBe('');
  });
  test('what is not known apart from the rows hangs on the folder', () => {
    const session = {
      start: [entry('a')],
      description: [],
      demand: [],
      config: [],
      never: [],
      unknown: [
        { code: 'shown', message: 'On a row.', paths: ['/w/shop/a'] },
        { code: 'folder', message: 'No path.' },
        { code: 'elsewhere', message: 'Off the rows.', paths: ['/w/other'] },
      ],
    } as unknown as SessionContext;
    expect(folderNotices(session).map((notice) => notice.code)).toEqual(['folder', 'elsewhere']);
  });
  test('the kind of a row only where the path does not say it', () => {
    const file = (kind: string) => ({ kind }) as unknown as ContextEntry;
    expect(rowKind(file('skill'), '.claude/skills/deploy/SKILL.md')).toBe('');
    expect(rowKind(file('agent'), '~/.claude/agents/explainer.md')).toBe('');
    expect(rowKind(file('command'), '.claude/commands/release.md')).toBe('');
    expect(rowKind(file('rule'), '.cursor/rules/react.mdc')).toBe('');
    expect(rowKind(file('rule'), '.agent/rules/style.md')).toBe('');
    expect(rowKind(file('memory'), '~/.claude/projects/…/memory/debug.md')).toBe('');
    expect(rowKind(file('workflow'), '.agent/workflows/release.md')).toBe('');
    expect(rowKind(file('output-style'), '.claude/output-styles/terse.md')).toBe('');
    expect(rowKind(file('instructions'), 'web/CLAUDE.md')).toBe('instructions');
    expect(rowKind(file('memory'), '.claude/agent-memory/reviewer/MEMORY.md')).toBe('memory');
    expect(rowKind(file('rule'), 'rules')).toBe('rule');
  });
  test('a memory folder is shown without its slug', () => {
    const memory = ['/h/u/.claude/projects/-w-shop/memory'];
    expect(
      shownPath('/h/u/.claude/projects/-w-shop/memory/MEMORY.md', '/w/shop', '/h/u', memory),
    ).toBe('~/.claude/projects/…/memory/MEMORY.md');
  });
});
