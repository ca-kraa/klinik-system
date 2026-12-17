interface Option {
  value: string;
  label: string;
}

interface SegmentedProps {
  options: Option[];
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
}

export default function Segmented({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
  disabled = false,
}: SegmentedProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`inline-flex w-full max-w-full flex-nowrap items-center gap-1 overflow-x-auto rounded-sm border border-border bg-surface-alt p-1 scroll-slim ${className}`}
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`h-10 shrink-0 snap-start whitespace-nowrap rounded-sm px-3 text-[13px] font-medium transition-all duration-200 focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg sm:h-8 disabled:cursor-not-allowed disabled:opacity-60 ${
              active ? 'bg-brand text-white' : 'text-muted hover:bg-surface hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
