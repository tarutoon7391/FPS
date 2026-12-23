// DOM の小さな道具。値が変わったときだけ書きかえる（毎フレーム呼んでも軽い）。

/** id で要素を取る。無ければ警告して null（呼ぶ側は null でも落ちない書き方にする） */
export function $(id) {
  const el = document.getElementById(id);
  if (!el) console.warn(`ui: #${id} が見つからない`);
  return el;
}

const lastText = new WeakMap();
export function setText(el, value) {
  if (!el) return;
  const v = String(value);
  if (lastText.get(el) === v) return;
  lastText.set(el, v);
  el.textContent = v;
}

export function setHidden(el, hidden) {
  if (el && el.hidden !== hidden) el.hidden = hidden;
}

export function setClass(el, cls, on) {
  if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
}

const lastStyle = new WeakMap();
export function setStyle(el, prop, value) {
  if (!el) return;
  let m = lastStyle.get(el);
  if (!m) { m = {}; lastStyle.set(el, m); }
  if (m[prop] === value) return;
  m[prop] = value;
  el.style[prop] = value;
}

export function setDisabled(el, disabled) {
  if (el && el.disabled !== disabled) el.disabled = disabled;
}

/** 子を全部消す */
export function clear(el) {
  if (!el) return;
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** 要素を作る。文字は textContent で入れる（名前に記号が入っていても安全） */
export function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined && text !== null) e.textContent = String(text);
  return e;
}

/** localStorage は使えない環境があるので、失敗しても落とさない */
export function storeGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
export function storeSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* 覚えられないだけ */ }
}
