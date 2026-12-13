import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Route, X } from 'lucide-react';
import Canvas from './Canvas';
import { ScopePane, ViewModeToggle } from './ScopeWorkspace';
import { FilterMap } from './MapFilters';
import { scopePaths, shownView } from './scopeNavigation';
import { useI18n } from './i18n';
import type { ScopeView, ViewMode } from './scopeNavigation';
import type { MapFilter } from './mapFilters';
import type { Model, Trace } from './types';
import type { Theme } from './theme';

export default function MapWorkspace({
  model,
  views,
  held,
  selected,
  theme,
  trace,
  onSelect,
  onEdge,
  onMode,
  onFileContext,
  onClearTrace,
  activeFilter,
  openFilter,
  onCloseHighlight,
  onCloseFilter,
}: {
  model: Model;
  views: ScopeView[];
  held?: string;
  selected: string;
  theme: Theme;
  trace: Trace | null;
  onSelect: (id: string, inherit?: ViewMode) => void;
  onEdge: (id: string) => void;
  onMode: (path: string, mode: ViewMode) => void;
  onFileContext: (path: string) => void;
  onClearTrace: () => void;
  activeFilter?: MapFilter;
  openFilter?: MapFilter;
  onCloseHighlight: () => void;
  onCloseFilter: () => void;
}) {
  const { t } = useI18n();
  const paths = useMemo(() => scopePaths(model), [model]);
  const [modeHost, setModeHost] = useState<HTMLElement | null>(null);
  useEffect(() => setModeHost(document.getElementById('top-view-mode')), []);
  const opened = useRef<{ order: string[]; trace: Trace | null }>({ order: [], trace: null });
  const present = [
    ...(trace ? ['trace'] : []),
    ...(activeFilter ? [`highlight:${activeFilter.id}`] : []),
    ...(openFilter ? [`filter:${openFilter.id}`] : []),
  ];
  const kept = opened.current.order.filter(
    (id) => present.includes(id) && !(id === 'trace' && trace !== opened.current.trace),
  );
  opened.current = {
    order: [...kept, ...present.filter((id) => !kept.includes(id))],
    trace,
  };
  const front = opened.current.order.at(-1);
  const view = shownView({ selected, views, held });
  const directory = model.nodes.find((node) => node.id === selected)?.kind === 'directory';
  let pane: ReactNode = null;
  if (front === 'trace' && trace)
    pane = (
      <section className="overview-pane trace-pane" aria-label={t('Trace')}>
        <header>
          <Route size={14} aria-hidden="true" />
          <strong>{t('Trace')}</strong>
          <button
            className="icon-button"
            aria-label={t('Clear trace')}
            title={t('Clear trace')}
            onClick={onClearTrace}
          >
            <X size={14} />
          </button>
        </header>
        <Canvas
          overviewPath=""
          theme={theme}
          model={model}
          selected={directory ? '' : selected}
          trace={trace}
          onSelect={(id) => onSelect(id, 'map')}
          onEdge={onEdge}
        />
      </section>
    );
  else if (front?.startsWith('highlight:') && activeFilter)
    pane = (
      <FilterMap
        model={model}
        filter={activeFilter}
        theme={theme}
        isolate={false}
        onSelect={(id) => onSelect(id, 'map')}
        onEdge={onEdge}
        onClose={onCloseHighlight}
      />
    );
  else if (front?.startsWith('filter:') && openFilter)
    pane = (
      <FilterMap
        model={model}
        filter={openFilter}
        theme={theme}
        isolate
        onSelect={(id) => onSelect(id, 'map')}
        onEdge={onEdge}
        onClose={onCloseFilter}
      />
    );
  else if (view)
    pane = (
      <ScopePane
        model={model}
        view={view}
        selection={selected}
        paths={paths}
        theme={theme}
        onSelect={onSelect}
        onEdge={onEdge}
        onMode={(mode) => onMode(view.path, mode)}
        onFileContext={() => onFileContext(view.path)}
      />
    );
  else if (selected)
    pane = (
      <section className="overview-pane">
        <Canvas
          overviewPath={directory ? selected : ''}
          theme={theme}
          model={model}
          selected={directory ? '' : selected}
          trace={null}
          onSelect={(id) => onSelect(id, 'map')}
          onEdge={onEdge}
        />
      </section>
    );
  return (
    <>
      <div className="map-workspace">{pane}</div>
      {!front &&
        view &&
        modeHost &&
        createPortal(
          <ViewModeToggle model={model} view={view} onMode={(mode) => onMode(view.path, mode)} />,
          modeHost,
        )}
    </>
  );
}
