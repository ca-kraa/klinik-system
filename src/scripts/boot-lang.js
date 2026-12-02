// Dijalankan inline sebelum paint supaya bahasa tersimpan tidak berkedip.
// Dipisah dari layout agar semua script punya sumber di src/.
try {
  const saved = localStorage.getItem('dv_clinic:lang');
  if (saved === 'id' || saved === 'en') document.documentElement.lang = saved;
} catch (error) {
  /* storage tidak tersedia */
}
