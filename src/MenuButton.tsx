import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { ChevronDown, CircleHelp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type MenuAction = {
  key?: string;
  label: string;
  tone?: 'problem' | 'warning';
  shortcut?: string;
  hint?: string;
  description?: string;
  disabled?: boolean;
  info?: boolean;
  title?: string;
  lang?: string;
  detail?: string;
  separator?: boolean;
  onSelect: () => void;
};

export function MenuButton({
  id,
  label,
  content,
  title,
  icon: Icon,
  arrow = false,
  active = false,
  hideLabel = false,
  align = 'right',
  above = false,
  className = '',
  tour,
  actions,
}: {
  id: string;
  label: string;
  content?: ReactNode;
  title?: string;
  icon?: LucideIcon;
  arrow?: boolean;
  active?: boolean;
  hideLabel?: boolean;
  align?: 'left' | 'right';
  above?: boolean;
  className?: string;
  tour?: string;
  actions: MenuAction[];
}) {
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const open = place !== null;
  const hasActions = actions.some((action) => !action.info);
  const dismiss = useCallback(() => setPlace(null), []);
  const openMenu = () => {
    const rect = button.current?.getBoundingClientRect();
    if (rect)
      setPlace({
        position: 'fixed',
        ...(align === 'right'
          ? { right: Math.max(4, innerWidth - rect.right) }
          : { left: Math.max(4, Math.min(rect.left, innerWidth - 244)) }),
        ...(above
          ? { bottom: innerHeight - rect.top + 4, maxHeight: `${Math.round(rect.top) - 12}px` }
          : {
              top: rect.bottom + 4,
              maxHeight: `calc(100dvh - ${Math.round(rect.bottom) + 12}px)`,
            }),
      });
  };
  return (
    <>
      <button
        ref={button}
        id={`${id}-button`}
        className={`bar-menu${active || open ? ' active' : ''}${className ? ` ${className}` : ''}`}
        title={title}
        data-action-hint={hideLabel && !title ? label : undefined}
        data-tour={tour}
        aria-haspopup={hasActions ? 'menu' : undefined}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? dismiss() : openMenu())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            openMenu();
          }
        }}
      >
        {Icon && <Icon size={16} aria-hidden="true" />}
        <span className={hideLabel ? 'visually-hidden' : undefined}>{content ?? label}</span>
        {arrow && <ChevronDown className="bar-menu-arrow" size={13} aria-hidden="true" />}
      </button>
      {place && (
        <ActionMenu
          id={id}
          label={label}
          actions={actions}
          place={place}
          trigger={button.current}
          onDismiss={dismiss}
        />
      )}
    </>
  );
}

