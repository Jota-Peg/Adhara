import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CircleHelp, FileDiff, GitBranch, RefreshCw } from 'lucide-react';
import { api, ApiError, editLimits } from './api';
import { Modal } from './Dialogs';
import { DiffList, useCopy, type Editing } from './FileEditor';
import { editRoot, notEditable, diffLines } from './editing';
import { useI18n } from './i18n';
import { namedPath, writtenPath } from './tracePath';
import type { CommitReceipt, FileNode, Issue, Model, Root } from './types';
import { observationEdge } from './AuditPanel';
import { nodeIndex, projectOf } from './observations';
import './file-actions.css';

async function gitRead<T>(route: 'git/changes' | 'git/preview', data: Record<string, unknown>) {
  try {
    return await api<T>(route, data);
  } catch (error) {
    if (error instanceof ApiError || !(error instanceof TypeError)) throw error;
    await new Promise((resolve) => setTimeout(resolve, 450));
    return api<T>(route, data);
  }
}

export function GitHelp({ reason }: { reason: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<'hint' | 'details' | null>(null);
  const details = t(
    'You can edit and save without Git. To commit, open a project in a Git repository.',
  );
  return (
    <button
      type="button"
      className="git-unavailable"
      aria-label={t('No Git')}
      aria-expanded={open === 'details'}
      aria-description={open === 'details' ? reason + '. ' + details : reason}
      onMouseEnter={() => setOpen((previous) => previous ?? 'hint')}
      onMouseLeave={(event) => {
        if (document.activeElement !== event.currentTarget) setOpen(null);
      }}
      onFocus={() => setOpen('hint')}
      onBlur={() => setOpen(null)}
      onClick={() => setOpen((previous) => (previous === 'details' ? null : 'details'))}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(null);
      }}
    >
      <span>{t('No Git')}</span>
      {open && (
        <span role="tooltip">
          {reason}
          {open === 'details' && <span>{details}</span>}
        </span>
      )}
    </button>
  );
}

export function canDelete(node: FileNode) {
  const limits = editLimits();
  if (
    !limits ||
    node.status !== 'resolved' ||
    ['directory', 'unresolved', 'symlink'].includes(node.kind)
  )
    return false;
  if (node.listRoot) return !notEditable(node, limits);
  return (
    !!node.root &&
    (node.bytes ?? 0) <= limits.maxBytes &&
    !['.git', 'protected-paths.txt'].includes(node.name.toLowerCase())
  );
}

export function EditLinkButton({
  issue,
  model,
  project,
  editing,
  onOpen,
  disabled,
  beforeCommit,
}: {
  issue: Issue;
  model: Model;
  project?: string;
  editing: Editing;
  onOpen: () => void;
  disabled?: boolean;
  beforeCommit?: boolean;
}) {
  const { t } = useI18n();
  const source = issue.node && nodeIndex(model).get(issue.node);
  const limits = editLimits();
  // The line number belongs to the last scan. A draft can have a different
  // target at the same offset, so leave draft navigation to the inspector.
  if (
    !source ||
    !issue.line ||
    !project ||
    !model.editing[project] ||
    source.listRoot ||
    projectOf(model.roots, source.path)?.path !== project ||
    !limits ||
    notEditable(source, limits)
  )
    return null;
  const draft = editing.store.get(source.path);
  if (draft?.dirty || draft?.busy || draft?.conflict) return null;
  const description = t('Edit {name} at line {line}', { name: source.name, line: issue.line });
  return (
    <button
      type="button"
      disabled={disabled}
      title={description}
      aria-description={description}
      onClick={() => {
        onOpen();
        if (draft?.open) editing.toggleMarks(source.path, false);
        else void editing.start(source.path);
      }}
    >
      {beforeCommit ? t('Edit link before commit') : t('Edit link')}
    </button>
  );
}

