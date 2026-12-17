import {
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  FileQuestion,
  FileText,
  Folder,
  FolderMinus,
  FolderOpen,
  GripVertical,
  MoreHorizontal,
  PanelRight,
  Search,
  ShieldCheck,
  X,
  Layers,
  NotebookPen,
} from 'lucide-react';
import type { GitFileStatus } from './itemDecorations';
import type { FileNode, Issue, Model, Root } from './types';
import {
  isCountedFile,
  isFile,
  isUnresolved,
  objectType,
  outsideInventory,
  statuses,
  unresolvedLabels,
} from './types';
import LinkedRoots from './LinkedRoots';
import { ItemDecorationsContext } from './itemDecorations';
import { ClassIcon, classKeys, classLabel, classOf, DeletedFile } from './fileClasses';
import type { ClassFilter } from './fileClasses';
import { nodeIndex, projectOf, showsMarker } from './observations';
import { useI18n } from './i18n';

const SEARCH_LIMIT = 150;

function searchKey(text: string) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

// Keep path matches first, even if many documents have the same heading.
function searchFiles(nodes: FileNode[], query: string) {
  const paths: FileNode[] = [];
  const headings: FileNode[] = [];
  if (!query) return [];
  for (const node of nodes) {
    if (node.kind === 'directory') continue;
    if (searchKey(node.path).includes(query) || searchKey(node.relative).includes(query))
      paths.push(node);
    else if (node.title && searchKey(node.title).includes(query)) headings.push(node);
  }
  return paths.concat(headings);
}

function objectGroups(model: Model) {
  if (model.roots.length < 2) return [{ root: null, objects: model.objects }];
  const groups = new Map<string, Model['objects']>();
  for (const object of model.objects) {
    const root = projectOf(model.roots, object.node)?.path ?? '';
    groups.set(root, [...(groups.get(root) ?? []), object]);
  }
  return [...model.roots, null]
    .map((root) => ({ root, objects: groups.get(root?.path ?? '') ?? [] }))
    .filter((group) => group.objects.length);
}

