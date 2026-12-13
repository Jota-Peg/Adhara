import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  Filter,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  History,
  Languages,
  Home,
  PanelLeft,
  PanelRight,
  RotateCcw,
  Signpost,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Code2,
  Copy,
  FileText,
  FolderOpen,
  FolderPlus,
  GitBranch,
  Layers,
  MessageSquare,
  Plus,
  RefreshCw,
  Route,
  ScanSearch,
  ShieldCheck,
  X,
  Moon,
  Sun,
  PencilLine,
  PencilOff,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  bounds,
  defaultBottomHeight,
  defaultBottomHeightCss,
  defaults,
  explorerRoom,
  inspectorMax,
  paneMinHeight,
  ResizeHandle,
  useHeight,
  useLayout,
  usePresence,
  useWindowHeight,
  useWindowWidth,
} from './layout';
import { ApiError, api, connect, editLimits, loadModel, onReconnect, setExpected } from './api';
import { applyTheme, readTheme } from './theme';
import type { Theme } from './theme';
import { LANGUAGES, useI18n } from './i18n';
import type { Translator } from './i18n';
import { serverText } from './serverText';
import MapWorkspace from './MapWorkspace';
import AuditPanel, {
  allProjects,
  defaultAuditView,
  observationEdge,
  unresolvedFilter,
} from './AuditPanel';
import type { AuditView } from './AuditPanel';
import ChangesPanel, {
  deltaCount,
  describeContext,
  describeDelta,
  notCompared,
} from './ChangesPanel';
import { FilterDialog } from './MapFilters';
import { readFilters, writeFilters } from './mapFilters';
import type { MapFilter } from './mapFilters';
import {
  activeMode,
  contextFolder,
  dirname,
  shownView,
  viewFolder,
  viewFor,
  viewMode,
  visit,
  within,
  withFileContext,
  withMode,
} from './scopeNavigation';
import type { ScopeView, ViewMode, Visit } from './scopeNavigation';
import { hasFolderCard } from './folderMap';
import { looseShown } from './FolderMap';
import Explorer from './Explorer';
import { MenuButton } from './MenuButton';
import { BrandMark } from './BrandMark';
import { CasesDialog, CreateDialog, ForgetDialog, OpenDialog } from './Dialogs';
import HomeList from './HomeList';
import { HelpDialog, projectExclusions } from './Help';
import { Tour, useTour } from './Tour';
import { notEditable, observationKey, targetRanges } from './editing';
import { codeLanguage, codeSpans, syntaxNodes, tomlLines } from './codeText';
import { Highlighter, syntaxLanguage } from './syntax';
import { configFacts, conventionsText, cutLines, shownContext, withheldText } from './context';
import {
  EditButton,
  EditingDialogs,
  EditorSlot,
  ReadBand,
  StaleNotice,
  cursorText,
  editingStatus,
  heldEditorLine,
  holdReadOnlyPlace,
  motiveOf,
  restoreReadOnlyPlace,
  useEditing,
} from './FileEditor';
import type { FileNode, Issue, Model, Relation, Trace } from './types';
import {
  isCountedFile,
  isFile,
  isUnresolved,
  kinds,
  objectType,
  outsideInventory,
  relations,
  relationTally,
  otherProjectNote,
  resolutionLabel,
  resolutionNote,
  scopeKinds,
  statuses,
} from './types';
import { fieldText, namedPath, resolveTracePath, rootRelative } from './tracePath';
import type { TraceTarget } from './tracePath';
import { InspectorContext, ItemDecorationsContext } from './itemDecorations';
import type { InspectorAccess } from './itemDecorations';
import type { ItemDecorations } from './itemDecorations';
import {
  codeInfo,
  issueInfo,
  diagnose,
  nodeIndex,
  observationsByNode,
  projectOf,
  projectPath,
  showsMarker,
  countTone,
  lineTones,
} from './observations';
import type { Tone } from './observations';
import {
  Diagnosis,
  FileObservations,
  ObservationBadge,
  FolderObservations,
  ObservationMarker,
  ObservationTitle,
} from './Diagnosis';
import { classOf, filterActive, noClassFilter } from './fileClasses';
import { listingCauses, omittedAtLeast, partialReading } from './partialReading';
import type { PartialCause } from './partialReading';
import { ScanStatus } from './StatusSummary';
import { SummaryContent, SummaryPopover, summaryTitle } from './SummaryPanel';
import { partialProjects } from './summary';
import type { SummaryTab } from './SummaryPanel';
import type { ClassFilter } from './fileClasses';
import { markOf, rememberReason, rememberedReason, splitExpected } from './expected';

type Tool = 'trace' | 'audit' | 'changes';
type FieldProblem = Exclude<TraceTarget, { kind: 'found' }>;

function cardless(model: Model, view: ScopeView) {
  const item = model.nodes.find((node) => node.id === view.selected);
  return (
    !!item &&
    item.kind !== 'directory' &&
    !hasFolderCard(model, viewFolder(model, view), view.selected, looseShown())
  );
}

function toolName(tool: Tool, t: Translator['t']) {
  return tool === 'trace' ? t('Trace') : tool === 'audit' ? t('Audit') : t('Changes');
}

function toolTitle(tool: Tool, t: Translator['t']) {
  if (tool === 'trace') return t('Trace between files');
  if (tool === 'audit') return t('Audit of references');
  return t('Changes between scans');
}

const STATUS_LEAVING = ['cursor', 'editing', 'unsaved'] as const;
type StatusLeaving = (typeof STATUS_LEAVING)[number];
const STATUS_NAME_EM = 5;
const PREVIEW_LINES = 400;
const NO_ISSUES: Issue[] = [];
const PREVIEW_CONTEXT = 200;

function breakableName(name: string) {
  return name
    .split(/(?<=[-_./])/)
    .flatMap((part, index) => (index ? [<wbr key={index} />, part] : [part]));
}

