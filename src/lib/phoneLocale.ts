/**
 * Deteksi kode negara dari locale/zona waktu browser. Tidak memakai library
 * telepon apa pun dan hanya boleh dipanggil di klien.
 */
const TIMEZONE_COUNTRY: Record<string, string> = {
  'Asia/Jakarta': 'id',
  'Asia/Pontianak': 'id',
  'Asia/Makassar': 'id',
  'Asia/Jayapura': 'id',
  'Asia/Singapore': 'sg',
  'Asia/Kuala_Lumpur': 'my',
  'Asia/Bangkok': 'th',
  'Asia/Manila': 'ph',
  'Asia/Tokyo': 'jp',
  'Asia/Seoul': 'kr',
  'Asia/Shanghai': 'cn',
  'Asia/Hong_Kong': 'hk',
  'Asia/Taipei': 'tw',
  'Asia/Dubai': 'ae',
  'Asia/Riyadh': 'sa',
  'Europe/London': 'gb',
  'Europe/Amsterdam': 'nl',
  'Europe/Berlin': 'de',
  'Europe/Paris': 'fr',
  'America/New_York': 'us',
  'America/Chicago': 'us',
  'America/Denver': 'us',
  'America/Los_Angeles': 'us',
  'Australia/Sydney': 'au',
  'Australia/Melbourne': 'au',
  'Australia/Perth': 'au',
};

const regionOf = (locale: string | undefined): string | null => {
  if (!locale) return null;
  const match = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(locale);
  return match ? match[1].toLowerCase() : null;
};

export const detectCountryCode = (): string => {
  if (typeof navigator !== 'undefined') {
    const languages = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const language of languages) {
      const region = regionOf(language);
      if (region) return region;
    }
  }
  try {
    const region = regionOf(Intl.DateTimeFormat().resolvedOptions().locale);
    if (region) return region;
  } catch {
    // lanjut ke zona waktu
  }
  try {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timezone && TIMEZONE_COUNTRY[timezone]) return TIMEZONE_COUNTRY[timezone];
  } catch {
    // abaikan
  }
  return 'id';
};