export function ActionMenu({
  id,
  label,
  actions,
  place,
  trigger,
  onDismiss,
}: {
  id: string;
  label: string;
  actions: MenuAction[];
  place: CSSProperties;
  trigger: HTMLButtonElement | null;
  onDismiss: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const hasActions = actions.some((action) => !action.info);
  const close = (focus: boolean) => {
    onDismiss();
    if (focus) trigger?.focus({ preventScroll: true });
  };
  useEffect(() => {
    // The editor's overflow sometimes contains only facts. Escape still belongs to it.
    (menu.current?.querySelector<HTMLElement>('[role="menuitem"]') ?? menu.current)?.focus();
    const away = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !trigger?.contains(target)) onDismiss();
    };
    const resize = () => onDismiss();
    document.addEventListener('pointerdown', away);
    window.addEventListener('resize', resize);
    return () => {
      document.removeEventListener('pointerdown', away);
      window.removeEventListener('resize', resize);
    };
  }, [hasActions, trigger, onDismiss]);
  const move = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next =
      event.key === 'ArrowDown'
        ? (index + 1) % items.length
        : event.key === 'ArrowUp'
          ? (index - 1 + items.length) % items.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? items.length - 1
              : -1;
    if (next >= 0) {
      event.preventDefault();
      items[next]?.focus();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') close(false);
  };
  return (
    <div
      ref={menu}
      id={id}
      className="dock-menu"
      role={hasActions ? 'menu' : 'group'}
      tabIndex={-1}
      aria-label={label}
      aria-description={
        actions
          .filter((item) => item.info)
          .map((item) => item.label)
          .join(' · ') || undefined
      }
      style={place}
      onKeyDown={move}
    >
      {actions.map(
        ({
          key,
          label,
          tone,
          shortcut,
          disabled,
          info,
          title,
          lang,
          detail,
          hint,
          description,
          separator,
          onSelect,
        }) => (
          <Fragment key={key ?? label}>
            {separator && <hr className="menu-rule" />}
            {info ? (
              <div
                className={tone ? `menu-info tone-${tone}` : 'menu-info'}
                lang={lang}
                title={title}
                role="presentation"
              >
                {label}
              </div>
            ) : (
              <button
                role="menuitem"
                tabIndex={-1}
                aria-disabled={disabled || undefined}
                aria-description={description}
                title={title}
                onClick={() => {
                  if (disabled) return;
                  close(true);
                  onSelect();
                }}
              >
                {detail || description ? (
                  <span className="menu-two-lines">
                    <span lang={lang} className={tone ? `tone-${tone}` : undefined}>
                      {label}
                    </span>
                    {description ? (
                      <span aria-hidden className="menu-description">
                        {description}
                      </span>
                    ) : (
                      <span className="menu-detail">
                        <bdi>{detail}</bdi>
                      </span>
                    )}
                  </span>
                ) : (
                  <span lang={lang} className={tone ? `tone-${tone}` : undefined}>
                    {label}
                  </span>
                )}
                {hint && (
                  <span aria-hidden="true" className="menu-hint">
                    {hint}
                  </span>
                )}
                {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
              </button>
            )}
          </Fragment>
        ),
      )}
    </div>
  );
}

// One layer for controls in scrollable panels, toolbars and dialogs.
export function ActionHint() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tip = ref.current!;
    let anchor: HTMLElement | null = null;
    let timer: number | undefined;
    function hide() {
      window.clearTimeout(timer);
      tip.hidden = true;
      tip.textContent = '';
      anchor = null;
    }
    function show(event: Event) {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest<HTMLElement>('[data-action-hint]');
      if (!control || control === anchor || control.closest('[inert]')) return;
      if (event.type === 'click' && !control.classList.contains('help-hint')) return;
      const keyboard = event.type === 'focusin';
      if (keyboard && !control.matches(':focus-visible')) return;
      hide();
      anchor = control;
      timer = window.setTimeout(
        () => {
          if (!control.isConnected || !control.offsetWidth || !control.dataset.actionHint)
            return hide();
          const box = control.getBoundingClientRect();
          tip.textContent = control.dataset.actionHint;
          tip.hidden = false;
          const left = box.left + (box.width - tip.offsetWidth) / 2;
          tip.style.left = Math.max(6, Math.min(left, innerWidth - tip.offsetWidth - 6)) + 'px';
          tip.style.top =
            (box.top >= tip.offsetHeight + 8 ? box.top - tip.offsetHeight - 6 : box.bottom + 6) +
            'px';
        },
        event.type === 'mouseover' ? 290 : 0,
      );
    }
    function leave(event: MouseEvent | FocusEvent) {
      if (event.relatedTarget instanceof Node && anchor?.contains(event.relatedTarget)) return;
      if (event.target instanceof Node && anchor?.contains(event.target)) hide();
    }
    const events = new AbortController();
    const options = { capture: true, signal: events.signal };
    document.addEventListener('mouseover', show, options);
    document.addEventListener('click', show, options);
    document.addEventListener('mouseout', leave, options);
    document.addEventListener('focusin', show, options);
    document.addEventListener('focusout', leave, options);
    for (const event of ['pointerdown', 'scroll', 'keydown'])
      document.addEventListener(event, hide, options);
    window.addEventListener('resize', hide, options);
    window.addEventListener('blur', hide, options);
    return () => {
      hide();
      events.abort();
    };
  }, []);
  return <div ref={ref} hidden className="action-hint" role="tooltip" />;
}

export function HelpHint({ label, children }: { label: string; children: string }) {
  return (
    <button
      type="button"
      className="icon-button help-hint"
      aria-label={label}
      aria-description={children}
      data-action-hint={children}
    >
      <CircleHelp size={15} aria-hidden />
    </button>
  );
}
