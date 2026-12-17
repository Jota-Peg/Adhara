import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Languages } from 'lucide-react';
import { languageAction, LANGUAGES, useI18n } from './i18n';
import type { Translator } from './i18n';

const STEPS = ['view-mode', 'tools', 'status', 'more'] as const;
export type TourStep = (typeof STEPS)[number];

const bold = (chunks: ReactNode) => <b>{chunks}</b>;

function stepText(step: TourStep, rich: Translator['rich']) {
  switch (step) {
    case 'view-mode':
      return rich(
        '<b>Structure</b> lists folders and files. On the <b>Map</b>, select a file card to focus on its links. <b>Context</b> shows what each agent loads.',
        { b: bold },
      );
    case 'tools':
      return rich(
        '<b>Trace</b>: a path between two files. <b>Audit</b>: the observations. <b>Compare scans</b>: changes since the saved scan. <b>Map filters</b>: choose which files to show.',
        { b: bold },
      );
    case 'status':
      return rich(
        'Open <b>Summary</b> to see how many files Adhara read and how many references it found.',
        {
          b: bold,
        },
      );
    case 'more':
      return rich(
        'Open <b>More</b> for panels, <b>Quick tour</b> and <b>Help</b>. Theme and language are also in the top bar.',
        {
          b: bold,
        },
      );
  }
}

const STORAGE_KEY = 'aae-tour';

function tourSeen() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return true;
  }
}
function markTourSeen() {
  try {
    localStorage.setItem(STORAGE_KEY, 'seen');
  } catch {
    // Dismissing the tour must work even with storage disabled.
  }
}

const INERT = 'data-tour-inert';

function onScreen(element: Element) {
  if (element.closest(`[hidden], [inert]:not([${INERT}]), [aria-hidden="true"]`)) return false;
  const box = element.getBoundingClientRect();
  return (
    box.width > 0 &&
    box.height > 0 &&
    box.right > 0 &&
    box.bottom > 0 &&
    box.left < innerWidth &&
    box.top < innerHeight
  );
}

function anchorOf(step: TourStep) {
  return [...document.querySelectorAll(`[data-tour="${step}"]`)].find(onScreen) ?? null;
}

const POPUPS = '.dock-menu, .summary-popover, .root-menu[open]';

function typesKeys(element: Element | null) {
  if (element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement) return true;
  if (element instanceof HTMLInputElement)
    return ![
      'button',
      'checkbox',
      'color',
      'file',
      'image',
      'radio',
      'range',
      'reset',
      'submit',
    ].includes(element.type);
  return element instanceof HTMLElement && element.isContentEditable;
}
const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, summary, [tabindex]):not([tabindex="-1"], :disabled)';

function giveFocusBack(target: Element | null) {
  if (target instanceof HTMLElement && target !== document.body && target.isConnected) {
    target.focus();
    if (document.activeElement === target) return;
  }
  const view = [...document.querySelectorAll<HTMLElement>(`.main-pane ${FOCUSABLE}`)].find(
    onScreen,
  );
  (view ?? document.querySelector<HTMLElement>('.explorer-toggle'))?.focus();
}

type Box = { left: number; top: number; right: number; bottom: number };
const GAP = 8;
const EDGE = 8;
const PAD = 3;

export function placeCard(
  anchor: Box,
  card: { width: number; height: number },
  view: { width: number; height: number },
) {
  const side = view.height - anchor.bottom >= anchor.top ? 'below' : 'above';
  const top = side === 'below' ? anchor.bottom + GAP : anchor.top - GAP - card.height;
  const right = (anchor.left + anchor.right) / 2 > view.width / 2;
  const left = Math.max(
    EDGE,
    Math.min(right ? anchor.right - card.width : anchor.left, view.width - card.width - EDGE),
  );
  return { left: Math.round(left), top: Math.round(top), side };
}

