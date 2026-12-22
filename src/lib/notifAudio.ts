/**
 * Suara notifikasi lokal dari /audio/notif.mp3.
 * File bisa belum ada: error audio ditelan agar aplikasi tidak pernah crash.
 */
let audio: HTMLAudioElement | null = null;
let broken = false;
let unlocked = false;
let pendingPlay = false;
let retryBound = false;

const ensureAudio = (): HTMLAudioElement | null => {
  if (broken || typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (audio) return audio;
  try {
    audio = new Audio('/audio/notif.mp3');
    audio.preload = 'auto';
    audio.addEventListener('error', () => {
      broken = true;
      audio = null;
      try {
        window.dispatchEvent(new Event('dv:notif-audio-unavailable'));
      } catch {
        // abaikan
      }
    });
  } catch {
    broken = true;
    audio = null;
  }
  return audio;
};

export const preloadNotifAudio = (): void => {
  ensureAudio();
};

const bindGestureRetry = (): void => {
  if (retryBound || typeof window === 'undefined') return;
  retryBound = true;
  const retry = () => {
    window.removeEventListener('pointerdown', retry);
    window.removeEventListener('keydown', retry);
    retryBound = false;
    unlockNotifAudio();
    if (pendingPlay) {
      pendingPlay = false;
      playNotifSound();
    }
  };
  window.addEventListener('pointerdown', retry, { once: true });
  window.addEventListener('keydown', retry, { once: true });
};

/** Panggil dari gestur pengguna (klik izin notifikasi/login) agar autoplay diizinkan. */
export const unlockNotifAudio = (): void => {
  const player = ensureAudio();
  if (!player) return;
  try {
    player.muted = true;
    const attempt = player.play();
    if (attempt && typeof attempt.then === 'function') {
      attempt
        .then(() => {
          player.pause();
          try {
            player.currentTime = 0;
          } catch {
            // abaikan
          }
          player.muted = false;
          unlocked = true;
        })
        .catch(() => {
          player.muted = false;
          bindGestureRetry();
        });
    } else {
      player.muted = false;
      unlocked = true;
    }
  } catch {
    // abaikan; coba lagi pada gestur berikutnya
    bindGestureRetry();
  }
};

export const playNotifSound = (): void => {
  const player = ensureAudio();
  if (!player) return;
  try {
    player.muted = false;
    player.currentTime = 0;
    const attempt = player.play();
    if (attempt && typeof attempt.then === 'function') {
      attempt.catch(() => {
        pendingPlay = true;
        bindGestureRetry();
      });
    }
    if (!unlocked) unlocked = true;
  } catch {
    pendingPlay = true;
    bindGestureRetry();
  }
};

export const notifSoundReady = (): boolean => !broken;
