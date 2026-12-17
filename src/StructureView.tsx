import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, ChevronRight, CornerLeftUp, Folder, Link2Off } from 'lucide-react';
import type { FileNode, Model } from './types';
import { analyzedExtensions, isCountedFile, isFile, kinds, outsideInventory } from './types';
import { dirname } from './scopeNavigation';
import { ItemDecorationsContext } from './itemDecorations';
import { plural, t, useI18n } from './i18n';
import { listingCauses, omittedAtLeast } from './partialReading';
import { ClassIcon, DeletedFile } from './fileClasses';
import { joinList } from './observations';
import { referenceCounts } from './folderMap';
import './structure.css';

const PAGE = 200;
const inventoried = (node: FileNode) =>
  (isFile(node) || node.kind === 'directory') && !outsideInventory.has(node.status);
const extension = (name: string) =>
  name.includes('.') ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';

function readingState(node: FileNode) {
  if (node.kind === 'symlink' || node.analysis === 'parsed') return null;
  if (node.analysis === 'partial')
    return {
      label: t('partly read'),
      title: t('Text partly read: the limits are in the Audit.'),
    };
  if (node.skippedBy === 'unreadable')
    return {
      label: t('read failure'),
      title: t('Read failure: {reason} (see the Audit).', { reason: unreadReason(node) }),
    };
  if (node.analysis === 'skipped' || node.skippedBy)
    return {
      label: t('not read'),
      title: t('Not read: {reason} (see the Audit).', { reason: unreadReason(node) }),
    };
  return {
    label: t('other type'),
    title: t('Other type ({extension}): references are looked for only in {extensions}.', {
      extension: extension(node.name) || t('no extension'),
      extensions: analyzedExtensions.join(', '),
    }),
  };
}

function unreadReason(node: FileNode) {
  return node.skippedBy === 'size'
    ? t('larger than the size limit')
    : node.skippedBy === 'budget'
      ? t('beyond the text budget of the scan')
      : node.skippedBy === 'unreadable'
        ? t('failed to open, list or decode')
        : t('size limit or text budget');
}

function listingState(node: FileNode | undefined, bounded: boolean) {
  if (!node || node.kind !== 'directory') return null;
  if (node.listing !== 'unread' && node.listing !== 'partial') return null;
  const omitted = node.omitted ?? 0;
  const atLeast = omittedAtLeast(node);
  const minimum = [
    ...(bounded && omitted
      ? [t('The number is a minimum: the count beyond the limit also stopped.')]
      : []),
    ...(atLeast
      ? [
          t(
            'The number is a minimum: what is inside a folder with an unreadable name is not counted.',
          ),
        ]
      : []),
  ];
  const { limit, unreadable } = listingCauses(node);
  const see = t('see the folder observation');
  const limitWords = t(
    'There may be observations missing here, and references into it are checked for existence only.',
  );
  if (node.listing === 'unread') {
    const main = !unreadable
      ? t(
          'The item limit stopped before this folder: nothing in it was listed or read. {limitWords}',
          { limitWords },
        )
      : limit
        ? t(
            'Nothing in this folder entered the scan: there is a name that is not valid UTF-8 ({see}), and the item limit left the rest out. {limitWords}',
            { see, limitWords },
          )
        : t(
            'Nothing in this folder entered the scan: the reader could not read the folder or the names in it ({see}). There may be observations missing here.',
            { see },
          );
    return {
      label: !omitted
        ? t('not read', { context: 'folder' })
        : atLeast
          ? plural(
              omitted,
              'not read · at least {count} item on disk',
              'not read · at least {count} items on disk',
            )
          : plural(omitted, 'not read · {count} item on disk', 'not read · {count} items on disk'),
      title: [main, ...minimum].join(' '),
    };
  }
  const main = !unreadable
    ? t(
        'The item limit stopped in the middle of this folder: part of the items was neither listed nor read. {limitWords}',
        { limitWords },
      )
    : limit
      ? t(
          'Part of the items in this folder was left out of the scan: the item limit stopped in the middle of it, and there is a name that is not valid UTF-8 ({see}). {limitWords}',
          { see, limitWords },
        )
      : t(
          'There is a name in this folder that is not valid UTF-8: that item was left out of the scan ({see}). There may be observations missing here.',
          { see },
        );
  return {
    label: atLeast
      ? plural(
          omitted,
          'partly read · at least {count} item left out',
          'partly read · at least {count} items left out',
        )
      : plural(
          omitted,
          'partly read · {count} item left out',
          'partly read · {count} items left out',
        ),
    title: [main, ...minimum].join(' '),
  };
}

