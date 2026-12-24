// マウスとキーの入力（docs/02_仕様書.md §6.4）。
// net が 1/60 秒ごとに input.sample() を呼ぶ。向きの取り決めは「yaw 0 で -z を向く」。
import cfg from '../../../shared/config.js';
import { BTN, SEV } from '../../../shared/constants.js';
import { state, bus, loadSettings } from '../state.js';

// ---- 見た目・手触りだけの数値
const SENS_RAD_PER_PX = 0.0022;          // 感度 1.0 のとき、マウス1ピクセルで回る角度
const ADS_SENS_MUL = 0.7;                // ADS 中は少し鈍くする
const KEY_YAW_SPEED = 2.2;               // 矢印キーの左右（rad/秒）
const KEY_PITCH_SPEED = 1.6;             // 矢印キーの上下（rad/秒）
const DEG = Math.PI / 180;
const RECOIL_UP = 0.45 * DEG;            // 1発で上へ跳ねる角度
const RECOIL_SIDE = 0.16 * DEG;          // 1発で左右にぶれる幅
const RECOIL_ADS_MUL = 0.6;              // ADS 中の跳ね上がり
const RECOIL_RECOVER = 3.5;              // 跳ね上がりが戻る速さ（1/秒）
const RECOIL_MAX = 4 * DEG;              // 積もる上限
const MOUSE_SPIKE_PX = 600;              // これより大きい1回の動きは、ブラウザの誤動作として捨てる

const hasDom = typeof document !== 'undefined';
// ?nolock: ポインターロック無しでも「ロック中」と同じ扱い（自動操作のブラウザで確かめる用）
const NOLOCK = typeof location !== 'undefined' && /[?&]nolock\b/.test(location.search);

let canvas = null;
let inited = false;
let active = false;        // ゲーム画面かどうか
let locked = false;        // 本当にポインターロックできているか
let sens = 1.0;
let yaw = 0, pitch = 0;    // 自分で向けた向き
let recYaw = 0, recPitch = 0;   // リコイルのぶん（少しずつ戻る）
const keys = Object.create(null);
let mouseFire = false, mouseAds = false;
let jumpLatch = false, fireLatch = false;   // 短い押しを取りこぼさないための印

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const isLocked = () => active && (NOLOCK || locked);

function clearButtons() {
  for (const k of Object.keys(keys)) delete keys[k];
  mouseFire = false; mouseAds = false; jumpLatch = false; fireLatch = false;
}
function emitLock() { bus.emit('pointerlock', { locked: isLocked() }); }

function requestLock() {
  if (!active || NOLOCK || !canvas) return;
  if (document.pointerLockElement === canvas) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch { /* ロックできない環境では何もしない */ }
}

function isTyping(e) {
  const t = e.target;
  if (!t || !t.tagName) return false;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable === true;
}

function onKeyDown(e) {
  if (isTyping(e)) return;
  if (!isLocked()) return;
  if (e.code === 'Space' && !e.repeat) jumpLatch = true;
  if (e.code === 'KeyF' && !e.repeat) fireLatch = true;
  keys[e.code] = true;
  // ページが動いたり、フォーカスが移ったりしないようにする
  if (e.code === 'Space' || e.code === 'Tab' || e.code.startsWith('Arrow')) e.preventDefault();
}
function onKeyUp(e) { delete keys[e.code]; }

function onMouseDown(e) {
  if (!isLocked()) return;
  if (e.button === 0) { mouseFire = true; fireLatch = true; }
  else if (e.button === 2) mouseAds = true;
}
function onMouseUp(e) {
  if (e.button === 0) mouseFire = false;
  else if (e.button === 2) mouseAds = false;
}
function onMouseMove(e) {
  if (!active || document.pointerLockElement !== canvas) return;
  const dx = e.movementX || 0, dy = e.movementY || 0;
  if (Math.abs(dx) > MOUSE_SPIKE_PX || Math.abs(dy) > MOUSE_SPIKE_PX) return;
  const k = SENS_RAD_PER_PX * sens * (mouseAds ? ADS_SENS_MUL : 1);
  yaw -= dx * k;
  pitch = clamp(pitch - dy * k, -cfg.player.pitchLimit, cfg.player.pitchLimit);
}
function onLockChange() {
  locked = document.pointerLockElement === canvas;
  if (!locked) clearButtons();
  emitLock();
}

