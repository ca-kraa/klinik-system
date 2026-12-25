import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export interface ActionMenuItem {
  key: string;
  label: string;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  tone?: 'default' | 'danger';
}

interface ActionMenuProps {
  label: string;
  items: ActionMenuItem[];
  trigger?: ReactNode;
  triggerClassName?: string;
  className?: string;
}

interface MenuRect {
  top: number;
  left: number;
  width: number;
  above: boolean;
}

const MENU_WIDTH = 208;
const MENU_GAP = 4;

const measure = (element: HTMLElement, itemCount: number, lockedAbove?: boolean): MenuRect => {
  const rect = element.getBoundingClientRect();
  const needed = itemCount * 36 + 12;
  const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - 8);
  const spaceAbove = Math.max(0, rect.top - 8);
  const above = lockedAbove ?? (spaceBelow < needed && spaceAbove > spaceBelow);
  const width = Math.min(MENU_WIDTH, Math.max(140, window.innerWidth - 16));
  const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
  return {
    top: above ? rect.top - MENU_GAP : rect.bottom + MENU_GAP,
    left,
    width,
    above,
  };
};

/** Dropdown aksi berbasis React Portal (position fixed, z-[100]) agar tidak terpotong overflow tabel. */
export default function ActionMenu({
  label,
  items,
  trigger,
  triggerClassName,
  className = '',
}: ActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<MenuRect | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const openMenu = (focusFirst = false) => {
    const button = triggerRef.current;
    if (!button) return;
    setMenu(measure(button, items.length));
    setActive(focusFirst ? 0 : Math.max(0, items.findIndex((item) => !item.disabled)));
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open || !menu || !triggerRef.current) return;
    const next = measure(triggerRef.current, items.length, menu.above);
    if (
      Math.abs(next.top - menu.top) > 0.5 ||
      Math.abs(next.left - menu.left) > 0.5 ||
      next.above !== menu.above
    ) {
      setMenu(next);
    }
  }, [open, items.length, menu]);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      const first = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])');
      first?.focus({ preventScroll: true });
    }, 0);
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', () => setOpen(false));
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  const enabledIndexes = items
    .map((item, index) => (item.disabled ? -1 : index))
    .filter((index) => index >= 0);

  const move = (delta: number) => {
    if (enabledIndexes.length === 0) return;
    const currentPos = enabledIndexes.indexOf(active);
    const nextPos =
      currentPos < 0
        ? 0
        : (currentPos + delta + enabledIndexes.length) % enabledIndexes.length;
    const nextIndex = enabledIndexes[nextPos] ?? 0;
    setActive(nextIndex);
    menuRef.current
      ?.querySelector<HTMLElement>(`[data-index="${nextIndex}"]`)
      ?.focus({ preventScroll: true });
  };

  const choose = (item: ActionMenuItem) => {
    if (item.disabled) return;
    setOpen(false);
    item.onSelect();
  };

  return (
    <div className={`relative inline-flex ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!open) openMenu(true);
            else move(event.key === 'ArrowDown' ? 1 : -1);
          }
        }}
        className={
          triggerClassName ??
          'tap inline-flex h-8 items-center justify-center gap-1 rounded-sm border border-border bg-surface px-2 text-[11px] font-medium text-ink hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface'
        }
      >
        {trigger ?? '⋯'}
      </button>

      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            id={listId}
            role="menu"
            aria-label={label}
            style={{
              position: 'fixed',
              top: menu.top,
              left: menu.left,
              width: menu.width,
              transform: menu.above ? 'translateY(-100%)' : undefined,
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                move(1);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                move(-1);
              } else if (event.key === 'Home') {
                event.preventDefault();
                move(-enabledIndexes.length);
              } else if (event.key === 'End') {
                event.preventDefault();
                move(enabledIndexes.length);
              } else if (event.key === 'Tab') {
                setOpen(false);
              }
            }}
            className={`z-[100] overflow-hidden rounded-sm border border-border bg-surface p-1 shadow-hairline ${
              menu.above ? 'anim-menu-up' : 'anim-menu-down'
            }`}
          >
            {items.map((item, index) => (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                data-index={index}
                disabled={item.disabled}
                onMouseEnter={() => {
                  if (!item.disabled) setActive(index);
                }}
                onClick={() => choose(item)}
                className={`tap flex h-9 w-full items-center gap-2 rounded-sm px-2.5 text-left text-[12px] focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-45 ${
                  item.tone === 'danger' ? 'text-danger-ink' : 'text-ink'
                } ${index === active && !item.disabled ? 'bg-sand text-sand-ink' : ''}`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
