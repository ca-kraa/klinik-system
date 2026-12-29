import { parsePhoneNumberFromString } from 'libphonenumber-js';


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


export const phoneTaken = (patients, phone, ignoreRm, _nik, _personId) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return false;
  return patients.some((patient) => {
    if (patient.rm === ignoreRm) return false;
    return normalizePhone(patient.phone) === normalized;
  });
};


export const nikTaken = (patients, nik, ignoreRm) => {
  const wanted = nikDigits(nik);
  if (wanted.length < 6) return false;
  return patients.some(
    (patient) => patient.rm !== ignoreRm && nikDigits(patient.nik) === wanted,
  );
};
