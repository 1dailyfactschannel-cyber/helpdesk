import type { ButtonHTMLAttributes, ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  Bot,
  ClipboardList,
  Mail,
  MessageCircleMore,
  Phone,
  Send,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { Channel, Priority, TicketStatus } from '../types';

export const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(' ');

const channelMeta: Record<Channel, { icon: LucideIcon; className: string }> = {
  MAX: { icon: MessageCircleMore, className: 'channel-max' },
  Telegram: { icon: Send, className: 'channel-telegram' },
  Телефония: { icon: Phone, className: 'channel-phone' },
  Email: { icon: Mail, className: 'channel-email' },
  Форма: { icon: ClipboardList, className: 'channel-form' },
};

export function ChannelIcon({ channel, label = false }: { channel: Channel; label?: boolean }) {
  const { icon: Icon, className } = channelMeta[channel];
  return (
    <span className={cx('channel-icon', className)} title={channel}>
      <Icon size={15} strokeWidth={1.9} aria-hidden="true" />
      {label && <span>{channel}</span>}
    </span>
  );
}

export function Avatar({ initials, size = 'md' }: { initials: string; size?: 'sm' | 'md' | 'lg' }) {
  return <span className={cx('avatar', `avatar-${size}`)} aria-hidden="true">{initials}</span>;
}

export function BotAvatar() {
  return <span className="avatar avatar-md avatar-bot" aria-hidden="true"><Bot size={17} /></span>;
}

export function StatusBadge({ status }: { status: TicketStatus | string }) {
  const className = status === 'Новая' || status === 'Требует настройки'
    ? 'status-new'
    : status === 'В работе' || status === 'Подключено'
      ? 'status-progress'
      : status === 'Решена' || status === 'Активен'
        ? 'status-done'
        : 'status-wait';
  return <span className={cx('status-badge', className)}><span className="status-dot" />{status}</span>;
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  return <span className={cx('priority-badge', `priority-${priority.toLowerCase()}`)}>{priority}</span>;
}

export function SlaBadge({ minutes }: { minutes: number }) {
  const overdue = minutes < 0;
  const warning = minutes >= 0 && minutes <= 30;
  const label = overdue
    ? `SLA просрочен на ${Math.abs(minutes)} мин`
    : minutes >= 60
      ? `SLA ${Math.floor(minutes / 60)} ч ${minutes % 60 ? `${minutes % 60} мин` : ''}`
      : `SLA ${minutes} мин`;
  return <span className={cx('sla-badge', overdue && 'sla-overdue', warning && 'sla-warning')}>{label}</span>;
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  children: ReactNode;
}

export function IconButton({ label, children, className, type = 'button', ...props }: IconButtonProps) {
  return (
    <button type={type} className={cx('icon-button', className)} aria-label={label} title={label} {...props}>
      {children}
    </button>
  );
}

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
  className?: string;
}

export function Modal({ open, onOpenChange, title, description, children, className }: ModalProps) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className={cx('dialog-content', className)}>
          <div className="dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton label="Закрыть окно"><X size={19} /></IconButton>
            </Dialog.Close>
          </div>
          <Dialog.Description className="dialog-description">{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function downloadFile(name: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}
