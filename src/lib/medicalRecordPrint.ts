import { buildMedicalRecordDocumentHtml } from './medicalRecordDoc.ts';
import { findPatientByRm, type MedicalRecord } from '../stores/clinic.ts';
import type { Booking, PastVisit } from '../stores/seed.ts';
import { closeAfterPrint, type PdfOptions } from './print.ts';
import { isDesktopApp } from './platform.ts';

const waitForImages = async (doc: Document): Promise<void> => {
  await Promise.all(
    Array.from(doc.images).map(
      (image) =>
        new Promise<void>((resolve) => {
          if (image.complete) {
            resolve();
            return;
          }
          image.addEventListener('load', () => resolve(), { once: true });
          image.addEventListener('error', () => resolve(), { once: true });
        }),
    ),
  );
  await Promise.all(
    Array.from(doc.images).map(async (image) => {
      try {
        await image.decode?.();
      } catch {
        
      }
    }),
  );
};


export const printMedicalRecord = async (
  booking: Booking,
  visit: PastVisit,
  record: MedicalRecord | undefined,
  options: PdfOptions = {},
): Promise<boolean> => {
  if (typeof window === 'undefined') return false;
  const html = buildMedicalRecordDocumentHtml(booking, visit, record, {
    patient: booking.rm ? findPatientByRm(booking.rm) : undefined,
    title: options.title ?? `${booking.name} - Rekam Medis`,
    footer: options.footer,
    footerNote: options.footerNote,
  });

  if (isDesktopApp()) {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);
    const win = iframe.contentWindow;
    if (!win) {
      document.body.removeChild(iframe);
      return false;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.document.title = options.title ?? `${booking.name} - Rekam Medis`;
    try {
      await win.document.fonts?.ready;
    } catch {
      
    }
    await waitForImages(win.document);
    await new Promise((resolve) => win.setTimeout(resolve, 250));
    win.focus();
    try {
      win.print();
    } catch {
      document.body.removeChild(iframe);
      return false;
    }
    window.setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
    return true;
  }

  const win = window.open('', '_blank', 'width=900,height=820');
  if (!win) return false;
  win.document.title = options.title ?? `${booking.name} - Rekam Medis`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  closeAfterPrint(win);
  try {
    await win.document.fonts?.ready;
  } catch {
    
  }
  await waitForImages(win.document);
  await new Promise((resolve) => win.setTimeout(resolve, 250));
  try {
    win.print();
  } catch {
    return false;
  }
  return true;
};
