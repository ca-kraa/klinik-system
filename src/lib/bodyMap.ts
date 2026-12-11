export type BodyView = 'depan' | 'belakang';

export type BodyShapeElement = 'circle' | 'rect' | 'path' | 'ellipse';

export interface BodyZoneShape {
  id?: string;
  element: BodyShapeElement;
  attrs: Record<string, string | number>;
  /** Titik anatomi untuk dot & garis penunjuk pada PDF. */
  point?: [number, number];
}

export const BODY_MAP_LABELS: Record<string, string> = {
  'depan:kepala': 'Kepala & wajah',
  'depan:leher': 'Leher',
  'depan:dada': 'Dada',
  'depan:perut': 'Perut',
  'depan:genital': 'Genital / perianal',
  'depan:lengan-atas-kanan': 'Lengan atas kanan',
  'depan:lengan-bawah-kanan': 'Lengan bawah kanan',
  'depan:tangan-kanan': 'Tangan kanan',
  'depan:lengan-atas-kiri': 'Lengan atas kiri',
  'depan:lengan-bawah-kiri': 'Lengan bawah kiri',
  'depan:tangan-kiri': 'Tangan kiri',
  'depan:paha-kanan': 'Paha kanan',
  'depan:tungkai-kanan': 'Tungkai kanan',
  'depan:kaki-kanan': 'Kaki kanan',
  'depan:paha-kiri': 'Paha kiri',
  'depan:tungkai-kiri': 'Tungkai kiri',
  'depan:kaki-kiri': 'Kaki kiri',
  'belakang:kepala': 'Kepala belakang',
  'belakang:tengkuk': 'Tengkuk',
  'belakang:punggung-atas': 'Punggung atas',
  'belakang:punggung-bawah': 'Punggung bawah',
  'belakang:bokong': 'Bokong',
  'belakang:lengan-atas-kanan': 'Lengan atas kanan',
  'belakang:lengan-bawah-kanan': 'Lengan bawah kanan',
  'belakang:tangan-kanan': 'Tangan kanan',
  'belakang:lengan-atas-kiri': 'Lengan atas kiri',
  'belakang:lengan-bawah-kiri': 'Lengan bawah kiri',
  'belakang:tangan-kiri': 'Tangan kiri',
  'belakang:paha-kanan': 'Paha kanan',
  'belakang:tungkai-kanan': 'Tungkai kanan',
  'belakang:kaki-kanan': 'Kaki kanan',
  'belakang:paha-kiri': 'Paha kiri',
  'belakang:tungkai-kiri': 'Tungkai kiri',
  'belakang:kaki-kiri': 'Kaki kiri',
};

const VIEW_LABEL: Record<BodyView, string> = { depan: 'Depan', belakang: 'Belakang' };
const LEG_SEGMENTS = ['paha', 'tungkai', 'kaki'] as const;

export const bodyZoneLabel = (id: string): string => BODY_MAP_LABELS[id] ?? id;

const baseLabelOf = (id: string): string =>
  bodyZoneLabel(id)
    .replace(/\s+(kanan|kiri)$/i, '')
    .trim();

export interface BodyMapGroup {
  label: string;
  ids: string[];
}

