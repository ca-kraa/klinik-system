import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import puppeteer from 'puppeteer-core';
import { encrypt } from '@arshad-shah/qpdf-wasm';

const browserCandidates = () => {
  const env = process.env;
  const list = [
    env.PDF_CHROME_PATH,
    env.CHROME_PATH,
    env.PUPPETEER_EXECUTABLE_PATH,
    // Chromium lokal (opsional) di %LOCALAPPDATA%\DermaVe\chromium.
    process.platform === 'win32' && env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, 'DermaVe', 'chromium', 'chrome-win64', 'chrome.exe')
      : '',
    process.platform === 'win32' && env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, 'DermaVe', 'chromium', 'chrome-win', 'chrome.exe')
      : '',
    process.platform === 'win32' && env.LOCALAPPDATA
      ? path.join(env.LOCALAPPDATA, 'DermaVe', 'chromium', 'chrome.exe')
      : '',
    // Chromium yang dibundel di folder aplikasi.
    path.join(path.dirname(process.execPath), 'chromium', 'chrome-win64', 'chrome.exe'),
    path.join(path.dirname(process.execPath), 'chromium', 'chrome.exe'),
    process.platform === 'win32' && env.PROGRAMFILES
      ? path.join(env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : '',
    process.platform === 'win32' && env['PROGRAMFILES(X86)']
      ? path.join(env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe')
      : '',
    process.platform === 'win32' && env['PROGRAMFILES(X86)']
      ? path.join(env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : '',
    process.platform === 'win32' && env.PROGRAMFILES
      ? path.join(env.PROGRAMFILES, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : '',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ];
  return Array.from(new Set(list.filter(Boolean)));
};

const findBrowserExecutable = () => {
  for (const candidate of browserCandidates()) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      // Coba kandidat berikutnya.
    }
  }
  return null;
};

const ensureOwnerPassword = (dataDir) => {
  const fromEnv = String(process.env.PDF_OWNER_PASSWORD ?? '').trim();
  if (fromEnv) return fromEnv;
  const file = path.join(dataDir || '.data', 'pdf-owner-secret');
  try {
    const saved = fs.readFileSync(file, 'utf8').trim();
    if (saved) return saved;
  } catch {
    // Buat secret server baru di bawah .data.
  }
  const secret = randomBytes(32).toString('base64url');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
};

const waitForPageAssets = async (page) => {
  await page.evaluate(async () => {
    try {
      await document.fonts?.ready;
    } catch {
      // Lanjutkan dengan font yang tersedia.
    }
    await Promise.all(
      Array.from(document.images).map(async (image) => {
        if (!image.complete) {
          await new Promise((resolve) => {
            image.addEventListener('load', () => resolve(null), { once: true });
            image.addEventListener('error', () => resolve(null), { once: true });
          });
        }
        // Tunggu gambar selesai didekode agar Chrome tidak memotong waktu
        // render foto klinis/tanda tangan saat page.pdf dipanggil.
        try {
          await image.decode?.();
        } catch {
          // Gambar gagal didekode; lanjutkan agar dokumen lain tetap dibuat.
        }
      }),
    );
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(null))),
    );
  });
};

/**
 * Layanan PDF vector: HTML/CSS template dirender oleh Chrome headless
 * (page.pdf), lalu dienkripsi qpdf-wasm dengan izin cetak + salin saja.
 * Tidak ada rasterisasi halaman, teks, tabel, atau SVG.
 */
export function createPdfService({ dataDir = '.data', logger = console } = {}) {
  const ownerPassword = ensureOwnerPassword(dataDir);
  let browserPromise = null;

  const getBrowser = async () => {
    if (browserPromise) return browserPromise;
    browserPromise = (async () => {
      const executablePath = findBrowserExecutable();
      if (!executablePath) {
        const error = new Error(
          'Chrome/Chromium tidak ditemukan. Set PDF_CHROME_PATH ke executable browser.',
        );
        error.code = 'pdf_browser_unavailable';
        throw error;
      }
      const browser = await puppeteer.launch({
        executablePath,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--font-render-hinting=none',
        ],
      });
      browser.on('disconnected', () => {
        browserPromise = null;
      });
      logger.log(`[pdf] Chrome headless siap: ${executablePath}`);
      return browser;
    })();
    try {
      return await browserPromise;
    } catch (error) {
      browserPromise = null;
      throw error;
    }
  };

  /**
   * Render dokumen HTML menjadi PDF A4 vector lalu kunci izin edit.
   * footerTemplate dipakai untuk nomor halaman rekam medis (format Puppeteer).
   */
  const renderPdf = async (
    html,
    {
      footerTemplate = '',
      displayHeaderFooter = Boolean(footerTemplate),
      margin = { top: '0mm', bottom: '0mm', left: '0mm', right: '0mm' },
      title = 'Dokumen Praktik',
    } = {},
  ) => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      await page.setViewport({ width: 794, height: 1123, deviceScaleFactor: 1 });
      await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
      await page.emulateMediaType('print');
      await waitForPageAssets(page);
      const pdfBytes = await page.pdf({
        format: 'A4',
        printBackground: true,
        preferCSSPageSize: true,
        displayHeaderFooter,
        headerTemplate: '<div style="font-size:0"></div>',
        footerTemplate: footerTemplate || '<div></div>',
        margin,
        timeout: 30_000,
      });
      const plain = Buffer.from(pdfBytes);
      const protectedPdf = await encrypt(new Uint8Array(plain), {
        userPassword: '',
        ownerPassword,
        permissions: {
          print: 'full',
          extract: true,
          modify: 'none',
          annotate: false,
          form: false,
          assemble: false,
          modifyOther: false,
        },
      });
      return {
        bytes: Buffer.from(protectedPdf.bytes),
        title,
      };
    } finally {
      await page.close().catch(() => undefined);
    }
  };

  return { renderPdf };
}
