import type { ExternalRoot, FileNode, Model, Relation } from './types';
import { outsideInventory } from './types';
import { dirname, linkedMemoryRoot, within } from './scopeNavigation';
import { writtenPath } from './tracePath';

export const FOLDER_MAP_LIMIT = 24;

// A memory folder is linked by the harness. It is neither a child on disk nor a written reference.
export function projectMemory(model: Model, project: string) {
  const base = linkedMemoryRoot(model, project);
  const facts = model.stats.conventions?.facts;
  const fact = facts?.memory?.find((entry) => entry.linkedTo.includes(project));
  const opened = facts?.openedMemory?.find((entry) => entry.linkedTo.includes(project));
  const path = base?.path ?? fact?.folder ?? opened?.folder ?? facts?.emptyMemorySlugs?.[project];
  if (!path) return;
  const owned = opened && new Set(opened.files);
  const files = model.nodes
    .filter(
      (node) => node.status === 'resolved' && (owned ? owned.has(node.id) : node.listRoot === path),
    )
    .map((node) => (owned ? { ...node, relative: node.name } : node))
    .sort(
      (a, b) =>
        Number(b.name === 'MEMORY.md') - Number(a.name === 'MEMORY.md') ||
        a.relative.localeCompare(b.relative),
    );
  const ids = new Map(files.map((file) => [file.id, file]));
  const links = model.edges
    .filter((edge) => edge.kind !== 'scope' && ids.has(edge.source) && ids.has(edge.target))
    .map((edge) => ({ id: edge.id, from: ids.get(edge.source)!, to: ids.get(edge.target)! }));
  return { path, files, truncated: base?.truncated, external: !within(path, project), links };
}

export type OutsideKind =
  | 'self'
  | 'project'
  | 'other-project'
  | 'listed'
  | 'outside'
  | 'unread'
  | 'excluded'
  | 'missing'
  | 'declared'
  | 'unverified';
export const OUTSIDE_ORDER: OutsideKind[] = [
  'self',
  'project',
  'other-project',
  'listed',
  'outside',
  'unread',
  'excluded',
  'missing',
  'declared',
  'unverified',
];
const PLACEHOLDER: Record<string, OutsideKind> = {
  missing: 'missing',
  external: 'outside',
  unscanned: 'unread',
  excluded: 'excluded',
  declared: 'declared',
  unverified: 'unverified',
};

export type FolderItem = {
  id: string;
  node: FileNode;
  folder: boolean;
  files: number;
  read: number;
  ownEntries: string[];
  internal: number;
  selfReferences: number;
  incoming: number;
  outgoing: number;
  referencedBy: number;
  pointsTo: number;
  missingTargets: number;
  outside: number;
  inbound: number;
};
export type FolderArrow = {
  id: string;
  source: string;
  target: string;
  relations: Relation[];
};
export type OutsideTarget = {
  id: string;
  label: string;
  relations: number;
};
export type OutsideGroup = {
  kind: OutsideKind;
  base?: ExternalRoot;
  relations: Relation[];
  targets: OutsideTarget[];
  sources: string[];
  projects: string[];
};

export type InboundKind = 'self' | 'project' | 'other-project' | 'outside';
export const INBOUND_ORDER: InboundKind[] = ['self', 'project', 'other-project', 'outside'];
export type InboundSource = {
  id: string;
  label: string;
  relations: number;
};
export type InboundGroup = {
  kind: InboundKind;
  relations: Relation[];
  sources: InboundSource[];
  targets: string[];
  projects: string[];
};
export type FolderSums = {
  folder: string;
  project: string | null;
  items: FolderItem[];
  arrows: FolderArrow[];
  internal: Map<string, Relation[]>;
  outside: OutsideGroup[];
  inbound: InboundGroup[];
  totals: {
    written: number;
    between: number;
    outside: number;
    internal: number;
    selfReferences: number;
    inbound: number;
  };
};

export const inventoried = (node: FileNode) =>
  node.kind !== 'unresolved' && !outsideInventory.has(node.status);

const indexes = new WeakMap<Model, Map<string, FileNode>>();
function nodeById(model: Model) {
  let index = indexes.get(model);
  if (!index) indexes.set(model, (index = new Map(model.nodes.map((node) => [node.id, node]))));
  return index;
}
const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1) || path;

function projectOf(model: Model, path: string) {
  let best: string | null = null;
  for (const root of model.roots)
    if (
      (path === root.path || path.startsWith(root.path + '/')) &&
      root.path.length > (best?.length ?? -1)
    )
      best = root.path;
  return best;
}

type Cache<T> = WeakMap<Model, Map<string, T>>;
function cached<T>(cache: Cache<T>, model: Model, key: string, compute: () => T) {
  let entries = cache.get(model);
  if (!entries) cache.set(model, (entries = new Map()));
  let value = entries.get(key);
  if (value === undefined) entries.set(key, (value = compute()));
  return value;
}
const sumsCache: Cache<FolderSums> = new WeakMap();

export function folderSums(model: Model, folder: string): FolderSums {
  return cached(sumsCache, model, folder, () => computeSums(model, folder));
}

function computeSums(model: Model, folder: string): FolderSums {
  const byId = nodeById(model);
  const prefix = folder.endsWith('/') ? folder : folder + '/';
  const itemOf = (path: string) => {
    if (!path.startsWith(prefix)) return null;
    const slash = path.indexOf('/', prefix.length);
    return slash < 0 ? path : path.slice(0, slash);
  };
  const items = new Map<string, FolderItem>();
  const children = model.nodes
    .filter((node) => inventoried(node) && node.path !== folder && dirname(node.path) === folder)
    .sort(
      (a, b) =>
        Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
        a.name.localeCompare(b.name),
    );
  for (const node of children)
    items.set(node.id, {
      id: node.id,
      node,
      folder: node.kind === 'directory',
      files: 0,
      read: 0,
      ownEntries: [],
      internal: 0,
      selfReferences: 0,
      incoming: 0,
      outgoing: 0,
      referencedBy: 0,
      pointsTo: 0,
      missingTargets: 0,
      outside: 0,
      inbound: 0,
    });
  for (const node of model.nodes) {
    if (!inventoried(node) || node.kind === 'directory') continue;
    const item = itemOf(node.path);
    const owner = item && item !== node.path ? items.get(item) : undefined;
    if (!owner) continue;
    if (node.kind !== 'symlink') owner.files++;
    if (node.analysis === 'parsed' || node.analysis === 'partial') owner.read++;
    if (node.kind === 'entry' && dirname(node.path) === owner.id) owner.ownEntries.push(node.name);
  }
  const project = projectOf(model, folder);
  const pairs = new Map<string, FolderArrow>();
  const internal = new Map<string, Relation[]>();
  const outside = new Map<string, OutsideGroup>();
  const outsideTargets = new Map<string, OutsideTarget>();
  const totals = {
    written: 0,
    between: 0,
    outside: 0,
    internal: 0,
    selfReferences: 0,
    inbound: 0,
  };
  const away = (
    kind: OutsideKind,
    edge: Relation,
    source: string,
    label: string | null,
    other?: string,
    base?: ExternalRoot,
  ) => {
    const place = base ? `${kind}\n${base.path}` : kind;
    let group = outside.get(place);
    if (!group)
      outside.set(
        place,
        (group = {
          kind,
          ...(base && { base }),
          relations: [],
          targets: [],
          sources: [],
          projects: [],
        }),
      );
    group.relations.push(edge);
    if (!group.sources.includes(source)) group.sources.push(source);
    if (other && !group.projects.includes(other)) group.projects.push(other);
    items.get(source)!.outside++;
    totals.outside++;
    if (label === null) return;
    const key = `${place}\n${edge.target}`;
    let target = outsideTargets.get(key);
    if (!target) {
      outsideTargets.set(key, (target = { id: edge.target, label, relations: 0 }));
      group.targets.push(target);
    }
    target.relations++;
  };
  const inbound = new Map<InboundKind, InboundGroup>();
  const inboundSources = new Map<string, InboundSource>();
  const inboundTargets = new Map<string, number>();
  const into = (edge: Relation) => {
    const from = byId.get(edge.source),
      to = byId.get(edge.target);
    if (!from || !to || !inventoried(from) || !inventoried(to)) return;
    if (from.listRoot) return;
    let target: FolderItem | null = null;
    if (edge.target !== folder) {
      const id = itemOf(edge.target);
      target = (id !== null && items.get(id)) || null;
      if (!target) return;
    }
    const other = from.root ?? projectOf(model, from.path);
    const kind: InboundKind = !target
      ? 'self'
      : other && other === project
        ? 'project'
        : other
          ? 'other-project'
          : 'outside';
    let group = inbound.get(kind);
    if (!group)
      inbound.set(kind, (group = { kind, relations: [], sources: [], targets: [], projects: [] }));
    group.relations.push(edge);
    const elsewhere = other && other !== project ? other : null;
    if (elsewhere && !group.projects.includes(basename(elsewhere)))
      group.projects.push(basename(elsewhere));
    const key = `${kind}\n${from.path}`;
    let source = inboundSources.get(key);
    if (!source) {
      inboundSources.set(
        key,
        (source = { id: from.path, label: writtenPath(model, from.path), relations: 0 }),
      );
      group.sources.push(source);
    }
    source.relations++;
    if (target) {
      target.inbound++;
      const pair = `${kind}\n${target.id}`;
      if (!inboundTargets.has(pair)) group.targets.push(target.id);
      inboundTargets.set(pair, (inboundTargets.get(pair) ?? 0) + 1);
    }
    totals.inbound++;
  };
  for (const edge of model.edges) {
    if (edge.kind === 'scope') continue;
    const sourceItem = itemOf(edge.source);
    const source = sourceItem ? items.get(sourceItem) : undefined;
    if (!source) {
      if (sourceItem === null && edge.source !== folder) into(edge);
      continue;
    }
    totals.written++;
    const node = byId.get(edge.target);
    const placeholder = !node || node.kind === 'unresolved' || outsideInventory.has(node.status);
    if (placeholder) {
      away(
        PLACEHOLDER[node?.status ?? 'missing'] ?? 'missing',
        edge,
        source.id,
        writtenPath(model, edge.target),
      );
      continue;
    }
    if (edge.target === folder) {
      away('self', edge, source.id, null);
      continue;
    }
    const targetItem = itemOf(edge.target);
    if (targetItem !== null) {
      const target = items.get(targetItem);
      if (!target) {
        away('unread', edge, source.id, writtenPath(model, edge.target));
        continue;
      }
      if (target === source) {
        const list = internal.get(source.id);
        if (list) list.push(edge);
        else internal.set(source.id, [edge]);
        source.internal++;
        totals.internal++;
        if (edge.source === edge.target) {
          source.selfReferences++;
          totals.selfReferences++;
        }
        continue;
      }
      const key = `${source.id}\n${target.id}`;
      let arrow = pairs.get(key);
      if (!arrow)
        pairs.set(
          key,
          (arrow = {
            id: `sum:${source.id}>${target.id}`,
            source: source.id,
            target: target.id,
            relations: [],
          }),
        );
      arrow.relations.push(edge);
      source.outgoing++;
      target.incoming++;
      totals.between++;
      continue;
    }
    const base = node.listRoot
      ? model.external?.find((item) => item.path === node.listRoot)
      : undefined;
    if (base) {
      away('listed', edge, source.id, node.relative, undefined, base);
      continue;
    }
    const other = node.root ?? projectOf(model, node.path);
    if (other && other === project) away('project', edge, source.id, writtenPath(model, node.path));
    else if (other)
      away('other-project', edge, source.id, writtenPath(model, node.path), basename(other));
    else away('outside', edge, source.id, writtenPath(model, node.path));
  }
  for (const item of items.values()) {
    const counts = referenceCounts(model, item.node);
    item.referencedBy = counts.into;
    item.pointsTo = counts.out;
    item.missingTargets = counts.missing;
  }
  const order = new Map([...items.keys()].map((id, i) => [id, i]));
  const rank = (id: string) => order.get(id) ?? -1;
  for (const group of outside.values()) {
    group.targets.sort((a, b) => b.relations - a.relations || a.label.localeCompare(b.label));
    group.sources.sort((a, b) => rank(a) - rank(b));
  }
  for (const group of inbound.values()) {
    group.sources.sort((a, b) => b.relations - a.relations || a.label.localeCompare(b.label));
    const reached = (id: string) => inboundTargets.get(`${group.kind}\n${id}`) ?? 0;
    group.targets.sort((a, b) => reached(b) - reached(a) || rank(a) - rank(b));
  }
  return {
    folder,
    project,
    items: [...items.values()],
    arrows: [...pairs.values()].sort(
      (a, b) => rank(a.source) - rank(b.source) || rank(a.target) - rank(b.target),
    ),
    internal,
    outside: OUTSIDE_ORDER.flatMap((kind) =>
      [...outside.values()].filter((group) => group.kind === kind),
    ),
    inbound: INBOUND_ORDER.filter((kind) => inbound.has(kind)).map((kind) => inbound.get(kind)!),
    totals,
  };
}

