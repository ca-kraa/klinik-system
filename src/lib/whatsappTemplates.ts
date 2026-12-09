export interface TemplateVars {
  patientName: string;
  ticketId: string;
  queueNumber: string;
  date: string;
  time: string;
  doctor: string;
  room: string;
  clinicName: string;
  clinicAddress: string;
  pickupTime: string;
}

export interface WhatsAppTemplate {
  id: string;
  label: string;
  body: string;
}

/**
 * Template terpusat. Data klinik diisi dari variabel (settings/seed), bukan
 * ditulis langsung di template.
 */
export const WHATSAPP_TEMPLATES: WhatsAppTemplate[] = [
  {
    id: 'ticket',
    label: 'Konfirmasi tiket / booking',
    body:
      'Halo {{patientName}}, booking Anda di {{clinicName}} sudah terkonfirmasi.\n\n' +
      'ID Tiket: {{ticketId}}\n' +
      'No. Antrean: {{queueNumber}}\n' +
      'Jadwal: {{date}}, {{time}} WIB\n' +
      'Dokter: {{doctor}}\n\n' +
      'Mohon datang 15 menit sebelum jadwal dan tunjukkan tiket ini di resepsionis.\n' +
      '{{clinicAddress}}',
  },
  {
    id: 'call',
    label: 'Panggilan antrean',
    body:
      'Halo {{patientName}}, giliran Anda sudah tiba.\n\n' +
      'No. Antrean: {{queueNumber}}\n' +
      'Silakan menuju {{room}} di {{clinicName}}.\n\n' +
      'Terima kasih.',
  },
  {
    id: 'reschedule',
    label: 'Konfirmasi ubah jadwal',
    body:
      'Halo {{patientName}}, jadwal kunjungan Anda di {{clinicName}} telah diubah.\n\n' +
      'ID Tiket: {{ticketId}}\n' +
      'Jadwal baru: {{date}}, {{time}} WIB\n' +
      'Dokter: {{doctor}}\n\n' +
      'Silakan datang 15 menit sebelum jadwal.',
  },
  {
    id: 'prescription',
    label: 'Obat siap diambil',
    body:
      'Halo {{patientName}}, obat Anda di {{clinicName}} sudah siap diambil.\n\n' +
      'No. Antrean: {{queueNumber}}\n' +
      'Waktu pengambilan: {{pickupTime}}\n' +
      'Silakan menuju apotek klinik dan tunjukkan tiket Anda.\n\n' +
      '{{clinicAddress}}',
  },
  {
    id: 'reminder',
    label: 'Pengingat jadwal',
    body:
      'Halo {{patientName}}, ini pengingat jadwal kunjungan Anda.\n\n' +
      'Jadwal: {{date}}, {{time}} WIB\n' +
      'Dokter: {{doctor}}\n' +
      'Lokasi: {{clinicName}}, {{clinicAddress}}\n\n' +
      'Jika perlu mengubah jadwal, balas pesan ini.',
  },
];

const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;

/** Ganti placeholder dengan nilai; tidak memakai eval dan aman terhadap `$`. */
export const renderTemplate = (template: string, vars: Partial<TemplateVars>): string =>
  String(template ?? '').replace(PLACEHOLDER, (_, key: string) => {
    const value = vars[key as keyof TemplateVars];
    return value === undefined || value === null ? '' : String(value);
  });

export const templateVars = (vars: Partial<TemplateVars>): TemplateVars => ({
  patientName: '',
  ticketId: '',
  queueNumber: '',
  date: '',
  time: '',
  doctor: '',
  room: 'ruang dokter',
  clinicName: '',
  clinicAddress: '',
  pickupTime: '',
  ...vars,
});
