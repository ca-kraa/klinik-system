export const DOCTOR = {
  id: 'd1',
  name: 'dr. Nadine Kusuma, Sp.DVE',
  title: 'Spesialis Dermatologi, Venereologi & Estetika',
  room: 'Ruang konsultasi',
  bio: 'Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.',
  hours: '09:00 – 17:00',
  sip: 'SIP. 503/DINKES/2026/0142',
  services: ['Konsultasi Kulit', 'Konsultasi Kelamin', 'Tindakan Estetika'],
};



const viteClinicName = (import.meta.env?.PUBLIC_CLINIC_NAME as string | undefined) ?? '';
const nodeClinicName =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PUBLIC_CLINIC_NAME ?? '';
const envClinicName = (viteClinicName || nodeClinicName).trim();


export const currentSip = (): string => {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem('dv_clinic:settings');
      if (raw) {
        const parsed = JSON.parse(raw) as { value?: string } | Record<string, unknown>;
        const inner = 'value' in parsed && typeof parsed.value === 'string' ? JSON.parse(parsed.value) : parsed;
        const sip = (inner as { sip?: unknown }).sip;
        if (typeof sip === 'string' && sip.trim()) return sip.trim();
      }
    }
  } catch {
    
  }
  return DOCTOR.sip;
};

export const currentClinicHours = (): string => {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem('dv_clinic:settings');
      if (raw) {
        const parsed = JSON.parse(raw) as { value?: string } | Record<string, unknown>;
        const inner = 'value' in parsed && typeof parsed.value === 'string' ? JSON.parse(parsed.value) : parsed;
        const openTime = (inner as { openTime?: unknown }).openTime;
        const closeTime = (inner as { closeTime?: unknown }).closeTime;
        if (typeof openTime === 'string' && typeof closeTime === 'string' && openTime.trim() && closeTime.trim()) {
          return `${openTime.trim()} – ${closeTime.trim()}`;
        }
      }
    }
  } catch {
    
  }
  return CLINIC.hours;
};

export const CLINIC = {
  name: envClinicName || 'DERMA VE',
  address: 'Kota Payakumbuh, Sumatera Barat',
  city: 'Payakumbuh',
  province: 'Sumatera Barat',
  country: 'ID',
  whatsapp: '+62 823-7883-1977',
  hours: '09:00 – 17:00',
};
