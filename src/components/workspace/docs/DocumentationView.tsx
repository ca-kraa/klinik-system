import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Copy,
  ChevronDown,
  Info,
  Lightbulb,
  ListTree,
  Menu,
  Search,
  StickyNote,
  X,
} from 'lucide-react';
import { useI18n, type TranslationKey } from '../../../lib/i18n';
import {
  DOC_GROUPS,
  DOC_PAGES,
  buildDocsPrompt,
  docPageText,
  docText,
  type DocBlock,
  type DocPage,
  type DocRole,
} from '../../../lib/docsContent';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';

const ROLE_LABEL_KEYS: Record<DocRole, TranslationKey> = {
  public: 'docs.role.public',
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  superadmin: 'role.superadmin',
};

const CALLOUT_STYLE = {
  info: { icon: Info, box: 'border-border bg-surface-alt' },
  warn: { icon: AlertTriangle, box: 'border-border bg-sand' },
  tip: { icon: Lightbulb, box: 'border-border bg-surface' },
  note: { icon: StickyNote, box: 'border-border bg-bg' },
} as const;

function Block({
  block,
  lang,
  t,
}: {
  block: DocBlock;
  lang: 'id' | 'en';
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
}) {
  if (block.type === 'p') {
    return (
      <p className="mt-3 break-words text-[13px] leading-[1.75] text-muted">
        {docText(block.text, lang)}
      </p>
    );
  }
  if (block.type === 'list') {
    return (
      <ul className="mt-3 list-disc space-y-1.5 pl-5 text-[13px] leading-relaxed text-muted">
        {block.items.map((item, index) => (
          <li key={index}>
            {docText(item, lang)}
          </li>
        ))}
      </ul>
    );
  }
  if (block.type === 'steps') {
    return (
      <ol className="mt-3 space-y-2.5">
        {block.items.map((item, index) => (
          <li key={index} className="flex items-start gap-3 text-[13px] leading-relaxed text-muted">
            <span
              className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-sm bg-sand font-mono text-[10px] font-semibold tabular-nums text-sand-ink"
              aria-hidden="true"
            >
              {index + 1}
            </span>
            <span className="min-w-0">
              {docText(item, lang)}
            </span>
          </li>
        ))}
      </ol>
    );
  }
  if (block.type === 'callout') {
    const style = CALLOUT_STYLE[block.tone];
    const Icon = style.icon;
    return (
      <div className={`mt-3 flex items-start gap-2.5 rounded-md border p-3 ${style.box}`}>
        <Icon size={15} strokeWidth={1.8} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[12px] font-semibold text-ink">
            {docText(block.title, lang) || t('docs.callout')}
          </p>
          <p className="mt-1 text-[12px] leading-relaxed text-muted">
            {docText(block.text, lang)}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="scroll-slim mt-3 max-w-full overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[520px] border-collapse text-left text-[12px]">
        <thead className="bg-surface-alt">
          <tr>
            {block.head.map((cell, index) => (
              <th
                key={index}
                scope="col"
                className="border-b border-border px-3 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted"
              >
                {docText(cell, lang)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((cells, rowIndex) => (
            <tr key={rowIndex} className="border-b border-border last:border-0">
              {cells.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-3 py-2 align-top leading-relaxed text-muted">
                  {docText(cell, lang)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function DocumentationView() {
  const { lang, t } = useI18n();
  const { mounted, allowed } = useWorkspaceAccess(['register', 'dokter', 'apoteker', 'superadmin']);

  const [activeId, setActiveId] = useState(DOC_PAGES[0]?.id ?? 'ringkasan');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    [DOC_GROUPS[0]?.key ?? 'ringkasan']: true,
  });
  const [navOpen, setNavOpen] = useState(false);
  const [activeHeading, setActiveHeading] = useState('');
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const contentRef = useRef<HTMLDivElement>(null);

  const activeIndex = Math.max(
    0,
    DOC_PAGES.findIndex((page) => page.id === activeId),
  );
  const activePage = DOC_PAGES[activeIndex] ?? DOC_PAGES[0];
  const activeGroup = DOC_GROUPS.find((group) => group.key === activePage.group);
  const prevPage = activeIndex > 0 ? DOC_PAGES[activeIndex - 1] : null;
  const nextPage = activeIndex < DOC_PAGES.length - 1 ? DOC_PAGES[activeIndex + 1] : null;

  // Read ?doc= after mount so SSR and first client render match (no hydration mismatch).
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('doc');
    if (!requested) return;
    const target = DOC_PAGES.find((page) => page.id === requested);
    if (target) {
      setActiveId(target.id);
      setOpenGroups((current) => ({ ...current, [target.group]: true }));
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim().toLowerCase()), 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    setOpenGroups((current) => ({ ...current, [activePage.group]: true }));
    setActiveHeading(activePage.sections[0]?.id ?? '');
  }, [activePage.group, activePage.id]);

  useEffect(() => {
    const root = contentRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    const headings = Array.from(root.querySelectorAll<HTMLElement>('[data-doc-heading]'));
    if (headings.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) {
          const id = visible[0].target.getAttribute('data-doc-heading');
          if (id) setActiveHeading(id);
        }
      },
      { rootMargin: '-80px 0px -65% 0px', threshold: 0 },
    );
    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [activePage.id, lang]);

  const pagesByGroup = useMemo(() => {
    const filtered = debouncedQuery
      ? DOC_PAGES.filter((page) => docPageText(page, lang).includes(debouncedQuery))
      : DOC_PAGES;
    return DOC_GROUPS.map((group) => ({
      ...group,
      pages: filtered.filter((page) => page.group === group.key),
    })).filter((group) => group.pages.length > 0);
  }, [debouncedQuery, lang]);

  const selectPage = (page: DocPage) => {
    setActiveId(page.id);
    setOpenGroups((current) => ({ ...current, [page.group]: true }));
    setNavOpen(false);
    window.history.replaceState(null, '', `?doc=${page.id}`);
    contentRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' });
  };

  if (!mounted || !allowed) return <SessionCheck />;

  const searchId = 'docs-search';
  const searching = debouncedQuery.length > 0;

  const renderNav = () => (
    <nav aria-label={t('docs.nav')} className="space-y-3">
      <div className="relative">
        <label htmlFor={searchId} className="sr-only">
          {t('docs.searchLabel')}
        </label>
        <Search
          size={14}
          strokeWidth={1.8}
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
          aria-hidden="true"
        />
        <input
          id={searchId}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('docs.searchPlaceholder')}
          className="h-9 w-full rounded-sm border border-border bg-bg pl-8 pr-2.5 text-[12px] text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
        />
      </div>

      {pagesByGroup.length === 0 ? (
        <p role="status" className="rounded-sm border border-border bg-bg px-3 py-4 text-[12px] text-muted">
          {t('docs.empty', { query })}
        </p>
      ) : (
        pagesByGroup.map((group) => {
          const expanded = searching || Boolean(openGroups[group.key]);
          return (
            <div key={group.key}>
              <button
                type="button"
                onClick={() =>
                  setOpenGroups((current) => ({ ...current, [group.key]: !expanded }))
                }
                aria-expanded={expanded}
                className="tap flex h-8 w-full items-center justify-between gap-2 rounded-sm px-2 text-left text-[10px] font-semibold uppercase tracking-[0.12em] text-muted hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <span className="min-w-0 truncate">{docText(group.label, lang)}</span>
                <ChevronDown
                  size={12}
                  strokeWidth={1.9}
                  aria-hidden="true"
                  className={`shrink-0 transition-transform duration-200 ${expanded ? 'rotate-180' : ''}`}
                />
              </button>
              {expanded && (
                <ul className="mt-1 space-y-0.5">
                  {group.pages.map((page) => {
                    const current = page.id === activePage.id;
                    return (
                      <li key={page.id}>
                        <a
                          href={`/workspace/dokumentasi?doc=${page.id}`}
                          onClick={(event) => {
                            event.preventDefault();
                            selectPage(page);
                          }}
                          aria-current={current ? 'page' : undefined}
                          className={`tap block rounded-sm border-l-2 px-2.5 py-1.5 text-[12px] leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                            current
                              ? 'border-brand bg-surface-alt font-medium text-ink'
                              : 'border-transparent text-muted hover:bg-bg hover:text-ink'
                          }`}
                        >
                          {docText(page.title, lang)}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })
      )}
    </nav>
  );

  return (
    <div className="grid w-full min-w-0 max-w-full gap-4 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[250px_minmax(0,1fr)_200px]">
      <div className="min-w-0 lg:hidden">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setNavOpen((open) => !open)}
            aria-expanded={navOpen}
            aria-controls="docs-mobile-nav"
            className="tap inline-flex h-9 items-center gap-2 rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {navOpen ? <X size={14} strokeWidth={1.9} aria-hidden="true" /> : <Menu size={14} strokeWidth={1.9} aria-hidden="true" />}
            {t('docs.menu')}
          </button>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
            <BookOpen size={13} strokeWidth={1.7} aria-hidden="true" />
            <span className="truncate">{docText(activePage.title, lang)}</span>
          </span>
        </div>
        {navOpen && (
          <div
            id="docs-mobile-nav"
            className="scroll-slim mt-2 max-h-[60vh] overflow-y-auto rounded-md border border-border bg-surface p-3 shadow-hairline"
          >
            {renderNav()}
          </div>
        )}
      </div>

      <aside className="hidden min-w-0 lg:block">
        <div className="scroll-slim sticky top-4 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-md border border-border bg-surface p-3 shadow-hairline">
          {renderNav()}
        </div>
      </aside>

      <div className="min-w-0">
        <div className="min-w-0 rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
              <BookOpen size={12} strokeWidth={1.7} aria-hidden="true" />
              <span>{t('docs.eyebrow')}</span>
              {activeGroup ? (
                <>
                  <span aria-hidden="true">/</span>
                  <span>{docText(activeGroup.label, lang)}</span>
                </>
              ) : null}
            </p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(buildDocsPrompt(lang));
                  setCopyState('copied');
                } catch {
                  setCopyState('failed');
                }
                window.setTimeout(() => setCopyState('idle'), 2200);
              }}
              className="tap inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-border bg-bg px-2.5 text-[11px] font-medium text-ink hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface"
            >
              {copyState === 'copied' ? (
                <Check size={12} strokeWidth={1.9} className="text-brand" aria-hidden="true" />
              ) : (
                <Copy size={12} strokeWidth={1.8} className="text-brand" aria-hidden="true" />
              )}
              {copyState === 'copied'
                ? t('docs.copied')
                : copyState === 'failed'
                  ? t('docs.copyFailed')
                  : t('docs.copyPrompt')}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {activePage.roles.map((role) => (
              <span
                key={role}
                className="inline-flex items-center rounded-sm border border-border bg-sand px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-sand-ink"
              >
                {t(ROLE_LABEL_KEYS[role])}
              </span>
            ))}
          </div>
          <h1 className="mt-3 break-words text-[22px] font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-[26px]">
            {docText(activePage.title, lang)}
          </h1>
          <p className="mt-2 max-w-[680px] text-[13px] leading-relaxed text-muted">
            {docText(activePage.desc, lang)}
          </p>

          <details className="mt-4 rounded-md border border-border bg-surface px-3 py-2 xl:hidden">
            <summary className="cursor-pointer list-none text-[11px] font-semibold uppercase tracking-[0.1em] text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
              <span className="inline-flex items-center gap-1.5">
                <ListTree size={13} strokeWidth={1.8} aria-hidden="true" />
                {t('docs.toc')}
              </span>
            </summary>
            <ul className="mt-2 space-y-1">
              {activePage.sections.map((section) => (
                <li key={section.id}>
                  <a
                    href={`#doc-${activePage.id}-${section.id}`}
                    onClick={() => setNavOpen(false)}
                    className="block rounded-sm px-1.5 py-1 text-[12px] text-muted hover:bg-bg hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {docText(section.title, lang)}
                  </a>
                </li>
              ))}
            </ul>
          </details>

          <div ref={contentRef} className="mt-2 max-w-[720px] break-words">
            {activePage.sections.map((section) => (
              <section
                key={section.id}
                id={`doc-${activePage.id}-${section.id}`}
                className="scroll-mt-24 border-t border-border pt-5 first:border-0 first:pt-0"
              >
                <h2
                  data-doc-heading={section.id}
                  className="mt-5 text-[16px] font-semibold leading-snug text-ink first:mt-4"
                >
                  {docText(section.title, lang)}
                </h2>
                {section.blocks.map((block, index) => (
                  <Block key={index} block={block} lang={lang} t={t} />
                ))}
              </section>
            ))}
          </div>
        </div>

        <nav
          aria-label={t('docs.pager')}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2"
        >
          {prevPage ? (
            <button
              type="button"
              onClick={() => selectPage(prevPage)}
              className="tap flex min-w-0 items-center gap-2 rounded-md border border-border bg-surface px-3 py-2.5 text-left hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ArrowLeft size={15} strokeWidth={1.8} className="shrink-0 text-brand" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('docs.prev')}
                </span>
                <span className="block truncate text-[12px] font-medium text-ink">
                  {docText(prevPage.title, lang)}
                </span>
              </span>
            </button>
          ) : (
            <span aria-hidden="true" className="hidden sm:block" />
          )}
          {nextPage ? (
            <button
              type="button"
              onClick={() => selectPage(nextPage)}
              className="tap flex min-w-0 items-center justify-end gap-2 rounded-md border border-border bg-surface px-3 py-2.5 text-right hover:bg-sand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span className="min-w-0">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t('docs.next')}
                </span>
                <span className="block truncate text-[12px] font-medium text-ink">
                  {docText(nextPage.title, lang)}
                </span>
              </span>
              <ArrowRight size={15} strokeWidth={1.8} className="shrink-0 text-brand" aria-hidden="true" />
            </button>
          ) : null}
        </nav>
      </div>

      <aside className="hidden min-w-0 xl:block">
        <div className="sticky top-4">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
            <ListTree size={12} strokeWidth={1.8} aria-hidden="true" />
            {t('docs.toc')}
          </p>
          <ul className="mt-2 space-y-1 border-l border-border">
            {activePage.sections.map((section) => {
              const current = activeHeading === section.id;
              return (
                <li key={section.id}>
                  <a
                    href={`#doc-${activePage.id}-${section.id}`}
                    aria-current={current ? 'location' : undefined}
                    className={`-ml-px block border-l-2 py-1 pl-2.5 text-[11.5px] leading-snug focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      current
                        ? 'border-brand font-medium text-ink'
                        : 'border-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {docText(section.title, lang)}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      </aside>
    </div>
  );
}
