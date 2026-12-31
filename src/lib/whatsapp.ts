const E164 = /^\+[1-9]\d{7,14}$/;

export const isE164 = (phone: string | null | undefined): boolean => E164.test(String(phone ?? '').trim());

const digitsOf = (phone: string): string => String(phone ?? '').replace(/\D/g, '');

const originOf = (): string => {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/$/, '');
  }
  return 'https://dermave.id';
};

export const buildWhatsAppTemplateUrl = (
  phoneE164: string,
  message: string,
): string | null => {
  if (!isE164(phoneE164)) return null;
  const digits = digitsOf(phoneE164);
  if (!digits) return null;
  const text = String(message ?? '');
  const params = new URLSearchParams();
  params.set('phone', '+' + digits);
  if (text) params.set('text', text);
  return `${originOf()}/go/wa?${params.toString()}`;
};

export const buildWhatsAppChatUrl = (phoneE164: string): string | null => {
  if (!isE164(phoneE164)) return null;
  const digits = digitsOf(phoneE164);
  if (!digits) return null;
  const params = new URLSearchParams();
  params.set('phone', '+' + digits);
  return `${originOf()}/go/wa?${params.toString()}`;
};
