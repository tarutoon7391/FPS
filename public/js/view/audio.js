// 効果音。音のファイルは使わず、Web Audio でその場で作る。
import { bus, loadSettings } from '../state.js';

// ---- 見た目（聞こえ方）だけの数値
const MASTER_MUL = 0.9;
const FAR_SHOT_MIN_GAP = 0.035;        // ほかの人の銃声を重ねすぎない（秒）
const FAR_REF_DIST = 10;               // この距離で音量が半分になる

let ctx = null, master = null, noiseBuf = null;
let vol = 0.6;
let lastFar = 0;

function ensure() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return true;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  try { ctx = new AC(); } catch { ctx = null; return false; }
  master = ctx.createGain();
  master.gain.value = vol * MASTER_MUL;
  master.connect(ctx.destination);
  // 1秒ぶんの白色雑音
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}
const ready = () => !!ctx && ctx.state === 'running';

/** 雑音をフィルターに通して鳴らす */
function noise(dur, type, freq, q, gain, delay = 0) {
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, gain), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.02);
}
/** 音程のある音。f1 があれば f0 → f1 へ動かす */
function tone(dur, wave, f0, f1, gain, delay = 0) {
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = wave;
  o.frequency.setValueAtTime(f0, t);
  if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, gain), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  /** 自分の銃声 */
  shot() {
    if (!ready()) return;
    noise(0.11, 'bandpass', 1500, 0.7, 0.55);
    noise(0.2, 'lowpass', 520, 0.5, 0.35);
    tone(0.09, 'triangle', 190, 60, 0.5);
  },
  /** ほかの人の銃声（距離で小さく、こもらせる） */
  shotFar(dist) {
    if (!ready()) return;
    const now = ctx.currentTime;
    if (now - lastFar < FAR_SHOT_MIN_GAP) return;
    lastFar = now;
    const g = 1 / (1 + dist / FAR_REF_DIST);
    noise(0.12, 'bandpass', 1100 - Math.min(600, dist * 8), 0.7, 0.42 * g);
    noise(0.22, 'lowpass', 420, 0.5, 0.3 * g);
  },
  reloadStart() {
    if (!ready()) return;
    noise(0.04, 'bandpass', 2600, 3, 0.25, 0.25);     // マガジンを抜く
    tone(0.05, 'square', 300, 180, 0.06, 0.25);
    noise(0.05, 'bandpass', 1900, 3, 0.3, 1.15);      // 差す
    tone(0.05, 'square', 220, 320, 0.07, 1.15);
  },
  reloadEnd() {
    if (!ready()) return;
    noise(0.035, 'bandpass', 3200, 4, 0.3);           // ボルトを引く
    noise(0.045, 'bandpass', 2400, 4, 0.3, 0.07);
  },
  jump() {
    if (!ready()) return;
    noise(0.07, 'lowpass', 500, 0.5, 0.1);
  },
  land(speed) {
    if (!ready()) return;
    const k = Math.min(1, Math.max(0, (speed - 4) / 9));
    if (k <= 0) return;
    tone(0.12, 'sine', 110, 50, 0.3 * k + 0.08);
    noise(0.08, 'lowpass', 380, 0.5, 0.2 * k);
  },
  step() {
    if (!ready()) return;
    noise(0.05, 'lowpass', 330, 0.6, 0.07);
  },
  /** 当てた */
  hitGive(head) {
    if (!ready()) return;
    if (head) { tone(0.09, 'triangle', 1900, 1500, 0.28); tone(0.12, 'sine', 2850, 2850, 0.14, 0.01); }
    else tone(0.06, 'triangle', 1150, 900, 0.24);
  },
  /** 撃たれた */
  hitTake() {
    if (!ready()) return;
    tone(0.14, 'sine', 150, 70, 0.5);
    noise(0.07, 'lowpass', 700, 0.5, 0.3);
  },
  /** 倒した */
  kill() {
    if (!ready()) return;
    tone(0.1, 'triangle', 660, 660, 0.22, 0.03);
    tone(0.2, 'triangle', 990, 990, 0.22, 0.12);
  },
  /** 倒された */
  death() {
    if (!ready()) return;
    tone(0.5, 'sawtooth', 300, 60, 0.2);
    noise(0.3, 'lowpass', 500, 0.5, 0.25);
  },
};

export function initAudio() {
  vol = loadSettings().vol;
  // AudioContext は、最初の操作のときに作る／再開する（ブラウザの決まり）
  const unlock = () => { ensure(); };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  bus.on('settings', (s) => {
    if (!s || !Number.isFinite(s.vol)) return;
    vol = Math.min(1, Math.max(0, s.vol));
    if (master) master.gain.value = vol * MASTER_MUL;
  });
}
