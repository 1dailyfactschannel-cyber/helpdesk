import { useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import {
  Bell,
  Check,
  ChevronDown,
  LoaderCircle,
  MessageSquare,
  Monitor,
  Settings2,
  Volume2,
} from 'lucide-react';
import type {
  BrowserNotificationPermission,
  NotificationItem,
  NotificationPreferences,
  NotificationSoundStatus,
} from '../types';
import { cx } from '../lib/utils';

interface NotificationCenterProps {
  notifications: NotificationItem[];
  unreadCount: number;
  onOpenTicket: (ticketId: number) => void;
  onMarkAllRead: () => void;
  preferences: NotificationPreferences;
  browserPermission: BrowserNotificationPermission;
  browserError: string | null;
  soundStatus: NotificationSoundStatus;
  onToastChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onBrowserChange: (enabled: boolean) => Promise<void>;
  onTestSound: () => Promise<boolean>;
}

function PreferenceSwitch({ checked, label, disabled = false, onChange }: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onChange: (enabled: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={cx('switch', checked && 'is-on')}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

function browserStatus(permission: BrowserNotificationPermission, enabled: boolean) {
  if (permission === 'unsupported') return 'Не поддерживается этим браузером';
  if (permission === 'denied') return 'Запрещено в настройках браузера';
  if (permission === 'granted') return enabled ? 'Разрешение получено' : 'Разрешение получено, канал выключен';
  return 'При включении браузер запросит разрешение';
}

function soundStatusText(status: NotificationSoundStatus) {
  if (status === 'unsupported') return 'Web Audio не поддерживается';
  if (status === 'ready') return 'Звуковой сигнал готов';
  if (status === 'blocked') return 'Автозвук заблокирован. Нажмите «Проверить»';
  return 'Разблокируется после первого действия на странице';
}

export function NotificationCenter({
  notifications,
  unreadCount,
  onOpenTicket,
  onMarkAllRead,
  preferences,
  browserPermission,
  browserError,
  soundStatus,
  onToastChange,
  onSoundChange,
  onBrowserChange,
  onTestSound,
}: NotificationCenterProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [browserPending, setBrowserPending] = useState(false);
  const [testingSound, setTestingSound] = useState(false);

  const changeBrowser = async (enabled: boolean) => {
    setBrowserPending(true);
    await onBrowserChange(enabled);
    setBrowserPending(false);
  };

  const testSound = async () => {
    setTestingSound(true);
    await onTestSound();
    setTestingSound(false);
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button type="button" className="icon-button notification-button" aria-label={`Уведомления: ${unreadCount} непрочитанных`}>
          <Bell size={19} />
          {unreadCount > 0 && <span>{unreadCount}</span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="notifications-popover" align="end" sideOffset={10} collisionPadding={12}>
          <div className="notifications-heading">
            <div><strong>Уведомления</strong><span>{unreadCount} новых</span></div>
            <button type="button" disabled={unreadCount === 0} onClick={onMarkAllRead}><Check size={14} />Прочитать все</button>
          </div>

          <div className="notifications-list">
            {notifications.map((notification) => (
              <Popover.Close asChild key={notification.id}>
                <button type="button" className={cx('notification-item', !notification.read && 'is-unread')} onClick={() => onOpenTicket(notification.ticketId)}>
                  <span className="notification-dot" />
                  <span><strong>{notification.title}</strong><span>{notification.text}</span><small>{notification.time}</small></span>
                </button>
              </Popover.Close>
            ))}
          </div>

          <div className="notification-preferences">
            <button type="button" className="notification-preferences-toggle" aria-expanded={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
              <Settings2 size={14} /><span>Новые заявки</span><ChevronDown size={14} className={settingsOpen ? 'is-open' : undefined} />
            </button>
            {settingsOpen && (
              <div className="notification-preferences-body">
                <div className="notification-preference-row">
                  <MessageSquare size={15} aria-hidden="true" />
                  <div><strong>Тост в интерфейсе</strong><span>Поверх текущего рабочего экрана</span></div>
                  <PreferenceSwitch checked={preferences.toast} label="Тосты о новых заявках" onChange={onToastChange} />
                </div>
                <div className="notification-preference-row">
                  <Volume2 size={15} aria-hidden="true" />
                  <div><strong>Звуковой сигнал</strong><span>{soundStatusText(soundStatus)}</span></div>
                  <PreferenceSwitch checked={preferences.sound} label="Звук о новых заявках" disabled={soundStatus === 'unsupported'} onChange={onSoundChange} />
                </div>
                <button type="button" className="notification-test-sound" disabled={testingSound || soundStatus === 'unsupported'} onClick={() => void testSound()}>
                  {testingSound ? <LoaderCircle size={13} className="spin" /> : <Volume2 size={13} />}
                  {testingSound ? 'Проверяем…' : 'Проверить звук'}
                </button>
                <div className="notification-preference-row">
                  <Monitor size={15} aria-hidden="true" />
                  <div><strong>Браузерное уведомление</strong><span>{browserStatus(browserPermission, preferences.browser)}</span></div>
                  <PreferenceSwitch
                    checked={preferences.browser && browserPermission === 'granted'}
                    label="Браузерные уведомления о новых заявках"
                    disabled={browserPending || browserPermission === 'unsupported' || browserPermission === 'denied'}
                    onChange={(enabled) => { void changeBrowser(enabled); }}
                  />
                </div>
                {browserError && <p className="notification-permission-error" role="alert">{browserError}</p>}
              </div>
            )}
          </div>
          <Popover.Arrow className="popover-arrow" />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
