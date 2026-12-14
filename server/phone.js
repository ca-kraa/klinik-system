import { parsePhoneNumberFromString } from 'libphonenumber-js';

/**
 * Normalisasi nomor telepon server-side ke E.164.
 * Menerima 08…, 62…, +62…, dan format berpemisah.
 */
export const normalizePhone = (value, defaultCountry = 'ID') => {
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  const direct = parsePhoneNumberFromString(raw, defaultCountry);
  if (direct?.isValid()) return direct.number;

  const compact = raw.replace(/[^\d+]/g, '');
  if (!compact) return null;

  let candidate = compact;
  if (!candidate.startsWith('+')) {
    if (candidate.startsWith('00')) candidate = `+${candidate.slice(2)}`;
    else if (candidate.startsWith('0')) candidate = `+62${candidate.slice(1)}`;
    else if (defaultCountry === 'ID' && candidate.startsWith('62')) candidate = `+${candidate}`;
    else candidate = `+${candidate}`;
  }

  const parsed = parsePhoneNumberFromString(candidate);
  return parsed?.isValid() ? parsed.number : null;
};

const nikDigits = (value) => String(value ?? '').replace(/\D/g, '');

/**
 * Nomor HP dianggap bentrok hanya bila bukan milik orang yang sama. NIK yang
 * sama menandakan satu orang dengan beberapa No. RM, jadi nomor HP boleh dipakai
 * ulang untuk No. RM baru.
 */
export const phoneTaken = (patients, phone, ignoreRm, nik, personId) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  const wantedNik = nikDigits(nik);
  return patients.some((patient) => {
    if (patient.rm === ignoreRm) return false;
    if (normalizePhone(patient.phone) !== normalized) return false;
    if (wantedNik && nikDigits(patient.nik) === wantedNik) return false;
    if (personId && patient.personId === personId) return false;
    return true;
  });
};
