// 画面の上に数秒出る短い知らせ。
import { $, setText, setHidden, setClass } from './dom.js';

const SHOW_MS = 3500;
let box = null, until = 0;

export function init() { box = $('toast'); }

/** 知らせを出す。isError なら赤い枠 */
export function show(text, isError = false) {
  if (!box) return;
  setText(box, text);
  setClass(box, 'error', !!isError);
  setHidden(box, false);
  until = performance.now() + SHOW_MS;
}

export function update() {
  if (until && performance.now() > until) { until = 0; setHidden(box, true); }
}
