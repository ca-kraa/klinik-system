// src/lib/clipboard.ts
// Native clipboard helper for Tauri desktop + web fallback.
// In Tauri, use the native clipboard plugin to avoid the WebView2 permission popup.
// In the browser, fall back to navigator.clipboard.

import { isDesktopApp } from './platform';

export const readClipboardText = async (): Promise<string> => {
  if (isDesktopApp()) {
    try {
      const { readText } = await import('@tauri-apps/plugin-clipboard-manager');
      const text = await readText();
      return typeof text === 'string' ? text : '';
    } catch {
      // fall through to web API
    }
  }
  try {
    return await navigator.clipboard.readText();
  } catch {
    return '';
  }
};

export const writeClipboardText = async (text: string): Promise<boolean> => {
  if (isDesktopApp()) {
    try {
      const { writeText } = await import('@tauri-apps/plugin-clipboard-manager');
      await writeText(text);
      return true;
    } catch {
      // fall through to web API
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};