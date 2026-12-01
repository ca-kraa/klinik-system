/** Panggilan antrean lewat suara (Web Speech API), tanpa file audio tambahan. */
export const announceCallToRoom = (code: string): boolean => {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;

  const synth = window.speechSynthesis;
  const utterance = new SpeechSynthesisUtterance(
    `Nomor antrean ${code.replace(/-/g, ' ')}, silakan menuju ruang konsultasi.`,
  );
  utterance.lang = 'id-ID';
  utterance.rate = 0.92;
  const voice = synth.getVoices().find((option) => option.lang.toLowerCase().startsWith('id'));
  if (voice) utterance.voice = voice;

  synth.cancel();
  synth.speak(utterance);
  return true;
};
