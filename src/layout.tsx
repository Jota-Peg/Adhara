import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { reducedMotion } from './theme';

export type Tool = 'trace' | 'audit' | 'changes';

type Layout = {
  tool: Tool;
  explorer: boolean;
  inspector: boolean;
  bottom: boolean;
  explorerWidth: number;
  inspectorWidth: number;
  bottomHeight: number | null;
};
export const defaults: Layout = {
  tool: 'trace',
  explorer: true,
  inspector: false,
  bottom: false,
  explorerWidth: 246,
  inspectorWidth: 580,
  bottomHeight: null,
};

export const defaultBottomHeight = () => Math.round(Math.min(420, innerHeight * 0.45));
export const defaultBottomHeightCss = 'min(420px, 45vh)';
export const bounds = {
  explorerWidth: [180, 420],
  inspectorWidth: [260, 4000],
  bottomHeight: [100, 800],
} as const;
export const paneMinHeight = (low: boolean) =>
  low ? 30 + 25 + 3 * 24 + 24 : 36 + 31 + 3 * 30 + 31;
const CENTER_MIN_WIDTH = 320;

export function inspectorMax(windowWidth: number, explorerRoom: number, compact: boolean) {
  const room = windowWidth - explorerRoom - CENTER_MIN_WIDTH - 2;
  return Math.max(
    bounds.inspectorWidth[0],
    compact ? Math.min(windowWidth * 0.44, room) : Math.floor(room),
  );
}

export function explorerRoom(windowWidth: number, explorerWidth: number, compact: boolean) {
  return Math.max(180, Math.min(explorerWidth, windowWidth * (compact ? 0.32 : 0.28)));
}
export function useWindowWidth() {
  const [width, setWidth] = useState(() => innerWidth);
  useEffect(() => {
    const resize = () => setWidth(innerWidth);
    addEventListener('resize', resize);
    resize();
    return () => removeEventListener('resize', resize);
  }, []);
  return width;
}
export function useWindowHeight() {
  const [height, setHeight] = useState(() => innerHeight);
  useEffect(() => {
    const resize = () => setHeight(innerHeight);
    addEventListener('resize', resize);
    return () => removeEventListener('resize', resize);
  }, []);
  return height;
}