const TreeRow = memo(function TreeRow({
  node,
  depth,
  open,
  current,
  inspect,
  note,
  unsaved,
  savedHere,
  git,
  marker,
  toggle,
  choose,
  contextMenu,
}: {
  node: FileNode;
  depth: number;
  open: boolean;
  current: boolean;
  inspect?: () => void;
  note: boolean;
  unsaved?: boolean;
  savedHere?: boolean;
  git?: GitFileStatus;
  marker?: (node: FileNode) => ReactNode;
  toggle: (path: string) => void;
  choose: (node: FileNode) => void;
  contextMenu: (id: string, trigger: HTMLButtonElement, x: number, y: number) => void;
}) {
  const { t } = useI18n();
  const isDir = node.kind === 'directory';
  const mark = marker?.(node);
  const saveStatus = unsaved
    ? t('Unsaved draft in this window')
    : savedHere
      ? t('Edited and saved in this window. Open Git to check pending changes.')
      : undefined;
  return (
    <div
      className={
        isDir
          ? `tree-directory-row${mark ? ' has-marker' : ''}`
          : `tree-file-row${mark ? ' has-marker' : ''}`
      }
    >
      {isDir && (
        <button
          className="tree-directory-toggle"
          style={{ marginLeft: 12 + depth * 14 }}
          aria-label={
            open
              ? t('Collapse folder {name}', { name: node.name })
              : t('Expand folder {name}', { name: node.name })
          }
          aria-expanded={open}
          onClick={() => toggle(node.path)}
        >
          {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        </button>
      )}
      <button
        title={node.path}
        aria-label={git && !unsaved ? `${node.name}, ${git.label}` : undefined}
        aria-description={unsaved ? saveStatus : (git?.description ?? saveStatus)}
        aria-expanded={isDir ? open : undefined}
        aria-current={current ? 'true' : undefined}
        className={`tree-item ${current ? 'selected' : ''} ${node.kind === 'entry' ? 'entry' : ''}`}
        style={{ paddingLeft: isDir ? 3 : 12 + depth * 14 }}
        onClick={() => choose(node)}
        onContextMenu={
          isDir
            ? undefined
            : (event) => {
                event.preventDefault();
                contextMenu(node.id, event.currentTarget, event.clientX, event.clientY);
              }
        }
      >
        {!isDir && <span className="tree-spacer" />}
        {isDir ? open ? <FolderOpen size={15} /> : <Folder size={15} /> : <ClassIcon node={node} />}
        <span>{node.name}</span>
        {unsaved ? (
          <i aria-hidden className="draft-dot" title={saveStatus} />
        ) : git ? (
          <small className="git-file-status" aria-hidden title={git.description}>
            {git.label}
          </small>
        ) : (
          savedHere && (
            <small aria-hidden className="tree-saved" title={saveStatus}>
              {t('Saved')}
            </small>
          )
        )}
        {note && <NotebookPen size={12} />}
      </button>
      {inspect && (
        <button
          className="tree-inspect"
          title={t('Open {name} in the inspector', { name: node.name })}
          aria-label={t('Open {name} in the inspector', { name: node.name })}
          onClick={inspect}
        >
          <PanelRight size={14} aria-hidden />
        </button>
      )}
      {mark && <span className="tree-marker">{mark}</span>}
      {!isDir && (
        <button
          className="tree-actions"
          aria-haspopup="menu"
          aria-label={t('File actions for {name}', { name: node.name })}
          title={t('File actions for {name}', { name: node.name })}
          onClick={(event) => {
            const { right, top } = event.currentTarget.getBoundingClientRect();
            contextMenu(node.id, event.currentTarget, right + 4, top);
          }}
        >
          <MoreHorizontal size={14} aria-hidden />
        </button>
      )}
    </div>
  );
});

function placed(order: string[], path: string, index: number) {
  const others = order.filter((item) => item !== path);
  return [...others.slice(0, index), path, ...others.slice(index)];
}

export default function Explorer({
  model,
  selected,
  select,
  inspect,
  remove,
  reorder,
  search,
  setSearch,
  observations,
  shortFilters,
  classFilter,
  setClassFilter,
  overview,
  contextMenu,
  busy,
  hidden,
  leaving = false,
  onLeft,
}: {
  hidden: boolean;
  leaving?: boolean;
  onLeft?: () => void;
  overview: (path: string) => void;
  contextMenu: (id: string, trigger: HTMLButtonElement, x: number, y: number) => void;
  busy: boolean;
  model: Model;
  selected: string;
  select: (id: string) => void;
  inspect?: () => void;
  remove: (path: string) => void;
  reorder: (order: string[]) => Promise<void>;
  search: string;
  setSearch: (s: string) => void;
  observations: Map<string, Issue[]>;
  shortFilters: boolean;
  classFilter: ClassFilter;
  setClassFilter: (filter: ClassFilter) => void;
}) {
  const { t, plural, formatNumber } = useI18n();
  const { marker, include, unsaved, savedFiles, git } = useContext(ItemDecorationsContext);
  const [collapsedRoots, setCollapsedRoots] = useState<Set<string>>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem('aae-collapsed-roots') || '[]');
      return new Set(
        Array.isArray(value)
          ? value.filter((path): path is string => typeof path === 'string')
          : [],
      );
    } catch {
      return new Set();
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('aae-collapsed-roots', JSON.stringify([...collapsedRoots]));
    } catch {
      // A storage failure must not prevent toggling a root.
    }
  }, [collapsedRoots]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!selected) return;
    setExpanded((previous) => {
      const next = new Set(previous);
      let path = selected;
      while (path.lastIndexOf('/') > 0) {
        path = path.slice(0, path.lastIndexOf('/'));
        next.add(path);
      }
      return next.size === previous.size ? previous : next;
    });
  }, [selected]);
  const latest = useRef({ select, overview });
  useLayoutEffect(() => {
    latest.current = { select, overview };
  });
  const toggle = useCallback(
    (path: string) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(path)) next.delete(path);
        else next.add(path);
        return next;
      }),
    [],
  );
  const choose = useCallback((node: FileNode) => {
    if (node.kind === 'directory') {
      setExpanded((previous) => new Set(previous).add(node.path));
      latest.current.overview(node.id);
    } else latest.current.select(node.id);
  }, []);
  const [tab, setTab] = useState('files');
  const onlySkills = model.objects.every((object) => object.type === 'skill');
  const noDeclared = model.objects.every(
    (object) => object.type === 'skill' || object.type === 'agent',
  );
  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const [orderError, setOrderError] = useState('');
  const [announcement, setAnnouncement] = useState<{
    name: string;
    position: number;
    count: number;
  }>();
  const roots = useMemo(() => {
    if (!pendingOrder) return model.roots;
    const byPath = new Map(model.roots.map((root) => [root.path, root]));
    const listed = pendingOrder.flatMap((path) => byPath.get(path) ?? []);
    return [...listed, ...model.roots.filter((root) => !pendingOrder.includes(root.path))];
  }, [model.roots, pendingOrder]);
  const order = roots.map((root) => root.path);
  const [drag, setDrag] = useState<{
    path: string;
    pointer: number;
    startY: number;
    index: number;
    moved: boolean;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedProject = projectOf(model.roots, selected)?.path;
  // Reveal the current place on reopen or project switch, without following
  // every file selection or moving keyboard focus.
  useLayoutEffect(() => {
    const tree = scrollRef.current;
    if (hidden || leaving || !tree) return;
    const current = tree.querySelector<HTMLElement>(
      '.root-overview[aria-current], .tree-item[aria-current]',
    );
    if (!current) return;
    const header = current.closest<HTMLElement>('[data-root-header]');
    const row = (header ?? current).getBoundingClientRect();
    const viewport = tree.getBoundingClientRect();
    const list = current.closest('.project-list');
    if (list && list.getBoundingClientRect().height <= tree.clientHeight) {
      tree.scrollTop = 0;
      return;
    }
    // Keep room below a project name for its first files.
    const section = header?.parentElement;
    const bottom = section
      ? Math.min(section.getBoundingClientRect().bottom, row.bottom + 2 * row.height)
      : row.bottom;
    const pinned = current
      .closest('.root-section')
      ?.querySelector<HTMLElement>('[data-root-header]');
    const sticky = pinned && getComputedStyle(pinned).position === 'sticky';
    const inset = !header && sticky ? pinned.offsetHeight : 0;
    if (row.top < viewport.top + inset || bottom > viewport.bottom)
      tree.scrollTop +=
        row.top - viewport.top - (header ? 0 : Math.max(inset, (viewport.height - row.height) / 2));
    if (!sticky || !tree.scrollTop) return;
    // At the end of the list, centering can leave a row half hidden under a sticky project name.
    for (const title of tree.querySelectorAll<HTMLElement>('[data-root-header]')) {
      const bounds = title.getBoundingClientRect();
      if (bounds.top > viewport.top || bounds.bottom <= viewport.top) continue;
      // Directory controls can be taller than file rows in a short window.
      const rows = title.parentElement?.querySelectorAll(
        '.tree-directory-row, .tree-file-row, .tree-deletion',
      );
      for (const item of rows ?? []) {
        const rect = item.getBoundingClientRect();
        if (rect.bottom <= bounds.bottom) continue;
        const covered = bounds.bottom - rect.top;
        if (covered > 0) {
          const free = viewport.bottom - (header ?? current).getBoundingClientRect().bottom;
          tree.scrollTop += free >= covered ? -covered : rect.height - covered;
        }
        break;
      }
      break;
    }
  }, [hidden, leaving, selectedProject]);
  const refocus = useRef('');
  useLayoutEffect(() => {
    const path = refocus.current;
    if (!path) return;
    const handle = [
      ...(scrollRef.current?.querySelectorAll<HTMLElement>('[data-root-handle]') ?? []),
    ].find((element) => element.dataset.rootHandle === path);
    if (handle) {
      handle.focus({ preventScroll: true });
      handle.scrollIntoView({ block: 'nearest' });
    }
  }, [order.join('\0')]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) =>
      scrollRef.current
        ?.querySelectorAll<HTMLDetailsElement>('.root-menu[open]')
        .forEach((menu) => {
          if (!menu.contains(event.target as Node)) menu.removeAttribute('open');
        });
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, []);
  const dragging = !!drag;
  useEffect(() => {
    if (!dragging) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrag(null);
      }
    };
    window.addEventListener('keydown', cancel);
    return () => window.removeEventListener('keydown', cancel);
  }, [dragging]);
  async function commitOrder(next: string[], moved: Root, keepFocus: boolean) {
    if (busy || next.join('\0') === order.join('\0')) return;
    setOrderError('');
    setAnnouncement(undefined);
    setPendingOrder(next);
    refocus.current = keepFocus ? moved.path : '';
    try {
      await reorder(next);
      setAnnouncement({
        name: moved.name,
        position: next.indexOf(moved.path) + 1,
        count: next.length,
      });
    } catch (error) {
      setOrderError((error as Error).message);
    } finally {
      setPendingOrder(null);
      requestAnimationFrame(() => {
        refocus.current = '';
      });
    }
  }
  function step(root: Root, delta: number) {
    const index = order.indexOf(root.path) + delta;
    if (index < 0 || index >= order.length) return;
    void commitOrder(placed(order, root.path, index), root, true);
  }
  function dropIndex(path: string, y: number) {
    const headers = [
      ...(scrollRef.current?.querySelectorAll<HTMLElement>('[data-root-header]') ?? []),
    ].filter((element) => element.dataset.rootHeader !== path);
    return headers.filter((element) => {
      const box = element.getBoundingClientRect();
      return y > box.top + box.height / 2;
    }).length;
  }
  function startDrag(event: ReactPointerEvent<HTMLButtonElement>, root: Root) {
    if (busy || roots.length < 2 || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    setOrderError('');
    setDrag({
      path: root.path,
      pointer: event.pointerId,
      startY: event.clientY,
      index: order.indexOf(root.path),
      moved: false,
    });
  }
  function moveDrag(event: ReactPointerEvent<HTMLButtonElement>) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const box = scrollRef.current?.getBoundingClientRect();
    if (box && event.clientY < box.top + 24) scrollRef.current!.scrollTop -= 12;
    if (box && event.clientY > box.bottom - 24) scrollRef.current!.scrollTop += 12;
    const index = dropIndex(drag.path, event.clientY);
    const moved = drag.moved || Math.abs(event.clientY - drag.startY) > 4;
    if (index !== drag.index || moved !== drag.moved) setDrag({ ...drag, index, moved });
  }
  function endDrag(event: ReactPointerEvent<HTMLButtonElement>, root: Root) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const { index, moved } = drag;
    setDrag(null);
    if (moved) void commitOrder(placed(order, root.path, index), root, false);
  }
  function handleKey(event: ReactKeyboardEvent<HTMLButtonElement>, root: Root) {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      step(root, event.key === 'ArrowUp' ? -1 : 1);
    }
  }
  const dragTarget = drag?.moved ? placed(order, drag.path, drag.index) : null;
  const dragChanges = !!dragTarget && dragTarget.join('\0') !== order.join('\0');
  const draggedName = drag ? roots.find((root) => root.path === drag.path)?.name : '';
  const dropBefore = dragChanges
    ? (order.filter((path) => path !== drag!.path)[drag!.index] ?? '')
    : null;
  const children = useMemo(() => {
    const map = new Map<string, FileNode[]>();
    for (const node of model.nodes) {
      const parent = node.path.slice(0, node.path.lastIndexOf('/'));
      let siblings = map.get(parent);
      if (!siblings) {
        siblings = [];
        map.set(parent, siblings);
      }
      siblings.push(node);
    }
    for (const items of map.values())
      items.sort(
        (a, b) =>
          Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
          a.name.localeCompare(b.name),
      );
    return map;
  }, [model.nodes]);
  const files = useMemo(
    () => model.nodes.filter((n) => isFile(n) && !outsideInventory.has(n.status) && !n.listRoot),
    [model.nodes],
  );
  const keptFolders = useMemo(() => {
    if (!include) return null;
    const folders = new Set<string>();
    for (const node of files)
      if (include(node))
        for (
          let path = node.path.slice(0, node.path.lastIndexOf('/'));
          path && !folders.has(path);
          path = path.slice(0, path.lastIndexOf('/'))
        )
          folders.add(path);
    return folders;
  }, [files, include]);
  useEffect(() => {
    if (keptFolders) setExpanded((previous) => new Set([...previous, ...keptFolders]));
  }, [keptFolders]);
  const shown = (n: FileNode) =>
    !include || (n.kind === 'directory' ? !!keptFolders?.has(n.path) : include(n));
  const counted = useMemo(() => files.filter(isCountedFile), [files]);
  const classCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of counted) counts.set(classOf(node), (counts.get(classOf(node)) ?? 0) + 1);
    return counts;
  }, [counted]);
  const observed = counted.filter(
    (node) =>
      showsMarker(observations.get(node.id) ?? []) &&
      (!classFilter.only || classOf(node) === classFilter.only),
  ).length;
  const nodes = nodeIndex(model);
  // Keep Git-only rows out of the inventory, search, counts and file actions.
  function tree(path: string, root: string, depth = 0): React.ReactNode {
    const rows = children
      .get(path)
      ?.filter((n) => n.roots.includes(root) && !outsideInventory.has(n.status) && shown(n))
      .map((n) => {
        const isDir = n.kind === 'directory',
          open = expanded.has(n.path);
        return (
          <div key={n.id}>
            <TreeRow
              node={n}
              depth={depth}
              open={open}
              current={selected === n.id}
              inspect={selected === n.id && !isDir ? inspect : undefined}
              note={!!model.notes[n.id]}
              unsaved={unsaved?.has(n.path)}
              savedHere={savedFiles?.has(n.path)}
              git={git?.get(root)?.files.get(n.path)}
              marker={marker}
              toggle={toggle}
              choose={choose}
              contextMenu={contextMenu}
            />
            {isDir && open && tree(n.path, root, depth + 1)}
          </div>
        );
      });
    const removed = git?.get(root)?.deletions.get(path);
    if (!removed) return rows;
    return (
      <>
        {rows}
        {removed.map((file) => (
          <div
            key={file}
            className="tree-deletion"
            title={file}
            style={{ paddingLeft: 30 + depth * 14 }}
          >
            <DeletedFile name={file.slice(path.length + 1)} />
          </div>
        ))}
      </>
    );
  }
  const query = searchKey(search);
  const matches = useMemo(() => searchFiles(model.nodes, query), [model.nodes, query]);
  function memoryOrigin(node: FileNode) {
    const folder = node.listRoot && model.external?.find((dir) => dir.path === node.listRoot);
    if (folder && folder.role === 'memory' && folder.harness.includes('claude-code')) {
      const names = roots
        .filter((root) => folder.linkedTo.includes(root.path))
        .map((root) => root.name);
      return names.length
        ? t('Claude Code memory · {project}', { project: names.join(', ') })
        : t('Claude Code memory');
    }
    return '';
  }
  const hits = matches.filter(isFile),
    unresolved = matches.filter(isUnresolved);
  return (
    <aside
      hidden={hidden}
      className={`explorer${leaving ? ' is-leaving' : ''}`}
      inert={leaving}
      aria-hidden={leaving || undefined}
      onAnimationEnd={(event) => {
        if (event.target === event.currentTarget && leaving) onLeft?.();
      }}
    >
      <div className="search-box">
        <Search size={14} />
        <input
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          id="workspace-search"
          aria-label={t('Search files')}
          placeholder={t('Name, path or title…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setSearch('');
            }
          }}
        />
        <button
          className="icon-button"
          aria-label={t('Clear search')}
          title={t('Clear search')}
          disabled={!search}
          onClick={() => {
            setSearch('');
            document.getElementById('workspace-search')?.focus();
          }}
        >
          <X size={13} />
        </button>
      </div>
      <div className="small-tabs">
        <button className={tab === 'files' ? 'active' : ''} onClick={() => setTab('files')}>
          {t('Files')}
        </button>
        <button className={tab === 'objects' ? 'active' : ''} onClick={() => setTab('objects')}>
          <span>
            {onlySkills
              ? t('Skills')
              : noDeclared
                ? t('Skills and agents')
                : t('Skills and objects')}{' '}
            · {formatNumber(model.objects.length)}
          </span>
        </button>
      </div>
      {tab === 'files' && !search && model.roots.length > 0 && (
        <div className="class-filter" role="group" aria-label={t('Filter files by class')}>
          {model.roots.length > 1 && (
            <span className="explorer-scope">
              {t('All projects')}
              <span> · {plural(counted.length, '{count} file', '{count} files')}</span>
            </span>
          )}
          <select
            aria-label={t('File class')}
            value={classFilter.only ?? ''}
            onChange={(event) =>
              setClassFilter({
                ...classFilter,
                only: (event.target.value || null) as ClassFilter['only'],
              })
            }
          >
            <option value="">
              {t('All', { context: 'files' })} · {formatNumber(counted.length)}
            </option>
            {classKeys
              .filter((key) => classCounts.get(key) || classFilter.only === key)
              .map((key) => (
                <option key={key} value={key}>
                  {classLabel(key, t)} · {formatNumber(classCounts.get(key) ?? 0)}
                </option>
              ))}
          </select>
          <button
            className="class-observed"
            title={t('With observations')}
            aria-label={`${t('With observations')} · ${formatNumber(observed)}`}
            aria-pressed={classFilter.observed}
            disabled={!observed && !classFilter.observed}
            onClick={() => setClassFilter({ ...classFilter, observed: !classFilter.observed })}
          >
            {shortFilters && model.roots.length > 1 ? (
              t('{count} obs.', { count: formatNumber(observed) })
            ) : (
              <>
                <ShieldCheck size={14} aria-hidden />
                <span className="observed-label">{t('With observations')} ·</span>{' '}
                <span>{formatNumber(observed)}</span>
              </>
            )}
          </button>
        </div>
      )}
      <div className="explorer-scroll" ref={scrollRef}>
        {search ? (
          <>
            <div className="search-results">
              <p>
                {plural(hits.length, '{count} file', '{count} files')}
                {hits.length > SEARCH_LIMIT
                  ? ` · ${t('first {limit}', { limit: SEARCH_LIMIT })}`
                  : ''}
              </p>
              {!hits.length && <p className="empty-small">{t('No file matches the search.')}</p>}
              {hits.slice(0, SEARCH_LIMIT).map((n) => {
                const origin = memoryOrigin(n);
                const heading = n.title && searchKey(n.title).includes(query) ? n.title : '';
                return (
                  <button
                    key={n.id}
                    className={selected === n.id ? 'selected' : ''}
                    onClick={() => select(n.id)}
                    title={n.path}
                  >
                    <FileText size={14} />
                    {unsaved?.has(n.path) && (
                      <i
                        role="img"
                        aria-label={t('Unsaved draft in this window')}
                        className="draft-dot"
                        title={t('Unsaved draft in this window')}
                      />
                    )}
                    <span className="list-item-text">
                      <span className="list-item-name">{n.name}</span>
                      {heading && (
                        <small className="search-heading" title={heading} dir="auto">
                          {heading}
                        </small>
                      )}
                      {origin ? (
                        <small className="search-origin" title={origin}>
                          {origin}
                        </small>
                      ) : (
                        n.relative !== n.name && (
                          <small className="path-tail">
                            <bdi>{n.relative}</bdi>
                          </small>
                        )
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
            {unresolved.length > 0 && (
              <details className="unresolved-group search-unresolved">
                <summary>
                  {plural(
                    unresolved.length,
                    '{count} target not found',
                    '{count} targets not found',
                  )}
                </summary>
                {unresolved.slice(0, SEARCH_LIMIT).map((n) => (
                  <button
                    key={n.id}
                    className={`unresolved-item${selected === n.id ? ' selected' : ''}`}
                    onClick={() => select(n.id)}
                    title={n.path}
                  >
                    <FileQuestion size={14} />
                    <span className="list-item-text">
                      <span className="list-item-name">{n.name}</span>
                      {n.relative !== n.name && (
                        <small className="path-tail">
                          <bdi>{n.relative}</bdi>
                        </small>
                      )}
                    </span>
                    <em className={`unresolved-tag ${n.status}`}>
                      {unresolvedLabels[n.status] || statuses[n.status] || n.status}
                    </em>
                  </button>
                ))}
                {unresolved.length > SEARCH_LIMIT && (
                  <p>
                    {t('First {limit} of {count}. Narrow the search.', {
                      limit: SEARCH_LIMIT,
                      count: unresolved.length,
                    })}
                  </p>
                )}
              </details>
            )}
          </>
        ) : tab === 'objects' ? (
          <div className="object-list">
            {objectGroups(model).map(({ root, objects }) => [
              root && (
                <p key={`project:${root.path}`} className="object-project" title={root.path}>
                  {root.name}
                </p>
              ),
              ...objects.map((o) => {
                const node = nodes.get(o.node);
                return (
                  <button
                    key={o.id}
                    className={selected === o.node ? 'selected' : ''}
                    aria-current={selected === o.node ? 'true' : undefined}
                    title={`${o.name}\n${o.node}`}
                    onClick={() => select(o.node)}
                  >
                    {node ? <ClassIcon node={node} /> : <Layers size={14} />}
                    <span className="list-item-text">
                      <span className="list-item-name">{o.name}</span>
                      <small>
                        <span className="object-kind">{objectType(o.type)} · </span>
                        <span className="path-tail">
                          <bdi>{node?.relative ?? o.node}</bdi>
                        </span>
                      </small>
                    </span>
                  </button>
                );
              }),
            ])}
            {!model.objects.length && <p className="empty-small">{t('No logical objects.')}</p>}
          </div>
        ) : !model.roots.length ? (
          <p className="empty-small">{t('Open a folder to explore its files.')}</p>
        ) : (
          <div
            className={`project-list${drag ? ' is-dragging' : ''}`}
            role="list"
            aria-label={t('Open projects')}
          >
            {orderError && (
              <div className="project-order-error" role="alert">
                <span>
                  {t('Could not change the project order: {message} The previous order was kept.', {
                    message: orderError,
                  })}
                </span>
                <button
                  className="icon-button"
                  aria-label={t('Dismiss project order error')}
                  onClick={() => setOrderError('')}
                >
                  <X size={12} />
                </button>
              </div>
            )}
            {roots.map((root, index) => (
              <section
                className={`root-section${drag?.path === root.path ? ' is-dragged' : ''}`}
                key={root.path}
                role="listitem"
                aria-label={t('Project {name}', { name: root.name })}
              >
                {dropBefore === root.path && <div className="project-drop-line" aria-hidden />}
                <div className="tree-root" title={root.path} data-root-header={root.path}>
                  {roots.length > 1 && (
                    <button
                      className="icon-button root-handle"
                      data-root-handle={root.path}
                      aria-disabled={busy || undefined}
                      aria-label={t(
                        'Reorder {name} ({position} of {count}): drag, or use the up and down arrows',
                        {
                          name: root.name,
                          position: index + 1,
                          count: roots.length,
                        },
                      )}
                      title={t('Drag to reorder (or ↑ and ↓)')}
                      onPointerDown={(event) => startDrag(event, root)}
                      onPointerMove={moveDrag}
                      onPointerUp={(event) => endDrag(event, root)}
                      onPointerCancel={() => setDrag(null)}
                      onLostPointerCapture={() => setDrag(null)}
                      onKeyDown={(event) => handleKey(event, root)}
                    >
                      <GripVertical size={13} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    className="icon-button root-toggle"
                    aria-label={
                      collapsedRoots.has(root.path)
                        ? t('Expand project {name}', { name: root.name })
                        : t('Collapse project {name}', { name: root.name })
                    }
                    aria-expanded={!collapsedRoots.has(root.path)}
                    onClick={() =>
                      setCollapsedRoots((previous) => {
                        const next = new Set(previous);
                        if (next.has(root.path)) next.delete(root.path);
                        else next.add(root.path);
                        return next;
                      })
                    }
                  >
                    {collapsedRoots.has(root.path) ? (
                      <ChevronRight size={14} />
                    ) : (
                      <ChevronDown size={14} />
                    )}
                  </button>
                  <button
                    className="root-overview"
                    aria-label={t('Go to project {name}', { name: root.name })}
                    aria-current={selected === root.path ? 'true' : undefined}
                    onClick={() => overview(root.path)}
                  >
                    <FolderOpen size={15} />
                    <strong>{root.name}</strong>
                  </button>
                  {roots.length > 1 && (
                    <details
                      className="root-menu"
                      onKeyDown={(event) => {
                        if (event.key === 'Escape') {
                          event.currentTarget.removeAttribute('open');
                          event.currentTarget.querySelector('summary')?.focus();
                        }
                      }}
                    >
                      <summary
                        aria-label={t('Actions for project {name}', { name: root.name })}
                        title={t('Order')}
                      >
                        <MoreHorizontal size={14} />
                      </summary>
                      <div>
                        {(
                          [
                            [-1, ArrowUp],
                            [1, ArrowDown],
                          ] as const
                        ).map(([delta, Icon]) => (
                          <button
                            key={delta}
                            disabled={busy || index + delta < 0 || index + delta >= roots.length}
                            aria-label={
                              delta < 0
                                ? t('Move {name} up', { name: root.name })
                                : t('Move {name} down', { name: root.name })
                            }
                            onClick={(event) => {
                              event.currentTarget.closest('details')?.removeAttribute('open');
                              step(root, delta);
                            }}
                          >
                            <Icon size={13} aria-hidden="true" />
                            {delta < 0 ? t('Move up') : t('Move down')}
                          </button>
                        ))}
                      </div>
                    </details>
                  )}
                  <button
                    className="icon-button root-remove"
                    disabled={busy}
                    title={t('Close {name}', { name: root.name })}
                    aria-label={t('Close {name}', { name: root.name })}
                    onClick={() => remove(root.path)}
                  >
                    <FolderMinus size={13} aria-hidden="true" />
                  </button>
                </div>
                {!collapsedRoots.has(root.path) && (
                  <>
                    {root.parent && (
                      <div className="root-meta">
                        {plural(
                          root.level,
                          '↳ {parent} · +{count} level',
                          '↳ {parent} · +{count} levels',
                          { parent: root.parent.split('/').at(-1) ?? '' },
                        )}
                      </div>
                    )}
                    {tree(root.path, root.path)}
                    {include &&
                      !files.some((node) => node.roots.includes(root.path) && include(node)) && (
                        <p className="empty-small">
                          {t('No files from this filter in this project.')}
                        </p>
                      )}
                  </>
                )}
              </section>
            ))}
            {dropBefore === '' && <div className="project-drop-line" aria-hidden />}
            <p className="visually-hidden" role="status">
              {announcement && t('{name} is now project {position} of {count}.', announcement)}
            </p>
          </div>
        )}
      </div>
      <LinkedRoots model={model} selected={selected} select={select} />
      {drag?.moved && (
        <p className="project-drag-hint" aria-hidden="true">
          {dragChanges
            ? t('Drop to place {name} at position {position} of {count} · Esc cancels', {
                name: draggedName ?? '',
                position: drag.index + 1,
                count: order.length,
              })
            : t('Drag {name} above or below another project · Esc cancels', {
                name: draggedName ?? '',
              })}
        </p>
      )}
    </aside>
  );
}
