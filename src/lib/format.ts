const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export const formatIDR = (value: number): string => `Rp ${idr.format(Math.round(value))}`;

import type { Lang } from './i18n';

export const formatTime = (time: string, lang: Lang = 'id'): string => {
  const [hour, minute] = time.split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return time;
  const separator = lang === 'en' ? ':' : '.';
  return `${String(hour).padStart(2, '0')}${separator}${String(minute).padStart(2, '0')}`;
};

export const formatClock = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

// Peran internal selalu melihat identitas asli. Masking hanya untuk layar
// publik, akun pasien, atau permintaan tanpa sesi staf.
const INTERNAL_ROLES = new Set([
  'admin',
  'superadmin',
  'super_admin',
  'dokter',
  'doctor',
  'apoteker',
  'apothecary',
  'pharmacist',
  'kasir',
  'cashier',
  'register',
  'front_desk',
  'frontdesk',
]);

export const isInternalRole = (role?: string | null): boolean =>
  INTERNAL_ROLES.has(String(role ?? '').trim().toLowerCase());

/**
 * Samarkan nama hanya untuk tampilan publik. Bila peran staf diberikan,
 * nama asli dikembalikan tanpa diubah agar rekam medis dan dokumen internal
 * tetap terbaca.
 */
export const maskName = (name: string, role?: string | null): string => {
  if (isInternalRole(role)) return name;
  return name
    .trim()
    .split(/\s+/)
    .map((word) => `${word.charAt(0)}${'*'.repeat(Math.max(4, word.length - 1))}`)
    .join(' ');
};

export const maskNik = (nik?: string): string => {
  if (!nik) return '—';
  const digits = nik.replace(/\s/g, '');
  if (digits.length <= 8) return '*'.repeat(digits.length);
  return `${digits.slice(0, 4)}${'*'.repeat(digits.length - 8)}${digits.slice(-4)}`;
};

export const maskPhone = (phone: string): string => {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '*'.repeat(digits.length);
  const head = digits.slice(0, 4);
  const tail = digits.slice(-4);
  return `${head}${'*'.repeat(Math.max(2, digits.length - 8))}${tail}`;
};

export const maskBirthDate = (iso?: string): string => {
  if (!iso) return '—';
  const year = iso.slice(0, 4);
  return /^\d{4}$/.test(year) ? `**-**-${year}` : '—';
};

export const formatPhone = (phone: string): string => phone;

export const ageDetail = (iso?: string): string => {
  if (!iso) return '—';
  const birth = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth > new Date()) return '—';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} tahun`);
  if (months > 0) parts.push(`${months} bulan`);
  if (days > 0 || parts.length === 0) parts.push(`${days} hari`);
  return parts.join(' ');
};

export const ageShort = (iso?: string): string => {
  if (!iso) return '—';
  const birth = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(birth.getTime()) || birth > new Date()) return '—';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  const parts: string[] = [];
  if (years > 0) parts.push(`${years} thn`);
  if (months > 0) parts.push(`${months} bln`);
  if (days > 0 && parts.length === 0) parts.push(`${days} hr`);
  return parts.join(' ');
};

export const MAX_PHONE_DIGITS = 13;

export const digitsOnly = (value: string, max = MAX_PHONE_DIGITS): string =>
  value.replace(/\D/g, '').slice(0, max);

const PATIENT_CODE_DATE_DIGITS = 6;
const PATIENT_CODE_SEQ_DIGITS = 3;

/** Format nomor RM dari angka saja, mis. 041226001 -> RM-041226-001. */
export const formatRmInput = (value: string): string => {
  const digits = value
    .replace(/\D/g, '')
    .slice(0, PATIENT_CODE_DATE_DIGITS + PATIENT_CODE_SEQ_DIGITS);
  if (!digits) return '';
  const date = digits.slice(0, PATIENT_CODE_DATE_DIGITS);
  const sequence = digits.slice(PATIENT_CODE_DATE_DIGITS);
  return sequence ? `RM-${date}-${sequence}` : `RM-${date}`;
};
