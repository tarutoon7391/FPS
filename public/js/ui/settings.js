// 一時停止と設定。ゲーム画面でマウスを捕まえていない間（最初も含む）に重ねて出す。
// Esc でロックが外れる（ブラウザの動き）ので、これが設定画面を兼ねる。
import { state, bus, actions, SETTINGS_KEY, loadSettings } from '../state.js';
import { $, setText, setHidden, storeSet } from './dom.js';
import { actionErrorText } from './messages.js';
import * as toast from './toast.js';

// 動作確認用: ?nolock をつけると、マウスを捕まえなくても操作できる扱いにする（Esc で出し入れ）
let NOLOCK = false;
try { NOLOCK = new URLSearchParams(location.search).has('nolock'); } catch { NOLOCK = false; }

let box, titleEl, resumeBtn, leaveBtn, sensIn, volIn, sensVal, volVal;
let locked = false;        // view からの 'pointerlock' で変わる
let everLocked = false;    // この試合で一度でも捕まえたか
let settings = loadSettings();
let leaving = false;

function showValues() {
  setText(sensVal, settings.sens.toFixed(2));
  setText(volVal, `${Math.round(settings.vol * 100)}%`);
}

function onSlider() {
  const sens = Number(sensIn ? sensIn.value : settings.sens);
  const vol = Number(volIn ? volIn.value : settings.vol);
  settings = {
    sens: Number.isFinite(sens) ? Math.min(3, Math.max(0.2, sens)) : settings.sens,
    vol: Number.isFinite(vol) ? Math.min(1, Math.max(0, vol)) : settings.vol,
  };
  storeSet(SETTINGS_KEY, JSON.stringify(settings));
  showValues();
  bus.emit('settings', { sens: settings.sens, vol: settings.vol });
}

function resume() {
  if (NOLOCK) { locked = true; everLocked = true; return; }
  bus.emit('resume');   // クリックの中で出す（view がマウスを捕まえ直す）
}

async function leave() {
  if (leaving) return;
  leaving = true;
  try {
    const res = await actions.leaveRoom();
    if (!res || !res.ok) toast.show(actionErrorText(res && res.code), true);
  } catch (e) {
    console.error(e);
  } finally {
    leaving = false;
  }
}

/** ゲーム画面に入るたびに呼ぶ */
export function onEnterGame() {
  everLocked = false;
  if (NOLOCK) { locked = true; everLocked = true; }
}

export function init() {
  box = $('pause'); titleEl = $('pause-title');
  resumeBtn = $('pause-resume'); leaveBtn = $('pause-leave');
  sensIn = $('set-sens'); volIn = $('set-vol');
  sensVal = $('set-sens-val'); volVal = $('set-vol-val');

  if (sensIn) { sensIn.value = String(settings.sens); sensIn.addEventListener('input', onSlider); }
  if (volIn) { volIn.value = String(settings.vol); volIn.addEventListener('input', onSlider); }
  showValues();

  if (resumeBtn) resumeBtn.addEventListener('click', resume);
  if (leaveBtn) leaveBtn.addEventListener('click', leave);
  // パネルの外（暗い所）をクリックしても再開
  if (box) box.addEventListener('click', (e) => { if (e.target === box) resume(); });

  bus.on('pointerlock', (e) => {
    locked = !!(e && e.locked);
    if (locked) everLocked = true;
  });
  if (NOLOCK) {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.screen === 'game') locked = !locked;
    });
  }
}

export function update() {
  const show = state.screen === 'game' && !locked;
  setHidden(box, !show);
  if (!show) return;
  setText(titleEl, everLocked ? '一時停止 / 設定' : '準備ができたらクリック');
  setText(resumeBtn, everLocked ? 'クリックで再開' : 'クリックで開始');
}