export const bodyMapGroups = (ids: string[]): BodyMapGroup[] => {
  const groups: BodyMapGroup[] = [];

  (['depan', 'belakang'] as BodyView[]).forEach((view) => {
    const entries = ids.filter((id) => id.startsWith(`${view}:`));
    if (entries.length === 0) return;

    const remaining = new Set(entries);
    const parts: BodyMapGroup[] = [];

    const wholeLeg = LEG_SEGMENTS.every(
      (segment) =>
        remaining.has(`${view}:${segment}-kanan`) && remaining.has(`${view}:${segment}-kiri`),
    );
    if (wholeLeg) {
      const legIds = LEG_SEGMENTS.flatMap((segment) => [
        `${view}:${segment}-kanan`,
        `${view}:${segment}-kiri`,
      ]);
      legIds.forEach((id) => remaining.delete(id));
      parts.push({ label: 'Kaki', ids: legIds });
    }

    Array.from(remaining).forEach((id) => {
      if (!remaining.has(id)) return;
      const pair = id.endsWith('-kanan')
        ? id.replace(/-kanan$/, '-kiri')
        : id.endsWith('-kiri')
          ? id.replace(/-kiri$/, '-kanan')
          : null;
      if (pair && remaining.has(pair)) {
        remaining.delete(id);
        remaining.delete(pair);
        parts.push({ label: baseLabelOf(id), ids: [id, pair] });
        return;
      }
      remaining.delete(id);
      parts.push({ label: bodyZoneLabel(id), ids: [id] });
    });

    groups.push(...parts.map((part) => ({ ...part, label: `${VIEW_LABEL[view]}: ${part.label}` })));
  });

  return groups;
};

export const describeBodyMap = (ids: string[]): string =>
  bodyMapGroups(ids)
    .map((group) => group.label)
    .join(', ');

/** Siluet bersama untuk kedua tampak (tanpa zona interaktif). */
export const BODY_OUTLINE: BodyZoneShape[] = [
  { element: 'circle', attrs: { cx: 100, cy: 34, r: 20 } },
  { element: 'rect', attrs: { x: 92, y: 54, width: 16, height: 12, rx: 3 } },
  { element: 'path', attrs: { d: 'M64 66 Q100 56 136 66 L130 150 Q100 158 70 150 Z' } },
  { element: 'path', attrs: { d: 'M64 68 L48 126 L56 128 L72 78 Z' } },
  { element: 'path', attrs: { d: 'M48 126 L56 128 L44 178 L36 176 Z' } },
  { element: 'circle', attrs: { cx: 38, cy: 186, r: 8 } },
  { element: 'path', attrs: { d: 'M136 68 L152 126 L144 128 L128 78 Z' } },
  { element: 'path', attrs: { d: 'M152 126 L144 128 L156 178 L164 176 Z' } },
  { element: 'circle', attrs: { cx: 162, cy: 186, r: 8 } },
  { element: 'path', attrs: { d: 'M78 150 L72 226 L86 228 L94 155 Z' } },
  { element: 'path', attrs: { d: 'M72 226 L86 228 L80 292 L66 290 Z' } },
  { element: 'ellipse', attrs: { cx: 72, cy: 300, rx: 12, ry: 7 } },
  { element: 'path', attrs: { d: 'M122 150 L128 226 L114 228 L106 155 Z' } },
  { element: 'path', attrs: { d: 'M128 226 L114 228 L120 292 L134 290 Z' } },
  { element: 'ellipse', attrs: { cx: 128, cy: 300, rx: 12, ry: 7 } },
];