export function folderLayers(
  ids: string[],
  arrows: { source: string; target: string }[],
  entries: Set<string>,
) {
  const index = new Map(ids.map((id, i) => [id, i]));
  const next: number[][] = ids.map(() => []);
  for (const arrow of arrows) {
    const a = index.get(arrow.source),
      b = index.get(arrow.target);
    if (a !== undefined && b !== undefined && a !== b) next[a].push(b);
  }
  const component = new Array<number>(ids.length).fill(-1);
  const low = new Array<number>(ids.length).fill(0);
  const order = new Array<number>(ids.length).fill(-1);
  const stack: number[] = [];
  const onStack = new Array<boolean>(ids.length).fill(false);
  let counter = 0,
    components = 0;
  for (let start = 0; start < ids.length; start++) {
    if (order[start] >= 0) continue;
    const work: [number, number][] = [[start, 0]];
    order[start] = low[start] = counter++;
    stack.push(start);
    onStack[start] = true;
    while (work.length) {
      const frame = work[work.length - 1];
      const [v, i] = frame;
      if (i < next[v].length) {
        frame[1]++;
        const w = next[v][i];
        if (order[w] < 0) {
          order[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          work.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v], order[w]);
        continue;
      }
      work.pop();
      if (work.length) {
        const parent = work[work.length - 1][0];
        low[parent] = Math.min(low[parent], low[v]);
      }
      if (low[v] === order[v]) {
        let w: number;
        do {
          w = stack.pop()!;
          onStack[w] = false;
          component[w] = components;
        } while (w !== v);
        components++;
      }
    }
  }
  const forward: Set<number>[] = Array.from({ length: components }, () => new Set());
  const backward: Set<number>[] = Array.from({ length: components }, () => new Set());
  next.forEach((targets, a) =>
    targets.forEach((b) => {
      if (component[a] !== component[b]) {
        forward[component[a]].add(component[b]);
        backward[component[b]].add(component[a]);
      }
    }),
  );
  const first = new Set<number>();
  for (let c = 0; c < components; c++) if (!backward[c].size) first.add(c);
  ids.forEach((id, i) => entries.has(id) && first.add(component[i]));
  const queue = [...first];
  for (let i = 0; i < queue.length; i++)
    for (const up of backward[queue[i]])
      if (!first.has(up)) {
        first.add(up);
        queue.push(up);
      }
  const distance = new Array<number>(components).fill(Infinity);
  const bfs = [...first];
  bfs.forEach((c) => (distance[c] = 0));
  for (let i = 0; i < bfs.length; i++)
    for (const down of forward[bfs[i]])
      if (distance[down] === Infinity) {
        distance[down] = distance[bfs[i]] + 1;
        bfs.push(down);
      }
  const layer = new Array<number>(components).fill(0);
  const pending = backward.map((set) => set.size);
  const ready = pending.flatMap((count, c) => (count ? [] : [c]));
  for (let i = 0; i < ready.length; i++) {
    const c = ready[i];
    if (!first.has(c)) layer[c] = Math.max(layer[c], distance[c] === Infinity ? 1 : distance[c]);
    for (const down of forward[c]) {
      layer[down] = Math.max(layer[down], layer[c]);
      if (--pending[down] === 0) ready.push(down);
    }
  }
  return new Map(ids.map((id, i) => [id, layer[component[i]]]));
}

export type Geometry = {
  cardWidth: number;
  cardHeight: number;
  corridor: number;
  gap: number;
  lanes: number;
  numbered: number;
};
export const WIDE: Geometry = {
  cardWidth: 252,
  cardHeight: 58,
  corridor: 108,
  gap: 16,
  lanes: 16,
  numbered: 320,
};
export const NARROW: Geometry = {
  cardWidth: 216,
  cardHeight: 58,
  corridor: 80,
  gap: 14,
  lanes: 12,
  numbered: 200,
};

const PASS = 8;
const ENTRY_ROWS = 4;
const LABEL = 24;
export const OUTSIDE_BOX = { pad: 10, title: 24, kind: 20, target: 17, more: 16, from: 18, gap: 6 };
export const OUTSIDE_TARGETS_SHOWN = 2;
export function outsideBoxHeight(groups: OutsideGroup[]) {
  const { pad, title, kind, target, more, from, gap } = OUTSIDE_BOX;
  return (
    pad * 2 +
    title +
    groups.reduce(
      (sum, group) =>
        sum +
        gap +
        kind +
        Math.min(OUTSIDE_TARGETS_SHOWN, group.targets.length) * target +
        (group.targets.length > OUTSIDE_TARGETS_SHOWN ? more : 0) +
        from,
      0,
    )
  );
}

export function inboundBoxHeight(groups: InboundGroup[]) {
  const { pad, title, kind, target, more, from, gap } = OUTSIDE_BOX;
  return (
    pad * 2 +
    title +
    groups.reduce(
      (sum, group) =>
        sum +
        gap +
        kind +
        Math.min(OUTSIDE_TARGETS_SHOWN, group.sources.length) * target +
        (group.sources.length > OUTSIDE_TARGETS_SHOWN ? more : 0) +
        (group.targets.length ? from : 0),
      0,
    )
  );
}

const INBOUND_ABOVE = 48;
export const GRID_ROWS = 6;
const LOOSE_GAP = 60;

function gridCells(count: number): [number, number][] {
  const columns = Math.ceil(count / GRID_ROWS);
  const rows = columns ? Math.ceil(count / columns) : 0;
  const fuller = count % columns || columns;
  return Array.from({ length: count }, (_, i) =>
    i < fuller * rows
      ? [Math.floor(i / rows), i % rows]
      : [fuller + Math.floor((i - fuller * rows) / (rows - 1)), (i - fuller * rows) % (rows - 1)],
  );
}

const PORT_PAD = 10;
const PORT_PITCH = 6;
const PORT_SPREAD = 20;
const STUB_ROOM = 11;
const STUB_ALONE = 19;
const TRACK = 8;
const EDGE = 12;
export const ARROW_HEAD = 7;
const TOUCH = 5;
const RADIUS = 8;
const FACING = TOUCH + RADIUS;
const OUTER = 6;
const BUS_INSET = 4;
const STEP = 16;
export const NUMBER_HEIGHT = 16;
export const numberWidth = (count: number) => 10 + Math.ceil(6.5 * String(count).length);
export const arrowStroke = (count: number) =>
  Math.round(Math.min(3.5, 1.2 + 1.15 * Math.log10(Math.max(1, count))) * 10) / 10;

export type CardPlace = {
  id: string;
  column: number;
  x: number;
  y: number;
  height: number;
  group: 'entry' | 'source' | 'cited' | 'loose';
};