export function useTour(viewShown: boolean, idle: boolean) {
  const [step, setStep] = useState<TourStep | null>(null);
  const [run, setRun] = useState(0);
  const returnFocus = useRef<Element | null>(null);
  const chosen = useRef<TourStep | null>(null);
  const restore = useRef(false);
  const working = useRef(false);
  const started = useRef(false);
  const begin = useCallback((automatic: boolean) => {
    const first = STEPS.find(anchorOf);
    if (!first) return;
    if (automatic) started.current = true;
    returnFocus.current = document.activeElement;
    restore.current = false;
    chosen.current = first;
    setRun((value) => value + 1);
    setStep(first);
  }, []);
  const start = useCallback(() => begin(false), [begin]);
  const choose = useCallback((next: TourStep) => {
    chosen.current = next;
    setStep(next);
  }, []);
  const end = useCallback((giveBack: boolean, closed = false) => {
    if (closed) markTourSeen();
    restore.current = giveBack;
    setStep(null);
  }, []);
  useLayoutEffect(() => {
    if (step !== null) return;
    const target = returnFocus.current;
    returnFocus.current = null;
    if (restore.current) giveFocusBack(target);
    restore.current = false;
  }, [step]);
  useEffect(() => {
    if (step !== null || !viewShown || working.current || started.current || tourSeen()) return;
    const since = performance.now();
    const work = (event: Event) => {
      if (!event.isTrusted || performance.now() - since <= 500) return;
      working.current = true;
      stop();
    };
    const stop = () => {
      window.removeEventListener('keydown', work, true);
      window.removeEventListener('pointerdown', work, true);
    };
    window.addEventListener('keydown', work, true);
    window.addEventListener('pointerdown', work, true);
    return stop;
  }, [step, viewShown]);
  // Present the tour with the project. Only defer it if the view is occupied.
  useLayoutEffect(() => {
    if (step !== null || !viewShown || !idle) return;
    if (started.current || tourSeen()) return;
    let timer = 0;
    const wait = () => {
      if (working.current || started.current) return;
      if (
        document.querySelector(`[aria-modal="true"], ${POPUPS}, .file-editor`) ||
        typesKeys(document.activeElement) ||
        !anchorOf('view-mode')
      ) {
        timer = window.setTimeout(wait, 250);
        return;
      }
      begin(true);
    };
    wait();
    return () => window.clearTimeout(timer);
  }, [step, viewShown, idle, begin]);
  useEffect(() => {
    if (!viewShown) end(false);
  }, [viewShown, end]);
  return { step, run, start, end, setStep, choose, chosen };
}

type Geometry = { step: TourStep; steps: TourStep[]; left: number; top: number; hole: Box };
const sameGeometry = (a: Geometry | null, b: Geometry) =>
  !!a &&
  a.step === b.step &&
  a.left === b.left &&
  a.top === b.top &&
  a.steps.join() === b.steps.join() &&
  a.hole.left === b.hole.left &&
  a.hole.top === b.hole.top &&
  a.hole.right === b.hole.right &&
  a.hole.bottom === b.hole.bottom;

const boxStyle = ({ left, top, right, bottom }: Box): CSSProperties => ({
  left,
  top,
  width: Math.max(0, right - left),
  height: Math.max(0, bottom - top),
});

function Shade({ hole }: { hole: Box }) {
  const width = innerWidth;
  const height = innerHeight;
  const parts: Box[] = [
    { left: 0, top: 0, right: width, bottom: hole.top },
    { left: 0, top: hole.bottom, right: width, bottom: height },
    { left: 0, top: hole.top, right: hole.left, bottom: hole.bottom },
    { left: hole.right, top: hole.top, right: width, bottom: hole.bottom },
  ];
  const keep = (event: { preventDefault: () => void }) => event.preventDefault();
  return (
    <>
      {parts.map((part, index) => (
        <div
          key={index}
          className="tour-shade"
          aria-hidden="true"
          style={boxStyle(part)}
          onMouseDown={keep}
        />
      ))}
      <div
        className="tour-shade tour-cutout"
        aria-hidden="true"
        style={boxStyle(hole)}
        onMouseDown={keep}
      />
    </>
  );
}

