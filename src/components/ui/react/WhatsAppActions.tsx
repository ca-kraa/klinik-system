import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, MessageCircle, Send, X } from 'lucide-react';
import { pushToast } from './Toast';
import ConfirmDialog from './ConfirmDialog';
import { useI18n } from '../../../lib/i18n';
import { CLINIC, DOCTOR } from '../../../stores/seed';
import { buildWhatsAppChatUrl, buildWhatsAppTemplateUrl, isE164 } from '../../../lib/whatsapp';
import {
  WHATSAPP_TEMPLATES,
  renderTemplate,
  templateVars,
  type TemplateVars,
} from '../../../lib/whatsappTemplates';

interface Props {
  phone?: string | null;
  name: string;
  vars?: Partial<TemplateVars>;
  defaultTemplate?: string;
  compact?: boolean;
  className?: string;
}

/**
 * Dua aksi WhatsApp: kirim pesan template (modal pratinjau) atau langsung
 * membuka chat tanpa pesan. Nomor invalid tidak pernah membuka tautan.
 */
export default function WhatsAppActions({
  phone,
  name,
  vars,
  defaultTemplate = 'ticket',
  compact = false,
  className = '',
}: Props) {
  const { t } = useI18n();
  const valid = isE164(phone);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [templateId, setTemplateId] = useState(defaultTemplate);
  const [message, setMessage] = useState('');
  const [edited, setEdited] = useState(false);
  const [pendingTemplate, setPendingTemplate] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const filledVars = templateVars({
    patientName: name,
    doctor: DOCTOR.name,
    clinicName: CLINIC.name,
    clinicAddress: CLINIC.address,
    ...vars,
  });

  const buildMessage = (id: string) => {
    const template = WHATSAPP_TEMPLATES.find((item) => item.id === id) ?? WHATSAPP_TEMPLATES[0];
    return renderTemplate(template.body, filledVars);
  };

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [menuOpen]);

  const invalidToast = () => pushToast(t('whatsapp.invalid'), 'warning');

  const openChat = () => {
    if (!valid || !phone) {
      invalidToast();
      return;
    }
    const url = buildWhatsAppChatUrl(phone);
    if (!url) {
      invalidToast();
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    setMenuOpen(false);
    pushToast(t('whatsapp.openingChat'), 'info');
  };

  const openTemplate = () => {
    if (!valid) {
      invalidToast();
      return;
    }
    setTemplateId(defaultTemplate);
    setMessage(buildMessage(defaultTemplate));
    setEdited(false);
    setMenuOpen(false);
    setModalOpen(true);
  };

  const switchTemplate = (id: string) => {
    if (edited) {
      setPendingTemplate(id);
      return;
    }
    setTemplateId(id);
    setMessage(buildMessage(id));
    setEdited(false);
  };

  const sendTemplate = () => {
    if (!valid || !phone) {
      invalidToast();
      return;
    }
    const url = buildWhatsAppTemplateUrl(phone, message);
    if (!url) {
      invalidToast();
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    setModalOpen(false);
    pushToast(t('whatsapp.opening'), 'success');
  };

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => (valid ? setMenuOpen((open) => !open) : invalidToast())}
        aria-disabled={!valid}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        title={valid ? t('whatsapp.title') : t('whatsapp.invalid')}
        className={`tap inline-flex ${compact ? 'h-8 px-2 text-[11px]' : 'h-9 px-2.5 text-[12px]'} items-center justify-center gap-1.5 rounded-sm border ${
          valid
            ? 'border-border bg-surface text-ink hover:bg-sand'
            : 'cursor-not-allowed border-border bg-surface-alt text-muted opacity-60'
        } font-medium focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface`}
      >
        <MessageCircle size={compact ? 12 : 15} strokeWidth={1.8} aria-hidden="true" />
        WhatsApp
        {valid && <ChevronDown size={12} strokeWidth={2} aria-hidden="true" />}
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 z-[70] mt-1 w-64 overflow-hidden rounded-sm border border-border bg-surface p-1 shadow-hairline"
        >
          <button
            type="button"
            role="menuitem"
            onClick={openTemplate}
            className="flex w-full items-start gap-2 rounded-sm px-2.5 py-2 text-left hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <Send size={13} strokeWidth={1.8} className="mt-0.5 shrink-0 text-brand" aria-hidden="true" />
            <span>
              <span className="block text-[12px] font-medium text-ink">{t('whatsapp.template')}</span>
              <span className="block text-[10px] leading-relaxed text-muted">
                {t('whatsapp.templateHint')}
              </span>
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={openChat}
            className="flex w-full items-start gap-2 rounded-sm px-2.5 py-2 text-left hover:bg-sand focus-visible:ring-2 focus-visible:ring-brand"
          >
            <MessageCircle
              size={13}
              strokeWidth={1.8}
              className="mt-0.5 shrink-0 text-brand"
              aria-hidden="true"
            />
            <span>
              <span className="block text-[12px] font-medium text-ink">{t('whatsapp.direct')}</span>
              <span className="block text-[10px] leading-relaxed text-muted">
                {t('whatsapp.directHint')}
              </span>
            </span>
          </button>
        </div>
      )}

      {modalOpen &&
        createPortal(
          <div className="fixed inset-0 z-[75] flex items-center justify-center p-4">
          <div className="anim-fade absolute inset-0 bg-ink/25" aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="wa-title"
            className="anim-scale relative flex max-h-[calc(100dvh-2rem)] w-full max-w-[520px] flex-col overflow-y-auto rounded-md border border-border bg-surface p-5 shadow-hairline"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="wa-title" className="text-[17px] font-semibold text-ink">
                  {t('whatsapp.template')}
                </h2>
                <p className="mt-0.5 truncate text-[12px] text-muted">
                  {name} · <span className="font-mono">{phone}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label={t('whatsapp.close')}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-muted hover:bg-sand hover:text-ink"
              >
                <X size={15} strokeWidth={1.9} aria-hidden="true" />
              </button>
            </div>

            <label className="mt-4 block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('whatsapp.templateLabel')}
              </span>
              <select
                value={templateId}
                onChange={(event) => switchTemplate(event.target.value)}
                className="h-11 w-full rounded-sm border border-border bg-surface px-3 text-sm text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              >
                {WHATSAPP_TEMPLATES.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="mt-3 block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                {t('whatsapp.message')}
              </span>
              <textarea
                rows={9}
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setEdited(true);
                }}
                className="w-full rounded-sm border border-border bg-surface p-3 text-[12.5px] leading-relaxed text-ink focus:border-brand focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>

            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="tap h-11 rounded-sm border border-border bg-surface px-4 text-sm font-medium text-ink hover:bg-sand"
              >
                {t('whatsapp.cancel')}
              </button>
              <button
                type="button"
                onClick={sendTemplate}
                className="tap inline-flex h-11 items-center justify-center gap-2 rounded-sm border border-brand bg-brand px-4 text-sm font-medium text-white hover:bg-brand-hover"
              >
                <Send size={14} strokeWidth={1.9} aria-hidden="true" />
                {t('whatsapp.open')}
              </button>
            </div>
          </div>
          </div>,
          document.body,
        )}

      <ConfirmDialog
        open={pendingTemplate !== null}
        title={t('whatsapp.replaceTitle')}
        body={t('whatsapp.replaceConfirm')}
        confirmLabel={t('whatsapp.replaceAction')}
        onCancel={() => setPendingTemplate(null)}
        onConfirm={() => {
          if (!pendingTemplate) return;
          setTemplateId(pendingTemplate);
          setMessage(buildMessage(pendingTemplate));
          setEdited(false);
          setPendingTemplate(null);
        }}
      />
    </div>
  );
}
