import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './Dialogs';
import { BaseEdge, EdgeLabelRenderer, Handle, Position } from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import {
  ArrowDown,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  Crosshair,
  FileSymlink,
  FileText,
  Folder,
  FolderOpen,
  FolderSearch,
  Link2,
  Link2Off,
  PanelRight,
  X,
} from 'lucide-react';
import type { ExternalRoot, FileNode, Model, Relation } from './types';
import { externalLabel } from './context';
import { ClassIcon } from './fileClasses';
import { InspectorContext } from './itemDecorations';
import { relations as relationKinds } from './types';
import type {
  projectMemory,
  FolderArrow,
  FolderItem,
  InboundGroup,
  InboundKind,
  OutsideGroup,
  OutsideKind,
  Route,
} from './folderMap';
import { ARROW_HEAD, folderSums, OUTSIDE_TARGETS_SHOWN } from './folderMap';
import { writtenPath } from './tracePath';
import { useI18n } from './i18n';
import type { Translator } from './i18n';
import './folder-map.css';

type T = Translator['t'];
type Plural = Translator['plural'];

const LOOSE_KEY = 'aae-map-items';
const looseListeners = new Set<() => void>();
let looseChoice: boolean | null = null;
export function looseShown() {
  if (looseChoice !== null) return looseChoice;
  try {
    return localStorage.getItem(LOOSE_KEY) !== 'linked';
  } catch {
    return true;
  }
}
function showLoose(shown: boolean) {
  looseChoice = shown;
  try {
    if (shown) localStorage.removeItem(LOOSE_KEY);
    else localStorage.setItem(LOOSE_KEY, 'linked');
  } catch {
    // Listeners still need the in-memory choice.
  }
  looseListeners.forEach((listener) => listener());
}
const subscribeLoose = (listener: () => void) => {
  looseListeners.add(listener);
  return () => looseListeners.delete(listener);
};
export function useLooseShown(): [boolean, (shown: boolean) => void] {
  return [useSyncExternalStore(subscribeLoose, looseShown), showLoose];
}

function classWord(t: T, kind: string) {
  return kind === 'entry'
    ? t('Instructions')
    : kind === 'memory'
      ? t('Memory')
      : kind === 'skill'
        ? t('Skill')
        : kind === 'agent'
          ? t('Agent')
          : kind === 'manifest'
            ? t('Manifest')
            : '';
}

function readingWord(t: T, node: FileNode) {
  if (node.kind === 'symlink') return t('not followed');
  if (node.analysis === 'parsed') return '';
  if (node.analysis === 'partial') return t('partly read');
  if (node.skippedBy === 'unreadable') return t('read failure');
  if (node.analysis === 'skipped' || node.skippedBy) return t('not read');
  return t('other type');
}

export function arrowSentence(plural: Plural, count: number, source: FileNode, target: FileNode) {
  const params = { source: source.name, target: target.name };
  const from = source.kind === 'directory',
    to = target.kind === 'directory';
  return from && to
    ? plural(
        count,
        '{count} written reference from files of {source} to files of {target}',
        '{count} written references from files of {source} to files of {target}',
        params,
      )
    : from
      ? plural(
          count,
          '{count} written reference from files of {source} to {target}',
          '{count} written references from files of {source} to {target}',
          params,
        )
      : to
        ? plural(
            count,
            '{count} written reference from {source} to files of {target}',
            '{count} written references from {source} to files of {target}',
            params,
          )
        : plural(
            count,
            '{count} written reference from {source} to {target}',
            '{count} written references from {source} to {target}',
            params,
          );
}

export function outsideWord(t: T, kind: OutsideKind, projects: string[] = [], base?: ExternalRoot) {
  switch (kind) {
    case 'listed':
      return base ? externalLabel(base) : t('Outside open projects', { context: 'map' });
    case 'self':
      return t('This folder (.)');
    case 'project':
      return t('Elsewhere in this project');
    case 'other-project':
      return projects.length === 1
        ? t('Another open project: {project}', { project: projects[0] })
        : t('Other open projects');
    case 'outside':
      return t('Outside open projects', { context: 'map' });
    case 'unread':
      return t('In unread folder');
    case 'excluded':
      return t('In excluded folder');
    case 'missing':
      return t('Missing');
    case 'declared':
      return t('Declared outside the package');
    case 'unverified':
      return t('Unverified');
  }
}