export type LooseBlock = {
  cards: CardPlace[];
  rule: { x: number; y: number; width: number; height: number };
  left: number;
  top: number;
  width: number;
  height: number;
};

export type ColumnPlace = { column: number; x: number };

export type NumberBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  quiet: boolean;
};
export type Route = {
  arrow: FolderArrow;
  d: string;
  points: [number, number][];
  label: NumberBox | null;
  stroke: number;
  shape: 'next' | 'skip' | 'same';
  sourceColumn: number;
  targetColumn: number;
  waits?: boolean;
};
export type FolderLayout = {
  geometry: Geometry;
  cards: CardPlace[];
  columns: ColumnPlace[];
  routes: Route[];
  outsideBox: { x: number; y: number; width: number; height: number } | null;
  inboundBox: { x: number; y: number; width: number; height: number } | null;
  left: number;
  top: number;
  width: number;
  height: number;
  grid: boolean;
  linked: string[];
  shown: string[];
  omitted: string[];
  unlinked: string[];
  loose: string[];
  looseOmitted: string[];
  blocks: { right: LooseBlock; below: LooseBlock } | null;
  hidden: number;
  undrawn: FolderArrow[];
  quiet: number;
  crossings: number;
};

type Slot = {
  id: string;
  kind: 'card' | 'pass' | 'label';
  column: number;
  height: number;
  y: number;
  up: Slot[];
  down: Slot[];
  weight: number;
};

type End = {
  slot: Slot;
  edge: 'L' | 'R';
  y: number;
  net: Net;
  hop: Hop;
  other: End;
  index: number;
  room: number;
};

type Hop = { channel: number; from: End; to: End; loop: boolean; track: number; x: number };
type Net = {
  arrow: FolderArrow;
  rank: number;
  shape: Route['shape'];
  hops: Hop[];
  count: number;
  width: number;
  stub: End | null;
  lane: Hop | null;
  laneY: number;
};
type Line = 'L:out' | 'L:into' | 'R:into' | 'R:out';
type Channel = {
  left: number;
  width: number;
  marginLeft: number;
  marginRight: number;
  tracks: number[];
  zone: { L: number; R: number };
  turns: { L: number; R: number };
  lines: Partial<Record<Line, number>>;
  busRoom: number;
};

const layoutCache: Cache<FolderLayout> = new WeakMap();

export function folderLayout(
  model: Model,
  folder: string,
  geometry: Geometry = WIDE,
  limit = FOLDER_MAP_LIMIT,
): FolderLayout {
  return cached(layoutCache, model, `${geometry.cardWidth}\n${limit}\n${folder}`, () =>
    layoutSums(folderSums(model, folder), geometry, limit),
  );
}

export function hasFolderCard(model: Model, folder: string, id: string, loose = true) {
  const layout = folderLayout(model, folder);
  return layout.shown.includes(id) || (loose && layout.loose.includes(id));
}

export function loosePlace(layout: FolderLayout, width: number, least: number): 'right' | 'below' {
  if (!layout.blocks) return 'right';
  const whole = layout.blocks.right.width;
  const zoom = Math.max(least, Math.min(1, width / whole));
  return whole * zoom <= width + 0.5 ? 'right' : 'below';
}

type Focus = { card: (id: string) => Route[]; arrow: (id: string) => Route | null };
const focusCache = new WeakMap<FolderLayout, Focus>();

export function folderFocus(layout: FolderLayout, id: string): Route[] {
  return focusCache.get(layout)?.card(id) ?? [];
}

export function folderArrowFocus(layout: FolderLayout, id: string): Route | null {
  return focusCache.get(layout)?.arrow(id) ?? null;
}

function place(
  slots: Slot[],
  wish: (slot: Slot) => number,
  separation: (a: Slot, b: Slot) => number,
) {
  const offsets: number[] = [];
  let offset = 0;
  slots.forEach((slot, i) => {
    if (i) offset += slots[i - 1].height + separation(slots[i - 1], slot);
    offsets.push(offset);
  });
  const blocks: { value: number; weight: number; count: number }[] = [];
  slots.forEach((slot, i) => {
    blocks.push({ value: wish(slot) - offsets[i], weight: slot.weight, count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1],
        before = blocks[blocks.length - 2];
      if (before.value <= last.value) break;
      const weight = before.weight + last.weight;
      before.value = (before.value * before.weight + last.value * last.weight) / weight;
      before.weight = weight;
      before.count += last.count;
      blocks.pop();
    }
  });
  let i = 0;
  for (const block of blocks)
    for (let k = 0; k < block.count; k++, i++) slots[i].y = block.value + offsets[i];
}

const round = (value: number) => Math.round(value * 100) / 100;

function corners(points: [number, number][]) {
  const kept: [number, number][] = [];
  for (const point of points) {
    const last = kept[kept.length - 1];
    if (last && Math.abs(last[0] - point[0]) < 0.01 && Math.abs(last[1] - point[1]) < 0.01)
      continue;
    const before = kept[kept.length - 2];
    if (
      before &&
      ((Math.abs(before[0] - last[0]) < 0.01 && Math.abs(last[0] - point[0]) < 0.01) ||
        (Math.abs(before[1] - last[1]) < 0.01 && Math.abs(last[1] - point[1]) < 0.01))
    )
      kept[kept.length - 1] = point;
    else kept.push([point[0], point[1]]);
  }
  return kept;
}
function roundedPath(points: [number, number][]) {
  const kept = corners(points);
  let d = `M ${round(kept[0][0])},${round(kept[0][1])}`;
  for (let i = 1; i < kept.length; i++) {
    const [x, y] = kept[i];
    if (i === kept.length - 1) {
      d += ` L ${round(x)},${round(y)}`;
      break;
    }
    const [px, py] = kept[i - 1],
      [nx, ny] = kept[i + 1];
    const before = Math.hypot(x - px, y - py),
      after = Math.hypot(nx - x, ny - y);
    const r = Math.min(RADIUS, before / 2, after / 2);
    const ax = x - ((x - px) / before) * r,
      ay = y - ((y - py) / before) * r;
    const bx = x + ((nx - x) / after) * r,
      by = y + ((ny - y) / after) * r;
    d += ` L ${round(ax)},${round(ay)} Q ${round(x)},${round(y)} ${round(bx)},${round(by)}`;
  }
  return d;
}

type Box = { left: number; top: number; right: number; bottom: number };
const meets = (a: Box, b: Box) =>
  a.left < b.right - 0.5 &&
  b.left < a.right - 0.5 &&
  a.top < b.bottom - 0.5 &&
  b.top < a.bottom - 0.5;
type Segment = { x1: number; y1: number; x2: number; y2: number; pad: number };

function crosses(box: Box, s: Segment) {
  const left = box.left + 0.5 - s.pad,
    right = box.right - 0.5 + s.pad,
    top = box.top + 0.5 - s.pad,
    bottom = box.bottom - 0.5 + s.pad;
  const dx = s.x2 - s.x1,
    dy = s.y2 - s.y1;
  let t0 = 0,
    t1 = 1;
  for (const [p, q] of [
    [-dx, s.x1 - left],
    [dx, right - s.x1],
    [-dy, s.y1 - top],
    [dy, bottom - s.y1],
  ]) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return true;
}

function segmentsOf(route: Route): Segment[] {
  const kept = corners(route.points);
  const pad = route.stroke / 2;
  const segments: Segment[] = [];
  for (let i = 1; i < kept.length; i++)
    segments.push({ x1: kept[i - 1][0], y1: kept[i - 1][1], x2: kept[i][0], y2: kept[i][1], pad });
  for (let i = 1; i + 1 < kept.length; i++) {
    const [px, py] = kept[i - 1],
      [x, y] = kept[i],
      [nx, ny] = kept[i + 1];
    const before = Math.hypot(x - px, y - py),
      after = Math.hypot(nx - x, ny - y);
    const r = Math.min(RADIUS, before / 2, after / 2);
    segments.push({
      x1: x - ((x - px) / before) * r,
      y1: y - ((y - py) / before) * r,
      x2: x + ((nx - x) / after) * r,
      y2: y + ((ny - y) / after) * r,
      pad,
    });
  }
  const [ax, ay] = kept[kept.length - 2] ?? kept[0],
    [bx, by] = kept[kept.length - 1];
  const length = Math.hypot(bx - ax, by - ay) || 1;
  segments.push({
    x1: bx,
    y1: by,
    x2: bx + ((bx - ax) / length) * ARROW_HEAD,
    y2: by + ((by - ay) / length) * ARROW_HEAD,
    pad: ARROW_HEAD / 2,
  });
  return segments;
}

function inboundPlace(sums: FolderSums, cardWidth: number) {
  if (!sums.inbound.length) return null;
  const height = inboundBoxHeight(sums.inbound);
  return { x: 0, y: -INBOUND_ABOVE - height, width: cardWidth, height };
}

