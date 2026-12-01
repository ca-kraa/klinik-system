import { useEffect, useState } from 'react';

const LINKS = [
  { href: '/', label: 'Publik' },
  { href: '/staff-portal', label: 'Login' },
  { href: '/workspace/register', label: 'Register' },
  { href: '/workspace/dokter', label: 'Dokter' },
  { href: '/workspace/apoteker', label: 'Apoteker' },
  { href: '/workspace/kasir', label: 'Kasir' },
];

export default function PreviewSwitcher() {
  const [path, setPath] = useState('');

  useEffect(() => {
    const update = () => setPath(window.location.pathname);
    update();
    document.addEventListener('astro:page-load', update);
    return () => document.removeEventListener('astro:page-load', update);
  }, []);

  const isActive = (href: string) => path === href || (href !== '/' && path.startsWith(href));

  return (
    <nav
      aria-label="Preview switcher"
      className="no-print anim-sheet fixed bottom-3 left-3 right-3 z-40 overflow-x-auto rounded-sm border border-border bg-surface shadow-hairline sm:left-auto sm:right-4"
    >
      <ul className="flex h-11 items-stretch">
        {LINKS.map((link) => (
          <li key={link.href} className="flex">
            <a
              href={link.href}
              aria-current={isActive(link.href) ? 'page' : undefined}
              className={`flex items-center whitespace-nowrap px-3 font-mono text-[11px] tracking-[0.02em] transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${
                isActive(link.href) ? 'bg-brand text-white' : 'text-muted hover:bg-surface-alt hover:text-ink'
              }`}
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
