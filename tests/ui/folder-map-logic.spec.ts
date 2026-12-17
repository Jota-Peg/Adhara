import { expect, test } from '@playwright/test';
import {
  ARROW_HEAD,
  FOLDER_MAP_LIMIT,
  GRID_ROWS,
  folderArrowFocus,
  folderBoundary,
  folderFocus,
  folderLayers,
  folderLayout,
  folderSums,
  hasFolderCard,
  inboundBoxHeight,
  loosePlace,
  NARROW,
  WIDE,
} from '../../src/folderMap';
import type { CardPlace, FolderArrow, FolderLayout } from '../../src/folderMap';
import type { FileNode, Model, Relation } from '../../src/types';
import { randomCase, stressCases } from './folder-map-cases';
import type { FolderCase } from './folder-map-cases';

const node = (path: string, kind = 'file', status = 'resolved', root = '/r'): FileNode => ({
  id: path,
  path,
  name: path.split('/').at(-1)!,
  relative: path,
  kind,
  status,
  root,
  roots: [root],
  analysis: kind === 'file' || kind === 'entry' ? 'parsed' : undefined,
});
let line = 0;
const edge = (source: string, target: string, kind = 'markdown'): Relation => ({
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
});
const model = (nodes: FileNode[], edges: Relation[], roots = ['/r']): Model =>
  ({
    nodes,
    edges,
    roots: roots.map((path) => ({
      path,
      name: path.split('/').at(-1)!,
      parent: null,
      level: 0,
      entries: [],
    })),
    savedCases: [],
    objects: [],
    issues: [],
    signals: [],
    scope: { source: null, patterns: [] },
    notes: {},
    expected: {},
    restoreErrors: [],
    delta: null,
    stats: { files: nodes.length, parsed: nodes.length, edges: edges.length } as Model['stats'],
    policy: { excluded: [], maxNodes: 20000, maxFileBytes: 1, maxTextBytes: 1, ai: false },
  }) as unknown as Model;

function fixture() {
  const nodes = [
    node('/r', 'directory'),
    node('/r/AGENTS.md', 'entry'),
    node('/r/docs', 'directory'),
    node('/r/docs/a.md'),
    node('/r/docs/b.md'),
    node('/r/docs/sub', 'directory'),
    node('/r/docs/sub/c.md'),
    node('/r/notes.md'),
    node('/r/lonely', 'directory'),
    node('/r/lonely/x.md'),
    { ...node('/r/img.png'), analysis: undefined },
    node('/r/missing.md', 'unresolved', 'missing'),
    node('/other', 'directory', 'resolved', '/other'),
    node('/other/x.md', 'file', 'resolved', '/other'),
    node('/outside/y.md', 'unresolved', 'external', null as unknown as string),
  ];
  const edges = [
    edge('/r/AGENTS.md', '/r/docs/a.md'),
    edge('/r/AGENTS.md', '/r/docs/sub/c.md'),
    edge('/r/AGENTS.md', '/r/notes.md'),
    edge('/r/AGENTS.md', '/r/notes.md'),
    edge('/r/docs/a.md', '/r/docs/b.md'),
    edge('/r/docs/b.md', '/r/notes.md'),
    edge('/r/notes.md', '/r/notes.md'),
    edge('/r/AGENTS.md', '/r'),
    edge('/r/AGENTS.md', '/r/missing.md'),
    edge('/r/docs/a.md', '/other/x.md'),
    edge('/r/lonely/x.md', '/r/lonely'),
    edge('/r/AGENTS.md', '/r/docs/sub/c.md', 'scope'),
    edge('/outside/y.md', '/r/AGENTS.md'),
  ];
  return model(nodes, edges, ['/r', '/other']);
}

test('folder map sums: items, summed arrows, internal and outside references add up to every written one', () => {
  const sums = folderSums(fixture(), '/r');
  expect(sums.items.map((item) => item.id)).toEqual([
    '/r/docs',
    '/r/lonely',
    '/r/AGENTS.md',
    '/r/img.png',
    '/r/notes.md',
  ]);
  const item = (id: string) => sums.items.find((entry) => entry.id === id)!;
  expect(item('/r/docs')).toMatchObject({ files: 3, internal: 1, incoming: 2, outgoing: 1 });
  expect(item('/r/lonely')).toMatchObject({ files: 1, internal: 1, incoming: 0, outgoing: 0 });
  expect(item('/r/notes.md')).toMatchObject({ internal: 1, selfReferences: 1, incoming: 3 });
  expect(item('/r/AGENTS.md')).toMatchObject({ outgoing: 4, internal: 0 });
  expect(sums.arrows.map((a) => [a.source, a.target, a.relations.length])).toEqual([
    ['/r/docs', '/r/notes.md', 1],
    ['/r/AGENTS.md', '/r/docs', 2],
    ['/r/AGENTS.md', '/r/notes.md', 2],
  ]);
  expect(
    sums.outside.map((g) => [g.kind, g.relations.length, g.targets.map((t) => t.label), g.sources]),
  ).toEqual([
    ['self', 1, [], ['/r/AGENTS.md']],
    ['other-project', 1, ['other/x.md'], ['/r/docs']],
    ['missing', 1, ['r/missing.md'], ['/r/AGENTS.md']],
  ]);
  expect(sums.totals).toEqual({
    written: 11,
    between: 5,
    outside: 3,
    internal: 3,
    selfReferences: 1,
    inbound: 0,
  });
  const toDocs = sums.arrows.find((a) => a.target === '/r/docs')!;
  expect(toDocs.relations.map((relation) => relation.kind)).toEqual(['markdown', 'markdown']);
  expect(toDocs).not.toHaveProperty('conventions');
});

test('folder map sums: a subfolder sends its parent and its project to the outside box, with the paths of the list of an arrow', () => {
  const sums = folderSums(
    (() => {
      const m = fixture();
      m.edges.push(edge('/r/docs/b.md', '/r/AGENTS.md'), edge('/r/docs/b.md', '/r/docs'));
      return m;
    })(),
    '/r/docs',
  );
  expect(sums.items.map((item) => item.id)).toEqual([
    '/r/docs/sub',
    '/r/docs/a.md',
    '/r/docs/b.md',
  ]);
  expect(sums.outside.map((g) => [g.kind, g.targets.map((t) => t.label)])).toEqual([
    ['self', []],
    ['project', ['r/AGENTS.md', 'r/notes.md']],
    ['other-project', ['other/x.md']],
  ]);
  const alone = fixture();
  alone.roots = alone.roots.slice(0, 1);
  alone.edges.push(edge('/r/docs/b.md', '/r/AGENTS.md'));
  expect(
    folderSums(alone, '/r/docs')
      .outside.filter((g) => g.kind === 'project')
      .map((g) => g.targets.map((t) => t.label)),
  ).toEqual([['AGENTS.md', 'notes.md']]);
});

test('folder map sums: kept per reading, computed again only for another reading', () => {
  const m = fixture();
  expect(folderSums(m, '/r')).toBe(folderSums(m, '/r'));
  expect(folderLayout(m, '/r')).toBe(folderLayout(m, '/r'));
  expect(folderSums(fixture(), '/r')).not.toBe(folderSums(m, '/r'));
});

test('folder map columns: instructions first, what they reference next, cycles share a column, nothing goes left', () => {
  const layers = (ids: string[], arrows: [string, string][], entries: string[] = []) =>
    Object.fromEntries(
      folderLayers(
        ids,
        arrows.map(([source, target]) => ({ source, target })),
        new Set(entries),
      ),
    );
  expect(
    layers(
      ['E', 'A', 'B', 'C'],
      [
        ['E', 'A'],
        ['A', 'B'],
        ['B', 'A'],
        ['B', 'C'],
      ],
      ['E'],
    ),
  ).toEqual({
    E: 0,
    A: 1,
    B: 1,
    C: 2,
  });
  expect(
    layers(
      ['E', 'X', 'Y'],
      [
        ['E', 'X'],
        ['X', 'E'],
        ['E', 'Y'],
      ],
      ['E'],
    ),
  ).toEqual({ E: 0, X: 0, Y: 1 });
  expect(
    layers(
      ['S', 'A', 'P', 'Q'],
      [
        ['S', 'A'],
        ['P', 'Q'],
        ['Q', 'P'],
      ],
    ),
  ).toEqual({
    S: 0,
    A: 1,
    P: 0,
    Q: 0,
  });
  expect(
    layers(
      ['E', 'Y', 'W', 'Z'],
      [
        ['E', 'Y'],
        ['Y', 'W'],
        ['W', 'Z'],
        ['E', 'Z'],
      ],
      ['E'],
    ),
  ).toEqual({
    E: 0,
    Y: 1,
    W: 2,
    Z: 2,
  });
  expect(
    layers(
      ['E', 'R', 'A'],
      [
        ['R', 'E'],
        ['E', 'A'],
      ],
      ['E'],
    ),
  ).toEqual({ E: 0, R: 0, A: 1 });
});