export function DeleteDialog({
  file,
  editing,
  model,
  noteDraft,
  onDelete,
  onClose,
  onRescan,
}: {
  file: FileNode;
  editing: Editing;
  model: Model;
  noteDraft: boolean;
  onDelete: (sha256: string, permit?: string) => Promise<void>;
  onClose: () => void;
  onRescan: () => void;
}) {
  const { t, plural } = useI18n();
  const { path, name } = file;
  const [onceRoot] = useState(() => {
    const root = editRoot(model, path);
    return root && !model.editing[root] ? root : undefined;
  });
  const [authorized, setAuthorized] = useState(!onceRoot);
  type Review = { sha256: string; inLastCommit?: boolean; staged?: boolean; permit?: string };
  const [review, setReview] = useState<Review>();
  const { sha256: version, inLastCommit, staged, permit } = review ?? {};
  const project = model.roots.find((root) => root.path === file.root);
  const ambiguous =
    !project || model.roots.some((root) => root !== project && root.name === project.name);
  const shortPath = file.listRoot || ambiguous ? path : namedPath(model, path);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const draft = useSyncExternalStore(editing.store.subscribe, () => editing.store.get(path));
  const base = draft?.open || draft?.dirty ? draft.baseSha256 : file.sha256;
  const sources = useMemo(() => {
    const lines = new Map<string, Set<number>>();
    for (const edge of model.edges) {
      if (edge.target !== path || edge.source === path || edge.kind === 'scope') continue;
      let at = lines.get(edge.origin);
      if (!at) lines.set(edge.origin, (at = new Set()));
      if (edge.line > 0) at.add(edge.line);
    }
    return [...lines];
  }, [model.edges, path]);
  useEffect(() => {
    if (!authorized) return;
    let current = true;
    let issued: string | undefined;
    const revoke = () => {
      if (issued) void api('edit/delete/cancel', { permit: issued }).catch(() => {});
    };
    api<Review>('edit/delete/preview', { path, onceRoot }).then(
      (result) => {
        issued = result.permit;
        if (!current) revoke();
        else if (onceRoot && !issued) setError(t('Review the deletion again.'));
        else setReview(result);
      },
      (e: Error) => {
        if (current) setError(e.message);
      },
    );
    return () => {
      current = false;
      revoke();
    };
  }, [path, onceRoot, authorized]);
  const problem =
    error ||
    (version && base && base !== version
      ? t('The file has changed. Review the new version before deleting.')
      : '');
  const close = () => {
    if (!pending) onClose();
  };
  if (!authorized)
    return (
      <Modal key="allow-once" small title={t('Allow a one-time deletion?')} onClose={close}>
        <div className="confirm-body file-deletion">
          <code dir="ltr" title={path}>
            {shortPath}
          </code>
          <p>
            {t(
              'This permission covers only this file. Editing stays off. You can review the impact and cancel in the next step.',
            )}
          </p>
        </div>
        <footer className="modal-footer">
          <span />
          <div>
            <button data-autofocus onClick={close}>
              {t('Cancel')}
            </button>
            <button className="primary" onClick={() => setAuthorized(true)}>
              {t('Allow once')}
            </button>
          </div>
        </footer>
      </Modal>
    );
  return (
    <Modal
      key="confirm-deletion"
      small
      title={name.length > 40 ? t('Delete file') : t('Delete {name}?', { name })}
      onClose={close}
    >
      <div className="confirm-body file-deletion">
        <code dir="ltr" title={path}>
          {shortPath}
        </code>
        {file.kind === 'entry' && (
          <p className="file-impact">
            {t(
              'This file contains instructions for agents. Deleting it can change their behavior.',
            )}
          </p>
        )}
        <p>{t('This permanently deletes the file from disk. Adhara cannot undo it.')}</p>
        {file.root && !file.listRoot && model.gitRoots?.includes(file.root) && (
          <p>
            {staged
              ? t(
                  'This file has staged changes in Git. Deleting it leaves those changes staged. Any edits since staging will be lost.',
                )
              : inLastCommit === true
                ? t(
                    'The last commit contains this file. Git can restore that version. Later edits will be lost.',
                  )
                : inLastCommit === false
                  ? t('This file is not in the last commit. Git may have no copy.')
                  : t(
                      'If the file is in the last commit, you can recover that version with Git. Later edits will be lost.',
                    )}
          </p>
        )}
        {file.root && !file.listRoot && !model.gitRoots?.includes(file.root) && (
          <p>{t('Adhara keeps no backup. Git recovery is unavailable in this project.')}</p>
        )}
        {sources.length > 0 && (
          <p className="file-impact">
            {plural(
              sources.length,
              '{count} other file links here. Its links will break.',
              '{count} other files link here. Their links will break.',
            )}
            {sources.slice(0, 3).map(([source, lines]) => {
              const sorted = [...lines].sort((a, b) => a - b);
              return (
                <span key={source} className="impact-source">
                  <code title={source} dir="ltr">
                    {writtenPath(model, source)}
                  </code>
                  {!!sorted.length && (
                    <span>
                      {sorted
                        .slice(0, 3)
                        .map((line) => t('line {line}', { line }))
                        .join(', ')}
                      {sorted.length > 3 && '…'}
                    </span>
                  )}
                </span>
              );
            })}
            {sources.length > 3 && '…'}
          </p>
        )}
        {model.notes[path] && <p>{t('The saved note stays with this path.')}</p>}
        {(draft?.dirty || noteDraft) && (
          <p className="file-impact">
            {t('Unsaved edits and note drafts for this file will be lost.')}
          </p>
        )}
        {problem && (
          <p className="error" role="alert">
            {problem}
          </p>
        )}
      </div>
      <footer className="modal-footer">
        <span role="status">{!version && !problem ? t('Checking the file…') : ''}</span>
        <div>
          <button data-autofocus disabled={pending} onClick={close}>
            {t('Cancel')}
          </button>
          {problem ? (
            <button
              onClick={() => {
                onClose();
                onRescan();
              }}
            >
              {t('Rescan')}
            </button>
          ) : (
            <button
              className="danger"
              disabled={!version || pending || !!draft?.busy}
              onClick={async () => {
                setPending(true);
                try {
                  if (version) await onDelete(version, permit);
                } catch (e) {
                  setError(
                    permit && e instanceof ApiError && e.code === 'edit-not-granted'
                      ? t('Review the deletion again.')
                      : (e as Error).message,
                  );
                  setPending(false);
                }
              }}
            >
              {pending ? t('Deleting…') : t('Delete file')}
            </button>
          )}
        </div>
      </footer>
    </Modal>
  );
}

