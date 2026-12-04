const globalWindow = window;

const tickClock = () => {
  const node = document.querySelector('[data-live-clock]');
  if (!node) return;
  const now = new Date();
  const wib = new Date(now.getTime() + (420 + now.getTimezoneOffset()) * 60000);
  node.textContent = `${String(wib.getHours()).padStart(2, '0')}:${String(wib.getMinutes()).padStart(2, '0')}:${String(wib.getSeconds()).padStart(2, '0')}`;
};

export const startWorkspaceClock = () => {
  document.addEventListener('astro:page-load', tickClock);
  tickClock();

  if (globalWindow.__clinicClock === undefined) {
    globalWindow.__clinicClock = window.setInterval(tickClock, 1000);
  }
};