test('folder map over the card limit: the items with the most references stay, and a column is only its place', () => {
  const layoutOf = (
    files: string[],
    arrows: [string, string][],
    { entry = '', limit = FOLDER_MAP_LIMIT }: { entry?: string; limit?: number } = {},
  ) => {
    const nodes = [
      node('/t', 'directory'),
      ...files.map((id) => node(`/t/${id}.md`, id === entry ? 'entry' : 'file')),
    ];
    const layout = folderLayout(
      model(
        nodes,
        arrows.map(([a, b]) => edge(`/t/${a}.md`, `/t/${b}.md`)),
        ['/t'],
      ),
      '/t',
      WIDE,
      limit,
    );
    return { layout, shown: layout.shown.map((id) => id.slice(3, -3)).sort() };
  };
  const omitted = (extra: [string, string][], files: string[]) =>
    layoutOf(['X', 'Y1', 'Y2', 'Y3', ...files], [['Y1', 'X'], ['Y2', 'X'], ['Y3', 'X'], ...extra], {
      limit: 3,
    });
  expect(
    omitted(
      [
        ['P', 'Q'],
        ['P', 'Q'],
        ['Q', 'P'],
        ['Q', 'P'],
      ],
      ['P', 'Q'],
    ).shown,
  ).toEqual(['P', 'Q', 'X']);
  expect(
    omitted(
      [
        ['S', 'T'],
        ['S', 'T'],
      ],
      ['S', 'T'],
    ).shown,
  ).toEqual(['S', 'T', 'X']);
  const withEntry = layoutOf(
    ['E', 'A', 'X', 'Y1', 'Y2', 'Y3'],
    [
      ['E', 'A'],
      ['E', 'A'],
      ['Y1', 'X'],
      ['Y2', 'X'],
      ['Y3', 'X'],
    ],
    { entry: 'E', limit: 3 },
  );
  expect(withEntry.shown).toEqual(['A', 'E', 'X']);
  expect(withEntry.layout.omitted).toHaveLength(3);
  for (const column of withEntry.layout.columns)
    expect(Object.keys(column).sort()).toEqual(['column', 'x']);
  expect(withEntry.layout).not.toHaveProperty('others');
});

function samples(d: string, step = 2) {
  const tokens = d.match(/[MCLQ]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!;
  const points: { x: number; y: number }[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < tokens.length; ) {
    const command = tokens[i++];
    const read = () => [Number(tokens[i++]), Number(tokens[i++])];
    if (command === 'M') {
      [x, y] = read();
      points.push({ x, y });
    } else if (command === 'L') {
      const [x2, y2] = read();
      const n = Math.max(1, Math.ceil(Math.hypot(x2 - x, y2 - y) / step));
      for (let k = 1; k <= n; k++)
        points.push({ x: x + ((x2 - x) * k) / n, y: y + ((y2 - y) * k) / n });
      [x, y] = [x2, y2];
    } else if (command === 'Q') {
      const [x1, y1] = read(),
        [x2, y2] = read();
      for (let k = 1; k <= 8; k++) {
        const t = k / 8,
          u = 1 - t;
        points.push({
          x: u * u * x + 2 * u * t * x1 + t * t * x2,
          y: u * u * y + 2 * u * t * y1 + t * t * y2,
        });
      }
      [x, y] = [x2, y2];
    } else {
      const [x1, y1] = read(),
        [x2, y2] = read(),
        [x3, y3] = read();
      for (let k = 1; k <= 80; k++) {
        const t = k / 80,
          u = 1 - t;
        points.push({
          x: u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
          y: u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
        });
      }
      [x, y] = [x3, y3];
    }
  }
  return points;
}

function checkRoutes(layout: FolderLayout) {
  for (const place of layout.blocks ? (['right', 'below'] as const) : [null])
    checkPlace(layout, place);
}
function checkPlace(layout: FolderLayout, place: 'right' | 'below' | null) {
  const { cardWidth } = layout.geometry;
  const column = new Map(layout.cards.map((card) => [card.id, card.column]));
  const problems: string[] = [];
  const block = place ? layout.blocks![place] : null;
  const boxes = [
    ...[...layout.cards, ...(block?.cards ?? [])].map((card) => ({
      id: card.id,
      x: card.x,
      y: card.y,
      w: cardWidth,
      h: card.height,
    })),
    ...(
      [
        ['outside', layout.outsideBox],
        ['inbound', layout.inboundBox],
      ] as const
    ).flatMap(([id, box]) => (box ? [{ id, ...box, w: box.width, h: box.height }] : [])),
  ];
  const drawn = (x: number, y: number) =>
    !block || (place === 'right' ? x < block.rule.x : y < block.rule.y);
  const ofBlock = new Set(block?.cards.map((card) => card.id));
  for (const box of boxes)
    if (ofBlock.has(box.id) ? drawn(box.x, box.y) : !drawn(box.x + box.w, box.y + box.h))
      problems.push(`${box.id} on the wrong side of the line`);
  for (const route of layout.routes) {
    if (column.get(route.arrow.target)! < column.get(route.arrow.source)!)
      problems.push(`${route.arrow.id} goes left`);
    const points = samples(route.d);
    if (points.some((point) => !drawn(point.x, point.y)))
      problems.push(`${route.arrow.id} past the line`);
    for (const box of boxes) {
      if (box.id === route.arrow.source || box.id === route.arrow.target) continue;
      if (
        points.some(
          (point) =>
            point.x > box.x + 0.5 &&
            point.x < box.x + box.w - 0.5 &&
            point.y > box.y + 0.5 &&
            point.y < box.y + box.h - 0.5,
        )
      )
        problems.push(`${route.arrow.id} crosses ${box.id}`);
    }
  }
  for (let a = 0; a < boxes.length; a++)
    for (let b = a + 1; b < boxes.length; b++)
      if (
        !(
          boxes[a].x + boxes[a].w <= boxes[b].x ||
          boxes[b].x + boxes[b].w <= boxes[a].x ||
          boxes[a].y + boxes[a].h <= boxes[b].y ||
          boxes[b].y + boxes[b].h <= boxes[a].y
        )
      )
        problems.push(`${boxes[a].id} overlaps ${boxes[b].id}`);
  expect(problems).toEqual([]);
}

test('folder map layout: arrows to the next column, across a column, inside a column and in a cycle never cross a card', () => {
  const ids = ['E', 'Y', 'W', 'Z', 'A', 'B', 'K', 'L', 'M'];
  const nodes = [
    node('/f', 'directory'),
    ...ids.map((id) => node(`/f/${id}.md`, id === 'E' ? 'entry' : 'file')),
  ];
  const p = (id: string) => `/f/${id}.md`;
  const edges = [
    ['E', 'Y'],
    ['Y', 'W'],
    ['W', 'Z'],
    ['E', 'Z'],
    ['E', 'A'],
    ['A', 'B'],
    ['B', 'A'],
    ['E', 'K'],
    ['E', 'L'],
    ['K', 'L'],
    ['E', 'M'],
    ['M', 'E'],
  ].map(([a, b]) => edge(p(a), p(b)));
  edges.push(edge(p('E'), '/f/gone.md'));
  nodes.push(node('/f/gone.md', 'unresolved', 'missing', '/f'));
  const m = model(nodes, edges, ['/f']);
  for (const geometry of [WIDE, NARROW]) {
    const layout = folderLayout(m, '/f', geometry);
    const columnOf = Object.fromEntries(
      layout.cards.map((card) => [card.id.slice(3, -3), card.column]),
    );
    expect(columnOf).toEqual({ E: 0, M: 0, Y: 1, A: 1, B: 1, K: 1, L: 1, W: 2, Z: 2 });
    expect(
      layout.routes.find((r) => r.arrow.source === p('E') && r.arrow.target === p('Z'))!.shape,
    ).toBe('skip');
    expect(layout.routes.find((r) => r.arrow.source === p('A'))!.shape).toBe('same');
    expect(layout.routes.find((r) => r.arrow.source === p('M'))!.shape).toBe('same');
    const ab = layout.routes.find((r) => r.arrow.source === p('A'))!;
    const ba = layout.routes.find((r) => r.arrow.source === p('B'))!;
    expect(ab.d).not.toBe(ba.d);
    expect(space(layout).along).toBe(0);
    expect(ab.label).toBeNull();
    expect(layout.outsideBox).not.toBeNull();
    expect(layout.columns.map((c) => c.column)).toEqual([0, 1, 2]);
    checkRoutes(layout);
  }
});

function space(
  layout: FolderLayout,
  routes = layout.routes,
  numbers = restNumbers(routes),
  shared = new Set<string>(),
) {
  type Box = { id: string; left: number; top: number; right: number; bottom: number };
  const meet = (a: Box, b: Box) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;
  const cards: Box[] = layout.cards.map((card) => ({
    id: card.id,
    left: card.x,
    top: card.y,
    right: card.x + layout.geometry.cardWidth,
    bottom: card.y + card.height,
  }));
  for (const [id, box] of [
    ['outside', layout.outsideBox],
    ['inbound', layout.inboundBox],
  ] as const)
    if (box)
      cards.push({
        id,
        left: box.x,
        top: box.y,
        right: box.x + box.width,
        bottom: box.y + box.height,
      });
  const lines = routes.map((route) => ({ id: route.arrow.id, points: samples(route.d, 1.5) }));
  let numberNumber = 0,
    numberCard = 0,
    cardCard = 0,
    farthest = 0,
    foreign = 0;
  for (let a = 0; a < numbers.length; a++)
    for (let b = a + 1; b < numbers.length; b++) if (meet(numbers[a], numbers[b])) numberNumber++;
  for (const number of numbers) {
    numberCard += cards.filter((card) => meet(number, card)).length;
    let nearest = Infinity,
      crossed = false;
    for (const line of lines)
      for (const p of line.points) {
        const distance = Math.hypot(
          Math.max(number.left - p.x, 0, p.x - number.right),
          Math.max(number.top - p.y, 0, p.y - number.bottom),
        );
        if (line.id === number.id) nearest = Math.min(nearest, distance);
        else if (distance === 0 && p.x > number.left + 1 && p.x < number.right - 1)
          crossed ||= p.y > number.top + 1 && p.y < number.bottom - 1;
      }
    farthest = Math.max(farthest, nearest);
    if (crossed) foreign++;
  }
  for (let a = 0; a < cards.length; a++)
    for (let b = a + 1; b < cards.length; b++) if (meet(cards[a], cards[b])) cardCard++;
  const NEAR = 3;
  const grid = new Map<string, { x: number; y: number; line: number; angle: number }[]>();
  const angles = lines.map((line) =>
    line.points.map((_, k) => {
      const next = line.points[Math.min(k + 1, line.points.length - 1)],
        before = line.points[Math.max(k - 1, 0)];
      return Math.atan2(next.y - before.y, next.x - before.x);
    }),
  );
  lines.forEach((line, index) =>
    line.points.forEach((p, k) => {
      const key = `${Math.floor(p.x / NEAR)},${Math.floor(p.y / NEAR)}`;
      const cell = grid.get(key);
      const entry = { x: p.x, y: p.y, line: index, angle: angles[index][k] };
      if (cell) cell.push(entry);
      else grid.set(key, [entry]);
    }),
  );
  let total = 0,
    near = 0,
    along = 0;
  lines.forEach((line, index) =>
    line.points.forEach((p, k) => {
      total++;
      let isNear = false,
        isAlong = false;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const q of grid.get(
            `${Math.floor(p.x / NEAR) + dx},${Math.floor(p.y / NEAR) + dy}`,
          ) ?? []) {
            if (q.line === index || Math.hypot(q.x - p.x, q.y - p.y) >= NEAR) continue;
            if (shared.has(lines[q.line].id) && shared.has(line.id)) continue;
            isNear = true;
            let turn = Math.abs(q.angle - angles[index][k]) % Math.PI;
            if (turn > Math.PI / 2) turn = Math.PI - turn;
            if (turn < Math.PI / 6) isAlong = true;
          }
      if (isNear) near++;
      if (isAlong) along++;
    }),
  );
  return {
    numberNumber,
    numberCard,
    cardCard,
    farthest,
    foreign,
    near: total ? near / total : 0,
    along: total ? along / total : 0,
  };
}
type NumberAt = { id: string; left: number; top: number; right: number; bottom: number };
const boxOf = (
  id: string,
  box: NonNullable<FolderLayout['routes'][number]['label']>,
): NumberAt => ({
  id,
  left: box.x - box.width / 2,
  top: box.y - box.height / 2,
  right: box.x + box.width / 2,
  bottom: box.y + box.height / 2,
});

