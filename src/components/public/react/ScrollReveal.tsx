import { useEffect } from 'react';

/**
 * Menambahkan animasi masuk saat bagian halaman terlihat di viewport.
 * Hanya memakai transform + opacity, tidak menghijack scroll, dan langsung
 * menampilkan semua bagian bila pengguna meminta gerakan dikurangi.
 */
export default function ScrollReveal() {
  useEffect(() => {
    let observer: IntersectionObserver | null = null;

    const scan = () => {
      observer?.disconnect();
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
      if (nodes.length === 0) return;

      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce || !('IntersectionObserver' in window)) {
        nodes.forEach((node) => node.classList.add('is-revealed'));
        return;
      }

      document.documentElement.classList.add('js-reveal');
      observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            const target = entry.target as HTMLElement;
            const siblings = Array.from(target.parentElement?.children ?? []).filter((child) =>
              child.hasAttribute('data-reveal'),
            );
            const index = Math.max(0, siblings.indexOf(target));
            target.style.transitionDelay = `${Math.min(index, 5) * 60}ms`;
            target.classList.add('is-revealed');
            observer?.unobserve(target);
          });
        },
        { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
      );
      nodes.forEach((node) => observer?.observe(node));
    };

    scan();
    document.addEventListener('astro:page-load', scan);
    return () => {
      observer?.disconnect();
      document.removeEventListener('astro:page-load', scan);
    };
  }, []);

  return null;
}
