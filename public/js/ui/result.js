// 結果: 勝ち負け、スコア、一人ひとりのキルとデス。
import cfg from '../../../shared/config.js';
import { TEAM } from '../../../shared/constants.js';
import { state } from '../state.js';
import { $, setText, setClass, clear, el } from './dom.js';

let titleEl, scoreA, scoreB, listA, listB, noteEl;
let shownResult = null;
let shownAt = 0;

function fillTable(tbody, stats, team, mySlot) {
  clear(tbody);
  if (!tbody) return;
  const rows = stats.filter((s) => s && s.team === team)
    .sort((x, y) => (y.kills - x.kills) || (x.deaths - y.deaths) || (x.slot - y.slot));
  if (!rows.length) {
    const tr = el('tr');
    tr.appendChild(el('td', '', '—')); tr.appendChild(el('td', '', '')); tr.appendChild(el('td', '', ''));
    tbody.appendChild(tr);
    return;
  }
  for (const s of rows) {
    const tr = el('tr', s.slot === mySlot ? 'me' : '');
    tr.appendChild(el('td', '', s.name));
    tr.appendChild(el('td', '', s.kills | 0));
    tr.appendChild(el('td', '', s.deaths | 0));
    tbody.appendChild(tr);
  }
}

function render(result) {
  const you = state.you;
  const myTeam = you ? you.team : null;
  let text, cls;
  if (result.winner === 'draw') { text = '引き分け'; cls = 'draw'; }
  else if (myTeam && result.winner === myTeam) { text = '勝ち'; cls = 'win'; }
  else if (myTeam) { text = '負け'; cls = 'lose'; }
  else { text = `チーム ${result.winner} の勝ち`; cls = 'draw'; }
  setText(titleEl, text);
  for (const c of ['win', 'lose', 'draw']) setClass(titleEl, c, c === cls);

  const score = Array.isArray(result.score) ? result.score : [0, 0];
  setText(scoreA, score[0] | 0);
  setText(scoreB, score[1] | 0);
  const stats = Array.isArray(result.stats) ? result.stats : [];
  const mySlot = you ? you.slot : -1;
  fillTable(listA, stats, TEAM.A, mySlot);
  fillTable(listB, stats, TEAM.B, mySlot);
}

export function init() {
  titleEl = $('result-title');
  scoreA = $('result-score-a'); scoreB = $('result-score-b');
  listA = $('result-list-a'); listB = $('result-list-b');
  noteEl = $('result-note');
}

export function update() {
  const result = state.result;
  if (!result) return;
  if (result !== shownResult) { shownResult = result; shownAt = performance.now(); render(result); }
  const left = Math.ceil(cfg.room.resultSec - (performance.now() - shownAt) / 1000);
  setText(noteEl, left > 0 ? `あと ${left} 秒でロビーに戻る` : 'まもなくロビーに戻る');
}
