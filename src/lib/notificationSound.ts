type AudioContextWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

function audioContextConstructor() {
  if (typeof window === 'undefined') return undefined;
  const audioWindow = window as AudioContextWindow;
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
}

export function isNotificationSoundSupported() {
  return Boolean(audioContextConstructor());
}

/** A short two-note chime, generated locally without an audio asset. */
export class NotificationSound {
  private context: AudioContext | null = null;

  private getContext() {
    if (this.context?.state === 'closed') this.context = null;
    if (this.context) return this.context;

    const Context = audioContextConstructor();
    if (!Context) return null;
    this.context = new Context();
    return this.context;
  }

  async unlock() {
    try {
      const context = this.getContext();
      if (!context) return false;
      if (context.state === 'suspended') await context.resume();
      return context.state === 'running';
    } catch {
      return false;
    }
  }

  async play() {
    const context = this.getContext();
    if (!context || !(await this.unlock())) return false;

    try {
      const start = context.currentTime + 0.015;
      [0, 0.16].forEach((offset, index) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        const noteStart = start + offset;
        const noteEnd = noteStart + 0.19;

        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(index === 0 ? 659.25 : 880, noteStart);
        gain.gain.setValueAtTime(0.0001, noteStart);
        gain.gain.exponentialRampToValueAtTime(0.085, noteStart + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, noteEnd);

        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.start(noteStart);
        oscillator.stop(noteEnd + 0.01);
        oscillator.addEventListener('ended', () => {
          oscillator.disconnect();
          gain.disconnect();
        }, { once: true });
      });
      return true;
    } catch {
      return false;
    }
  }

  async dispose() {
    if (!this.context || this.context.state === 'closed') return;
    try {
      await this.context.close();
    } catch {
      // The browser may already be tearing down the audio context.
    }
  }
}