function markedText(text: string, ranges: [number, number][]) {
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([start, end], index) => {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark className="line-target" key={index}>
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

function ListedFacts({
  facts,
  editable,
}: {
  facts: ReturnType<typeof configFacts>;
  editable: boolean;
}) {
  const { t } = useI18n();
  if (!facts?.state && !facts?.lines.length)
    return (
      <div className="panel-empty" role="status">
        <Code2 size={22} />
        <span>{editable ? t('Text shown when editing') : t('No settings read')}</span>
      </div>
    );
  return (
    <ul className="listed-facts" aria-label={t('Facts read')}>
      {facts.state && <li className="is-loss">{facts.state}</li>}
      {facts.lines.map((line) => (
        <li key={line}>
          <code>{line}</code>
        </li>
      ))}
    </ul>
  );
}

const SourcePreview = memo(function SourcePreview({
  path,
  text,
  line,
  target = '',
  syntax = '',
  cut = null,
  tones,
}: {
  path: string;
  text: string;
  line: number;
  target?: string;
  syntax?: string;
  cut?: { from: number; to: number } | null;
  tones?: Map<number, 'problem' | 'warning'>;
}) {
  const { t } = useI18n();
  const partialPreview = t(
    'Only the lines shown are on the page: the browser search (Ctrl+F) and copying do not reach the others.',
  );
  const lines = useMemo(() => text.split('\n'), [text]);
  const language = syntaxLanguage(path);
  const spans = useMemo(
    () => (language ? new Highlighter(language).lines(text) : undefined),
    [language, text],
  );
  const toml = useMemo(
    () => (codeLanguage(path) === 'toml' ? tomlLines(text) : undefined),
    [path, text],
  );
  const code = useRef<HTMLPreElement>(null);
  useLayoutEffect(() => {
    const element = code.current;
    restoreReadOnlyPlace(path, element);
    return () => holdReadOnlyPlace(path, element);
  }, [path]);
  const [shown, setShown] = useState({ top: PREVIEW_LINES, above: 0, below: 0 });
  const [around, setAround] = useState(() => heldEditorLine(path) ?? 0);
  const firstLine = useRef(line);
  useEffect(() => {
    if (line !== firstLine.current) setAround(0);
  }, [line]);
  const focus = around || line || (cut?.from ?? 0);
  const missing = line > lines.length;
  const far = focus > shown.top && focus <= lines.length;
  const start = far ? Math.max(0, focus - 1 - PREVIEW_CONTEXT - shown.above) : 0;
  const end = Math.min(lines.length, far ? focus + PREVIEW_CONTEXT + shown.below : shown.top);
  return (
    <>
      {missing && (
        <div className="source-context" role="status">
          {t(
            'Line {line} does not exist in the version of the file on disk, which ends at line {last}: it changed after the scan.',
            { line, last: lines.length },
          )}
        </div>
      )}
      {start > 0 && (
        <button
          className="load-more"
          title={partialPreview}
          onClick={() => setShown({ ...shown, above: shown.above + PREVIEW_LINES })}
        >
          {t('Show {count} earlier · {left} left', {
            count: Math.min(PREVIEW_LINES, start),
            left: start,
          })}
        </button>
      )}
      <pre
        className={language === 'markdown' ? 'source-code is-prose' : 'source-code'}
        ref={code}
        style={{ '--line-digits': String(lines.length).length } as CSSProperties}
      >
        {lines.slice(start, end).map((text, index) => {
          const number = start + index + 1;
          const highlighted = line === number;
          const ranges = highlighted ? targetRanges(text, target, syntax) : [];
          const left = !!cut && number >= cut.from && number <= cut.to;
          return (
            <Fragment key={number}>
              {cut?.from === number && (
                <div className="source-cut" role="note">
                  {t('Lines {from} to {to}: do not enter', {
                    from: String(cut.from),
                    to: String(cut.to),
                  })}
                </div>
              )}
              <div
                data-line={number}
                className={
                  [highlighted && 'highlight-line', left && 'is-left-out']
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              >
                <span className={tones?.has(number) ? `tone-${tones.get(number)}` : undefined}>
                  {number}
                </span>
                <code>
                  {!text
                    ? ' '
                    : spans
                      ? syntaxNodes(text, spans[number - 1] ?? [], { marks: ranges })
                      : ranges.length
                        ? markedText(text, ranges)
                        : toml
                          ? codeSpans(text, toml[number - 1])
                          : text}
                </code>
              </div>
            </Fragment>
          );
        })}
      </pre>
      {end < lines.length && (
        <button
          className="load-more"
          title={partialPreview}
          onClick={() =>
            setShown(
              far
                ? { ...shown, below: shown.below + PREVIEW_LINES }
                : { ...shown, top: shown.top + PREVIEW_LINES },
            )
          }
        >
          {t('Show {count} more · {left} left', {
            count: Math.min(PREVIEW_LINES, lines.length - end),
            left: lines.length - end,
          })}
        </button>
      )}
    </>
  );
});

function FileOptions({ id, model, text }: { id: string; model: Model; text: string }) {
  const files = useMemo(
    () => new Set(model.nodes.filter((n) => n.kind !== 'directory').map((n) => n.id)),
    [model],
  );
  const matches = useMemo(() => {
    const typed = text.toLowerCase();
    const designates = (value: string) =>
      model.roots.reduce(
        (count, root) =>
          count +
          Number(files.has(`${root.path}/${value}`)) +
          Number(
            value.startsWith(`${root.name}/`) &&
              files.has(`${root.path}/${value.slice(root.name.length + 1)}`),
          ),
        0,
      );
    const found: string[] = [];
    for (const node of model.nodes) {
      if (node.kind === 'directory') continue;
      const named = namedPath(model, node.path);
      if (!(typed.startsWith('/') ? node.path : named).toLowerCase().includes(typed)) continue;
      found.push(named !== node.path && designates(named) === 1 ? named : node.path);
      if (found.length === 100) break;
    }
    return found;
  }, [model, files, text]);
  return (
    <datalist id={id}>
      {matches.map((value) => (
        <option key={value} value={value} />
      ))}
    </datalist>
  );
}
type StripNotice = {
  key: string;
  text: string;
  tone: 'problem' | 'warning';
  action?: { label: string; run: () => void };
  dismiss?: () => void;
  dismissLabel?: string;
};

function WindowStrip({ notices }: { notices: StripNotice[] }) {
  const { t, plural } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (expanded) list.current?.focus();
  }, [expanded]);
  if (!notices.length) return null;
  const tone = notices.some((notice) => notice.tone === 'problem') ? 'problem' : 'warning';
  const body = (notice: StripNotice) => (
    <>
      <span className={`strip-text tone-${notice.tone}`}>{notice.text}</span>
      {notice.action && (
        <button className="strip-action" onClick={notice.action.run}>
          {notice.action.label}
        </button>
      )}
      {notice.dismiss && (
        <button
          className="icon-button"
          aria-label={notice.dismissLabel ?? t('Dismiss notice')}
          onClick={notice.dismiss}
        >
          <X size={15} />
        </button>
      )}
    </>
  );
  return (
    <div className={`error-banner strip-${tone}`} role={tone === 'problem' ? 'alert' : 'status'}>
      {notices.length === 1 ? (
        body(notices[0])
      ) : (
        <div className="strip-list">
          {!expanded && (
            <button
              className={`strip-action tone-${tone}`}
              aria-expanded={false}
              onClick={() => setExpanded(true)}
            >
              {plural(notices.length, '{count} notice', '{count} notices')}
            </button>
          )}
          {expanded && (
            <ul tabIndex={-1} ref={list}>
              {notices.map((notice) => (
                <li key={notice.key}>{body(notice)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ToolCount({ tone, children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className="tool-count" aria-hidden="true">
      {' · '}
      <span className={`dock-count${tone ? ` tone-${tone}` : ''}`}>{children}</span>
    </span>
  );
}

function WindowContexts({
  inspector,
  children,
}: {
  inspector: InspectorAccess;
  children: ReactNode;
}) {
  return <InspectorContext.Provider value={inspector}>{children}</InspectorContext.Provider>;
}
export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => applyTheme(theme), [theme]);
  const { t, plural: i18nPlural, rich, formatNumber, language, setLanguage } = useI18n();
  const otherLanguage = language === 'en' ? 'pt' : 'en';
  const [model, setModel] = useState<Model>();
  const shownRoots = useRef<string[]>([]);
  useEffect(() => {
    shownRoots.current = model?.roots.map((root) => root.path) ?? [];
  }, [model]);
  const [home, setHome] = useState('');
  const [parent, setParent] = useState('');
  const [error, setError] = useState('');
  const [copyFailed, setCopyFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [navigation, setNavigation] = useState<{ entries: Visit[]; index: number }>({
    entries: [{ selected: '', views: [] }],
    index: 0,
  });
  const { entries: history, index: historyIndex } = navigation;
  const { selected, views, held } = history[historyIndex];
  const onScreen = useRef(navigation.entries[navigation.index]);
  onScreen.current = navigation.entries[navigation.index];
  const { layout, setLayout, compact, isOpen, show, reset: resetLayout } = useLayout();
  const inspectorOpen = isOpen('inspector');
  const inspectorAccess = useMemo(
    () => ({ open: inspectorOpen, show: () => show('inspector', true) }),
    [inspectorOpen, show],
  );
  const bottomOpen = layout.bottom;
  const setBottomOpen = (bottom: boolean) => setLayout((previous) => ({ ...previous, bottom }));
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<'open' | 'add' | 'create' | 'help' | 'filters' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const [filters, setFilters] = useState<MapFilter[]>(readFilters);
  const [highlight, setHighlight] = useState('');
  const [filterView, setFilterView] = useState('');
  useEffect(() => {
    try {
      writeFilters(filters);
    } catch {
      // Filters still work in memory when storage is blocked.
    }
  }, [filters]);
  const activeFilter = filters.find((filter) => filter.id === highlight);
  const openFilter = filters.find((filter) => filter.id === filterView);
  const saveFilter = (filter: MapFilter) =>
    setFilters((previous) => [...previous.filter((item) => item.id !== filter.id), filter]);
  const openFilterView = (id: string) => {
    setFilterView(id);
    setBottomOpen(false);
  };
  const highlightFilter = (id: string) => {
    setHighlight(id);
    setBottomOpen(false);
  };
  const panelsBeforeHiding = useRef<
    { explorer: boolean; inspector: boolean; bottom: boolean } | undefined
  >(undefined);
  const hidePanels = () => {
    panelsBeforeHiding.current = {
      explorer: shown('explorer'),
      inspector: shown('inspector'),
      bottom: layout.bottom,
    };
    showPanel('explorer', false);
    showPanel('inspector', false);
    setBottomOpen(false);
  };
  const showPanels = () => {
    const before = panelsBeforeHiding.current ?? {
      explorer: true,
      inspector: false,
      bottom: false,
    };
    panelsBeforeHiding.current = undefined;
    if (before.inspector) showPanel('inspector', true);
    if (before.explorer || !before.inspector) showPanel('explorer', true);
    if (before.bottom) setBottomOpen(true);
  };
  const [bottom, setBottom] = useState<Tool>('trace');
  const [edgeId, setEdgeId] = useState('');
  const [sourceLine, setSourceLine] = useState(0);
  const [observation, setObservation] = useState<{
    id: string;
    node: string;
    line: number;
    target?: string;
    syntax?: string;
  }>();
  const [inspectorTab, setInspectorTab] = useState('source');
  const [note, setNote] = useState('');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setCopied(false);
  }, [selected]);
  useEffect(() => {
    if (copied) {
      const timer = setTimeout(() => setCopied(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [copied]);
  const [noteSaves, setNoteSaves] = useState<Record<string, { pending: boolean; error?: string }>>(
    {},
  );
  const savingNotes = useRef(new Set<string>());
  const savedNoteVersion = useRef(0);
  const confirmedNotes = useRef(new Map<string, { version: number; value: string }>());
  const [content, setContent] = useState<{ path: string; text: string; truncated: boolean }>();
  const [contentError, setContentError] = useState('');
  const [contentWithheld, setContentWithheld] = useState(false);
  const [contentLoading, setContentLoading] = useState(false);
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [direction, setDirection] = useState('directed');
  const [trace, setTrace] = useState<Trace | null>(null);
  const atHome =
    !!model &&
    (!model.roots.length ||
      (!selected && !(bottomOpen && bottom === 'trace' && trace) && !activeFilter && !openFilter));
  const [homePanels, setHomePanels] = useState<ReadonlySet<'explorer' | 'inspector'>>(new Set());
  const onHome = atHome || !model;
  useEffect(() => {
    if (!onHome) setHomePanels(new Set());
  }, [onHome]);
  const shown = (panel: 'explorer' | 'inspector') =>
    onHome ? homePanels.has(panel) : isOpen(panel);
  const showPanel = (panel: 'explorer' | 'inspector', open: boolean) => {
    if (!onHome) return show(panel, open);
    setHomePanels((previous) => {
      const next = new Set(previous);
      if (open) next.add(panel);
      else next.delete(panel);
      return next;
    });
  };
  const explorerShown = shown('explorer');
  const inspectorPanel = usePresence(!!model?.roots.length && shown('inspector'));
  const explorerPanel = usePresence(!!model?.roots.length && explorerShown);
  const windowWidth = useWindowWidth();
  const inspectorLimit = inspectorMax(
    windowWidth,
    model?.roots.length && explorerShown
      ? explorerRoom(windowWidth, layout.explorerWidth, compact)
      : 0,
    compact,
  );
  const inspectorWidth = Math.min(layout.inspectorWidth, inspectorLimit);
  const mainRef = useRef<HTMLElement>(null);
  const mainHeight = useHeight(mainRef);
  const windowHeight = useWindowHeight();
  const leastPane = paneMinHeight(windowHeight <= 550);
  const bottomRoom = mainHeight && !atHome ? mainHeight - leastPane : null;
  const [forgetting, setForgetting] = useState('');
  const closeForget = useCallback(() => setForgetting(''), []);
  const viewShown = !!model?.roots.length && !atHome;
  const tour = useTour(viewShown, dialog === null && !forgetting && !busy);
  const [startProblem, setStartProblem] = useState<FieldProblem>();
  const [endProblem, setEndProblem] = useState<FieldProblem>();
  const showPathEnd = useCallback((input: HTMLInputElement | null) => {
    if (input && document.activeElement !== input) input.scrollLeft = input.scrollWidth;
  }, []);
  useEffect(() => {
    for (const id of ['trace-start', 'trace-end'])
      showPathEnd(document.getElementById(id) as HTMLInputElement | null);
  }, [start, end, showPathEnd]);
  const chosen = useRef<Partial<Record<'start' | 'end', { text: string; id: string }>>>({});
  const fieldTarget = (which: 'start' | 'end', text: string): TraceTarget | null => {
    const choice = chosen.current[which];
    if (choice && choice.text === text) return { kind: 'found', id: choice.id };
    return model && text.trim() ? resolveTracePath(model, text, home) : null;
  };
  function fillField(which: 'start' | 'end', id: string) {
    const text = model ? fieldText(model, id) : id;
    chosen.current[which] = { text, id };
    (which === 'start' ? setStart : setEnd)(text);
  }
  const fieldTargets = useMemo(
    () => ({ start: fieldTarget('start', start), end: fieldTarget('end', end) }),
    [model, home, start, end],
  );
  const [traceError, setTraceError] = useState('');
  const [auditView, setAuditView] = useState<AuditView>(defaultAuditView);
  const auditViewModel = useRef<Model | undefined>(undefined);
  const [auditProject, setAuditProject] = useState(allProjects);
  const [summaryTab, setSummaryTab] = useState<SummaryTab>('scan');
  const [summaryChoice, setSummaryChoice] = useState<string | null>(null);
  const [summaryBox, setSummaryBox] = useState(false);
  const [summaryFocus, setSummaryFocus] = useState(false);
  const summaryButton = useRef<HTMLButtonElement>(null);
  const closeSummaryBox = useCallback((focus: boolean) => {
    setSummaryBox(false);
    if (focus) summaryButton.current?.focus();
  }, []);
  const [auditReveal, setAuditReveal] = useState('');
  const [classFilter, setClassFilter] = useState<ClassFilter>(noClassFilter);
  const [observationsHidden, setObservationsHidden] = useState(false);
  const [observationsFor, setObservationsFor] = useState('');
  const [occurrence, setOccurrence] = useState('');
  const [relationLimit, setRelationLimit] = useState(100);
  const [evidenceScope, setEvidenceScope] = useState('');
  const [evidenceLimit, setEvidenceLimit] = useState(100);
  useEffect(() => {
    setRelationLimit(100);
    setEvidenceLimit(100);
    setOccurrence('');
  }, [selected]);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastReading = useRef<number | undefined>(undefined);
  const readingsAsked = useRef(0);
  const readingOf = useRef(new WeakMap<Model, number>());
  const [contentVersion, setContentVersion] = useState(0);
  const [lineJump, setLineJump] = useState(0);
  const [editorFoot, setEditorFoot] = useState<HTMLElement | null>(null);
  const editing = useEditing({
    model,
    setEditing: (next) => setModel((previous) => previous && { ...previous, editing: next }),
    reread: () => updateModel('refresh', {}, { quiet: true, keepView: true }),
    lastReading: () => lastReading.current,
    readingsAsked: () => readingsAsked.current,
    readingOf: (of) => readingOf.current.get(of),
    changed: (path) => {
      if (path === sourcePath) setContentVersion((version) => version + 1);
    },
    reveal: (path) => {
      select(path);
      setInspectorTab('source');
      show('inspector', true);
    },
    error: setError,
  });
  const reconnected = useRef(() => {});
  reconnected.current = () =>
    void updateModel('workspace', undefined, { quiet: true, keepView: true }).catch(() => {});

  useEffect(() => {
    const stop = onReconnect(() => reconnected.current());
    connect()
      .then((session) => {
        setHome(session.home);
        setParent(session.defaultParent);
        return loadModel('workspace');
      })
      .then(setModel)
      .catch((e) => setError(e.message));
    return stop;
  }, []);
  const select = useCallback(
    (id: string, currentModel = model, inherit?: ViewMode, fileContext = false) => {
      setEdgeId('');
      setSourceLine(0);
      setInspectorTab('source');
      setNavigation((previous) => {
        const current = previous.entries[previous.index];
        if (current.selected === id && !fileContext) return previous;
        let next = visit(currentModel, current, id, inherit);
        const view = fileContext && viewFor(id, next.views);
        if (view) next = withFileContext(next, view.path);
        const entries = [...previous.entries.slice(0, previous.index + 1), next];
        return { entries, index: entries.length - 1 };
      });
    },
    [model],
  );
  const currentMode = activeMode(model, history[historyIndex]);
  function pick(id: string, inherit = currentMode) {
    const item = model?.nodes.find((node) => node.id === id);
    if (item?.kind === 'directory') return overview(id, inherit);
    const view = viewFor(id, visit(model, history[historyIndex], id, inherit).views);
    const structure =
      !!model &&
      (!!item?.listRoot || (view ? viewMode(model, view) !== 'map' : inherit === 'context'));
    const fileContext =
      !!model && !!view?.folderMap && !structure && view.selected === id && cardless(model, view);
    const again = id === selected;
    select(id, model, inherit, fileContext);
    if (item && !fileContext && (again || structure)) show('inspector', true);
  }
  function setViewMode(path: string, mode: ViewMode) {
    setNavigation((previous) => ({
      ...previous,
      entries: previous.entries.map((entry, index) => {
        if (index !== previous.index) return entry;
        const open = entry.views.find((item) => item.path === path);
        const next = withMode(
          entry,
          path,
          mode,
          mode === 'context' && model && open ? viewFolder(model, open) : undefined,
        );
        const view = next.views.find((item) => item.path === path);
        return mode === 'map' && model && view && cardless(model, view)
          ? withFileContext(next, path)
          : next;
      }),
    }));
  }
  function setFileContext(path: string) {
    setNavigation((previous) => ({
      ...previous,
      entries: previous.entries.map((entry, index) =>
        index === previous.index ? withFileContext(entry, path) : entry,
      ),
    }));
  }
  function overview(path = '', inherit = currentMode) {
    setHighlight('');
    select(path, model, inherit);
    if (path) setBottomOpen(false);
    setTrace(null);
    setSearch('');
  }
  function goHome() {
    overview();
    setFilterView('');
    setHomePanels(new Set());
  }
  function travel(delta: number) {
    setHighlight('');
    setNavigation((previous) => ({
      ...previous,
      index: Math.max(0, Math.min(previous.entries.length - 1, previous.index + delta)),
    }));
    setEdgeId('');
    setSourceLine(0);
    setTrace(null);
    setSearch('');
  }
  const node = useMemo(() => model?.nodes.find((n) => n.id === selected), [model, selected]);
  const summaryFolder =
    !node || atHome || isUnresolved(node)
      ? ''
      : node.kind === 'directory'
        ? node.id
        : dirname(node.id);
  const summaryRoots = model?.roots ?? [];
  const summaryProject =
    summaryChoice !== null &&
    (summaryChoice === allProjects || summaryRoots.some((root) => root.path === summaryChoice))
      ? summaryChoice
      : atHome && summaryRoots.length > 1
        ? allProjects
        : (projectOf(summaryRoots, summaryFolder || selected)?.path ??
          summaryRoots[0]?.path ??
          allProjects);
  const changes = deltaCount(model?.delta);
  const skipped = model?.delta ? notCompared(model.delta).length > 0 : false;
  const partial = useMemo(() => partialReading(model), [model]);
  const isDirectory = node?.kind === 'directory';
  const directoryEmpty = useMemo(
    () =>
      !model?.nodes.some(
        (n) =>
          n.path.slice(0, n.path.lastIndexOf('/')) === selected && !outsideInventory.has(n.status),
      ),
    [model, selected],
  );
  const nodeMap = model ? nodeIndex(model) : new Map<string, FileNode>();
  const split = model ? splitExpected(model) : undefined;
  const observations = useMemo(
    () => (model && split ? observationsByNode(model, split.issues) : new Map<string, Issue[]>()),
    [model, split],
  );
  const settledObservations = useMemo(
    () =>
      model && split ? observationsByNode(model, split.expectedIssues) : new Map<string, Issue[]>(),
    [model, split],
  );
  const auditCount = useMemo(() => {
    const counts = { problem: 0, warning: 0 };
    for (const item of split?.issues ?? []) {
      const tone = issueInfo(item).tone;
      if (tone !== 'info') counts[tone]++;
    }
    return {
      count: counts.problem + counts.warning,
      tone: (counts.problem ? 'problem' : 'warning') as Tone,
      title: (['problem', 'warning'] as const)
        .filter((tone) => counts[tone])
        .map((tone) => countTone(tone, counts[tone]))
        .join(', '),
    };
  }, [split, t]);
  async function markExpected(root: string, key: string, expected: boolean, reason = '') {
    const previous = model?.expected[root]?.[key];
    if (!expected && previous) rememberReason(root, key, previous.reason);
    const marks = await setExpected(root, key, expected, reason);
    setModel((previous) => (previous ? { ...previous, expected: marks } : previous));
  }
  const referenceIssues = useMemo(() => {
    const map = new Map<string, Issue>();
    for (const item of model?.issues ?? [])
      if (
        (item.code === 'broken' ||
          item.code === 'unresolved-name' ||
          item.code === 'unverified' ||
          item.code === 'outside-root') &&
        item.node
      )
        map.set(`${item.node}\n${item.line}\n${item.target}`, item);
    return map;
  }, [model?.issues]);
  const referenceIssue = (edge: Relation) =>
    referenceIssues.get(`${edge.origin}\n${edge.line}\n${edge.raw}`);
  const openDiagnosisRef = useRef<(id: string) => void>(() => {});
  const inside = useMemo(() => {
    const map = new Map<string, Issue[]>();
    if (!model) return map;
    const nodes = nodeIndex(model);
    for (const [id, items] of observations) {
      const node = nodes.get(id);
      if (!node || node.kind === 'directory') continue;
      for (
        let folder = dirname(node.path);
        node.roots.some((root) => folder !== root && folder.startsWith(`${root}/`));
        folder = dirname(folder)
      ) {
        const list = map.get(folder);
        if (list) list.push(...items);
        else map.set(folder, [...items]);
      }
    }
    return map;
  }, [model, observations]);
  const decorations = useMemo<ItemDecorations>(
    () => ({
      marker: (item) => {
        const items = observations.get(item.id);
        return items && showsMarker(items) ? (
          <ObservationMarker items={items} onOpen={() => openDiagnosisRef.current(item.id)} />
        ) : null;
      },
      folderMarker: (item) => {
        const items = inside.get(item.path);
        return items ? <FolderObservations items={items} /> : null;
      },
      badge: (item) => {
        const items = observations.get(item.id);
        return items && showsMarker(items) ? (
          <ObservationBadge items={items} onOpen={() => openDiagnosisRef.current(item.id)} />
        ) : null;
      },
      include: filterActive(classFilter)
        ? (item) =>
            isCountedFile(item) &&
            (!classFilter.only || classOf(item) === classFilter.only) &&
            (!classFilter.observed || showsMarker(observations.get(item.id) ?? []))
        : undefined,
    }),
    [observations, inside, classFilter, t],
  );
  const relevantEdges = useMemo(
    () => model?.edges.filter((e) => e.source === selected || e.target === selected) || [],
    [model, selected],
  );
  const selfLast = (items: Relation[]) => [
    ...items.filter((e) => e.source !== e.target),
    ...items.filter((e) => e.source === e.target),
  ];
  const outgoing = selfLast(
    relevantEdges.filter((e) => e.source === selected && e.kind !== 'scope'),
  );
  const incoming = selfLast(
    relevantEdges.filter((e) => e.target === selected && e.kind !== 'scope'),
  );
  const extension = node?.name.includes('.')
    ? node.name.slice(node.name.lastIndexOf('.')).toLowerCase()
    : '';
  const unanalyzed = !!node && isFile(node) && node.kind !== 'symlink' && !node.analysis;
  const activeEdge = useMemo(() => model?.edges.find((e) => e.id === edgeId), [model, edgeId]);
  const evidence = activeEdge ? [activeEdge] : relevantEdges.filter((e) => e.kind !== 'scope');
  const highlightedLine = activeEdge?.line || sourceLine;
  const lineTarget = activeEdge
    ? { text: activeEdge.raw, syntax: activeEdge.kind }
    : observation &&
        observation.node === selected &&
        observation.line === sourceLine &&
        sourceLine > 0
      ? { text: observation.target ?? '', syntax: observation.syntax }
      : undefined;
  const sourcePath = activeEdge ? activeEdge.origin : isDirectory ? '' : selected;
  const sessionShown = useSyncExternalStore(shownContext.subscribe, shownContext.get);
  const cutEntry = sessionShown?.start.find((entry) => entry.node === sourcePath && entry.cut);
  const sourceCut = useMemo(
    () => (cutEntry && content?.path === sourcePath ? cutLines(cutEntry, content.text) : null),
    [cutEntry, content, sourcePath],
  );
  const editingFile = !!node && !isDirectory && editing.isOpen(sourcePath);
  const [freshRow, setFreshRow] = useState(false);
  const rowSwitched = useRef(false);
  useLayoutEffect(() => {
    if (!rowSwitched.current) {
      rowSwitched.current = true;
      return;
    }
    setFreshRow(true);
    const moved = () => setFreshRow(false);
    window.addEventListener('pointermove', moved, { once: true });
    return () => window.removeEventListener('pointermove', moved);
  }, [editingFile]);
  const openedIssue =
    observation && observation.node === sourcePath && observation.line === highlightedLine
      ? observations.get(sourcePath)?.find((item) => item.id === observation.id)
      : undefined;
  const [frozen, setFrozen] = useState<{ id: string; items: Issue[]; marked: Issue[] }>();
  useLayoutEffect(() => {
    if (frozen && frozen.id !== selected) setFrozen(undefined);
    else if (editingFile && !frozen)
      setFrozen({
        id: selected,
        items: observations.get(selected) ?? NO_ISSUES,
        marked: settledObservations.get(selected) ?? NO_ISSUES,
      });
  }, [editingFile, selected, frozen]);
  const evidenceText = (source: string, target: string, line: number) =>
    line > 0
      ? t('Evidence of {source} → {target} · line {line}', { source, target, line: String(line) })
      : t('Evidence of {source} → {target}', { source, target });
  const listOpen = !!selected && observationsFor === selected;
  const countRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [countShort, setCountShort] = useState(false);
  const [head, setHead] = useState<HTMLDivElement | null>(null);
  const fitCount = useCallback(() => {
    const id = head?.querySelector<HTMLElement>('.inspector-head-id');
    const name = head?.querySelector<HTMLElement>('h2');
    const meta = head?.querySelector<HTMLElement>('.inspector-meta');
    const count = countRef.current;
    const full = head?.querySelector<HTMLElement>(
      '.observations-open-measure > [data-form="full"]',
    );
    if (!id || !name || !count || !full) return setCountShort(false);
    const room = id.clientWidth + count.offsetWidth;
    const facts = meta && !meta.hidden && meta.scrollWidth > 0 ? meta.scrollWidth + 8 : 0;
    setCountShort(name.scrollWidth + facts + full.offsetWidth > room + 0.5);
  }, [head]);
  useLayoutEffect(fitCount, [fitCount, selected, observations, inspectorWidth, content, copied]);
  useEffect(() => {
    if (!head) return;
    const observer = new ResizeObserver(() => fitCount());
    observer.observe(head);
    void document.fonts?.ready.then(() => fitCount());
    return () => observer.disconnect();
  }, [head, fitCount]);
  const closeObservations = (focus: 'now' | 'kept' | false = false) => {
    setObservationsFor('');
    if (focus === 'now') countRef.current?.focus();
    else if (focus === 'kept')
      requestAnimationFrame(() => {
        if (document.activeElement === document.body)
          countRef.current?.focus({ preventScroll: true });
      });
  };
  useEffect(() => {
    if (!listOpen) return;
    const away = (event: PointerEvent) => {
      const target = event.target as Element;
      if (
        listRef.current?.contains(target) ||
        countRef.current?.contains(target) ||
        target.closest?.('.dock-menu, .modal-shade, [role="dialog"]')
      )
        return;
      setObservationsFor('');
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [listOpen]);
  const openListAt = useCallback(
    (key: string) => {
      const item = observations.get(sourcePath)?.find((each) => observationKey(each) === key);
      if (item) setOccurrence(item.id);
      setObservationsFor(selected);
    },
    [observations, sourcePath, selected],
  );
  const band =
    inspectorTab === 'source' && sourcePath && (openedIssue || activeEdge || sourceLine > 0)
      ? {
          issue: openedIssue,
          evidence:
            !openedIssue && activeEdge
              ? evidenceText(
                  nodeMap.get(activeEdge.source)?.name || activeEdge.source,
                  nodeMap.get(activeEdge.target)?.name || activeEdge.target,
                  activeEdge.line > 0 ? highlightedLine : 0,
                )
              : undefined,
          out:
            activeEdge && activeEdge.origin !== selected
              ? t('Back to the file')
              : t('Clear highlight'),
        }
      : undefined;
  const clearHighlight = useCallback(() => {
    setEdgeId('');
    setSourceLine(0);
  }, []);
  const editorBand = useMemo(
    () => band && { what: band.evidence, out: band.out, onOut: clearHighlight },
    [!!band, band?.evidence, band?.out, clearHighlight],
  );
  const sourceTones = useMemo(
    () => lineTones(observations.get(sourcePath) ?? NO_ISSUES),
    [observations, sourcePath],
  );
  function fileFacts(file: FileNode) {
    const kind = file.kind !== 'file' ? kinds[file.kind] : '';
    const lines = file.lines ? i18nPlural(file.lines, '{count} line', '{count} lines') : '';
    const status =
      file.status !== 'resolved' && file.kind !== 'symlink' ? statuses[file.status] : '';
    const read =
      file.analysis === 'partial'
        ? t('partly read: JSON depth limit')
        : file.analysis === 'skipped' &&
            file.skippedBy !== 'size' &&
            file.skippedBy !== 'unreadable'
          ? t('not read: text limit of the scan')
          : '';
    const preview =
      content?.path === file.path && content.truncated ? t('preview limited to 1 MiB') : '';
    const withClass = inspectorWidth >= 430;
    const withLines = inspectorWidth >= 520;
    const parts = [
      withClass && kind && <span className={`type-label ${file.kind}`}>{kind}</span>,
      withLines && lines && <span className="file-lines">{lines}</span>,
      status && <span className="file-status">{status}</span>,
      read && <span className="inspector-read tone-warning">{read}</span>,
      preview && <span className="inspector-read">{preview}</span>,
    ].filter(Boolean);
    const conventions = sessionShown === undefined ? conventionsText(model, file.id) : '';
    const declared =
      file.declaredName &&
      file.declaredName !== file.name &&
      file.declaredName !== file.name.replace(/\.[^.]+$/, '')
        ? file.declaredName
        : '';
    const left = [!withClass && kind, !withLines && lines].filter(Boolean).join(' · ');
    return {
      shown: parts.map((part, index) => (
        <Fragment key={index}>
          {index > 0 && ' · '}
          {part}
        </Fragment>
      )),
      menu: [
        left && { label: left },
        read && { label: read, tone: 'warning' as const },
        preview && { label: preview },
        conventions && { label: conventions },
        declared && {
          label: `${t('Declared name:')} ${declared}`,
          title: t(
            'Identity the file itself declares in the frontmatter; wikilinks [[name]] without a folder resolve by it',
          ),
        },
      ].filter((fact) => !!fact),
    };
  }

  useEffect(() => {
    setNote(drafts[selected] ?? model?.notes[selected] ?? '');
  }, [selected, model?.notes]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (Object.entries(drafts).some(([id, value]) => value !== (model?.notes[id] || ''))) {
        event.preventDefault();
        event.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [drafts, model?.notes]);
  useEffect(() => {
    setContent(undefined);
    setContentError('');
    setContentWithheld(false);
    setContentLoading(false);
    if (!sourcePath || !model) return;
    const file = model.nodes.find((item) => item.id === sourcePath);
    if (withheldText(file) || file?.kind === 'symlink') return;
    let cancelled = false;
    setContentLoading(true);
    api<{ text: string; truncated: boolean }>(`content?path=${encodeURIComponent(sourcePath)}`)
      .then((data) => {
        if (!cancelled) setContent({ ...data, path: sourcePath });
      })
      .catch((e) => {
        if (cancelled) return;
        if (e instanceof ApiError && e.code === 'external-config') setContentWithheld(true);
        else setContentError(e.message);
      })
      .finally(() => {
        if (!cancelled) setContentLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [sourcePath, model, contentVersion]);
  const scrolledFor = useRef('');
  useEffect(() => {
    const shown = `${sourcePath}\n${inspectorTab}`;
    const switched = scrolledFor.current !== shown;
    scrolledFor.current = shown;
    if (!highlightedLine && contentRef.current && (switched || !editingFile))
      contentRef.current.scrollTop = 0;
  }, [sourcePath, inspectorTab, highlightedLine]);
  const lineShown = useRef('');
  useEffect(() => {
    if (!highlightedLine || inspectorTab !== 'source') {
      lineShown.current = '';
      return;
    }
    const shown = `${content?.path}\n${highlightedLine}\n${lineJump}\n${isOpen('inspector')}`;
    if (shown === lineShown.current) return;
    if (editingFile) {
      lineShown.current = shown;
      return;
    }
    const row = contentRef.current?.querySelector(`[data-line="${highlightedLine}"]`);
    if (!row) return;
    lineShown.current = shown;
    row.scrollIntoView({ block: 'center' });
  }, [highlightedLine, content, inspectorTab, isOpen('inspector'), lineJump, editingFile]);
  const cutShown = useRef('');
  useEffect(() => {
    if (!sourceCut || highlightedLine || inspectorTab !== 'source' || editingFile) {
      if (!sourceCut) cutShown.current = '';
      return;
    }
    const shown = `${content?.path}\n${sourceCut.from}\n${isOpen('inspector')}`;
    if (shown === cutShown.current) return;
    const box = contentRef.current;
    const mark = box?.querySelector('.source-cut');
    if (!box || !mark) return;
    cutShown.current = shown;
    // scrollIntoView can move the whole window while the inspector slides in.
    const at = mark.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop += at - box.clientHeight / 2;
  }, [sourceCut, highlightedLine, content, inspectorTab, isOpen('inspector'), editingFile]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (dialog) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setDialog('open');
      }
      const held = !!tour.step;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (held) return;
        show('explorer', true);
        showPanel('explorer', true);
        requestAnimationFrame(() => document.getElementById('workspace-search')?.focus());
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (held) return;
        showPanel('explorer', !shown('explorer'));
      }
      if (
        e.altKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest('input,textarea,select,[contenteditable]')
        )
      ) {
        e.preventDefault();
        if (held) return;
        travel(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  async function updateModel(
    operation: string,
    body: unknown,
    { quiet = false, keepView = false } = {},
  ) {
    setBusy(true);
    if (!quiet) setError('');
    const noteVersionAtRequest = savedNoteVersion.current;
    const started = performance.now();
    const traced = keepView && trace ? { start: trace.nodes[0], end: trace.nodes.at(-1)! } : null;
    const reading = ['open', 'close', 'refresh', 'reorder'].includes(operation)
      ? ++readingsAsked.current
      : undefined;
    try {
      const next = await loadModel(operation, body);
      if (reading) readingOf.current.set(next, reading);
      if (['open', 'close', 'refresh', 'reorder'].includes(operation))
        requestAnimationFrame(() =>
          requestAnimationFrame(() => (lastReading.current = performance.now() - started)),
        );
      // A late workspace snapshot must never erase a save acknowledged after the request began.
      for (const [id, saved] of confirmedNotes.current)
        if (saved.version > noteVersionAtRequest) next.notes[id] = saved.value;
      setModel(next);
      if (!traced) setTrace(null);
      else if (
        next.nodes.some((n) => n.id === traced.start) &&
        next.nodes.some((n) => n.id === traced.end)
      )
        void api<Trace>('trace', {
          start: traced.start,
          end: traced.end,
          direction,
        }).then(setTrace, (e) => {
          setTrace(null);
          setTraceError((e as Error).message);
        });
      else setTrace(null);
      setEdgeId('');
      setSourceLine(0);
      const rewritten = (which: 'start' | 'end') => {
        const choice = chosen.current[which];
        if (!choice) return undefined;
        const text = next.nodes.some((n) => n.id === choice.id && isFile(n))
          ? fieldText(next, choice.id)
          : '';
        chosen.current[which] = text ? { text, id: choice.id } : undefined;
        return { from: choice.text, text };
      };
      const keep = (change?: { from: string; text: string }) => (previous: string) =>
        change && previous === change.from
          ? change.text
          : previous && resolveTracePath(next, previous, home).kind !== 'missing'
            ? previous
            : '';
      setStart(keep(rewritten('start')));
      setEnd(keep(rewritten('end')));
      setStartProblem(undefined);
      setEndProblem(undefined);
      if (!traced) setTraceError('');
      const before = shownRoots.current;
      const left = new Set(before.filter((path) => !next.roots.some((root) => root.path === path)));
      const ownerLeft = (path: string) => {
        const owner = before
          .filter((root) => within(path, root))
          .reduce((found, root) => (root.length > found.length ? root : found), '');
        return left.has(owner);
      };
      setNavigation((previous) => {
        const exists = (id: string) => next.nodes.some((n) => n.id === id);
        const valid = (entry: Visit) =>
          !entry.selected || (exists(entry.selected) && !ownerLeft(entry.selected));
        const remaining = (entry: Visit) => ({
          ...entry,
          views: entry.views.filter(
            (view) =>
              next.roots.some((root) => within(view.path, root.path)) && !ownerLeft(view.path),
          ),
        });
        const current = previous.entries[previous.index];
        const opened = (path: string) => next.roots.some((root) => within(path, root.path));
        let replacement = '';
        if (current.selected && ownerLeft(current.selected))
          replacement =
            remaining(current).views.find((view) => exists(view.selected))?.selected ?? '';
        else if (!valid(current)) {
          let folder = dirname(current.selected);
          while (folder && opened(folder) && !exists(folder)) folder = dirname(folder);
          replacement =
            folder && opened(folder) && exists(folder)
              ? folder
              : (remaining(current).views.find((view) => exists(view.selected))?.selected ?? '');
        }
        const source = replacement
          ? previous.entries.map((entry) =>
              entry === current ? { ...remaining(entry), selected: replacement } : entry,
            )
          : previous.entries;
        const entries = source
          .filter(valid)
          .map((entry) => visit(next, remaining(entry), entry.selected));
        const index = valid(source[previous.index])
          ? source.slice(0, previous.index).filter(valid).length
          : 0;
        const distinct: Visit[] = [];
        let at = 0;
        entries.forEach((entry, position) => {
          if (!distinct.length || JSON.stringify(entry) !== JSON.stringify(distinct.at(-1)))
            distinct.push(entry);
          if (position === index) at = distinct.length - 1;
        });
        return {
          entries: distinct.length ? distinct : [{ selected: '', views: [] }],
          index: at,
        };
      });
      return next;
    } catch (e) {
      if (!quiet) setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  const [removedNotice, setRemovedNotice] = useState<{ path: string; name: string }>();
  function removeProject(path: string) {
    const name = model?.roots.find((root) => root.path === path)?.name ?? path.split('/').at(-1)!;
    void editing
      .confirmLeaving([path], 'remove')
      .then(async (yes) => {
        if (!yes) return;
        await updateModel('close', { path });
        setRemovedNotice({ path, name });
      })
      .catch(() => {});
  }
  function ownDrafts(path: string) {
    if (!model) return [];
    return Object.entries(drafts)
      .filter(
        ([id, value]) =>
          value !== (model.notes[id] || '') &&
          within(id, path) &&
          !model.savedCases.some((item) => item.path !== path && within(id, item.path)),
      )
      .map(([id]) => id);
  }
  async function forgetProject(path: string, notes: boolean) {
    const discarded = ownDrafts(path);
    await updateModel('forget', { path, close: true, notes }, { quiet: true });
    if (discarded.length)
      setDrafts((previous) => {
        const next = { ...previous };
        for (const id of discarded) delete next[id];
        return next;
      });
    if (removedNotice?.path === path) setRemovedNotice(undefined);
    setForgetting('');
  }
  async function reorderProjects(order: string[]) {
    setRemovedNotice(undefined);
    await updateModel('reorder', { order }, { quiet: true });
  }
  async function openCase(path: string, replace = false) {
    const leaving = replace
      ? (model?.roots ?? []).map((root) => root.path).filter((root) => root !== path)
      : [];
    if (leaving.length && !(await editing.confirmLeaving(leaving, 'switch'))) return;
    const from = onScreen.current;
    const next = await updateModel('open', { path, replace });
    setRemovedNotice(undefined);
    setSearch('');
    setEdgeId('');
    setSourceLine(0);
    if (replace) {
      setFilterView('');
      setHighlight('');
      setBottomOpen(false);
    }
    setDialog(null);
    const root = next.roots.find((item) => item.path === path) || next.roots.at(-1);
    if (root && (replace || onScreen.current.selected === from.selected)) select(root.path, next);
  }
  function reread() {
    void updateModel('refresh', {}).catch(() => {});
  }
  async function runTrace() {
    if (!model || !start.trim() || !end.trim() || busy) return;
    const a = fieldTarget('start', start)!,
      b = fieldTarget('end', end)!;
    setStartProblem(a.kind === 'found' ? undefined : a);
    setEndProblem(b.kind === 'found' ? undefined : b);
    setTraceError('');
    if (a.kind !== 'found' || b.kind !== 'found') {
      setTrace(null);
      return;
    }
    setBusy(true);
    try {
      setTrace(
        await api<Trace>('trace', {
          start: a.id,
          end: b.id,
          direction,
        }),
      );
      setBottom('trace');
      setBottomOpen(true);
    } catch (e) {
      setTraceError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const hideBottom = (
    <button
      className="icon-button tool-panel-close"
      aria-label={t('Hide bottom panel')}
      title={t('Hide bottom panel')}
      onClick={() => {
        setBottomOpen(false);
        document
          .querySelector<HTMLButtonElement>(
            `.dock-tools button[aria-label="${toolName(bottom, t)}"]`,
          )
          ?.focus();
      }}
    >
      <X size={14} />
    </button>
  );
  function traceField(which: 'start' | 'end') {
    const isStart = which === 'start';
    const value = isStart ? start : end;
    const problem = isStart ? startProblem : endProblem;
    const setValue = isStart ? setStart : setEnd;
    const setProblem = isStart ? setStartProblem : setEndProblem;
    const message = `trace-${which}-message`;
    const target = fieldTargets[which];
    const choose = (id: string) => {
      fillField(which, id);
      setProblem(undefined);
      setTrace(null);
      requestAnimationFrame(() =>
        document.getElementById(`trace-${which}`)?.focus({ preventScroll: true }),
      );
    };
    const options = (nodes: FileNode[]) =>
      nodes.map((node) => (
        <button key={node.id} title={node.path} onClick={() => choose(node.id)}>
          {model ? rootRelative(model, node) : node.path}
        </button>
      ));
    return (
      <div className="trace-field">
        <label>
          <b>{isStart ? 'A' : 'B'}</b>
          <input
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            id={`trace-${which}`}
            aria-label={isStart ? t('Source file A') : t('Target file B')}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? message : undefined}
            list={isStart ? 'start-files' : 'end-files'}
            placeholder={isStart ? t('Source: path of the file') : t('Target: path of the file')}
            title={target?.kind === 'found' ? target.id : undefined}
            value={value}
            ref={showPathEnd}
            onBlur={(e) => showPathEnd(e.currentTarget)}
            onChange={(e) => {
              chosen.current[which] = undefined;
              setValue(e.target.value);
              setProblem(undefined);
              setTraceError('');
              setTrace(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void runTrace();
              }
            }}
          />
        </label>
        {problem && (
          <div className="trace-field-message" id={message} role="alert">
            {problem.kind === 'ambiguous' ? (
              options(problem.candidates)
            ) : (
              <>
                <span>
                  {t('No file at this path.')}
                  {problem.suggestions.length > 0 && ` ${t('With that ending:')}`}
                </span>
                {options(problem.suggestions)}
              </>
            )}
          </div>
        )}
      </div>
    );
  }
  function openDiagnosis(id: string) {
    if (nodeMap.get(id)?.kind === 'directory') overview(id);
    else select(id);
    setObservationsHidden(false);
    setObservationsFor(id);
    setInspectorTab('source');
    show('inspector', true);
  }
  openDiagnosisRef.current = openDiagnosis;
  function openObservation(issue: Issue) {
    if (!model || !issue.node) return;
    select(issue.node);
    const e = observationEdge(model, issue);
    setEdgeId(e ? e.id : '');
    setSourceLine(issue.line || 0);
    setLineJump((count) => count + 1);
    setObservation({
      id: issue.id,
      node: issue.node,
      line: issue.line || 0,
      target: issue.target,
      syntax: issue.syntax,
    });
    setInspectorTab('source');
    show('inspector', true);
  }
  const selectAny = (id: string) =>
    nodeMap.get(id)?.kind === 'directory' ? overview(id) : select(id);
  function listingCause(folder: FileNode, unreadableWords: string) {
    const { limit, unreadable } = listingCauses(folder);
    if (!unreadable) return t('(item limit).');
    if (!limit) return t('({cause}: see the observation below).', { cause: unreadableWords });
    return t('({cause} and item limit; see the observation below).', { cause: unreadableWords });
  }
  function observationView(id: string) {
    const live = observations.get(id) ?? NO_ISSUES;
    const liveMarked = settledObservations.get(id) ?? NO_ISSUES;
    const view =
      frozen?.id === id
        ? (() => {
            const now = new Map(
              [...live, ...liveMarked].map((item) => [observationKey(item), item]),
            );
            const keep = (item: Issue) => now.get(observationKey(item)) ?? item;
            const known = new Set([...frozen.items, ...frozen.marked].map(observationKey));
            return {
              items: frozen.items.map(keep),
              marked: frozen.marked.map(keep),
              resolved: new Set(
                frozen.items
                  .filter((item) => !now.has(observationKey(item)))
                  .map((item) => item.id),
              ),
              fresh: live.filter((item) => !known.has(observationKey(item))).length,
            };
          })()
        : undefined;
    return {
      items: view?.items ?? live,
      marked: view?.marked ?? liveMarked,
      resolved: view?.resolved,
      fresh: view?.fresh ?? 0,
    };
  }
  function observationBlock(id: string, over = false) {
    const { items, marked, resolved, fresh } = observationView(id);
    if (!model || (!items.length && !marked.length)) return null;
    const subject = (item: Issue) => {
      const what = `${issueInfo(item).title}${item.target ? ` (${item.target})` : ''}`;
      return item.node
        ? t('{what} in {where}', {
            what,
            where: `${projectPath(model.roots, item.node)}${item.line ? `:${item.line}` : ''}`,
          })
        : what;
    };
    const rootOf = (item: Issue) => projectOf(model.roots, item.node);
    return (
      <FileObservations
        key={`observations\n${id}`}
        items={items}
        marked={marked}
        hidden={over ? false : observationsHidden}
        onHidden={over ? undefined : setObservationsHidden}
        openId={occurrence}
        onOpen={setOccurrence}
        diagnoseItem={(item) => diagnose(model, item, observationEdge(model, item))}
        version={nodeMap.get(id)?.sha256}
        withheld={withheldText(nodeMap.get(id))}
        onSelect={selectAny}
        onLine={(item) => {
          if (over) closeObservations('kept');
          openObservation(item);
        }}
        resolved={resolved}
        fresh={fresh}
        onRefresh={() => setFrozen(undefined)}
        expected={{
          can: (item) => !!item.key && !!rootOf(item),
          subject,
          initial: (item) => rememberedReason(rootOf(item)!.path, item.key!),
          mark: (item, reason) =>
            markExpected(rootOf(item)!.path, item.key!, true, reason).then(() =>
              setFrozen(undefined),
            ),
          unmark: (item) =>
            markExpected(rootOf(item)!.path, item.key!, false).then(() => setFrozen(undefined)),
          markOf: (item) => markOf(model, item),
        }}
      />
    );
  }
  function missingMark(edge: Relation) {
    const issue = referenceIssue(edge);
    const info = codeInfo(issue?.code ?? 'broken');
    if (issue?.code === 'unverified' || issue?.code === 'outside-root')
      return (
        <span className="name-dot" title={`${info.title}: ${info.meaning}`}>
          {' '}
          · {issue.code === 'unverified' ? t('unverified') : t('above the open project')}
        </span>
      );
    return issue?.code === 'unresolved-name' ? (
      <span className="name-dot" title={`${info.title}: ${info.meaning}`}>
        {' '}
        · {t('name without a file')}
      </span>
    ) : (
      <span className="missing-dot" title={`${info.title}: ${info.meaning}`}>
        {' '}
        · <span className="missing-dot-text">{t('does not exist')}</span>
      </span>
    );
  }
  function evidenceDiagnosis(edge: Relation, full: boolean) {
    const issue = referenceIssue(edge);
    if (!model || !issue) return null;
    const info = issueInfo(issue);
    return full ? (
      <div className="evidence-diagnosis">
        <ObservationTitle code={issue.code} form={issue.form} />
        <Diagnosis
          diagnosis={diagnose(model, issue, edge)}
          onSelect={selectAny}
          scope={{
            open: evidenceScope === edge.id,
            onToggle: () => setEvidenceScope(evidenceScope === edge.id ? '' : edge.id),
          }}
        />
      </div>
    ) : (
      <small className="diagnosis-note">
        <strong title={info.meaning}>{info.title}</strong>
      </small>
    );
  }
  function openUnresolved(project = allProjects) {
    chooseAuditView({ level: 'all', type: unresolvedFilter });
    setAuditProject(project);
    openTool('audit');
  }
  function openSummary(tab: SummaryTab = summaryTab) {
    setSummaryTab(tab);
    setSummaryChoice(null);
    setSummaryFocus(true);
    setSummaryBox(true);
  }
  function openPartial() {
    const projects = model ? partialProjects(model) : [];
    openSummary('scan');
    setSummaryChoice(projects.length === 1 ? projects[0] : allProjects);
  }
  function chooseAuditView(value: AuditView) {
    auditViewModel.current = model;
    setAuditView(value);
  }
  function openLimits(cause: PartialCause | undefined = partialReading(model).causes[0]) {
    chooseAuditView({
      level: 'warning',
      type: cause === 'unreadable' ? 'unreadable' : 'limit',
    });
    setAuditProject(allProjects);
    openTool('audit');
  }
  function openTool(value: Tool) {
    setBottom(value);
    setBottomOpen(true);
  }
  async function adoptReference() {
    setBusy(true);
    setError('');
    try {
      const next = await loadModel('reference', {});
      setModel((previous) => (previous ? { ...previous, delta: next.delta } : next));
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  function openChange(path: string, line = 0, target?: string) {
    if (!model?.nodes.some((item) => item.id === path)) return;
    select(path);
    setSourceLine(line);
    const syntax = target
      ? model.issues.find(
          (item) => item.node === path && item.line === line && item.target === target,
        )?.syntax
      : undefined;
    setObservation(target && line ? { id: '', node: path, line, target, syntax } : undefined);
    setInspectorTab('source');
    show('inspector', true);
  }
  function openChangedEdge(id: string) {
    const edge = model?.edges.find((item) => item.id === id);
    if (!edge) return;
    select(edge.source);
    setEdgeId(id);
    setInspectorTab('source');
    show('inspector', true);
  }
  function inspectEdge(id: string) {
    const edge = model?.edges.find((item) => item.id === id);
    if (edge) select(edge.source);
    setEdgeId(id);
    setInspectorTab('evidence');
    show('inspector', true);
  }
  function readEvidence(edge: Relation) {
    setEdgeId(edge.id);
    setInspectorTab('source');
    show('inspector', true);
  }
  function relationHeading(items: Relation[], isOutgoing: boolean) {
    const tally = relationTally(items, isOutgoing);
    return (
      <div className="relation-heading">
        {isOutgoing ? <ArrowUpRight size={15} /> : <ArrowDownLeft size={15} />}
        <h3>{isOutgoing ? t('Where it points') : t('What points to it')}</h3>
        <span
          className="count"
          title={
            isOutgoing
              ? t('Targets: files or targets not found, distinct. Relations: every reference.')
              : t('Files: those that reference this file, distinct. Relations: every reference.')
          }
        >
          {isOutgoing
            ? i18nPlural(tally.ends, '{count} target', '{count} targets')
            : i18nPlural(tally.ends, '{count} file', '{count} files')}
          {tally.relations > 0 &&
            ` · ${i18nPlural(tally.relations, '{count} relation', '{count} relations')}`}
        </span>
        {tally.self > 0 && (
          <span
            className="self-count"
            title={t(
              'References of this file to itself: they appear in both lists, after the others.',
            )}
          >
            + {i18nPlural(tally.self, '{count} self-reference', '{count} self-references')}
          </span>
        )}
      </div>
    );
  }
  function relationList(items: Relation[], isOutgoing: boolean) {
    const byEnd = new Map<string, Relation[]>();
    for (const e of items) {
      const end = isOutgoing ? e.target : e.source;
      const list = byEnd.get(end);
      if (list) list.push(e);
      else byEnd.set(end, [e]);
    }
    const lines = [...byEnd];
    const rest = lines.length - relationLimit;
    return (
      <div className="relation-list">
        {lines.slice(0, relationLimit).map(([end, edges]) => {
          const target = nodeMap.get(end);
          const first = edges[0];
          const self = edges.some((e) => e.source === e.target);
          const declared = edges.find((e) => e.declared)?.declared;
          const path = target?.relative && target.relative !== target.name ? target.relative : '';
          const missing =
            !declared &&
            (target?.status === 'missing' ||
              target?.status === 'unverified' ||
              (target?.status === 'external' && referenceIssue(first)?.code === 'outside-root'));
          return (
            <div className="relation-row" key={end}>
              <div className="relation-head">
                <button
                  className="relation-target"
                  onClick={() => select(target!.id)}
                  title={target?.path}
                >
                  <FileText size={14} />
                  <span>{target?.name}</span>
                  {missing && missingMark(first)}
                </button>
                <span className="relation-lines">
                  {edges.map((e, index) => {
                    const resolved = resolutionLabel(e.resolvedBy);
                    const project =
                      e.otherProject &&
                      (model ? projectPath(model.roots, e.otherProject) : e.otherProject);
                    return (
                      <span key={e.id}>
                        {index > 0 && ', '}
                        <button
                          className="relation-evidence"
                          title={t('{relation}: view the evidence', {
                            relation: relations[e.kind],
                          })}
                          aria-label={(() => {
                            const evidence = e.line
                              ? t('Evidence: {relation} at line {line}', {
                                  relation: relations[e.kind],
                                  line: String(e.line),
                                })
                              : t('Evidence: {relation}', { relation: relations[e.kind] });
                            return resolved && project
                              ? t('{evidence}, resolved {how}, in another project: {project}', {
                                  evidence,
                                  how: resolved,
                                  project,
                                })
                              : resolved
                                ? t('{evidence}, resolved {how}', { evidence, how: resolved })
                                : evidence;
                          })()}
                          onClick={() => inspectEdge(e.id)}
                        >
                          {e.line ? `L${e.line}` : relations[e.kind]}
                        </button>
                        {resolved && ' '}
                        {resolved && (
                          <small
                            className="resolution-mark"
                            title={
                              project
                                ? `${resolutionNote(e.resolvedBy!)} ${otherProjectNote()}`
                                : resolutionNote(e.resolvedBy!)
                            }
                          >
                            {project
                              ? t('(resolved {how}, in another project: {project})', {
                                  how: resolved,
                                  project,
                                })
                              : t('(resolved {how})', { how: resolved })}
                          </small>
                        )}
                      </span>
                    );
                  })}
                </span>
              </div>
              {(path || self || declared) && (
                <small className="relation-path">
                  {[
                    path && (
                      <span key="path" className="path-tail">
                        <bdi>{path}</bdi>
                      </span>
                    ),
                    self && (
                      <span key="self" className="self-mark">
                        {t('self-reference')}
                      </span>
                    ),
                    declared && (
                      <span
                        key="declared"
                        className="declared-mark"
                        title={`${scopeKinds[declared.kind]} (${declared.kind})`}
                      >
                        {t('declared scope: {pattern}', { pattern: declared.pattern })}
                      </span>
                    ),
                  ]
                    .filter(Boolean)
                    .flatMap((part, index) => (index ? [' · ', part] : [part]))}
                </small>
              )}
            </div>
          );
        })}
        {rest > 0 && (
          <button
            className="load-more"
            onClick={(event) => {
              const list = event.currentTarget.parentElement;
              setRelationLimit(relationLimit + 100);
              if (rest <= 100)
                requestAnimationFrame(() =>
                  list
                    ?.querySelectorAll<HTMLElement>('.relation-row')
                    [relationLimit]?.querySelector<HTMLElement>('.relation-target')
                    ?.focus(),
                );
            }}
          >
            {isOutgoing
              ? i18nPlural(
                  Math.min(100, rest),
                  'Show {count} more target · {left} left',
                  'Show {count} more targets · {left} left',
                  { left: rest },
                )
              : i18nPlural(
                  Math.min(100, rest),
                  'Show {count} more file · {left} left',
                  'Show {count} more files · {left} left',
                  { left: rest },
                )}
          </button>
        )}
        {!items.length && isOutgoing && unanalyzed && (
          <p className="empty-small">
            {t('Other type ({extension}): references are not looked for in this file.', {
              extension: extension || t('no extension'),
            })}
          </p>
        )}
      </div>
    );
  }
  async function saveNote() {
    const id = selected,
      value = note;
    // Serialize saves per file even after navigation so an older draft cannot win.
    if (savingNotes.current.has(id)) return;
    savingNotes.current.add(id);
    setNoteSaves((previous) => ({ ...previous, [id]: { pending: true } }));
    try {
      await api('note', { node: id, body: value });
      confirmedNotes.current.set(id, { version: ++savedNoteVersion.current, value });
      setModel((m) => (m ? { ...m, notes: { ...m.notes, [id]: value } } : m));
      setDrafts((previous) => {
        if (previous[id] !== value) return previous;
        const next = { ...previous };
        delete next[id];
        return next;
      });
      setNoteSaves((previous) => ({ ...previous, [id]: { pending: false } }));
    } catch (e) {
      setNoteSaves((previous) => ({
        ...previous,
        [id]: { pending: false, error: (e as Error).message },
      }));
    } finally {
      savingNotes.current.delete(id);
    }
  }
  function footerEditing(): ReactNode[] {
    const { on, pending } = editingStatus(editing, model);
    const at = editing.cursor ? cursorText(editing.cursor, t) : '';
    const cursor = at ? (
      <span
        key="cursor"
        className="status-cursor"
        {...statusSlot('cursor')}
        title={compact ? at : undefined}
      >
        {compact
          ? t('{line}:{column}', {
              line: String(editing.cursor!.line),
              column: String(editing.cursor!.column),
            })
          : at}
      </span>
    ) : null;
    const unsaved = pending ? i18nPlural(pending, '{count} unsaved', '{count} unsaved') : '';
    if (!on.length)
      return [
        cursor,
        pending ? (
          <button
            key="unsaved"
            className="status-link status-unsaved"
            {...statusSlot('unsaved')}
            onClick={editing.showList}
          >
            {unsaved}
          </button>
        ) : null,
      ];
    const named = !compact && on.length === 1;
    const bases = on.some((item) => !model?.roots.some((root) => root.path === item.path));
    const label = [
      compact
        ? t('Editing on')
        : named
          ? t('Editing on: {project}', { project: on[0].name })
          : // A mixed count includes external folders that are not projects.
            bases
            ? i18nPlural(on.length, 'Editing on: {count} folder', 'Editing on: {count} folders')
            : i18nPlural(on.length, 'Editing on: {count} project', 'Editing on: {count} projects'),
      unsaved,
    ]
      .filter(Boolean)
      .join(' · ');
    const shown = named ? (
      <>
        {rich('Editing on: {project}', {
          project: <span className="status-editing-name">{on[0].name}</span>,
        })}
        {unsaved && ` · ${unsaved}`}
      </>
    ) : undefined;
    const explained = bases
      ? t('Editing is on: the editor saves to the files of these folders')
      : t('Editing is on: the editor saves to the files of these projects');
    const actions = [
      ...on.map((root) => ({
        label: t('Turn off editing in {project}', { project: root.name }),
        icon: PencilOff,
        onSelect: () => void editing.disable(root.path),
      })),
      ...(pending
        ? [
            {
              label: i18nPlural(pending, '{count} unsaved document', '{count} unsaved documents'),
              icon: FileText,
              onSelect: editing.showList,
            },
          ]
        : []),
    ];
    return [
      cursor,
      <span key="editing" className="status-editing-slot" {...statusSlot('editing')}>
        <MenuButton
          id="editing-menu"
          label={label}
          content={shown}
          title={nameCut && named ? `${label}\n${explained}` : explained}
          icon={PencilLine}
          above
          className="status-editing"
          actions={actions}
        />
      </span>,
    ];
  }
  const statusRef = useRef<HTMLDivElement>(null);
  const [statusOut, setStatusOut] = useState<StatusLeaving[]>([]);
  const [nameCut, setNameCut] = useState(false);
  const statusSlot = (key: StatusLeaving) =>
    statusOut.includes(key)
      ? { 'data-key': key, 'data-hidden': '', 'aria-hidden': true }
      : { 'data-key': key };
  const fitStatus = useCallback(() => {
    const bar = statusRef.current;
    if (!bar) return;
    const gap = parseFloat(getComputedStyle(bar).columnGap) || 0;
    const name = bar.querySelector<HTMLElement>('.status-editing-name');
    const em = name ? parseFloat(getComputedStyle(name).fontSize) || 12 : 12;
    const parts = [...bar.children]
      .filter((child) => getComputedStyle(child).position !== 'fixed')
      .map((child) => {
        const width = child.getBoundingClientRect().width;
        if (!name || !child.contains(name)) return { key: child.getAttribute('data-key'), width };
        const whole = name.scrollWidth;
        const rest = width - name.getBoundingClientRect().width;
        return {
          key: child.getAttribute('data-key'),
          width: rest + Math.min(whole, STATUS_NAME_EM * em),
        };
      });
    const out: StatusLeaving[] = [];
    const used = () =>
      parts
        .filter((part) => !out.includes(part.key as StatusLeaving))
        .reduce((sum, part, index) => sum + (index ? gap : 0) + part.width, 0);
    for (const key of STATUS_LEAVING) {
      if (used() <= bar.clientWidth) break;
      if (parts.some((part) => part.key === key)) out.push(key);
    }
    setStatusOut((previous) => (previous.join() === out.join() ? previous : out));
    const cut = !!name && !out.includes('editing') && name.scrollWidth > name.clientWidth;
    setNameCut(cut);
  }, []);
  useLayoutEffect(fitStatus);
  useEffect(() => {
    const bar = statusRef.current;
    if (!bar) return;
    const sized = new ResizeObserver(() => flushSync(fitStatus));
    sized.observe(bar);
    let live = true;
    const fonts = () => live && fitStatus();
    document.fonts?.ready.then(fonts);
    document.fonts?.addEventListener('loadingdone', fonts);
    return () => {
      live = false;
      sized.disconnect();
      document.fonts?.removeEventListener('loadingdone', fonts);
    };
  }, [fitStatus]);
  const overlaid = !!((bottomOpen && bottom === 'trace' && trace) || activeFilter || openFilter);
  const crumbNode = useMemo(() => {
    const view = shownView({ selected, views, held });
    if (!model || !view || overlaid || viewMode(model, view) !== 'context') return node;
    const folder = contextFolder(model, view);
    return model.nodes.find((item) => item.id === folder) ?? node;
  }, [model, node, selected, views, held, overlaid]);
  const crumbParts = useMemo(
    () =>
      crumbNode
        ? (model?.nodes ?? [])
            .filter(
              (part) =>
                (part.kind === 'directory' && within(crumbNode.path, part.path)) ||
                part.id === crumbNode.id,
            )
            .sort((a, b) => a.path.length - b.path.length)
        : [],
    [model, crumbNode],
  );
  const headerRef = useRef<HTMLElement>(null);
  const crumbsRef = useRef<HTMLElement>(null);
  const [crumbLevel, setCrumbLevel] = useState<0 | 1 | 2>(0);
  const [crumbCurrent, setCrumbCurrent] = useState(0);
  const fitCrumbs = useCallback(() => {
    const header = headerRef.current,
      nav = crumbsRef.current;
    if (!header || !nav || crumbParts.length < 2) return setCrumbLevel(0);
    const style = getComputedStyle(header);
    const gap = parseFloat(style.columnGap) || 0;
    let others = 0;
    for (const child of [...header.children]) {
      if (child === nav || child.classList.contains('bar-space')) continue;
      const width = child.getBoundingClientRect().width;
      if (width > 0) others += width + gap;
    }
    const home = (nav.firstElementChild as HTMLElement | null)?.getBoundingClientRect().width ?? 28;
    const room =
      header.clientWidth -
      parseFloat(style.paddingLeft) -
      parseFloat(style.paddingRight) -
      others -
      gap -
      8 -
      home;
    const font = getComputedStyle(nav);
    const size = parseFloat(font.fontSize) || 12;
    const context = document.createElement('canvas').getContext('2d');
    const text = (name: string, bold: boolean) => {
      if (!context) return name.length * size * 0.6;
      context.font = `${bold ? 600 : 400} ${getComputedStyle(nav.querySelector('button.breadcrumb-root') ?? nav).fontSize} ${font.fontFamily}`;
      return context.measureText(name).width;
    };
    const segment = (part: FileNode, bold = false) => 13 + 2 + 12 + text(part.name, bold);
    const project = segment(crumbParts[0]);
    const current = segment(crumbParts.at(-1)!, true);
    const parent = segment(crumbParts.at(-2)!);
    const more = 13 + 2 + 30;
    const all = crumbParts.reduce(
      (sum, part, index) => sum + segment(part, index === crumbParts.length - 1),
      0,
    );
    const projectMin = Math.min(project, 13 + 2 + 5 * size);
    const level: 0 | 1 | 2 =
      all <= room
        ? 0
        : crumbParts.length > 3 && projectMin + more + parent + current <= room
          ? 1
          : crumbParts.length > 3 || projectMin + parent + current > room
            ? 2
            : 0;
    setCrumbLevel((previous) => (previous === level ? previous : level));
    const before =
      level === 0
        ? all - current
        : level === 1
          ? projectMin + more + parent
          : projectMin + (crumbParts.length > 2 ? more : 0);
    const keep = Math.max(0, Math.floor(Math.min(current, room - before)));
    setCrumbCurrent((previous) => (previous === keep ? previous : keep));
  }, [crumbParts]);
  useLayoutEffect(fitCrumbs);
  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const sized = new ResizeObserver(() => flushSync(fitCrumbs));
    const watch = () => {
      sized.disconnect();
      sized.observe(header);
      for (const child of [...header.children])
        if (child !== crumbsRef.current) sized.observe(child);
      const mode = header.querySelector('#top-view-mode');
      if (mode) for (const child of [...mode.children]) sized.observe(child);
    };
    watch();
    const changed = new MutationObserver(() => {
      watch();
      fitCrumbs();
    });
    changed.observe(header, { childList: true });
    const mode = header.querySelector('#top-view-mode');
    if (mode) changed.observe(mode, { childList: true });
    let live = true;
    const fonts = () => live && fitCrumbs();
    document.fonts?.ready.then(fonts);
    document.fonts?.addEventListener('loadingdone', fonts);
    return () => {
      live = false;
      sized.disconnect();
      changed.disconnect();
      document.fonts?.removeEventListener('loadingdone', fonts);
    };
  }, [fitCrumbs]);
  return (
    <WindowContexts inspector={inspectorAccess}>
      <div
        className="app-shell"
        style={
          {
            '--explorer-width': `${layout.explorerWidth}px`,
            '--inspector-width': `${inspectorWidth}px`,
            '--bottom-height':
              layout.bottomHeight === null ? defaultBottomHeightCss : `${layout.bottomHeight}px`,
          } as CSSProperties
        }
      >
        <header className="app-header" ref={headerRef}>
          <div className="brand" title="Adhara">
            <BrandMark />
          </div>
          <div className="history-controls">
            {!!model?.roots.length && (
              <button
                className={`icon-button explorer-toggle${explorerShown ? ' active' : ''}`}
                aria-label={t('Explorer')}
                aria-pressed={explorerShown}
                aria-keyshortcuts="Control+B"
                title={
                  explorerShown
                    ? t('Explorer shown · Ctrl+B hides it')
                    : t('Explorer hidden · Ctrl+B shows it')
                }
                onClick={() => showPanel('explorer', !explorerShown)}
              >
                <PanelLeft size={16} aria-hidden="true" />
              </button>
            )}
            <button
              className="icon-button"
              aria-label={t('Back', { context: 'selection' })}
              title={t('Back (Alt+←)')}
              disabled={historyIndex <= 0}
              onClick={() => travel(-1)}
            >
              <ArrowLeft size={16} />
            </button>
            <button
              className="icon-button"
              aria-label={t('Forward', { context: 'selection' })}
              title={t('Forward (Alt+→)')}
              disabled={historyIndex >= history.length - 1}
              onClick={() => travel(1)}
            >
              <ArrowRight size={16} />
            </button>
          </div>
          <nav
            className="breadcrumbs"
            aria-label={t('Location')}
            ref={crumbsRef}
            style={{ '--crumb-current-min': `${crumbCurrent}px` } as CSSProperties}
          >
            <button
              className="icon-button"
              aria-label={t('Home')}
              title={t('Home')}
              aria-current={atHome ? 'page' : undefined}
              onClick={goHome}
            >
              <Home size={16} />
            </button>
            {crumbNode && (
              <div className="breadcrumb-segments">
                {(() => {
                  const parts = crumbParts;
                  const segment = (part: FileNode) => (
                    <span className="breadcrumb-segments" key={part.id}>
                      <ChevronRight size={13} />
                      <button
                        className={part.path === crumbNode.root ? 'breadcrumb-root' : undefined}
                        title={part.path}
                        aria-current={part.id === crumbNode.id ? 'location' : undefined}
                        onClick={() => pick(part.id)}
                      >
                        {part.name}
                      </button>
                    </span>
                  );
                  const hidden = crumbLevel === 0 ? [] : parts.slice(1, crumbLevel === 1 ? -2 : -1);
                  if (!hidden.length) return parts.map(segment);
                  return [
                    segment(parts[0]),
                    <span className="breadcrumb-segments breadcrumb-middle" key="middle">
                      <ChevronRight size={13} />
                      <MenuButton
                        id="breadcrumb-middle"
                        label={i18nPlural(
                          hidden.length,
                          '{count} folder in between',
                          '{count} folders in between',
                        )}
                        title={hidden.at(-1)!.path}
                        icon={MoreHorizontal}
                        hideLabel
                        align="left"
                        className="breadcrumb-more"
                        actions={hidden.map((part) => ({
                          label: part.name,
                          icon: FolderOpen,
                          title: part.path,
                          onSelect: () => overview(part.id),
                        }))}
                      />
                    </span>,
                    ...parts.slice(1 + hidden.length).map(segment),
                  ];
                })()}
              </div>
            )}
            {!crumbNode && <strong>{t('Home')}</strong>}
          </nav>
          <div id="top-view-mode" className="top-view-mode" />
          <span className="bar-space" />
          {!!model?.roots.length && (
            <button
              ref={summaryButton}
              className={`icon-button summary-button${summaryBox ? ' active' : ''}`}
              data-tour="status"
              aria-label={t('Summary')}
              title={compact ? t('Summary') : undefined}
              aria-haspopup="dialog"
              aria-expanded={summaryBox}
              aria-controls={summaryBox ? 'summary-popover' : undefined}
              onClick={() => (summaryBox ? closeSummaryBox(false) : openSummary())}
            >
              <ClipboardList size={16} aria-hidden="true" />
              <span>{t('Summary')}</span>
            </button>
          )}
          {summaryBox && model && model.roots.length > 0 && (
            <SummaryPopover
              anchor={summaryButton}
              title={summaryTitle(model, summaryProject, t)}
              heading={model.roots.length > 1 ? t('Summary') : undefined}
              onClose={closeSummaryBox}
            >
              <SummaryContent
                model={model}
                project={summaryProject}
                setProject={setSummaryChoice}
                folder={summaryFolder}
                tab={summaryTab}
                setTab={setSummaryTab}
                onSelect={(id) => {
                  closeSummaryBox(true);
                  select(id);
                  show('inspector', true);
                }}
                onEdge={(id) => {
                  closeSummaryBox(true);
                  inspectEdge(id);
                }}
                onLimits={(cause) => {
                  closeSummaryBox(true);
                  openLimits(cause);
                }}
                onUnresolved={() => {
                  closeSummaryBox(true);
                  openUnresolved(summaryProject);
                }}
                focusTab={summaryFocus}
                onFocused={() => setSummaryFocus(false)}
              />
            </SummaryPopover>
          )}
          <button
            className="icon-button reread-button"
            aria-label={t('Rescan projects')}
            title={t('Reads the files on disk again')}
            disabled={busy || !model?.roots.length}
            onClick={reread}
          >
            <RefreshCw className={busy ? 'spin' : ''} size={16} />
            <span>{t('Rescan')}</span>
          </button>
          <MenuButton
            id="projects-menu"
            label={t('Projects')}
            icon={FolderOpen}
            arrow
            actions={[
              {
                label: t('Open project'),
                icon: FolderOpen,
                shortcut: 'Ctrl+O',
                disabled: !home || busy || !model?.savedCases.length,
                onSelect: () => setDialog('open'),
              },
              {
                label: t('Add folder'),
                icon: FolderPlus,
                disabled: !home || busy,
                onSelect: () => setDialog('add'),
              },
              {
                label: t('New architecture'),
                icon: Plus,
                disabled: !home || busy,
                onSelect: () => setDialog('create'),
              },
            ]}
          />
          <MenuButton
            id="more-menu"
            label={t('More')}
            icon={MoreHorizontal}
            tour="more"
            actions={[
              ...(model?.roots.length
                ? [
                    {
                      label: shown('inspector') ? t('Hide inspector') : t('Show inspector'),
                      icon: PanelRight,
                      onSelect: () => showPanel('inspector', !shown('inspector')),
                    },
                    {
                      label: explorerShown ? t('Hide explorer') : t('Show explorer'),
                      icon: PanelLeft,
                      shortcut: 'Ctrl+B',
                      onSelect: () => showPanel('explorer', !explorerShown),
                    },
                    !explorerShown && !shown('inspector') && !bottomOpen
                      ? { label: t('Show panels'), icon: Minimize2, onSelect: showPanels }
                      : {
                          label: t('Hide panels'),
                          icon: Maximize2,
                          onSelect: hidePanels,
                        },
                    { label: t('Reset layout'), icon: RotateCcw, onSelect: resetLayout },
                  ]
                : []),
              {
                label: theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme'),
                icon: theme === 'dark' ? Sun : Moon,
                onSelect: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
              },
              {
                label: LANGUAGES[otherLanguage].name,
                lang: LANGUAGES[otherLanguage].tag,
                title:
                  otherLanguage === 'pt'
                    ? t('Show the interface in Portuguese')
                    : t('Show the interface in English'),
                icon: Languages,
                onSelect: () => setLanguage(otherLanguage),
              },
              {
                label: t('Quick tour'),
                icon: Signpost,
                disabled: !viewShown,
                title: viewShown ? undefined : t('Available with a project on screen'),
                onSelect: tour.start,
              },
              { label: t('Help'), icon: CircleHelp, onSelect: () => setDialog('help') },
            ]}
          />
        </header>
        <WindowStrip
          notices={[
            ...(copyFailed
              ? [
                  {
                    key: 'copy',
                    text: t('Could not copy the path.'),
                    tone: 'problem' as const,
                    dismiss: () => setCopyFailed(false),
                    dismissLabel: t('Dismiss error'),
                  },
                ]
              : []),
            ...(error
              ? [
                  {
                    key: 'error',
                    text: error,
                    tone: 'problem' as const,
                    dismiss: () => setError(''),
                    dismissLabel: t('Dismiss error'),
                  },
                ]
              : []),
            ...(model?.restoreErrors ?? []).map((text, index) => ({
              key: `restore:${text}`,
              text: serverText(text, model?.restoreErrorsPhrase?.[index]),
              tone: 'problem' as const,
            })),
          ]}
        />
        {(removedNotice || editing.stale.length > 0) && (
          <div className="bar-notices">
            <StaleNotice editing={editing} onRescan={reread} />
            {removedNotice && (
              <div className="change-notice removed-notice" role="status">
                <span>{t('{name} closed', { name: removedNotice.name })}</span>
                <button
                  disabled={busy}
                  onClick={() => void openCase(removedNotice.path).catch(() => {})}
                >
                  {t('Reopen')}
                </button>
                <button
                  className="icon-button"
                  aria-label={t('Dismiss the closed-project notice')}
                  onClick={() => setRemovedNotice(undefined)}
                >
                  <X size={12} />
                </button>
              </div>
            )}
          </div>
        )}
        <ItemDecorationsContext.Provider value={decorations}>
          <div className="main-layout">
            {model?.roots.length ? (
              <Explorer
                hidden={!explorerPanel.mounted}
                leaving={explorerPanel.leaving}
                onLeft={explorerPanel.done}
                model={model}
                selected={selected}
                select={pick}
                overview={overview}
                busy={busy}
                remove={removeProject}
                reorder={reorderProjects}
                search={search}
                setSearch={setSearch}
                observations={observations}
                classFilter={classFilter}
                setClassFilter={setClassFilter}
              />
            ) : !model ? (
              <aside hidden={!shown('explorer')} className="explorer loading">
                {t('Connecting…')}
              </aside>
            ) : null}
            {!!model?.roots.length && explorerShown && (
              <ResizeHandle
                label={t('Explorer width')}
                value={layout.explorerWidth}
                min={180}
                max={420}
                reset={246}
                onChange={(explorerWidth) =>
                  setLayout((previous) => ({ ...previous, explorerWidth }))
                }
              />
            )}
            <main className="main-pane" ref={mainRef}>
              {model && !atHome ? (
                <MapWorkspace
                  model={model}
                  views={views}
                  held={held}
                  selected={selected}
                  theme={theme}
                  trace={bottomOpen && bottom === 'trace' ? trace : null}
                  onSelect={(id, inherit) => pick(id, inherit)}
                  onEdge={inspectEdge}
                  onMode={setViewMode}
                  onFileContext={setFileContext}
                  onClearTrace={() => setTrace(null)}
                  activeFilter={activeFilter}
                  openFilter={openFilter}
                  onCloseHighlight={() => setHighlight('')}
                  onCloseFilter={() => setFilterView('')}
                />
              ) : model?.roots.length || model?.savedCases.length ? (
                <HomeList
                  model={model}
                  observations={split?.issues ?? []}
                  home={home}
                  busy={busy}
                  dialogOpen={!!dialog}
                  onShow={(path) => select(path, model, 'structure')}
                  onOpen={(path) => void openCase(path).catch(() => {})}
                  onForget={setForgetting}
                  onAudit={(path, level) => {
                    chooseAuditView({ level, type: '' });
                    setAuditProject(path);
                    openTool('audit');
                  }}
                  onAuditIssue={(issue) => {
                    chooseAuditView({ level: issueInfo(issue).tone, type: '' });
                    setAuditProject(allProjects);
                    setAuditReveal(issue.id);
                    openTool('audit');
                  }}
                  onAdd={() => setDialog('add')}
                  onCreate={() => setDialog('create')}
                />
              ) : (
                <div className="welcome">
                  <div className="welcome-content">
                    {model && <p>{t('No saved projects.')}</p>}
                    <div className="welcome-actions">
                      <button
                        className="primary"
                        onClick={() => setDialog('add')}
                        disabled={!home || !model}
                      >
                        <FolderOpen size={16} /> {t('Add folder')}
                      </button>
                      <button onClick={() => setDialog('create')} disabled={!home}>
                        <Plus size={16} /> {t('New architecture')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {model && bottomOpen && model.roots.length > 0 && (
                <section
                  className={`bottom-panel tool-panel tool-${bottom}`}
                  aria-label={toolTitle(bottom, t)}
                  style={
                    bottomRoom === null
                      ? undefined
                      : ({ '--bottom-room': `${bottomRoom}px` } as CSSProperties)
                  }
                >
                  <ResizeHandle
                    label={t('Bottom panel height')}
                    horizontal
                    reverse
                    value={layout.bottomHeight ?? defaultBottomHeight()}
                    min={bounds.bottomHeight[0]}
                    max={bounds.bottomHeight[1]}
                    reset={defaultBottomHeight()}
                    onChange={(bottomHeight) =>
                      setLayout((previous) => ({ ...previous, bottomHeight }))
                    }
                  />
                  {bottom === 'trace' && (
                    <div className="trace-bar">
                      {traceField('start')}
                      <ArrowRight className="trace-arrow" size={15} />
                      {traceField('end')}
                      <select
                        aria-label={t('Trace direction')}
                        value={direction}
                        onChange={(e) => {
                          setDirection(e.target.value);
                          setTrace(null);
                        }}
                      >
                        <option value="directed">{t('Follow arrows')}</option>
                        <option value="undirected">{t('Both directions')}</option>
                      </select>
                      <button
                        className="primary"
                        disabled={!start.trim() || !end.trim() || busy}
                        onClick={() => void runTrace()}
                      >
                        {t('Trace', { context: 'action' })}
                      </button>
                      {hideBottom}
                      {traceError && (
                        <p className="trace-error" role="alert">
                          {traceError}
                        </p>
                      )}
                      <FileOptions id="start-files" model={model} text={start} />
                      <FileOptions id="end-files" model={model} text={end} />
                    </div>
                  )}
                  <div className="bottom-content">
                    {bottom === 'trace' &&
                      (trace ? (
                        trace.found ? (
                          <div className="trace-result">
                            <div className="trace-summary">
                              {i18nPlural(trace.steps.length, '{count} step', '{count} steps')}
                              {direction !== 'directed' && (
                                <span>{t('Structural relation in both directions')}</span>
                              )}
                            </div>
                            {trace.nodes.map((id, i) => {
                              const step = trace.steps[i],
                                e = step ? model.edges.find((e) => e.id === step.edge) : null;
                              return (
                                <div className="trace-step" key={id}>
                                  <b>{i + 1}</b>
                                  <button title={id} onClick={() => pick(id, 'map')}>
                                    {namedPath(model, id)}
                                  </button>
                                  {e && (
                                    <button
                                      className="step-evidence"
                                      onClick={() => inspectEdge(e.id)}
                                    >
                                      {step.reverse ? `← ${t('reverse direction')} · ` : '→ '}
                                      {relations[e.kind]}
                                      {e.line ? ` · L${e.line}` : ''}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="panel-empty">
                            <Route size={22} />
                            <span>
                              {direction === 'directed'
                                ? t('No trace following the arrows.')
                                : t('No trace found between these files in the open projects.')}
                            </span>
                          </div>
                        )
                      ) : null)}
                    {bottom === 'audit' && (
                      <AuditPanel
                        model={model}
                        view={auditView}
                        setView={chooseAuditView}
                        chosenIn={auditViewModel.current}
                        project={auditProject}
                        setProject={setAuditProject}
                        reveal={auditReveal}
                        onRevealed={() => setAuditReveal('')}
                        onSelect={(id) => {
                          select(id);
                          show('inspector', true);
                        }}
                        onOpen={(issue) => openObservation(issue as Issue)}
                        onExpected={markExpected}
                        close={hideBottom}
                      />
                    )}
                    {bottom === 'changes' && (
                      <ChangesPanel
                        model={model}
                        busy={busy}
                        onAdopt={adoptReference}
                        onOpenFile={openChange}
                        onOpenEdge={openChangedEdge}
                        close={hideBottom}
                      />
                    )}
                  </div>
                </section>
              )}
            </main>
            {inspectorPanel.mounted && (
              <>
                {!inspectorPanel.leaving && (
                  <ResizeHandle
                    label={t('Inspector width')}
                    reverse
                    value={inspectorWidth}
                    min={bounds.inspectorWidth[0]}
                    max={inspectorLimit}
                    reset={Math.min(defaults.inspectorWidth, inspectorLimit)}
                    onChange={(inspectorWidth) =>
                      setLayout((previous) => ({ ...previous, inspectorWidth }))
                    }
                  />
                )}
                <aside
                  className={`inspector${inspectorPanel.leaving ? ' is-leaving' : ''}`}
                  inert={inspectorPanel.leaving}
                  aria-hidden={inspectorPanel.leaving || undefined}
                  onAnimationEnd={(event) => {
                    if (event.target === event.currentTarget && inspectorPanel.leaving)
                      inspectorPanel.done();
                  }}
                >
                  {(isDirectory || !node) && (
                    <button
                      className="icon-button inspector-close"
                      aria-label={t('Hide inspector', { context: 'close' })}
                      title={t('Hide inspector')}
                      onClick={() => showPanel('inspector', false)}
                    >
                      <X size={14} />
                    </button>
                  )}
                  {isDirectory ? (
                    <div className="directory-overview">
                      <FolderOpen size={24} />
                      <h2 title={node.name}>
                        <span className="inspector-title">{breakableName(node.name)}</span>
                      </h2>
                      <p className="path-tail" title={node.path}>
                        <bdi>{node.path}</bdi>
                      </p>
                      {node.listing === 'unread' && (
                        <p className="directory-listing">
                          {node.omitted
                            ? i18nPlural(
                                node.omitted,
                                'Not read · {atLeast}{count} item on disk',
                                'Not read · {atLeast}{count} items on disk',
                                { atLeast: omittedAtLeast(node) },
                              )
                            : t('Not read', { context: 'folder' })}{' '}
                          {listingCause(
                            node,
                            t('the reader could not read the folder or the names in it'),
                          )}
                        </p>
                      )}
                      {node.listing === 'partial' && (
                        <p className="directory-listing">
                          {i18nPlural(
                            node.omitted ?? 0,
                            'Partly read · {atLeast}{count} item left out',
                            'Partly read · {atLeast}{count} items left out',
                            { atLeast: omittedAtLeast(node) },
                          )}{' '}
                          {listingCause(node, t('name that is not valid UTF-8'))}
                        </p>
                      )}
                      {observationBlock(node.id)}
                      {directoryEmpty &&
                        node.listing !== 'unread' &&
                        node.listing !== 'partial' && <p>{t('Empty folder.')}</p>}
                    </div>
                  ) : node ? (
                    <>
                      <div
                        className="inspector-head"
                        data-fresh={freshRow || undefined}
                        ref={setHead}
                      >
                        <div className="inspector-head-id">
                          <h2 title={node.path}>
                            <span className="inspector-title">{node.name}</span>
                          </h2>
                          <span className="inspector-meta" hidden={copied}>
                            {fileFacts(node).shown}
                          </span>
                          <span className="inspector-copied" role="status">
                            {copied ? t('Path copied') : ''}
                          </span>
                        </div>
                        {(() => {
                          const { items, marked, resolved } = observationView(node.id);
                          if (!items.length && !marked.length) return null;
                          const left = items.filter((item) => !resolved?.has(item.id));
                          const tones = (['problem', 'warning', 'info'] as Tone[]).filter((tone) =>
                            items.some((item) => issueInfo(item).tone === tone),
                          );
                          const counted = (tone: Tone) =>
                            left.filter((item) => issueInfo(item).tone === tone).length;
                          const form = (short: boolean) =>
                            tones.length
                              ? tones.map((tone, index) => (
                                  <Fragment key={tone}>
                                    {index > 0 && ' · '}
                                    <span className={`tone-${tone}`}>
                                      {short ? counted(tone) : countTone(tone, counted(tone))}
                                    </span>
                                  </Fragment>
                                ))
                              : i18nPlural(marked.length, '{count} expected', '{count} expected');
                          const words = tones.length
                            ? tones.map((tone) => countTone(tone, counted(tone))).join(' · ')
                            : undefined;
                          const short = countShort && tones.length > 0;
                          return (
                            <>
                              <button
                                ref={countRef}
                                className="observations-open"
                                aria-label={short ? words : undefined}
                                aria-expanded={listOpen}
                                aria-controls={listOpen ? 'inspector-observations' : undefined}
                                title={
                                  listOpen
                                    ? t('Hide file observations')
                                    : t('Show file observations')
                                }
                                onClick={() =>
                                  listOpen ? closeObservations() : setObservationsFor(node.id)
                                }
                                onKeyDown={(event) => {
                                  if (event.key === 'Escape' && listOpen) {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    closeObservations();
                                  }
                                }}
                              >
                                {form(short)}
                              </button>
                              <span className="observations-open-measure" aria-hidden="true">
                                <span data-form="full">{form(false)}</span>
                              </span>
                              {listOpen && (
                                <div
                                  id="inspector-observations"
                                  className="observations-popover"
                                  ref={listRef}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                      event.preventDefault();
                                      event.stopPropagation();
                                      closeObservations('now');
                                    }
                                  }}
                                >
                                  {observationBlock(node.id, true)}
                                </div>
                              )}
                            </>
                          );
                        })()}
                        <span className="inspector-edit">
                          <EditButton
                            editing={editing}
                            node={node}
                            shown={sourcePath}
                            onTab={() => setInspectorTab('source')}
                            onShow={() => {
                              setInspectorTab('source');
                              if (sourcePath !== node.path) {
                                setEdgeId('');
                                setSourceLine(0);
                              }
                            }}
                          />
                          <span className="inspector-edit-size" aria-hidden="true">
                            <span>{t('Edit')}</span>
                            <span>{t('Save')}</span>
                          </span>
                        </span>
                        <MenuButton
                          id="inspector-file-menu"
                          className="inspector-more"
                          label={t('More actions for {name}', { name: node.name })}
                          title={t('More actions for {name}', { name: node.name })}
                          icon={MoreHorizontal}
                          hideLabel
                          actions={[
                            {
                              label: t('Copy path'),
                              icon: Copy,
                              detail: node.path,
                              title: t('Copy absolute path: {path}', { path: node.path }),
                              onSelect: () =>
                                void navigator.clipboard
                                  .writeText(node.path)
                                  .then(() => setCopied(true))
                                  .catch(() => setCopyFailed(true)),
                            },
                            {
                              label: t('Set as <b>A</b>'),
                              title: t('Use this file as source A of the Trace'),
                              onSelect: () => {
                                fillField('start', selected);
                                setStartProblem(undefined);
                                setTrace(null);
                                openTool('trace');
                              },
                            },
                            {
                              label: t('Set as <b>B</b>'),
                              title: t('Use this file as target B of the Trace'),
                              onSelect: () => {
                                fillField('end', selected);
                                setEndProblem(undefined);
                                setTrace(null);
                                openTool('trace');
                              },
                            },
                            ...fileFacts(node).menu.map((fact, index) => ({
                              ...fact,
                              info: true,
                              separator: index === 0,
                              onSelect: () => {},
                            })),
                          ]}
                        />
                        <button
                          className="icon-button inspector-close"
                          aria-label={t('Hide inspector', { context: 'close' })}
                          title={t('Hide inspector')}
                          onClick={() => showPanel('inspector', false)}
                        >
                          <X size={14} />
                        </button>
                      </div>
                      <div className="inspector-scroll" ref={contentRef}>
                        {inspectorTab === 'source' ? (
                          <>
                            {sourcePath !== node.path && (
                              <div className="source-path">{sourcePath}</div>
                            )}
                            <EditorSlot
                              editing={editing}
                              path={sourcePath}
                              line={highlightedLine}
                              target={lineTarget?.text}
                              syntax={lineTarget?.syntax}
                              jump={lineJump}
                              foot={editorFoot}
                              observations={observations.get(sourcePath) ?? NO_ISSUES}
                              opened={openedIssue}
                              listOpen={listOpen}
                              onMotive={openListAt}
                              band={editorBand}
                              menu={(items) => (
                                <MenuButton
                                  id="editor-status-menu"
                                  label={t('More')}
                                  title={t('What does not fit in the state line')}
                                  icon={MoreHorizontal}
                                  hideLabel
                                  above
                                  className="editor-status-more"
                                  actions={items}
                                />
                              )}
                            >
                              {content?.path === sourcePath ? (
                                <SourcePreview
                                  key={content.path}
                                  path={content.path}
                                  text={content.text}
                                  line={highlightedLine}
                                  target={lineTarget?.text}
                                  syntax={lineTarget?.syntax}
                                  cut={sourceCut}
                                  tones={sourceTones}
                                />
                              ) : model &&
                                (contentWithheld || withheldText(nodeMap.get(sourcePath))) ? (
                                <ListedFacts
                                  facts={configFacts(model, sourcePath)}
                                  editable={(() => {
                                    const file = nodeMap.get(sourcePath);
                                    const limits = editLimits();
                                    return !!file && !!limits && !notEditable(file, limits);
                                  })()}
                                />
                              ) : nodeMap.get(sourcePath)?.kind === 'symlink' ? null : (
                                <div
                                  className="panel-empty"
                                  role={contentError ? 'alert' : 'status'}
                                >
                                  <Code2 size={22} />
                                  <span>
                                    {contentError ||
                                      (contentLoading
                                        ? t('Reading file…')
                                        : t('Select a file to read its content.'))}
                                  </span>
                                </div>
                              )}
                            </EditorSlot>
                          </>
                        ) : inspectorTab === 'evidence' ? (
                          <div className="inspector-evidence">
                            {evidence.length ? (
                              <>
                                {evidence.slice(0, evidenceLimit).map((edge) => (
                                  <article className="evidence-item" key={edge.id}>
                                    <span className="relation-chip">{relations[edge.kind]}</span>
                                    <p>
                                      <button
                                        title={edge.source}
                                        onClick={() => select(edge.source)}
                                      >
                                        {nodeMap.get(edge.source)?.name || edge.source}
                                      </button>
                                      <ArrowRight size={12} />
                                      <button
                                        title={edge.target}
                                        onClick={() => select(edge.target)}
                                      >
                                        {nodeMap.get(edge.target)?.name || edge.target}
                                      </button>
                                    </p>
                                    <code>{edge.evidence}</code>
                                    <button
                                      className="evidence-origin"
                                      aria-label={t('Read the evidence in {name}', {
                                        name: edge.origin.split('/').at(-1)!,
                                      })}
                                      onClick={() => readEvidence(edge)}
                                    >
                                      <FileText size={13} />
                                      <span>
                                        {edge.origin === selected
                                          ? edge.line > 0 && `:${edge.line}`
                                          : `${edge.origin}${edge.line > 0 ? `:${edge.line}` : ''}`}
                                      </span>
                                      <ChevronRight size={13} />
                                    </button>
                                    {edge.kind === 'declared' && (
                                      <small>{t('Relation declared in the manifest above.')}</small>
                                    )}
                                    {edge.resolvedBy && resolutionLabel(edge.resolvedBy) && (
                                      <small className="resolution-note">
                                        <strong>
                                          {edge.otherProject
                                            ? t('Resolved {how}, in another project: {project}.', {
                                                how: resolutionLabel(edge.resolvedBy) ?? '',
                                                project: model
                                                  ? projectPath(model.roots, edge.otherProject)
                                                  : edge.otherProject,
                                              })
                                            : t('Resolved {how}.', {
                                                how: resolutionLabel(edge.resolvedBy) ?? '',
                                              })}
                                        </strong>{' '}
                                        {resolutionNote(edge.resolvedBy)}
                                        {edge.otherProject && ` ${otherProjectNote()}`}
                                      </small>
                                    )}
                                    {nodeMap.get(edge.target)?.status === 'missing' &&
                                      evidenceDiagnosis(edge, evidence.length === 1)}
                                    {edge.declared && (
                                      <small className="declared-note">
                                        {rich(
                                          '<b>Declared scope:</b> {kindName} (<code>{kindCode}</code>), pattern <code>{pattern}</code>. The target does not exist in the package; the reference was absorbed and is counted in the summary of the audit, with no proof that the file will exist at run time.',
                                          {
                                            kindName: scopeKinds[edge.declared.kind],
                                            kindCode: edge.declared.kind,
                                            pattern: edge.declared.pattern,
                                            b: (chunks) => <strong>{chunks}</strong>,
                                            code: (chunks) => <code>{chunks}</code>,
                                          },
                                        )}
                                      </small>
                                    )}
                                  </article>
                                ))}
                                {evidence.length > evidenceLimit && (
                                  <button
                                    className="load-more"
                                    onClick={() => setEvidenceLimit(evidenceLimit + 100)}
                                  >
                                    {i18nPlural(
                                      evidence.length - evidenceLimit,
                                      'Show {count} more evidence item',
                                      'Show {count} more evidence items',
                                    )}
                                  </button>
                                )}
                              </>
                            ) : (
                              <div className="panel-empty">
                                <GitBranch size={22} />
                                <span>{t('No relation found for this file.')}</span>
                              </div>
                            )}
                          </div>
                        ) : inspectorTab === 'relations' ? (
                          <>
                            {relationHeading(outgoing, true)}
                            {relationList(outgoing, true)}
                            {relationHeading(incoming, false)}
                            {relationList(incoming, false)}
                            {model?.objects
                              .filter((o) => o.node === selected)
                              .map((o) => (
                                <div className="logical-object" key={o.id}>
                                  <Layers size={16} />
                                  <div>
                                    <strong>{o.name}</strong>
                                    <small>
                                      {o.type === 'skill' || o.type === 'agent'
                                        ? objectType(o.type)
                                        : t('Declared in agent-architecture.json · {type}', {
                                            type: o.type,
                                          })}
                                    </small>
                                  </div>
                                </div>
                              ))}
                          </>
                        ) : (
                          <div className="note-editor">
                            <textarea
                              aria-label={t('File note')}
                              value={note}
                              onChange={(e) => {
                                setNote(e.target.value);
                                setDrafts((d) => ({ ...d, [selected]: e.target.value }));
                                setNoteSaves((previous) => ({
                                  ...previous,
                                  [selected]: { pending: previous[selected]?.pending || false },
                                }));
                              }}
                              maxLength={20000}
                            />
                            <button
                              className="primary"
                              disabled={noteSaves[selected]?.pending}
                              onClick={() => void saveNote()}
                            >
                              <Check size={15} /> {t('Save note')}
                            </button>
                            <p className="save-status" role="status">
                              {noteSaves[selected]?.pending
                                ? t('Saving…', { context: 'note' })
                                : noteSaves[selected]?.error !== undefined
                                  ? t('Error: {message}', { message: noteSaves[selected].error! })
                                  : note !== (model?.notes[selected] || '')
                                    ? t('Unsaved changes')
                                    : ''}
                            </p>
                          </div>
                        )}
                      </div>
                      {inspectorTab === 'source' && (
                        <div className="editor-foot" ref={setEditorFoot}>
                          {!editingFile && band && (
                            <ReadBand
                              motive={motiveOf(band.issue)}
                              what={band.evidence}
                              line={highlightedLine}
                              out={band.out}
                              onOpen={() => band.issue && openListAt(observationKey(band.issue))}
                              onOut={clearHighlight}
                            />
                          )}
                        </div>
                      )}
                      <div className="small-tabs inspector-tabs" aria-label={t('File details')}>
                        <button
                          className={inspectorTab === 'source' ? 'active' : ''}
                          onClick={() => setInspectorTab('source')}
                        >
                          {t('File')}
                        </button>
                        <button
                          className={inspectorTab === 'relations' ? 'active' : ''}
                          onClick={() => setInspectorTab('relations')}
                        >
                          {t('Relations')}
                        </button>
                        <button
                          className={inspectorTab === 'evidence' ? 'active' : ''}
                          onClick={() => setInspectorTab('evidence')}
                        >
                          {t('Evidence')}
                        </button>
                        <button
                          className={inspectorTab === 'notes' ? 'active' : ''}
                          onClick={() => setInspectorTab('notes')}
                        >
                          <MessageSquare size={13} /> {t('Notes')}
                          {model?.notes[selected] && <span className="status-dot" />}
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="inspector-empty">
                      <ScanSearch size={31} />
                      <p>{t('Select a file in the tree, the Structure or the map.')}</p>
                    </div>
                  )}
                </aside>
              </>
            )}
          </div>
        </ItemDecorationsContext.Provider>
        <footer className="app-footer">
          {!!model?.roots.length && (
            <nav className="dock-tools" data-tour="tools" aria-label={t('Tools')}>
              {(
                [
                  { key: 'trace', icon: Route },
                  { key: 'audit', icon: ShieldCheck },
                  { key: 'changes', icon: History },
                ] as const
              ).map(({ key, icon: Icon }) => (
                <button
                  key={key}
                  aria-label={toolName(key, t)}
                  title={
                    key === 'changes' && model?.delta
                      ? [
                          changes || !skipped
                            ? changes
                              ? t('{changes} since the saved scan', {
                                  changes: describeDelta(model.delta),
                                })
                              : t('No change since the saved scan')
                            : '',
                          ...describeContext(model.delta),
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : key === 'audit' && auditCount.count
                        ? auditCount.title
                        : undefined
                  }
                  className={bottomOpen && bottom === key ? 'active' : ''}
                  aria-expanded={bottomOpen && bottom === key}
                  onClick={() =>
                    bottomOpen && bottom === key ? setBottomOpen(false) : openTool(key)
                  }
                >
                  <Icon size={15} />
                  <span>
                    {toolName(key, t)}
                    {key === 'changes' && changes > 0 && (
                      <ToolCount>
                        {skipped ? `${formatNumber(changes)}+` : formatNumber(changes)}
                      </ToolCount>
                    )}
                    {key === 'audit' && auditCount.count > 0 && (
                      <ToolCount tone={auditCount.tone}>{formatNumber(auditCount.count)}</ToolCount>
                    )}
                  </span>
                </button>
              ))}
              <button
                className="map-filter-button"
                aria-label={
                  filters.length
                    ? t('Map filters · {count}', { count: filters.length })
                    : t('Map filters')
                }
                onClick={() => setDialog('filters')}
              >
                <Filter size={15} />
                <span>
                  {t('Filters')}
                  {filters.length > 0 && <ToolCount>{formatNumber(filters.length)}</ToolCount>}
                </span>
              </button>
            </nav>
          )}
          <div className="status-bar" ref={statusRef}>
            {footerEditing()}
            {model?.roots.length ? (
              <ScanStatus busy={busy} reading={partial} onOpen={openPartial} />
            ) : (
              busy && <span className="status-scanning">{t('Scanning…')}</span>
            )}
          </div>
        </footer>
        <Tour tour={tour} />
        {dialog === 'filters' && model && (
          <FilterDialog
            model={model}
            filters={filters}
            initial={selected}
            onSave={saveFilter}
            onDelete={(id) => {
              setFilters((previous) => previous.filter((filter) => filter.id !== id));
              setFilterView((previous) => (previous === id ? '' : previous));
              if (highlight === id) setHighlight('');
            }}
            onHighlight={highlightFilter}
            onOpen={openFilterView}
            onClose={closeDialog}
          />
        )}
        {dialog === 'open' && model && (
          <CasesDialog
            model={model}
            onClose={closeDialog}
            onAdd={() => setDialog('add')}
            onOpen={openCase}
            onForget={setForgetting}
          />
        )}
        {forgetting && model && (
          <ForgetDialog
            key={forgetting}
            name={
              model.savedCases.find((item) => item.path === forgetting)?.name ??
              model.roots.find((root) => root.path === forgetting)?.name ??
              forgetting.split('/').at(-1) ??
              forgetting
            }
            notes={model.savedCases.find((item) => item.path === forgetting)?.notes ?? 0}
            drafts={ownDrafts(forgetting).length}
            edits={editing.pending.filter((draft) => draft.root === forgetting).length}
            onForget={(notes) => forgetProject(forgetting, notes)}
            onClose={closeForget}
          />
        )}
        {dialog === 'add' && <OpenDialog home={home} onClose={closeDialog} onOpen={openCase} />}
        {dialog === 'create' && (
          <CreateDialog
            parent={parent}
            onClose={closeDialog}
            onCreated={(next) => {
              setModel(next);
              setTrace(null);
              setDialog(null);
              const root = next.roots.at(-1)?.path;
              if (root) select(root, next);
            }}
          />
        )}
        {dialog === 'help' && (
          <HelpDialog
            policy={model?.policy}
            exclusions={projectExclusions(model)}
            folder={model?.roots[0]?.path}
            onClose={closeDialog}
          />
        )}
        <EditingDialogs editing={editing} />
      </div>
    </WindowContexts>
  );
}