const restNumbers = (routes: FolderLayout['routes']) =>
  routes.flatMap((route) =>
    route.label && !route.label.quiet ? [boxOf(route.arrow.id, route.label)] : [],
  );
const focusNumbers = (routes: FolderLayout['routes']) =>
  routes.flatMap((route) => (route.label ? [boxOf(route.arrow.id, route.label)] : []));

function focusRoom(layout: FolderLayout, card: string) {
  const lit = folderFocus(layout, card);
  const numbers = focusNumbers(lit);
  const waiting = new Set(lit.filter((route) => route.waits).map((route) => route.arrow.id));
  const own = space(layout, lit, numbers, waiting);
  return {
    lit,
    numbers,
    numberNumber: own.numberNumber,
    numberCard: own.numberCard,
    foreign: own.foreign,
    farthest: own.farthest,
    along: own.along,
  };
}

function ends(layout: FolderLayout, routes = layout.routes) {
  const card = new Map(layout.cards.map((c) => [c.id, c]));
  const width = layout.geometry.cardWidth;
  const onEdge = (p: { x: number; y: number }, id: string) => {
    const c = card.get(id);
    if (!c) return '';
    if (p.y < c.y - 0.01 || p.y > c.y + c.height + 0.01) return '';
    return Math.abs(p.x - c.x) < 0.6 ? 'left' : Math.abs(p.x - (c.x + width)) < 0.6 ? 'right' : '';
  };
  const problems: string[] = [];
  for (const route of routes) {
    const points = samples(route.d, 1);
    const start = points[0],
      end = points[points.length - 1];
    let k = points.length - 2;
    while (k > 0 && Math.hypot(end.x - points[k].x, end.y - points[k].y) < 1.5) k--;
    const dx = end.x - points[k].x,
      dy = end.y - points[k].y,
      length = Math.hypot(dx, dy) || 1;
    const tip = {
      x: end.x + (dx / length) * (ARROW_HEAD - 1),
      y: end.y + (dy / length) * (ARROW_HEAD - 1),
    };
    const name = `${route.arrow.source} > ${route.arrow.target}`;
    if (!onEdge(start, route.arrow.source)) problems.push(`${name} does not start on its source`);
    const side = onEdge(tip, route.arrow.target);
    if (!side) problems.push(`${name} does not end on its target`);
    else if (side === 'left' ? dx <= 0 : dx >= 0) problems.push(`${name} points out of its target`);
  }
  return problems;
}

function summed(
  items: string[],
  arrows: [string, string, number][],
  entry: string | string[] = '',
) {
  const entries = new Set([entry].flat());
  const file = (name: string) => (name.includes('.') ? `/s/${name}` : `/s/${name}/index.md`);
  const nodes = [
    node('/s', 'directory', 'resolved', '/s'),
    ...items.flatMap((name) =>
      name.includes('.')
        ? [node(file(name), entries.has(name) ? 'entry' : 'file', 'resolved', '/s')]
        : [
            node(`/s/${name}`, 'directory', 'resolved', '/s'),
            node(file(name), 'file', 'resolved', '/s'),
          ],
    ),
  ];
  const edges = arrows.flatMap(([source, target, count]) =>
    Array.from({ length: count }, () => edge(file(source), file(target))),
  );
  return model(nodes, edges, ['/s']);
}

const FIVE_AND_TWO: [string, string, number][] = [
  ['agents', 'knowledge', 230],
  ['agents', 'operations', 36],
  ['agents', 'templates', 28],
  ['agents', 'README.md', 11],
  ['agents', 'standards', 48],
  ['agents', 'archive', 9],
  ['knowledge', 'agents', 6],
  ['knowledge', 'operations', 5],
  ['knowledge', 'templates', 4],
  ['knowledge', 'README.md', 2],
  ['knowledge', 'standards', 9],
  ['README.md', 'agents', 5],
  ['README.md', 'knowledge', 3],
  ['README.md', 'operations', 2],
  ['README.md', 'templates', 3],
  ['README.md', 'standards', 7],
  ['README.md', 'archive', 1],
  ['operations', 'agents', 10],
  ['operations', 'knowledge', 17],
  ['operations', 'templates', 6],
  ['operations', 'README.md', 2],
  ['operations', 'standards', 37],
  ['templates', 'knowledge', 1],
];
const FIVE_AND_TWO_ITEMS = [
  'agents',
  'knowledge',
  'README.md',
  'operations',
  'templates',
  'archive',
  'standards',
];