function Cut({
  as: Tag = 'span',
  className,
  text,
  note,
}: {
  as?: 'span' | 'em';
  className: string;
  text: string;
  note?: string;
}) {
  const [cut, setCut] = useState(false);
  const title = cut ? (note ? `${text}\n${note}` : text) : note;
  return (
    <Tag
      className={className}
      title={title || undefined}
      onMouseEnter={(event) =>
        setCut(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)
      }
    >
      {text}
    </Tag>
  );
}

function Listing({ state, title }: { state: { label: string; title: string }; title?: string }) {
  return (
    <span className="structure-listing" title={title ?? state.title}>
      {state.label}
    </span>
  );
}

export function Count({
  value,
  label,
  title,
  missing = 0,
  folder = false,
}: {
  value: number | null;
  folder?: boolean;
  label: string;
  title?: string;
  missing?: number;
}) {
  const { formatNumber, plural, t } = useI18n();
  const description = missing
    ? [label, plural(missing, '{count} missing target', '{count} missing targets')].join(' · ')
    : label;
  return (
    <span
      className={`structure-count${value ? '' : ' is-zero'}`}
      title={missing || folder ? description : title}
    >
      <span aria-hidden="true">
        {value === null ? '–' : formatNumber(value)}
        {folder && !missing && value !== null && value > 0 && value < 1000 && (
          <span className="structure-outside"> {t('outside')}</span>
        )}
        {missing > 0 && (
          <span className={`structure-missing${missing > 9 || (value ?? 0) > 9 ? ' compact' : ''}`}>
            <span> · {plural(missing, '{count} missing', '{count} missing')}</span>
            <span>
              <Link2Off size={12} />
              {formatNumber(missing)}
            </span>
          </span>
        )}
      </span>
      <span className="visually-hidden">{description}</span>
    </span>
  );
}