export function inboundWord(t: T, kind: InboundKind, projects: string[] = []) {
  return kind === 'self' ? t('To this folder (.)') : outsideWord(t, kind, projects);
}

export function ReferenceCounts({
  incoming,
  outgoing,
  missingTargets = 0,
  folder = false,
  unread = '',
}: {
  incoming: number;
  outgoing: number;
  missingTargets?: number;
  folder?: boolean;
  unread?: string;
}) {
  const { t, plural, formatNumber } = useI18n();
  const reads = !unread;
  const missing = missingTargets
    ? plural(missingTargets, '{count} missing target', '{count} missing targets')
    : '';
  const sums = folder
    ? `${plural(incoming, 'referenced by {count} file outside the folder', 'referenced by {count} files outside the folder')} · ${plural(outgoing, 'references {count} file outside the folder', 'references {count} files outside the folder')}`
    : `${plural(incoming, 'referenced by {count} file', 'referenced by {count} files')} · ${reads ? plural(outgoing, 'points to {count} file', 'points to {count} files') : t('points to: {state}', { state: unread })}`;
  const summary = missing ? [sums, missing].join(' · ') : sums;
  return (
    <span aria-label={summary} title={summary}>
      <span className={incoming === 0 && missing ? 'zero-incoming' : undefined}>
        ↙ {formatNumber(incoming)}
      </span>{' '}
      <i /> ↗ {reads ? formatNumber(outgoing) : '–'}
      {reads && missing && (
        <span className="missing-count" title="" data-action-hint={missing}>
          <span>
            <span className="missing-divider">· </span>
            {plural(missingTargets, '{count} missing', '{count} missing')}
          </span>
          <span aria-hidden>
            <Link2Off size={12} />
            {formatNumber(missingTargets)}
          </span>
        </span>
      )}
    </span>
  );
}

// A card with a diagnostic or inspector button needs a separate action for its name.
export function CardName({
  path,
  name,
  grouped,
  hint,
}: {
  path: string;
  name: string;
  grouped: boolean;
  hint?: string;
}) {
  const label = <strong title={path}>{name}</strong>;
  return grouped ? (
    <button
      type="button"
      className="card-action"
      aria-description={hint}
      aria-keyshortcuts="Enter Space"
    >
      {label}
    </button>
  ) : (
    label
  );
}

export function ItemCard({
  item,
  badge,
  between = true,
  marked = false,
  childPath,
  focusHint,
}: {
  item: FolderItem;
  childPath?: string;
  focusHint?: string;
  badge?: ReactNode;
  between?: boolean;
  marked?: boolean;
}) {
  const { t, plural } = useI18n();
  const node = item.node;
  const inspector = useContext(InspectorContext);
  const offer = marked && inspector && !inspector.open && !item.folder;
  const facts: string[] = [];
  if (item.folder) {
    if (node.listing === 'unread')
      facts.push(
        plural(
          node.omitted ?? 0,
          'not read · {count} item on disk',
          'not read · {count} items on disk',
        ),
      );
    else if (node.listing === 'partial')
      facts.push(
        plural(
          node.omitted ?? 0,
          'partly read · {count} item left out',
          'partly read · {count} items left out',
        ),
      );
    facts.push(plural(item.files, '{count} file', '{count} files'));
  } else {
    const word = classWord(t, node.kind);
    if (word) facts.push(word);
    const state = node.kind === 'symlink' ? '' : readingWord(t, node);
    if (state) facts.push(state);
  }
  if (item.internal)
    facts.push(
      item.folder || item.selfReferences < item.internal
        ? plural(item.internal, '{count} inside', '{count} inside')
        : plural(item.internal, '{count} to itself', '{count} to itself'),
    );
  if (item.ownEntries.length) facts.push(t('own instructions'));
  const reading = item.folder ? '' : readingWord(t, node);
  const reads = !reading || node.analysis === 'partial';
  const HoverIcon = item.folder ? FolderOpen : Crosshair;
  return (
    <div
      className={`file-tile item-tile ${node.kind} ${node.status}${marked ? ' focused' : ''}`}
      title={focusHint ? focusHint + '\n' + node.path : node.path}
    >
      <Handle type="source" id="out" position={Position.Right} />
      <Handle type="target" id="in" position={Position.Left} />
      <div className="tile-name">
        {item.folder ? (
          <Folder size={16} />
        ) : node.kind === 'symlink' ? (
          <FileSymlink size={16} />
        ) : (
          <FileText size={16} />
        )}
        {focusHint && <HoverIcon size={16} className="card-focus-cue" aria-hidden />}
        <CardName path={node.path} name={node.name} grouped={!!badge || marked} hint={focusHint} />
        {badge && <span className="tile-kind">{badge}</span>}
      </div>
      {childPath && (
        <div className="inspected-child" title={t('Selected file · {path}', { path: childPath })}>
          <CornerDownRight size={12} aria-hidden />
          <bdi>{childPath}</bdi>
        </div>
      )}
      <div className="tile-foot" hidden={!between && !facts.length && !offer}>
        {offer && (
          <button
            className="tile-inspect nodrag"
            data-action-hint={t('Open {name} in the inspector', { name: node.name })}
            aria-label={t('Open {name} in the inspector', { name: node.name })}
            onClick={(event) => {
              event.stopPropagation();
              inspector.show();
            }}
          >
            <PanelRight size={15} aria-hidden />
          </button>
        )}
        <span className="item-facts">{facts.join(' · ')}</span>
        {between && (
          <ReferenceCounts
            incoming={item.referencedBy}
            outgoing={item.pointsTo}
            missingTargets={item.missingTargets}
            folder={item.folder}
            unread={reads ? '' : reading}
          />
        )}
      </div>
    </div>
  );
}

