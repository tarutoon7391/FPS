// 起動口。1フレームの順番は docs/02_仕様書.md §6.5。
import * as net from './net/index.js';
import * as view from './view/index.js';
import * as ui from './ui/index.js';
import { state } from './state.js';
import { gfx } from './view/scene.js';
import { initDebug } from './debug.js';

const debugUpdate = initDebug({ state, gfx });   // ?debug のときだけ動く

view.init();
ui.init();
net.init();

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.25) dt = 0.25;   // タブを隠していた間のぶんは追いかけない
  net.update(dt);    // 入力 → 予測 → 送信、補間、state を更新
  view.render(dt);   // state を読んで描く
  ui.update(dt);     // state を読んで HUD を更新
  debugUpdate();
}
requestAnimationFrame(frame);