export default function StructureView({
  project,
  model,
  directory,
  highlight,
  onSelect,
}: {
  project: string;
  model: Model;
  directory: string;
  highlight?: string;
  onSelect: (id: string) => void;
}) {
  const { t, plural } = useI18n();
  const { marker, folderMarker, include, git } = useContext(ItemDecorationsContext);
  const { files: gitFiles, deletions } = git?.get(project) ?? {};
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [limits, setLimits] = useState<Record<string, number>>({});
  const list = useRef<HTMLDivElement>(null);
  const children = useMemo(() => {
    const map = new Map<string, FileNode[]>();
    for (const node of model.nodes)
      if (inventoried(node)) {
        const parent = dirname(node.path);
        const siblings = map.get(parent);
        if (siblings) siblings.push(node);
        else map.set(parent, [node]);
      }
    for (const items of map.values())
      items.sort(
        (a, b) =>
          Number(b.kind === 'directory') - Number(a.kind === 'directory') ||
          a.name.localeCompare(b.name),
      );
    return map;
  }, [model.nodes]);
  const keptFolders = useMemo(() => {
    if (!include) return null;
    const folders = new Set<string>();
    for (const node of model.nodes)
      if (inventoried(node) && node.kind !== 'directory' && include(node))
        for (let path = dirname(node.path); path && !folders.has(path); path = dirname(path))
          folders.add(path);
    return folders;
  }, [model.nodes, include]);
  const shown = (node: FileNode) =>
    !include || (node.kind === 'directory' ? !!keptFolders?.has(node.path) : include(node));
  const filtered = useMemo(() => {
    if (!include) return null;
    let kept = 0,
      total = 0;
    for (const node of model.nodes)
      if (inventoried(node) && isCountedFile(node) && node.path.startsWith(`${directory}/`)) {
        total++;
        if (include(node)) kept++;
      }
    return { kept, total };
  }, [model.nodes, include, directory]);
  useEffect(() => {
    if (!highlight) return;
    const frame = requestAnimationFrame(() =>
      [...(list.current?.querySelectorAll<HTMLElement>('[data-structure-id]') || [])]
        .find((element) => element.dataset.structureId === highlight)
        ?.scrollIntoView({ block: 'nearest' }),
    );
    return () => cancelAnimationFrame(frame);
  }, [highlight, directory]);
  const isRoot = model.roots.some((root) => root.path === directory);
  const parent = dirname(directory);
  const top = (children.get(directory) || []).filter(shown);
  const label = directory.split('/').at(-1) || directory;
  const bounded = model.stats?.inventory?.lookupComplete === false;
  const here = listingState(
    model.nodes.find((node) => node.id === directory),
    bounded,
  );
  function toggle(path: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }
  function row(node: FileNode, depth: number): ReactNode {
    const folder = node.kind === 'directory';
    const open = folder && expanded.has(node.path);
    const state = folder ? null : readingState(node);
    const git = gitFiles?.get(node.path);
    const link = node.kind === 'symlink';
    const reads = !link && (!state || node.analysis === 'partial');
    const { out, into, missing } = referenceCounts(model, node);
    const entries = folder
      ? (children.get(node.path) || [])
          .filter((child) => child.kind === 'entry')
          .map((child) => child.name)
      : [];
    const ownEntry = entries.length ? t('own instructions') : '';
    const items = folder ? (children.get(node.path) || []).filter(shown).length : 0;
    const itemsText = items ? plural(items, '{count} item', '{count} items') : t('empty');
    const listing = listingState(node, bounded);
    const kind = folder || node.kind === 'file' ? null : kinds[node.kind] || node.kind;
    return (
      <li key={node.id}>
        <div
          className={`structure-row ${folder ? 'is-folder' : `is-file kind-${node.kind}`}${state || link ? ' is-unanalysed' : ''}${highlight === node.id ? ' is-selected' : ''}`}
          data-structure-id={node.id}
          style={{ paddingLeft: 8 + depth * 18 }}
          onClick={
            folder
              ? undefined
              : (event) => {
                  if (!(event.target as Element).closest('button, a, input')) onSelect(node.id);
                }
          }
        >
          <span className="structure-name">
            {folder ? (
              <button
                className="structure-toggle"
                aria-expanded={open}
                aria-label={
                  open
                    ? t('Hide contents of {name}', { name: node.name })
                    : t('Show contents of {name}', { name: node.name })
                }
                title={open ? t('Hide contents') : t('Show contents here')}
                onClick={() => toggle(node.path)}
              >
                {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              </button>
            ) : (
              <span className="structure-spacer" />
            )}
            <button
              className="structure-open"
              aria-label={git ? `${node.name}, ${git.label}` : undefined}
              aria-description={git?.description}
              title={`${node.path}${folder && !listing ? ` · ${itemsText}` : ''}`}
              aria-current={highlight === node.id ? 'true' : undefined}
              onClick={() => onSelect(node.id)}
            >
              {folder ? <Folder size={15} /> : <ClassIcon node={node} size={15} />}
              <span>{node.name}</span>
            </button>
            {git && (
              <small className="git-file-status" aria-hidden title={git.description}>
                {git.label}
              </small>
            )}
            {folder &&
              (listing ? (
                <Listing
                  state={listing}
                  title={`${plural(items, '{count} item', '{count} items')}. ${listing.title}`}
                />
              ) : (
                <Cut className="structure-items" text={itemsText} />
              ))}
          </span>
          <span className="structure-class">
            {folder ? (
              entries.length > 0 && (
                <Cut
                  as="em"
                  className="structure-own-entry"
                  text={ownEntry}
                  note={t('Folder with its own instructions: {names}', {
                    names: joinList(entries),
                  })}
                />
              )
            ) : (
              <>
                {kind && <Cut className={`structure-kind ${node.kind}`} text={kind} />}
                {state && <Cut className="structure-state" text={state.label} note={state.title} />}
              </>
            )}
          </span>
          <Count
            folder={folder}
            value={reads ? out : null}
            missing={reads ? missing : 0}
            label={
              folder
                ? plural(
                    out,
                    'references {count} file outside the folder',
                    'references {count} files outside the folder',
                  )
                : reads
                  ? plural(out, 'points to {count} file', 'points to {count} files')
                  : t('points to: {state}', { state: state?.label ?? t('not followed') })
            }
          />
          <Count
            folder={folder}
            value={into}
            label={
              folder
                ? plural(
                    into,
                    'referenced by {count} file outside the folder',
                    'referenced by {count} files outside the folder',
                  )
                : plural(into, 'referenced by {count} file', 'referenced by {count} files')
            }
          />
          <span className="structure-marker" data-slot="marker">
            {folder ? folderMarker?.(node) : marker?.(node)}
          </span>
        </div>
        {open && <ul className="structure-list">{rows(node.path, depth + 1)}</ul>}
      </li>
    );
  }
  function rows(folder: string, depth: number): ReactNode[] {
    const items = (children.get(folder) || []).filter(shown);
    const limit = limits[folder] ?? PAGE;
    const rendered = items.slice(0, limit).map((node) => row(node, depth));
    const removed = deletions?.get(folder) ?? [];
    const total = items.length + removed.length;
    for (const path of removed.slice(0, Math.max(0, limit - items.length))) {
      rendered.push(
        <li
          className="structure-deletion"
          key={'deleted:' + path}
          title={path}
          style={{ paddingLeft: 36 + depth * 18 }}
        >
          <DeletedFile name={path.slice(folder.length + 1)} />
        </li>,
      );
    }
    if (total > limit)
      rendered.push(
        <li key="more">
          <button
            className="structure-more"
            style={{ marginLeft: 8 + depth * 18 }}
            onClick={() => setLimits((previous) => ({ ...previous, [folder]: limit + PAGE }))}
          >
            {t('Show {count} more · {left} left', {
              count: Math.min(PAGE, total - limit),
              left: total - limit,
            })}
          </button>
        </li>,
      );
    return rendered;
  }
  return (
    <div
      className="structure-view"
      ref={list}
      aria-label={t('Structure of {name}', { name: label })}
      role="region"
    >
      <div className="structure-columns">
        <div className="structure-grid">
          <span className="structure-summary">
            {filtered && (
              <span>
                {t('{files} (of {total})', {
                  files: plural(filtered.kept, '{count} file', '{count} files'),
                  total: filtered.total,
                })}
              </span>
            )}
            {here && <Listing state={here} />}
          </span>
          <span className="structure-heading is-class" aria-hidden="true">
            {t('Class')}
          </span>
          <span
            className="structure-heading is-number"
            aria-hidden="true"
            title={t('Distinct files the item points to, not counting the file itself')}
          >
            {t('Points to')}
          </span>
          <span
            className="structure-heading is-number"
            aria-hidden="true"
            title={t('Distinct files that reference the item, not counting the file itself')}
          >
            {t('Referenced by')}
          </span>
          <span
            className="structure-heading is-number"
            aria-hidden="true"
            title={t(
              'Problems and warnings of the Audit about the item; on a folder, about the files inside it',
            )}
          >
            {t('Observations')}
          </span>
        </div>
      </div>
      <ul className="structure-list structure-root">
        {!isRoot && parent && (
          <li>
            <button
              className="structure-up"
              title={parent}
              aria-label={t('Folder above: {name}', { name: parent.split('/').at(-1) ?? '' })}
              onClick={() => onSelect(parent)}
            >
              <CornerLeftUp size={14} />
              <small>{parent.split('/').at(-1)}</small>
            </button>
          </li>
        )}
        {rows(directory, 0)}
      </ul>
      {!top.length && !deletions?.has(directory) && (
        <p className="structure-empty">
          {include && children.get(directory)?.length
            ? t('No item of this class filter in this folder.')
            : here
              ? t('Folder {label}. {details}', { label: here.label, details: here.title })
              : t('Empty folder.')}
        </p>
      )}
    </div>
  );
}
