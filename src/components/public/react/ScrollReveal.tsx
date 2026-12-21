import { useEffect } from 'react';

/**
 * Reveals `[data-reveal]` sections when they enter the viewport.
 * Safe by design: elements already in the viewport reveal immediately,
 * nodes added later (Show More, async content) are picked up by a
 * MutationObserver, and any failure reveals everything so nothing stays
 * invisible while occupying space.
 */
export default function ScrollReveal() {
  useEffect(() => {
    let observer: IntersectionObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let revealAll = false;

    const revealNode = (node: HTMLElement, stagger = true) => {
      if (node.classList.contains('is-revealed')) return;
      if (stagger) {
        const siblings = Array.from(node.parentElement?.children ?? []).filter((child) =>
          child.hasAttribute('data-reveal'),
        );
        const index = Math.max(0, siblings.indexOf(node));
        node.style.transitionDelay = `${Math.min(index, 5) * 60}ms`;
      }
      node.classList.add('is-revealed');
      observer?.unobserve(node);
    };

    const inViewport = (node: HTMLElement) => {
      const rect = node.getBoundingClientRect();
      return rect.top < window.innerHeight * 0.96 && rect.bottom > 0;
    };

    const observeNode = (node: HTMLElement) => {
      if (node.classList.contains('is-revealed')) return;
      if (revealAll || !observer) {
        revealNode(node, false);
        return;
      }
      if (inViewport(node)) {
        revealNode(node);
        return;
      }
      observer.observe(node);
    };

    const scan = () => {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-reveal]'));
      if (nodes.length === 0) return;

      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (reduce || !('IntersectionObserver' in window)) {
        revealAll = true;
        nodes.forEach((node) => revealNode(node, false));
        observer?.disconnect();
        observer = null;
        return;
      }

      if (!observer) {
        document.documentElement.classList.add('js-reveal');
        try {
          observer = new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                revealNode(entry.target as HTMLElement);
              });
            },
            { rootMargin: '0px 0px -8% 0px', threshold: 0.12 },
          );
        } catch {
          revealAll = true;
          nodes.forEach((node) => revealNode(node, false));
          return;
        }
      }

      nodes.forEach(observeNode);
    };

    const rescan = () => {
      if (revealAll) return;
      scan();
    };

    scan();
    document.addEventListener('astro:page-load', rescan);

    if ('MutationObserver' in window) {
      mutationObserver = new MutationObserver((mutations) => {
        if (revealAll) return;
        mutations.forEach((mutation) => {
          mutation.addedNodes.forEach((added) => {
            if (!(added instanceof HTMLElement)) return;
            if (added.hasAttribute('data-reveal')) observeNode(added);
            added.querySelectorAll<HTMLElement>('[data-reveal]').forEach(observeNode);
          });
        });
      });
      mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    // Safety net: if anything is still hidden while in view after mount, reveal it.
    const safety = window.setTimeout(() => {
      if (revealAll) return;
      document
        .querySelectorAll<HTMLElement>('[data-reveal]:not(.is-revealed)')
        .forEach((node) => {
          if (inViewport(node)) revealNode(node, false);
        });
    }, 1200);

    return () => {
      window.clearTimeout(safety);
      observer?.disconnect();
      mutationObserver?.disconnect();
      document.removeEventListener('astro:page-load', rescan);
    };
  }, []);

  return null;
}
