import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string | null;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
  /** Varian ukuran: xs untuk formulir padat, sm untuk toolbar/kalender. */
  size?: 'xs' | 'sm' | 'md';
}

const LIST_MAX = 224;

interface MenuRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  above: boolean;
}

const measure = (element: HTMLElement): MenuRect => {
  const rect = element.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const spaceAbove = rect.top - 8;
  const above = spaceBelow < 168 && spaceAbove > spaceBelow;
  const width = Math.min(rect.width, Math.max(120, window.innerWidth - 16));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
  return {
    top: above ? rect.top - 4 : rect.bottom + 4,
    left,
    width,
    maxHeight: Math.max(140, Math.min(LIST_MAX, (above ? spaceAbove : spaceBelow) - 4)),
    above,
  };
};

export default function Select({
  value,
  options,
  onChange,
  placeholder = 'Silahkan dipilih',
  ariaLabel,
  className = '',
  disabled = false,
  size = 'md',
}: SelectProps) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState<MenuRect | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const selected = options.find((option) => option.value === value) ?? null;

  useEffect(() => {
    if (!open) return;

    const index = options.findIndex((option) => option.value === value);
    setActive(index >= 0 ? index : 0);
    if (buttonRef.current) setMenu(measure(buttonRef.current));

    const reposition = () => {
      if (buttonRef.current) setMenu(measure(buttonRef.current));
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) return;
      reposition();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, options, value]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    setOpen(false);
  };

  const nextEnabled = (from: number, delta: number): number => {
    if (options.length === 0) return from;
    for (let step = 1; step <= options.length; step += 1) {
      const candidate = (from + delta * step + options.length) % options.length;
      if (!options[candidate]?.disabled) return candidate;
    }
    return from;
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {
        setOpen(true);
        return;
      }
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => nextEnabled(current, delta));
      return;
    }
    if ((event.key === 'Enter' || event.key === ' ') && open) {
      event.preventDefault();
      choose(active);
    }
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={onKeyDown}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        className={`tap flex w-full items-center justify-between gap-2 rounded-sm border bg-surface text-left focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50 ${
          size === 'xs'
            ? 'h-9 px-2.5 text-[12px]'
            : size === 'sm'
              ? 'h-8 px-2 text-[11px]'
              : 'h-10 px-3 text-sm'
        } ${open ? 'border-brand' : 'border-border'}`}
      >
        <span className={selected ? 'truncate text-ink' : 'truncate text-muted'}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDown
          size={14}
          strokeWidth={1.8}
          aria-hidden="true"
          className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open &&
        menu &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              top: menu.top,
              left: menu.left,
              width: menu.width,
              maxHeight: menu.maxHeight,
              transform: menu.above ? 'translateY(-100%)' : undefined,
            }}
            data-select-menu="true"
            className="anim-fade-up scroll-slim z-[95] overflow-y-auto rounded-sm border border-border bg-surface p-1 shadow-hairline"
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={option.disabled}
                    onMouseEnter={() => {
                      if (!option.disabled) setActive(index);
                    }}
                    onClick={() => choose(index)}
                    className={`tap flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-45 ${
                      option.disabled
                        ? 'text-muted'
                        : index === active
                          ? 'bg-sand text-sand-ink'
                          : 'text-ink'
                    }`}
                  >
                    <span className="truncate">{option.label}</span>
                    {isSelected && (
                      <Check size={13} strokeWidth={2} className="shrink-0 text-brand" aria-hidden="true" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}
