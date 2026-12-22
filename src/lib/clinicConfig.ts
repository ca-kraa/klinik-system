export const DOCTOR = {
  id: 'd1',
  name: 'dr. Nadine Kusuma, Sp.DVE',
  title: 'Spesialis Dermatologi, Venereologi & Estetika',
  // Monogram memakai inisial dokter (bukan nama brand) agar konsisten
  // di header, tiket, nota, dan rekam medis.
  initials: 'NK',
  room: 'Ruang konsultasi',
  bio: 'Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.',
  hours: '09:00 – 17:00',
  sip: 'SIP. 503/DINKES/2026/0142',
  services: ['Konsultasi Kulit', 'Konsultasi Kelamin', 'Tindakan Estetika'],
};

// Akses harus statis agar Vite bisa mengganti nilainya di klien; fallback
// process.env dipakai saat modul yang sama diimpor server Node.
const viteClinicName = (import.meta.env?.PUBLIC_CLINIC_NAME as string | undefined) ?? '';
const nodeClinicName =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PUBLIC_CLINIC_NAME ?? '';
const envClinicName = (viteClinicName || nodeClinicName).trim();

export const CLINIC = {
  name: envClinicName || 'DERMA VE',
  address: 'Kota Payakumbuh, Sumatera Barat',
  city: 'Payakumbuh',
  province: 'Sumatera Barat',
  country: 'ID',
  whatsapp: '+62 823-7883-1977',
  hours: '09:00 – 17:00',
};
