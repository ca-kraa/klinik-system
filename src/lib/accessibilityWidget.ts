const WIDGET_SRC = 'https://cdn.jsdelivr.net/npm/sienna-accessibility/dist/sienna-accessibility.umd.js';
const WIDGET_SCRIPT_ATTR = 'data-dv-a11y-widget';

/** Halaman publik pasien yang boleh memuat widget aksesibilitas. */
export const isAccessibilityWidgetPage = (pathname: string): boolean => {
  if (!pathname) return false;
  const path = pathname.toLowerCase();
  if (path.startsWith('/staff-portal') || path.startsWith('/workspace')) return false;
  if (path.startsWith('/api')) return false;
  return true;
};

const scriptPresent = (): boolean =>
  typeof document !== 'undefined' &&
  Boolean(document.querySelector(`script[${WIDGET_SCRIPT_ATTR}]`));

const containerPresent = (): boolean =>
  typeof document !== 'undefined' && Boolean(document.querySelector('.asw-container'));

let cancelPendingInject: (() => void) | null = null;

/** Tunda injeksi script pihak ketiga sampai browser idle agar tidak menahan hidrasi. */
const scheduleInject = (run: () => void): void => {
  cancelPendingInject?.();
  if (typeof window === 'undefined') {
    run();
    return;
  }
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(
      () => {
        cancelPendingInject = null;
        run();
      },
      { timeout: 2000 },
    );
    cancelPendingInject = () => {
      window.cancelIdleCallback(id);
      cancelPendingInject = null;
    };
    return;
  }
  const id = window.setTimeout(() => {
    cancelPendingInject = null;
    run();
  }, 1200);
  cancelPendingInject = () => {
    window.clearTimeout(id);
    cancelPendingInject = null;
  };
};

/** Muat widget aksesibilitas bila belum terpasang. */
export const loadAccessibilityWidget = (): void => {
  if (typeof document === 'undefined') return;
  if (scriptPresent() || containerPresent() || cancelPendingInject) return;
  scheduleInject(() => {
    if (scriptPresent() || containerPresent()) return;
    if (!isAccessibilityWidgetPage(window.location.pathname)) return;
    const lang = (document.documentElement.lang || 'id').split(/[-_]/)[0]?.trim() || 'id';
    const script = document.createElement('script');
    script.src = WIDGET_SRC;
    script.async = true;
    script.setAttribute(WIDGET_SCRIPT_ATTR, 'true');
    script.setAttribute('data-lang', lang);
    script.setAttribute('data-position', 'bottom-left');
    document.body.appendChild(script);
  });
};

/** Bersihkan DOM, style, dan script widget agar tidak terbawa ke area internal. */
export const removeAccessibilityWidget = (): void => {
  if (typeof document === 'undefined') return;
  cancelPendingInject?.();
  document.querySelectorAll('.asw-container, .asw-container *').forEach((node) => node.remove());
  document
    .querySelectorAll('style[id^="asw-"], link[id^="asw-"]')
    .forEach((node) => node.remove());
  document.querySelectorAll(`script[${WIDGET_SCRIPT_ATTR}]`).forEach((node) => node.remove());
  document
    .querySelectorAll('[data-asw-element], [data-asw-created]')
    .forEach((node) => node.remove());
  const scrub = (element: Element | null) => {
    if (!element) return;
    Array.from(element.classList)
      .filter((name) => name.startsWith('asw-'))
      .forEach((name) => element.classList.remove(name));
  };
  scrub(document.documentElement);
  scrub(document.body);
};

/** Sinkronkan status widget mengikuti halaman aktif (publik vs internal). */
export const syncAccessibilityWidget = (pathname: string): void => {
  if (isAccessibilityWidgetPage(pathname)) loadAccessibilityWidget();
  else removeAccessibilityWidget();
};
