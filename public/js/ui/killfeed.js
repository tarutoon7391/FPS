// キルログ: 新しい順に5行。数秒で消える。
import { TEAM } from '../../../shared/constants.js';
import { state, bus } from '../state.js';
import { $, clear, el } from './dom.js';
import { nameOf, teamOf } from './names.js';

// 見た目だけの数値
const MAX_LINES = 5;
const SHOW_MS = 6000;
const FADE_MS = 700;

let listEl = null;
let items = [];   // 新しい順。{ node, until }

function teamClass(slot) {
  const t = teamOf(slot);
  return t === TEAM.A ? 'name team-a' : t === TEAM.B ? 'name team-b' : 'name';
}

function onKill(e) {
  if (!e || !listEl || state.screen !== 'game') return;
  const me = state.you ? state.you.slot : -1;
  const li = el('li', (e.by === me || e.to === me) ? 'mine' : '');
  li.appendChild(el('span', teamClass(e.by), nameOf(e.by)));
  if (e.head) li.appendChild(el('span', 'hs', 'HS'));
  li.appendChild(el('span', 'arrow', '▶'));
  li.appendChild(el('span', teamClass(e.to), nameOf(e.to)));
  listEl.insertBefore(li, listEl.firstChild);
  items.unshift({ node: li, until: performance.now() + SHOW_MS });
  while (items.length > MAX_LINES) {
    const old = items.pop();
    if (old.node.parentNode) old.node.parentNode.removeChild(old.node);
  }
}

export function reset() {
  items = [];
  clear(listEl);
}

export function init() {
  listEl = $('killfeed');
  bus.on('kill', onKill);
}

export function update() {
  if (!items.length) return;
  const now = performance.now();
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (now > it.until) {
      if (it.node.parentNode) it.node.parentNode.removeChild(it.node);
      items.splice(i, 1);
    } else if (now > it.until - FADE_MS && !it.node.classList.contains('old')) {
      it.node.classList.add('old');
    }
  }
}