function gridLayout(sums: FolderSums, geometry: Geometry, limit: number): FolderLayout {
  const { cardWidth, cardHeight, corridor, gap } = geometry;
  let chosen = sums.items;
  if (chosen.length > limit) {
    const weight = (item: FolderItem) => item.internal + item.outside + item.inbound;
    const position = new Map(sums.items.map((item, i) => [item.id, i]));
    const kept = new Set(
      [...sums.items]
        .sort((a, b) => weight(b) - weight(a) || position.get(a.id)! - position.get(b.id)!)
        .slice(0, limit)
        .map((item) => item.id),
    );
    chosen = sums.items.filter((item) => kept.has(item.id));
  }
  const shownSet = new Set(chosen.map((item) => item.id));
  const columnCount = Math.ceil(chosen.length / GRID_ROWS);
  const cells = gridCells(chosen.length);
  const lefts = Array.from({ length: columnCount }, (_, c) => c * (cardWidth + corridor));
  const cards: CardPlace[] = chosen.map((item, i) => {
    const [column, row] = cells[i];
    return {
      id: item.id,
      column,
      x: lefts[column],
      y: row * (cardHeight + gap),
      height: cardHeight,
      group: item.node.kind === 'entry' ? 'entry' : 'cited',
    };
  });
  let bottom = Math.max(0, ...cards.map((card) => card.y + card.height));
  let outsideBox: FolderLayout['outsideBox'] = null;
  if (sums.outside.length && columnCount) {
    const last = cards.filter((card) => card.column === columnCount - 1);
    const height = outsideBoxHeight(sums.outside);
    outsideBox = {
      x: lefts[columnCount - 1],
      y: Math.max(...last.map((card) => card.y + card.height)) + 28,
      width: cardWidth,
      height,
    };
    bottom = Math.max(bottom, outsideBox.y + height);
  }
  const inboundBox = columnCount ? inboundPlace(sums, cardWidth) : null;
  const top = inboundBox?.y ?? 0;
  return {
    geometry,
    cards,
    columns: lefts.map((x, column) => ({ column, x })),
    routes: [],
    outsideBox,
    inboundBox,
    left: 0,
    top,
    width: columnCount ? columnCount * cardWidth + (columnCount - 1) * corridor : 0,
    height: bottom - top,
    grid: true,
    linked: [],
    shown: chosen.map((item) => item.id),
    omitted: sums.items.filter((item) => !shownSet.has(item.id)).map((item) => item.id),
    unlinked: [],
    loose: [],
    looseOmitted: [],
    blocks: null,
    hidden: 0,
    undrawn: [],
    quiet: 0,
    crossings: 0,
  };
}