export type GitChanges = {
  otherChanges: number;
  branch: string;
  revision: string;
  files: {
    path: string;
    status: 'added' | 'modified' | 'deleted';
    staged: boolean;
    partial: boolean;
    suggested?: boolean;
  }[];
};

function Preview({
  deleted,
  root,
  path,
  revision,
}: {
  root: string;
  path: string;
  revision: string;
  deleted: boolean;
}) {
  const { t } = useI18n();
  const [diff, setDiff] = useState<{
    first: ReturnType<typeof diffLines>;
    staged: boolean;
    later?: ReturnType<typeof diffLines>;
  }>();
  const [retry, setRetry] = useState(0);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    gitRead<{ before: string; after: string; staged?: string } | { unavailable: true }>(
      'git/preview',
      {
        root,
        path,
        revision,
      },
    ).then(
      (result) => {
        if (!current) return;
        if ('unavailable' in result)
          setError(t('Preview is available for UTF-8 text up to 256 KiB.'));
        else {
          const { before, staged, after } = result;
          setDiff({
            first: diffLines(before, staged ?? after),
            staged: staged !== undefined,
            later: staged !== undefined && staged !== after ? diffLines(staged, after) : undefined,
          });
        }
      },
      (e: Error) => {
        if (!current) return;
        setOffline(!(e instanceof ApiError));
        setError(
          e instanceof ApiError
            ? e.message
            : t('Could not reach Adhara to read the changes. No files were changed.'),
        );
      },
    );
    return () => {
      current = false;
    };
  }, [root, path, revision, t, retry]);
  return (
    <section className="commit-diff" aria-label={t('File differences')}>
      <code dir="ltr" title={path}>
        {path.slice(root.length + 1)}
      </code>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : diff ? (
        <>
          {diff.staged && (
            <strong>{diff.later ? t('Staged changes') : t('Staged changes · matches disk')}</strong>
          )}
          <DiffList
            diff={diff.first}
            deleted={deleted && !diff.later}
            label={diff.staged ? t('Staged changes') : t('File differences')}
            headers={diff.staged ? 'staged' : 'disk'}
          />
          {diff.later && (
            <>
              <strong>{t('Unstaged changes')}</strong>
              <DiffList
                deleted={deleted}
                diff={diff.later}
                label={t('Unstaged changes')}
                headers="unstaged"
              />
            </>
          )}
        </>
      ) : (
        <p role="status">{t('Checking Git changes…')}</p>
      )}
      {offline && (
        <button
          onClick={() => {
            setOffline(false);
            setError('');
            setRetry((n) => n + 1);
          }}
        >
          {t('Try again')}
        </button>
      )}
    </section>
  );
}

