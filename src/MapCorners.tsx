import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Crosshair, Maximize, Minus, Plus, SwatchBook } from 'lucide-react';
import { useI18n } from './i18n';

export type ZoomStore = {
  value: number;
  set: (value: number) => void;
  subscribe: (listener: () => void) => () => void;
};
export function zoomStore(): ZoomStore {
  const listeners = new Set<() => void>();
  const store: ZoomStore = {
    value: 1,
    set(value) {
      if (value === store.value) return;
      store.value = value;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return store;
}

export const CORNER_ROOM = 32;

export type MapNote = { key: string; text: ReactNode; title?: string };

export type MapItems = {
  all: number;
  linked: number;
  memory: boolean;
  missing: number;
  shown: boolean;
  onShow: (shown: boolean) => void;
};

export type FileFocus = { file: string; folder: string; back: () => void };

export function MapCorners({
  fileFocus,
  notes,
  drawn,
  items,
  summed = false,
  unnumbered = false,
  hiddenArrows = false,
  hiddenNumbers = false,
  zoom,
  minZoom,
  maxZoom,
  onZoomIn,
  onZoomOut,
  onFit,
  focusPath,
  onFocus,
}: {
  fileFocus?: FileFocus;
  notes: MapNote[];
  drawn: boolean;
  items?: MapItems;
  summed?: boolean;
  unnumbered?: boolean;
  hiddenArrows?: boolean;
  hiddenNumbers?: boolean;
  zoom: ZoomStore;
  minZoom: number;
  maxZoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onFit: () => void;
  focusPath?: string;
  onFocus?: () => void;
}) {
  const { t, formatNumber, plural } = useI18n();
  const level = useSyncExternalStore(zoom.subscribe, () => zoom.value);
  const percent = `${Math.round(level * 100)}%`;
  const legend = useRef<HTMLDetailsElement>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  useEffect(() => {
    if (!legendOpen) return;
    const details = legend.current;
    const away = (event: PointerEvent) => {
      if (details && !details.contains(event.target as Node)) details.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !details) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector('summary')?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', escape, true);
    };
  }, [legendOpen]);
  useLayoutEffect(() => {
    const box = legend.current?.querySelector<HTMLElement>(':scope > div');
    const area = legend.current?.closest<HTMLElement>('.map-area');
    if (!legendOpen || !box || !area) return;
    box.style.maxWidth = '';
    box.style.whiteSpace = '';
    box.style.maxHeight = '';
    box.style.overflowY = '';
    const bounds = area.getBoundingClientRect();
    const room = bounds.width - 16;
    if (box.offsetWidth > room) {
      box.style.maxWidth = `${room}px`;
      box.style.whiteSpace = 'normal';
    }
    const height = bounds.bottom - 8 - box.getBoundingClientRect().top;
    if (box.offsetHeight > height) {
      box.style.maxHeight = `${Math.max(height, 80)}px`;
      box.style.overflowY = 'auto';
    }
  }, [legendOpen]);
  const fit = t('Fit the map');
  const focus = t('Focus selection');
  const count = plural(items?.all ?? 0, '{count} card', '{count} cards');
  const total = items?.memory ? t('{count} + memory', { count }) : count;
  const missing = items?.missing ? plural(items.missing, '{count} missing', '{count} missing') : '';
  const linked = `${t('Linked', { context: 'items' })} · ${formatNumber(items?.linked ?? 0)}`;
  const linkedLabel = items?.memory
    ? t('Linked cards ({count}) and memory', { count: formatNumber(items.linked) })
    : linked;
  return (
    <div className="map-corners">
      {notes.length > 0 && (
        <p className="map-notes">
          {notes.map((note) => (
            <span key={note.key} title={note.title}>
              {note.text}
            </span>
          ))}
        </p>
      )}
      {fileFocus && (
        <div className="map-file-focus">
          <button
            onClick={fileFocus.back}
            aria-label={t('Show folder map')}
            aria-description={fileFocus.folder}
            title={t('Show folder map') + ' · ' + fileFocus.folder}
          >
            <ArrowLeft size={14} aria-hidden />
            <span className="compact-folder-label">{t('Folder map')}</span>
            <span>
              {t('Show folder map')} · <bdi>{fileFocus.folder.split('/').pop() || '/'}</bdi>
            </span>
          </button>
          <span
            role="status"
            title={t('The map is focused on {file}. Choose the folder map to see all items.', {
              file: fileFocus.file,
            })}
          >
            {t('Focus')} · <strong>{fileFocus.file}</strong>
          </span>
        </div>
      )}
      {drawn && (
        <div className="map-controls" role="group" aria-label={t('Map controls')}>
          {items && (
            <span className="map-items" role="group" aria-label={t('Items on the map')}>
              <button
                aria-label={[t('All', { context: 'items' }), total, missing]
                  .filter(Boolean)
                  .join(' · ')}
                data-action-hint={
                  total +
                  ' · ' +
                  t(
                    'Counts files, folders and reference groups on this map. Automatic memory is shown separately.',
                  )
                }
                aria-pressed={items.shown}
                onClick={() => items.onShow(true)}
              >
                {t('All', { context: 'items' })}
                {missing && <span className="map-missing-total"> · {missing}</span>}
              </button>
              <button
                aria-label={linkedLabel}
                data-action-hint={
                  items.memory
                    ? t(
                        'Show cards connected by arrows and the project’s automatic memory, even when no file links to it.',
                      )
                    : linkedLabel
                }
                aria-pressed={!items.shown}
                onClick={() => items.onShow(false)}
              >
                {t('With arrows')}
              </button>
            </span>
          )}
          <details
            className="canvas-legend"
            ref={legend}
            onToggle={(event) => setLegendOpen(event.currentTarget.open)}
            onKeyDown={(event) => {
              const details = event.currentTarget;
              if (event.key !== 'Escape' || !details.open) return;
              event.preventDefault();
              event.stopPropagation();
              details.open = false;
              details.querySelector('summary')?.focus();
            }}
          >
            <summary aria-label={t('Map legend')} data-action-hint={t('Map legend')}>
              <SwatchBook size={12} aria-hidden="true" />
            </summary>
            <div>
              <span>
                <i className="green" /> {t('Instructions')}
              </span>
              <span>
                <i className="legend-memory" /> {t('Memory')}
              </span>
              <span>
                <i className="purple" /> {t('Skill')}
              </span>
              <span>
                <i className="legend-agent" /> {t('Agent')}
              </span>
              <span
                title={t('Manifest: {files}', {
                  files: 'agent-architecture.json, .mcp.json, plugin.json, manifest.json',
                })}
              >
                <i className="legend-manifest" /> {t('Manifest')}
              </span>
              <span>→ {t('Reference direction')}</span>
              <span>↙ {t('Files that reference it')}</span>
              <span>↗ {t('Files it references')}</span>
              {summed && <small>{t('Thicker arrow: more references')}</small>}
              {summed && unnumbered && <small>{t('Arrow without a number: 1 reference')}</small>}
              {summed && <small>{t('“inside” on a card: references between its own files')}</small>}
              {hiddenArrows && (
                <small>
                  {t('Some arrows only appear with the pointer or the focus on a card')}
                </small>
              )}
              {hiddenNumbers && (
                <small>
                  {t('Some numbers only appear with the pointer or the focus on a card')}
                </small>
              )}
            </div>
          </details>
          <span className="map-zoom">
            <button
              className="map-tool"
              aria-label={t('Zoom out of the map')}
              title={t('Zoom out of the map · {percent}', { percent })}
              disabled={level <= minZoom}
              onClick={onZoomOut}
            >
              <Minus size={12} aria-hidden="true" />
            </button>
            <button
              className="map-tool"
              aria-label={t('Zoom in on the map')}
              title={t('Zoom in on the map · {percent}', { percent })}
              disabled={level >= maxZoom}
              onClick={onZoomIn}
            >
              <Plus size={12} aria-hidden="true" />
            </button>
            <button className="map-tool map-fit" aria-label={fit} title={fit} onClick={onFit}>
              <Maximize size={12} aria-hidden="true" />
            </button>
            {onFocus && (
              <button
                className="map-tool focus-selection"
                aria-label={focus}
                title={focusPath ? focus + ' · ' + focusPath : focus}
                aria-description={focusPath}
                onClick={onFocus}
              >
                <Crosshair size={12} aria-hidden="true" />
              </button>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