function layoutSums(sums: FolderSums, geometry: Geometry, limit: number): FolderLayout {
  if (!sums.arrows.length && sums.items.length) return gridLayout(sums, geometry, limit);
  const { cardWidth, cardHeight, corridor, gap } = geometry;
  const byItem = new Map(sums.items.map((item) => [item.id, item]));
  const linkedSet = new Set(sums.arrows.flatMap((arrow) => [arrow.source, arrow.target]));
  const linked = sums.items.filter((item) => linkedSet.has(item.id)).map((item) => item.id);
  const unlinked = sums.items.filter((item) => !linkedSet.has(item.id)).map((item) => item.id);
  const entries = new Set(linked.filter((id) => byItem.get(id)!.node.kind === 'entry'));
  let shown = linked;
  if (linked.length > limit) {
    const layers = folderLayers(linked, sums.arrows, entries);
    const weight = (id: string) => byItem.get(id)!.incoming + byItem.get(id)!.outgoing;
    const position = new Map(linked.map((id, i) => [id, i]));
    const chosen = new Set(
      [...linked]
        .sort(
          (a, b) =>
            Number(entries.has(b)) - Number(entries.has(a)) ||
            weight(b) - weight(a) ||
            layers.get(a)! - layers.get(b)! ||
            position.get(a)! - position.get(b)!,
        )
        .slice(0, limit),
    );
    shown = linked.filter((id) => chosen.has(id));
  }
  const shownSet = new Set(shown);
  const omitted = linked.filter((id) => !shownSet.has(id));
  const entry = (id: string) => byItem.get(id)!.node.kind === 'entry';
  const looseOrder = [...unlinked.filter(entry), ...unlinked.filter((id) => !entry(id))];
  const room = Math.max(0, limit - shown.length);
  const loose = looseOrder.slice(0, room);
  const looseOmitted = looseOrder.slice(room);
  const arrows = sums.arrows.filter((a) => shownSet.has(a.source) && shownSet.has(a.target));
  const hidden = sums.arrows
    .filter((a) => !shownSet.has(a.source) || !shownSet.has(a.target))
    .reduce((sum, a) => sum + a.relations.length, 0);
  const layers = folderLayers(shown, arrows, entries);
  const columnCount = shown.length ? Math.max(...shown.map((id) => layers.get(id)!)) + 1 : 0;
  const group = (id: string): CardPlace['group'] =>
    entries.has(id) ? 'entry' : layers.get(id) === 0 ? 'source' : 'cited';
  const nameOf = (id: string) => byItem.get(id)?.node.name ?? id;
  const name = (s: Slot) => nameOf(s.id);
  const middle = (s: Slot) => s.y + s.height / 2;
  const crossing = Array.from({ length: columnCount + 1 }, () => 0);
  for (const arrow of arrows)
    for (let c = layers.get(arrow.source)! + 1; c <= layers.get(arrow.target)!; c++) crossing[c]++;
  const loopsLeft = (column: number) => crossing[column] < crossing[column + 1];
  const loopChannel = (column: number) => (loopsLeft(column) ? column : column + 1);
  const channelsOf = (arrow: FolderArrow) => {
    const from = layers.get(arrow.source)!,
      to = layers.get(arrow.target)!;
    return from === to
      ? [loopChannel(from)]
      : Array.from({ length: to - from }, (_, i) => from + 1 + i);
  };

  // Order cards using every edge so revealing hidden arrows cannot move the cards.
  const columns: Slot[][] = Array.from({ length: columnCount }, () => []);
  const slots = new Map<string, Slot>();
  const slot = (id: string, kind: Slot['kind'], column: number, height: number, weight: number) => {
    const made: Slot = { id, kind, column, height, y: 0, up: [], down: [], weight };
    columns[column].push(made);
    slots.set(id, made);
    return made;
  };
  for (const id of shown) slot(id, 'card', layers.get(id)!, cardHeight, 1);
  const chains = new Map<string, Slot[]>();
  for (const arrow of arrows) {
    const from = layers.get(arrow.source)!,
      to = layers.get(arrow.target)!;
    if (from === to) continue;
    const chain = [slots.get(arrow.source)!];
    for (let column = from + 1; column < to; column++)
      chain.push(slot(`pass:${arrow.id}:${column}`, 'pass', column, PASS, 0.5));
    chain.push(slots.get(arrow.target)!);
    for (let i = 1; i < chain.length; i++) {
      chain[i - 1].down.push(chain[i]);
      chain[i].up.push(chain[i - 1]);
    }
    chains.set(arrow.id, chain);
  }
  const rankInGroup = (s: Slot) =>
    s.kind === 'card' ? ['entry', 'source', 'cited'].indexOf(group(s.id)) : 2;
  columns.forEach((column) =>
    column.sort((a, b) => rankInGroup(a) - rankInGroup(b) || name(a).localeCompare(name(b))),
  );
  const position = new Map<Slot, number>();
  const index = () => columns.forEach((column) => column.forEach((s, i) => position.set(s, i)));
  index();
  const crossingsOf = () => {
    let total = 0;
    for (let c = 0; c + 1 < columns.length; c++) {
      const segments: [number, number][] = [];
      for (const s of columns[c])
        for (const d of s.down) segments.push([position.get(s)!, position.get(d)!]);
      for (let i = 0; i < segments.length; i++)
        for (let j = i + 1; j < segments.length; j++)
          if ((segments[i][0] - segments[j][0]) * (segments[i][1] - segments[j][1]) < 0) total++;
    }
    return total;
  };
  const sweep = (c: number, side: 'up' | 'down') => {
    const column = columns[c];
    const centre = new Map<Slot, number>();
    for (const s of column) {
      const near = s[side];
      centre.set(
        s,
        near.length
          ? near.reduce((sum, n) => sum + position.get(n)!, 0) / near.length
          : position.get(s)!,
      );
    }
    column.sort(
      (a, b) =>
        (c === 0 ? rankInGroup(a) - rankInGroup(b) : 0) ||
        centre.get(a)! - centre.get(b)! ||
        position.get(a)! - position.get(b)!,
    );
    column.forEach((s, i) => position.set(s, i));
  };
  // Later barycentric sweeps can add crossings.
  let best = crossingsOf();
  let bestOrder = columns.map((column) => [...column]);
  for (let round = 0; round < 6 && best > 0; round++) {
    for (let c = 1; c < columns.length; c++) sweep(c, 'up');
    for (let c = columns.length - 2; c >= 0; c--) sweep(c, 'down');
    const found = crossingsOf();
    if (found < best) {
      best = found;
      bestOrder = columns.map((column) => [...column]);
    }
  }
  bestOrder.forEach((order, c) => (columns[c] = order));
  index();
  const pairCost = (u: Slot, v: Slot) => {
    let cost = 0;
    for (const side of ['up', 'down'] as const)
      for (const a of u[side])
        for (const b of v[side]) if (position.get(a)! > position.get(b)!) cost++;
    return cost;
  };
  for (let round = 0, changed = true; changed && round < 12; round++) {
    changed = false;
    columns.forEach((column, c) => {
      for (let i = 0; i + 1 < column.length; i++) {
        const u = column[i],
          v = column[i + 1];
        if (c === 0 && rankInGroup(u) !== rankInGroup(v)) continue;
        if (pairCost(v, u) < pairCost(u, v)) {
          column[i] = v;
          column[i + 1] = u;
          position.set(v, i);
          position.set(u, i + 1);
          changed = true;
        }
      }
    });
  }
  if (crossingsOf() > best) {
    bestOrder.forEach((order, c) => (columns[c] = order));
    index();
  }
  index();
  let othersLabel: Slot | null = null;
  // On compact cards the gap between the entries and other sources
  // takes space away from the last row under the map controls.
  if (columns.length && cardWidth >= NARROW.cardWidth) {
    const first = columns[0].findIndex((s) => s.kind === 'card' && group(s.id) === 'source');
    if (first > 0 && entries.size) {
      othersLabel = {
        id: 'label:others',
        kind: 'label',
        column: 0,
        height: LABEL,
        y: 0,
        up: [],
        down: [],
        weight: 0.001,
      };
      columns[0].splice(first, 0, othersLabel);
    }
  }

  const separation = (a: Slot, b: Slot) =>
    a.kind === 'card' && b.kind === 'card' ? gap : a.kind === 'label' || b.kind === 'label' ? 6 : 8;
  const stack = (column: Slot[]) =>
    column.forEach((s, i) => {
      s.y = i ? column[i - 1].y + column[i - 1].height + separation(column[i - 1], s) : 0;
    });
  const extent = (column: Slot[]) =>
    column.length ? column[column.length - 1].y + column[column.length - 1].height : 0;
  const heights = () => {
    columns.forEach(stack);
    const anchor = columns.reduce(
      (tallest, column, c) => (extent(column) > extent(columns[tallest]) ? c : tallest),
      0,
    );
    for (let round = 0; round < 4; round++) {
      const order = [
        ...Array.from({ length: columns.length }, (_, c) => c).filter((c) => c > anchor),
        ...Array.from({ length: columns.length }, (_, c) => c)
          .filter((c) => c < anchor)
          .reverse(),
      ];
      for (const c of order) {
        const column = columns[c];
        const wishes = new Map<Slot, number>();
        for (const s of column) {
          const near = [...s.up, ...s.down];
          wishes.set(
            s,
            near.length
              ? near.reduce((sum, n) => sum + middle(n), 0) / near.length - s.height / 2
              : s.y,
          );
          if (s.kind === 'card' && entries.has(s.id))
            wishes.set(s, Math.min(wishes.get(s)!, ENTRY_ROWS * (cardHeight + gap)));
        }
        column.forEach((s, i) => {
          if (s.kind === 'label' && column[i + 1])
            wishes.set(s, wishes.get(column[i + 1])! - s.height - separation(s, column[i + 1]));
        });
        place(column, (s) => wishes.get(s)!, separation);
      }
    }
    const top = Math.min(0, ...columns.map((column) => (column.length ? column[0].y : 0)));
    for (const column of columns) for (const s of column) s.y -= top;
  };

  heights();
  const lengthOf = new Map(
    arrows.map((arrow) => {
      const a = slots.get(arrow.source)!,
        b = slots.get(arrow.target)!;
      const apart = Math.abs(b.column - a.column);
      const across = apart ? apart * corridor + (apart - 1) * cardWidth : 0;
      return [arrow, Math.round(Math.abs(middle(a) - middle(b)) + across)];
    }),
  );
  const ranked = [...arrows].sort(
    (a, b) =>
      b.relations.length - a.relations.length ||
      lengthOf.get(a)! - lengthOf.get(b)! ||
      nameOf(a.source).localeCompare(nameOf(b.source)) ||
      nameOf(a.target).localeCompare(nameOf(b.target)),
  );
  const rankOf = new Map(ranked.map((arrow, i) => [arrow, i]));
  const load = Array.from({ length: columnCount + 1 }, () => 0);
  const atRest = new Set<FolderArrow>();
  for (const arrow of ranked) {
    const through = channelsOf(arrow);
    if (through.some((c) => load[c] >= geometry.lanes)) continue;
    through.forEach((c) => load[c]++);
    atRest.add(arrow);
  }

  const nets: Net[] = [];
  const sides = new Map<string, End[]>();
  const sideOf = (e: End) => sides.get(`${e.edge}\n${e.slot.id}`)!;
  const hop = (net: Net, channel: number, a: Slot, b: Slot, loop: boolean) => {
    const edges: ['L' | 'R', 'L' | 'R'] = loop
      ? loopsLeft(a.column)
        ? ['R', 'R']
        : ['L', 'L']
      : ['L', 'R'];
    const made = { channel, loop, track: -1, x: 0 } as Hop;
    const end = (s: Slot, edge: 'L' | 'R') => {
      const e = { slot: s, edge, y: 0, net, hop: made, index: 0, room: -1 } as End;
      if (s.kind === 'card') {
        const key = `${edge}\n${s.id}`;
        const list = sides.get(key);
        if (list) list.push(e);
        else sides.set(key, [e]);
      }
      return e;
    };
    made.from = end(a, edges[0]);
    made.to = end(b, edges[1]);
    made.from.other = made.to;
    made.to.other = made.from;
    net.hops.push(made);
  };
  for (const arrow of arrows) {
    if (!atRest.has(arrow)) continue;
    const chain = chains.get(arrow.id);
    const count = arrow.relations.length;
    const net: Net = {
      arrow,
      rank: rankOf.get(arrow)!,
      shape: !chain ? 'same' : chain.length > 2 ? 'skip' : 'next',
      hops: [],
      count,
      width: numberWidth(count),
      stub: null,
      lane: null,
      laneY: 0,
    };
    if (!chain) {
      const source = slots.get(arrow.source)!;
      hop(net, loopChannel(source.column), source, slots.get(arrow.target)!, true);
    } else
      for (let i = 1; i < chain.length; i++)
        hop(net, chain[i - 1].column + 1, chain[i - 1], chain[i], false);
    nets.push(net);
  }
  for (const list of sides.values()) {
    const s = list[0].slot;
    s.height = Math.max(s.height, 2 * PORT_PAD + (list.length - 1) * PORT_PITCH);
  }

  heights();

  for (const list of sides.values()) {
    const s = list[0].slot;
    const here = middle(s);
    const rank = (e: End): [number, number] => {
      const there = middle(e.other.slot);
      if (!e.hop.loop) return [1, there];
      return there < here ? [0, here - there] : [2, there - here];
    };
    list.sort((a, b) => {
      const [groupA, keyA] = rank(a),
        [groupB, keyB] = rank(b);
      if (groupA !== groupB) return groupA - groupB;
      const ids = a.net.arrow.id.localeCompare(b.net.arrow.id);
      return groupA === 2 ? keyB - keyA || -ids : keyA - keyB || ids;
    });
    const pitch =
      list.length > 1 ? Math.min(PORT_SPREAD, (s.height - 2 * PORT_PAD) / (list.length - 1)) : 0;
    list.forEach((e, i) => {
      e.index = i;
      e.y = here + (i - (list.length - 1) / 2) * pitch;
    });
  }
  const channelHops: Hop[][] = Array.from({ length: columnCount + 1 }, () => []);
  for (const net of nets)
    for (const h of net.hops) {
      channelHops[h.channel].push(h);
      for (const e of [h.from, h.to]) if (e.slot.kind !== 'card') e.y = middle(e.slot);
    }
  const within = (e: End, y: number) =>
    y >= e.slot.y + PORT_PAD && y <= e.slot.y + e.slot.height - PORT_PAD;
  const alone = (e: End) => e.slot.kind === 'card' && sideOf(e).length === 1;
  const clear = (h: Hop, y: number) =>
    channelHops[h.channel].every(
      (o) =>
        o.from.net === h.from.net ||
        (Math.abs(o.from.y - y) >= TOUCH && Math.abs(o.to.y - y) >= TOUCH),
    );
  for (const net of nets)
    for (const h of net.hops) {
      if (h.loop) continue;
      if (alone(h.to) && within(h.to, h.from.y) && clear(h, h.from.y)) h.to.y = h.from.y;
      else if (alone(h.from) && within(h.from, h.to.y) && clear(h, h.to.y)) h.from.y = h.to.y;
    }
  const straight = (h: Hop) => !h.loop && Math.abs(h.from.y - h.to.y) <= 0.5;
  for (const hops of channelHops) {
    const ends = hops.flatMap((h) => [h.from, h.to]);
    const left = ends.filter((e) => e.edge === 'L');
    const right = ends
      .filter((e) => e.edge === 'R' && e.slot.kind === 'card' && !straight(e.hop))
      .sort((a, b) => a.y - b.y || a.net.arrow.id.localeCompare(b.net.arrow.id));
    for (const r of right) {
      const clash = (y: number) => left.some((l) => l.net !== r.net && Math.abs(l.y - y) < TOUCH);
      if (!clash(r.y)) continue;
      const list = sideOf(r);
      const above = list[r.index - 1],
        below = list[r.index + 1];
      const low = above ? above.y + TOUCH : r.slot.y + PORT_PAD,
        high = below ? below.y - TOUCH : r.slot.y + r.slot.height - PORT_PAD;
      const fits = (y: number) => y >= low && y <= high && !clash(y);
      for (let d = 1; d <= 14; d++) {
        if (fits(r.y + d)) {
          r.y += d;
          break;
        }
        if (fits(r.y - d)) {
          r.y -= d;
          break;
        }
      }
    }
  }
  for (const list of sides.values())
    list.forEach((e, i) => {
      e.room = Math.min(
        i ? e.y - list[i - 1].y : Infinity,
        i + 1 < list.length ? list[i + 1].y - e.y : Infinity,
      );
    });

  const waiting = new Set<Net>();
  const lanes: number[] = Array.from({ length: columnCount + 1 }, () => 0);
  const worse = (a: Net, b: Net) => (a.rank > b.rank ? a : b);
  const assign = (channel: number): Net | null => {
    const hops = channelHops[channel].filter((h) => !waiting.has(h.from.net));
    for (const h of hops) h.track = -1;
    const ends = hops.flatMap((h) => [h.from, h.to]);
    const leftOf = new Map<Hop, Hop[]>();
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        const p = ends[i],
          q = ends[j];
        if (p.net === q.net || Math.abs(p.y - q.y) >= FACING) continue;
        const shared = p.edge === q.edge || straight(p.hop) || straight(q.hop);
        if (shared && Math.abs(p.y - q.y) < TOUCH) return worse(p.net, q.net);
        if (shared) continue;
        const [l, r] = p.edge === 'L' ? [p, q] : [q, p];
        const list = leftOf.get(r.hop);
        if (!list) leftOf.set(r.hop, [l.hop]);
        else if (!list.includes(l.hop)) list.push(l.hop);
      }
    type Item = { hop: Hop; low: number; high: number; left: number[]; right: number[] };
    const items: Item[] = hops
      .filter((h) => !straight(h))
      .map((h) => ({
        hop: h,
        low: Math.min(h.from.y, h.to.y),
        high: Math.max(h.from.y, h.to.y),
        left: [h.from, h.to].filter((e) => e.edge === 'L').map((e) => e.y),
        right: [h.from, h.to].filter((e) => e.edge === 'R').map((e) => e.y),
      }));
    const inside = (y: number, item: Item) => y > item.low + 0.5 && y < item.high - 0.5;
    const cost = (a: Item, b: Item) =>
      a.right.filter((y) => inside(y, b)).length + b.left.filter((y) => inside(y, a)).length;
    const wish = items.map((a) => items.map((b) => (a === b ? 0 : cost(a, b) - cost(b, a))));
    const score = wish.map((row) => row.reduce((sum, value) => sum + value, 0));
    const pending = new Set(items.map((_, i) => i));
    const placed = new Set<Hop>();
    const before: Item[] = [];
    const blocked = (h: Hop) => (leftOf.get(h) ?? []).find((l) => !placed.has(l));
    let count = 0;
    while (pending.size) {
      let next = -1;
      for (const i of pending)
        if (
          !blocked(items[i].hop) &&
          (next < 0 ||
            score[i] < score[next] ||
            (score[i] === score[next] &&
              (items[i].low - items[next].low ||
                items[i].hop.from.net.arrow.id.localeCompare(items[next].hop.from.net.arrow.id)) <
                0))
        )
          next = i;
      if (next < 0) {
        let at = items[pending.values().next().value!].hop;
        const seen = new Set<Hop>();
        while (!seen.has(at)) {
          seen.add(at);
          at = blocked(at)!;
        }
        let out = at.from.net;
        for (let k = blocked(at)!; k !== at; k = blocked(k)!) out = worse(out, k.from.net);
        return out;
      }
      pending.delete(next);
      for (const i of pending) score[i] -= wish[i][next];
      const item = items[next];
      let track = 0;
      for (const done of before)
        if (done.low - RADIUS < item.high && item.low - RADIUS < done.high)
          track = Math.max(track, done.hop.track + 1);
      item.hop.track = track;
      count = Math.max(count, track + 1);
      placed.add(item.hop);
      before.push(item);
    }
    lanes[channel] = count;
    return null;
  };
  for (;;) {
    let found: Net | null = null;
    for (let c = 0; c <= columnCount && !found; c++) found = assign(c);
    if (!found) break;
    waiting.add(found);
  }
  const live = nets.filter((net) => !waiting.has(net));
  const liveHops = channelHops.map((hops) => hops.filter((h) => !waiting.has(h.from.net)));

  const widths = lanes.map((count) => Array.from({ length: count }, () => TRACK));
  for (const net of [...live].sort((a, b) => a.rank - b.rank)) {
    if (net.count < 2) continue;
    const first = net.hops[0].from,
      last = net.hops[net.hops.length - 1].to;
    net.stub = last.room >= STUB_ROOM ? last : first.room >= STUB_ROOM ? first : null;
    if (net.stub) continue;
    let lane: Hop | null = null;
    for (const h of net.hops) {
      const run = Math.abs(h.from.y - h.to.y);
      if (
        h.track >= 0 &&
        run >= NUMBER_HEIGHT + 6 &&
        (!lane || run > Math.abs(lane.from.y - lane.to.y))
      )
        lane = h;
    }
    if (!lane) continue;
    const crossed: number[] = [];
    for (const other of liveHops[lane.channel]) {
      if (other === lane) continue;
      for (const e of [other.from, other.to])
        if (
          other.track < 0 ||
          (e.edge === 'L' ? other.track > lane.track : other.track < lane.track)
        )
          crossed.push(e.y);
    }
    const low = Math.min(lane.from.y, lane.to.y) + NUMBER_HEIGHT / 2 + 2,
      high = Math.max(lane.from.y, lane.to.y) - NUMBER_HEIGHT / 2 - 2;
    const mid = (lane.from.y + lane.to.y) / 2;
    const free = (y: number) =>
      y >= low && y <= high && crossed.every((c) => Math.abs(c - y) >= NUMBER_HEIGHT / 2 + 3);
    let y: number | null = null;
    for (let d = 0; d <= high - low && y === null; d += 2)
      y = free(mid + d) ? mid + d : free(mid - d) ? mid - d : null;
    if (y === null) continue;
    const tracks = widths[lane.channel];
    const wide = Math.max(tracks[lane.track], net.width + 6);
    if (tracks.reduce((sum, w) => sum + w, 0) - tracks[lane.track] + wide > geometry.numbered)
      continue;
    tracks[lane.track] = wide;
    net.lane = lane;
    net.laneY = y;
  }
  const waits = (net: Net) => net.count > 1 && !net.stub && !net.lane;

  // Reserve lanes for hidden arrows now so focus never shifts a column.
  const drawn = new Set(live.map((net) => net.arrow));
  const undrawn = arrows.filter((arrow) => !drawn.has(arrow));
  const busOf = new Map<number, { edges: Set<'L' | 'R'>; lines: Set<Line>; width: number }>();
  const lineOf = (arrow: FolderArrow, role: 'out' | 'into'): Line => {
    const column = layers.get(arrow.source)!;
    if (column === layers.get(arrow.target)) return `${loopsLeft(column) ? 'R' : 'L'}:${role}`;
    return role === 'out' ? 'R:out' : 'L:into';
  };
  for (const arrow of undrawn) {
    const through = channelsOf(arrow);
    const loop = layers.get(arrow.source) === layers.get(arrow.target);
    through.forEach((channel, i) => {
      let bus = busOf.get(channel);
      if (!bus) busOf.set(channel, (bus = { edges: new Set(), lines: new Set(), width: 0 }));
      if (loop) bus.edges.add(loopsLeft(layers.get(arrow.source)!) ? 'R' : 'L');
      else {
        if (i === 0) bus.edges.add('L');
        if (i === through.length - 1) bus.edges.add('R');
      }
      bus.lines.add(lineOf(arrow, 'out'));
      bus.lines.add(lineOf(arrow, 'into'));
      bus.width = Math.max(bus.width, numberWidth(arrow.relations.length));
    });
  }
  const channels: Channel[] = channelHops.map((_, channel) => {
    const hops = liveHops[channel];
    const tracks = widths[channel];
    const zone = { L: 0, R: 0 };
    const turns = { L: 0, R: 0 };
    const heads = { L: false, R: false };
    for (const h of hops) {
      const net = h.from.net;
      const first = net.hops[0].from,
        last = net.hops[net.hops.length - 1].to;
      if (last === h.to) heads[h.to.edge] = true;
      for (const e of [h.from, h.to])
        if (net.stub === e) {
          zone[e.edge] = Math.max(zone[e.edge], net.width);
          turns[e.edge] = Math.max(turns[e.edge], e.room >= STUB_ALONE ? 1 : 2);
        } else if (waits(net) && (e === first || e === last)) {
          zone[e.edge] = Math.max(zone[e.edge], net.width);
          turns[e.edge] = 2;
        }
    }
    const bus = busOf.get(channel);
    for (const edge of ['L', 'R'] as const)
      if (bus?.edges.has(edge)) {
        zone[edge] = Math.max(zone[edge], bus.width);
        turns[edge] = Math.max(turns[edge], 1);
        heads[edge] = true;
      }
    const margin = (edge: 'L' | 'R') =>
      turns[edge]
        ? ARROW_HEAD + 4 + turns[edge] * (zone[edge] + 4) + 4
        : heads[edge]
          ? ARROW_HEAD + 9
          : EDGE;
    const outside = channel === 0 || channel === columnCount;
    let marginLeft = channel === 0 ? OUTER : margin('L'),
      marginRight = channel === columnCount ? OUTER : margin('R');
    const busRoom = (bus?.lines.size ?? 0) * (TRACK + 2);
    const inner = marginLeft + marginRight + busRoom + tracks.reduce((sum, w) => sum + w, 0);
    // At the narrowest card size, rounding both channels up to 16px can
    // cost an entire arrow lane. Keep the same margins and track widths.
    const step = cardWidth < 130 ? 2 : STEP;
    const stepped = Math.ceil(inner / step) * step;
    const width = outside ? (hops.length || bus ? stepped : 0) : Math.max(corridor, stepped);
    marginLeft += (width - inner) / 2;
    marginRight += (width - inner) / 2;
    return { left: 0, width, marginLeft, marginRight, tracks, zone, turns, lines: {}, busRoom };
  });
  const lefts: number[] = [];
  let x = 0;
  for (let c = 0; c < columnCount; c++) {
    lefts[c] = x;
    x += cardWidth + channels[c + 1].width;
  }
  channels.forEach((channel, c) => {
    channel.left = c ? lefts[c - 1] + cardWidth : -channel.width;
  });
  const drawingLeft = columnCount ? -channels[0].width : 0;
  const width = columnCount ? x - drawingLeft : 0;
  channels.forEach((channel, i) => {
    const lines = busOf.get(i)?.lines ?? new Set<Line>();
    let at = channel.left + channel.marginLeft;
    for (const line of ['L:out', 'L:into'] as const)
      if (lines.has(line)) {
        channel.lines[line] = at + (TRACK + 2) / 2;
        at += TRACK + 2;
      }
    const centres = channel.tracks.map((w) => {
      at += w;
      return at - w / 2;
    });
    for (const h of liveHops[i]) if (h.track >= 0) h.x = centres[h.track];
    for (const line of ['R:into', 'R:out'] as const)
      if (lines.has(line)) {
        channel.lines[line] = at + (TRACK + 2) / 2;
        at += TRACK + 2;
      }
  });
  const edgeX = (e: End) => {
    const channel = channels[e.hop.channel];
    return e.edge === 'L' ? channel.left : channel.left + channel.width;
  };
  const beside = (edge: 'L' | 'R', x: number, zone: number, slotIndex: number) => {
    const offset = ARROW_HEAD + 4 + slotIndex * (zone + 4) + zone / 2;
    return edge === 'L' ? x + offset : x - offset;
  };

  const routes: Route[] = live.map((net) => {
    const points: [number, number][] = [];
    for (const h of net.hops) {
      points.push([edgeX(h.from), h.from.y]);
      if (h.track >= 0) points.push([h.x, h.from.y], [h.x, h.to.y]);
      points.push([edgeX(h.to), h.to.y]);
    }
    const last = net.hops[net.hops.length - 1].to;
    points[points.length - 1][0] += last.edge === 'R' ? -(ARROW_HEAD - 1) : ARROW_HEAD - 1;
    let label: NumberBox | null = null;
    if (net.count > 1) {
      const box = (x: number, y: number, hush = false) => ({
        x: round(x),
        y: round(y),
        width: net.width,
        height: NUMBER_HEIGHT,
        quiet: hush,
      });
      const at = (e: End, turn: number) =>
        beside(e.edge, edgeX(e), channels[e.hop.channel].zone[e.edge], turn);
      if (net.stub) {
        const e = net.stub;
        label = box(at(e, e.room >= STUB_ALONE ? 0 : e.index % 2), e.y);
      } else if (net.lane) label = box(net.lane.x, net.laneY);
      else label = box(at(last, 0), last.y, true);
    }
    return {
      arrow: net.arrow,
      shape: net.shape,
      sourceColumn: net.hops[0].from.slot.column,
      targetColumn: last.slot.column,
      d: roundedPath(points),
      points,
      label,
      stroke: arrowStroke(net.count),
    };
  });
  let crossings = 0;
  for (let c = 1; c < columnCount; c++) {
    const stretches = liveHops[c].filter((h) => !h.loop).map((h) => [h.from.y, h.to.y]);
    for (let i = 0; i < stretches.length; i++)
      for (let j = i + 1; j < stretches.length; j++)
        if ((stretches[i][0] - stretches[j][0]) * (stretches[i][1] - stretches[j][1]) < 0)
          crossings++;
  }
  const cards: CardPlace[] = [];
  columns.forEach((column, c) =>
    column.forEach((s) => {
      if (s.kind === 'card')
        cards.push({
          id: s.id,
          column: c,
          x: lefts[c],
          y: s.y,
          height: s.height,
          group: group(s.id),
        });
    }),
  );
  let height = Math.max(0, ...columns.map(extent));
  let outsideBox: FolderLayout['outsideBox'] = null;
  if (sums.outside.length && columns.length) {
    const boxHeight = outsideBoxHeight(sums.outside);
    const last = columns[columns.length - 1];
    outsideBox = {
      x: lefts[columns.length - 1],
      y: last.length ? extent(last) + 28 : 0,
      width: cardWidth,
      height: boxHeight,
    };
    height = Math.max(height, outsideBox.y + boxHeight);
  }
  const inboundBox = columns.length ? inboundPlace(sums, cardWidth) : null;
  const top = inboundBox?.y ?? 0;

  const placeOf = new Map(cards.map((card) => [card.id, card]));
  const atRestRoute = new Map(routes.map((route) => [route.arrow.id, route]));
  type Flat = {
    channel: number;
    anchor: 'L' | 'R' | 'LR';
    a: number;
    b: number;
    y: number;
    shared?: string;
  };
  const touches = (f: Flat, g: Flat) => {
    if (f.channel !== g.channel || (f.shared && f.shared === g.shared)) return false;
    const overlap = Math.min(f.b, g.b) - Math.max(f.a, g.a);
    const apart = Math.abs(f.y - g.y);
    return (
      overlap > 0.5 &&
      (apart < TOUCH ||
        (apart < FACING &&
          overlap < 2 * RADIUS + 3 &&
          f.anchor !== g.anchor &&
          f.anchor !== 'LR' &&
          g.anchor !== 'LR'))
    );
  };
  const flatsAtRest = new Map<FolderArrow, Flat[]>();
  for (const net of live)
    flatsAtRest.set(
      net.arrow,
      net.hops.flatMap((h): Flat[] => {
        const channel = channels[h.channel];
        if (h.track < 0)
          return [
            {
              channel: h.channel,
              anchor: 'LR',
              a: channel.left,
              b: channel.left + channel.width,
              y: h.from.y,
            },
          ];
        return [h.from, h.to].map((e) => ({
          channel: h.channel,
          anchor: e.edge,
          a: Math.min(edgeX(e), h.x),
          b: Math.max(edgeX(e), h.x),
          y: e.y,
        }));
      }),
    );
  const busRoute = (
    arrow: FolderArrow,
    focused: string,
    taken: Flat[],
    stubs: Map<string, number>,
    homes: Set<string>,
  ): Route => {
    const source = placeOf.get(arrow.source)!,
      target = placeOf.get(arrow.target)!;
    const role = arrow.source === focused ? 'out' : 'into';
    const flats: Flat[] = [];
    let clean = true;
    const meet = (
      channel: number,
      anchor: 'L' | 'R',
      line: number,
      card: CardPlace,
      bottomFirst: boolean,
      shared?: string,
    ) => {
      const corridor = channels[channel];
      const edge = anchor === 'L' ? corridor.left : corridor.left + corridor.width;
      const flat = (y: number): Flat => ({
        channel,
        anchor,
        a: Math.min(edge, line),
        b: Math.max(edge, line),
        y,
        shared,
      });
      const clear = (y: number) =>
        !taken.some((t) => touches(t, flat(y))) && !flats.some((f) => touches(f, flat(y)));
      const top = card.y + BUS_INSET,
        bottom = card.y + card.height - BUS_INSET;
      let y = shared ? stubs.get(shared) : undefined;
      if (y !== undefined && !clear(y)) clean = false;
      y ??= (bottomFirst ? [bottom, top] : [top, bottom]).find(clear);
      for (let k = top + 1; y === undefined && k < bottom; k++) if (clear(k)) y = k;
      if (y === undefined) {
        clean = false;
        y = bottomFirst ? bottom : top;
      }
      if (shared) stubs.set(shared, y);
      flats.push(flat(y));
      return y;
    };
    const pass = (channel: number, anchor: 'L' | 'R', line: number, y: number) => {
      const corridor = channels[channel];
      const edge = anchor === 'L' ? corridor.left : corridor.left + corridor.width;
      const flat: Flat = { channel, anchor, a: Math.min(edge, line), b: Math.max(edge, line), y };
      if (taken.some((t) => touches(t, flat)) || flats.some((f) => touches(f, flat))) clean = false;
      flats.push(flat);
      return y;
    };
    const points: [number, number][] = [];
    if (source.column === target.column) {
      const c = loopChannel(source.column);
      const anchor = loopsLeft(source.column) ? 'R' : 'L';
      const corridor = channels[c];
      const edge = anchor === 'L' ? corridor.left : corridor.left + corridor.width;
      const line = corridor.lines[lineOf(arrow, role)]!;
      const shared = `${c}:${role}`;
      const from =
        role === 'out'
          ? meet(c, anchor, line, source, true, shared)
          : meet(c, anchor, line, source, true);
      const to =
        role === 'out'
          ? meet(c, anchor, line, target, false)
          : meet(c, anchor, line, target, false, shared);
      points.push(
        [edge, from],
        [line, from],
        [line, to],
        [edge + (anchor === 'L' ? ARROW_HEAD - 1 : -(ARROW_HEAD - 1)), to],
      );
    } else {
      const first = source.column + 1,
        last = target.column;
      const home = lineOf(arrow, role),
        other: Line = role === 'out' ? 'L:into' : 'R:out';
      let y = 0;
      for (let c = first; c <= last; c++) {
        const options = [home, other].filter(
          (option, i) =>
            channels[c].lines[option] !== undefined && (i === 0 || !homes.has(`${c}:${option}`)),
        );
        for (let k = 0; k < options.length; k++) {
          const line = channels[c].lines[options[k]]!;
          const mark = flats.length,
            known = new Set(stubs.keys());
          clean = true;
          const from =
            c === first
              ? meet(c, 'L', line, source, true, role === 'out' ? `${c}:out` : undefined)
              : pass(c, 'L', line, y);
          const to =
            c < last
              ? pass(c, 'R', line, middle(slots.get(`pass:${arrow.id}:${c}`)!))
              : meet(c, 'R', line, target, false, role === 'into' ? `${c}:into` : undefined);
          if (clean || k === options.length - 1) {
            if (c === first) points.push([source.x + cardWidth, from]);
            points.push([line, from], [line, to]);
            y = to;
            break;
          }
          flats.length = mark;
          for (const key of [...stubs.keys()]) if (!known.has(key)) stubs.delete(key);
        }
      }
      points.push([target.x - (ARROW_HEAD - 1), y]);
    }
    taken.push(...flats);
    return {
      arrow,
      shape:
        source.column === target.column
          ? 'same'
          : target.column - source.column > 1
            ? 'skip'
            : 'next',
      sourceColumn: source.column,
      targetColumn: target.column,
      d: roundedPath(points),
      points,
      label: null,
      stroke: arrowStroke(arrow.relations.length),
      waits: true,
    };
  };
  const solid: Box[] = [
    ...cards.map((card) => ({
      left: card.x,
      top: card.y,
      right: card.x + cardWidth,
      bottom: card.y + card.height,
    })),
    ...Array.from({ length: columnCount }, (_, c) => ({
      left: lefts[c],
      top: -32,
      right: lefts[c] + cardWidth,
      bottom: -12,
    })),
  ];
  for (const box of [outsideBox, inboundBox])
    if (box)
      solid.push({
        left: box.x,
        top: box.y,
        right: box.x + box.width,
        bottom: box.y + box.height,
      });
  if (othersLabel)
    solid.push({
      left: lefts[0],
      top: othersLabel.y,
      right: lefts[0] + cardWidth,
      bottom: othersLabel.y + othersLabel.height,
    });
  const boxOf = (x: number, y: number, w: number): Box => ({
    left: x - w / 2,
    top: y - NUMBER_HEIGHT / 2,
    right: x + w / 2,
    bottom: y + NUMBER_HEIGHT / 2,
  });
  const placeNumbers = (lit: Route[], far: (route: Route) => 'end' | 'start') => {
    const taken: Box[] = [];
    const lines = lit.map((route) => {
      const segments = segmentsOf(route);
      const xs = segments.flatMap((s) => [s.x1, s.x2]),
        ys = segments.flatMap((s) => [s.y1, s.y2]);
      return {
        id: route.arrow.id,
        segments,
        bounds: {
          left: Math.min(...xs) - 4,
          top: Math.min(...ys) - 4,
          right: Math.max(...xs) + 4,
          bottom: Math.max(...ys) + 4,
        },
      };
    });
    const clearOf = (box: Box, own: string, linesToo: boolean) =>
      !solid.some((s) => meets(box, s)) &&
      !taken.some((t) => meets(box, t)) &&
      (!linesToo ||
        lines.every(
          (line) =>
            line.id === own ||
            !meets(box, line.bounds) ||
            line.segments.every((s) => !crosses(box, s)),
        ));
    return [...lit]
      .sort((a, b) => rankOf.get(a.arrow)! - rankOf.get(b.arrow)!)
      .map((route): Route => {
        const count = route.arrow.relations.length;
        if (count < 2) return { ...route, label: null };
        const w = numberWidth(count);
        const id = route.arrow.id;
        const candidates: [number, number][] = [];
        if (route.label && !route.label.quiet) candidates.push([route.label.x, route.label.y]);
        const points = corners(route.points);
        if (far(route) === 'start') points.reverse();
        for (let i = points.length - 1; i > 0; i--) {
          const [bx, by] = points[i],
            [ax, ay] = points[i - 1];
          const length = Math.hypot(bx - ax, by - ay);
          const flat = Math.abs(by - ay) < 0.5;
          for (let t = 0; t <= length; t += 3) {
            const px = bx + ((ax - bx) * t) / (length || 1),
              py = by + ((ay - by) * t) / (length || 1);
            candidates.push([px, py]);
            if (flat) candidates.push([px, py - 6], [px, py + 6]);
          }
        }
        const found =
          candidates.find(([cx, cy]) => clearOf(boxOf(cx, cy, w), id, true)) ??
          candidates.find(([cx, cy]) => clearOf(boxOf(cx, cy, w), id, false)) ??
          candidates[0];
        taken.push(boxOf(found[0], found[1], w));
        return {
          ...route,
          label: {
            x: round(found[0]),
            y: round(found[1]),
            width: w,
            height: NUMBER_HEIGHT,
            quiet: false,
          },
        };
      });
  };
  const inFocus = new Map<string, Route[]>();
  const focus: Focus = {
    card: (id) => {
      if (!placeOf.has(id)) return [];
      let found = inFocus.get(id);
      if (!found) {
        const mine = arrows.filter((arrow) => arrow.source === id || arrow.target === id);
        const taken = mine.flatMap((arrow) => flatsAtRest.get(arrow) ?? []);
        const stubs = new Map<string, number>();
        const homes = new Set(
          mine
            .filter((arrow) => !atRestRoute.has(arrow.id))
            .flatMap((arrow) =>
              channelsOf(arrow).map(
                (c) => `${c}:${lineOf(arrow, arrow.source === id ? 'out' : 'into')}`,
              ),
            ),
        );
        const lit = [
          ...mine.flatMap((arrow) => atRestRoute.get(arrow.id) ?? []),
          ...mine
            .filter((arrow) => !atRestRoute.has(arrow.id))
            .sort((a, b) => rankOf.get(a)! - rankOf.get(b)!)
            .map((arrow) => busRoute(arrow, id, taken, stubs, homes)),
        ];
        found = placeNumbers(lit, (route) => (route.arrow.source === id ? 'end' : 'start'));
        inFocus.set(id, found);
      }
      return found;
    },
    arrow: (id) => {
      const route = atRestRoute.get(id);
      return route ? placeNumbers([route], () => 'end')[0] : null;
    },
  };
  const layout: FolderLayout = {
    geometry,
    cards,
    columns: lefts.map((x, column) => ({ column, x })),
    routes,
    outsideBox,
    inboundBox,
    left: drawingLeft,
    top,
    width,
    height: height - top,
    grid: false,
    linked,
    shown,
    omitted,
    unlinked,
    loose,
    looseOmitted,
    blocks: loose.length
      ? looseBlocks(
          loose.map((id) => byItem.get(id)!),
          geometry,
          drawingLeft,
          top,
          width,
          height - top,
        )
      : null,
    hidden,
    undrawn,
    quiet: live.filter(waits).length,
    crossings,
  };
  focusCache.set(layout, focus);
  return layout;
}

