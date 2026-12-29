
const E164 = /^\+[1-9]\d{7,14}$/;

export const isE164 = (phone: string | null | undefined): boolean => E164.test(String(phone ?? '').trim());

const digitsOf = (phone: string): string => String(phone ?? '').replace(/\D/g, '');


export const buildWhatsAppTemplateUrl = (
  phoneE164: string,
  message: string,
): string | null => {
  if (!isE164(phoneE164)) return null;
  const digits = digitsOf(phoneE164);
  if (!digits) return null;
  const text = String(message ?? '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};


export const buildWhatsAppChatUrl = (phoneE164: string): string | null => {
  if (!isE164(phoneE164)) return null;
  const digits = digitsOf(phoneE164);
  return digits ? `https://wa.me/${digits}` : null;
};