export function Tour({ tour, git }: { tour: ReturnType<typeof useTour>; git: boolean }) {
  const { step, run, end, setStep, choose, chosen } = tour;
  const { t, rich, language, setLanguage } = useI18n();
  const otherLanguage = language === 'en' ? 'pt' : 'en';
  const card = useRef<HTMLDivElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const grab = useRef(false);
  const measure = useCallback(() => {
    if (!step) return;
    const steps = STEPS.filter(anchorOf);
    const back = chosen.current !== step && chosen.current && steps.includes(chosen.current);
    if (back || !steps.includes(step))
      grab.current ||= !!card.current?.contains(document.activeElement);
    if (back) {
      setStep(chosen.current);
      return;
    }
    if (!steps.includes(step)) {
      const after = STEPS.slice(STEPS.indexOf(step) + 1).find((id) => steps.includes(id));
      const before = STEPS.slice(0, STEPS.indexOf(step))
        .reverse()
        .find((id) => steps.includes(id));
      const next = after ?? before;
      if (next) setStep(next);
      else end(grab.current);
      return;
    }
    const box = card.current;
    const anchor = anchorOf(step);
    if (!box || !anchor) return;
    const rect = anchor.getBoundingClientRect();
    const place = placeCard(
      rect,
      { width: box.offsetWidth, height: box.offsetHeight },
      { width: innerWidth, height: innerHeight },
    );
    if (step === 'view-mode' && place.side === 'below') {
      const columns = [...document.querySelectorAll('.structure-columns')].find(onScreen);
      if (columns) {
        // In a short list the empty space below the last file leaves the
        // names, classes and counts visible together on first use.
        const list = columns.nextElementSibling?.getBoundingClientRect();
        const room = Math.min(
          innerHeight - EDGE,
          columns.parentElement!.getBoundingClientRect().bottom,
        );
        const belowRows = (list?.bottom ?? room) + GAP;
        const clear =
          belowRows + box.offsetHeight <= room
            ? belowRows
            : columns.getBoundingClientRect().bottom + GAP;
        if (clear + box.offsetHeight <= innerHeight - EDGE)
          place.top = Math.max(place.top, Math.ceil(clear));
      }
    }
    const linked =
      step === 'tools' && document.querySelector('.linked-roots')?.getBoundingClientRect();
    if (linked && linked.width && linked.right + box.offsetWidth + 16 <= innerWidth)
      place.left = Math.max(place.left, linked.right + 8);
    const hole = {
      left: Math.max(1, Math.round(rect.left - PAD)),
      top: Math.max(1, Math.round(rect.top - PAD)),
      right: Math.min(innerWidth - 1, Math.round(rect.right + PAD)),
      bottom: Math.min(innerHeight - 1, Math.round(rect.bottom + PAD)),
    };
    const next = { step, steps, left: place.left, top: place.top, hole };
    setGeometry((previous) => (sameGeometry(previous, next) ? previous : next));
  }, [step, setStep, end, chosen]);
  useLayoutEffect(measure);
  useEffect(() => {
    if (!step) return;
    const sized = new ResizeObserver(measure);
    const observe = () => {
      sized.disconnect();
      for (const element of document.querySelectorAll(
        '.app-header > *, .app-footer > *, [data-tour]',
      ))
        sized.observe(element);
      if (card.current) sized.observe(card.current);
    };
    observe();
    const changed = new MutationObserver(() => {
      observe();
      measure();
    });
    const shell = document.querySelector('.app-shell');
    if (shell)
      changed.observe(shell, {
        subtree: true,
        childList: true,
        attributeFilter: ['hidden', 'inert', 'aria-hidden'],
      });
    window.addEventListener('resize', measure);
    document.addEventListener('animationend', measure, true);
    document.addEventListener('transitionend', measure, true);
    return () => {
      sized.disconnect();
      changed.disconnect();
      window.removeEventListener('resize', measure);
      document.removeEventListener('animationend', measure, true);
      document.removeEventListener('transitionend', measure, true);
    };
  }, [step, run, measure]);
  const placed = !!step && geometry?.step === step;
  useLayoutEffect(() => {
    grab.current = true;
  }, [run]);
  useLayoutEffect(() => {
    if (!placed || !grab.current) return;
    grab.current = false;
    primary.current?.focus();
  }, [placed, step, run]);
  const active = !!step;
  useLayoutEffect(() => {
    if (!active) return;
    const shell = document.querySelector('.app-shell');
    if (!shell) return;
    const root = document.documentElement;
    root.setAttribute('data-tour-on', '');
    const made = new Set<Element>();
    const free = (child: Element) => {
      made.delete(child);
      child.removeAttribute('inert');
      child.removeAttribute(INERT);
    };
    const apply = () => {
      for (const child of shell.children) {
        if (
          child.matches('.tour-card, .tour-shade, .modal-shade') ||
          child.querySelector('.modal-shade')
        ) {
          if (made.has(child)) free(child);
        } else if (!child.hasAttribute('inert')) {
          child.setAttribute('inert', '');
          child.setAttribute(INERT, '');
          made.add(child);
        }
      }
    };
    apply();
    const changed = new MutationObserver(apply);
    changed.observe(shell, { childList: true, subtree: true });
    return () => {
      changed.disconnect();
      made.forEach(free);
      root.removeAttribute('data-tour-on');
    };
  }, [active]);
  useEffect(() => {
    if (!step) return;
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('.modal-shade')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        end(true, true);
      } else if (event.key === 'Tab') {
        const items = [...(card.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next =
          index < 0
            ? 0
            : event.shiftKey
              ? (index - 1 + items.length) % items.length
              : (index + 1) % items.length;
        event.preventDefault();
        items[next]?.focus();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [step, end]);
  if (!step) return null;
  const steps = placed ? geometry.steps : STEPS.filter((id) => id === step || anchorOf(id));
  const position = steps.indexOf(step);
  const last = position === steps.length - 1;
  const go = (offset: number) => {
    grab.current = true;
    choose(steps[position + offset]);
  };
  return (
    <>
      {placed && <Shade hole={geometry.hole} />}
      <div
        key={`${run}-${step}`}
        ref={card}
        className="tour-card"
        data-step={step}
        role="dialog"
        aria-modal="true"
        aria-label={t('Quick tour')}
        aria-describedby="tour-text tour-count"
        tabIndex={-1}
        style={
          placed
            ? { left: geometry.left, top: geometry.top }
            : { left: 0, top: 0, visibility: 'hidden' }
        }
      >
        <p id="tour-text">
          {step === 'tools' && git
            ? rich(
                '<b>Audit</b> finds broken links. <b>Compare scans</b> shows how files have changed since the saved scan. Review and commit locally in <b>Git</b>.',
                { b: bold },
              )
            : stepText(step, rich)}
        </p>
        <div className="tour-row">
          <span id="tour-count" className="tour-count">
            {t('{step} of {total}', { step: position + 1, total: steps.length })}
          </span>
          {position === 0 && (
            <button
              className="tour-language"
              aria-label={languageAction(otherLanguage)}
              data-action-hint={languageAction(otherLanguage)}
              lang={LANGUAGES[otherLanguage].tag}
              onClick={() => setLanguage(otherLanguage)}
            >
              <Languages size={16} aria-hidden="true" />
            </button>
          )}
          {!last && (
            <button className="tour-skip" onClick={() => end(true, true)}>
              {t('Skip')}
            </button>
          )}
          {position > 0 && <button onClick={() => go(-1)}>{t('Previous')}</button>}
          <button
            ref={primary}
            className="primary"
            onClick={() => (last ? end(true, true) : go(1))}
          >
            {last ? t('Done') : t('Next')}
          </button>
        </div>
      </div>
    </>
  );
}
