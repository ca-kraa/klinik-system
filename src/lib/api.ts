// Klien API untuk backend lokal (server/api.js).
//
// Aksi store tetap memperbarui state lokal lebih dulu (UI langsung responsif),
// lalu memanggil endpoint yang sesuai. Bila backend tidak tersedia (hosting
// statis), pemanggilan dilewati dan aplikasi tetap memakai localStorage.
//
// Semua panggilan bersifat "fire and forget": kegagalan jaringan tidak boleh
// memblokir alur klinik di layar.
import type { ActiveCall, MedicalRecord, Soap } from '../stores/clinic';
import type {
  Booking,
  Drug,
  Invoice,
  Patient,
  Prescription,
  StaffMember,
  StaffRole,
  StockItem,
} from '../stores/seed';

type JsonObject = Record<string, unknown>;

const ENDPOINT = '/api';
const timers = new Map<string, number>();

let reachable: boolean | null = null;

const segment = (value: string): string => encodeURIComponent(value);

const send = async (method: string, path: string, body?: JsonObject): Promise<unknown | null> => {
  if (reachable === false) return null;
  try {
    const response = await fetch(`${ENDPOINT}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
      credentials: 'same-origin',
    });
    reachable = true;
    if (!response.ok) return null;
    return (await response.json().catch(() => ({}))) as unknown;
  } catch {
    // Server lokal tidak ada (mis. dibuka dari GitHub Pages).
    reachable = false;
    return null;
  }
};

/** Kirim setelah jeda singkat; dipakai untuk input yang berubah tiap ketikan. */
const debounced = (method: string, path: string, body: JsonObject, delay = 250): void => {
  const key = `${method} ${path}`;
  const pending = timers.get(key);
  if (pending) window.clearTimeout(pending);
  timers.set(
    key,
    window.setTimeout(() => {
      timers.delete(key);
      void send(method, path, body);
    }, delay),
  );
};

export type DisplayUnlock = 'ok' | 'invalid' | 'unconfigured';

export interface RemoteLogin {
  ok: boolean;
  code?: 'invalid-id' | 'inactive' | 'password';
  id?: string;
  name?: string;
  role?: StaffRole;
}

/** Login lewat server; null berarti backend tidak tersedia. */
export const loginRemote = async (
  staffId: string,
  password: string,
): Promise<RemoteLogin | null> => {
  if (reachable === false) return null;
  try {
    const response = await fetch(`${ENDPOINT}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ staffId, password }),
      cache: 'no-store',
      credentials: 'same-origin',
    });
    reachable = true;
    return (await response.json()) as RemoteLogin;
  } catch {
    reachable = false;
    return null;
  }
};

