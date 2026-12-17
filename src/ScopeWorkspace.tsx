import { useMemo } from 'react';
import { Layers, ListTree, Network } from 'lucide-react';
import Canvas from './Canvas';
import ContextView from './ContextView';
import StructureView from './StructureView';
import type { Model } from './types';
import type { Theme } from './theme';
import {
  contextFolder,
  dirname,
  mappedItem,
  scopeFor,
  viewFolder,
  viewMode,
} from './scopeNavigation';
import { useI18n } from './i18n';
import type { ScopeView, ViewMode } from './scopeNavigation';
import './scope-workspace.css';

export function ViewModeToggle({
  model,
  view,
  onMode,
}: {
  model: Model;
  view: ScopeView;
  onMode: (mode: ViewMode) => void;
}) {
  const { t } = useI18n();
  const name = view.path.split('/').at(-1) || view.path;
  const mode = viewMode(model, view);
  const directory = model.nodes.find((n) => n.id === view.selected)?.kind === 'directory';
  const fileContext = !directory && mode === 'map' && !view.folderMap;
  return (
    <span
      className="view-mode"
      role="group"
      data-tour="view-mode"
      aria-label={t('View mode of {name}', { name })}
    >
      <button
        aria-label={t('Structure of {name}', { name })}
        aria-pressed={mode === 'structure'}
        title={t('Structure: folders and files as they are on disk')}
        onClick={() => onMode('structure')}
      >
        <ListTree size={13} aria-hidden="true" />
        <span>{t('Structure')}</span>
      </button>
      <button
        aria-label={t('Map of {name}', { name })}
        aria-pressed={mode === 'map'}
        title={
          fileContext
            ? t('Map: references of the selected file')
            : t('Map: the references between the items of this folder, summed')
        }
        onClick={() => onMode('map')}
      >
        <Network size={13} aria-hidden="true" />
        <span>{t('Map')}</span>
      </button>
      <button
        aria-label={t('Context of {name}', { name })}
        aria-pressed={mode === 'context'}
        title={t('Context: what each harness loads in a session started in this folder')}
        onClick={() => onMode('context')}
      >
        <Layers size={13} aria-hidden="true" />
        <span>{t('Context')}</span>
      </button>
    </span>
  );
}

export function ScopePane({
  model,
  view,
  selection = view.selected,
  paths,
  theme,
  onSelect,
  onEdge,
  onMode,
  onFileContext,
}: {
  model: Model;
  view: ScopeView;
  selection?: string;
  paths: string[];
  theme: Theme;
  onSelect: (id: string, inherit?: ViewMode) => void;
  onEdge: (id: string) => void;
  onMode: (mode: ViewMode) => void;
  onFileContext: () => void;
}) {
  const { t } = useI18n();
  const inspect = (id: string) => {
    onSelect(view.selected);
    onEdge(id);
  };
  const node = model.nodes.find((n) => n.id === view.selected);
  const mode = viewMode(model, view);
  const folderShown = node?.kind === 'directory' || !!view.folderMap;
  const folder = useMemo(
    () => (typeof view.folderMap === 'string' ? view.folderMap : viewFolder(model, view)),
    [model, view],
  );
  const scope = scopeFor(view.selected, paths) ?? view.path;
  const scoped = useMemo(() => {
    const nodes = model.nodes.filter(
      (item) =>
        scopeFor(item.path, paths) === scope ||
        (node?.kind === 'directory' && dirname(item.path) === view.selected),
    );
    const ids = new Set(nodes.map((node) => node.id));
    const edges = model.edges.filter((edge) => ids.has(edge.source) || ids.has(edge.target));
    const boundaryIds = new Set(
      edges.flatMap((edge) => [edge.source, edge.target]).filter((id) => !ids.has(id)),
    );
    const boundary = model.nodes
      .filter((node) => boundaryIds.has(node.id))
      .map((node) => ({
        ...node,
        root: null,
        relative: node.listRoot ? node.relative : node.path,
      }));
    const scoped: Model = {
      ...model,
      nodes: [
        ...nodes.map((node) => ({
          ...node,
          root: scope,
          relative: node.path === scope ? '.' : node.path.slice(scope.length + 1),
        })),
        ...boundary,
      ],
      edges,
      roots: [
        {
          path: scope,
          name: scope.split('/').at(-1) || scope,
          parent: null,
          level: 0,
          entries: nodes.filter((node) => node.kind === 'entry').map((node) => node.id),
        },
      ],
    };
    return scoped;
  }, [model, paths, scope, view.selected, node?.kind]);
  return (
    <section
      className="scope-pane"
      data-scope={view.path}
      aria-label={t('Folder panel: {path}', {
        path: model.roots.find((root) => root.path === view.path)?.name ?? view.path,
      })}
    >
      {mode === 'context' ? (
        <ContextView
          model={model}
          folder={contextFolder(model, view)}
          selected={selection}
          onSelect={(id) => onSelect(id, 'context')}
        />
      ) : mode === 'structure' ? (
        <StructureView
          project={view.path}
          model={model}
          directory={folder}
          highlight={node?.kind === 'directory' ? undefined : view.selected}
          onSelect={(id) => onSelect(id, 'structure')}
        />
      ) : (
        <Canvas
          contextPath={scope}
          fileFocus={
            !folderShown && node
              ? { file: node.name, folder, back: () => onSelect(folder, 'map') }
              : undefined
          }
          fullModel={model}
          inspected={selection}
          overviewPath={folderShown ? folder : scope}
          theme={theme}
          model={scoped}
          selected={folderShown ? '' : view.selected}
          marked={
            folderShown && node?.kind !== 'directory' && selection === view.selected
              ? mappedItem(folder, view.selected)
              : undefined
          }
          trace={null}
          onSelect={(id) =>
            view.folderMap && node?.kind !== 'directory' && id === view.selected && selection === id
              ? onFileContext()
              : onSelect(id, 'map')
          }
          onEdge={inspect}
        />
      )}
    </section>
  );
}
