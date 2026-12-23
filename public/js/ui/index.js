// 画面（タイトル・ロビー・試合中の表示・結果・設定）の入口。
// main.js が init() を1回、update(dt) を毎フレーム呼ぶ。state を読むだけで、書きかえない。
import { state, bus } from '../state.js';
import { $, setHidden } from './dom.js';
import { serverErrorText } from './messages.js';
import * as names from './names.js';
import * as toast from './toast.js';
import * as title from './title.js';
import * as lobby from './lobby.js';
import * as hud from './hud.js';
import * as killfeed from './killfeed.js';
import * as result from './result.js';
import * as settings from './settings.js';

let els = {};
let shown = null;

function show(screen) {
  if (screen === shown) return;
  const prev = shown;
  shown = screen;
  setHidden(els.title, screen !== 'title');
  setHidden(els.lobby, screen !== 'lobby');
  setHidden(els.hud, screen !== 'game');
  setHidden(els.result, screen !== 'result');
  if (screen === 'game' && prev !== 'game') {
    hud.reset();
    killfeed.reset();
    settings.onEnterGame();
  }
  // 入力欄にカーソルが残っていると、試合中のキーが文字として入るので外す
  if (screen === 'game' && document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

export function init() {
  els = {
    title: $('screen-title'), lobby: $('screen-lobby'), hud: $('hud'), result: $('screen-result'),
  };
  toast.init();
  title.init();
  lobby.init();
  hud.init();
  killfeed.init();
  result.init();
  settings.init();

  bus.on('screen', (e) => show(e && e.screen ? e.screen : state.screen));
  bus.on('error', (e) => toast.show(serverErrorText(e && e.code, e && e.msg), true));
  show(state.screen);
}

export function update(dt) {
  // 'screen' の知らせを取りこぼしても、ここで合わせる
  if (shown !== state.screen) show(state.screen);
  names.sync();
  switch (shown) {
    case 'title': title.update(dt); break;
    case 'lobby': lobby.update(dt); break;
    case 'game': hud.update(dt); killfeed.update(dt); break;
    case 'result': result.update(dt); break;
    default: break;
  }
  settings.update(dt);
  toast.update(dt);
}