type MemoryData = NonNullable<ReturnType<typeof projectMemory>> & {
  selected?: string;
  projectName: string;
  open: boolean;
  toggle: () => void;
  select: (id: string) => void;
};

export function MemoryBox({ data }: NodeProps<Node<MemoryData>>) {
  const { t, formatNumber } = useI18n();
  const { path, files, selected, open, truncated, external, links } = data;
  const inspector = useContext(InspectorContext);
  const [details, setDetails] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const linkToggle = useRef<HTMLButtonElement>(null);
  const linked = showLinks && links.length > 0;
  const currentFile = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Reveal the selection inside the card without panning the surrounding map.
    const row = currentFile.current;
    const list = row?.parentElement;
    if (!row || !list) return;
    const top = row.offsetTop;
    const bottom = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight)
      list.scrollTop = bottom - list.clientHeight;
  }, [selected, open, linked, files.length]);
  const select = (file: FileNode) => {
    data.select(file.id);
    if (!file.listRoot) inspector?.show();
  };
  const label = t('Claude Code memory');
  const reading = !open && files.find((file) => file.id === selected);
  const preview =
    !open && files.length
      ? [
          path,
          ...files
            .slice(0, 4)
            .map((file) => (file.title ? file.relative + ' · ' + file.title : file.relative)),
          ...(files.length > 4 || truncated ? ['…'] : []),
        ].join('\n')
      : path;
  const association = t(
    'Claude Code links this memory to {project} automatically, even without a link in a file.',
    { project: data.projectName },
  );
  const Icon = open ? FolderOpen : Folder;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <section
      className="file-tile memory memory-box nodrag nopan"
      aria-label={label}
      onKeyDown={(event) => {
        if (!details && linked && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          setShowLinks(false);
          linkToggle.current?.focus();
        }
      }}
    >
      <div className="memory-header">
        <button
          className="memory-heading"
          aria-description={preview}
          aria-expanded={open}
          onClick={data.toggle}
          title={preview}
        >
          <span className="tile-name">
            <Icon size={15} />
            <strong>{label}</strong>
            <span>
              {(!open || !links.length) && formatNumber(files.length) + (truncated ? '+' : '')}
            </span>
            <Arrow size={13} />
          </span>
        </button>
        <button
          className="memory-subtitle"
          aria-haspopup="dialog"
          aria-label={t('Memory folder and path')}
          title={path}
          onClick={() => setDetails(true)}
        >
          <Link2
            size={12}
            role="img"
            aria-label={t('Linked to {project}', { project: data.projectName })}
          >
            <title>{association}</title>
          </Link2>
          <span title={association + '\n' + path}>
            {reading
              ? reading.relative
              : external
                ? t('Automatic · external')
                : t('Automatic · in project')}
          </span>
          {external && path.endsWith('/memory') && (
            <code className="memory-location" title={path} dir="ltr">
              …/memory
            </code>
          )}
          <FolderSearch size={13} aria-hidden="true" />
        </button>
        {details &&
          createPortal(
            <MemoryDetails
              path={path}
              project={data.projectName}
              association={association}
              onClose={() => setDetails(false)}
            />,
            document.body,
          )}
        {!open && !reading && files.length > 0 && (
          <div className="memory-preview">
            {files.slice(0, 3).map((file) => (
              <button
                type="button"
                key={file.id}
                title={file.relative}
                aria-label={file.relative}
                onClick={() => select(file)}
              >
                <bdi>{file.relative.replace(/\.md$/i, '') || file.relative}</bdi>
              </button>
            ))}
          </div>
        )}
        {open && links.length > 0 && (
          <div className="memory-modes">
            <button
              className="memory-files"
              title={t('Show files')}
              aria-pressed={!linked}
              onClick={() => setShowLinks(false)}
            >
              {t('Files ({count})', { count: formatNumber(files.length) + (truncated ? '+' : '') })}
            </button>
            <button
              ref={linkToggle}
              className="memory-links"
              title={t('References between these memory files')}
              aria-pressed={linked}
              onClick={() => setShowLinks(true)}
            >
              {t('Internal links ({count})', { count: formatNumber(links.length) })}
            </button>
          </div>
        )}
      </div>
      {open &&
        (linked ? (
          <div className="memory-leaves memory-relations nowheel">
            {links.map(({ id, from, to }) => (
              <div
                className="memory-pair"
                key={id}
                role="group"
                aria-label={t('{from} links to {to}', { from: from.relative, to: to.relative })}
              >
                <button title={from.path} onClick={() => select(from)}>
                  <span>{from.relative}</span>
                </button>
                <span aria-hidden="true">→</span>
                <button title={to.path} onClick={() => select(to)}>
                  <span>{to.relative}</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="memory-leaves nowheel">
            {files.map((file) => (
              <div
                className="memory-leaf"
                key={file.id}
                ref={file.id === selected ? currentFile : undefined}
              >
                <button
                  title={
                    file.title
                      ? t('Document title · {title}', { title: file.title }) + '\n' + file.path
                      : file.path
                  }
                  aria-label={file.relative}
                  aria-description={
                    file.title ? t('Document title · {title}', { title: file.title }) : undefined
                  }
                  aria-current={file.id === selected || undefined}
                  onClick={() => select(file)}
                >
                  <ClassIcon node={file} size={13} />
                  <span>{file.relative}</span>
                  {file.title && (
                    <span className="memory-title" dir="auto" aria-hidden="true">
                      {file.title}
                    </span>
                  )}
                </button>
                {file.id === selected && inspector && !inspector.open && (
                  <button
                    className="memory-reopen"
                    aria-label={t('Open {name} in the inspector', { name: file.relative })}
                    onClick={() => select(file)}
                  >
                    {t('Open')}
                  </button>
                )}
              </div>
            ))}
            {!files.length && !truncated && <p>{t('No memory files found.')}</p>}
            {truncated && <p>{t('Listed in part')}</p>}
          </div>
        ))}
    </section>
  );
}

export function MemoryFilePath({ file, project }: { file: FileNode; project?: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="type-label memory memory-file-path"
        aria-haspopup="dialog"
        aria-label={t('Memory file path')}
        title={file.path}
        onClick={() => setOpen(true)}
      >
        <FolderSearch size={12} aria-hidden />
        {t('Memory')}
      </button>
      {open &&
        createPortal(
          <MemoryDetails
            path={file.path}
            project={project}
            leaf={file.relative}
            onClose={() => setOpen(false)}
          />,
          document.body,
        )}
    </>
  );
}

function MemoryDetails({
  path,
  project,
  leaf,
  association,
  onClose,
}: {
  path: string;
  project?: string;
  leaf?: string;
  association?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const inspector = useContext(InspectorContext);
  const [copied, setCopied] = useState<boolean>();
  return (
    <Modal
      title={association ? t('Memory folder and path') : t('Memory file path')}
      onClose={onClose}
      small
    >
      <div className="confirm-body memory-details">
        <strong className="memory-name">
          {project ? t('Claude Code memory · {project}', { project }) : t('Claude Code memory')}
        </strong>
        {leaf && (
          <div className="memory-leaf-name" dir="auto">
            {leaf}
          </div>
        )}
        {association && <p>{association}</p>}
        <details>
          <summary>{t('Path on disk')}</summary>
          <code dir="ltr" title={path}>
            {inspector?.shortPath(path) ?? path}
          </code>
        </details>
      </div>
      <footer className="modal-footer">
        <span role="status">
          {copied === undefined ? '' : copied ? t('Path copied') : t('Could not copy the path.')}
        </span>
        <div>
          <button
            data-autofocus
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(path);
                setCopied(true);
              } catch {
                setCopied(false);
              }
            }}
          >
            {t('Copy path')}
          </button>
        </div>
      </footer>
    </Modal>
  );
}

