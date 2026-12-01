import { useEffect, useState } from 'react';
import { ClipboardList, Home, LogIn, Pill, ReceiptText, Stethoscope } from 'lucide-react';

const LINKS = [
  { href: '/', label: 'Publik', icon: Home },
  { href: '/staff-portal', label: 'Login', icon: LogIn },
  { href: '/workspace/register', label: 'Register', icon: ClipboardList },
  { href: '/workspace/dokter', label: 'Dokter', icon: Stethoscope },
  { href: '/workspace/apoteker', label: 'Apoteker', icon: Pill },
  { href: '/workspace/kasir', label: 'Kasir', icon: ReceiptText },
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
      className="no-print fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-surface sm:bottom-4 sm:left-auto sm:right-4 sm:rounded-sm sm:border sm:shadow-hairline"
    >
      <ul className="flex h-14 items-stretch sm:h-11">
        {LINKS.map((link) => {
          const Icon = link.icon;
          const active = isActive(link.href);
          return (
            <li key={link.href} className="flex flex-1 sm:flex-none">
              <a
                href={link.href}
                title={link.label}
                aria-current={active ? 'page' : undefined}
                className={`tap flex w-full flex-col items-center justify-center gap-0.5 px-1.5 font-mono text-[9px] tracking-[0.02em] transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface sm:h-full sm:flex-row sm:gap-1.5 sm:px-2.5 sm:text-[10px] ${
                  active ? 'bg-brand text-white' : 'text-muted hover:bg-surface-alt hover:text-ink'
                }`}
              >
                <Icon size={14} strokeWidth={1.7} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{link.label}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
