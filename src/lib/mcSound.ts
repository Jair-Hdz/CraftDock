import { useEffect, useState } from "react";

export type McSoundKind = "click" | "blockPlace" | "xp" | "levelUp" | "error";

const STORAGE_KEY = "craftuserver_mc_sound_enabled";

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
const listeners = new Set<(enabled: boolean) => void>();

export function isMcSoundEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return true;
    return raw !== "false";
  } catch {
    return true;
  }
}

export function setMcSoundEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
  listeners.forEach((fn) => fn(enabled));
}

export function useMcSoundEnabled(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabled] = useState<boolean>(() => isMcSoundEnabled());

  useEffect(() => {
    const handler = (val: boolean) => setEnabled(val);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  }, []);

  const update = (next: boolean) => {
    setMcSoundEnabled(next);
    if (next) {
      playMcSound("click", true);
    }
  };

  return [enabled, update];
}

function ensureAudio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  if (!noiseBuffer) {
    const len = Math.floor(audioCtx.sampleRate * 0.25);
    noiseBuffer = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }
  return audioCtx;
}

function playNoiseBurst(
  ctx: AudioContext,
  now: number,
  duration: number,
  filterFreq: number,
  q: number,
  volume: number,
  filterType: BiquadFilterType = "bandpass"
) {
  if (!noiseBuffer) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, now);
  filter.Q.setValueAtTime(q, now);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, now);
  gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(now);
  src.stop(now + duration + 0.01);
}

function playTone(
  ctx: AudioContext,
  start: number,
  duration: number,
  freqStart: number,
  freqEnd: number,
  type: OscillatorType,
  volume: number
) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, start);
  if (freqEnd && freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(freqEnd, start + duration);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0008, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.015);
}

export function playMcSound(kind: McSoundKind, force = false): void {
  if (!force && !isMcSoundEnabled()) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (kind === "click") {
      // Dry Minecraft GUI stone button click
      playNoiseBurst(ctx, now, 0.024, 1850, 1.5, 0.14, "bandpass");
      playNoiseBurst(ctx, now, 0.014, 3600, 1.0, 0.06, "highpass");
      playTone(ctx, now, 0.022, 540, 185, "triangle", 0.095);
    } else if (kind === "blockPlace") {
      // Crisp stone/grass block placement thock
      const pitch = 0.92 + Math.random() * 0.16;
      playNoiseBurst(ctx, now, 0.05, 720 * pitch, 1.2, 0.18, "bandpass");
      playTone(ctx, now, 0.062, 210 * pitch, 78 * pitch, "triangle", 0.16);
    } else if (kind === "xp") {
      // Crystalline XP orb bell chime with classic Minecraft random pitch
      const pitch = 0.86 + Math.random() * 0.34;
      const base = 1420 * pitch;
      playTone(ctx, now, 0.18, base, base * 1.03, "sine", 0.1);
      playTone(ctx, now, 0.13, base * 2, base * 2.02, "sine", 0.03);
    } else if (kind === "levelUp") {
      // Bright Minecraft advancement / level-up celesta arpeggio
      const notes = [587.33, 739.99, 880.0, 1174.66];
      notes.forEach((freq, i) => {
        const t = now + i * 0.06;
        playTone(ctx, t, 0.26, freq, freq, "sine", 0.08);
        playTone(ctx, t, 0.2, freq * 2, freq * 2, "triangle", 0.025);
      });
    } else if (kind === "error") {
      // Deep hollow hurt/impact thud
      playNoiseBurst(ctx, now, 0.08, 420, 0.9, 0.19, "lowpass");
      playTone(ctx, now, 0.11, 165, 52, "triangle", 0.18);
      playTone(ctx, now + 0.015, 0.065, 110, 48, "sine", 0.1);
    }
  } catch {
    // Ignore audio context errors on restricted browsers
  }
}