function linksToDeletedFiles(model: Model, files: CommitReceipt['files']) {
  const removed = new Set(
    files.filter((file) => file.status === 'deleted').map((file) => file.path),
  );
  const links: { issue: Issue; source: string; target: string }[] = [];
  if (!removed.size) return links;
  for (const issue of model.issues) {
    if (issue.code !== 'broken' || !issue.node || !issue.line) continue;
    const target = observationEdge(model, issue)?.target;
    if (target && removed.has(target))
      links.push({ issue, source: writtenPath(model, issue.node), target });
  }
  return links;
}

export function CommitDetails({
  model,
  receipt,
  project,
  onClose,
  onCompare,
  onBack,
}: {
  model: Model;
  receipt: CommitReceipt;
  project: Root;
  onClose: () => void;
  onCompare?: () => void;
  onBack?: () => void;
}) {
  const { t, plural } = useI18n();
  const { copy, copied, failed } = useCopy();
  const labels = { added: t('Added file'), modified: t('Modified'), deleted: t('Deleted') };
  const missing = linksToDeletedFiles(model, receipt.files).length;
  return (
    <Modal
      title={t('Local commit · {project}', { project: project.name })}
      wide
      onClose={onClose}
      onEscape={onBack}
    >
      <div className="commit-body commit-receipt">
        <strong>
          <GitBranch size={16} aria-hidden />
          {t('Committed {hash} to {branch}', {
            hash: receipt.hash.slice(0, 8),
            branch: receipt.branch,
          })}
        </strong>
        <code>{receipt.message}</code>
        <div>
          {plural(receipt.files.length, '{count} file committed', '{count} files committed')}
          <div className="commit-files">
            {receipt.files.map(({ path, status }) => (
              <div className="commit-row" key={path}>
                <code dir="ltr">{path.slice(project.path.length + 1)}</code>
                <span>{labels[status]}</span>
              </div>
            ))}
          </div>
        </div>
        {receipt.remaining > 0 && (
          <span>
            {receipt.remainingStaged
              ? t('{file} was left staged', { file: receipt.remainingStaged })
              : plural(
                  receipt.remaining,
                  '{count} file not committed',
                  '{count} files not committed',
                )}
          </span>
        )}
        {missing > 0 && (
          <span className="commit-impact">
            {plural(
              missing,
              '{count} broken link in the current scan',
              '{count} broken links in the current scan',
            )}
          </span>
        )}
        <div className="commit-id">
          <code className="commit-hash" dir="ltr">
            {receipt.hash}
          </code>
          <button className="text-button" onClick={() => void copy(receipt.hash)}>
            {copied ? t('Copied') : t('Copy hash')}
          </button>
          {failed && <span role="alert">{t('Could not copy the text.')}</span>}
        </div>
      </div>
      <footer className="modal-footer">
        <span />
        <div>
          {onCompare && <button onClick={onCompare}>{t('Compare scans')}</button>}
          <button data-autofocus className="primary" onClick={onBack ?? onClose}>
            {onBack ? t('Back to commit') : t('Close')}
          </button>
        </div>
      </footer>
    </Modal>
  );
}