test('folder map room: 23 arrows between seven items: at rest the loops with the most references and the arrows to the next column, each on a line of its own, every number in a place of its own', () => {
  for (const geometry of [WIDE, NARROW]) {
    const layout = folderLayout(summed(FIVE_AND_TWO_ITEMS, FIVE_AND_TWO), '/s', geometry);
    expect(layout.cards.filter((card) => card.column === 0)).toHaveLength(5);
    expect(layout.cards.filter((card) => card.column === 1)).toHaveLength(2);
    const loops = (routes: { arrow: FolderArrow }[]) =>
      routes.filter((route) => !/archive|standards/.test(route.arrow.target));
    expect(loops(layout.routes)).toHaveLength(geometry === WIDE ? 16 : 12);
    expect(layout.routes.length + layout.undrawn.length).toBe(23);
    const fewest = Math.min(...loops(layout.routes).map((route) => route.arrow.relations.length));
    for (const arrow of layout.undrawn) expect(arrow.relations.length).toBeLessThanOrEqual(fewest);
    expect(layout.undrawn.map((arrow) => arrow.id)).toContain('sum:/s/templates>/s/knowledge');
    const numbered = layout.routes.filter((route) => route.arrow.relations.length > 1);
    expect(layout.routes.filter((route) => route.label)).toHaveLength(numbered.length);
    expect(restNumbers(layout.routes).length + layout.quiet).toBe(numbered.length);
    if (geometry === WIDE) expect(layout.quiet).toBe(0);
    for (const card of layout.cards) {
      const room = focusRoom(layout, card.id);
      expect([room.numberNumber, room.numberCard, room.foreign]).toEqual([0, 0, 0]);
      expect(room.farthest).toBeLessThanOrEqual(1);
    }
    const room = space(layout);
    expect(room.numberNumber).toBe(0);
    expect(room.numberCard).toBe(0);
    expect(room.cardCard).toBe(0);
    expect(room.farthest).toBeLessThanOrEqual(1);
    expect(room.foreign).toBe(0);
    expect(room.along).toBe(0);
    expect(room.near).toBeLessThan(0.06);
    checkRoutes(layout);
    expect(Math.min(...layout.cards.map((card) => card.x))).toBe(0);
    expect(layout.left).toBeLessThan(-100);
    for (const route of layout.routes) {
      const xs = samples(route.d).map((point) => point.x);
      if (route.shape === 'same') expect(Math.max(...xs)).toBeLessThanOrEqual(0);
      else expect(Math.min(...xs)).toBeGreaterThanOrEqual(geometry.cardWidth);
    }
    const stroke = (source: string, target: string) =>
      layout.routes.find(
        (route) => route.arrow.source.includes(source) && route.arrow.target.includes(target),
      )!.stroke;
    expect(stroke('README.md', 'archive')).toBeLessThan(stroke('operations', 'templates'));
    expect(stroke('operations', 'templates')).toBeLessThan(stroke('agents', 'knowledge'));
    const again = folderLayout(summed(FIVE_AND_TWO_ITEMS, FIVE_AND_TWO), '/s', geometry);
    expect(again).not.toBe(layout);
    const drawing = (l: FolderLayout) =>
      JSON.stringify([l.cards, l.routes.map((r) => [r.arrow.id, r.d, r.label, r.stroke])]);
    expect(drawing(again)).toBe(drawing(layout));
  }
});

test('folder map room: a cycle of five files and a folder of three items keep every number at rest', () => {
  const cycle = folderLayout(
    summed(
      ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'],
      [
        ['a.md', 'b.md', 3],
        ['b.md', 'c.md', 12],
        ['c.md', 'd.md', 1],
        ['d.md', 'e.md', 7],
        ['e.md', 'a.md', 2],
      ],
    ),
    '/s',
  );
  expect(new Set(cycle.cards.map((card) => card.column))).toEqual(new Set([0]));
  expect(Math.min(...cycle.cards.map((card) => card.x))).toBe(0);
  const small = folderLayout(
    summed(
      ['AGENTS.md', 'docs', 'notes.md'],
      [
        ['AGENTS.md', 'docs', 4],
        ['AGENTS.md', 'notes.md', 1],
        ['docs', 'notes.md', 2],
      ],
      'AGENTS.md',
    ),
    '/s',
  );
  for (const layout of [cycle, small]) {
    const room = space(layout);
    expect([room.numberNumber, room.numberCard, room.cardCard, room.foreign]).toEqual([0, 0, 0, 0]);
    expect(room.farthest).toBeLessThanOrEqual(1);
    expect(room.along).toBe(0);
    expect(room.near).toBeLessThan(0.06);
    expect(layout.quiet).toBe(0);
    expect(layout.undrawn).toHaveLength(0);
    for (const card of layout.cards)
      expect(
        folderFocus(layout, card.id)
          .map((route) => `${route.arrow.id} ${route.d} ${route.waits ?? ''}`)
          .sort(),
      ).toEqual(
        layout.routes
          .filter((route) => route.arrow.source === card.id || route.arrow.target === card.id)
          .map((route) => `${route.arrow.id} ${route.d} `)
          .sort(),
      );
    checkRoutes(layout);
  }
  expect(folderFocus(small, '/s/not-an-item.md')).toEqual([]);
});

test('folder map room: a card with more arrows than fit on its side grows, a port for each', () => {
  const notes = Array.from({ length: 23 }, (_, i) => `n${String(i).padStart(2, '0')}.md`);
  const layout = folderLayout(
    summed(
      ['AGENTS.md', ...notes],
      notes.map((note, i): [string, string, number] => ['AGENTS.md', note, 1 + (i % 4)]),
      'AGENTS.md',
    ),
    '/s',
  );
  expect(layout.routes).toHaveLength(16);
  expect(layout.undrawn).toHaveLength(7);
  const hub = layout.cards.find((card) => card.id === '/s/AGENTS.md')!;
  expect(hub.height).toBe(2 * 10 + 15 * 6);
  expect(layout.cards.filter((card) => card !== hub).every((card) => card.height === 58)).toBe(
    true,
  );
  const starts = layout.routes
    .map((route) => samples(route.d)[0])
    .sort((a, b) => a.y - b.y)
    .map((point) => point.y);
  expect(starts[0]).toBeGreaterThanOrEqual(hub.y + 10);
  expect(starts.at(-1)!).toBeLessThanOrEqual(hub.y + hub.height - 10);
  for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeCloseTo(6, 5);
  const room = space(layout);
  expect([room.numberNumber, room.numberCard, room.cardCard, room.foreign]).toEqual([0, 0, 0, 0]);
  expect(room.along).toBe(0);
  expect(ends(layout)).toEqual([]);
  checkRoutes(layout);
  const lit = folderFocus(layout, hub.id);
  expect(lit).toHaveLength(23);
  expect(lit.filter((route) => route.waits)).toHaveLength(7);
  expect(ends(layout, lit)).toEqual([]);
});