export type LaneData = { text: string };

export function LaneTitle({ data }: NodeProps<Node<LaneData>>) {
  return <span className="folder-lane">{data.text}</span>;
}

export type OutsideData = {
  groups: OutsideGroup[];
  names: Map<string, string>;
  open: (group: OutsideGroup) => void;
};
export function OutsideBox({ data }: NodeProps<Node<OutsideData>>) {
  return (
    <>
      <Handle
        type="target"
        id="missing"
        position={Position.Left}
        style={{ opacity: 0, pointerEvents: 'none' }}
      />
      <OutsideCard {...data} />
    </>
  );
}

export function OutsideCard(data: OutsideData) {
  const { t, plural, formatNumber } = useI18n();
  const first = data.groups[0];
  const broken = data.groups.length === 1 && first.kind === 'missing';
  const relation = broken && first.relations.length === 1 ? first.relations[0] : undefined;
  const origin = relation && relation.line > 0 && data.names.get(relation.source);
  const heading = origin
    ? t('From {name}', { name: origin })
    : broken
      ? t('Broken links')
      : t('Links from this folder');
  return (
    <section
      className={`file-tile outside-box${broken ? ' broken-links' : ''}`}
      aria-label={heading}
    >
      <div className="tile-name">
        <strong title={heading}>{heading}</strong>
      </div>
      {data.groups.map((group) => {
        const sources = group.sources.map((id) => data.names.get(id) ?? id);
        const label = outsideWord(t, group.kind, group.projects, group.base);
        return (
          <button
            key={`${group.kind}:${group.base?.path ?? ''}`}
            className="outside-group nodrag"
            data-kind={group.kind}
            title={`${label}: ${plural(group.relations.length, '{count} reference', '{count} references')}\n${group.targets.map((target) => target.label).join('\n')}`}
            onClick={() => data.open(group)}
          >
            <span className="outside-kind">
              {label} · {formatNumber(group.relations.length)}
            </span>
            {group.targets.slice(0, OUTSIDE_TARGETS_SHOWN).map((target) => (
              <span key={target.id} className="tile-path path-tail" title={target.id}>
                <bdi>
                  {relation?.raw && target.label.endsWith('/' + relation.raw)
                    ? relation.raw
                    : target.label}
                </bdi>
              </span>
            ))}
            {group.targets.length > OUTSIDE_TARGETS_SHOWN && (
              <span className="outside-more">
                {plural(
                  group.targets.length - OUTSIDE_TARGETS_SHOWN,
                  '+{count} other destination',
                  '+{count} other destinations',
                )}
              </span>
            )}
            <span className="outside-from">
              {origin && relation
                ? t('line {line}', { line: relation.line })
                : sources.length > 2
                  ? t('from {first}, {second} and {count} more', {
                      first: sources[0],
                      second: sources[1],
                      count: sources.length - 2,
                    })
                  : t('from {names}', { names: sources.join(', ') })}
            </span>
          </button>
        );
      })}
    </section>
  );
}

