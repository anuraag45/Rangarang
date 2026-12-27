import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

const SOUND_KEY = 'rangarang.sound';
type Cue = 'booking' | 'cancellation';
const SoundContext = createContext<{
  enabled: boolean;
  toggle(): void;
  prepare(): void;
  play(cue: Cue): void;
} | null>(null);

function savedPreference() {
  try { return localStorage.getItem(SOUND_KEY) === 'on'; }
  catch { return false; }
}

export function SoundProvider({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(savedPreference);
  const audio = useRef<AudioContext | null>(null);

  function release() {
    const current = audio.current;
    audio.current = null;
    if (current) void current.close().catch(() => {});
  }

  useEffect(() => release, []);

  function prepareAudio() {
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      if (context.state !== 'running') void context.resume().catch(() => {});
    } catch {
      // Audio is optional. A blocked or unsupported device leaves visual feedback available.
    }
  }

  function toggle() {
    const next = !enabled;
    setEnabled(next);
    try { localStorage.setItem(SOUND_KEY, next ? 'on' : 'off'); }
    catch { /* Keep the in-memory preference if storage is unavailable. */ }
    if (next) prepareAudio();
    else release();
  }

  function play(cue: Cue) {
    const context = audio.current;
    if (context?.state !== 'running') return;

    try {
      const start = context.currentTime + 0.01;
      if (cue === 'booking') {
        playTone(context, start, 659.25, 0.14, 0.12);
        playTone(context, start + 0.09, 987.77, 0.24, 0.12);
      } else {
        playTone(context, start, 392, 0.26, 0.06, 329.63);
      }
    } catch {
      // A playback failure does not change the booking outcome.
    }
  }

  return <SoundContext.Provider value={{ enabled, toggle, prepare: () => { if (enabled) prepareAudio(); }, play }}>
    {children}
  </SoundContext.Provider>;
}

function playTone(context: AudioContext, start: number, pitch: number, length: number, volume: number, endPitch?: number) {
  const oscillator = context.createOscillator();
  const envelope = context.createGain();
  const end = start + length;
  oscillator.type = endPitch === undefined ? 'triangle' : 'sine';
  oscillator.frequency.setValueAtTime(pitch, start);
  if (endPitch !== undefined) oscillator.frequency.exponentialRampToValueAtTime(endPitch, start + length * 0.7);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.linearRampToValueAtTime(volume, start + (oscillator.type === 'sine' ? 0.015 : 0.008));
  envelope.gain.exponentialRampToValueAtTime(0.0001, end);
  oscillator.connect(envelope);
  envelope.connect(context.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    envelope.disconnect();
  };
  oscillator.start(start);
  oscillator.stop(end + 0.02);
}

export function useSound() {
  const sound = useContext(SoundContext);
  if (!sound) throw new Error('useSound must be used inside SoundProvider');
  return sound;
}