export const api = {
  // Pasien
  addPatient: (patient: Patient) => void send('POST', '/patients', { patient }),
  updatePatient: (rm: string, patch: Partial<Patient>) =>
    void send('PATCH', `/patients/${segment(rm)}`, { patch }),

  // Booking & slot
  addBooking: (booking: Booking) => void send('POST', '/bookings', { booking }),
  deleteBooking: (code: string) => void send('DELETE', `/bookings/${segment(code)}`),
  setSlot: (date: string, time: string, state: string) =>
    void send('POST', '/slots', { date, time, state }),

  // Resep
  addPrescription: (prescription: Prescription) =>
    void send('POST', '/prescriptions', { prescription }),
  updatePrescription: (id: string, patch: Partial<Prescription>) =>
    debounced('PATCH', `/prescriptions/${segment(id)}`, { patch }, 120),

  // Tagihan
  addInvoice: (invoice: Invoice) => void send('POST', '/invoices', { invoice }),
  updateInvoice: (id: string, patch: Partial<Invoice>) =>
    void send('PATCH', `/invoices/${segment(id)}`, { patch }),
  payInvoice: (invoice: Invoice) =>
    void send('POST', `/invoices/${segment(invoice.id)}/pay`, { payment: invoice }),

  // Rekam medis & SOAP
  saveMedicalRecord: (code: string, record: MedicalRecord) =>
    debounced('PUT', `/medical-records/${segment(code)}`, { record }, 300),
  saveSoap: (code: string, soap: Soap) => debounced('PUT', `/soap/${segment(code)}`, { soap }, 400),
  setBookingAllergies: (code: string, allergies: string[]) =>
    void send('PUT', `/bookings/${segment(code)}/allergies`, { allergies }),

  // Panggilan
  postCall: (call: ActiveCall) => void send('POST', '/calls', { call }),
  clearCall: () => void send('DELETE', '/calls'),

  // Staf
  addStaff: (staff: StaffMember) => void send('POST', '/staff', { staff }),
  updateStaff: (id: string, patch: Partial<StaffMember>) =>
    void send('PATCH', `/staff/${segment(id)}`, { patch }),

  // Stok & katalog
  addStock: (item: StockItem) => void send('POST', '/stock', { item }),
  saveStockEntry: (originalName: string, drug: Drug | undefined, item: StockItem | undefined) =>
    void send('POST', '/stock-entry', { originalName, drug, item }),
  addDrug: (drug: Drug, item: StockItem) => void send('POST', '/drugs', { drug, item }),

  // Auth
  logout: () => void send('POST', '/auth/logout'),

  // Layar antrean (tanpa login staf)
  unlockDisplay: async (code: string): Promise<DisplayUnlock | null> => {
    try {
      const response = await fetch(`${ENDPOINT}/public/display/unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (response.ok) return 'ok';
      const data = (await response.json().catch(() => ({}))) as { error?: { code?: string } };
      return data.error?.code === 'display_not_configured' ? 'unconfigured' : 'invalid';
    } catch {
      return null;
    }
  },

  // Pengaturan
  saveSettings: (settings: JsonObject) => void send('PUT', '/settings', { settings }),
  saveDisplayCode: (displayCode: string) => void send('PUT', '/settings', { displayCode }),
};

export interface ApiKeyMeta {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export const listApiKeys = async (): Promise<ApiKeyMeta[]> => {
  try {
    const response = await fetch(`${ENDPOINT}/keys`, { cache: 'no-store', credentials: 'same-origin' });
    if (!response.ok) return [];
    const data = (await response.json()) as { items?: ApiKeyMeta[] };
    return Array.isArray(data.items) ? data.items.filter((item) => !item.revokedAt) : [];
  } catch {
    return [];
  }
};

export const createApiKey = async (
  name: string,
): Promise<{ key: string; meta: ApiKeyMeta } | null> => {
  try {
    const response = await fetch(`${ENDPOINT}/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) return null;
    return (await response.json()) as { key: string; meta: ApiKeyMeta };
  } catch {
    return null;
  }
};

export const revokeApiKey = async (id: string): Promise<boolean> => {
  try {
    const response = await fetch(`${ENDPOINT}/keys/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      cache: 'no-store',
      credentials: 'same-origin',
    });
    return response.ok;
  } catch {
    return false;
  }
};

export interface AuditEntry {
  id: string;
  at: string;
  actor: { id?: string; name?: string; role?: string };
  action: string;
  detail: string | null;
  method?: string;
  status?: number;
}

/** Log aktivitas staf; null berarti backend tidak tersedia. */
export const fetchAuditLog = async (limit = 200): Promise<AuditEntry[] | null> => {
  try {
    const response = await fetch(`${ENDPOINT}/audit?limit=${limit}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { items?: AuditEntry[] };
    return Array.isArray(data.items) ? data.items : [];
  } catch {
    return null;
  }
};

export interface PublicSlot {
  time: string;
  taken: number;
  seatsLeft: number;
  state: 'available' | 'booked' | 'past';
}

export interface PublicAvailability {
  date: string;
  closed: boolean;
  capacity: number;
  slots: PublicSlot[];
}

export const fetchPublicAvailability = async (
  date: string,
): Promise<PublicAvailability | null> => {
  try {
    const response = await fetch(`${ENDPOINT}/public/availability?date=${encodeURIComponent(date)}`, {
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return (await response.json()) as PublicAvailability;
  } catch {
    return null;
  }
};

export interface PublicBookingInput {
  name: string;
  phone: string;
  rm?: string;
  dob?: string;
  category: string;
  concern?: string;
  date: string;
  time: string;
  prescription?: { doctorName?: string; note?: string; photoName?: string };
  website?: string;
}

export type PublicBookingResult =
  | { ok: true; booking: Booking; patient: { rm: string; name: string; memberNo?: string | null } }
  | { ok: false; status: number; code?: string; message?: string }
  | null;

export const createPublicBooking = async (
  input: PublicBookingInput,
): Promise<PublicBookingResult> => {
  try {
    const response = await fetch(`${ENDPOINT}/public/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
      cache: 'no-store',
    });
    const data = (await response.json().catch(() => ({}))) as {
      booking?: Booking;
      patient?: { rm: string; name: string; memberNo?: string | null };
      error?: { code?: string; message?: string };
    };
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: data.error?.code,
        message: data.error?.message,
      };
    }
    if (!data.booking || !data.patient) return null;
    return { ok: true, booking: data.booking, patient: data.patient };
  } catch {
    return null;
  }
};