function looseBlocks(
  items: FolderItem[],
  { cardWidth, cardHeight, gap }: Geometry,
  left: number,
  top: number,
  width: number,
  height: number,
): { right: LooseBlock; below: LooseBlock } {
  const cells = gridCells(items.length);
  const columns = Math.max(...cells.map(([column]) => column)) + 1,
    rows = Math.max(...cells.map(([, row]) => row)) + 1;
  const blockWidth = columns * cardWidth + (columns - 1) * gap,
    blockHeight = rows * cardHeight + (rows - 1) * gap;
  const right = left + width,
    bottom = top + height;
  const place = (x: number, y: number) =>
    items.map(
      (item, i): CardPlace => ({
        id: item.id,
        column: cells[i][0],
        x: x + cells[i][0] * (cardWidth + gap),
        y: y + cells[i][1] * (cardHeight + gap),
        height: cardHeight,
        group: 'loose',
      }),
    );
  const side = Math.max(bottom, blockHeight);
  const under = bottom + LOOSE_GAP;
  return {
    right: {
      cards: place(right + LOOSE_GAP, 0),
      rule: { x: right + LOOSE_GAP / 2, y: 0, width: 1, height: side },
      left,
      top,
      width: right + LOOSE_GAP + blockWidth - left,
      height: side - top,
    },
    below: {
      cards: place(0, under),
      rule: { x: 0, y: bottom + LOOSE_GAP / 2, width: Math.max(right, blockWidth), height: 1 },
      left,
      top,
      width: Math.max(right, blockWidth) - left,
      height: under + blockHeight - top,
    },
  };
}

