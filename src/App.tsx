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
  MoreHorizontal,
  History,
  Languages,
  Home,
  PanelLeft,
  PanelRight,
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  ClipboardList,
  Code2,
  FileText,
  FolderOpen,
  GitBranch,
  GitCommitHorizontal,
  Layers,
  MessageSquare,
  RefreshCw,
  Route,
  ScanSearch,
  ShieldCheck,
  X,
  Moon,
  Sun,
  TextCursor,
} from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  bounds,
  type Tool,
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
import { languageAction, LANGUAGES, useI18n } from './i18n';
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
  projectDelta,
  changedFileRoot,
  committedFiles,
  deltaCount,
  deltaCounts,
  deltaSummary,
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
  mappedItem,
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
import { folderSums, hasFolderCard } from './folderMap';
import { FolderContents, looseShown, MemoryFilePath } from './FolderMap';
import Explorer from './Explorer';
import { ActionHint, ActionMenu, MenuButton, type MenuAction } from './MenuButton';
import { BrandMark } from './BrandMark';
import { CasesDialog, CreateDialog, ForgetDialog, OpenDialog } from './Dialogs';
import HomeList, { shortPath } from './HomeList';
import { HelpDialog, projectExclusions } from './Help';
import { Tour, useTour } from './Tour';
import {
  canDelete,
  CommitDialog,
  CommitDetails,
  type CommitDraft,
  type GitChanges,
  DeleteDialog,
  EditLinkButton,
  GitHelp,
} from './FileActions';
import {
  brokenTargets,
  documentLines,
  editRoot,
  placeName,
  notEditable,
  observationKey,
  targetRanges,
} from './editing';
import { codeLanguage, codeSpans, syntaxNodes, tomlLines } from './codeText';
import { Highlighter, syntaxLanguage } from './syntax';
import {
  configFacts,
  conventionsText,
  cutLines,
  memoryFolders,
  shownContext,
  shownPath,
  withheldText,
} from './context';
import {
  EditButton,
  DiscardButton,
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
import type { GitDecorations, GitFileStatus, ItemDecorations } from './itemDecorations';
import {
  codeInfo,
  issueInfo,
  diagnose,
  nodeIndex,
  observationsByNode,
  inProject,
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

type FieldProblem = Exclude<TraceTarget, { kind: 'found' }>;

type GitLabels = {
  checked?: string;
  refresh?: boolean;
  projects: ReadonlyMap<string, GitChanges['files']>;
};

function withGitStatus(previous: GitLabels, root: string, files?: GitChanges['files']): GitLabels {
  const projects = new Map(previous.projects);
  if (files) projects.set(root, files);
  else projects.delete(root);
  return { checked: files ? root : undefined, projects };
}

const fileTabs = ['source', 'relations', 'evidence', 'notes'] as const;
type FileTab = (typeof fileTabs)[number];

function InspectorTabs({
  active,
  noted,
  onSelect,
}: {
  active: FileTab;
  noted: boolean;
  onSelect: (tab: FileTab) => void;
}) {
  const { t } = useI18n();
  const labels = {
    source: t('File'),
    relations: t('Relations'),
    evidence: t('Evidence'),
    notes: t('Notes'),
  };
  return (
    <div className="small-tabs inspector-tabs" role="tablist" aria-label={t('File details')}>
      {fileTabs.map((tab, index) => (
        <button
          key={tab}
          id={'inspector-tab-' + tab}
          title={
            tab === 'evidence' ? t('See the lines that connect this file to others') : undefined
          }
          role="tab"
          aria-selected={tab === active}
          aria-controls="inspector-content"
          tabIndex={tab === active ? 0 : -1}
          className={tab === active ? 'active' : ''}
          onClick={() => onSelect(tab)}
          onKeyDown={(event) => {
            if (event.altKey || event.metaKey || event.ctrlKey) return;
            let next;
            switch (event.key) {
              case 'ArrowRight':
                next = (index + 1) % fileTabs.length;
                break;
              case 'ArrowLeft':
                next = (index + fileTabs.length - 1) % fileTabs.length;
                break;
              case 'Home':
                next = 0;
                break;
              case 'End':
                next = fileTabs.length - 1;
                break;
              default:
                return;
            }
            event.preventDefault();
            onSelect(fileTabs[next]);
            document.getElementById('inspector-tab-' + fileTabs[next])?.focus();
          }}
        >
          {tab === 'notes' && <MessageSquare size={13} aria-hidden />}
          {labels[tab]}
          {tab === 'notes' && noted && <span className="status-dot" />}
        </button>
      ))}
    </div>
  );
}

function cardless(model: Model, view: ScopeView) {
  const item = model.nodes.find((node) => node.id === view.selected);
  const folder = typeof view.folderMap === 'string' ? view.folderMap : viewFolder(model, view);
  return (
    !!item &&
    item.kind !== 'directory' &&
    !hasFolderCard(model, folder, mappedItem(folder, view.selected), looseShown())
  );
}

function toolName(tool: Tool, t: Translator['t']) {
  return tool === 'trace' ? t('Trace') : tool === 'audit' ? t('Audit') : t('Compare scans');
}

function toolTitle(tool: Tool, t: Translator['t']) {
  if (tool === 'trace') return t('Trace between files');
  if (tool === 'audit') return t('Audit of references');
  return t('Compare scans');
}

const STATUS_LEAVING = ['receipt', 'cursor', 'editing', 'unsaved'] as const;
type StatusLeaving = (typeof STATUS_LEAVING)[number];
const STATUS_NAME_EM = 5;
const CONTEXT_FOLDER_WIDTH = 360;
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
  truncated,
  issues,
}: {
  path: string;
  text: string;
  line: number;
  target?: string;
  syntax?: string;
  cut?: { from: number; to: number } | null;
  truncated: boolean;
  issues: Issue[];
}) {
  const { t } = useI18n();
  const partialPreview = t(
    'Only the lines shown are on the page: the browser search (Ctrl+F) and copying do not reach the others.',
  );
  const lines = useMemo(() => documentLines(text), [text]);
  const endsWithNewline = text.endsWith('\n');
  const tones = useMemo(() => lineTones(issues), [issues]);
  const broken = useMemo(
    () => brokenTargets(issues, path, t('Broken reference')),
    [issues, path, t],
  );
  // Reserve the editor's gutter width even when only its typing position
  // needs another digit (for example after 999 terminated lines).
  const gutterDigits = String(lines.length + (endsWithNewline ? 1 : 0)).length;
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
        style={{ '--line-digits': gutterDigits } as CSSProperties}
      >
        {lines.slice(start, end).map((text, index) => {
          const number = start + index + 1;
          const highlighted = line === number;
          const finalNewline = number === lines.length && endsWithNewline;
          const ranges = highlighted ? targetRanges(text, target, syntax) : [];
          const missing = broken(number, text);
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
                    ? finalNewline
                      ? ''
                      : ' '
                    : spans
                      ? syntaxNodes(text, spans[number - 1] ?? [], {
                          marks: ranges,
                          missing,
                        })
                      : ranges.length
                        ? markedText(text, ranges)
                        : toml
                          ? codeSpans(text, toml[number - 1])
                          : text}
                  {finalNewline && '\n'}
                </code>
              </div>
            </Fragment>
          );
        })}
        {endsWithNewline && !truncated && end === lines.length && (
          <span
            data-line-end={t('Final newline')}
            aria-label={t('Final newline')}
            data-action-hint={t('The file ends with a newline.')}
          />
        )}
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
  const themeAction = theme === 'dark' ? t('Switch to light theme') : t('Switch to dark theme');
  const ThemeIcon = theme === 'dark' ? Sun : Moon;
  const toggleTheme = () => setTheme(theme === 'dark' ? 'light' : 'dark');
  const [model, setModel] = useState<Model>();
  const shownRoots = useRef<string[]>([]);
  useEffect(() => {
    shownRoots.current = model?.roots.map((root) => root.path) ?? [];
  }, [model]);
  const [home, setHome] = useState('');
  const [parent, setParent] = useState('');
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<FileNode>();
  const [pausedCommit, setPausedCommit] = useState<CommitDraft>();
  const [committing, setCommitting] = useState<Model['roots'][number]>();
  const [fileNotice, setFileNotice] = useState<{
    project?: string;
    deleted: string;
    retained?: string;
    parent?: string;
    broken?: Issue;
    review?: boolean;
  }>();
  const deletionBar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // After a successful deletion the control that opened the dialog no longer exists.
    if (fileNotice)
      deletionBar.current
        ?.querySelector<HTMLButtonElement>(':scope > button:not(:disabled)')
        ?.focus({ preventScroll: true });
  }, [fileNotice]);
  const [contextPoint, setContextPoint] = useState<{
    id: string;
    trigger: HTMLButtonElement;
    x: number;
    y: number;
  }>();
  const [gitLabels, setGitLabels] = useState<GitLabels>({ projects: new Map() });
  const applyReview = useCallback(
    (files: GitChanges['files'] | undefined) => {
      if (committing) setGitLabels((labels) => withGitStatus(labels, committing.path, files));
    },
    [committing],
  );
  const [showReceipt, setShowReceipt] = useState<{ path: string; fromFooter?: boolean }>();
  const gitControl = useRef<HTMLButtonElement>(null);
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
  const windowWidth = useWindowWidth();
  const node = useMemo(() => model?.nodes.find((n) => n.id === selected), [model, selected]);
  const {
    layout,
    setLayout,
    compact,
    isOpen,
    show,
    reset: resetLayout,
  } = useLayout(windowWidth, node && isFile(node) ? node.id : '');
  const inspectorOpen = isOpen('inspector');
  // A narrow layout or a deletion can hide the reader without the user closing it.
  const resumeInspector = useRef(false);
  useLayoutEffect(() => {
    if (inspectorOpen) resumeInspector.current = true;
  }, [inspectorOpen]);
  const inspectorAccess = useMemo(
    () => ({
      open: inspectorOpen,
      show: () => show('inspector', true),
      shortPath: (path: string) => shortPath(path, home),
    }),
    [inspectorOpen, show, home],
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
  const bottom = layout.tool;
  const [edgeId, setEdgeId] = useState('');
  const [sourceLine, setSourceLine] = useState(0);
  const [observation, setObservation] = useState<{
    id: string;
    node: string;
    line: number;
    target?: string;
    syntax?: string;
  }>();
  const [inspectorTab, setInspectorTab] = useState<FileTab>('source');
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
  const showPreferences = onHome || windowWidth >= 740;
  useEffect(() => {
    if (!onHome) setHomePanels(new Set());
  }, [onHome]);
  const shown = (panel: 'explorer' | 'inspector') =>
    onHome ? homePanels.has(panel) : isOpen(panel);
  const showPanel = (panel: 'explorer' | 'inspector', open: boolean) => {
    if (panel === 'inspector') resumeInspector.current = open;
    if (!onHome) return show(panel, open);
    setHomePanels((previous) => {
      const next = new Set(previous);
      if (open) next.add(panel);
      else next.delete(panel);
      return next;
    });
  };
  const dismissInspector = () => {
    // Carry an explicit close back to the wider window. Opening the explorer only
    // borrows this space in split view, so it must not change the preference.
    if (compact && !onHome && layout.inspector)
      setLayout((previous) => ({ ...previous, inspector: false }));
    showPanel('inspector', false);
  };
  const explorerShown = shown('explorer');
  const replacesInspector = compact && !onHome && inspectorOpen;
  const replacesExplorer = compact && !onHome && explorerShown;
  const inspectorPanel = usePresence(!!model?.roots.length && shown('inspector'));
  const explorerPanel = usePresence(!!model?.roots.length && explorerShown);
  const inspectorLimit = inspectorMax(
    windowWidth,
    model?.roots.length && explorerShown
      ? explorerRoom(windowWidth, layout.explorerWidth, compact)
      : 0,
    compact,
  );
  const singlePane = windowWidth < 600;
  const [contextFolderWidth, setContextFolderWidth] = useState(() =>
    Math.min(CONTEXT_FOLDER_WIDTH, layout.inspectorWidth),
  );
  const mainRef = useRef<HTMLElement>(null);
  const mainHeight = useHeight(mainRef);
  const windowHeight = useWindowHeight();
  const leastPane = paneMinHeight(windowHeight <= 550);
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
    reread: (savedPath) => updateModel('refresh', {}, { quiet: true, keepView: true, savedPath }),
    lastReading: () => lastReading.current,
    readingsAsked: () => readingsAsked.current,
    readingOf: (of) => readingOf.current.get(of),
    changed: (path, openedHash) => {
      if (!openedHash || !model || nodeIndex(model).get(path)?.sha256 !== openedHash) {
        setGitLabels((labels) => {
          const projects = new Map(labels.projects);
          for (const [root, files] of projects)
            projects.set(
              root,
              files.filter((file) => file.path !== path),
            );
          return { ...labels, projects };
        });
      }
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
    (
      id: string,
      currentModel = model,
      inherit?: ViewMode,
      {
        fileContext = false,
        keepFolder,
        tab = 'source',
      }: {
        fileContext?: boolean;
        keepFolder?: string;
        tab?: FileTab;
      } = {},
    ) => {
      setEdgeId('');
      setSourceLine(0);
      setInspectorTab(tab);
      setNavigation((previous) => {
        const current = previous.entries[previous.index];
        if (current.selected === id && !fileContext) return previous;
        let next = visit(currentModel, current, id, inherit);
        const view = (fileContext || keepFolder) && viewFor(id, next.views);
        if (view && keepFolder) next = withMode(next, view.path, 'map', keepFolder);
        else if (view) next = withFileContext(next, view.path);
        const entries = [...previous.entries.slice(0, previous.index + 1), next];
        return { entries, index: entries.length - 1 };
      });
    },
    [model],
  );
  const currentMode = activeMode(model, history[historyIndex]);
  function visibleFolderFor(id: string, view = mapView) {
    if (
      !model ||
      !view ||
      viewMode(model, view) !== 'map' ||
      viewFor(id, history[historyIndex].views)?.path !== view.path
    )
      return undefined;
    const folder =
      typeof view.folderMap === 'string'
        ? view.folderMap
        : view.folderMap
          ? viewFolder(model, view)
          : view.selected;
    return id !== folder &&
      within(id, folder) &&
      hasFolderCard(model, folder, mappedItem(folder, id), looseShown())
      ? folder
      : undefined;
  }
  function pick(id: string, inherit = currentMode, fromTree = false) {
    const item = model?.nodes.find((node) => node.id === id);
    if (item?.kind === 'directory') return overview(id, inherit);
    const view = viewFor(id, visit(model, history[historyIndex], id, inherit).views);
    const structure =
      !!model &&
      (!!item?.listRoot || (view ? viewMode(model, view) !== 'map' : inherit === 'context'));
    const fileContext =
      !!model && !!view?.folderMap && !structure && view.selected === id && cardless(model, view);
    const again = id === selected;
    const targetProject = model && projectOf(model.roots, id);
    const switching =
      targetProject && previousProject.current && targetProject.path !== previousProject.current;
    let keepFolder: string | undefined;
    if (
      fromTree &&
      (switching || inspectorOpen || (replacesExplorer && resumeInspector.current)) &&
      !structure &&
      !again &&
      !overlaid &&
      !item?.listRoot
    ) {
      // Inspect the file against the destination project's map, before visit replaces its selection.
      const previous = viewFor(id, history[historyIndex].views);
      if (previous) keepFolder = visibleFolderFor(id, previous);
    }
    // A single file without links has no additional neighbours to reveal.
    if (
      !keepFolder &&
      model &&
      mapView &&
      !structure &&
      !switching &&
      !search &&
      !overlaid &&
      !again &&
      inherit === 'map' &&
      currentMode === 'map' &&
      mapView.selected === dirname(id)
    ) {
      const { items, totals } = folderSums(model, mapView.selected);
      if (items.length === 1 && items[0].id === id && !totals.written && !totals.inbound)
        keepFolder = mapView.selected;
    }
    const compareRelations =
      fromTree &&
      !switching &&
      !again &&
      inspectorTab === 'relations' &&
      (inspectorOpen || (replacesExplorer && resumeInspector.current)) &&
      item &&
      isFile(item) &&
      !item.listRoot &&
      !editing.isOpen(id);
    select(id, model, inherit, {
      fileContext,
      keepFolder,
      tab: compareRelations ? 'relations' : 'source',
    });
    if (
      item &&
      !inspectorOpen &&
      (switching || resumeInspector.current || (!fileContext && (again || structure)))
    )
      show('inspector', true);
  }
  const fileMenu = useCallback((id: string, trigger: HTMLButtonElement, x: number, y: number) => {
    setContextPoint((open) => (open?.trigger === trigger ? undefined : { id, trigger, x, y }));
  }, []);
  const closeFileMenu = useCallback(() => setContextPoint(undefined), []);
  function setViewMode(path: string, mode: ViewMode) {
    if (singlePane && shown('inspector')) showPanel('inspector', false);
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
    const switching =
      path !== activeProject?.path && model?.roots.some((root) => root.path === path);
    if (shown('inspector') && (singlePane || switching)) {
      showPanel('inspector', false);
      // Leave the project overview wide without changing how the next file opens.
      resumeInspector.current = !!switching;
    }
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
  const activeProject = model && projectOf(model.roots, held || selected);
  // A manual close applies to this map. Home can intervene between two projects.
  const previousProject = useRef('');
  useLayoutEffect(() => {
    if (!activeProject) return;
    if (previousProject.current && previousProject.current !== activeProject.path)
      resumeInspector.current = true;
    previousProject.current = activeProject.path;
  }, [activeProject?.path]);
  // On a narrow map the memory card stacks above the project. Reserve room
  // for both groups without overriding a height the user chose for the tool.
  const mapView = shownView(history[historyIndex]);
  const projectMap =
    currentMode === 'map' &&
    layout.bottomHeight === null &&
    !!activeProject &&
    (mapView?.selected === activeProject.path ||
      (typeof mapView?.folderMap === 'string'
        ? mapView.folderMap === activeProject.path
        : mapView?.folderMap && dirname(mapView.selected) === activeProject.path));
  const stackedMap = (shown('inspector') && explorerShown) || windowWidth < 560;
  const reviewingDeletion = projectMap && !!fileNotice && bottom === 'audit';
  // The notice sits above the status bar. Let the Audit panel use its compact
  // heading so that both the missing target and its source line stay visible.
  const compactReview = compact && (bottom === 'audit' || bottom === 'changes');
  const toolMin = reviewingDeletion
    ? stackedMap
      ? 156
      : 124
    : compactReview && !stackedMap
      ? 144
      : singlePane
        ? 184
        : 220;
  // A short split desktop window can show more of both columns side by side.
  const shortReview =
    compact && windowWidth >= 740 && windowHeight < 476 && layout.bottomHeight === null;
  const sideReview =
    shortReview &&
    (currentMode === 'map' || currentMode === 'context') &&
    !!activeProject &&
    compactReview &&
    bottomOpen &&
    !explorerShown &&
    !inspectorOpen;
  // A focused map stacks its cards between two sidebars. Keep four cards
  // visible above the review without shrinking the list below its useful height.
  const stackedReview =
    currentMode === 'map' &&
    layout.bottomHeight === null &&
    !compact &&
    stackedMap &&
    (bottom === 'changes' || bottom === 'audit');
  const mapRoom = stackedMap ? 420 : 284;
  const retainedHeight =
    projectMap && (stackedMap || reviewingDeletion || compactReview)
      ? Math.max(leastPane, Math.min(mapRoom, mainHeight - toolMin))
      : stackedReview
        ? Math.max(leastPane, Math.min(380, mainHeight - 260))
        : leastPane;
  const bottomRoom = mainHeight && !atHome ? mainHeight - retainedHeight : null;
  const memoryBases = useMemo(() => memoryFolders(model?.external), [model?.external]);
  const pathLabel = (path: string) =>
    memoryBases.some((base) => within(path, base))
      ? shownPath(path, activeProject?.path ?? model?.roots[0]?.path ?? home, home, memoryBases)
      : shortPath(path, home);
  const countProject =
    !atHome && model && model.roots.length > 1 ? (activeProject ?? undefined) : undefined;
  // The audit can stay on screen through Home and history navigation. A
  // project filter belongs to the view where the user selected it.
  const auditOwner = atHome ? undefined : activeProject?.path;
  const previousAuditOwner = useRef(auditOwner);
  useLayoutEffect(() => {
    const previous = previousAuditOwner.current;
    previousAuditOwner.current = auditOwner;
    if (bottomOpen && bottom === 'audit' && previous !== auditOwner)
      setAuditProject((scope) =>
        scope === allProjects && previous ? scope : (countProject?.path ?? allProjects),
      );
  }, [auditOwner, bottomOpen, bottom, countProject?.path]);
  const totals = useMemo(
    () => (model ? projectDelta(model, countProject) : undefined),
    [model, countProject],
  );
  const changes = deltaCount(totals);
  const changedDocuments = totals ? deltaCounts(totals).documents : 0;
  const skipped = totals ? notCompared(totals).length > 0 : false;
  const partial = useMemo(() => partialReading(model), [model]);
  const isDirectory = node?.kind === 'directory';
  // A folder only has a few actions. Keep the reader's preferred width for documents.
  const contextFolderSelected = isDirectory && currentMode === 'context';
  const inspectorWidth = singlePane
    ? windowWidth
    : Math.min(contextFolderSelected ? contextFolderWidth : layout.inspectorWidth, inspectorLimit);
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
    let singleRoot: string | undefined;
    for (const item of split?.issues ?? []) {
      const tone = issueInfo(item).tone;
      if (tone === 'info' || !model || !inProject(model, countProject, item.node)) continue;
      if (atHome && model.roots.length > 1) {
        const owner = item.node && projectOf(model.roots, item.node)?.path;
        if (!counts.problem && !counts.warning) singleRoot = owner || undefined;
        else if (owner !== singleRoot) singleRoot = undefined;
      }
      counts[tone]++;
    }
    return {
      singleRoot,
      count: counts.problem + counts.warning,
      tone: (counts.problem ? 'problem' : 'warning') as Tone,
      title: (['problem', 'warning'] as const)
        .filter((tone) => counts[tone])
        .map((tone) => countTone(tone, counts[tone]))
        .join(', '),
    };
  }, [model, split, countProject, atHome, t]);
  // Home still opens the full lists. Only name one project if it accounts for both totals.
  const footerProject = useMemo(() => {
    if (!atHome || !model || model.roots.length < 2) return countProject;
    if (skipped) return;
    const owner = auditCount.count ? auditCount.singleRoot : totals && changedFileRoot(totals);
    const root = owner && model.roots.find((item) => item.path === owner);
    if (root && deltaCount(projectDelta(model, root)) === changes) return root;
  }, [atHome, model, countProject, skipped, auditCount, totals, changes]);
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
  const openDiagnosisRef = useRef<(id: string, folder?: string) => void>(() => {});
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
  const decorations = useMemo<ItemDecorations>(() => {
    const git = new Map<string, GitDecorations>();
    for (const [root, files] of gitLabels.projects) {
      const gitFiles = new Map<string, GitFileStatus>();
      // Pending Git deletions are annotations only. Both lists use the same
      // parent, even when an entire folder vanished or a broken link kept a node.
      const byFolder = new Map<string, string[]>();
      for (const file of files) {
        if (file.status === 'deleted') {
          const present = nodeMap.get(file.path);
          if (
            filterActive(classFilter) ||
            (present && isFile(present) && !outsideInventory.has(present.status))
          )
            continue;
          const parent = dirname(file.path);
          const folder = nodeMap.get(parent);
          const key = folder?.kind === 'directory' && folder.roots.includes(root) ? parent : root;
          const removed = byFolder.get(key);
          if (removed) removed.push(file.path);
          else byFolder.set(key, [file.path]);
          continue;
        }
        const label = file.partial
          ? t('Partially staged')
          : file.staged
            ? t('Staged')
            : file.status === 'added'
              ? t('Added file')
              : t('Modified');
        gitFiles.set(file.path, {
          label,
          description:
            file.staged && !file.partial
              ? t(
                  'Staged means Git has set this change aside. Leave the file unchecked to keep it for another commit.',
                )
              : t('Status at the last Git review'),
        });
      }
      git.set(root, { files: gitFiles, deletions: byFolder });
    }
    return {
      git,
      unsaved: new Set(editing.pending.map((draft) => draft.path)),
      savedFiles: editing.savedFiles,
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
      badge: (item, folder) => {
        const items = observations.get(item.id);
        return items && showsMarker(items) ? (
          <ObservationBadge
            items={items}
            onOpen={() => openDiagnosisRef.current(item.id, folder)}
          />
        ) : null;
      },
      include: filterActive(classFilter)
        ? (item) =>
            isCountedFile(item) &&
            (!classFilter.only || classOf(item) === classFilter.only) &&
            (!classFilter.observed || showsMarker(observations.get(item.id) ?? []))
        : undefined,
    };
  }, [
    observations,
    inside,
    classFilter,
    editing.pending,
    editing.savedFiles,
    gitLabels,
    nodeMap,
    t,
  ]);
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
  const conventions =
    sessionShown === undefined && inspectorTab === 'relations'
      ? conventionsText(model, selected)
      : undefined;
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
    // A stacked heading shares the same width between the filename and its metadata.
    const text =
      name.querySelector('.inspector-title')?.getBoundingClientRect().width ?? name.scrollWidth;
    const needed = head?.hasAttribute('data-stack') ? Math.max(text, facts) : text + facts;
    setCountShort(needed + full.offsetWidth > room + 0.5);
  }, [head]);
  useLayoutEffect(fitCount, [fitCount, selected, observations, inspectorWidth, content, copied]);
  useEffect(() => {
    if (!head) return;
    const observer = new ResizeObserver(() => fitCount());
    observer.observe(head);
    const identity = head.querySelector('.inspector-head-id');
    if (identity) observer.observe(identity);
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
        // Closing the inline list on pointerdown would move the text under the pointer.
        contentRef.current?.contains(target) ||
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
  const displayedLines = useMemo(
    () => (content && !content.truncated ? documentLines(content.text).length : undefined),
    [content],
  );
  function fileFacts(file: FileNode) {
    const kind = file.kind !== 'file' ? kinds[file.kind] : '';
    const count =
      editingFile && editing.cursor
        ? editing.cursor.lines
        : content?.path === file.path && displayedLines !== undefined
          ? displayedLines
          : file.lines;
    const lines = count != null ? i18nPlural(count, '{count} line', '{count} lines') : '';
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
    const stacked = compact && inspectorWidth < 520;
    const withClass = inspectorWidth >= 430 || stacked;
    const withLines = inspectorWidth >= 520 || stacked;
    const parts = [
      withClass &&
        kind &&
        (file.kind === 'memory' &&
        file.listRoot &&
        memoryBases.includes(file.listRoot) &&
        !editingFile ? (
          <MemoryFilePath key={file.path} file={file} project={activeProject?.name} />
        ) : (
          <span className={`type-label ${file.kind}`}>{kind}</span>
        )),
      withLines && lines && <span className="file-lines">{lines}</span>,
      status && <span className="file-status">{status}</span>,
      read && <span className="inspector-read tone-warning">{read}</span>,
      preview && <span className="inspector-read">{preview}</span>,
    ].filter(Boolean);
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
      if (
        dialog ||
        deleting ||
        committing ||
        showReceipt ||
        editing.dialogs.permission ||
        editing.dialogs.question
      )
        return;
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
    { quiet = false, keepView = false, deleted = '', savedPath = '' } = {},
  ) {
    setBusy(true);
    if (!quiet) setError('');
    const noteVersionAtRequest = savedNoteVersion.current;
    const started = performance.now();
    const traced = keepView && trace ? { start: trace.nodes[0], end: trace.nodes.at(-1)! } : null;
    const reading = ['open', 'close', 'refresh', 'reorder', 'edit/delete'].includes(operation)
      ? ++readingsAsked.current
      : undefined;
    try {
      const next = await loadModel(operation, body);
      if (reading) readingOf.current.set(next, reading);
      if (reading)
        requestAnimationFrame(() =>
          requestAnimationFrame(() => (lastReading.current = performance.now() - started)),
        );
      // A late workspace snapshot must never erase a save acknowledged after the request began.
      for (const [id, saved] of confirmedNotes.current)
        if (saved.version > noteVersionAtRequest) next.notes[id] = saved.value;
      // Only Git can say whether removing the file left a pending deletion.
      const changedRoot = model && (savedPath || deleted) && editRoot(model, savedPath || deleted);
      setGitLabels((labels) => {
        const projects = new Map<string, GitChanges['files']>();
        if (
          !model ||
          operation === 'workspace' ||
          (operation === 'refresh' && !savedPath && !deleted)
        )
          return { projects };
        const before = nodeIndex(model);
        const after = nodeIndex(next);
        for (const [root, files] of labels.projects) {
          if (!next.gitRoots?.includes(root)) continue;
          projects.set(
            root,
            files.filter(({ path, status }) => {
              if (path === savedPath || path === deleted) return false;
              const node = after.get(path);
              if (status === 'deleted') return !node || outsideInventory.has(node.status);
              const hash = before.get(path)?.sha256;
              return !!hash && hash === node?.sha256;
            }),
          );
        }
        const checked = labels.checked && projects.has(labels.checked) ? labels.checked : undefined;
        return { projects, checked, refresh: !!checked && checked === changedRoot };
      });
      setModel(next);
      // The shortcut points at a line in this scan. Reviewing a tool keeps it,
      // while a new scan can change the line or restore the deleted file.
      if (reading) setFileNotice(undefined);
      // A tree action can remove a sibling without disturbing the open editor.
      // A different project still needs its own view for the Git and Audit actions.
      const retainFile =
        deleted &&
        selected !== deleted &&
        changedRoot === activeProject?.path &&
        next.nodes.some(
          (item) => item.id === selected && isFile(item) && !outsideInventory.has(item.status),
        );
      if (deleted && !retainFile) {
        if (deleted !== selected) select(deleted, model);
        setHighlight('');
        setFilterView('');
        setSearch('');
        setInspectorTab('source');
        setObservation(undefined);
        setFrozen(undefined);
        show('inspector', false);
      }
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
        const text =
          choice.id !== deleted && next.nodes.some((n) => n.id === choice.id && isFile(n))
            ? fieldText(next, choice.id)
            : '';
        chosen.current[which] = text ? { text, id: choice.id } : undefined;
        return { from: choice.text, text };
      };
      const keep = (change?: { from: string; text: string }) => (previous: string) => {
        if (!previous) return '';
        if (change && previous === change.from) return change.text;
        if (deleted && model) {
          // A broken link can keep the deleted path in the new graph as a missing target.
          const original = resolveTracePath(model, previous, home);
          if (original.kind === 'found' && original.id === deleted) return '';
        }
        return resolveTracePath(next, previous, home).kind === 'missing' ? '' : previous;
      };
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
        const exists = (id: string) => id !== deleted && next.nodes.some((n) => n.id === id);
        const valid = (entry: Visit) =>
          !entry.selected || (exists(entry.selected) && !ownerLeft(entry.selected));
        // Inspecting a file in Context does not move the session to the file's parent.
        const afterDeletion = (view: ScopeView) =>
          view.mode === 'context'
            ? contextFolder(next, view)
            : typeof view.folderMap === 'string' && exists(view.folderMap)
              ? view.folderMap
              : exists(dirname(deleted))
                ? dirname(deleted)
                : view.path;
        const remaining = (entry: Visit) => ({
          ...entry,
          views: entry.views
            .filter(
              (view) =>
                next.roots.some((root) => within(view.path, root.path)) && !ownerLeft(view.path),
            )
            .map((view) =>
              view.selected === deleted ? { ...view, selected: afterDeletion(view) } : view,
            ),
        });
        const current = previous.entries[previous.index];
        const active = shownView(current);
        const opened = (path: string) => next.roots.some((root) => within(path, root.path));
        let replacement = '';
        if (current.selected && ownerLeft(current.selected))
          replacement =
            remaining(current).views.find((view) => exists(view.selected))?.selected ?? '';
        else if (deleted && current.selected === deleted && active?.mode === 'context')
          replacement = afterDeletion(active);
        else if (
          deleted &&
          current.selected === deleted &&
          activeMode(model, current) === 'map' &&
          active &&
          exists(active.path)
        ) {
          const parent = typeof active.folderMap === 'string' ? active.folderMap : dirname(deleted);
          // Follow a run of sibling files back to the folder map it started on.
          let fromParent = false;
          for (let i = previous.index - 1; i >= 0; i--) {
            const view = shownView(previous.entries[i]);
            if (!view || view.path !== active.path) break;
            if (view.selected === parent) {
              fromParent = true;
              break;
            }
            if (dirname(view.selected) !== parent || view.mode !== 'map') break;
            if (view.folderMap) {
              fromParent = view.folderMap === true || view.folderMap === parent;
              break;
            }
          }
          replacement =
            (active?.folderMap || fromParent) && opened(parent) && exists(parent)
              ? parent
              : active.path;
        } else if (!valid(current)) {
          let folder = dirname(current.selected);
          while (folder && opened(folder) && !exists(folder)) folder = dirname(folder);
          replacement =
            folder && opened(folder) && exists(folder)
              ? folder
              : (current.held &&
                  remaining(current).views.find(
                    (view) => view.path === current.held && exists(view.selected),
                  )?.selected) ||
                remaining(current).views.find((view) => exists(view.selected))?.selected ||
                '';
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
  const gitProject =
    activeProject && model?.gitRoots?.includes(activeProject.path) ? activeProject : undefined;
  // Keep earlier labels in the tree, but only check the project the user enters.
  const statusRoot = !atHome && gitProject ? gitProject.path : undefined;
  const entering = gitLabels.checked !== statusRoot;
  const needsStatus = !committing && (entering || !!gitLabels.refresh);
  useEffect(() => {
    if (!needsStatus) return;
    if (entering)
      setGitLabels((labels) => (labels.checked ? { projects: labels.projects } : labels));
    if (!statusRoot) return;
    let current = true;
    api<Pick<GitChanges, 'files'>>('git/status', { root: statusRoot }).then(
      ({ files }) => {
        if (current) setGitLabels((labels) => withGitStatus(labels, statusRoot, files));
      },
      // A failed recheck must not leave an old staging state on the newly active project.
      () => {
        if (current && entering) setGitLabels((labels) => withGitStatus(labels, statusRoot));
      },
    );
    return () => {
      current = false;
    };
  }, [statusRoot, needsStatus, entering, model?.nodes]);
  const receipts = model?.gitReceipts;
  const lastCommit = gitProject && receipts?.[gitProject.path];
  const comparisonCommit = useMemo(() => {
    if (!atHome || !totals || !receipts) return lastCommit;
    const root = changedFileRoot(totals);
    return root && model?.gitRoots?.includes(root) ? receipts[root] : undefined;
  }, [atHome, totals, receipts, lastCommit, model]);
  const allFilesCommitted = useMemo(() => {
    if (!model || !totals || !comparisonCommit || skipped) return false;
    const { recorded, documents, completeList } = committedFiles(model, totals, comparisonCommit);
    return completeList && documents > 0 && recorded.size === documents;
  }, [model, totals, comparisonCommit, skipped]);
  const gitUnavailable =
    activeProject &&
    (model?.stats.probe?.ancestors.some(
      (entry) => entry.root === activeProject.path && entry.repository,
    )
      ? t('Git unavailable in {project}', { project: activeProject.name })
      : t('No Git repository found for {project}', { project: activeProject.name }));
  const reviewingBrokenLine =
    bottomOpen &&
    (bottom === 'audit' || bottom === 'changes') &&
    inspectorOpen &&
    inspectorTab === 'source' &&
    !!fileNotice?.broken?.line &&
    fileNotice.broken.node === selected &&
    fileNotice.broken.line === highlightedLine;
  useEffect(() => {
    if (pausedCommit && pausedCommit.root !== activeProject?.path) setPausedCommit(undefined);
    if (
      fileNotice &&
      (committing ||
        reviewingBrokenLine ||
        fileNotice.project !== activeProject?.path ||
        (node &&
          isFile(node) &&
          fileNotice.broken?.node !== node.id &&
          fileNotice.retained !== node.id))
    ) {
      setFileNotice(undefined);
    }
    if (showReceipt && showReceipt.path !== activeProject?.path) setShowReceipt(undefined);
  }, [
    committing,
    reviewingBrokenLine,
    fileNotice,
    pausedCommit,
    activeProject?.path,
    showReceipt,
    node,
  ]);
  function fileActions(node: FileNode, fromTree = false): MenuAction[] {
    const owner = model && !node.listRoot && projectOf(model.roots, node.path);
    const gitRoot = owner && model?.gitRoots?.includes(owner.path) ? owner : undefined;
    const limits = fromTree && editLimits();
    return [
      ...(limits && !notEditable(node, limits)
        ? [
            {
              label: t('Edit'),
              disabled: busy,
              onSelect: () => {
                if (compact) setBottomOpen(false);
                select(node.id, model, currentMode, { keepFolder: visibleFolderFor(node.id) });
                show('inspector', true);
                if (!editing.isOpen(node.path)) void editing.start(node.path);
              },
            },
          ]
        : []),
      {
        label: t('Copy path'),
        detail: pathLabel(node.path),
        title: t('Copy absolute path: {path}', { path: node.path }),
        onSelect: () =>
          void navigator.clipboard
            .writeText(node.path)
            .then(() => setCopied(true))
            .catch(() => setCopyFailed(true)),
      },
      {
        label: t('Trace from here'),
        hint: 'A',
        title: t('Use this file as source A of the Trace'),
        onSelect: () => {
          fillField('start', node.id);
          setStartProblem(undefined);
          setTrace(null);
          openTool('trace');
        },
      },
      {
        label: t('Trace to here'),
        hint: 'B',
        title: t('Use this file as target B of the Trace'),
        onSelect: () => {
          fillField('end', node.id);
          setEndProblem(undefined);
          setTrace(null);
          openTool('trace');
        },
      },
      ...(gitRoot
        ? [
            {
              label: t('Git commit…'),
              disabled: busy,
              onSelect: () => {
                if (gitRoot.path !== activeProject?.path) overview(gitRoot.path);
                setCommitting(gitRoot);
              },
            },
          ]
        : []),
      ...(model && canDelete(node)
        ? [
            {
              label: t('Delete file…'),
              tone: 'problem' as const,
              separator: true,
              disabled: busy || noteSaves[node.path]?.pending,
              onSelect: () => {
                if (editRoot(model, node.path)) setDeleting(node);
              },
            },
          ]
        : []),
      ...(fromTree ? [] : fileFacts(node).menu).map((fact, index) => ({
        ...fact,
        info: true,
        separator: index === 0,
        onSelect: () => {},
      })),
    ];
  }
  function treeMenu() {
    if (!model || !contextPoint || !explorerShown) return null;
    const { id, trigger, x, y } = contextPoint;
    const file = nodeIndex(model).get(id);
    if (!file || !isFile(file)) return null;
    const top = Math.max(6, Math.min(innerHeight - 248, y));
    return (
      <ActionMenu
        id="tree-file-menu"
        label={t('File actions for {name}', { name: file.name })}
        actions={fileActions(file, true)}
        trigger={trigger}
        onDismiss={closeFileMenu}
        place={{
          position: 'fixed',
          top,
          left: Math.max(6, Math.min(innerWidth - 320, x)),
          maxHeight: innerHeight - top - 8,
        }}
      />
    );
  }
  async function deleteFile(file: FileNode, baseSha256: string, permit?: string) {
    const { path, name } = file;
    let next: Model | undefined;
    let confirmed = true;
    try {
      next = await updateModel(
        'edit/delete',
        { path, baseSha256, permit },
        { quiet: true, deleted: path },
      );
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status < 500 &&
        e.code !== 'unconfirmed' &&
        e.code !== 'deleted-scan-failed'
      )
        throw e;
      confirmed = e instanceof ApiError && e.code === 'deleted-scan-failed';
      try {
        next = await updateModel('refresh', {}, { quiet: true, deleted: path });
      } catch {
        setError(
          confirmed
            ? t('The file was deleted. Rescan to update the view.')
            : t('Deletion unconfirmed. Rescan before trying again.'),
        );
      }
      if (!confirmed) {
        setError(t('Deletion unconfirmed. Rescan before trying again.'));
        setDeleting(undefined);
        return;
      }
    }
    const owner = file.listRoot ? activeProject : model && projectOf(model.roots, path);
    const review = !!owner && !file.listRoot && !!model?.gitRoots?.includes(owner.path);
    if (owner && review) editing.rememberChange(path, owner.path, baseSha256, null);
    editing.discard(path);
    setDrafts(({ [path]: _, ...rest }) => rest);
    setNoteSaves(({ [path]: _, ...rest }) => rest);
    setDeleting(undefined);
    if (next?.deletion?.durable === false)
      setError(t('File deleted, but the disk could not confirm the change.'));
    const sources = new Set(
      model?.edges.filter((edge) => edge.target === path).map((edge) => edge.origin),
    );
    const broken = next?.issues.find(
      (issue) =>
        issue.code === 'broken' &&
        issue.node &&
        sources.has(issue.node) &&
        observationEdge(next, issue)?.target === path,
    );
    setFileNotice({
      deleted: name,
      retained: selected !== path ? selected : undefined,
      parent: !file.listRoot && currentMode === 'map' ? dirname(path) : undefined,
      broken,
      project: owner?.path,
      review,
    });
  }
  const [removedNotice, setRemovedNotice] = useState<{
    path: string;
    name: string;
    before?: string;
    view?: ScopeView;
    linkedFile?: string;
    inspector: boolean;
    edits: ReturnType<typeof editing.gitSuggestions>;
  }>();
  function removeProject(path: string) {
    const name = model?.roots.find((root) => root.path === path)?.name ?? path.split('/').at(-1)!;
    void editing
      .confirmLeaving([path], 'remove')
      .then(async (yes) => {
        if (!yes) return;
        const index = model?.roots.findIndex((root) => root.path === path) ?? -1;
        const before = index < 0 ? undefined : model?.roots[index + 1]?.path;
        const { views, held, selected } = onScreen.current;
        const view = views.find((item) => item.path === path);
        const linkedFile = held === path ? selected : undefined;
        const edits = editing.gitSuggestions(path);
        await updateModel('close', { path });
        setRemovedNotice({ path, name, before, view, linkedFile, inspector: inspectorOpen, edits });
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
  async function openCase(path: string, replace = false, reopen?: typeof removedNotice) {
    const leaving = replace
      ? (model?.roots ?? []).map((root) => root.path).filter((root) => root !== path)
      : [];
    if (leaving.length && !(await editing.confirmLeaving(leaving, 'switch'))) return;
    const from = onScreen.current;
    const next = await updateModel('open', { path, replace, before: reopen?.before });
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
    if (reopen && next.gitRoots?.includes(path)) editing.restoreSuggestions(path, reopen.edits);
    if (!root || (!replace && onScreen.current.selected !== from.selected)) return;
    if (!reopen?.view || root.path !== path) {
      select(root.path, next);
      return;
    }
    // Restore only this project's view. Other projects may have been navigated since Close.
    const view = reopen.view;
    const nodes = nodeIndex(next);
    const item = nodes.get(view.selected);
    const restored =
      item && !isUnresolved(item) && projectOf(next.roots, item.path)?.path === path
        ? view
        : { path, selected: path, mode: view.mode };
    const linked = reopen.linkedFile && nodes.get(reopen.linkedFile);
    const external =
      linked &&
      linked.listRoot &&
      next.external?.some((base) => base.path === linked.listRoot && base.linkedTo.includes(path))
        ? linked.id
        : undefined;
    setNavigation((previous) => {
      const current = previous.entries[previous.index];
      const entries = previous.entries.slice(0, previous.index + 1);
      const views = [...current.views.filter((item) => item.path !== path), restored];
      const back = visit(next, { selected: restored.selected, views }, restored.selected);
      entries.push(external ? visit(next, back, external) : back);
      return { entries, index: entries.length - 1 };
    });
    setInspectorTab('source');
    show(
      'inspector',
      reopen.inspector && !!(external || (item && isFile(item) && restored === view)),
    );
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
      setLayout((previous) => ({ ...previous, tool: 'trace', bottom: true }));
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
          .querySelector<HTMLButtonElement>(`.dock-tools button[data-tool="${bottom}"]`)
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
  function openDiagnosis(id: string, folder?: string) {
    if (nodeMap.get(id)?.kind === 'directory') overview(id);
    else select(id, model, undefined, { keepFolder: folder });
    setObservationsHidden(false);
    setObservationsFor(id);
    setInspectorTab('source');
    show('inspector', true);
  }
  openDiagnosisRef.current = openDiagnosis;
  function openObservation(issue: Issue, keepMap = false) {
    if (!model || !issue.node) return;
    select(issue.node, model, undefined, {
      keepFolder: keepMap ? visibleFolderFor(issue.node) : undefined,
    });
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
  const compactMap = compact && currentMode === 'map';
  const reviewReplacesPanel = compactMap || (shortReview && currentMode === 'context');
  function openTool(value: Tool) {
    if (reviewReplacesPanel && (value === 'audit' || value === 'changes')) {
      if (inspectorOpen) show('inspector', false);
      if (explorerShown) showPanel('explorer', false);
    } else if (singlePane && shown('inspector')) showPanel('inspector', false);
    setLayout((previous) => ({ ...previous, tool: value, bottom: true }));
  }
  // Give the reader the space back when a link in the tool opens a file.
  useLayoutEffect(() => {
    if (
      reviewReplacesPanel &&
      inspectorOpen &&
      bottomOpen &&
      (bottom === 'audit' || bottom === 'changes')
    )
      setLayout((previous) => ({ ...previous, bottom: false }));
  }, [reviewReplacesPanel, inspectorOpen, bottomOpen, bottom, setLayout]);
  async function adoptReference(root?: string) {
    setBusy(true);
    setError('');
    try {
      const next = await loadModel('reference', root === undefined ? {} : { root });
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
    const { on: grants, pending: total } = editingStatus(editing, model);
    const local =
      activeProject && model
        ? grants.filter(
            (base) =>
              base.path === activeProject.path ||
              model.external?.some(
                (item) => item.path === base.path && item.linkedTo.includes(activeProject.path),
              ),
          )
        : grants;
    const at = editing.cursor ? cursorText(editing.cursor, t) : '';
    const atEnd =
      editing.cursor && editing.cursor.lines > 0 && editing.cursor.line > editing.cursor.lines;
    const cursor = at ? (
      <span
        key="cursor"
        className="status-cursor"
        {...statusSlot('cursor')}
        title={
          atEnd
            ? t('Cursor at end of file · {position}', { position: at })
            : compact
              ? at
              : undefined
        }
      >
        {atEnd && <TextCursor size={13} aria-hidden="true" />}
        {atEnd
          ? compact
            ? t('End of file')
            : cursorText(editing.cursor!, t, true)
          : compact
            ? t('L{line}, C{column}', {
                line: String(editing.cursor!.line),
                column: String(editing.cursor!.column),
              })
            : at}
      </span>
    ) : null;
    // A count next to a single editing permission must belong to that location.
    const roots = [...new Set(editing.pending.map((draft) => draft.root))];
    const separate =
      total > 0 && (roots.length > 1 || local.length !== 1 || local[0].path !== roots[0]);
    const on = separate ? grants : local;
    const pending = separate ? 0 : total;
    const count = total ? i18nPlural(total, '{count} unsaved', '{count} unsaved') : '';
    const unsaved = pending ? count : '';
    let notice = count;
    if (separate && (grants.length || roots.length > 1)) {
      const place =
        roots.length === 1
          ? placeName(model, roots[0])
          : roots.every((path) => model?.roots.some((root) => root.path === path))
            ? i18nPlural(roots.length, '{count} project', '{count} projects')
            : i18nPlural(roots.length, '{count} folder', '{count} folders');
      notice = t('{unsaved} in {place}', { unsaved: count, place });
    }
    const standalone = separate ? (
      <button
        key="unsaved"
        className="status-link status-unsaved"
        {...statusSlot('unsaved')}
        onClick={editing.showList}
        title={notice}
      >
        <span>{notice}</span>
      </button>
    ) : null;
    if (!on.length) return [cursor, standalone];
    const named =
      on.length === 1 &&
      (!compact || !pending || !!model?.gitRoots?.length || (model?.roots.length ?? 0) > 1);
    const bases = on.some((item) => !model?.roots.some((root) => root.path === item.path));
    const label = [
      compact && !named && !(onHome && on.length > 1 && !pending && windowWidth >= 700)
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
        {windowWidth >= 540 && windowWidth < 960 && pending ? (
          <>
            <span className="visually-hidden">{t('Editing on')} </span>
            <span className="status-editing-name">{on[0].name}</span>
          </>
        ) : (
          rich('Editing on: {project}', {
            project: <span className="status-editing-name">{on[0].name}</span>,
          })
        )}
        {unsaved && ` · ${unsaved}`}
      </>
    ) : undefined;
    const explained = bases
      ? t('Editing is on: the editor saves to the files of these folders')
      : t('Editing is on: the editor saves to the files of these projects');
    const actions = [
      ...on.map((root) => ({
        label: t('Turn off editing in {project}', { project: root.name }),
        onSelect: () => void editing.disable(root.path),
      })),
      ...(pending
        ? [
            {
              label: i18nPlural(pending, '{count} unsaved document', '{count} unsaved documents'),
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
          above
          className="status-editing"
          actions={actions}
        />
      </span>,
      standalone,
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
  type Crumb = Pick<FileNode, 'id' | 'path' | 'name'>;
  const crumbParts = useMemo<Crumb[]>(() => {
    if (!crumbNode || !model) return [];
    const memory =
      crumbNode.listRoot &&
      model.external?.find(
        (base) =>
          base.role === 'memory' &&
          base.path === crumbNode.listRoot &&
          base.harness.includes('claude-code'),
      );
    if (memory) {
      const project =
        memory.linkedTo.find((path) => path === activeProject?.path) ??
        (memory.linkedTo.length === 1 ? memory.linkedTo[0] : undefined);
      const root = project && model.nodes.find((part) => part.id === project);
      if (root)
        return [
          root,
          { id: memory.path, name: t('Claude Code memory'), path: memory.path },
          crumbNode,
        ];
    }
    return model.nodes
      .filter(
        (part) =>
          (part.kind === 'directory' && within(crumbNode.path, part.path)) ||
          part.id === crumbNode.id,
      )
      .sort((a, b) => a.path.length - b.path.length);
  }, [model, crumbNode, activeProject, t]);
  const visitCrumb = (part: Crumb) => {
    if (part.id === crumbNode?.listRoot) {
      overview(crumbParts[0].id, 'map');
      show('inspector', false);
    } else pick(part.id);
  };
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
      (getComputedStyle(nav).order === '1'
        ? nav.clientWidth
        : header.clientWidth -
          parseFloat(style.paddingLeft) -
          parseFloat(style.paddingRight) -
          others -
          gap) -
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
    const segment = (part: Crumb, bold = false) => 13 + 2 + 12 + text(part.name, bold);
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
  const deletedParent =
    fileNotice?.parent &&
    fileNotice.parent !== selected &&
    fileNotice.parent !== activeProject?.path
      ? nodeMap.get(fileNotice.parent)
      : undefined;
  const deletionNotice = fileNotice && (
    <div ref={deletionBar} className="change-notice removed-notice action-notice" role="status">
      <span>
        {deletedParent?.kind === 'directory' && (
          <>
            <button
              className="text-button deleted-parent"
              title={deletedParent.path}
              aria-label={t('Open folder {name}', { name: deletedParent.name })}
              onClick={() => overview(deletedParent.path, 'map')}
            >
              {deletedParent.name}
            </button>
            {' / '}
          </>
        )}
        {t('{name} deleted', { name: fileNotice.deleted })}
      </span>
      {fileNotice.broken?.node && fileNotice.broken.line && (
        <button
          className="open-broken"
          title={fileNotice.broken.node}
          onClick={() => {
            openObservation(fileNotice.broken!, true);
          }}
        >
          {t('Open {name} at line {line}', {
            name: fileNotice.broken.node.split('/').at(-1)!,
            line: fileNotice.broken.line,
          })}
        </button>
      )}
      {model && fileNotice.broken && (
        <EditLinkButton
          issue={fileNotice.broken}
          model={model}
          project={fileNotice.project}
          editing={editing}
          disabled={busy}
          onOpen={() => openObservation(fileNotice.broken!, true)}
        />
      )}
      {gitProject && fileNotice.review && gitProject.path === fileNotice.project && (
        <button
          disabled={busy}
          onClick={() => {
            gitControl.current?.focus({ preventScroll: true });
            setCommitting(gitProject);
          }}
          title={t('Review Git changes')}
          aria-label={t('Review Git changes')}
        >
          {windowWidth < 470 ? 'Git' : t('Review Git changes')}
        </button>
      )}
      <button
        className="icon-button"
        aria-label={t('Dismiss notice')}
        onClick={() => {
          setFileNotice(undefined);
        }}
      >
        <X size={12} />
      </button>
    </div>
  );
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
                aria-description={replacesInspector ? t('Hides the inspector') : undefined}
                data-action-hint={
                  replacesInspector
                    ? t('Show explorer and hide inspector · Ctrl+B')
                    : explorerShown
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
              data-action-hint={t('Back (Alt+←)')}
              disabled={historyIndex <= 0}
              onClick={() => travel(-1)}
            >
              <ArrowLeft size={16} />
            </button>
            <button
              className="icon-button"
              aria-label={t('Forward', { context: 'selection' })}
              data-action-hint={t('Forward (Alt+→)')}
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
              data-action-hint={crumbNode ? t('Home') : undefined}
              aria-current={atHome ? 'page' : undefined}
              onClick={goHome}
            >
              {crumbNode ? <Home size={16} /> : <strong>{t('Home')}</strong>}
            </button>
            {crumbNode && (
              <div className="breadcrumb-segments">
                {(() => {
                  const parts = crumbParts;
                  const filename = crumbNode.name;
                  const extension =
                    crumbNode.kind !== 'directory' && filename.match(/\.[a-z0-9]{1,6}$/i)?.[0];
                  const segment = (part: Crumb) => (
                    <span className="breadcrumb-segments" key={part.id}>
                      <ChevronRight size={13} />
                      <button
                        className={
                          part.path === crumbNode.root ||
                          (crumbNode.listRoot && part === parts[0] && part !== crumbNode)
                            ? 'breadcrumb-root'
                            : undefined
                        }
                        title={part.path}
                        aria-label={part.name}
                        aria-current={part.id === crumbNode.id ? 'location' : undefined}
                        onClick={() => visitCrumb(part)}
                      >
                        {part === crumbNode && extension && filename.length > extension.length ? (
                          <span className="crumb-file" aria-hidden="true">
                            <span>{filename.slice(0, -extension.length)}</span>
                            {extension}
                          </span>
                        ) : (
                          part.name
                        )}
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
                          title: part.path,
                          onSelect: () => visitCrumb(part),
                        }))}
                      />
                    </span>,
                    ...parts.slice(1 + hidden.length).map(segment),
                  ];
                })()}
              </div>
            )}
          </nav>
          {replacesExplorer && crumbNode && isFile(crumbNode) && (
            <button
              className="text-button crumb-inspect"
              aria-label={t('Open {name} in the inspector', { name: crumbNode.name })}
              aria-description={t('Hides the explorer')}
              data-action-hint={t('Open {name} in the inspector', { name: crumbNode.name })}
              onClick={() => {
                crumbsRef.current
                  ?.querySelector<HTMLButtonElement>('[aria-current="location"]')
                  ?.focus({ preventScroll: true });
                showPanel('inspector', true);
              }}
            >
              <PanelRight size={14} aria-hidden />
            </button>
          )}
          <div id="top-view-mode" className="top-view-mode" />
          <span className="bar-space" />
          {showPreferences && (
            <button
              className="icon-button home-theme"
              data-action-hint={themeAction}
              aria-label={themeAction}
              onClick={toggleTheme}
            >
              <ThemeIcon size={15} aria-hidden />
            </button>
          )}
          {showPreferences && (
            <button
              className="icon-button home-language"
              lang={LANGUAGES[otherLanguage].tag}
              data-action-hint={
                otherLanguage === 'pt' ? t('Switch to Portuguese') : t('Switch to English')
              }
              aria-label={languageAction(otherLanguage)}
              onClick={() => setLanguage(otherLanguage)}
            >
              <Languages size={15} />
            </button>
          )}
          {!!model?.roots.length && (
            <button
              ref={summaryButton}
              className={`icon-button summary-button${summaryBox ? ' active' : ''}`}
              data-tour="status"
              aria-label={t('Summary')}
              data-action-hint={t('Summary')}
              aria-haspopup="dialog"
              aria-expanded={summaryBox}
              aria-controls={summaryBox ? 'summary-popover' : undefined}
              onClick={() => (summaryBox ? closeSummaryBox(false) : openSummary())}
            >
              <ClipboardList size={16} aria-hidden="true" />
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
            data-action-hint={t('Rescan projects')}
            aria-description={t('Reads the files on disk again')}
            disabled={busy || !model?.roots.length}
            onClick={reread}
          >
            <RefreshCw className={busy ? 'spin' : ''} size={16} />
          </button>
          <MenuButton
            id="projects-menu"
            label={t('Projects')}
            icon={FolderOpen}
            hideLabel
            actions={[
              {
                label: t('Open project'),
                shortcut: 'Ctrl+O',
                disabled: !home || busy || !model?.savedCases.length,
                onSelect: () => setDialog('open'),
              },
              {
                label: t('Add folder'),
                disabled: !home || busy,
                onSelect: () => setDialog('add'),
              },
              {
                label: t('New architecture'),
                disabled: !home || busy,
                onSelect: () => setDialog('create'),
              },
              ...(model && model.roots.length > 1
                ? model.roots.map((project, index) => ({
                    key: project.path,
                    label: project.name,
                    detail: model.roots.some(
                      (other) => other.path !== project.path && other.name === project.name,
                    )
                      ? project.path
                      : undefined,
                    title: project.path,
                    separator: index === 0,
                    hint: project.path === activeProject?.path ? t('Current project') : undefined,
                    disabled: busy,
                    onSelect: () => overview(project.path),
                  }))
                : []),
            ]}
          />
          <MenuButton
            id="more-menu"
            label={t('More')}
            icon={MoreHorizontal}
            hideLabel
            tour="more"
            actions={[
              ...(model?.roots.length
                ? [
                    {
                      label: shown('inspector') ? t('Hide inspector') : t('Show inspector'),
                      description: replacesExplorer ? t('Hides the explorer') : undefined,
                      onSelect: () =>
                        shown('inspector') ? dismissInspector() : showPanel('inspector', true),
                    },
                    {
                      label: explorerShown ? t('Hide explorer') : t('Show explorer'),
                      description: replacesInspector ? t('Hides the inspector') : undefined,
                      shortcut: 'Ctrl+B',
                      onSelect: () => showPanel('explorer', !explorerShown),
                    },
                    !explorerShown && !shown('inspector') && !bottomOpen
                      ? { label: t('Show panels'), onSelect: showPanels }
                      : {
                          label: t('Hide panels'),
                          onSelect: hidePanels,
                        },
                    {
                      label: t('Reset layout'),
                      onSelect: () => {
                        resumeInspector.current = false;
                        resetLayout();
                      },
                    },
                  ]
                : []),
              {
                label: themeAction,
                onSelect: toggleTheme,
              },
              {
                label: LANGUAGES[otherLanguage].name,
                lang: LANGUAGES[otherLanguage].tag,
                title:
                  otherLanguage === 'pt'
                    ? t('Show the interface in Portuguese')
                    : t('Show the interface in English'),
                onSelect: () => setLanguage(otherLanguage),
              },
              {
                label: t('Quick tour'),
                disabled: !viewShown,
                title: viewShown ? undefined : t('Available with a project on screen'),
                onSelect: tour.start,
              },
              { label: t('Help'), onSelect: () => setDialog('help') },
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
                  onClick={() =>
                    void openCase(removedNotice.path, false, removedNotice).catch(() => {})
                  }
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
                inspect={!inspectorOpen && !atHome ? () => show('inspector', true) : undefined}
                select={(id) => {
                  if (
                    bottomOpen &&
                    bottom !== 'trace' &&
                    (compact ||
                      (activeProject && projectOf(model.roots, id)?.path !== activeProject.path))
                  )
                    setBottomOpen(false);
                  if (compact && editing.store.get(id)?.open) resumeInspector.current = true;
                  pick(id, currentMode, !search);
                }}
                contextMenu={fileMenu}
                overview={overview}
                busy={busy}
                remove={removeProject}
                reorder={reorderProjects}
                search={search}
                setSearch={setSearch}
                observations={observations}
                classFilter={classFilter}
                shortFilters={compact && windowWidth >= 700 && windowHeight <= 570}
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
            <main
              className="main-pane"
              data-side-review={sideReview || undefined}
              ref={mainRef}
              inert={singlePane && shown('inspector')}
            >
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
                  onShow={(path) => {
                    if (compact && inspectorOpen) {
                      show('inspector', false);
                      resumeInspector.current = true;
                    }
                    select(path, model, 'structure');
                  }}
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
                        {t('Add folder')}
                      </button>
                      <button onClick={() => setDialog('create')} disabled={!home}>
                        {t('New architecture')}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {model && bottomOpen && model.roots.length > 0 && (
                <section
                  className={`bottom-panel tool-panel tool-${bottom}`}
                  aria-label={toolTitle(bottom, t)}
                  data-reviewing-deletion={reviewingDeletion || undefined}
                  style={
                    bottomRoom === null
                      ? undefined
                      : ({ '--bottom-room': `${bottomRoom}px` } as CSSProperties)
                  }
                >
                  {sideReview && deletionNotice}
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
                        key={countProject?.path}
                        model={model}
                        project={countProject}
                        scoped={totals}
                        busy={busy}
                        onAdopt={adoptReference}
                        onReviewGit={gitProject ? () => setCommitting(gitProject) : undefined}
                        lastCommit={comparisonCommit}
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
                {!singlePane && !inspectorPanel.leaving && (
                  <ResizeHandle
                    label={t('Inspector width')}
                    reverse
                    value={inspectorWidth}
                    min={bounds.inspectorWidth[0]}
                    max={inspectorLimit}
                    reset={Math.min(
                      contextFolderSelected ? CONTEXT_FOLDER_WIDTH : defaults.inspectorWidth,
                      inspectorLimit,
                    )}
                    onChange={(inspectorWidth) => {
                      if (contextFolderSelected) setContextFolderWidth(inspectorWidth);
                      else setLayout((previous) => ({ ...previous, inspectorWidth }));
                    }}
                  />
                )}
                <aside
                  className={`inspector${inspectorPanel.leaving ? ' is-leaving' : ''}`}
                  aria-label={t('Inspector')}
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
                      onClick={dismissInspector}
                    >
                      <X size={14} />
                    </button>
                  )}
                  {isDirectory ? (
                    <div className="directory-overview">
                      <h2 title={node.name}>
                        <FolderOpen size={18} aria-hidden />
                        <span className="inspector-title">{breakableName(node.name)}</span>
                      </h2>
                      <p className="path-tail" title={node.path}>
                        <bdi>{pathLabel(node.path)}</bdi>
                      </p>
                      {activeProject && (
                        <div className="project-overview">
                          <button
                            className="project-summary"
                            onClick={() => {
                              openSummary('scan');
                              setSummaryChoice(activeProject.path);
                            }}
                          >
                            <ClipboardList size={14} />
                            {activeProject.path === node.path
                              ? t('Project summary')
                              : t('Summary of {project}', { project: activeProject.name })}
                          </button>
                          <div className="project-git">
                            {gitProject ? (
                              <button disabled={busy} onClick={() => setCommitting(gitProject)}>
                                <GitBranch size={14} aria-hidden />
                                {activeProject.path === node.path
                                  ? t('Review Git changes')
                                  : t('Review Git changes in {project}', {
                                      project: activeProject.name,
                                    })}
                              </button>
                            ) : (
                              <>
                                <GitBranch size={14} aria-hidden />
                                <span>{gitUnavailable}</span>
                              </>
                            )}
                          </div>
                        </div>
                      )}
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
                      {model && activeProject && !node.listRoot && (
                        <FolderContents
                          key={node.id}
                          model={model}
                          folder={node}
                          onSelect={selectAny}
                          onReference={openChangedEdge}
                        />
                      )}
                      {directoryEmpty &&
                        node.listing !== 'unread' &&
                        node.listing !== 'partial' && <p>{t('Empty folder.')}</p>}
                    </div>
                  ) : node ? (
                    <>
                      <div
                        className="inspector-head"
                        data-stack={(compact && inspectorWidth < 520) || undefined}
                        data-fresh={freshRow || undefined}
                        ref={setHead}
                      >
                        <div className="inspector-head-id">
                          <h2
                            title={node.path}
                            aria-description={
                              decorations.unsaved?.has(node.path)
                                ? t('Unsaved draft in this window')
                                : undefined
                            }
                          >
                            {decorations.unsaved?.has(node.path) && (
                              <i
                                aria-hidden
                                className="draft-dot"
                                title={t('Unsaved draft in this window')}
                              />
                            )}
                            <span className="inspector-title">{node.name}</span>
                          </h2>
                          <span className="inspector-meta" hidden={copied}>
                            {fileFacts(node).shown}
                          </span>
                          <span className="inspector-copied" role="status">
                            {copied ? t('Path copied') : ''}
                          </span>
                        </div>
                        {editingFile && (
                          <DiscardButton
                            editing={editing}
                            path={sourcePath}
                            compact={inspectorWidth < 310}
                          />
                        )}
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
                                      {!short
                                        ? countTone(tone, counted(tone))
                                        : tones.length === 1 &&
                                            tone === 'info' &&
                                            inspectorWidth >= 310
                                          ? t('{count} info', { count: counted(tone) })
                                          : counted(tone)}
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
                                    : short
                                      ? words + ' · ' + t('Show file observations')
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
                          actions={fileActions(node)}
                        />
                        <button
                          className="icon-button inspector-close"
                          aria-label={t('Hide inspector', { context: 'close' })}
                          title={t('Hide inspector')}
                          onClick={dismissInspector}
                        >
                          <X size={14} />
                        </button>
                      </div>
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
                      {inspectorTab === 'source' &&
                        !editingFile &&
                        editing.store.get(sourcePath)?.dirty && (
                          <div className="edit-note draft-actions">
                            <span role="status">{t('Unsaved draft in this window')}</span>
                            <button
                              className="text-button"
                              onClick={() => void editing.start(sourcePath)}
                            >
                              {t('Resume')}
                            </button>
                            <button
                              className="text-button"
                              onClick={() => void editing.confirmDiscard(sourcePath)}
                            >
                              {t('Discard…')}
                            </button>
                          </div>
                        )}
                      <div
                        className="inspector-scroll"
                        ref={contentRef}
                        id="inspector-content"
                        role="tabpanel"
                        aria-labelledby={'inspector-tab-' + inspectorTab}
                        tabIndex={0}
                      >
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
                                  label={t('More editor actions')}
                                  title={t('More editor actions')}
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
                                  truncated={content.truncated}
                                  line={highlightedLine}
                                  target={lineTarget?.text}
                                  syntax={lineTarget?.syntax}
                                  cut={sourceCut}
                                  issues={observations.get(sourcePath) ?? NO_ISSUES}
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
                                      title={edge.origin}
                                      aria-label={t('Read the evidence in {name}', {
                                        name: edge.origin.split('/').at(-1)!,
                                      })}
                                      onClick={() => readEvidence(edge)}
                                    >
                                      <FileText size={13} />
                                      <span>
                                        {edge.origin === selected
                                          ? edge.origin.split('/').at(-1)
                                          : pathLabel(edge.origin)}
                                        {edge.line > 0 && `:${edge.line}`}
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
                            {conventions && <p className="relation-conventions">{conventions}</p>}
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
                      <InspectorTabs
                        active={inspectorTab}
                        onSelect={setInspectorTab}
                        noted={!!model?.notes[selected]}
                      />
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
        {fileNotice && !sideReview && (
          <div className="bar-notices deletion-notice">{deletionNotice}</div>
        )}
        <footer className="app-footer">
          {!!model?.roots.length && (
            <nav className="dock-tools" data-tour="tools" aria-label={t('Tools')}>
              {model.roots.length > 1 && (!atHome || auditCount.count > 0 || changes > 0) && (
                <span className="tool-scope" title={footerProject?.path ?? t('All projects')}>
                  {footerProject?.name ?? t('All projects')}
                </span>
              )}
              {(
                [
                  { key: 'trace', icon: Route },
                  { key: 'audit', icon: ShieldCheck },
                  { key: 'changes', icon: History },
                ] as const
              ).map(({ key, icon: Icon }) => {
                const scope = key !== 'trace' ? footerProject?.name : undefined;
                const detail =
                  key === 'audit'
                    ? auditCount.title
                    : key === 'changes' && totals
                      ? describeDelta(totals)
                      : '';
                const count = key === 'changes' ? changes : key === 'audit' ? auditCount.count : 0;
                const summary =
                  key === 'changes' && totals && count && model.gitRoots?.length
                    ? deltaSummary(totals, allFilesCommitted)
                    : '';
                const label = toolName(key, t);
                return (
                  <button
                    key={key}
                    data-tool={key}
                    aria-label={
                      count && model.gitRoots?.length
                        ? [label, summary || formatNumber(count), scope].filter(Boolean).join(' · ')
                        : label
                    }
                    aria-description={
                      [scope || (model.roots.length > 1 ? t('All projects') : ''), detail]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                    data-action-hint={[
                      label,
                      scope,
                      key === 'changes' && model.delta && totals
                        ? changes
                          ? t('{changes} since the saved scan', {
                              changes: model.gitRoots?.length ? summary || detail : detail,
                            })
                          : !skipped
                            ? t('No change since the saved scan')
                            : ''
                        : detail,
                      key === 'changes' && totals && skipped ? t('partial comparison') : '',
                      ...(key === 'changes' && totals ? describeContext(totals) : []),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    className={bottomOpen && bottom === key ? 'active' : ''}
                    aria-expanded={bottomOpen && bottom === key}
                    onClick={() => {
                      if (bottomOpen && bottom === key) return setBottomOpen(false);
                      if (key === 'audit') {
                        setAuditProject(countProject?.path ?? allProjects);
                        if (
                          auditCount.count &&
                          (auditView.level === 'info' || auditView.level === 'signals')
                        )
                          chooseAuditView(defaultAuditView);
                      }
                      openTool(key);
                    }}
                  >
                    <Icon size={16} aria-hidden />
                    {key === 'changes' &&
                    changes > 0 &&
                    !skipped &&
                    (allFilesCommitted || !changedDocuments) ? (
                      <span className="scan-difference" aria-hidden />
                    ) : count > 0 ? (
                      <ToolCount tone={key === 'audit' ? auditCount.tone : undefined}>
                        {key === 'changes'
                          ? changedDocuments
                            ? formatNumber(changedDocuments)
                            : ''
                          : formatNumber(count)}
                        {key === 'changes' && skipped ? '+' : ''}
                      </ToolCount>
                    ) : null}
                  </button>
                );
              })}
              {gitProject ? (
                <button
                  ref={gitControl}
                  aria-label={t('Git commit in {project}', { project: gitProject.name })}
                  className="git-review"
                  data-action-hint={t('Git commit in {project}', { project: gitProject.name })}
                  onClick={() => setCommitting(gitProject)}
                  disabled={busy}
                >
                  <span>Git</span>
                </button>
              ) : (
                activeProject &&
                gitUnavailable && <GitHelp key={activeProject.path} reason={gitUnavailable} />
              )}
              <button
                className="map-filter-button"
                data-action-hint={t('Map filters')}
                aria-label={
                  filters.length
                    ? t('Map filters · {count}', { count: filters.length })
                    : t('Map filters')
                }
                onClick={() => setDialog('filters')}
              >
                <Filter size={16} aria-hidden />
                {filters.length > 0 && <ToolCount>{formatNumber(filters.length)}</ToolCount>}
              </button>
            </nav>
          )}
          <div className="status-bar" ref={statusRef}>
            {lastCommit && gitProject && !committing && (
              <button
                type="button"
                className="status-link status-receipt"
                {...statusSlot('receipt')}
                aria-label={t('Last commit') + ' · ' + lastCommit.hash.slice(0, 8)}
                title={t('Last commit made in this Adhara session') + ' · ' + lastCommit.message}
                onClick={() => setShowReceipt({ path: gitProject.path, fromFooter: true })}
              >
                <GitCommitHorizontal size={14} aria-hidden="true" />
                {lastCommit.hash.slice(0, 8)}
              </button>
            )}
            {footerEditing()}
            {model?.roots.length ? (
              <ScanStatus busy={busy} reading={partial} onOpen={openPartial} />
            ) : (
              busy && <span className="status-scanning">{t('Scanning…')}</span>
            )}
          </div>
        </footer>
        {treeMenu()}
        <ActionHint />
        <Tour tour={tour} git={!!gitProject} />
        {deleting && model && (
          <DeleteDialog
            file={deleting}
            editing={editing}
            model={model}
            noteDraft={
              drafts[deleting.path] !== undefined &&
              drafts[deleting.path] !== (model.notes[deleting.path] || '')
            }
            onDelete={(base, permit) => deleteFile(deleting, base, permit)}
            onClose={() => setDeleting(undefined)}
            onRescan={reread}
          />
        )}
        {model && activeProject && showReceipt?.path === activeProject.path && lastCommit && (
          <CommitDetails
            model={model}
            project={activeProject}
            receipt={lastCommit}
            onCompare={
              changes > 0 && !(bottomOpen && bottom === 'changes')
                ? () => {
                    setShowReceipt(undefined);
                    openTool('changes');
                  }
                : undefined
            }
            onClose={() => {
              setShowReceipt(undefined);
              if (!showReceipt.fromFooter) gitControl.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {committing && model && (
          <CommitDialog
            project={committing}
            model={model}
            resume={pausedCommit?.root === committing.path ? pausedCommit : undefined}
            onInspect={(target, draft) => {
              setPausedCommit(draft);
              setCommitting(undefined);
              setFileNotice(undefined);
              if (typeof target !== 'string') openObservation(target, true);
              else if (model.nodes.some((node) => node.id === target)) editing.reveal(target);
              else editing.showList();
            }}
            canCommit={!!model?.editing[committing.path]}
            lastCommit={receipts?.[committing.path]}
            onReviewed={applyReview}
            editing={editing}
            onClose={() => {
              setCommitting(undefined);
              setPausedCommit(undefined);
            }}
            onCommitted={(receipt) => {
              setModel(
                (previous) =>
                  previous && {
                    ...previous,
                    gitReceipts: { ...previous.gitReceipts, [committing.path]: receipt },
                  },
              );
              setShowReceipt({ path: committing.path });
              setPausedCommit(undefined);
              for (const file of receipt.files)
                editing.committed(file.path, receipt.versions[file.path]);
              setCommitting(undefined);
              setFileNotice(undefined);
            }}
          />
        )}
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
              setGitLabels({ projects: new Map() });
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
