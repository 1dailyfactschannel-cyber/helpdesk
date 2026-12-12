import { useEffect, useState } from 'react';
import { Grid3X3, Mic, MicOff, Pause, Phone, PhoneOff, Play, Volume2 } from 'lucide-react';
import { Avatar, IconButton, Modal, cx } from './Common';
import type { Ticket } from '../types';

const formatDuration = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

export function CallPanel({
  open,
  onOpenChange,
  ticket,
  onEnd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ticket: Ticket;
  onEnd: (duration: string) => void;
}) {
  const [dialing, setDialing] = useState(true);
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [keypad, setKeypad] = useState(false);
  const [digits, setDigits] = useState('');

  useEffect(() => {
    if (!open) return;
    setDialing(true);
    setSeconds(0);
    setMuted(false);
    setHeld(false);
    setKeypad(false);
    setDigits('');
    const connectTimer = window.setTimeout(() => setDialing(false), 1400);
    return () => window.clearTimeout(connectTimer);
  }, [open, ticket.id]);

  useEffect(() => {
    if (!open || dialing) return;
    const timer = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [open, dialing]);

  const finish = () => {
    onEnd(formatDuration(seconds));
    onOpenChange(false);
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => next ? onOpenChange(true) : finish()}
      title="Софтфон"
      description="Демонстрация интерфейса звонка. Реальный вызов в прототипе не выполняется."
      className="call-dialog"
    >
      <div className="call-person">
        <Avatar initials={ticket.initials} size="lg" />
        <div>
          <strong>{ticket.customer}</strong>
          <span>{ticket.phone}</span>
        </div>
      </div>
      <div className="call-state">
        <span className={cx('call-pulse', !dialing && !held && 'is-live')}><Phone size={16} /></span>
        <strong>{dialing ? 'Набор номера…' : held ? 'Вызов на удержании' : 'Соединение установлено'}</strong>
        <span>{dialing ? 'SIP · исходящая линия' : formatDuration(seconds)}</span>
      </div>
      {keypad && (
        <div className="dial-pad" aria-label="Цифровая клавиатура">
          <output>{digits || 'Введите DTMF'}</output>
          <div>
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].map((digit) => (
              <button key={digit} type="button" onClick={() => setDigits((value) => value + digit)}>{digit}</button>
            ))}
          </div>
        </div>
      )}
      <div className="call-controls">
        <div>
          <IconButton label={muted ? 'Включить микрофон' : 'Выключить микрофон'} className={muted ? 'is-active' : ''} onClick={() => setMuted((value) => !value)}>
            {muted ? <MicOff size={20} /> : <Mic size={20} />}
          </IconButton>
          <span>Микрофон</span>
        </div>
        <div>
          <IconButton label={held ? 'Возобновить звонок' : 'Удержать звонок'} className={held ? 'is-active' : ''} onClick={() => setHeld((value) => !value)}>
            {held ? <Play size={20} /> : <Pause size={20} />}
          </IconButton>
          <span>Удержание</span>
        </div>
        <div>
          <IconButton label="Показать клавиатуру" className={keypad ? 'is-active' : ''} onClick={() => setKeypad((value) => !value)}>
            <Grid3X3 size={20} />
          </IconButton>
          <span>Клавиши</span>
        </div>
        <div>
          <IconButton label="Громкая связь" className={speaker ? 'is-active' : ''} onClick={() => setSpeaker((value) => !value)}>
            <Volume2 size={20} />
          </IconButton>
          <span>Динамик</span>
        </div>
      </div>
      <button className="button button-danger end-call-button" type="button" onClick={finish}>
        <PhoneOff size={18} /> Завершить · {formatDuration(seconds)}
      </button>
    </Modal>
  );
}
