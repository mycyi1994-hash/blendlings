// Tiny synthesized sound effects (Web Audio, no asset files).
let ctx: AudioContext | null = null;
let muted = (() => {
  try {
    return localStorage.getItem("blendlings:muted") === "1";
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem("blendlings:muted", m ? "1" : "0");
  } catch {
    /* ignore */
  }
}

function ac() {
  if (muted) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.15, at = 0, slideTo?: number) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

function noise(dur: number, cutoff: number, gain = 0.25, at = 0) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + at;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 2;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = cutoff;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0);
}

/** A hider's squeak, placed in space: pan -1 (left) to 1 (right), quieter with distance, muffled from behind. */
function squeak(pan: number, gain: number, behind: boolean, at = 0) {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + at;
  const p = a.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  const f = a.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = behind ? 1400 : 9000;
  p.connect(f).connect(a.destination);
  [0, 0.11].forEach((dt, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(i ? 1500 : 1900, t0 + dt);
    o.frequency.exponentialRampToValueAtTime(i ? 2300 : 2600, t0 + dt + 0.09);
    g.gain.setValueAtTime(0.0001, t0 + dt);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + dt + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.1);
    o.connect(g).connect(p);
    o.start(t0 + dt);
    o.stop(t0 + dt + 0.12);
  });
}

export const sfx = {
  squeak,
  click: () => tone(660, 0.06, "triangle", 0.08),
  mark: () => (tone(520, 0.07, "square", 0.05), tone(780, 0.08, "triangle", 0.06, 0.05)),
  unmark: () => tone(380, 0.08, "triangle", 0.06),
  paint: () => noise(0.12, 2400, 0.08),
  lock: () => [523, 659, 784].forEach((f, i) => tone(f, 0.22, "sine", 0.1, i * 0.07)),
  fire: () => (noise(0.25, 900, 0.18), tone(300, 0.25, "sawtooth", 0.04, 0, 120)),
  splat: (at = 0) => (noise(0.18, 700, 0.35, at), tone(140, 0.15, "sine", 0.12, at, 60)),
  catch: (at = 0) => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.3, "triangle", 0.12, at + i * 0.09)),
  rustle: (at = 0) => [1200, 1500, 1350].forEach((f, i) => tone(f, 0.1, "sine", 0.05, at + i * 0.05)),
  miss: () => tone(220, 0.35, "sine", 0.1, 0, 140),
  tick: () => tone(1000, 0.04, "square", 0.04),
  caught: () => [392, 330, 262].forEach((f, i) => tone(f, 0.3, "sawtooth", 0.06, i * 0.12)),
  escape: () => [392, 523, 659].forEach((f, i) => tone(f, 0.18, "triangle", 0.09, i * 0.06)),
};
