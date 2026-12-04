try {
  const saved = localStorage.getItem('dv_clinic:lang');
  if (saved === 'id' || saved === 'en') document.documentElement.lang = saved;
} catch (error) {
}