export type CommitDraft = {
  root: string;
  link?: { source: string; target: string };
  revision: string;
  selected: string[];
  message: string;
};

export function CommitDialog({
  project,
  model,
  resume,
  onInspect,
  lastCommit,
  canCommit,
  editing,
  onClose,
  onReviewed,
  onCommitted,
}: {
  project: Root;
  model: Model;
  resume?: CommitDraft;
  onInspect: (target: Issue | string, draft: CommitDraft) => void;
  lastCommit?: CommitReceipt;
  canCommit: boolean;
  editing: Editing;
  onClose: () => void;
  onReviewed: (files: GitChanges['files'] | undefined) => void;
  onCommitted: (receipt: CommitReceipt) => void;
}) {
  const { t, plural } = useI18n();
  const root = project.path;
  const [reviewLast, setReviewLast] = useState(false);
  const [showScope, setShowScope] = useState(false);
  const scopeButton = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const activePreview = useRef<HTMLButtonElement>(null);
  const [preview, setPreview] = useState<{ path: string; scrollTop: number; open: boolean }>();
  useLayoutEffect(() => {
    if (preview?.open) activePreview.current?.focus();
    else if (list.current && preview) {
      list.current.scrollTop = preview.scrollTop;
      list.current.querySelector<HTMLButtonElement>('[data-autofocus]')?.focus();
    }
  }, [preview]);
  const [recent] = useState(() => editing.gitSuggestions(root));
  const [scan, setScan] = useState(0);
  const [changes, setChanges] = useState<GitChanges>();
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState(resume?.message ?? '');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let current = true;
    setError('');
    setChanges(undefined);
    onReviewed(undefined);
    setSelected([]);
    gitRead<GitChanges>('git/changes', { root, recent: scan ? undefined : recent }).then(
      (result) => {
        if (!current) return;
        setChanges(result);
        onReviewed(result.files);
        if (!scan && resume) {
          // After a visit to a source line, never silently restore a selection on a changed tree.
          if (resume.revision === result.revision)
            setSelected(resume.selected.filter((path) => !editing.store.get(path)?.dirty));
        } else if (!scan)
          setSelected(
            result.files
              .filter((item) => item.suggested && !item.staged && !item.partial)
              .map((item) => item.path),
          );
      },
      (e: Error) => {
        if (current)
          setError(
            e instanceof ApiError
              ? e.message
              : t('Could not reach Adhara to read the changes. No files were changed.'),
          );
      },
    );
    return () => {
      current = false;
    };
  }, [root, scan, recent, resume, editing.store, onReviewed, t]);
  const affected = useMemo(
    () => (changes ? linksToDeletedFiles(model, changes.files) : []),
    [changes, model],
  );
  const checkedPaths = new Set(selected);
  const broken = affected.filter(({ target }) => checkedPaths.has(target));
  const dirty = new Set(
    editing.pending.filter((draft) => draft.root === root).map((draft) => draft.path),
  );
  const link = resume?.link;
  const includeSource = useRef<HTMLInputElement>(null);
  // A correction on disk can still be missing from a selective commit.
  const omittedSource =
    link &&
    canCommit &&
    checkedPaths.has(link.target) &&
    !checkedPaths.has(link.source) &&
    !dirty.has(link.source) &&
    !affected.some(({ issue, target }) => issue.node === link.source && target === link.target) &&
    changes?.files.some(
      (file) =>
        file.path === link.source &&
        file.status !== 'deleted' &&
        file.suggested &&
        !file.staged &&
        !file.partial,
    )
      ? link.source
      : undefined;
  const loading = !error && !changes;
  const outsideReview = changes?.otherChanges
    ? plural(
        changes.otherChanges,
        '{count} other Git change in this project stays out of this commit.',
        '{count} other Git changes in this project stay out of this commit.',
      )
    : '';
  const labels = { added: t('Added file'), modified: t('Modified'), deleted: t('Deleted') };
  const close = () => {
    if (!pending) onClose();
  };
  const ready = !pending && !error && changes?.branch && selected.length > 0 && message.trim();
  const filesInCommit = selected.map((path) => path.slice(root.length + 1)).join(', ');
  const commit = async () => {
    if (!ready || !changes) return;
    if (!canCommit) return editing.authorizeCommit(root);
    setPending(true);
    try {
      const result = await api<CommitReceipt>('git/commit', {
        root,
        revision: changes.revision,
        paths: selected,
        message: message.trim(),
      });
      onReviewed(changes.files.filter(({ path }) => !checkedPaths.has(path)));
      onCommitted(result);
    } catch (e) {
      onReviewed(undefined);
      setPending(false);
      setError(
        e instanceof ApiError
          ? e.message
          : t('No response from Git. Check the history before trying again.'),
      );
    }
  };
  if (editing.dialogs.permission) return null;
  if (reviewLast && lastCommit)
    return (
      <CommitDetails
        onClose={close}
        model={model}
        project={project}
        receipt={lastCommit}
        onBack={() => setReviewLast(false)}
      />
    );
  const title = t('Review and commit · {project}', { project: project.name });
  if (preview?.open && changes) {
    const back = () => setPreview({ ...preview, open: false });
    return (
      <Modal title={title} wide onClose={close} onEscape={back}>
        <div className="commit-body commit-comparison">
          <div className="commit-diff-files" role="group" aria-label={t('Files')}>
            {changes.files.map(({ path }) => {
              const active = path === preview.path;
              const file = path.slice(root.length + 1);
              const inclusion = checkedPaths.has(path)
                ? t('Included in this commit')
                : t('Not in this commit');
              return (
                <button
                  key={path}
                  ref={active ? activePreview : undefined}
                  aria-label={t('Show changes for {file}', { file })}
                  aria-pressed={active}
                  aria-description={inclusion}
                  onClick={() => setPreview({ ...preview, path })}
                >
                  <code dir="ltr">{file}</code>
                  <small>{inclusion}</small>
                </button>
              );
            })}
          </div>
          <Preview
            key={preview.path}
            root={root}
            revision={changes.revision}
            path={preview.path}
            deleted={changes.files.some(
              (file) => file.path === preview.path && file.status === 'deleted',
            )}
          />
        </div>
        <footer className="modal-footer">
          <span>{plural(selected.length, '{count} file selected', '{count} files selected')}</span>
          <div>
            <button onClick={back}>{t('Back to commit')}</button>
          </div>
        </footer>
      </Modal>
    );
  }
  return (
    <Modal
      title={title}
      wide
      onClose={close}
      onEscape={
        showScope
          ? () => {
              setShowScope(false);
              scopeButton.current?.focus({ preventScroll: true });
            }
          : undefined
      }
    >
      <div className="commit-body">
        <div className="commit-heading">
          <strong title={root}>
            {changes?.branch && <GitBranch size={14} />}
            {changes?.branch}
          </strong>
          {lastCommit && (
            <button
              className="last-commit"
              title={t('Last commit made in this Adhara session') + ' · ' + lastCommit.message}
              aria-description={lastCommit.message}
              disabled={pending}
              onClick={() => setReviewLast(true)}
            >
              {t('Last commit')} · {lastCommit.hash.slice(0, 8)}
            </button>
          )}
          {changes && changes.files.length > 0 && (
            <span
              className="commit-scope-summary"
              title={
                outsideReview ||
                t(
                  'Git reports no other changes in this project. Ignored files and submodules are excluded.',
                )
              }
            >
              {changes.otherChanges
                ? plural(
                    changes.files.length + changes.otherChanges,
                    'Listing {shown} of {count} Git change in this project',
                    'Listing {shown} of {count} Git changes in this project',
                    { shown: changes.files.length },
                  )
                : plural(
                    changes.files.length,
                    '{count} change in this project',
                    '{count} changes in this project',
                  )}
            </span>
          )}
          <button
            ref={scopeButton}
            className="icon-button commit-scope"
            aria-label={t('Which files are listed?')}
            data-action-hint={t('Which files are listed?')}
            aria-expanded={showScope}
            disabled={pending}
            onClick={() => setShowScope((visible) => !visible)}
          >
            <CircleHelp size={16} aria-hidden />
          </button>
          <button
            className="icon-button"
            aria-label={t('Refresh changes')}
            data-action-hint={t('Refresh changes')}
            disabled={pending || loading}
            onClick={() => {
              setPreview(undefined);
              setScan((n) => n + 1);
            }}
          >
            <RefreshCw size={14} />
          </button>
        </div>
        {showScope && (
          <div className="commit-scope-details">
            <p>
              {t(
                'The list shows Markdown, supported JSON and tracked deletions. The total also counts changes to other file types.',
              )}
            </p>
            {!!changes?.files.length && (
              <p>
                {canCommit
                  ? t('Choose the files for this commit.')
                  : t(
                      'You can review changes without editing permission. Creating a commit requires permission.',
                    )}
                {!resume && changes.files.some((file) => file.suggested) && (
                  <> {t('Changes made here are preselected.')}</>
                )}
              </p>
            )}
            {changes?.files.some((file) => file.staged) && (
              <p>
                {t(
                  '“Staged” means Git has set the changes aside. Leave them unchecked to keep them for another commit.',
                )}
              </p>
            )}
          </div>
        )}
        {loading && <p role="status">{t('Checking Git changes…')}</p>}
        {changes &&
          (changes.files.length ? (
            <>
              {!scan && resume && resume.revision !== changes.revision && (
                <p role="status">{t('Changes have been updated. Select the files again.')}</p>
              )}
              {outsideReview && <p>{outsideReview}</p>}
              <div className="commit-files confirm-option" ref={list}>
                {changes.files.map(({ path, status, staged, partial }) => {
                  const blocked = dirty.has(path) || partial;
                  const state = dirty.has(path)
                    ? t('Unsaved changes')
                    : partial
                      ? t('Partially staged')
                      : labels[status];
                  const checked = checkedPaths.has(path);
                  const stagedHelp =
                    staged && !partial
                      ? t(
                          'Git has set this version aside for a commit. It is included here only if checked.',
                        )
                      : undefined;
                  return (
                    <div className="commit-row" key={path}>
                      <label title={path}>
                        <input
                          type="checkbox"
                          ref={link?.source === path ? includeSource : undefined}
                          checked={checked}
                          aria-description={stagedHelp}
                          disabled={pending || blocked}
                          onChange={(event) => {
                            const on = event.target.checked;
                            setSelected((current) =>
                              on ? [...current, path] : current.filter((item) => item !== path),
                            );
                          }}
                        />
                        <code dir="ltr">{path.slice(root.length + 1)}</code>
                        <span title={stagedHelp}>
                          {staged && !partial ? (
                            <>
                              {t('{status} · staged', { status: state })}
                              <span className="staged-action">
                                {checked ? t('Included in this commit') : t('Not in this commit')}
                              </span>
                            </>
                          ) : (
                            state
                          )}
                        </span>
                      </label>
                      <button
                        className="commit-preview"
                        data-action-hint={t('Show changes for {file}', {
                          file: path.slice(root.length + 1),
                        })}
                        aria-label={t('Show changes for {file}', {
                          file: path.slice(root.length + 1),
                        })}
                        disabled={pending}
                        data-autofocus={preview?.path === path || undefined}
                        onClick={() =>
                          setPreview({ path, open: true, scrollTop: list.current?.scrollTop ?? 0 })
                        }
                      >
                        <FileDiff size={16} aria-hidden />
                      </button>
                    </div>
                  );
                })}
              </div>
              {omittedSource && (
                <div className="commit-impact">
                  <div className="commit-link">
                    <span role="status">{t('The file you edited is not included.')}</span>
                    <button
                      type="button"
                      disabled={pending}
                      title={omittedSource}
                      onClick={() => {
                        setSelected((current) => [...current, omittedSource]);
                        includeSource.current?.focus();
                      }}
                    >
                      {t('Include {file}', { file: omittedSource.slice(root.length + 1) })}
                    </button>
                  </div>
                </div>
              )}
              {broken.length > 0 && (
                <div className="commit-impact">
                  <span role="status">
                    {plural(
                      broken.length,
                      '{count} broken link to a file selected for deletion',
                      '{count} broken links to files selected for deletion',
                    )}
                  </span>
                  <div>
                    {broken.map(({ issue, source, target }) => {
                      const inspect = () =>
                        onInspect(issue, {
                          root,
                          revision: changes.revision,
                          selected,
                          message,
                          link: issue.node ? { source: issue.node, target } : undefined,
                        });
                      return (
                        <div className="commit-link" key={issue.id}>
                          <span dir="ltr" title={source + ' → ' + target}>
                            <bdi>{source}</bdi> → <bdi>{target.slice(root.length + 1)}</bdi>
                          </span>
                          <button
                            type="button"
                            disabled={pending}
                            aria-description={t('Open {name} at line {line}', {
                              name: source,
                              line: issue.line!,
                            })}
                            onClick={inspect}
                          >
                            {t('Go to line {line}', { line: issue.line! })}
                          </button>
                          <EditLinkButton
                            beforeCommit
                            issue={issue}
                            model={model}
                            project={root}
                            editing={editing}
                            onOpen={inspect}
                            disabled={pending}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <label className="commit-message">
                {t('Commit message')}
                <textarea
                  rows={2}
                  required
                  placeholder={t('A message is required to commit')}
                  value={message}
                  maxLength={2000}
                  disabled={pending}
                  onChange={(e) => setMessage(e.target.value)}
                />
              </label>
            </>
          ) : (
            <p>
              {t('No saved document changes or file deletions to commit.')} {outsideReview}
            </p>
          ))}
        {changes && !changes.branch && (
          <p className="file-impact">{t('Switch to a branch in Git before committing.')}</p>
        )}
        {changes?.files.some((file) => file.partial) && (
          <p className="file-impact">
            {t('Remove partially staged files from the staging area or commit them in Git first.')}
          </p>
        )}
        {changes && dirty.size > 0 && (
          <div className="commit-impact">
            <span>{t('Save your drafts before including them in a commit.')}</span>
            <div>
              {[...dirty].map((path) => {
                const name = path.slice(root.length + 1);
                return (
                  <div className="commit-link" key={path}>
                    <code dir="ltr">{name}</code>
                    <button
                      type="button"
                      disabled={pending}
                      aria-label={t('Open draft of {file}', { file: name })}
                      onClick={() =>
                        onInspect(path, { root, revision: changes.revision, selected, message })
                      }
                    >
                      {t('Open draft')}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <footer className="modal-footer">
        <span role="status" className="commit-selection">
          {!!changes?.files.length &&
            plural(selected.length, '{count} file selected', '{count} files selected')}
          {filesInCommit && (
            <code dir="ltr" title={filesInCommit}>
              {filesInCommit}
            </code>
          )}
        </span>
        <div>
          <button data-autofocus disabled={pending} onClick={close}>
            {changes?.files.length ? t('Cancel') : t('Close')}
          </button>
          {error && !changes && (
            <button className="primary" onClick={() => setScan((n) => n + 1)}>
              {t('Try again')}
            </button>
          )}
          {!!changes?.files.length && (
            <button className="primary" disabled={!ready} onClick={() => void commit()}>
              {pending ? t('Committing…') : canCommit ? t('Commit') : t('Allow editing to commit…')}
            </button>
          )}
        </div>
      </footer>
    </Modal>
  );
}
