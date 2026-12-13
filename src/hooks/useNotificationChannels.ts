import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BrowserNotificationPermission,
  NotificationPreferences,
  NotificationSoundStatus,
  Ticket,
} from '../types';
import { isNotificationSoundSupported, NotificationSound } from '../lib/notificationSound';

const PREFERENCES_KEY = 'helpdesk.ticket-notifications.v1';
const defaultPreferences: NotificationPreferences = {
  toast: true,
  sound: true,
  browser: false,
};

function readPreferences(): NotificationPreferences {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? 'null');
    if (!stored || typeof stored !== 'object') return defaultPreferences;
    const value = stored as Record<string, unknown>;
    return {
      toast: typeof value.toast === 'boolean' ? value.toast : true,
      sound: typeof value.sound === 'boolean' ? value.sound : true,
      browser: typeof value.browser === 'boolean' ? value.browser : false,
    };
  } catch {
    return defaultPreferences;
  }
}

function currentBrowserPermission(): BrowserNotificationPermission {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

interface NotificationActions {
  showToast: (title: string, description: string) => void;
  openTicket: (ticketId: number) => void;
}

export function useNotificationChannels() {
  const [preferences, setPreferences] = useState<NotificationPreferences>(readPreferences);
  const [browserPermission, setBrowserPermission] = useState<BrowserNotificationPermission>(currentBrowserPermission);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [soundStatus, setSoundStatus] = useState<NotificationSoundStatus>(
    () => isNotificationSoundSupported() ? 'locked' : 'unsupported',
  );
  const sound = useRef<NotificationSound | null>(null);

  const getSound = useCallback(() => {
    sound.current ??= new NotificationSound();
    return sound.current;
  }, []);

  const unlockSound = useCallback(async () => {
    const unlocked = await getSound().unlock();
    setSoundStatus(unlocked ? 'ready' : isNotificationSoundSupported() ? 'blocked' : 'unsupported');
    return unlocked;
  }, [getSound]);

  const playSound = useCallback(async () => {
    const played = await getSound().play();
    setSoundStatus(played ? 'ready' : isNotificationSoundSupported() ? 'blocked' : 'unsupported');
    return played;
  }, [getSound]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
    } catch {
      // Preferences still work for this session when storage is unavailable.
    }
  }, [preferences]);

  useEffect(() => {
    const refreshPermission = () => setBrowserPermission(currentBrowserPermission());
    window.addEventListener('focus', refreshPermission);
    return () => window.removeEventListener('focus', refreshPermission);
  }, []);

  useEffect(() => {
    if (!preferences.sound || soundStatus === 'ready' || soundStatus === 'unsupported') return;
    const unlock = () => { void unlockSound(); };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [preferences.sound, soundStatus, unlockSound]);

  useEffect(() => {
    return () => {
      const engine = sound.current;
      sound.current = null;
      if (engine) void engine.dispose();
    };
  }, []);

  const setToastEnabled = useCallback((enabled: boolean) => {
    setPreferences((current) => ({ ...current, toast: enabled }));
  }, []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    setPreferences((current) => ({ ...current, sound: enabled }));
    if (enabled) void unlockSound();
  }, [unlockSound]);

  const setBrowserEnabled = useCallback(async (enabled: boolean) => {
    setBrowserError(null);
    if (!enabled) {
      setPreferences((current) => ({ ...current, browser: false }));
      return;
    }

    const permission = currentBrowserPermission();
    setBrowserPermission(permission);
    if (permission === 'unsupported' || permission === 'denied') {
      setPreferences((current) => ({ ...current, browser: false }));
      return;
    }

    try {
      const granted = permission === 'granted' ? 'granted' : await Notification.requestPermission();
      setBrowserPermission(granted);
      setPreferences((current) => ({ ...current, browser: granted === 'granted' }));
    } catch {
      setBrowserError('Браузер не смог обработать запрос разрешения.');
      setPreferences((current) => ({ ...current, browser: false }));
    }
  }, []);

  const notify = useCallback((tickets: Ticket[], actions: NotificationActions) => {
    if (tickets.length === 0) return;
    const latest = tickets[0];

    if (preferences.toast) {
      const title = tickets.length === 1
        ? `Новая заявка #${latest.id}`
        : `Новые заявки: ${tickets.length}`;
      const extra = tickets.length > 1 ? ` · ещё ${tickets.length - 1}` : '';
      actions.showToast(title, `${latest.customer} · ${latest.subject}${extra}`);
    }

    if (preferences.sound) void playSound();

    if (preferences.browser && currentBrowserPermission() === 'granted') {
      tickets.forEach((ticket) => {
        try {
          const notification = new Notification(`Новая заявка #${ticket.id}`, {
            body: `${ticket.customer}\n${ticket.subject}`,
            icon: '/icons/icon-192.png',
            tag: `helpdesk-ticket-${ticket.id}`,
          });
          notification.onclick = () => {
            window.focus();
            actions.openTicket(ticket.id);
            notification.close();
          };
        } catch {
          setBrowserError('Не удалось создать браузерное уведомление.');
        }
      });
    }
  }, [playSound, preferences]);

  return {
    preferences,
    browserPermission,
    browserError,
    soundStatus,
    onToastChange: setToastEnabled,
    onSoundChange: setSoundEnabled,
    onBrowserChange: setBrowserEnabled,
    onTestSound: playSound,
    notify,
  };
}
