import rawServices from '../stores/services.seed.json';

export interface PublicService {
  id: string;
  category: string;
  name: string;
}

export interface PublicServiceGroup {
  category: string;
  services: PublicService[];
}

const rows = Array.isArray(rawServices) ? (rawServices as Record<string, unknown>[]) : [];

/** Katalog publik: hanya nama & kategori, tanpa harga atau catatan internal. */
export const PUBLIC_SERVICES: PublicService[] = rows
  .filter((row) => row && row.active !== false)
  .map((row, index) => ({
    id: String(row.id ?? `svc-${index + 1}`),
    category: String(row.category ?? '').trim(),
    name: String(row.name ?? '').trim(),
  }))
  .filter((service) => service.category && service.name);

export const PUBLIC_SERVICE_NAMES: string[] = PUBLIC_SERVICES.map((service) => service.name);

export const PUBLIC_SERVICE_GROUPS: PublicServiceGroup[] = (() => {
  const groups = new Map<string, PublicService[]>();
  for (const service of PUBLIC_SERVICES) {
    const list = groups.get(service.category) ?? [];
    list.push(service);
    groups.set(service.category, list);
  }
  return [...groups.entries()].map(([category, services]) => ({ category, services }));
})();