const limbZones = (view: BodyView): BodyZoneShape[] => {
  const prefix = `${view}:`;
  return [
    {
      id: `${prefix}lengan-atas-kanan`,
      element: 'path',
      attrs: { d: 'M64 68 L48 126 L56 128 L72 78 Z' },
      point: [58, 96],
    },
    {
      id: `${prefix}lengan-bawah-kanan`,
      element: 'path',
      attrs: { d: 'M48 126 L56 128 L44 178 L36 176 Z' },
      point: [45, 150],
    },
    {
      id: `${prefix}tangan-kanan`,
      element: 'circle',
      attrs: { cx: 38, cy: 186, r: 8 },
      point: [38, 186],
    },
    {
      id: `${prefix}lengan-atas-kiri`,
      element: 'path',
      attrs: { d: 'M136 68 L152 126 L144 128 L128 78 Z' },
      point: [142, 96],
    },
    {
      id: `${prefix}lengan-bawah-kiri`,
      element: 'path',
      attrs: { d: 'M152 126 L144 128 L156 178 L164 176 Z' },
      point: [155, 150],
    },
    {
      id: `${prefix}tangan-kiri`,
      element: 'circle',
      attrs: { cx: 162, cy: 186, r: 8 },
      point: [162, 186],
    },
    {
      id: `${prefix}paha-kanan`,
      element: 'path',
      attrs: { d: 'M78 150 L72 226 L86 228 L94 155 Z' },
      point: [84, 190],
    },
    {
      id: `${prefix}tungkai-kanan`,
      element: 'path',
      attrs: { d: 'M72 226 L86 228 L80 292 L66 290 Z' },
      point: [76, 260],
    },
    {
      id: `${prefix}kaki-kanan`,
      element: 'ellipse',
      attrs: { cx: 72, cy: 300, rx: 12, ry: 7 },
      point: [72, 300],
    },
    {
      id: `${prefix}paha-kiri`,
      element: 'path',
      attrs: { d: 'M122 150 L128 226 L114 228 L106 155 Z' },
      point: [116, 190],
    },
    {
      id: `${prefix}tungkai-kiri`,
      element: 'path',
      attrs: { d: 'M128 226 L114 228 L120 292 L134 290 Z' },
      point: [124, 260],
    },
    {
      id: `${prefix}kaki-kiri`,
      element: 'ellipse',
      attrs: { cx: 128, cy: 300, rx: 12, ry: 7 },
      point: [128, 300],
    },
  ];
};

export const BODY_VIEW_ZONES: Record<BodyView, BodyZoneShape[]> = {
  depan: [
    {
      id: 'depan:kepala',
      element: 'circle',
      attrs: { cx: 100, cy: 34, r: 20 },
      point: [100, 34],
    },
    {
      id: 'depan:leher',
      element: 'rect',
      attrs: { x: 92, y: 54, width: 16, height: 12, rx: 3 },
      point: [100, 60],
    },
    {
      id: 'depan:dada',
      element: 'path',
      attrs: { d: 'M64 66 Q100 56 136 66 L133 105 Q100 112 67 105 Z' },
      point: [100, 86],
    },
    {
      id: 'depan:perut',
      element: 'path',
      attrs: { d: 'M67 105 Q100 112 133 105 L130 150 Q100 158 70 150 Z' },
      point: [100, 128],
    },
    {
      id: 'depan:genital',
      element: 'rect',
      attrs: { x: 90, y: 146, width: 20, height: 12, rx: 3 },
      point: [100, 152],
    },
    ...limbZones('depan'),
  ],
  belakang: [
    {
      id: 'belakang:kepala',
      element: 'circle',
      attrs: { cx: 100, cy: 34, r: 20 },
      point: [100, 34],
    },
    {
      id: 'belakang:tengkuk',
      element: 'rect',
      attrs: { x: 92, y: 54, width: 16, height: 12, rx: 3 },
      point: [100, 60],
    },
    {
      id: 'belakang:punggung-atas',
      element: 'path',
      attrs: { d: 'M64 66 Q100 56 136 66 L133 105 Q100 112 67 105 Z' },
      point: [100, 86],
    },
    {
      id: 'belakang:punggung-bawah',
      element: 'path',
      attrs: { d: 'M67 105 Q100 112 133 105 L130 150 Q100 158 70 150 Z' },
      point: [100, 128],
    },
    {
      id: 'belakang:bokong',
      element: 'ellipse',
      attrs: { cx: 100, cy: 148, rx: 26, ry: 8 },
      point: [100, 150],
    },
    ...limbZones('belakang'),
  ],
};

/** Titik tengah zona untuk label/callout; fallback ke pusat siluet. */
export const zonePoint = (shape: BodyZoneShape): [number, number] => {
  if (shape.point) return shape.point;
  const { cx, cy, x, y, width, height } = shape.attrs as Record<string, number>;
  if (typeof cx === 'number' && typeof cy === 'number') return [cx, cy];
  if (typeof x === 'number' && typeof y === 'number') {
    return [x + (width ?? 0) / 2, y + (height ?? 0) / 2];
  }
  return [100, 160];
};