test('folder map room: a corridor draws at rest the arrows it has lanes for, from the most references; the card in focus shows all of its own', () => {
  const complete = (count: number, references: number) => {
    const items = Array.from({ length: count }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
    return summed(
      items,
      items.flatMap((a) =>
        items.filter((b) => b !== a).map((b): [string, string, number] => [a, b, references]),
      ),
    );
  };
  for (const [count, total] of [
    [8, 56],
    [12, 132],
  ]) {
    const layout = folderLayout(complete(count, 3), '/s');
    expect(layout.routes).toHaveLength(WIDE.lanes);
    expect(layout.undrawn).toHaveLength(total - WIDE.lanes);
    expect(space(layout).along).toBe(0);
    expect(space(layout).cardCard).toBe(0);
    checkRoutes(layout);
    for (const card of layout.cards) {
      const room = focusRoom(layout, card.id);
      expect(room.lit).toHaveLength(2 * (count - 1));
      expect(room.numbers).toHaveLength(2 * (count - 1));
      expect([room.numberNumber, room.numberCard, room.foreign]).toEqual([0, 0, 0]);
      expect(room.farthest).toBeLessThanOrEqual(1);
      expect(ends(layout, room.lit)).toEqual([]);
    }
  }
});

test('folder map strip: only the items without an arrow to or from another item of the folder; arrows that wait for the focus still link', () => {
  const items = Array.from({ length: 12 }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
  const m = summed(
    [...items, 'out.md', 'in.md'],
    items.flatMap((a) =>
      items.filter((b) => b !== a).map((b): [string, string, number] => [a, b, 1]),
    ),
  );
  m.nodes.push(node('/elsewhere', 'directory', 'resolved', '/elsewhere'));
  m.nodes.push(node('/elsewhere/x.md', 'file', 'resolved', '/elsewhere'));
  m.edges.push(edge('/s/out.md', '/elsewhere/x.md'), edge('/elsewhere/x.md', '/s/in.md'));
  const layout = folderLayout(m, '/s');
  expect(layout.undrawn.length).toBeGreaterThan(0);
  const waiting = items.filter(
    (name) =>
      !layout.routes.some((route) =>
        [route.arrow.source, route.arrow.target].includes(`/s/${name}`),
      ),
  );
  expect(layout.shown).toEqual(items.map((name) => `/s/${name}`));
  expect(layout.unlinked).toEqual(['/s/in.md', '/s/out.md']);
  console.log(`strip: ${waiting.length} card(s) with every arrow waiting for the focus`);
  const sums = folderSums(m, '/s');
  expect(sums.outside.flatMap((group) => group.sources)).toEqual(['/s/out.md']);
});

function looseFixture() {
  const nodes = [
    node('/m', 'directory'),
    node('/m/AGENTS.md', 'entry'),
    node('/m/web.md'),
    node('/m/docs', 'directory'),
    node('/m/docs/a.md'),
    node('/m/docs/b.md'),
    node('/m/CLAUDE.local.md', 'entry'),
    node('/m/GEMINI.md', 'entry'),
    node('/m/.agent', 'directory'),
    node('/m/.agent/x.md'),
    node('/m/api', 'directory'),
    node('/m/api/y.md'),
    node('/m/notes.md'),
    node('/m/z.md'),
    node('/m/zz.md'),
  ];
  const edges = [edge('/m/AGENTS.md', '/m/docs/a.md'), edge('/m/web.md', '/m/docs/b.md')];
  return model(nodes, edges, ['/m']);
}

const LOOSE_ORDER = [
  '/m/CLAUDE.local.md',
  '/m/GEMINI.md',
  '/m/.agent',
  '/m/api',
  '/m/notes.md',
  '/m/z.md',
  '/m/zz.md',
];

test('folder map loose items: each item without arrows has a card in a block apart, the instructions first, then the order of the Structure', () => {
  const m = looseFixture();
  for (const geometry of [WIDE, NARROW]) {
    const layout = folderLayout(m, '/m', geometry);
    const { cardWidth, cardHeight, gap } = geometry;
    expect(layout.grid).toBe(false);
    expect([...layout.linked].sort()).toEqual(['/m/AGENTS.md', '/m/docs', '/m/web.md']);
    expect(layout.shown).toHaveLength(3);
    expect(layout.unlinked).toHaveLength(7);
    expect(layout.loose).toEqual(LOOSE_ORDER);
    expect(layout.looseOmitted).toEqual([]);
    expect(layout.cards.map((card) => card.id).filter((id) => LOOSE_ORDER.includes(id))).toEqual(
      [],
    );
    const { right, below } = layout.blocks!;
    const graphRight = layout.left + layout.width,
      graphBottom = layout.top + layout.height;
    const cells = [0, 1, 2, 3, 0, 1, 2].map((row, i) => [i < 4 ? 0 : 1, row]);
    const expectBlock = (cards: CardPlace[], x0: number, y0: number) =>
      expect(cards).toEqual(
        LOOSE_ORDER.map((id, i) => ({
          id,
          column: cells[i][0],
          x: x0 + cells[i][0] * (cardWidth + gap),
          y: y0 + cells[i][1] * (cardHeight + gap),
          height: cardHeight,
          group: 'loose',
        })),
      );
    expectBlock(right.cards, graphRight + 60, 0);
    expectBlock(below.cards, 0, graphBottom + 60);
    const blockWidth = 2 * cardWidth + gap,
      blockHeight = 4 * cardHeight + 3 * gap;
    expect(right.rule).toEqual({
      x: graphRight + 30,
      y: 0,
      width: 1,
      height: Math.max(graphBottom, blockHeight),
    });
    expect(below.rule).toEqual({
      x: 0,
      y: graphBottom + 30,
      width: Math.max(graphRight, blockWidth),
      height: 1,
    });
    expect(right).toMatchObject({
      left: layout.left,
      top: layout.top,
      width: graphRight + 60 + blockWidth - layout.left,
    });
    expect(below).toMatchObject({
      left: layout.left,
      top: layout.top,
      height: graphBottom + 60 + blockHeight - layout.top,
    });
    checkRoutes(layout);
    for (const card of layout.cards)
      checkRoutes({ ...layout, routes: folderFocus(layout, card.id) });
    expect(hasFolderCard(m, '/m', '/m/z.md')).toBe(true);
    expect(hasFolderCard(m, '/m', '/m/z.md', false)).toBe(false);
    expect(hasFolderCard(m, '/m', '/m/AGENTS.md', false)).toBe(true);
  }
});

test('folder map loose items: none in a folder where every item has an arrow, and none in the grid of a folder without arrows', () => {
  const linked = model(
    [node('/n', 'directory'), node('/n/AGENTS.md', 'entry'), node('/n/a.md'), node('/n/b.md')],
    [edge('/n/AGENTS.md', '/n/a.md'), edge('/n/a.md', '/n/b.md')],
    ['/n'],
  );
  expect(folderLayout(linked, '/n')).toMatchObject({
    grid: false,
    unlinked: [],
    loose: [],
    looseOmitted: [],
    blocks: null,
  });
  const grid = model(
    [node('/g', 'directory'), node('/g/AGENTS.md', 'entry'), node('/g/a.md'), node('/g/b.md')],
    [],
    ['/g'],
  );
  const layout = folderLayout(grid, '/g');
  expect(layout).toMatchObject({
    grid: true,
    unlinked: [],
    loose: [],
    looseOmitted: [],
    blocks: null,
  });
  expect(layout.cards.map((card) => card.group)).not.toContain('loose');
  expect(hasFolderCard(grid, '/g', '/g/a.md', false)).toBe(true);
});

test('folder map loose items under the limit: the drawing first, then the instructions, the last to be left out', () => {
  const m = looseFixture();
  const at = (limit: number) => folderLayout(m, '/m', WIDE, limit);
  expect(at(3)).toMatchObject({ loose: [], looseOmitted: LOOSE_ORDER, blocks: null });
  expect(at(4)).toMatchObject({
    loose: LOOSE_ORDER.slice(0, 1),
    looseOmitted: LOOSE_ORDER.slice(1),
  });
  expect(at(5).loose).toEqual(['/m/CLAUDE.local.md', '/m/GEMINI.md']);
  expect(at(7).loose).toEqual(LOOSE_ORDER.slice(0, 4));
  expect(at(7).blocks!.right.cards.map((card) => card.id)).toEqual(LOOSE_ORDER.slice(0, 4));
  expect(at(7).looseOmitted).toEqual(LOOSE_ORDER.slice(4));
  const over = at(2);
  expect(over.shown).toHaveLength(2);
  expect(over.omitted).toHaveLength(1);
  expect(over).toMatchObject({ loose: [], looseOmitted: LOOSE_ORDER, blocks: null });
  expect(hasFolderCard(m, '/m', '/m/zz.md')).toBe(true);
  expect(folderLayout(m, '/m', WIDE, 7).loose).not.toContain('/m/zz.md');
});

test('folder map loose items: the block goes at the right when the drawing and the block fit the view at the opening zoom, else under the drawing', () => {
  const layout = folderLayout(looseFixture(), '/m');
  const whole = layout.blocks!.right.width;
  expect(loosePlace(layout, whole, 1)).toBe('right');
  expect(loosePlace(layout, whole + 400, 1)).toBe('right');
  expect(loosePlace(layout, whole - 1, 1)).toBe('below');
  expect(loosePlace(layout, whole - 1, 0.5)).toBe('right');
  expect(loosePlace(layout, Math.floor(whole / 2), 0.5)).toBe('right');
  expect(loosePlace(layout, Math.floor(whole / 2) - 1, 0.5)).toBe('below');
  expect(loosePlace(folderLayout(looseFixture(), '/m', NARROW), 749, 1)).toBe('below');
});

test('folder map layout: over the limit, the instructions and the nearest items stay; the rest is counted', () => {
  const notes = Array.from({ length: 30 }, (_, i) => `/f/n${String(i).padStart(2, '0')}.md`);
  const nodes = [
    node('/f', 'directory'),
    node('/f/AGENTS.md', 'entry'),
    ...notes.map((p) => node(p)),
  ];
  const edges = notes.map((p) => edge('/f/AGENTS.md', p));
  edges.push(edge(notes[0], notes[29]), edge(notes[29], notes[0]));
  const layout = folderLayout(model(nodes, edges, ['/f']), '/f');
  expect(layout.linked).toHaveLength(31);
  expect(layout.shown).toHaveLength(FOLDER_MAP_LIMIT);
  expect(layout.shown).toContain('/f/AGENTS.md');
  expect(layout.omitted).toHaveLength(31 - FOLDER_MAP_LIMIT);
  const omitted = new Set(layout.omitted);
  const expected = edges.filter((e) => omitted.has(e.source) || omitted.has(e.target)).length;
  expect(layout.hidden).toBe(expected);
  const drawn = layout.routes.reduce((sum, r) => sum + r.arrow.relations.length, 0);
  const waiting = layout.undrawn.reduce((sum, a) => sum + a.relations.length, 0);
  expect(drawn + waiting + layout.hidden).toBe(edges.length);
  checkRoutes(layout);
});

test('folder map layout: sixty folders that all reference each other stay inside the limit, with no arrow behind a card', () => {
  const folders = Array.from({ length: 60 }, (_, i) => `/f/d${String(i).padStart(2, '0')}`);
  const nodes = [
    node('/f', 'directory'),
    ...folders.flatMap((d) => [node(d, 'directory'), node(`${d}/x.md`)]),
  ];
  const edges = folders.flatMap((a) =>
    folders.filter((b) => b !== a).map((b) => edge(`${a}/x.md`, `${b}/x.md`)),
  );
  const started = performance.now();
  const layout = folderLayout(model(nodes, edges, ['/f']), '/f');
  const elapsed = performance.now() - started;
  expect(layout.shown).toHaveLength(FOLDER_MAP_LIMIT);
  expect(layout.omitted).toHaveLength(60 - FOLDER_MAP_LIMIT);
  expect(layout.routes).toHaveLength(WIDE.lanes);
  expect(layout.undrawn).toHaveLength(FOLDER_MAP_LIMIT * (FOLDER_MAP_LIMIT - 1) - WIDE.lanes);
  const row = new Map(
    [...layout.cards].sort((a, b) => a.y - b.y).map((card, i) => [card.id, i] as const),
  );
  for (const route of layout.routes)
    expect(Math.abs(row.get(route.arrow.source)! - row.get(route.arrow.target)!)).toBe(1);
  expect(new Set(layout.routes.map((route) => route.arrow.source)).size).toBeGreaterThan(2);
  expect(layout.cards.filter((card) => card.height > WIDE.cardHeight)).toHaveLength(0);
  checkRoutes(layout);
  const focused = layout.cards[5].id;
  const shown = folderFocus(layout, focused);
  expect(shown).toHaveLength(2 * (FOLDER_MAP_LIMIT - 1));
  expect(shown.every((r) => r.arrow.source === focused || r.arrow.target === focused)).toBe(true);
  checkRoutes({ ...layout, routes: shown });
  console.log(
    `layout: ${layout.columns.length} column(s), ${layout.routes.length} arrows, ${layout.crossings} crossings between columns, ${elapsed.toFixed(1)} ms`,
  );
});

test('folder map room: arrows with as many references come in at rest from the shortest, then by name; more references still come first', () => {
  const items = Array.from({ length: 8 }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
  const arrows = items.flatMap((a, i) =>
    items
      .filter((b) => b !== a)
      .map((b): [string, string, number] => [a, b, i === 0 && b === 'f07.md' ? 2 : 1]),
  );
  const layout = folderLayout(summed(items, arrows), '/s');
  const name = (id: string) => id.split('/').at(-1)!;
  expect([...layout.cards].sort((a, b) => a.y - b.y).map((card) => name(card.id))).toEqual(items);
  const drawn = layout.routes.map((r) => `${name(r.arrow.source)}>${name(r.arrow.target)}`);
  const neighbours = items.slice(1).flatMap((b, i) => [`${items[i]}>${b}`, `${b}>${items[i]}`]);
  expect(drawn.sort()).toEqual(['f00.md>f07.md', 'f00.md>f02.md', ...neighbours].sort());
  expect(drawn.filter((pair) => pair.startsWith('f00.md>'))).toHaveLength(3);
  const again = folderLayout(summed(items, arrows), '/s');
  expect(again.routes.map((r) => r.arrow.id)).toEqual(layout.routes.map((r) => r.arrow.id));
  checkRoutes(layout);
});

test('a deleted document stays a missing reference without counting as an incoming link to its old folder', () => {
  const reading = fixture();
  reading.nodes.push(node('/r/docs/removed.md', 'unresolved', 'missing'));
  reading.edges.push(edge('/r/notes.md', '/r/docs/removed.md'));
  expect(folderBoundary(reading, '/r/docs').into).toBe(1);
  const sums = folderSums(reading, '/r');
  expect(sums.items.find((item) => item.id === '/r/docs')?.referencedBy).toBe(1);
  expect(sums.items.find((item) => item.id === '/r/notes.md')).toMatchObject({
    pointsTo: 0,
    missingTargets: 1,
  });
});

test('folder boundary: distinct files outside each folder that it references, and that reference it', () => {
  const m = fixture();
  expect(folderBoundary(m, '/r/docs')).toEqual({ out: 2, into: 1, missing: 0 });
  expect(folderBoundary(m, '/r/docs/sub')).toEqual({ out: 0, into: 1, missing: 0 });
  expect(folderBoundary(m, '/r/lonely')).toEqual({ out: 0, into: 0, missing: 0 });
  expect(folderBoundary(m, '/r')).toEqual({ out: 1, into: 1, missing: 0 });
  const changed = fixture();
  changed.edges.push(edge('/r/docs/a.md', '/r/missing.md'), edge('/r/docs/b.md', '/r/missing.md'));
  expect(folderBoundary(changed, '/r/docs')).toEqual({ out: 2, into: 1, missing: 1 });
});

test('folder map cards: ↙ and ↗ count files, the numbers of the Structure, not the references summed by the arrows', () => {
  const sums = folderSums(fixture(), '/r');
  const item = (id: string) => sums.items.find((entry) => entry.id === id)!;
  expect(item('/r/docs')).toMatchObject({ incoming: 2, referencedBy: 1, pointsTo: 2 });
  expect(item('/r/notes.md')).toMatchObject({ incoming: 3, referencedBy: 2, pointsTo: 0 });
  expect(item('/r/AGENTS.md')).toMatchObject({
    outgoing: 4,
    referencedBy: 1,
    pointsTo: 4,
    missingTargets: 1,
  });
  expect(item('/r/lonely')).toMatchObject({ referencedBy: 0, pointsTo: 0 });
  const docs = folderSums(fixture(), '/r/docs');
  expect(docs.items.find((entry) => entry.id === '/r/docs/a.md')).toMatchObject({
    referencedBy: 1,
    pointsTo: 2,
  });
});

test('folder map cost: a reading of 100,000 relations sums and lays out the root in less than 300 ms', () => {
  const nodes: FileNode[] = [
    node('/big', 'directory', 'resolved', '/big'),
    node('/big/AGENTS.md', 'entry', 'resolved', '/big'),
  ];
  const files: string[] = [];
  for (let a = 0; a < 40; a++) {
    nodes.push(node(`/big/f${a}`, 'directory', 'resolved', '/big'));
    for (let b = 0; b < 10; b++) {
      nodes.push(node(`/big/f${a}/s${b}`, 'directory', 'resolved', '/big'));
      for (let c = 0; c < 50; c++) {
        const path = `/big/f${a}/s${b}/n${c}.md`;
        nodes.push(node(path, 'file', 'resolved', '/big'));
        files.push(path);
      }
    }
  }
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const edges: Relation[] = [];
  for (let i = 0; i < 100000; i++)
    edges.push(
      edge(files[Math.floor(random() * files.length)], files[Math.floor(random() * files.length)]),
    );
  const m = model(nodes, edges, ['/big']);
  const runs: number[] = [];
  for (let run = 0; run < 3; run++) {
    const copy = { ...m };
    const started = performance.now();
    const layout = folderLayout(copy, '/big');
    runs.push(performance.now() - started);
    expect(layout.shown.length).toBe(FOLDER_MAP_LIMIT);
  }
  const started = performance.now();
  folderBoundary({ ...m }, '/big/f1');
  const boundary = performance.now() - started;
  const median = [...runs].sort((a, b) => a - b)[1];
  console.log(
    `root of 100,000 relations: ${runs.map((r) => r.toFixed(1)).join(', ')} ms (median ${median.toFixed(1)}); folder edges of the Estrutura: ${boundary.toFixed(1)} ms`,
  );
  expect(median).toBeLessThan(300);
});

const caseModel = (c: FolderCase) => summed(c.items, c.arrows, c.entries);
const REVIEW_SEEDS = Array.from({ length: 44 }, (_, k) => 1000 + k);
const MORE_SEEDS = Array.from({ length: 160 }, (_, k) => 5000 + k);

test('folder map ends: every arrow starts on the card it leaves and its head ends on the card it reaches, pointing in, at rest and in focus', () => {
  for (const c of [...stressCases(), ...REVIEW_SEEDS.map(randomCase)])
    for (const geometry of [WIDE, NARROW]) {
      const layout = folderLayout(caseModel(c), '/s', geometry);
      expect(ends(layout), c.id).toEqual([]);
      for (const card of layout.cards)
        expect(ends(layout, folderFocus(layout, card.id)), `${c.id}: ${card.id}`).toEqual([]);
    }
});

test('folder map focus: a card in focus shows every arrow it has with the other cards, and their references add up to its sums', () => {
  for (const c of [...stressCases(), ...REVIEW_SEEDS.map(randomCase)]) {
    const m = caseModel(c);
    const sums = folderSums(m, '/s');
    const layout = folderLayout(m, '/s');
    const shown = new Set(layout.shown);
    const onMap = (a: { source: string; target: string }) =>
      shown.has(a.source) && shown.has(a.target);
    for (const card of layout.cards) {
      const lit = folderFocus(layout, card.id);
      expect(lit.map((route) => route.arrow.id).sort(), `${c.id}: ${card.id}`).toEqual(
        sums.arrows
          .filter((a) => (a.source === card.id || a.target === card.id) && onMap(a))
          .map((a) => a.id)
          .sort(),
      );
      const item = sums.items.find((entry) => entry.id === card.id)!;
      const total = (side: 'source' | 'target', routes: { arrow: FolderArrow }[]) =>
        routes
          .filter((route) => route.arrow[side] === card.id)
          .reduce((sum, route) => sum + route.arrow.relations.length, 0);
      const away = sums.arrows.filter((a) => !onMap(a)).map((arrow) => ({ arrow }));
      expect(total('source', lit) + total('source', away)).toBe(item.outgoing);
      expect(total('target', lit) + total('target', away)).toBe(item.incoming);
    }
  }
  const crowded = stressCases()[0];
  const layout = folderLayout(
    caseModel({
      ...crowded,
      arrows: crowded.arrows.map(([a, b, count]): [string, string, number] =>
        a === 'src1.md' && b === 'xfar.md' ? [a, b, 1] : [a, b, count],
      ),
    }),
    '/s',
  );
  const skip = (route: { arrow: FolderArrow }) =>
    route.arrow.source === '/s/src1.md' && route.arrow.target === '/s/xfar.md';
  expect(layout.routes.some(skip)).toBe(false);
  expect(layout.undrawn.some((arrow) => skip({ arrow }))).toBe(true);
  for (const card of ['/s/src1.md', '/s/xfar.md']) {
    const route = folderFocus(layout, card).find(skip)!;
    expect(route.shape).toBe('skip');
    expect(route.waits).toBe(true);
    expect(ends(layout, [route])).toEqual([]);
  }
});

test('folder map focus: no number over another number, a card or the lit line of another arrow, each on its own line', () => {
  for (const c of [...stressCases(), ...REVIEW_SEEDS.map(randomCase)])
    for (const geometry of [WIDE, NARROW]) {
      const layout = folderLayout(caseModel(c), '/s', geometry);
      for (const card of layout.cards) {
        const room = focusRoom(layout, card.id);
        const name = `${c.id}: ${card.id}`;
        expect([room.numberNumber, room.numberCard, room.foreign], name).toEqual([0, 0, 0]);
        expect(room.farthest, name).toBeLessThanOrEqual(1);
        expect(room.numbers.length, name).toBe(
          room.lit.filter((route) => route.arrow.relations.length > 1).length,
        );
        expect(room.along, name).toBe(0);
      }
      for (const route of layout.routes) {
        const lit = folderArrowFocus(layout, route.arrow.id)!;
        if (route.arrow.relations.length < 2) continue;
        const room = space(layout, [lit], focusNumbers([lit]));
        expect([room.numberCard, room.farthest <= 1], `${c.id}: ${route.arrow.id}`).toEqual([
          0,
          true,
        ]);
      }
    }
});

test('folder map room, property: at rest no two arrows run along each other and no number covers a line, a number or a card, in the 44 folders of the review and 160 more', () => {
  let withBlock = 0;
  for (const c of [...stressCases(), ...[...REVIEW_SEEDS, ...MORE_SEEDS].map(randomCase)])
    for (const geometry of [WIDE, NARROW]) {
      const layout = folderLayout(caseModel(c), '/s', geometry);
      const room = space(layout);
      expect(
        {
          along: room.along,
          numberNumber: room.numberNumber,
          numberCard: room.numberCard,
          cardCard: room.cardCard,
          foreign: room.foreign,
        },
        c.id,
      ).toEqual({ along: 0, numberNumber: 0, numberCard: 0, cardCard: 0, foreign: 0 });
      expect(room.farthest, c.id).toBeLessThanOrEqual(1);
      checkRoutes(layout);
      if (layout.blocks) {
        withBlock++;
        for (const card of layout.cards)
          checkRoutes({ ...layout, routes: folderFocus(layout, card.id) });
      }
      if (layout.grid) {
        expect(layout.routes, c.id).toEqual([]);
        continue;
      }
      if (!layout.cards.length) continue;
      const top = [...layout.routes, ...layout.undrawn.map((arrow) => ({ arrow }))].reduce(
        (most, route) =>
          route.arrow.relations.length > most.arrow.relations.length ? route : most,
      );
      expect(
        layout.routes.some((route) => route.arrow.relations.length === top.arrow.relations.length),
        c.id,
      ).toBe(true);
    }
  console.log(`property: ${withBlock} layout(s) with a block of items without arrows`);
});

test('folder map stability: one reference more keeps every card in its column, order and height; only corridors widen', () => {
  const cards = (layout: FolderLayout) => new Map(layout.cards.map((card) => [card.id, card]));
  const compare = (name: string, before: FolderLayout, after: FolderLayout) => {
    const a = cards(before),
      b = cards(after);
    expect([...b.keys()].sort(), name).toEqual([...a.keys()].sort());
    if ([...a].some(([id, card]) => b.get(id)!.column !== card.column)) return false;
    for (let column = 0; column < before.columns.length; column++) {
      const order = (map: Map<string, CardPlace>) =>
        [...map.values()]
          .filter((card) => card.column === column)
          .sort((x, y) => x.y - y.y)
          .map((card) => card.id);
      expect(order(b), `${name}: column ${column}`).toEqual(order(a));
      const same = order(a).every((id) => a.get(id)!.height === b.get(id)!.height);
      if (same)
        for (const id of order(a)) expect(b.get(id)!.y, `${name}: ${id}`).toBe(a.get(id)!.y);
    }
    return true;
  };
  let compared = 0;
  for (const c of [
    ...[1003, 1007, 1010, 1016, 1019, 1028, 1042].map(randomCase),
    stressCases()[4],
  ]) {
    const before = folderLayout(caseModel(c), '/s');
    const one = c.arrows.findIndex(([, , count]) => count === 1);
    if (one >= 0) {
      const arrows = c.arrows.map((arrow, i): [string, string, number] =>
        i === one ? [arrow[0], arrow[1], 2] : arrow,
      );
      if (compare(`${c.id} +1`, before, folderLayout(caseModel({ ...c, arrows }), '/s')))
        compared++;
    }
    const column = new Map(
      before.cards.map((card) => [card.id.slice(3).replace(/\/index\.md$/, ''), card.column]),
    );
    const pairs = new Set(c.arrows.map(([a, b]) => `${a}>${b}`));
    const fresh = [...column.keys()]
      .flatMap((a) => [...column.keys()].map((b) => [a, b]))
      .find(([a, b]) => a !== b && column.get(a) === column.get(b) && !pairs.has(`${a}>${b}`));
    if (fresh) {
      const arrows: [string, string, number][] = [...c.arrows, [fresh[0], fresh[1], 1]];
      if (compare(`${c.id} new`, before, folderLayout(caseModel({ ...c, arrows }), '/s')))
        compared++;
    }
  }
  expect(compared).toBeGreaterThanOrEqual(8);
});

test('folder map layout: the box of what leaves the folder sits at the end of the last column', () => {
  const m = summed(
    ['AGENTS.md', 'a.md', 'b.md', 'c.md', 'd.md'],
    [
      ['AGENTS.md', 'a.md', 2],
      ['AGENTS.md', 'b.md', 3],
      ['AGENTS.md', 'c.md', 1],
      ['a.md', 'd.md', 4],
    ],
    'AGENTS.md',
  );
  m.nodes.push(node('/s/gone.md', 'unresolved', 'missing', '/s'));
  m.edges.push(edge('/s/a.md', '/s/gone.md'), edge('/s/d.md', '/s/gone.md'));
  const layout = folderLayout(m, '/s');
  const last = layout.columns.length - 1;
  const bottom = Math.max(
    ...layout.cards.filter((card) => card.column === last).map((card) => card.y + card.height),
  );
  expect(layout.outsideBox).toMatchObject({ x: layout.columns[last].x });
  expect(layout.outsideBox!.y).toBeGreaterThanOrEqual(bottom + 16);
});

function inboundFixture() {
  const nodes = [
    node('/r', 'directory'),
    node('/r/AGENTS.md', 'entry'),
    node('/r/notes.md'),
    node('/r/docs', 'directory'),
    node('/r/docs/x.md'),
    node('/r/tools', 'directory'),
    { ...node('/r/tools/run.py'), analysis: undefined },
    node('/r/tools/lib', 'directory'),
    node('/r/tools/lib/a.md'),
    node('/r/tools/gone.py', 'unresolved', 'missing'),
    node('/other', 'directory', 'resolved', '/other'),
    node('/other/y.md', 'file', 'resolved', '/other'),
    node('/outside/z.md', 'unresolved', 'external', null as unknown as string),
  ];
  const edges = [
    edge('/r/AGENTS.md', '/r/tools'),
    edge('/r/AGENTS.md', '/r/tools/run.py'),
    edge('/r/docs/x.md', '/r/tools/run.py'),
    edge('/r/docs/x.md', '/r/tools/run.py'),
    edge('/r/docs/x.md', '/r/tools/lib/a.md'),
    edge('/other/y.md', '/r/tools/run.py'),
    edge('/r/notes.md', '/r/tools/run.py', 'scope'),
    edge('/r/docs/x.md', '/r/tools/gone.py'),
    edge('/outside/z.md', '/r/tools/run.py'),
    edge('/r/tools/lib/a.md', '/r/AGENTS.md'),
  ];
  return model(nodes, edges, ['/r', '/other']);
}

test('folder map sums from outside: by where the file that writes is, with the files and the items reached', () => {
  const sums = folderSums(inboundFixture(), '/r/tools');
  expect(
    sums.inbound.map((g) => [
      g.kind,
      g.relations.length,
      g.sources.map((s) => [s.label, s.relations]),
      g.targets,
      g.projects,
    ]),
  ).toEqual([
    ['self', 1, [['r/AGENTS.md', 1]], [], []],
    [
      'project',
      4,
      [
        ['r/docs/x.md', 3],
        ['r/AGENTS.md', 1],
      ],
      ['/r/tools/run.py', '/r/tools/lib'],
      [],
    ],
    ['other-project', 1, [['other/y.md', 1]], ['/r/tools/run.py'], ['other']],
  ]);
  expect(sums.totals).toMatchObject({ written: 1, outside: 1, inbound: 6 });
  const item = (id: string) => sums.items.find((entry) => entry.id === id)!;
  expect(item('/r/tools/run.py')).toMatchObject({ inbound: 4, incoming: 0, outside: 0 });
  expect(item('/r/tools/lib')).toMatchObject({ inbound: 1, outside: 1 });
  expect(
    sums.inbound.flatMap((g) => g.relations).some((relation) => relation.kind === 'scope'),
  ).toBe(false);
  expect(sums.inbound.flatMap((g) => g.sources.map((s) => s.label))).not.toContain('r/notes.md');
  const parent = folderSums(inboundFixture(), '/r');
  expect(parent.inbound.map((g) => [g.kind, g.targets])).toEqual([['other-project', ['/r/tools']]]);
});

test('folder map layout from outside: the box sits above the first column and moves no card', () => {
  const arrows: [string, string, number][] = [
    ['AGENTS.md', 'a.md', 2],
    ['a.md', 'b.md', 1],
  ];
  const m = summed(['AGENTS.md', 'a.md', 'b.md'], arrows, 'AGENTS.md');
  m.nodes.push(node('/elsewhere', 'directory', 'resolved', '/elsewhere'));
  for (let i = 0; i < 3; i++) {
    m.nodes.push(node(`/elsewhere/n${i}.md`, 'file', 'resolved', '/elsewhere'));
    m.edges.push(edge(`/elsewhere/n${i}.md`, '/s/b.md'));
  }
  m.roots.push({ ...m.roots[0], path: '/elsewhere', name: 'elsewhere' });
  for (const geometry of [WIDE, NARROW]) {
    const layout = folderLayout(m, '/s', geometry);
    const sums = folderSums(m, '/s');
    expect(sums.inbound.map((g) => [g.kind, g.sources.length, g.targets])).toEqual([
      ['other-project', 3, ['/s/b.md']],
    ]);
    const height = inboundBoxHeight(sums.inbound);
    expect(height).toBe(10 * 2 + 24 + 6 + 20 + 2 * 17 + 16 + 18);
    expect(layout.inboundBox).toEqual({
      x: layout.columns[0].x,
      y: -48 - height,
      width: geometry.cardWidth,
      height,
    });
    expect(layout.inboundBox!.y + height).toBeLessThanOrEqual(-32 - 16);
    expect(layout.top).toBe(layout.inboundBox!.y);
    const plain = folderLayout(
      summed(['AGENTS.md', 'a.md', 'b.md'], arrows, 'AGENTS.md'),
      '/s',
      geometry,
    );
    expect(plain.inboundBox).toBeNull();
    expect(layout.cards).toEqual(plain.cards);
    expect(layout.routes.map((r) => r.d)).toEqual(plain.routes.map((r) => r.d));
    checkRoutes(layout);
  }
});

test('folder map without arrows between its items: every item a card, in columns of up to six, the boxes around them', () => {
  const one = model(
    [
      node('/p', 'directory', 'resolved', '/p'),
      node('/p/.agents', 'directory', 'resolved', '/p'),
      node('/p/.agents/skills', 'directory', 'resolved', '/p'),
      node('/p/.agents/skills/a/SKILL.md', 'skill', 'resolved', '/p'),
      node('/p/.agents/skills/b/SKILL.md', 'skill', 'resolved', '/p'),
    ],
    [
      edge('/p/.agents/skills/a/SKILL.md', '/p/.agents/skills/b/SKILL.md'),
      edge('/p/.agents/skills/b/SKILL.md', '/p/.agents/skills/a/SKILL.md'),
    ],
    ['/p'],
  );
  const single = folderLayout(one, '/p/.agents');
  expect(single).toMatchObject({
    grid: true,
    shown: ['/p/.agents/skills'],
    omitted: [],
    unlinked: [],
    loose: [],
    looseOmitted: [],
    blocks: null,
    routes: [],
    inboundBox: null,
    outsideBox: null,
  });
  expect(single.cards).toEqual([
    { id: '/p/.agents/skills', column: 0, x: 0, y: 0, height: WIDE.cardHeight, group: 'cited' },
  ]);
  expect(folderSums(one, '/p/.agents').items[0]).toMatchObject({ internal: 2 });

  const names = Array.from({ length: 30 }, (_, i) => `f${String(i).padStart(2, '0')}.md`);
  const many = model(
    [
      node('/r', 'directory'),
      node('/r/g', 'directory'),
      node('/r/g/gone.md', 'unresolved', 'missing'),
      node('/r/elsewhere.md'),
      ...names.map((name) => node(`/r/g/${name}`)),
    ],
    [
      edge('/r/g/f25.md', '/r/g/f25.md'),
      edge('/r/g/f26.md', '/r/g/gone.md'),
      edge('/r/elsewhere.md', '/r/g/f27.md'),
      edge('/r/elsewhere.md', '/r/g/f28.md'),
      edge('/r/elsewhere.md', '/r/g/f29.md'),
    ],
  );
  for (const geometry of [WIDE, NARROW]) {
    const layout = folderLayout(many, '/r/g', geometry);
    expect(layout.grid).toBe(true);
    expect(layout.shown).toHaveLength(FOLDER_MAP_LIMIT);
    expect(layout.shown).toEqual(expect.arrayContaining(names.slice(25).map((n) => `/r/g/${n}`)));
    expect(layout.omitted).toEqual(names.slice(19, 25).map((n) => `/r/g/${n}`));
    expect(layout.unlinked).toEqual([]);
    const columns = Math.ceil(FOLDER_MAP_LIMIT / GRID_ROWS);
    expect(layout.columns).toEqual(
      Array.from({ length: columns }, (_, c) => ({
        column: c,
        x: c * (geometry.cardWidth + geometry.corridor),
      })),
    );
    layout.cards.forEach((card, i) => {
      expect(card.id).toBe(layout.shown[i]);
      expect([card.column, card.y]).toEqual([
        Math.floor(i / GRID_ROWS),
        (i % GRID_ROWS) * (geometry.cardHeight + geometry.gap),
      ]);
    });
    expect(layout.inboundBox).toMatchObject({ x: 0 });
    expect(layout.inboundBox!.y + layout.inboundBox!.height).toBeLessThanOrEqual(-48);
    expect(layout.outsideBox).toMatchObject({ x: layout.columns[columns - 1].x });
    expect(layout.width).toBe(columns * geometry.cardWidth + (columns - 1) * geometry.corridor);
    checkRoutes(layout);
    expect(JSON.stringify(folderLayout({ ...many }, '/r/g', geometry))).toBe(
      JSON.stringify(layout),
    );
  }
  const seven = model(
    [node('/h', 'directory'), ...names.slice(0, 7).map((name) => node(`/h/${name}`))],
    [],
    ['/h'],
  );
  expect(folderLayout(seven, '/h').cards.map((card) => card.column)).toEqual([0, 0, 0, 0, 1, 1, 1]);
  for (const [count, sizes] of [
    [13, [5, 4, 4]],
    [22, [6, 6, 5, 5]],
  ] as const) {
    const grid = model(
      [node('/k', 'directory'), ...names.slice(0, count).map((name) => node(`/k/${name}`))],
      [],
      ['/k'],
    );
    const layout = folderLayout(grid, '/k');
    expect(
      layout.columns.map((c) => layout.cards.filter((card) => card.column === c.column).length),
    ).toEqual(sizes);
    let i = 0;
    sizes.forEach((size, column) => {
      for (let row = 0; row < size; row++, i++)
        expect(layout.cards[i]).toMatchObject({
          id: `/k/${names[i]}`,
          column,
          x: column * (WIDE.cardWidth + WIDE.corridor),
          y: row * (WIDE.cardHeight + WIDE.gap),
        });
    });
    checkRoutes(layout);
  }
  const empty = model([node('/e', 'directory'), node('/e/x', 'directory')], [], ['/e']);
  expect(folderLayout(empty, '/e/x')).toMatchObject({ grid: false, cards: [] });
});
