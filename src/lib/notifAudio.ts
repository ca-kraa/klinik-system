
export type NotifEvent = 'booking' | 'payment' | 'pharmacy' | 'therapist' | 'doctor' | 'default';

export const NOTIF_SOUND_PATHS: Record<NotifEvent, string> = {
  booking: '/audio/booking-online.mp3',
  payment: '/audio/booking-frontdesk.mp3',
  pharmacy: '/audio/pharmacy.mp3',
  therapist: '/audio/therapist.mp3',
  doctor: '/audio/doctor.mp3',
  default: '/audio/default.mp3',
};

export const NOTIF_EVENTS: Exclude<NotifEvent, 'default'>[] = [
  'booking',
  'payment',
  'pharmacy',
  'therapist',
  'doctor',
];

const COOLDOWN_MS = 600;
const players = new Map<NotifEvent, HTMLAudioElement>();
const broken = new Set<NotifEvent>();
let defaultBroken = false;
let unavailableSent = false;
let retryBound = false;
let queue: NotifEvent[] = [];
let processing = false;

const dispatchUnavailable = () => {
  if (unavailableSent || typeof window === 'undefined') return;
  unavailableSent = true;
  try {
    window.dispatchEvent(new Event('dv:notif-audio-unavailable'));
  } catch {
    
  }
};

const ensurePlayer = (event: NotifEvent): HTMLAudioElement | null => {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  if (event !== 'default' && broken.has(event)) {
    return inlineEnsureDefault();
  }
  if (event === 'default' && defaultBroken) return null;
  const existing = players.get(event);
  if (existing) return existing;
  try {
    const player = new Audio(NOTIF_SOUND_PATHS[event]);
    player.preload = 'auto';
    player.addEventListener('error', () => {
      players.delete(event);
      if (event === 'default') {
        defaultBroken = true;
        console.warn('[notif-audio] file suara default tidak tersedia');
        dispatchUnavailable();
      } else {
        broken.add(event);
        
      }
    });
    players.set(event, player);
    return player;
  } catch {
    broken.add(event);
    return null;
  }
};

const inlineEnsureDefault = (): HTMLAudioElement | null => {
  if (defaultBroken || typeof window === 'undefined' || typeof Audio === 'undefined') return null;
  const existing = players.get('default');
  if (existing) return existing;
  try {
    const player = new Audio(NOTIF_SOUND_PATHS.default);
    player.preload = 'auto';
    player.addEventListener('error', () => {
      players.delete('default');
      defaultBroken = true;
      console.warn('[notif-audio] file suara default tidak tersedia');
      dispatchUnavailable();
    });
    players.set('default', player);
    return player;
  } catch {
    defaultBroken = true;
    return null;
  }
};

export const preloadNotifAudio = (): void => {
  NOTIF_EVENTS.forEach((event) => ensurePlayer(event));
  inlineEnsureDefault();
};

const bindGestureRetry = (): void => {
  if (retryBound || typeof window === 'undefined') return;
  retryBound = true;
  const retry = () => {
    window.removeEventListener('pointerdown', retry);
    window.removeEventListener('keydown', retry);
    retryBound = false;
    unlockNotifAudio();
    if (queue.length > 0 && !processing) void drainQueue();
  };
  window.addEventListener('pointerdown', retry, { once: true });
  window.addEventListener('keydown', retry, { once: true });
};


export const unlockNotifAudio = (): void => {
  if (typeof window === 'undefined') return;
  preloadNotifAudio();
  players.forEach((player, event) => {
    if (event !== 'default' && broken.has(event)) return;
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
              
            }
            player.muted = false;
          })
          .catch(() => {
            player.muted = false;
            bindGestureRetry();
          });
      } else {
        player.muted = false;
      }
    } catch {
      player.muted = false;
      
    }
  });
};

const tryPlay = async (event: NotifEvent, isFallback = false): Promise<boolean> => {
  const player = ensurePlayer(event);
  if (!player) return false;
  try {
    player.muted = false;
    player.currentTime = 0;
    await player.play();
    return true;
  } catch (error) {
    const name = (error as { name?: string } | null)?.name;
    if (!isFallback && event !== 'default') {
      broken.add(event);
      return tryPlay('default', true);
    }
    if (name === 'NotAllowedError') {
      bindGestureRetry();
    } else if (event === 'default') {
      defaultBroken = true;
      console.warn('[notif-audio] suara default gagal diputar', error);
      dispatchUnavailable();
    }
    return false;
  }
};

const drainQueue = async (): Promise<void> => {
  if (processing) return;
  processing = true;
  try {
    while (queue.length > 0) {
      const event = queue.shift()!;
      await tryPlay(event);
      if (queue.length > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, COOLDOWN_MS));
      }
    }
  } finally {
    processing = false;
    if (queue.length > 0) void drainQueue();
  }
};


export const playNotifSound = (event: NotifEvent = 'default'): void => {
  if (typeof window === 'undefined') return;
  preloadNotifAudio();
  if (event !== 'default' && broken.has(event)) {
    queue.push('default');
  } else {
    queue.push(event);
  }
  
  if (queue.length > 4) queue = queue.slice(queue.length - 4);
  void drainQueue();
};

export const isNotifSoundAvailable = (event: NotifEvent): boolean =>
  event === 'default' ? !defaultBroken : !broken.has(event) && !defaultBroken;

export const notifSoundReady = (): boolean => !defaultBroken;

export const playNotifFallbackChime = (): void => {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextCtor =
      window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    const context = new AudioContextCtor();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.28);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(context.currentTime);
    oscillator.stop(context.currentTime + 0.3);
    oscillator.onended = () => {
      try {
        void context.close();
      } catch {
        
      }
    };
  } catch {
    
  }
};