export type InboundData = {
  groups: InboundGroup[];
  names: Map<string, string>;
  open: (group: InboundGroup) => void;
};
export function InboundBox({ data }: NodeProps<Node<InboundData>>) {
  return <InboundCard {...data} />;
}

export function InboundCard(data: InboundData) {
  const { t, plural, formatNumber } = useI18n();
  return (
    <section className="file-tile outside-box inbound-box" aria-label={t('Links to this folder')}>
      <div className="tile-name">
        <strong>{t('Links to this folder')}</strong>
      </div>
      {data.groups.map((group) => {
        const targets = group.targets.map((id) => data.names.get(id) ?? id);
        const label = inboundWord(t, group.kind, group.projects);
        return (
          <button
            key={group.kind}
            className="inbound-group nodrag"
            data-kind={group.kind}
            title={`${label}: ${plural(group.relations.length, '{count} reference', '{count} references')}\n${group.sources.map((source) => source.label).join('\n')}`}
            onClick={() => data.open(group)}
          >
            <span className="outside-kind">
              {label} · {formatNumber(group.relations.length)}
            </span>
            {group.sources.slice(0, OUTSIDE_TARGETS_SHOWN).map((source) => (
              <span key={source.id} className="tile-path path-tail" title={source.id}>
                <bdi>{source.label}</bdi>
              </span>
            ))}
            {group.sources.length > OUTSIDE_TARGETS_SHOWN && (
              <span className="outside-more">
                {plural(
                  group.sources.length - OUTSIDE_TARGETS_SHOWN,
                  '+{count} other source',
                  '+{count} other sources',
                )}
              </span>
            )}
            {targets.length > 0 && (
              <span className="outside-from">
                {targets.length > 2
                  ? t('to {first}, {second} and {count} more', {
                      first: targets[0],
                      second: targets[1],
                      count: targets.length - 2,
                    })
                  : t('to {names}', { names: targets.join(', ') })}
              </span>
            )}
          </button>
        );
      })}
    </section>
  );
}