/** view/index.js の init() から呼ぶ */
export function initInput() {
  if (inited || !hasDom) return;
  inited = true;
  canvas = document.getElementById('view');
  sens = loadSettings().sens;

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  document.addEventListener('mousedown', onMouseDown);
  document.addEventListener('mouseup', onMouseUp);
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('pointerlockchange', onLockChange);
  document.addEventListener('pointerlockerror', () => { locked = false; emitLock(); });
  document.addEventListener('contextmenu', (e) => { if (active) e.preventDefault(); });
  window.addEventListener('blur', clearButtons);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearButtons(); });
  if (canvas) canvas.addEventListener('click', requestLock);

  bus.on('resume', requestLock);
  bus.on('settings', (s) => { if (s && Number.isFinite(s.sens) && s.sens > 0) sens = s.sens; });
  bus.on('spawn', (e) => {
    if (!e || !state.you || e.slot !== state.you.slot) return;
    yaw = e.yaw; pitch = 0; recYaw = 0; recPitch = 0;
  });
  bus.on('sim', (e) => {
    if (!e || e.k !== SEV.FIRE) return;
    const mul = mouseAds ? RECOIL_ADS_MUL : 1;
    recPitch = Math.min(RECOIL_MAX, recPitch + RECOIL_UP * mul);
    recYaw = clamp(recYaw + (Math.random() * 2 - 1) * RECOIL_SIDE * mul, -RECOIL_MAX, RECOIL_MAX);
  });
}

export const input = {
  /** → { mx, mz, yaw, pitch, buttons }。ロックされていない間は移動 0・ボタン 0（向きはそのまま） */
  sample() {
    let mx = 0, mz = 0, buttons = 0;
    if (isLocked()) {
      if (keys.KeyW) mz += 1;
      if (keys.KeyS) mz -= 1;
      if (keys.KeyD) mx += 1;
      if (keys.KeyA) mx -= 1;
      if (jumpLatch) buttons |= BTN.JUMP;
      if (keys.ShiftLeft || keys.ShiftRight) buttons |= BTN.SPRINT;
      if (mouseFire || keys.KeyF || fireLatch) buttons |= BTN.FIRE;
      if (mouseAds) buttons |= BTN.ADS;
      if (keys.KeyR) buttons |= BTN.RELOAD;
      if (keys.KeyC) buttons |= BTN.CROUCH;   // Ctrl は使わない（Ctrl+W でタブが閉じてしまうため）
    }
    jumpLatch = false; fireLatch = false;
    return {
      mx, mz,
      yaw: yaw + recYaw,
      pitch: clamp(pitch + recPitch, -cfg.player.pitchLimit, cfg.player.pitchLimit),
      buttons,
    };
  },

  /** ゲーム画面のときだけマウスを捕まえる */
  setActive(on) {
    on = !!on;
    if (!inited) initInput();
    if (on === active) return;
    active = on;
    if (!on) {
      clearButtons();
      recYaw = 0; recPitch = 0;
      if (hasDom && canvas && document.pointerLockElement === canvas) {
        try { document.exitPointerLock(); } catch { /* 何もしない */ }
      }
    }
    emitLock();
  },

  // ---- ここから下は view の中だけで使う
  /** 毎フレーム: 矢印キーで向きを変える、リコイルを戻す */
  update(dt) {
    if (isLocked()) {
      if (keys.ArrowLeft) yaw += KEY_YAW_SPEED * dt;
      if (keys.ArrowRight) yaw -= KEY_YAW_SPEED * dt;
      if (keys.ArrowUp) pitch += KEY_PITCH_SPEED * dt;
      if (keys.ArrowDown) pitch -= KEY_PITCH_SPEED * dt;
      pitch = clamp(pitch, -cfg.player.pitchLimit, cfg.player.pitchLimit);
    }
    const k = Math.exp(-RECOIL_RECOVER * dt);
    recYaw *= k; recPitch *= k;
    // 回りつづけても数が大きくならないようにする
    if (yaw > Math.PI) yaw -= 2 * Math.PI; else if (yaw < -Math.PI) yaw += 2 * Math.PI;
  },
  /** 今の向き（リコイルこみ）。カメラはこれを使う */
  yaw() { return yaw + recYaw; },
  pitch() { return clamp(pitch + recPitch, -cfg.player.pitchLimit, cfg.player.pitchLimit); },
  isLocked,
};
