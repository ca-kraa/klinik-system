import { useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArchiveRestore, Boxes, IdCard, Layers3, RotateCcw } from 'lucide-react';
import AccessDenied from './AccessDenied';
import { SessionCheck, useWorkspaceAccess } from './WorkspaceGate';
import ToastHost, { pushToast } from '../ui/react/Toast';
import {
  $catalog,
  $patients,
  $services,
  $stock,
  restoreMedicine,
  restorePatient,
  restoreService,
} from '../../stores/clinic';
import { useI18n } from '../../lib/i18n';

type RestoreTab = 'patients' | 'stock' | 'services';

const formatDeletedAt = (iso?: string): string => {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
};

export default function RestoreView() {
  const { t } = useI18n();
  const patients = useStore($patients);
  const stock = useStore($stock);
  const catalog = useStore($catalog);
  const services = useStore($services);
  const { mounted, me, allowed } = useWorkspaceAccess(['superadmin']);
  const [tab, setTab] = useState<RestoreTab>('patients');

  const deletedPatients = useMemo(
    () => patients.filter((patient) => Boolean(patient.deletedAt)),
    [patients],
  );
  const deletedStock = useMemo(() => {
    const byName = new Map<
      string,
      { name: string; code?: string; deletedAt?: string; deletedBy?: string }
    >();
    [...stock, ...catalog].forEach((row) => {
      if (!row.deletedAt || byName.has(row.name)) return;
      byName.set(row.name, {
        name: row.name,
        code: 'code' in row ? row.code : undefined,
        deletedAt: row.deletedAt,
        deletedBy: row.deletedBy,
      });
    });
    return Array.from(byName.values());
  }, [stock, catalog]);
  const deletedServices = useMemo(
    () => services.filter((service) => Boolean(service.deletedAt)),
    [services],
  );

  if (!mounted) return <SessionCheck />;
  if (!me) return <AccessDenied signedIn={false} />;
  if (!allowed) return <AccessDenied signedIn role={me.role} />;

  const tabs: Array<{ key: RestoreTab; label: string; count: number; icon: typeof IdCard }> = [
    {
      key: 'patients',
      label: t('restore.tabPatients'),
      count: deletedPatients.length,
      icon: IdCard,
    },
    { key: 'stock', label: t('restore.tabStock'), count: deletedStock.length, icon: Boxes },
    {
      key: 'services',
      label: t('restore.tabServices'),
      count: deletedServices.length,
      icon: Layers3,
    },
  ];

  return (
    <div className="space-y-4">
      <section className="anim-fade-up rounded-md border border-border bg-surface p-4 shadow-hairline sm:p-5">
        <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
          <ArchiveRestore size={12} strokeWidth={1.9} aria-hidden="true" />
          {t('restore.eyebrow')}
        </p>
        <h1 className="mt-1.5 text-[20px] font-semibold leading-tight text-ink">
          {t('restore.title')}
        </h1>
        <p className="mt-1.5 max-w-[640px] text-[12px] leading-relaxed text-muted">
          {t('restore.lead')}
        </p>
      </section>

      <div role="tablist" aria-label={t('restore.title')} className="flex flex-wrap gap-1.5">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.key)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-sm border px-3 text-[12px] font-medium focus-visible:ring-2 focus-visible:ring-brand ${
                active
                  ? 'border-brand bg-sand text-sand-ink'
                  : 'border-border bg-surface text-ink hover:bg-surface-alt'
              }`}
            >
              <Icon size={13} strokeWidth={1.8} aria-hidden="true" />
              {item.label}
              <span className="rounded-sm border border-border bg-surface px-1 font-mono text-[10px] tabular-nums text-muted">
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {tab === 'patients' && (
        <section className="overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
          {deletedPatients.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted">{t('restore.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {deletedPatients.map((patient) => (
                <li
                  key={patient.rm}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">{patient.name}</p>
                    <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                      {patient.rm} · {patient.phone}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      {t('restore.deletedAt')}: {formatDeletedAt(patient.deletedAt)}
                      {patient.deletedBy ? ` · ${t('restore.deletedBy')}: ${patient.deletedBy}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      restorePatient(patient.rm);
                      pushToast(t('restore.restored', { name: patient.name }), 'success');
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-surface px-3 text-[11px] font-medium text-brand hover:bg-sand"
                  >
                    <RotateCcw size={12} strokeWidth={1.9} aria-hidden="true" />
                    {t('restore.action')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'stock' && (
        <section className="overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
          {deletedStock.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted">{t('restore.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {deletedStock.map((item) => (
                <li
                  key={item.name}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">{item.name}</p>
                    <p className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted">
                      {item.code ?? '—'}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      {t('restore.deletedAt')}: {formatDeletedAt(item.deletedAt)}
                      {item.deletedBy ? ` · ${t('restore.deletedBy')}: ${item.deletedBy}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      restoreMedicine(item.name);
                      pushToast(t('restore.restored', { name: item.name }), 'success');
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-surface px-3 text-[11px] font-medium text-brand hover:bg-sand"
                  >
                    <RotateCcw size={12} strokeWidth={1.9} aria-hidden="true" />
                    {t('restore.action')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === 'services' && (
        <section className="overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
          {deletedServices.length === 0 ? (
            <p className="px-4 py-10 text-center text-[12px] text-muted">{t('restore.empty')}</p>
          ) : (
            <ul className="divide-y divide-border">
              {deletedServices.map((service) => (
                <li
                  key={service.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium text-ink">{service.name}</p>
                    <p className="mt-0.5 text-[10.5px] text-muted">{service.category}</p>
                    <p className="mt-0.5 text-[10.5px] text-muted">
                      {t('restore.deletedAt')}: {formatDeletedAt(service.deletedAt)}
                      {service.deletedBy ? ` · ${t('restore.deletedBy')}: ${service.deletedBy}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      restoreService(service.id);
                      pushToast(t('restore.restored', { name: service.name }), 'success');
                    }}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-sm border border-brand bg-surface px-3 text-[11px] font-medium text-brand hover:bg-sand"
                  >
                    <RotateCcw size={12} strokeWidth={1.9} aria-hidden="true" />
                    {t('restore.action')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <ToastHost />
    </div>
  );
}