export type SummedData = {
  route: Route;
  source: FileNode;
  target: FileNode;
  open: (arrow: FolderArrow) => void;
  state: '' | 'lit' | 'faded';
  head: string;
};

export function SummedEdge(props: EdgeProps<Edge<SummedData>>) {
  const { plural, formatNumber } = useI18n();
  if (!props.data) return null;
  const { route, source, target, open, state, head } = props.data;
  const count = route.arrow.relations.length;
  const sentence = arrowSentence(plural, count, source, target);
  const box = route.label;
  return (
    <>
      <g
        className="folder-arrow"
        data-source={route.arrow.source}
        data-target={route.arrow.target}
        data-shape={route.shape}
        data-count={count}
        data-waits={route.waits ? '' : undefined}
      >
        <title>{sentence}</title>
        <BaseEdge
          id={props.id}
          path={route.d}
          markerEnd={head}
          style={props.style}
          interactionWidth={10}
        />
      </g>
      {box && (
        <EdgeLabelRenderer>
          <button
            className={`relation-bundle folder-arrow-count nodrag nopan ${state}${box.quiet ? ' quiet' : ''}`}
            data-arrow={`${route.arrow.source}>${route.arrow.target}`}
            style={{
              width: box.width,
              height: box.height,
              transform: `translate(-50%, -50%) translate(${box.x}px,${box.y}px)`,
            }}
            title={sentence}
            aria-label={sentence}
            onClick={(event) => {
              event.stopPropagation();
              open(route.arrow);
            }}
          >
            {formatNumber(count)}
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export function ArrowHead({ id }: { id: string }) {
  const half = ARROW_HEAD / 2;
  return (
    <svg className="folder-arrow-head" aria-hidden="true" width="0" height="0">
      <defs>
        <marker
          id={id}
          viewBox={`0 ${-half} ${ARROW_HEAD} ${ARROW_HEAD}`}
          markerWidth={ARROW_HEAD}
          markerHeight={ARROW_HEAD}
          refX={1}
          refY={0}
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d={`M 0,${-half} L ${ARROW_HEAD},0 L 0,${half} Z`} />
        </marker>
      </defs>
    </svg>
  );
}

export function LaneRoom() {
  return <span className="folder-lane-room" aria-hidden="true" />;
}

export function LooseRule({ data }: NodeProps<Node<{ count: number }>>) {
  const { plural } = useI18n();
  if (data.count)
    return (
      <span className="folder-loose-heading">
        <ArrowDown size={12} aria-hidden />
        {plural(data.count, '{count} item without arrows', '{count} items without arrows')}
      </span>
    );
  return <span className="folder-loose-rule" aria-hidden="true" />;
}

export type FolderEvidence = {
  title: string;
  from?: string;
  to?: string;
  fromPath?: string;
  toPath?: string;
  origin?: string;
  relations: Relation[];
};
const PAGE = 50;

function FolderRows<T>({
  title,
  rows,
  render,
}: {
  title: string;
  rows: T[];
  render: (row: T) => ReactNode;
}) {
  const { t, formatNumber } = useI18n();
  const [shown, setShown] = useState(8);
  if (!rows.length) return null;
  const left = rows.length - shown;
  return (
    <section className="folder-rows">
      <h3>
        {title} <span>· {formatNumber(rows.length)}</span>
      </h3>
      {rows.slice(0, shown).map(render)}
      {left > 0 && (
        <button className="load-more" onClick={() => setShown(shown + PAGE)}>
          {t('Show {count} more · {left} left', { count: Math.min(PAGE, left), left })}
        </button>
      )}
    </section>
  );
}

export function FolderContents({
  model,
  folder,
  onSelect,
  onReference,
}: {
  model: Model;
  folder: FileNode;
  onSelect: (id: string) => void;
  onReference: (id: string) => void;
}) {
  const { t, plural, formatNumber } = useI18n();
  const { items, inbound } = folderSums(model, folder.path);
  return (
    <>
      <FolderRows
        title={t('Files and folders')}
        rows={items}
        render={(item) => (
          <button
            key={item.id}
            className="folder-row"
            title={item.node.path}
            aria-label={t('Open {name}', { name: item.node.name })}
            onClick={() => onSelect(item.id)}
          >
            {item.folder ? <Folder size={14} /> : <ClassIcon node={item.node} />}
            <bdi>{item.node.name}</bdi>
            {item.folder && item.node.listing !== 'unread' && (
              <small>{plural(item.files, '{count} file', '{count} files')}</small>
            )}
          </button>
        )}
      />
      <FolderRows
        title={t('Links to this folder')}
        rows={inbound.flatMap((group) => group.relations)}
        render={(edge) => {
          const source = writtenPath(model, edge.source);
          const target =
            edge.target === folder.path ? folder.name : edge.target.slice(folder.path.length + 1);
          const label = t('Open {source} at line {line}, linking to {target}', {
            source,
            line: formatNumber(edge.line),
            target,
          });
          return (
            <button
              key={edge.id}
              className="folder-row folder-reference"
              title={label}
              aria-label={label}
              onClick={() => onReference(edge.id)}
            >
              <bdi>{source}</bdi>
              <small>{t('line {line}', { line: formatNumber(edge.line) })}</small>
              <ArrowRight size={13} aria-hidden />
              <bdi>{target}</bdi>
            </button>
          );
        }}
      />
    </>
  );
}

export function FolderEvidenceList({
  evidence,
  place,
  onEdge,
  onClose,
}: {
  evidence: FolderEvidence;
  place: (path: string) => string;
  onEdge: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [shown, setShown] = useState(PAGE);
  const left = evidence.relations.length - shown;
  const opener = useRef<{ element: HTMLElement | null; arrow: string | null }>({
    element: null,
    arrow: null,
  });
  useEffect(() => {
    const element = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    opener.current = { element, arrow: element?.dataset.arrow ?? null };
  }, []);
  const close = useCallback(() => {
    const { element, arrow } = opener.current;
    onClose();
    requestAnimationFrame(() => {
      const target = element?.isConnected
        ? element
        : arrow
          ? document.querySelector<HTMLElement>(`[data-arrow="${CSS.escape(arrow)}"]`)
          : null;
      target?.focus();
    });
  }, [onClose]);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault();
      close();
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [close]);
  return (
    <section className="canvas-evidence-picker" aria-label={t('References of the arrow')}>
      <header>
        <strong>{evidence.title}</strong>
        <button aria-label={t('Close the references of the arrow')} onClick={close}>
          <X size={15} />
        </button>
      </header>
      {evidence.from !== undefined && (
        <p title={evidence.fromPath ?? evidence.from}>{evidence.from}</p>
      )}
      {evidence.to !== undefined && <p title={evidence.toPath ?? evidence.to}>→ {evidence.to}</p>}
      <div>
        {evidence.relations.slice(0, shown).map((edge) => {
          const excerpt = edge.evidence;
          return (
            <button key={edge.id} onClick={() => onEdge(edge.id)}>
              <strong>
                {edge.origin === evidence.origin
                  ? t('line {line}', { line: String(edge.line) })
                  : t('{file} · line {line}', {
                      file: place(edge.origin),
                      line: String(edge.line),
                    })}
              </strong>
              <small>{relationKinds[edge.kind] || edge.kind}</small>
              <span className="evidence-excerpt" title={excerpt}>
                {excerpt}
              </span>
            </button>
          );
        })}
        {left > 0 && (
          <button className="load-more" onClick={() => setShown((value) => value + PAGE)}>
            {t('Show {count} more · {left} left', { count: Math.min(PAGE, left), left })}
          </button>
        )}
      </div>
    </section>
  );
}
