import { createElement, useState } from 'react';
import Segmented from '../../ui/react/Segmented';
import {
  BODY_MAP_LABELS,
  BODY_OUTLINE,
  BODY_VIEW_ZONES,
  bodyMapGroups,
  bodyZoneLabel,
  describeBodyMap,
  type BodyView,
  type BodyZoneShape,
} from '../../../lib/bodyMap';

export { BODY_MAP_LABELS, bodyMapGroups, describeBodyMap };

const VIEW_OPTIONS = [
  { value: 'depan', label: 'Tampak depan' },
  { value: 'belakang', label: 'Tampak belakang' },
];

interface FigureProps {
  view: BodyView;
  value: string[];
  onToggle?: (id: string) => void;
  className?: string;
}

const Shape = ({
  shape,
  className,
  children,
  ...rest
}: {
  shape: BodyZoneShape;
  className?: string;
  children?: React.ReactNode;
} & Record<string, unknown>) =>
  createElement(shape.element, { ...shape.attrs, ...rest, className }, children);

export function BodyFigure({
  view,
  value,
  onToggle,
  className = 'mx-auto h-[300px] w-auto',
}: FigureProps) {
  const zoneClass = (id: string) =>
    onToggle
      ? `cursor-pointer transition-colors focus:outline-none focus-visible:outline-none ${
          value.includes(id)
            ? 'fill-brand/30 stroke-brand'
            : 'fill-transparent stroke-transparent hover:fill-brand/15'
        }`
      : value.includes(id)
        ? 'fill-brand/30 stroke-brand'
        : 'fill-transparent stroke-transparent';

  const zoneProps = (id: string) => ({
    role: onToggle ? ('button' as const) : undefined,
    tabIndex: onToggle ? 0 : undefined,
    'aria-pressed': onToggle ? value.includes(id) : undefined,
    'aria-label': BODY_MAP_LABELS[id],
    onClick: onToggle ? () => onToggle(id) : undefined,
    onKeyDown: onToggle
      ? (event: React.KeyboardEvent<SVGElement>) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onToggle(id);
          }
        }
      : undefined,
    className: zoneClass(id),
    strokeWidth: 1,
  });

  return (
    <svg
      viewBox="0 0 200 320"
      className={className}
      aria-label="Peta lokasi lesi"
      role={onToggle ? 'group' : 'img'}
    >
      <g className="fill-surface stroke-border" strokeWidth={1.2}>
        {BODY_OUTLINE.map((shape, index) => (
          <Shape key={`outline-${index}`} shape={shape} />
        ))}
      </g>

      <g>
        {BODY_VIEW_ZONES[view].map((shape) => (
          <Shape key={shape.id} shape={shape} {...zoneProps(shape.id!)}>
            <title>{bodyZoneLabel(shape.id!)}</title>
          </Shape>
        ))}
      </g>
    </svg>
  );
}

interface Props {
  value: string[];
  onChange: (next: string[]) => void;
}

export default function BodyMap({ value, onChange }: Props) {
  const [view, setView] = useState<BodyView>('depan');

  const toggle = (id: string) => {
    onChange(value.includes(id) ? value.filter((item) => item !== id) : [...value, id]);
  };

  return (
    <div className="space-y-3">
      <Segmented
        ariaLabel="Tampak peta tubuh"
        value={view}
        onChange={(next) => setView(next === 'belakang' ? 'belakang' : 'depan')}
        options={VIEW_OPTIONS}
      />

      <div className="rounded-md border border-border bg-surface-alt p-3">
        <BodyFigure view={view} value={value} onToggle={toggle} />
      </div>

      {value.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {bodyMapGroups(value).map((group) => (
            <button
              key={group.label}
              type="button"
              onClick={() => onChange(value.filter((id) => !group.ids.includes(id)))}
              className="inline-flex items-center gap-1 rounded-sm border border-border bg-sand px-2 py-1 text-[12px] font-medium leading-relaxed text-sand-ink hover:bg-sand/80"
              aria-label={`Hapus tanda ${group.label}`}
            >
              {group.label}
              <span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
