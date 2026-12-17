import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Background,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  getViewportForBounds,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesState,
  useNodesInitialized,
  useReactFlow,
  useStore,
  useUpdateNodeInternals,
} from '@xyflow/react';
import type {
  FocusEvent,
  KeyboardEvent,
  MouseEvent as ReactMouseEvent,
  MutableRefObject,
  ReactNode,
} from 'react';
import type { Edge, EdgeProps, Node, NodeProps, ReactFlowInstance, Viewport } from '@xyflow/react';
import { FileText, Folder, NotebookPen, PanelRight, X } from 'lucide-react';
import type { FileNode, Model, Trace } from './types';
import { kinds, relations } from './types';
import { externalLabel } from './context';
import { contextualGraph, pathLayers, positionFiles, TILE_HEIGHT } from './graphLayout';
import type { RelationBundle } from './graphLayout';
import type { FilterResult } from './mapFilters';
import {
  referenceCounts,
  folderArrowFocus,
  folderFocus,
  folderLayout,
  folderSums,
  projectMemory,
  FOLDER_MAP_LIMIT,
  loosePlace,
  NARROW,
  WIDE,
} from './folderMap';
import type {
  CardPlace,
  FolderArrow,
  FolderItem,
  FolderSums,
  InboundGroup,
  OutsideGroup,
} from './folderMap';
import {
  ArrowHead,
  arrowSentence,
  FolderEvidenceList,
  InboundBox,
  InboundCard,
  inboundWord,
  CardName,
  ItemCard,
  LaneRoom,
  LaneTitle,
  LooseRule,
  MemoryBox,
  ReferenceCounts,
  OutsideBox,
  outsideWord,
  SummedEdge,
  useLooseShown,
} from './FolderMap';
import type { FolderEvidence } from './FolderMap';
import { useI18n } from './i18n';
import type { Translator } from './i18n';
import { writtenPath } from './tracePath';
import { InspectorContext, ItemDecorationsContext } from './itemDecorations';
import { CORNER_ROOM, MapCorners, zoomStore } from './MapCorners';
import type { FileFocus, MapItems, MapNote, ZoomStore } from './MapCorners';
import { MAP_GLIDE_MS, reducedMotion } from './theme';
import '@xyflow/react/dist/style.css';
import './canvas.css';

type Port = { id: string; type: 'source' | 'target'; side: Position; offset: number };
type FileData = {
  file: FileNode;
  badge?: ReactNode;
  note: boolean;
  incoming: number;
  outgoing: number;
  missingTargets?: number;
  focused: boolean;
  inTrace: boolean;
  ports: Port[];
  currentDirectory: boolean;
  rootReference: boolean;
  filtered: boolean;
  outside: boolean;
  dimmed: boolean;
  matched: boolean;
  item?: FolderItem;
  childPath?: string;
  focusHint?: string;
  grid?: boolean;
  stacked?: boolean;
  focusMap?: boolean;
};
type BundleData = { bundle: RelationBundle; inspect: () => void };

function skillName(node: FileNode) {
  if (node.kind !== 'skill' || node.name !== 'SKILL.md') return node.name;
  return node.declaredName || node.relative.split('/').at(-2) || node.name;
}
// A diagnosis or inspector button needs a group parent to remain independently accessible.
function cardAccess(file: FileNode, withControls: boolean, hint?: string) {
  return {
    ariaRole: withControls ? ('group' as const) : ('button' as const),
    ariaLabel: skillName(file),
    focusable: !withControls,
    domAttributes: withControls
      ? undefined
      : { 'aria-keyshortcuts': 'Enter Space', 'aria-description': hint },
  };
}