export function useHeight(ref: RefObject<HTMLElement | null>) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => setHeight(Math.round(element.getBoundingClientRect().height));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return height;
}
export function useLayout(width: number, fileSelected: string) {
  const [layout, setLayout] = useState<Layout>(() => {
    const initial = { ...defaults };
    try {
      const saved = JSON.parse(localStorage.getItem('aae-layout') || '{}');
      for (const key of ['explorer', 'inspector', 'bottom'] as const)
        if (typeof saved?.[key] === 'boolean') initial[key] = saved[key];
      if (saved?.tool === 'audit' || saved?.tool === 'changes' || saved?.tool === 'trace')
        initial.tool = saved.tool;
      else initial.bottom = false;
      for (const key of Object.keys(bounds) as (keyof typeof bounds)[])
        if (typeof saved?.[key] === 'number' && Number.isFinite(saved[key]))
          initial[key] = Math.max(bounds[key][0], Math.min(bounds[key][1], saved[key]));
    } catch {
      // Unreadable preferences use the default layout.
    }
    return initial;
  });
  useEffect(() => {
    try {
      localStorage.setItem('aae-layout', JSON.stringify(layout));
    } catch {
      // Keep the current layout in memory if storage is full.
    }
  }, [layout]);
  // One width drives both panel visibility and the room for the editor buttons.
  // A separate media listener could miss a resize while a deletion changed the selection.
  const compact = width < 1024;
  const narrow = width < 540;
  const wasCompact = useRef(compact);
  const splitReader = useRef('');
  const [compactPanel, setCompactPanel] = useState<'explorer' | 'inspector' | null>(null);
  useLayoutEffect(() => {
    if (compact === wasCompact.current) return;
    wasCompact.current = compact;
    // The explorer only borrows the inspector's space until the window widens.
    const covered =
      compactPanel === 'explorer' && fileSelected && splitReader.current === fileSelected;
    if (!compact && (compactPanel === 'inspector' || covered)) {
      if (covered) setCompactPanel('inspector');
      setLayout((current) => (current.inspector ? current : { ...current, inspector: true }));
      return;
    }
    // Keep the current document beside the view unless an open tool needs that space.
    const keepReader = fileSelected && !layout.bottom && width >= 600;
    const restore = compact && layout.inspector && (keepReader || compactPanel === 'inspector');
    setCompactPanel(restore ? 'inspector' : null);
  }, [compact, compactPanel, layout.inspector, layout.bottom, fileSelected, width]);
  useLayoutEffect(() => {
    if (!compact || !compactPanel) splitReader.current = '';
    else if (compactPanel === 'inspector') splitReader.current = fileSelected;
  }, [compact, compactPanel, fileSelected]);
  useLayoutEffect(() => {
    if (narrow) setCompactPanel((panel) => (panel === 'explorer' ? null : panel));
  }, [narrow]);
  const isOpen = (panel: 'explorer' | 'inspector') =>
    compact ? compactPanel === panel : layout[panel];
  const show = useCallback(
    (panel: 'explorer' | 'inspector', open: boolean) => {
      if (compact) setCompactPanel(open ? panel : null);
      else {
        if (panel === 'inspector' && !open) setCompactPanel(null);
        setLayout((previous) => ({ ...previous, [panel]: open }));
      }
    },
    [compact],
  );
  return {
    layout,
    setLayout,
    compact,
    isOpen,
    show,
    reset: () => {
      setLayout({ ...defaults });
      setCompactPanel(null);
    },
  };
}

export function usePresence(open: boolean, fallback = 400) {
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  if (!open && shown && reducedMotion()) setShown(false);
  const leaving = shown && !open;
  const done = useCallback(() => setShown(false), []);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(done, fallback);
    return () => clearTimeout(timer);
  }, [leaving, done, fallback]);
  return { mounted: open || shown, leaving, done };
}

export function ResizeHandle({
  label,
  value,
  min,
  max,
  onChange,
  horizontal = false,
  reverse = false,
  reset,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  horizontal?: boolean;
  reverse?: boolean;
  reset: number;
}) {
  const drag = useRef<{ coordinate: number; value: number } | null>(null);
  const clamp = (next: number) => onChange(Math.round(Math.max(min, Math.min(max, next))));
  return (
    <div
      className={`resize-handle ${horizontal ? 'horizontal' : 'vertical'}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      title={label}
      onDoubleClick={() => clamp(reset)}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        const panel = horizontal
          ? event.currentTarget.parentElement
          : reverse
            ? event.currentTarget.nextElementSibling
            : event.currentTarget.previousElementSibling;
        const rect = panel?.getBoundingClientRect();
        drag.current = {
          coordinate: horizontal ? event.clientY : event.clientX,
          value: rect ? (horizontal ? rect.height : rect.width) : value,
        };
      }}
      onPointerMove={(event) => {
        if (drag.current)
          clamp(
            drag.current.value +
              ((horizontal ? event.clientY : event.clientX) - drag.current.coordinate) *
                (reverse ? -1 : 1),
          );
      }}
      onPointerUp={(event) => {
        drag.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onLostPointerCapture={() => {
        drag.current = null;
      }}
      onKeyDown={(event) => {
        const delta =
          event.key === (horizontal ? 'ArrowDown' : 'ArrowRight')
            ? 20
            : event.key === (horizontal ? 'ArrowUp' : 'ArrowLeft')
              ? -20
              : 0;
        if (delta || event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          clamp(
            event.key === 'Home'
              ? min
              : event.key === 'End'
                ? max
                : value + delta * (reverse ? -1 : 1),
          );
        }
      }}
    />
  );
}
