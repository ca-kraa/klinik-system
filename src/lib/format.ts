const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 });

export const formatIDR = (value: number): string => `Rp ${idr.format(Math.round(value))}`;

export const formatTime = (time: string, lang: 'id' | 'en' = 'id'): string => {
  const [hour, minute] = time.split(':').map(Number);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return time;
  if (lang === 'id') return `${String(hour).padStart(2, '0')}.${String(minute).padStart(2, '0')}`;
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${suffix}`;
};

export const formatClock = (date: Date): string =>
  `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;

export const maskName = (name: string): string =>
  name
    .trim()
    .split(/\s+/)
    .map((word) => `${word.charAt(0)}${'*'.repeat(Math.max(4, word.length - 1))}`)
    .join(' ');

export const maskNik = (nik?: string): string => {
  if (!nik) return '—';
  const digits = nik.replace(/\s/g, '');
  if (digits.length <= 8) return '*'.repeat(digits.length);
  return `${digits.slice(0, 4)}${'*'.repeat(digits.length - 8)}${digits.slice(-4)}`;
};

/** Nomor HP tetap bisa dikenali pemiliknya lewat 4 digit awal dan akhir. */
export const maskPhone = (phone: string): string => {
  if (!phone) return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '*'.repeat(digits.length);
  const head = digits.slice(0, 4);
  const tail = digits.slice(-4);
  return `${head}${'*'.repeat(Math.max(2, digits.length - 8))}${tail}`;
};

/** Tanggal lahir hanya menampilkan tahun agar data pribadi tidak terbuka penuh. */
export const maskBirthDate = (iso?: string): string => {
  if (!iso) return '—';
  const year = iso.slice(0, 4);
  return /^\d{4}$/.test(year) ? `**-**-${year}` : '—';
};

export const formatPhone = (phone: string): string => phone;
