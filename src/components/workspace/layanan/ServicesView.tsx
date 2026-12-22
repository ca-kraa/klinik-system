import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { Archive, Layers3, Pencil, Plus, RotateCcw, Search, Trash2 } from 'lucide-react';
import Drawer from '../../ui/react/Drawer';
import ToastHost, { pushToast } from '../../ui/react/Toast';
import AccessDenied from '../AccessDenied';
import { SessionCheck, useWorkspaceAccess } from '../WorkspaceGate';
import {
  $services,
  addClinicService,
  restoreService,
  setClinicServiceActive,
  softDeleteService,
  updateClinicService,
} from '../../../stores/clinic';
import { useI18n } from '../../../lib/i18n';
import { formatIDR } from '../../../lib/format';
import { focusFirstInvalid } from '../../../lib/formFocus';
import type { ServiceHandler } from '../../../stores/seed';

const moneyDigits = (value: string): string => value.replace(/\D/g, '');
const moneyOf = (digits: string): string =>
  digits ? new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(Number(digits)) : '';

interface ServiceEditor {
  id: string | null;
  name: string;
  category: string;
  price: string;
  note: string;
  handledBy: ServiceHandler;
}

export default function ServicesView() {
  const allServices = useStore($services);
  const { t } = useI18n();
  const { mounted, me, allowed } = useWorkspaceAccess(['dokter', 'superadmin']);
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const services = allServices.filter((service) => !service.deletedAt);
  const archived = allServices.filter((service) => Boolean(service.deletedAt));
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<ServiceEditor | null>(null);
  const [error, setError] = useState('');
  const [invalidField, setInvalidField] = useState<'name' | 'category' | 'price' | null>(null);

  const categories = useMemo(
    () => [...new Set(services.map((service) => service.category))].sort(),
    [services],
  );
  const filtered = useMemo(() => {
    const key = query.trim().toLowerCase();
    if (!key) return services;
    return services.filter(
      (service) =>
        service.name.toLowerCase().includes(key) ||
        service.category.toLowerCase().includes(key),
    );
  }, [services, query]);

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const openCreate = () => {
    setEditor({ id: null, name: '', category: '', price: '', note: '', handledBy: 'doctor' });
    setError('');
    setInvalidField(null);
  };

  const openEdit = (id: string) => {
    const service = services.find((row) => row.id === id);
    if (!service) return;
    setEditor({
      id: service.id,
      name: service.name,
      category: service.category,
      price: String(service.price),
      note: service.note ?? '',
      handledBy: service.handledBy ?? 'doctor',
    });
    setError('');
    setInvalidField(null);
  };

  const save = () => {
    if (!editor) return;
    const name = editor.name.trim();
    const category = editor.category.trim();
    const price = Number(moneyDigits(editor.price));
    if (!name) {
      setError(t('services.errName'));
      setInvalidField('name');
      focusFirstInvalid();
      return;
    }
    if (!category) {
      setError(t('services.errCategory'));
      setInvalidField('category');
      focusFirstInvalid();
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      setError(t('services.errPrice'));
      setInvalidField('price');
      focusFirstInvalid();
      return;
    }
    if (editor.id) {
      updateClinicService(editor.id, {
        name,
        category,
        price,
        note: editor.note.trim() || undefined,
        handledBy: editor.handledBy,
      });
      pushToast(t('services.updated', { name }));
    } else {
      addClinicService({ name, category, price, note: editor.note, handledBy: editor.handledBy });
      pushToast(t('services.added', { name }));
    }
    setEditor(null);
    setError('');
    setInvalidField(null);
  };

  return (
    <div className="mx-auto w-full max-w-[1100px] space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface p-5 shadow-hairline">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">
              <Layers3 size={12} strokeWidth={1.9} aria-hidden="true" /> {t('services.catalogEyebrow')}
            </p>
            <h2 className="mt-1 text-[16px] font-semibold text-ink">{t('services.heading')}</h2>
            <p className="mt-1 text-[12px] text-muted">
              {t('services.summary', { services: services.length, categories: categories.length })}
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {me.role === 'superadmin' && (
              <div className="inline-flex items-center gap-1 rounded-sm border border-border bg-surface p-0.5" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'active'}
                  onClick={() => setTab('active')}
                  className={`h-8 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'active' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
                >
                  {t('common.activeTab')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'archive'}
                  onClick={() => setTab('archive')}
                  className={`inline-flex h-8 items-center gap-1 rounded-sm px-2.5 text-[11px] font-medium ${tab === 'archive' ? 'bg-sand text-sand-ink' : 'text-muted hover:text-ink'}`}
                >
                  <Archive size={11} strokeWidth={1.8} aria-hidden="true" /> {t('common.archiveTab')}
                </button>
              </div>
            )}
            <label className="relative min-w-0 flex-1 sm:w-[260px]">
              <span className="sr-only">{t('services.searchAria')}</span>
              <Search
                size={14}
                strokeWidth={1.8}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('services.searchPlaceholder')}
                className="h-9 w-full rounded-sm border border-border bg-surface pl-9 pr-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              />
            </label>
            <button type="button" onClick={openCreate} className="btn btn-primary btn-sm shrink-0">
              <Plus size={13} strokeWidth={2} aria-hidden="true" /> {t('services.add')}
            </button>
          </div>
        </div>
      </section>

      {tab === 'archive' ? (
        <section className="anim-fade-up anim-delay-1 space-y-3">
          {archived.length === 0 ? (
            <p className="rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center text-[12px] text-muted">
              {t('common.archiveEmpty')}
            </p>
          ) : (
            <div className="rounded-md border border-border bg-surface shadow-hairline">
              <ul className="divide-y divide-border">
                {archived.map((service) => (
                  <li key={service.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[12px] text-ink">{service.name}</p>
                      <p className="mt-0.5 text-[10.5px] text-muted">
                        {service.category} · {formatIDR(service.price)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        restoreService(service.id);
                        pushToast(t('services.restored', { name: service.name }));
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded-sm border border-border bg-surface px-2.5 text-[11px] font-medium text-ink hover:bg-sand"
                    >
                      <RotateCcw size={11} strokeWidth={1.9} aria-hidden="true" /> {t('common.restore')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ) : (
      <section className="anim-fade-up anim-delay-1 space-y-3">
        {filtered.length === 0 ? (
          <p className="rounded-md border border-dashed border-border bg-surface px-4 py-10 text-center text-[12px] text-muted">
            {t('services.emptyFiltered')}
          </p>
        ) : (
          [...new Set(filtered.map((service) => service.category))].map((group) => (
            <div key={group} className="rounded-md border border-border bg-surface shadow-hairline">
              <p className="border-b border-border px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {group}
              </p>
              <ul className="divide-y divide-border">
                {filtered
                  .filter((service) => service.category === group)
                  .map((service) => (
                    <li
                      key={service.id}
                      className="flex flex-wrap items-start justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-[12px] font-medium ${
                            service.active ? 'text-ink' : 'text-muted line-through'
                          }`}
                        >
                          {service.name}
                        </p>
                        {service.note && (
                          <p className="mt-0.5 text-[10.5px] leading-relaxed text-muted">
                            {service.note}
                          </p>
                        )}
                        <p className="mt-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-muted">
                          {t('services.handledBy')}: {t(service.handledBy === 'therapist' ? 'services.handlerTherapist' : 'services.handlerDoctor')}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        <span className="font-mono text-[12px] tabular-nums text-ink">
                          {formatIDR(service.price)}
                        </span>
                        <button
                          type="button"
                          onClick={() => openEdit(service.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-ink hover:bg-sand"
                        >
                          <Pencil size={10} strokeWidth={1.9} aria-hidden="true" /> {t('services.edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setClinicServiceActive(service.id, !service.active)}
                          className="rounded-sm border border-border px-2 py-1 text-[10px] font-medium text-muted hover:bg-sand hover:text-ink"
                        >
                          {service.active ? t('services.deactivate') : t('services.activate')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            softDeleteService(service.id);
                            pushToast(t('services.deleted', { name: service.name }));
                          }}
                          aria-label={t('services.deleteAria', { name: service.name })}
                          className="inline-flex h-7 items-center gap-1 rounded-sm border border-border bg-surface px-2 text-[10px] font-medium text-danger-ink hover:bg-danger-bg"
                        >
                          <Trash2 size={10} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
              </ul>
            </div>
          ))
        )}
      </section>
      )}

      <Drawer
        open={editor !== null}
        onClose={() => {
          setEditor(null);
          setError('');
          setInvalidField(null);
        }}
        eyebrow={t('services.catalogEyebrow')}
        title={editor?.id ? t('services.editTitle') : t('services.addTitle')}
        widthClass="sm:w-[440px]"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setEditor(null);
                setError('');
                setInvalidField(null);
              }}
              className="inline-flex h-9 items-center rounded-sm border border-border bg-surface px-3 text-[12px] font-medium text-ink hover:bg-sand"
            >
              {t('services.cancel')}
            </button>
            <button
              type="button"
              onClick={save}
              className="inline-flex h-9 items-center rounded-sm border border-brand bg-brand px-3 text-[12px] font-medium text-white hover:bg-brand-hover"
            >
              {t('services.save')}
            </button>
          </div>
        }
      >
        {editor && (
          <div className="space-y-3">
            <label className="block" data-invalid={invalidField === 'name' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('services.nameLabel')}
              </span>
              <input
                value={editor.name}
                onChange={(event) => {
                  setEditor({ ...editor, name: event.target.value });
                  setError('');
                  setInvalidField(null);
                }}
                placeholder={t('services.namePlaceholder')}
                aria-invalid={invalidField === 'name'}
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <label className="block" data-invalid={invalidField === 'category' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('services.categoryLabel')}
              </span>
              <input
                list="service-categories"
                value={editor.category}
                onChange={(event) => {
                  setEditor({ ...editor, category: event.target.value });
                  setError('');
                  setInvalidField(null);
                }}
                placeholder={t('services.categoryPlaceholder')}
                aria-invalid={invalidField === 'category'}
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
              <datalist id="service-categories">
                {categories.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
            </label>
            <label className="block" data-invalid={invalidField === 'price' || undefined}>
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('services.priceLabel')}
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[12px] text-muted">
                  Rp
                </span>
                <input
                  value={moneyOf(moneyDigits(editor.price))}
                  onChange={(event) => {
                    setEditor({ ...editor, price: moneyDigits(event.target.value) });
                    setError('');
                    setInvalidField(null);
                  }}
                  inputMode="numeric"
                  placeholder="0"
                  aria-invalid={invalidField === 'price'}
                  className="h-10 w-full rounded-sm border border-border bg-surface pl-9 pr-3 font-mono text-[12px] tabular-nums text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
                />
              </div>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('services.handledBy')}
              </span>
              <select
                value={editor.handledBy}
                onChange={(event) =>
                  setEditor({ ...editor, handledBy: event.target.value as ServiceHandler })
                }
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              >
                <option value="doctor">{t('services.handlerDoctor')}</option>
                <option value="therapist">{t('services.handlerTherapist')}</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('services.noteLabel')} <span className="font-normal normal-case">{t('services.noteOptional')}</span>
              </span>
              <input
                value={editor.note}
                onChange={(event) => setEditor({ ...editor, note: event.target.value })}
                placeholder={t('services.notePlaceholder')}
                className="h-10 w-full rounded-sm border border-border bg-surface px-3 text-[12px] text-ink placeholder:text-muted focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            {error && <p className="text-[11px] text-danger-ink">{error}</p>}
          </div>
        )}
      </Drawer>

      <ToastHost />
    </div>
  );
}
