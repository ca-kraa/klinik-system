import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  value: string | null;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}

const LIST_MAX = 224;

interface MenuRect {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  above: boolean;
}

/** Posisi menu dihitung dari tombol, lalu dirender lewat portal agar tidak terpotong container. */
const measure = (element: HTMLElement): MenuRect => {
  const rect = element.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom - 8;
  const spaceAbove = rect.top - 8;
  const above = spaceBelow < 168 && spaceAbove > spaceBelow;
  return {
    top: above ? rect.top - 4 : rect.bottom + 4,
    left: rect.left,
    width: rect.width,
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

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setOpen(false);
    };
    const close = () => setOpen(false);
    // Scroll di halaman menutup menu, tetapi scroll di dalam daftar opsi harus tetap jalan.
    const onScroll = (event: Event) => {
      const target = event.target as Node | null;
      if (target && listRef.current?.contains(target)) return;
      close();
    };

    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, options, value]);

  const choose = (index: number) => {
    const option = options[index];
    if (!option) return;
    onChange(option.value);
    setOpen(false);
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
      setActive((current) => (current + delta + options.length) % options.length);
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
        className={`tap flex h-10 w-full items-center justify-between gap-2 rounded-sm border bg-surface px-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg disabled:cursor-not-allowed disabled:opacity-50 ${
          open ? 'border-brand' : 'border-border'
        }`}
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
            className="scroll-slim z-[60] overflow-y-auto rounded-sm border border-border bg-surface p-1 shadow-hairline"
          >
            {options.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(index)}
                    className={`tap flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left text-[13px] focus-visible:ring-2 focus-visible:ring-brand ${
                      index === active ? 'bg-sand text-sand-ink' : 'text-ink'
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