function FileTile({ data }: NodeProps<Node<FileData>>) {
  const n = data.file;
  const refreshHandles = useUpdateNodeInternals();
  // Recalculate handle positions when switching between columns and the stacked layout.
  const ports = data.ports.map(({ id, side, offset }) => JSON.stringify([id, side, offset])).join();
  const measuredPorts = useRef(ports);
  useLayoutEffect(() => {
    if (measuredPorts.current === ports) return;
    measuredPorts.current = ports;
    refreshHandles(n.id);
  }, [n.id, ports, refreshHandles]);
  const { badge, focusMap } = data;
  const inspector = useContext(InspectorContext);
  const offer = data.focused && !!inspector && !inspector.open && n.kind !== 'directory';
  const { t } = useI18n();
  if (data.item)
    return (
      <ItemCard
        item={data.item}
        badge={badge}
        between={!data.grid || !data.item.folder}
        marked={data.focused}
        childPath={data.childPath}
        focusHint={data.focusHint}
      />
    );
  const kind = data.currentDirectory
    ? t('Reference to the current folder')
    : data.rootReference
      ? t('Reference to the open project')
      : data.outside || n.kind === 'file'
        ? ''
        : kinds[n.kind] || n.kind;
  const kindBelow = focusMap && !offer && n.status === 'resolved' && n.kind !== 'directory';
  return (
    <div
      className={`file-tile ${focusMap ? 'focus-card' : ''} ${data.stacked ? 'stacked' : ''} ${n.kind} ${n.status} ${data.focused ? 'focused' : ''} ${data.inTrace ? 'traced' : ''} ${data.dimmed ? 'filter-dimmed' : ''} ${data.matched ? 'filter-matched' : ''}`}
    >
      {data.ports.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type={port.type}
          position={port.side}
          style={
            port.side === Position.Top ? { left: `${port.offset}%` } : { top: `${port.offset}%` }
          }
        />
      ))}
      {(!kindBelow || data.note || badge) && (
        <div className="tile-kind">
          {!kindBelow && kind && (
            <>
              <span className="kind-dot" />
              {kind}
            </>
          )}
          {data.note && <NotebookPen size={12} />}
          {badge}
        </div>
      )}
      <div className="tile-name">
        {n.kind === 'directory' ? <Folder size={16} /> : <FileText size={16} />}
        <CardName
          path={n.path}
          grouped={!!badge || data.focused}
          name={
            data.currentDirectory
              ? t('This folder (.)')
              : data.rootReference
                ? t('{name} (project)', { name: n.name })
                : skillName(n)
          }
        />
      </div>
      {(data.currentDirectory || data.outside || n.relative !== skillName(n)) && (
        <div className="tile-path path-tail" title={n.path}>
          <bdi>
            {data.currentDirectory || data.outside || n.relative === '.' ? n.path : n.relative}
          </bdi>
        </div>
      )}
      <div className="tile-foot">
        {kindBelow && kind && <span className="tile-kind">{kind}</span>}
        {offer && (
          <button
            className="tile-inspect nodrag"
            aria-label={t('Open inspector')}
            data-action-hint={t('Open inspector')}
            aria-description={t(
              'Text, relations and evidence of this file in the inspector (Enter on the card)',
            )}
          >
            <PanelRight size={15} aria-hidden="true" />
          </button>
        )}
        {n.status === 'missing' ||
        n.status === 'declared' ||
        n.status === 'external' ||
        n.status === 'unscanned' ||
        n.status === 'excluded' ||
        (n.kind === 'directory' && data.filtered) ? (
          <span>
            {n.status === 'missing'
              ? t('Missing target')
              : n.status === 'declared'
                ? t('Declared outside the package')
                : n.status === 'external'
                  ? t('Outside open projects')
                  : n.status === 'unscanned'
                    ? t('Not read')
                    : n.status === 'excluded'
                      ? t('In excluded folder')
                      : t('Referenced folder')}
          </span>
        ) : null}
        <ReferenceCounts
          incoming={data.incoming}
          outgoing={data.outgoing}
          folder={n.kind === 'directory'}
          missingTargets={data.missingTargets}
        />
      </div>
    </div>
  );
}
function RootTile({ data }: NodeProps) {
  return (
    <div className="root-tile">
      <Handle type="target" position={Position.Top} />
      <div className="root-title">
        <Folder size={15} />
        <strong title={data.path ? String(data.path) : undefined}>{String(data.name)}</strong>
      </div>
      {(data.lanes as string[]).length > 0 && (
        <div className="canvas-lanes">
          {(data.lanes as string[]).map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
      )}
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const SELF_LINK_REACH = 100;
function RelationEdge(props: EdgeProps<Edge<BundleData>>) {
  const { t, plural } = useI18n();
  const { sourceX, sourceY, targetX, targetY, data } = props;
  const sameSide = props.sourcePosition === props.targetPosition;
  const [normalPath, labelX, labelY] = getBezierPath(props);
  const reach =
    props.source === props.target
      ? SELF_LINK_REACH
      : Math.min(88, 32 + Math.abs(sourceY - targetY) * 0.17);
  const detour = props.sourcePosition === Position.Left ? -reach : reach;
  const path = sameSide
    ? `M ${sourceX},${sourceY} C ${sourceX + detour},${sourceY} ${targetX + detour},${targetY} ${targetX},${targetY}`
    : normalPath;
  if (!data) return <BaseEdge {...props} path={path} />;
  const { bundle } = data;
  const label = bundle.steps.length
    ? bundle.steps
        .map((step) =>
          step.reverse ? t('{step} · reverse', { step: String(step.index) }) : String(step.index),
        )
        .join(', ')
    : '';
  const count = bundle.relations.length;
  const sourceName = bundle.source.split('/').at(-1)!;
  const targetName = bundle.target.split('/').at(-1)!;
  return (
    <>
      <BaseEdge
        id={props.id}
        path={path}
        markerEnd={props.markerEnd}
        style={props.style}
        interactionWidth={24}
      />
      {(count > 1 || label) && (
        <EdgeLabelRenderer>
          <button
            className={`relation-bundle nodrag nopan ${label ? 'trace-bundle' : ''}`}
            style={{
              opacity: props.style?.opacity,
              transform: `translate(-50%, -50%) translate(${sameSide ? sourceX + detour * 0.75 : labelX}px,${sameSide ? (sourceY + targetY) / 2 : labelY}px)`,
            }}
            aria-label={
              label
                ? plural(
                    count,
                    'Step {steps}. {count} relation from {source} to {target}. View the evidence',
                    'Step {steps}. {count} relations from {source} to {target}. View the evidence',
                    { steps: label, source: sourceName, target: targetName },
                  )
                : plural(
                    count,
                    '{count} relation from {source} to {target}. View the evidence',
                    '{count} relations from {source} to {target}. View the evidence',
                    { source: sourceName, target: targetName },
                  )
            }
            onClick={(event) => {
              event.stopPropagation();
              data.inspect();
            }}
          >
            {label && <span>{t('Step {steps}', { steps: label })}</span>}
            {count > 1 && <span>{plural(count, '{count} relation', '{count} relations')}</span>}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
const nodeTypes = {
  file: FileTile,
  root: RootTile,
  lane: LaneTitle,
  room: LaneRoom,
  rule: LooseRule,
  outside: OutsideBox,
  inbound: InboundBox,
  memory: MemoryBox,
};
const edgeTypes = { relation: RelationEdge, summed: SummedEdge };
const NO_GRAPH: ReturnType<typeof contextualGraph> = {
  files: [],
  allowed: [],
  bundles: [],
  hidden: 0,
};

const HIDE_CREDIT = { hideAttribution: true };
const READABLE_ZOOM = 0.45;
const DOUBLE_CLICK_MS = 800;
const FIT_PADDING = 0.2;

function noArrowsSentence(t: Translator['t'], sums: FolderSums) {
  if (!sums.items.length) return t('This folder has no items in this scan.');
  if (sums.items.length === 1) return t('One item in this folder.');
  return t('No links between items.');
}

// Leave room for both ends of a relation beside the inspector, without shrinking type.
const TIGHT = { ...NARROW, cardWidth: 146, corridor: 26, gap: 10 };
// Keep two cards and the return paths legible in a 320px center.
const SLIM = { ...TIGHT, cardWidth: 117 };
const SMALL = { ...NARROW, cardWidth: 174, corridor: 46, gap: 10 };
const FOLDER_FIT_PADDING = 0.08;
const CARD_SMALLEST_TEXT = 11;
const LEAST_TEXT = 11;
const folderReadableZoom = () =>
  Math.min(1, LEAST_TEXT / (CARD_SMALLEST_TEXT * (window.devicePixelRatio || 1)));
const fileReadableZoom = () => READABLE_ZOOM;

function fitReadable(
  flow: Pick<ReactFlowInstance, 'getInternalNode' | 'getNodes' | 'getNodesBounds' | 'setViewport'>,
  ids: string[],
  width: number,
  fullHeight: number,
  duration = 0,
  padding = FIT_PADDING,
  everyColumn = false,
  least = READABLE_ZOOM,
) {
  const height = Math.max(1, fullHeight - CORNER_ROOM);
  const nodes = ids.map((id) => flow.getInternalNode(id)).filter((node) => !!node);
  // Stacked links bend to the left. A cubic with both controls at the
  // same offset reaches three quarters of that offset at its midpoint.
  const arc = nodes.some(
    ({ data }) => data.stacked && Array.isArray(data.ports) && data.ports.length,
  )
    ? SELF_LINK_REACH * 0.75 + 4
    : 0;
  const boxes = nodes.map((node) => ({
    x: node.internals.positionAbsolute.x - arc,
    y: node.internals.positionAbsolute.y,
    width: (node.measured.width || 274) + arc,
    height: node.measured.height || 125,
  }));
  if (!boxes.length) {
    const nodes = flow.getNodes().filter((node) => !node.hidden);
    if (nodes.length)
      frameBounds(
        flow,
        flow.getNodesBounds(nodes),
        width,
        fullHeight,
        least,
        Math.max(1, least),
        padding,
        duration,
      );
    return;
  }
  const cards = flow
    .getNodes()
    .filter((node) => !node.hidden && CARDS.has(node.type ?? ''))
    .map((node) => flow.getInternalNode(node.id))
    .filter((node) => !!node)
    .map((node) => ({
      x: node.internals.positionAbsolute.x,
      y: node.internals.positionAbsolute.y,
      width: node.measured.width || 274,
      height: node.measured.height || 125,
    }));
  const left = Math.min(...boxes.map((box) => box.x));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const fileMap = !everyColumn && least === READABLE_ZOOM;
  const stacked = boxes.every((box) => box.x === boxes[0].x);
  const stackHeight =
    Math.max(...boxes.map((box) => box.y + box.height)) - Math.min(...boxes.map((box) => box.y));
  // Trade margin for height only if the whole file map can fit. A partial view
  // of a larger graph should keep the selected file at its usual size.
  const minStackZoom = 0.65;
  const spare = height / (stackHeight * (stacked ? minStackZoom : 0.8)) - 1;
  const fitAll = fileMap && boxes.length === cards.length && spare >= 0.02;
  if (fitAll) padding = Math.min(padding, spare);
  const usableWidth = width / (1 + padding),
    usableHeight = height / (1 + padding);
  const zoom = Math.max(
    least,
    Math.min(
      1,
      usableWidth / (right - left),
      fileMap && stacked ? Math.max(minStackZoom, usableHeight / stackHeight) : 1,
      fitAll ? usableHeight / stackHeight : 1,
    ),
  );
  const lastRight = left + usableWidth / zoom,
    viewHeight = usableHeight / zoom;
  const [first, ...others] = boxes;
  const framed = [first];
  let top = first.y,
    bottom = first.y + first.height;
  for (const box of others) {
    if (box.x + box.width > lastRight + 1) continue;
    const nextTop = Math.min(top, box.y),
      nextBottom = Math.max(bottom, box.y + box.height);
    if (nextBottom - nextTop > viewHeight + 0.5) continue;
    framed.push(box);
    top = nextTop;
    bottom = nextBottom;
  }
  const x = everyColumn ? left : Math.min(...framed.map((box) => box.x));
  const bounds = {
    x,
    y: top,
    width:
      (everyColumn
        ? Math.min(right, lastRight)
        : Math.max(...framed.map((box) => box.x + box.width))) - x,
    height: bottom - top,
  };
  frameBounds(flow, bounds, width, fullHeight, least, Math.max(1, least), padding, duration, {
    cards,
    framed,
  });
}

const CARDS = new Set(['file', 'outside', 'inbound', 'memory']);
type Box = { x: number; y: number; width: number; height: number };

function clearShift(
  cards: [number, number][],
  framed: [number, number][],
  edges: number[],
  low: number,
  high: number,
) {
  const [least, most] = framed.reduce(
    ([least, most], [start, end]) => [Math.max(least, low - start), Math.min(most, high - end)],
    [-Infinity, Infinity],
  );
  if (least > most) return 0;
  const across = cards.flatMap(([start, end]) =>
    edges.map((edge): [number, number] => [edge - end, edge - start]),
  );
  const free = (shift: number) =>
    shift >= least - 0.5 &&
    shift <= most + 0.5 &&
    across.every(([from, to]) => shift <= from + 0.5 || shift >= to - 0.5);
  const candidates = [0, least, most, ...across.flat()].filter(Number.isFinite);
  return candidates.filter(free).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? null;
}

function frameBounds(
  flow: Pick<ReactFlowInstance, 'setViewport'>,
  bounds: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
  minZoom: number,
  maxZoom: number,
  padding: number,
  duration: number,
  clear?: { cards: Box[]; framed: Box[] },
) {
  const viewport = getViewportForBounds(
    bounds,
    width,
    Math.max(1, height - CORNER_ROOM),
    minZoom,
    maxZoom,
    padding,
  );
  const { zoom } = viewport;
  let { x } = viewport,
    y = viewport.y + CORNER_ROOM;
  if (clear?.cards.length) {
    const on = (boxes: Box[], axis: 'x' | 'y') =>
      boxes.map((box): [number, number] => {
        const start = box[axis] * zoom + (axis === 'x' ? x : y);
        return [start, start + (axis === 'x' ? box.width : box.height) * zoom];
      });
    const [cardsY, framedY] = [on(clear.cards, 'y'), on(clear.framed, 'y')];
    x += clearShift(on(clear.cards, 'x'), on(clear.framed, 'x'), [0, width], 0, width) ?? 0;
    y +=
      clearShift(cardsY, framedY, [0, CORNER_ROOM, height], CORNER_ROOM, height) ??
      clearShift(cardsY, framedY, [0, CORNER_ROOM], CORNER_ROOM, height) ??
      0;
  }
  void flow.setViewport({ x, y, zoom }, { duration });
}
const glideDuration = () => (reducedMotion() ? 0 : MAP_GLIDE_MS);

function AutoFocus({
  ids,
  compact,
  manualViewport,
  glide,
  padding,
  everyColumn,
  least,
  shape,
}: {
  ids: string[];
  compact: boolean;
  manualViewport: MutableRefObject<boolean>;
  glide: boolean;
  padding: number;
  everyColumn: boolean;
  least: () => number;
  shape: string;
}) {
  const ready = useNodesInitialized();
  const flow = useReactFlow();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const key = ids.join('\0');
  const first = useRef(true);
  const glideEnd = useRef(0);
  const latest = useRef({ ids, width, height });
  latest.current = { ids, width, height };
  const settle = useRef(0);
  useEffect(() => () => clearTimeout(settle.current), []);
  useLayoutEffect(() => {
    if (!ready || !width || !height || manualViewport.current) return;
    const now = performance.now();
    if (first.current && glide) glideEnd.current = now + glideDuration();
    first.current = false;
    const duration = Math.max(0, Math.round(glideEnd.current - now));
    fitReadable(flow, ids, width, height, duration, padding, everyColumn, least());
    clearTimeout(settle.current);
    if (duration)
      settle.current = window.setTimeout(() => {
        if (manualViewport.current) return;
        const { ids, width, height } = latest.current;
        fitReadable(flow, ids, width, height, 0, padding, everyColumn, least());
      }, duration + 34);
  }, [ready, key, flow, width, height, compact, padding, everyColumn, least, shape]);
  return null;
}

function ZoomWatch({ zoom }: { zoom: ZoomStore }) {
  const value = useStore((state) => state.transform[2]);
  useEffect(() => zoom.set(value), [value, zoom]);
  return null;
}
const MIN_ZOOM = 0.02,
  MAX_ZOOM = 1.6;

export default function Canvas({
  model,
  fullModel,
  inspected,
  selected,
  marked,
  trace,
  onSelect,
  onEdge,
  theme,
  overviewPath,
  contextPath = '',
  fileFocus,
  filter,
  isolate = false,
  pathsOnly = false,
}: {
  contextPath?: string;
  fileFocus?: FileFocus;
  fullModel?: Model;
  inspected?: string;
  filter?: FilterResult;
  isolate?: boolean;
  pathsOnly?: boolean;
  overviewPath: string;
  theme: 'dark' | 'light';
  model: Model;
  selected: string;
  marked?: string;
  trace: Trace | null;
  onSelect: (id: string) => void;
  onEdge: (id: string) => void;
}) {
  const instanceRef = useRef<ReactFlowInstance<Node, Edge> | null>(null);
  const inspector = useContext(InspectorContext);
  const { badge: badgeFor } = useContext(ItemDecorationsContext);
  const manualViewport = useRef(false);
  const lastViewport = useRef<Viewport | null>(null);
  const lastSelection = useRef<{ id: string; at: number } | null>(null);
  const secondClick = (event: { detail: number; timeStamp: number }) => {
    const last = lastSelection.current;
    return last && event.detail >= 2 && event.timeStamp - last.at <= DOUBLE_CLICK_MS ? last : null;
  };
  const refocus = useRef('');
  const inspectTile = (id: string) => {
    onSelect(id);
    inspector?.show();
  };
  const [compact, setCompact] = useState(false);
  const viewportContext = `${model.roots.map((root) => root.path).join('|')}|${selected}|${overviewPath}|${trace?.nodes.join('|')}|${compact}`;
  const lastViewportContext = useRef(viewportContext);
  if (lastViewportContext.current !== viewportContext) {
    manualViewport.current = false;
    lastViewportContext.current = viewportContext;
    if (instanceRef.current) lastViewport.current = instanceRef.current.getViewport();
  }
  const [bundleId, setBundleId] = useState('');
  const [zoom] = useState(zoomStore);
  const containerRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  const [mapWidth, setMapWidth] = useState(0);
  const [mapHeight, setMapHeight] = useState(0);
  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    let lastSize = '';
    const measure = (width: number) => {
      const size = Math.round(width) + '/' + element.clientHeight;
      if (lastSize && size !== lastSize) manualViewport.current = false;
      lastSize = size;
      setCompact(width < 650);
      setNarrow(width < 1000);
      setMapWidth(Math.round(width));
      setMapHeight(element.clientHeight);
    };
    measure(element.getBoundingClientRect().width);
    const observer = new ResizeObserver((entries) => measure(entries[0].contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [looseShown, setLooseShown] = useLooseShown();
  const { t, plural: pluralOf } = useI18n();
  const sumsModel = fullModel ?? model;
  const memory = useMemo(
    () =>
      overviewPath && !selected && !trace && !filter
        ? projectMemory(sumsModel, overviewPath)
        : undefined,
    [sumsModel, overviewPath, selected, trace, filter],
  );
  const memorySelection = memory ? inspected : undefined;
  const sums = useMemo(
    () =>
      overviewPath && !selected && !trace && !filter
        ? folderSums(sumsModel, overviewPath)
        : undefined,
    [sumsModel, overviewPath, selected, trace, filter],
  );
  const missingOnly =
    !!sums &&
    !sums.arrows.length &&
    sums.outside.length === 1 &&
    sums.outside[0].kind === 'missing' &&
    sums.outside[0].sources.length === 1;
  const geometry =
    (memory || missingOnly) && mapWidth < 880
      ? mapWidth < 480 || (mapHeight < 420 && mapWidth < 750)
        ? mapWidth < 376
          ? SLIM
          : TIGHT
        : SMALL
      : narrow
        ? NARROW
        : WIDE;
  const folder = useMemo(() => {
    if (!sums) return null;
    const layout = folderLayout(sumsModel, overviewPath, geometry);
    // When deletion removed the last link, keep its target beside the source if space allows.
    if (missingOnly && layout.grid && layout.outsideBox && layout.columns.length === 1) {
      const { cardWidth, corridor } = geometry;
      const width = 2 * cardWidth + corridor;
      const source = layout.cards.find((card) => card.id === sums.outside[0].sources[0]);
      if (source && width + 8 <= mapWidth) {
        const box = { ...layout.outsideBox, x: cardWidth + corridor, y: source.y };
        const height =
          Math.max(box.y + box.height, ...layout.cards.map((card) => card.y + card.height)) -
          layout.top;
        return { sums, layout: { ...layout, width, height, outsideBox: box } };
      }
    }
    return { sums, layout };
  }, [sumsModel, overviewPath, sums, geometry, missingOnly, mapWidth]);
  const [memoryChoice, setMemoryChoice] = useState<{ path: string; open: boolean }>();
  const tight = geometry === TIGHT || geometry === SLIM;
  const memoryRowHeight = memory?.links.length && tight ? 22 : 26;
  const expandedHeight = memory
    ? (memory.links.length ? 70 : 56) +
      memoryRowHeight * Math.min(4, Math.max(1, memory.files.length + Number(!!memory.truncated))) +
      6
    : 0;
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  // Keep a single unrelated card with the memory when opening the inspector.
  const place = !folder?.layout.blocks
    ? null
    : memory && folder.layout.blocks.below.cards.length === 1
      ? 'below'
      : loosePlace(folder.layout, mapWidth, folderReadableZoom());
  const placement = folder?.layout;
  // Choose the side column by width, so a change in tool height never moves
  // the memory and unrelated cards to the opposite side of the graph.
  const sideGap = tight || geometry === SMALL ? 12 : 24;
  const availableWidth = geometry === SMALL ? mapWidth - 22 : Math.floor(mapWidth * 0.985);
  const sideRoom = availableWidth - (placement?.width ?? 0) - sideGap;
  const preferredWidth = tight ? Math.min(224, Math.max(178, mapWidth - 190)) : WIDE.cardWidth;
  const sideFits =
    placement &&
    !placement.grid &&
    sideRoom >= (tight ? 166 : geometry === SMALL ? 204 : preferredWidth) &&
    (!placement.blocks || placement.blocks.below.cards.length === 1);
  const headroom = mapHeight - CORNER_ROOM - (placement?.height ?? 0) - 10;
  // Fold the memory only if doing so fits the graph below it. The user
  // can still expand it to browse every file.
  const foldedHeight = 58;
  const useHeading = tight && !sideFits && headroom >= foldedHeight && headroom < expandedHeight;
  const memoryOpen =
    memory && (memoryChoice?.path === memory.path ? memoryChoice.open : !useHeading);
  const memoryHeight = memoryOpen ? expandedHeight : memory ? foldedHeight : 0;
  const memoryBeside = !!(memory && sideFits);
  const memoryWidth = memoryBeside ? Math.min(preferredWidth, sideRoom) : preferredWidth;
  const memoryX =
    memoryBeside && placement
      ? placement.left - memoryWidth - sideGap
      : mapWidth < 540
        ? (placement?.left ?? 0)
        : (placement?.columns[0]?.x ?? 0);
  const memoryY =
    memoryBeside && placement
      ? placement.top
      : Math.min(placement?.grid ? -32 : 0, placement?.inboundBox?.y ?? 0) -
        memoryHeight -
        (tight || geometry === SMALL ? 10 : 24);
  // A short group of unrelated cards can use the space beside the memory directory.
  // Keep this out of the routing area, including the return paths at the left.
  const looseBlock = useMemo(() => {
    const block = place && placement?.blocks?.[place];
    if (!block || !placement || place !== 'below' || !memoryHeight) return block;
    if (memoryBeside) {
      const labelHeight = 32;
      const y = memoryY + memoryHeight + labelHeight;
      return {
        rule: { x: memoryX, y: y - labelHeight, width: memoryWidth, height: labelHeight },
        cards: block.cards.map((card) => ({ ...card, x: memoryX, y })),
      };
    }
    const gap = tight ? 12 : 24;
    const x = memoryX + memoryWidth + gap;
    const width = Math.max(...block.cards.map((card) => card.x + geometry.cardWidth));
    const top = block.cards[0].y;
    const height = Math.max(...block.cards.map((card) => card.y + card.height)) - top;
    if (height > memoryHeight || x + width - placement.left > mapWidth / 1.02) return block;
    const labelHeight = 24;
    if (height + labelHeight <= memoryHeight)
      return {
        rule: { x, y: memoryY, width, height: labelHeight },
        cards: block.cards.map((card) => ({
          ...card,
          x: card.x + x,
          y: card.y - top + memoryY + labelHeight,
        })),
      };
    return {
      rule: { x: x - gap / 2, y: memoryY, width: 1, height: memoryHeight },
      cards: block.cards.map((card) => ({ ...card, x: card.x + x, y: card.y - top + memoryY })),
    };
  }, [
    placement,
    place,
    memoryHeight,
    memoryX,
    memoryY,
    memoryWidth,
    memoryBeside,
    geometry,
    mapWidth,
  ]);
  const [evidence, setEvidence] = useState<FolderEvidence | null>(null);
  const [lit, setLit] = useState({ card: '', arrow: '' });
  const [keyed, setKeyed] = useState('');
  const active = lit.card || lit.arrow ? lit : { card: keyed, arrow: '' };
  const head = `folder-arrow-head-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const graphFocus = filter ? [...filter.nodes][0] || '' : selected;
  const graph = useMemo(
    () =>
      folder ? NO_GRAPH : contextualGraph(model, graphFocus, trace, overviewPath, filter, isolate),
    [folder, model, graphFocus, trace, overviewPath, filter, isolate],
  );
  // When three columns would halve the type size, use the spare height
  // beside the inspector for the sources, selection and targets instead.
  const stackFiles =
    compact ||
    (mapWidth < 960 &&
      mapHeight >= 420 &&
      !trace?.found &&
      !filter &&
      !!selected &&
      graph.files.length <= 5 &&
      graph.bundles.some((edge) => edge.source === selected) &&
      graph.bundles.some((edge) => edge.target === selected));
  const activeBundle = graph.bundles.find((bundle) => bundle.id === bundleId);
  useEffect(() => {
    setBundleId('');
    setEvidence(null);
    setLit({ card: '', arrow: '' });
    setKeyed('');
  }, [selected, overviewPath, trace]);
  const onEdgeRef = useRef(onEdge);
  onEdgeRef.current = onEdge;
  const inspect = useCallback((bundle: RelationBundle) => {
    if (bundle.relations.length === 1) onEdgeRef.current(bundle.relations[0].id);
    else setBundleId(bundle.id);
  }, []);
  const openArrow = useCallback(
    (arrow: FolderArrow) => {
      if (arrow.relations.length === 1) return onEdgeRef.current(arrow.relations[0].id);
      const items = new Map(folder?.sums.items.map((item) => [item.id, item.node]));
      const source = items.get(arrow.source),
        target = items.get(arrow.target);
      if (!source || !target) return;
      setEvidence({
        title: arrowSentence(pluralOf, arrow.relations.length, source, target),
        origin: source.kind === 'directory' ? undefined : arrow.source,
        relations: arrow.relations,
      });
    },
    [folder, pluralOf, sumsModel],
  );
  const openInbound = useCallback(
    (group: InboundGroup) => {
      if (group.relations.length === 1) return onEdgeRef.current(group.relations[0].id);
      const names = new Map(folder?.sums.items.map((item) => [item.id, item.node.name]));
      setEvidence({
        title: `${inboundWord(t, group.kind, group.projects)} · ${pluralOf(group.relations.length, '{count} reference', '{count} references')}`,
        from: group.sources.map((source) => source.label).join(', '),
        to: group.targets.length
          ? group.targets.map((id) => names.get(id) ?? id).join(', ')
          : writtenPath(sumsModel, overviewPath),
        toPath: group.targets.length ? undefined : overviewPath,
        relations: group.relations,
      });
    },
    [folder, t, pluralOf, overviewPath, sumsModel],
  );
  const openGroup = useCallback(
    (group: OutsideGroup) => {
      if (group.relations.length === 1) return onEdgeRef.current(group.relations[0].id);
      setEvidence({
        title: `${outsideWord(t, group.kind, group.projects, group.base)} · ${pluralOf(group.relations.length, '{count} reference', '{count} references')}`,
        from: writtenPath(sumsModel, overviewPath),
        fromPath: overviewPath,
        to: group.targets.map((target) => target.label).join(', '),
        relations: group.relations,
      });
    },
    [t, pluralOf, overviewPath, sumsModel],
  );
  // A grid has no arrows crossing its caption. On short maps reduce the
  // whitespace around the caption before letting the last row fall below it.
  const shortGrid = !!(
    folder?.layout.grid &&
    folder.layout.inboundBox &&
    !memory &&
    mapHeight < 420 &&
    headroom < 0
  );
  const folderNodes = useMemo(() => {
    if (!folder) return null;
    const { sums, layout: placed } = folder;
    const items = new Map(sums.items.map((item) => [item.id, item]));
    const { cardWidth } = placed.geometry;
    const fixed = { draggable: false, selectable: false, focusable: false };
    const nodes: Node[] = [];
    const first = placed.columns[0]?.x ?? 0,
      last = (placed.columns.at(-1)?.x ?? 0) + cardWidth;
    for (const [id, x, width] of [
      ['room:left', placed.left, first - placed.left],
      ['room:right', last, placed.left + placed.width - last],
    ] as const)
      if (width > 0)
        nodes.push({
          id,
          type: 'room',
          position: { x, y: 0 },
          style: { width, height: 1 },
          data: {},
          ...fixed,
        });
    if (placed.grid)
      nodes.push({
        id: 'lane:0',
        type: 'lane',
        position: { x: 0, y: shortGrid ? -25 : -32 },
        style: { maxWidth: Math.max(cardWidth, placed.width) },
        data: { text: missingOnly ? t('Broken reference') : noArrowsSentence(t, sums) },
        ...fixed,
      });
    const cardNode = (card: CardPlace, hidden = false): Node => {
      const item = items.get(card.id)!;
      const badge = badgeFor?.(item.node, overviewPath);
      const focusHint = item.folder
        ? t('Open folder {name}', { name: item.node.name })
        : card.id === marked || sums.items.length > 1 || sums.totals.written || sums.totals.inbound
          ? t('Focus on this file’s links. Choose “Folder map” to go back.')
          : undefined;
      return {
        id: card.id,
        type: 'file',
        ...cardAccess(item.node, !!badge || card.id === marked, focusHint),
        position: { x: card.x, y: card.y },
        style: { width: cardWidth, height: card.height },
        draggable: false,
        hidden,
        className: card.group === 'loose' ? 'folder-loose' : undefined,
        data: {
          file: item.node,
          badge,
          item,
          note: false,
          incoming: item.incoming,
          outgoing: item.outgoing,
          focused: card.id === marked,
          focusHint,
          childPath:
            item.folder && card.id === marked && inspected?.startsWith(card.id + '/')
              ? inspected.slice(card.id.length + 1)
              : undefined,
          inTrace: false,
          ports: [],
          currentDirectory: false,
          rootReference: false,
          filtered: false,
          outside: false,
          dimmed: false,
          matched: false,
          grid: placed.grid,
        },
      };
    };
    if (memory) {
      nodes.push({
        id: 'memory',
        type: 'memory',
        position: { x: memoryX, y: memoryY },
        style: { width: memoryWidth, height: memoryHeight },
        ...fixed,
        data: {
          ...memory,
          projectName: overviewPath.split('/').at(-1) || overviewPath,
          open: memoryOpen,
          selected: memorySelection,
          select: (id: string) => {
            // Once a document opens, let the panel layout fit the map again.
            setMemoryChoice(undefined);
            selectRef.current(id);
          },
          toggle: () => setMemoryChoice({ path: memory.path, open: !memoryOpen }),
        },
      });
    }
    for (const card of placed.cards) nodes.push(cardNode(card));
    if (placed.inboundBox)
      nodes.push({
        id: 'inbound',
        type: 'inbound',
        position: { x: placed.inboundBox.x, y: placed.inboundBox.y + (shortGrid ? 14 : 0) },
        style: { width: placed.inboundBox.width, height: placed.inboundBox.height },
        ...fixed,
        data: {
          groups: sums.inbound,
          names: new Map(sums.items.map((item) => [item.id, item.node.name])),
          open: openInbound,
        },
      });
    if (placed.outsideBox)
      nodes.push({
        id: 'outside',
        type: 'outside',
        position: { x: placed.outsideBox.x, y: placed.outsideBox.y },
        style: { width: placed.outsideBox.width, height: placed.outsideBox.height },
        ...fixed,
        data: {
          groups: sums.outside,
          names: new Map(sums.items.map((item) => [item.id, item.node.name])),
          open: openGroup,
        },
      });
    const block = looseBlock;
    if (block) {
      nodes.push({
        id: 'rule:loose',
        type: 'rule',
        position: { x: block.rule.x, y: block.rule.y },
        style: { width: block.rule.width, height: block.rule.height },
        hidden: !looseShown,
        data: { count: block.rule.width > 1 && block.rule.height > 1 ? block.cards.length : 0 },
        ...fixed,
      });
      for (const card of block.cards) nodes.push(cardNode(card, !looseShown));
    }
    return nodes;
  }, [
    folder,
    overviewPath,
    shortGrid,
    missingOnly,
    badgeFor,
    t,
    openGroup,
    openInbound,
    marked,
    inspected,
    looseBlock,
    memoryX,
    memoryY,
    memoryWidth,
    looseShown,
    memory,
    memoryOpen,
    memoryHeight,
    memorySelection,
  ]);
  const folderEdges = useMemo(() => {
    if (!folder) return null;
    const { sums, layout: placed } = folder;
    const items = new Map(sums.items.map((item) => [item.id, item]));
    const color = 'var(--edge-color, #648ca7)';
    const inFocus = active.card
      ? folderFocus(placed, active.card)
      : active.arrow
        ? [folderArrowFocus(placed, active.arrow)].filter((route) => !!route)
        : [];
    const ids = new Set(inFocus.map((route) => route.arrow.id));
    const routes = [...placed.routes.filter((route) => !ids.has(route.arrow.id)), ...inFocus];
    const edges = routes.map((route): Edge => {
      const source = items.get(route.arrow.source)!.node,
        target = items.get(route.arrow.target)!.node;
      const count = route.arrow.relations.length;
      const state = active.card || active.arrow ? (ids.has(route.arrow.id) ? 'lit' : 'faded') : '';
      return {
        id: route.arrow.id,
        source: route.arrow.source,
        target: route.arrow.target,
        sourceHandle: 'out',
        targetHandle: 'in',
        type: 'summed',
        className: state,
        data: {
          route,
          source,
          target,
          open: openArrow,
          state,
          head: `url(#${head})`,
        },
        style: {
          stroke: state === 'lit' ? 'var(--accent)' : color,
          strokeWidth: route.stroke + (state === 'lit' ? 0.6 : 0),
        },
        ariaLabel: arrowSentence(pluralOf, count, source, target),
        animated: false,
      };
    });
    // Connect a missing group only when there is one origin and an empty corridor.
    const box = placed.outsideBox;
    const group = sums.outside.length === 1 && sums.outside[0];
    if (box && group && group.kind === 'missing' && group.sources.length === 1) {
      const source = placed.cards.find((card) => card.id === group.sources[0]);
      const width = placed.geometry.cardWidth;
      if (
        source &&
        source.x + width < box.x &&
        placed.cards.every((card) => card.x <= source.x || card.x >= box.x)
      ) {
        const stroke = 'var(--tone-problem)';
        edges.push({
          id: 'missing-link',
          className: 'missing-link',
          source: source.id,
          sourceHandle: 'out',
          target: 'outside',
          targetHandle: 'missing',
          style: { stroke, strokeDasharray: '4 3', strokeWidth: 1.4 },
          markerEnd: { type: MarkerType.ArrowClosed, color: stroke },
          ariaLabel: t('Missing targets from {name}', { name: items.get(source.id)!.node.name }),
          selectable: false,
          focusable: false,
        });
      }
    }
    return edges;
  }, [folder, pluralOf, openArrow, active.card, active.arrow, head, t]);
  const focusMap = !!fileFocus;
  const fileLayout = useMemo(() => {
    const flowNodes: Node[] = [];
    const absolute = new Map<string, { x: number; y: number }>();
    let y = 0;
    const layers = pathsOnly
      ? pathLayers(
          graph.files,
          graph.bundles.flatMap((bundle) => bundle.relations),
          graphFocus,
        )
      : undefined;
    const rootGroupIds = new Map<string, string>();
    const bases = new Set((model.external ?? []).map((base) => base.path));
    const groupOf = (n: FileNode) =>
      n.listRoot && bases.has(n.listRoot) ? n.listRoot : n.root || '';
    const groups = [
      ...model.roots.map((r) => ({ key: r.path, name: r.name })),
      ...(model.external ?? []).map((base) => ({
        key: base.path,
        name: externalLabel(base),
      })),
      { key: '', name: t('References outside this context') },
    ];
    for (const group of groups) {
      const files = graph.files.filter((n) => groupOf(n) === group.key);
      if (!files.length) continue;
      const groupId = `root:${group.key}`;
      rootGroupIds.set(group.key, groupId);
      const placed = positionFiles(files, graphFocus, graph.allowed, trace, stackFiles, layers);
      const lanes =
        pathsOnly || (!trace?.found && !selected) || !group.key
          ? []
          : stackFiles
            ? [trace?.found ? t('Files of the trace ↓') : t('Sources ↑ · selection · targets ↓')]
            : trace?.found
              ? []
              : [
                  t('What points to the selection'),
                  t('File being inspected'),
                  t('Where the selection points'),
                ];
      const flat = group.key === contextPath;
      if (!flat)
        flowNodes.push({
          id: groupId,
          type: 'root',
          position: { x: 0, y },
          data: { name: group.name, path: group.key, lanes },
          style: { width: placed.width, height: placed.height },
          draggable: false,
          selectable: false,
          zIndex: -1,
        });
      for (const file of files) {
        const position = placed.positions.get(file.id)!;
        const counts = referenceCounts(sumsModel, file);
        const badge = badgeFor?.(file);
        absolute.set(file.id, { x: position.x, y: position.y + y });
        flowNodes.push({
          id: file.id,
          type: 'file',
          ...cardAccess(file, !!badge || file.id === selected),
          parentId: flat ? undefined : groupId,
          extent: flat ? undefined : 'parent',
          position: flat ? { x: position.x, y: position.y + y } : position,
          data: {
            file,
            badge,
            note: !!model.notes[file.id],
            incoming: counts.into,
            outgoing: counts.out,
            missingTargets: counts.missing,
            focused: file.id === selected,
            inTrace: !!trace?.found && trace.nodes.includes(file.id),
            ports: [],
            filtered: !!filter,
            rootReference:
              file.kind === 'directory' && model.roots.some((root) => root.path === file.path),
            stacked: stackFiles,
            focusMap,
            currentDirectory:
              file.kind === 'directory' && file.path === (overviewPath || contextPath),
            outside: !!contextPath && file.root === null && !file.listRoot,
            dimmed: !!filter && !filter.nodes.has(file.id),
            matched: !!filter && filter.nodes.has(file.id),
          },
        });
      }
      y += placed.height + 100;
    }
    const ports = new Map<
      string,
      { id: string; type: 'source' | 'target'; side: Position; order: number }[]
    >();
    const addPort = (
      id: string,
      port: { id: string; type: 'source' | 'target'; side: Position; order: number },
    ) => ports.set(id, [...(ports.get(id) || []), port]);
    const names = new Map(
      graph.files.map((file) => {
        const label = writtenPath(sumsModel, file.id);
        return [file.id, label.startsWith('/') ? file.name : label];
      }),
    );
    const missing = new Set(
      graph.files.filter((file) => file.status === 'missing').map((file) => file.id),
    );
    const flowEdges: Edge<BundleData>[] = graph.bundles.map((bundle) => {
      const source = absolute.get(bundle.source)!,
        target = absolute.get(bundle.target)!;
      const sameColumn = source.x === target.x;
      const commonSide = source.x < 440 ? Position.Left : Position.Right;
      const forward = target.x > source.x || (target.x === source.x && target.y >= source.y);
      addPort(bundle.source, {
        id: `${bundle.id}:source`,
        type: 'source',
        side: sameColumn ? commonSide : forward ? Position.Right : Position.Left,
        // Nest the long arcs outside shorter ones in the stacked view.
        order: sameColumn
          ? source.y + 1 / (target.y - source.y || 1)
          : target.y + (forward ? 0 : -TILE_HEIGHT / 3),
      });
      addPort(bundle.target, {
        id: `${bundle.id}:target`,
        type: 'target',
        side: sameColumn ? commonSide : forward ? Position.Left : Position.Right,
        order: sameColumn
          ? target.y + 1 / (source.y - target.y || 1)
          : source.y + (forward ? 0 : TILE_HEIGHT / 3),
      });
      const traced = bundle.steps.length > 0;
      const matched = !!filter && bundle.relations.some((edge) => filter.edges.has(edge.id));
      const dimmed = !!filter && !matched;
      const broken = missing.has(bundle.target);
      const color = broken
        ? 'var(--tone-problem)'
        : matched
          ? 'var(--accent, #014a94)'
          : traced
            ? 'var(--purple, #8988f5)'
            : 'var(--edge-color, #648ca7)';
      return {
        className: dimmed ? 'filter-dimmed' : matched ? 'filter-matched' : '',
        id: bundle.id,
        source: bundle.source,
        target: bundle.target,
        sourceHandle: `${bundle.id}:source`,
        targetHandle: `${bundle.id}:target`,
        type: 'relation',
        data: { bundle, inspect: () => inspect(bundle) },
        markerEnd: { type: MarkerType.ArrowClosed, color },
        style: {
          opacity: dimmed ? 0.14 : 1,
          stroke: color,
          strokeDasharray: broken ? '4 3' : undefined,
          strokeWidth: matched ? 3 : traced ? 2.8 : bundle.relations.length > 1 ? 2 : 1.4,
        },
        ariaLabel: pluralOf(
          bundle.relations.length,
          '{count} relation: {source} → {target}',
          '{count} relations: {source} → {target}',
          { source: names.get(bundle.source)!, target: names.get(bundle.target)! },
        ),
        animated: false,
      };
    });
    for (const node of flowNodes)
      if (node.type === 'file') {
        const nodePorts = ports.get(node.id) || [];
        node.data.ports = nodePorts.map((port) => {
          const sidePorts = nodePorts
            .filter((p) => p.side === port.side)
            .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
          return {
            ...port,
            offset: 18 + ((sidePorts.indexOf(port) + 1) * 64) / (sidePorts.length + 1),
          };
        });
      }
    for (const root of model.roots)
      if (
        root.parent &&
        rootGroupIds.has(root.parent) &&
        rootGroupIds.has(root.path) &&
        !contextPath &&
        !filter
      )
        flowEdges.push({
          id: `hierarchy:${root.path}`,
          source: rootGroupIds.get(root.parent)!,
          target: rootGroupIds.get(root.path)!,
          type: 'default',
          label: pluralOf(root.level, 'contains · +{count} level', 'contains · +{count} levels'),
          markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--edge-color, #648ca7)' },
          style: { stroke: 'var(--edge-color, #648ca7)', strokeWidth: 1.4, strokeDasharray: '5 5' },
          animated: false,
        });
    return { nodes: flowNodes, edges: flowEdges as Edge[] };
  }, [
    model,
    sumsModel,
    badgeFor,
    graph,
    selected,
    graphFocus,
    trace,
    inspect,
    focusMap,
    stackFiles,
    contextPath,
    overviewPath,
    filter,
    pathsOnly,
    t,
    pluralOf,
  ]);
  const layout = useMemo(
    () => (folderNodes && folderEdges ? { nodes: folderNodes, edges: folderEdges } : fileLayout),
    [folderNodes, folderEdges, fileLayout],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(layout.nodes);
  const fileShape = folder ? '' : graph.files.map((file) => file.id + ':' + file.status).join('\0');
  const previousShape = useRef(fileShape);
  useLayoutEffect(() => {
    if (previousShape.current !== fileShape) manualViewport.current = false;
    previousShape.current = fileShape;
    setNodes((previous) => {
      if (!manualViewport.current || folderNodes) return layout.nodes;
      const positions = new Map(previous.map((node) => [node.id, node]));
      return layout.nodes.map((node) => {
        const existing = positions.get(node.id);
        return existing && node.type === 'file' && existing.parentId === node.parentId
          ? { ...node, position: existing.position }
          : node;
      });
    });
  }, [layout.nodes, folderNodes, setNodes, fileShape]);
  const focusIds = trace?.found
    ? trace.nodes.filter((id) => graph.files.some((file) => file.id === id))
    : selected
      ? [
          selected,
          ...graph.bundles
            .filter((bundle) => bundle.source === selected || bundle.target === selected)
            .slice(0, 4)
            .flatMap((bundle) => [bundle.source, bundle.target]),
        ].filter((id, i, ids) => ids.indexOf(id) === i)
      : [];
  // An entry file can be connected to a neighbor without touching the focus.
  // Frame the complete small network, keeping the selected card first.
  if (selected && !trace?.found && !filter && graph.files.length <= 5) {
    for (const { source, target } of graph.bundles) {
      if (!focusIds.includes(source)) focusIds.push(source);
      if (!focusIds.includes(target)) focusIds.push(target);
    }
  }
  const compactAnchor =
    selected ||
    (trace?.found ? trace.nodes[0] : '') ||
    graph.files.find((file) => file.kind === 'entry')?.id ||
    graph.files[0]?.id;
  const rows = folder ? [...folder.layout.cards].sort((a, b) => a.y - b.y || a.x - b.x) : [];
  const firstRow = rows.filter((card) => card.y < (rows[0]?.y ?? 0) + (rows[0]?.height ?? 0));
  const looseFramed = looseBlock && looseShown ? looseBlock.cards : [];
  const framedIds = folder
    ? [
        ...(memory ? ['memory'] : []),
        'lane:0',
        'room:left',
        'room:right',
        ...firstRow.map((card) => card.id),
        ...(folder.layout.inboundBox ? ['inbound'] : []),
        ...rows.slice(firstRow.length).map((card) => card.id),
        ...(folder.layout.outsideBox ? ['outside'] : []),
        ...looseFramed.map((card) => card.id),
      ]
    : compact && (!focusIds.length || trace?.found)
      ? compactAnchor
        ? [compactAnchor]
        : []
      : focusIds.length
        ? focusIds
        : graph.files.map((file) => file.id);
  const looseRight = folder && place === 'right' && looseShown ? folder.layout.blocks!.right : null;
  const fitPadding =
    shortGrid || ((memory || missingOnly) && mapWidth < 880 && !looseRight)
      ? 0.005
      : looseRight
        ? Math.min(
            FOLDER_FIT_PADDING,
            Math.max(0, mapWidth / (looseRight.width * folderReadableZoom()) - 1),
          )
        : folder || (stackFiles && !trace?.found)
          ? FOLDER_FIT_PADDING
          : FIT_PADDING;
  function focus(instance: ReactFlowInstance<Node, Edge> | null) {
    if (!instance) return;
    fitReadable(
      instance,
      framedIds,
      areaRef.current?.clientWidth || 800,
      areaRef.current?.clientHeight || 400,
      glideDuration(),
      fitPadding,
      !!folder,
    );
  }
  useEffect(() => {
    if (refocus.current !== selected || !selected) return;
    // React Flow replaces the plain card with a group when its actions appear.
    // Focus the new name button after that update, before the next paint.
    const frame = requestAnimationFrame(() => {
      const tile = [
        ...(containerRef.current?.querySelectorAll<HTMLElement>('.react-flow__node-file') ?? []),
      ].find((element) => element.dataset.id === selected);
      if (tile && getComputedStyle(tile).visibility !== 'hidden') {
        refocus.current = '';
        (tile.querySelector<HTMLElement>('.card-action') ?? tile).focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, nodes]);
  const cardOf = (target: EventTarget) => {
    const tile = (target as HTMLElement).closest?.<HTMLElement>('.react-flow__node-file');
    return (folder && tile?.dataset.id) || '';
  };
  const tileEvents = {
    onFocus: (event: FocusEvent) => {
      const card = cardOf(event.target);
      if (card) setKeyed(card);
    },
    onBlur: (event: FocusEvent) => {
      if (cardOf(event.target)) setKeyed('');
    },
    // The first click can move the tile. Route the second click to the original target.
    onMouseDownCapture: (event: ReactMouseEvent) => {
      if (secondClick(event)) event.stopPropagation();
    },
    onClickCapture: (event: ReactMouseEvent) => {
      const last = secondClick(event);
      lastSelection.current = null;
      if (!last) return;
      event.stopPropagation();
      event.preventDefault();
      inspectTile(last.id);
    },
    onKeyDown: (event: KeyboardEvent) => {
      const tile = event.target as HTMLElement;
      if (
        (event.key !== 'Enter' && event.key !== ' ') ||
        !tile.classList.contains('react-flow__node-file')
      )
        return;
      const id = tile.dataset.id;
      if (!id) return;
      event.preventDefault();
      if (id === selected) inspectTile(id);
      else {
        refocus.current = id;
        onSelect(id);
      }
    },
  };
  const flow = (
    <ReactFlow
      defaultViewport={lastViewport.current ?? { x: 0, y: 0, zoom: 0.75 }}
      key={`${model.roots.map((r) => r.path).join('|')}|${selected}|${overviewPath}|${trace?.nodes.join('|')}`}
      nodes={nodes}
      edges={layout.edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onMove={(event) => {
        if (event) manualViewport.current = true;
      }}
      nodesDraggable={!folder}
      onNodeDragStart={() => {
        manualViewport.current = true;
      }}
      onNodeClick={(event, n) => {
        if (n.type !== 'file') return;
        if (n.id === selected) return inspectTile(n.id);
        if (event.detail === 0) refocus.current = n.id;
        else lastSelection.current = { id: n.id, at: event.timeStamp };
        onSelect(n.id);
      }}
      zoomOnDoubleClick={false}
      onEdgeClick={(_, e) => {
        if (e.type === 'summed')
          openArrow((e.data as { route: { arrow: FolderArrow } }).route.arrow);
        else if (e.data) inspect((e.data as BundleData).bundle);
      }}
      // Reflow can move a different card under a stationary pointer.
      onNodeMouseMove={(_, n) => {
        if (folder && n.type === 'file' && lit.card !== n.id) setLit({ card: n.id, arrow: '' });
      }}
      onNodeMouseLeave={() => {
        if (folder) setLit((now) => (now.card ? { card: '', arrow: '' } : now));
      }}
      onEdgeMouseMove={(_, e) => {
        if (e.type === 'summed' && lit.arrow !== e.id) setLit({ card: '', arrow: e.id });
      }}
      onEdgeMouseLeave={() => {
        if (folder) setLit((now) => (now.arrow ? { card: '', arrow: '' } : now));
      }}
      nodesConnectable={false}
      edgesReconnectable={false}
      deleteKeyCode={null}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      proOptions={HIDE_CREDIT}
      onInit={(instance) => {
        instanceRef.current = instance;
      }}
      aria-label={t('Architecture map')}
      colorMode={theme}
    >
      <Background color={theme === 'dark' ? '#25394f' : '#d7e2ed'} gap={22} size={1} />
      <AutoFocus
        ids={framedIds}
        compact={folder ? compact : stackFiles}
        manualViewport={manualViewport}
        glide={lastViewport.current !== null}
        padding={fitPadding}
        everyColumn={!!folder}
        least={folder || trace?.found ? folderReadableZoom : fileReadableZoom}
        shape={
          folder
            ? `${folder.layout.geometry.cardWidth}:${folder.layout.left}:${folder.layout.width}:${place}:${memoryBeside}:${memoryHeight}:${looseBlock?.rule.x}`
            : fileShape
        }
      />
      <ZoomWatch zoom={zoom} />
    </ReactFlow>
  );
  const zoomBy = (closer: boolean) => {
    manualViewport.current = true;
    void (closer ? instanceRef.current?.zoomIn() : instanceRef.current?.zoomOut());
  };
  const fitAll = () => {
    const flow = instanceRef.current;
    if (!flow) return;
    manualViewport.current = true;
    const nodes = flow.getNodes().filter((node) => !node.hidden);
    if (!nodes.length) return;
    frameBounds(
      flow,
      flow.getNodesBounds(nodes),
      areaRef.current?.clientWidth || 800,
      areaRef.current?.clientHeight || 400,
      MIN_ZOOM,
      1,
      memory && mapWidth < 880 ? 0.02 : 0.1,
      glideDuration(),
    );
  };
  const corners = (
    notes: MapNote[],
    {
      drawn = true,
      items,
      unnumbered = false,
      hiddenArrows = false,
      hiddenNumbers = false,
    }: {
      drawn?: boolean;
      items?: MapItems;
      unnumbered?: boolean;
      hiddenArrows?: boolean;
      hiddenNumbers?: boolean;
    } = {},
  ) => (
    <MapCorners
      notes={notes}
      fileFocus={fileFocus}
      drawn={drawn}
      items={items}
      summed={!!folder}
      unnumbered={unnumbered}
      hiddenArrows={hiddenArrows}
      hiddenNumbers={hiddenNumbers}
      zoom={zoom}
      minZoom={MIN_ZOOM}
      maxZoom={MAX_ZOOM}
      onZoomIn={() => zoomBy(true)}
      onZoomOut={() => zoomBy(false)}
      onFit={fitAll}
      focusPath={marked ? inspected : undefined}
      onFocus={
        selected
          ? () => focus(instanceRef.current)
          : marked && inspected
            ? () => onSelect(inspected)
            : undefined
      }
    />
  );
  if (folder) {
    const { sums, layout: placed } = folder;
    const out = placed.omitted.length + (looseShown ? placed.looseOmitted.length : 0);
    const omitted = pluralOf(
      out,
      '{count} item over the limit of {limit} cards',
      '{count} items over the limit of {limit} cards',
      { limit: FOLDER_MAP_LIMIT },
    );
    const notes: MapNote[] = out ? [{ key: 'omitted', text: omitted, title: omitted }] : [];
    if (marked && !out) {
      notes.push({
        key: 'folder',
        text: (
          <>
            <Folder aria-hidden size={13} className="map-folder-icon" />
            <span className="visually-hidden">{t('Folder')} · </span>
            <bdi className="map-folder-name">{overviewPath.split('/').pop() || '/'}</bdi>
          </>
        ),
        title: overviewPath,
      });
    }
    const block = looseBlock;
    const blockInView = () => {
      const flow = instanceRef.current,
        area = areaRef.current;
      if (!flow || !area || !block) return true;
      const { x, y, zoom } = flow.getViewport();
      const width = placed.geometry.cardWidth;
      return block.cards.every(
        (card) =>
          x + card.x * zoom >= -0.5 &&
          x + (card.x + width) * zoom <= area.clientWidth + 0.5 &&
          y + card.y * zoom >= CORNER_ROOM - 0.5 &&
          y + (card.y + card.height) * zoom <= area.clientHeight + 0.5,
      );
    };
    const missing =
      placed.outsideBox && sums.outside.length === 1 && sums.outside[0].kind === 'missing'
        ? sums.outside[0].targets.length
        : 0;
    const extraCards = Number(!!placed.inboundBox) + Number(!!placed.outsideBox && !missing);
    const items: MapItems | undefined =
      !placed.grid && placed.linked.length && placed.unlinked.length
        ? {
            all: sums.items.length + extraCards,
            linked: placed.linked.length + extraCards,
            memory: !!memory,
            missing,
            shown: looseShown,
            onShow: (shown) => {
              if (shown === looseShown) return;
              manualViewport.current = !shown || blockInView();
              setLooseShown(shown);
            },
          }
        : undefined;
    return (
      <div
        ref={containerRef}
        className={`canvas-wrap contextual-canvas folder-map ${compact ? 'compact-context' : ''}`}
        onPointerLeave={() => {
          if (lit.card || lit.arrow) setLit({ card: '', arrow: '' });
        }}
        data-pointing={!!lit.card || undefined}
        data-crossings={placed.crossings}
        data-hidden={placed.hidden}
        {...tileEvents}
      >
        <div className="map-area folder-map-area" ref={areaRef}>
          {corners(notes, {
            drawn: placed.cards.length > 0 || !!memory,
            items,
            unnumbered: placed.routes.length > 0 && !placed.quiet,
            hiddenArrows: placed.undrawn.length > 0,
            hiddenNumbers: placed.quiet > 0,
          })}
          {placed.cards.length || memory ? (
            <>
              <ArrowHead id={head} />
              {flow}
            </>
          ) : (
            <div className="folder-map-empty">
              <p>{noArrowsSentence(t, sums)}</p>
              {sums.inbound.length > 0 && (
                <InboundCard groups={sums.inbound} names={new Map()} open={openInbound} />
              )}
            </div>
          )}
          {evidence && (
            <FolderEvidenceList
              key={`${evidence.from}>${evidence.to}`}
              evidence={evidence}
              place={(path) => writtenPath(sumsModel, path)}
              onEdge={(id) => {
                onEdge(id);
                setEvidence(null);
              }}
              onClose={() => setEvidence(null)}
            />
          )}
        </div>
      </div>
    );
  }
  return (
    <div
      ref={containerRef}
      className={`canvas-wrap contextual-canvas ${compact ? 'compact-context' : ''}`}
      {...tileEvents}
    >
      <div className="map-area" ref={areaRef}>
        {corners(
          graph.hidden > 0
            ? [
                {
                  key: 'inspector',
                  text: t('+{count} in the inspector', { count: graph.hidden }),
                  title:
                    overviewPath && !selected && !trace
                      ? t('+{count} not on the map: items of this folder in the inspector', {
                          count: graph.hidden,
                        })
                      : t('+{count} not on the map: relations of the file in the inspector', {
                          count: graph.hidden,
                        }),
                },
              ]
            : [],
        )}
        {flow}
        {activeBundle && (
          <section className="canvas-evidence-picker" aria-label={t('Evidence of the arrow')}>
            <header>
              <strong>
                {pluralOf(
                  activeBundle.relations.length,
                  '{count} relation between these files',
                  '{count} relations between these files',
                )}
              </strong>
              <button
                aria-label={t('Close the evidence of the arrow')}
                onClick={() => setBundleId('')}
              >
                <X size={15} />
              </button>
            </header>
            <p title={activeBundle.source}>{activeBundle.source}</p>
            <p title={activeBundle.target}>→ {activeBundle.target}</p>
            <div>
              {activeBundle.relations.map((edge) => (
                <button
                  key={edge.id}
                  onClick={() => {
                    onEdge(edge.id);
                    setBundleId('');
                  }}
                >
                  <strong>
                    {t('{relation} · line {line}', {
                      relation: relations[edge.kind] || edge.kind,
                      line: String(edge.line),
                    })}
                  </strong>
                  <small>{edge.origin}</small>
                  <span>{edge.evidence}</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