const talliesCache: Cache<{
  missing: Map<string, Set<string>>;
  outgoing: Map<string, Set<string>>;
  incoming: Map<string, Set<string>>;
}> = new WeakMap();
const listedFiles = (model: Model) =>
  new Set(model.nodes.filter((node) => node.listRoot).map((node) => node.id));

function fileTallies(model: Model) {
  return cached(talliesCache, model, '', () => {
    const outgoing = new Map<string, Set<string>>(),
      incoming = new Map<string, Set<string>>();
    const add = (map: Map<string, Set<string>>, key: string, value: string) => {
      const set = map.get(key);
      if (set) set.add(value);
      else map.set(key, new Set([value]));
    };
    const listed = listedFiles(model);
    const missing = new Map<string, Set<string>>();
    const absent = new Set(
      model.nodes.filter((node) => node.status === 'missing').map((node) => node.id),
    );
    for (const edge of model.edges) {
      if (edge.source === edge.target || edge.kind === 'scope') continue;
      add(absent.has(edge.target) ? missing : outgoing, edge.source, edge.target);
      if (!listed.has(edge.source) || listed.has(edge.target))
        add(incoming, edge.target, edge.source);
    }
    return { outgoing, incoming, missing };
  });
}

// The Structure, folder map and file map count the same distinct targets.
// A missing target remains navigable, but it is no longer a file on disk.
export function referenceCounts(model: Model, node: FileNode) {
  if (node.kind === 'directory') return folderBoundary(model, node.path);
  const { incoming, outgoing, missing } = fileTallies(model);
  return {
    into: incoming.get(node.id)?.size ?? 0,
    out: outgoing.get(node.id)?.size ?? 0,
    missing: missing.get(node.id)?.size ?? 0,
  };
}

