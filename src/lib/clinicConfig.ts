export const DOCTOR = {
  id: 'd1',
  name: 'dr. Nadine Kusuma, Sp.DVE',
  title: 'Spesialis Dermatologi, Venereologi & Estetika',
  initials: 'NK',
  room: 'Ruang konsultasi',
  bio: 'Praktik dermatologi medis, venereologi dengan protokol privasi, dan estetika berbasis bukti.',
  hours: '09:00 – 21:00',
  sip: 'SIP. 503/DINKES/2026/0142',
  services: ['Konsultasi Kulit', 'Konsultasi Kelamin', 'Tindakan Estetika'],
};

const envClinicName = (() => {
  const meta = import.meta as unknown as { env?: Record<string, string | undefined> };
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return (meta.env?.PUBLIC_CLINIC_NAME ?? proc?.env?.PUBLIC_CLINIC_NAME ?? '').trim();
})();

export const CLINIC = {
  name: envClinicName || 'Klinik Badag',
  address: 'Jl. Cendana Raya No. 24, Kebayoran Baru, Jakarta Selatan',
  whatsapp: '+62 811 9000 214',
  hours: '09:00 – 21:00',
};
