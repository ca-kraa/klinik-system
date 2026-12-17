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
 * Satu pasien = satu No. RM. Nomor HP yang sama tidak boleh dipakai pasien
 * lain, termasuk pasien dengan NIK yang sama (anti-duplikasi).
 */
export const phoneTaken = (patients, phone, ignoreRm, _nik, _personId) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  return patients.some((patient) => {
    if (patient.rm === ignoreRm) return false;
    return normalizePhone(patient.phone) === normalized;
  });
};

/** NIK yang sama tidak boleh dipakai pasien lain. */
export const nikTaken = (patients, nik, ignoreRm) => {
  const wanted = nikDigits(nik);
  if (wanted.length < 6) return false;
  return patients.some(
    (patient) => patient.rm !== ignoreRm && nikDigits(patient.nik) === wanted,
  );
};
