let lockCount = 0;
let previousOverflow = '';

/**
 * Kunci gulir halaman dengan penghitung bersama. Beberapa overlay bisa terbuka
 * bersamaan (drawer + modal tanda tangan); unlock dari overlay yang ditutup
 * belakangan tidak boleh meninggalkan `overflow: hidden` di body.
 */
export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') return () => undefined;
  if (lockCount === 0) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = previousOverflow;
      previousOverflow = '';
    }
  };
}
