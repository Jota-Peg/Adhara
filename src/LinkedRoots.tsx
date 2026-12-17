import { useEffect, useState, useContext } from 'react';
import { ItemDecorationsContext } from './itemDecorations';
import { ChevronDown, ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { externalLabel } from './context';
import { ClassIcon } from './fileClasses';
import { useI18n } from './i18n';
import { within } from './scopeNavigation';
import { useWindowHeight } from './layout';
import type { Model } from './types';
import './context.css';

export default function LinkedRoots({
  model,
  selected,
  select,
}: {
  model: Model;
  selected: string;
  select: (id: string) => void;
}) {
  const { t } = useI18n();
  const { unsaved } = useContext(ItemDecorationsContext);
  const short = useWindowHeight() < 600;
  const [folded, setFolded] = useState({ short: true, tall: false });
  const size = short ? 'short' : 'tall';
  const shut = folded[size];
  const [opened, setOpened] = useState<Set<string>>(() => new Set());
  const chosen = model.nodes.find((node) => node.id === selected);
  const selectedBase = chosen?.listRoot;
  useEffect(() => {
    if (selectedBase)
      setOpened((previous) =>
        previous.has(selectedBase) ? previous : new Set(previous).add(selectedBase),
      );
  }, [selectedBase]);
  const [last, setLast] = useState('');
  const project =
    model.roots.find((root) => within(selected, root.path)) ??
    (chosen?.listRoot ? model.roots.find((root) => root.path === last) : undefined) ??
    model.roots[0];
  if (project && project.path !== last) setLast(project.path);
  const linked = (model.external ?? []).filter(
    (root) => project && root.linkedTo.includes(project.path),
  );
  if (!project || !linked.length) return null;
  const files = (base: string, memory: boolean) =>
    model.nodes
      .filter((node) => node.listRoot === base)
      .sort(
        (a, b) =>
          (memory && Number(b.name === 'MEMORY.md') - Number(a.name === 'MEMORY.md')) ||
          a.relative.localeCompare(b.relative),
      );
  return (
    <section
      className="linked-roots"
      aria-label={t('Linked to {project}', { project: project.name })}
    >
      <button
        className="linked-heading"
        aria-expanded={!shut}
        onClick={() => setFolded((previous) => ({ ...previous, [size]: !previous[size] }))}
      >
        {shut ? (
          <ChevronRight size={12} aria-hidden="true" />
        ) : (
          <ChevronDown size={12} aria-hidden="true" />
        )}
        <span>{t('Linked to {project}', { project: project.name })}</span>
      </button>
      {!shut && (
        <div className="linked-list">
          {linked.map((root) => {
            const open = opened.has(root.path);
            const label = externalLabel(root);
            const toggle = () =>
              setOpened((previous) => {
                const next = new Set(previous);
                if (!next.delete(root.path)) next.add(root.path);
                return next;
              });
            return (
              <div key={root.path} className="linked-root">
                <div className="tree-directory-row">
                  <button
                    className="tree-directory-toggle"
                    style={{ marginLeft: 12 }}
                    aria-label={
                      open
                        ? t('Collapse folder {name}', { name: label })
                        : t('Expand folder {name}', { name: label })
                    }
                    aria-expanded={open}
                    onClick={toggle}
                  >
                    {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </button>
                  <button
                    className="tree-item linked-name"
                    title={root.path}
                    aria-expanded={open}
                    style={{ paddingLeft: 3 }}
                    onClick={toggle}
                  >
                    {open ? <FolderOpen size={15} /> : <Folder size={15} />}
                    <span>{label}</span>
                  </button>
                </div>
                {open &&
                  files(root.path, root.role === 'memory').map((node) => (
                    <div key={node.id} className="tree-file-row">
                      <button
                        title={node.path}
                        aria-description={
                          unsaved?.has(node.path) ? t('Unsaved draft in this window') : undefined
                        }
                        aria-current={selected === node.id ? 'true' : undefined}
                        className={`tree-item${selected === node.id ? ' selected' : ''}${node.kind === 'entry' ? ' entry' : ''}`}
                        style={{ paddingLeft: 26 }}
                        onClick={() => select(node.id)}
                      >
                        <span className="tree-spacer" />
                        <ClassIcon node={node} />
                        <span>{node.relative}</span>
                        {unsaved?.has(node.path) && (
                          <i
                            aria-hidden
                            className="draft-dot"
                            title={t('Unsaved draft in this window')}
                          />
                        )}
                      </button>
                    </div>
                  ))}
                {open && root.truncated && (
                  <p className="linked-truncated">{t('Listed in part')}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
