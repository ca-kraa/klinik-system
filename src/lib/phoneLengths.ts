import metadata from 'libphonenumber-js/metadata.min.json';

export interface NationalLengthRange {
  min: number;
  max: number;
}

/**
 * Panjang nomor nasional yang mungkin untuk sebuah negara, dari metadata
 * libphonenumber yang sudah dipakai untuk validasi server. Dipakai PhoneInput
 * untuk menampilkan rentang digit dan mencegah pengetikan melebihi maksimum.
 */
export const nationalLengthRange = (iso2?: string | null): NationalLengthRange | null => {
  if (!iso2) return null;
  const countries = metadata.countries as unknown as Record<string, unknown[] | undefined>;
  const lengths = countries[iso2.toUpperCase()]?.[3];
  if (!Array.isArray(lengths) || lengths.length === 0) return null;
  const values = lengths.filter((value): value is number => typeof value === 'number');
  if (values.length === 0) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
};

export const nationalDigits = (value: string): string => String(value ?? '').replace(/\D/g, '');