type Boundary = {
  path: string;
  prefix: string;
  out: Set<string>;
  into: Set<string>;
  missing: Set<string>;
};
const boundaryCache: Cache<Map<string, Boundary>> = new WeakMap();
export function folderBoundary(model: Model, folder: string) {
  const index = cached(boundaryCache, model, '', () => {
    const result = new Map<string, Boundary>();
    // Many links share the same endpoints. Resolve the parent of each path only once.
    const parents = new Map<string, Boundary | null>();
    const parent = (path: string) => {
      const known = parents.get(path);
      if (known !== undefined) return known;
      const dir = dirname(path);
      let value = result.get(dir) ?? null;
      if (!value && dir && dir !== '/') {
        value = {
          path: dir,
          prefix: dir + '/',
          out: new Set(),
          into: new Set(),
          missing: new Set(),
        };
        result.set(dir, value);
      }
      parents.set(path, value);
      return value;
    };
    const holds = (folder: Boundary, path: string) =>
      path === folder.path || path.startsWith(folder.prefix);
    const missing = new Set(
      model.nodes.filter((node) => node.status === 'missing').map((node) => node.id),
    );
    const listed = listedFiles(model);
    for (const edge of model.edges) {
      if (edge.source === edge.target || edge.kind === 'scope') continue;
      const absent = missing.has(edge.target);
      for (let up = parent(edge.source); up && !holds(up, edge.target); up = parent(up.path))
        up[absent ? 'missing' : 'out'].add(edge.target);
      // Do not count broken references as incoming links to the former folder.
      if (listed.has(edge.source) || absent) continue;
      for (let up = parent(edge.target); up && !holds(up, edge.source); up = parent(up.path))
        up.into.add(edge.source);
    }
    return result;
  });
  const found = index.get(folder);
  return {
    out: found?.out.size ?? 0,
    into: found?.into.size ?? 0,
    missing: found?.missing.size ?? 0,
  };
}
