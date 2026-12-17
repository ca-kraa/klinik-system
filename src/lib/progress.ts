const START_EVENT = 'dv:progress-start';
const DONE_EVENT = 'dv:progress-done';

let pending = 0;

const emit = (name: string): void => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(name));
};

/** Mulai batang progres global (navigasi atau aksi async). */
export const startProgress = (): void => {
  pending += 1;
  if (pending === 1) emit(START_EVENT);
};

/** Selesaikan batang progres global. Aman dipanggil lebih dari sekali. */
export const doneProgress = (): void => {
  pending = Math.max(0, pending - 1);
  if (pending === 0) emit(DONE_EVENT);
};

/** Bungkus promise agar batang progres tampil selama proses berjalan. */
export const withProgress = async <T>(task: Promise<T>): Promise<T> => {
  startProgress();
  try {
    return await task;
  } finally {
    doneProgress();
  }
};
