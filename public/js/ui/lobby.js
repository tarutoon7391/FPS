// ロビー: ルームコード、チームごとの名前、チーム変更、開始、抜ける。
import cfg from '../../../shared/config.js';
import { TEAM, PHASE } from '../../../shared/constants.js';
import { state, actions } from '../state.js';
import { $, setText, setHidden, setDisabled, clear, el } from './dom.js';
import { actionErrorText } from './messages.js';
import * as toast from './toast.js';

let codeEl, copyBtn, listA, listB, countA, countB, noteEl, teamBtn, startBtn, leaveBtn;
let lastSig = '';
let busy = false;

async function run(fn) {
  if (busy) return;
  busy = true;
  try {
    const res = await fn();
    if (!res || !res.ok) toast.show(actionErrorText(res && res.code), true);
  } catch (e) {
    console.error(e);
    toast.show('うまくいかなかった。もう一度試して', true);
  } finally {
    busy = false;
  }
}

function membersOf(room, team) {
  const members = Array.isArray(room.members) ? room.members : [];
  return members.filter((m) => m && m.team === team);
}

async function copyInvite() {
  const room = state.room;
  if (!room) return;
  const url = `${location.origin}/?room=${room.code}`;
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(url); ok = true; }
  } catch { ok = false; }
  if (!ok) {
    // 古いやり方でもう一度
    try {
      const ta = document.createElement('textarea');
      ta.value = url; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    } catch { ok = false; }
  }
  toast.show(ok ? '招待リンクをコピーした' : `コピーできなかった。コード ${room.code} を伝えて`, !ok);
}

function renderList(listEl, countEl, list, room, you) {
  clear(listEl);
  setText(countEl, `${list.length} / ${cfg.room.teamMax}`);
  if (!listEl) return;
  if (!list.length) { listEl.appendChild(el('li', 'empty', 'まだ誰もいない')); return; }
  for (const m of list) {
    const li = el('li', you && m.id === you.id ? 'me' : '');
    li.appendChild(el('span', 'name', m.name));
    if (you && m.id === you.id) li.appendChild(el('span', 'badge', '自分'));
    if (m.id === room.hostId) li.appendChild(el('span', 'badge host', 'ホスト'));
    listEl.appendChild(li);
  }
}

function render(room, you) {
  setText(codeEl, room.code);
  const a = membersOf(room, TEAM.A), b = membersOf(room, TEAM.B);
  renderList(listA, countA, a, room, you);
  renderList(listB, countB, b, room, you);

  const isHost = !!you && room.hostId === you.id;
  const inLobby = room.phase === PHASE.LOBBY;
  const myTeam = you ? you.team : null;
  const otherCount = myTeam === TEAM.A ? b.length : a.length;

  setHidden(startBtn, !isHost);
  let note;
  if (room.phase === PHASE.PLAYING) note = '試合中。まもなく出撃する';
  else if (room.phase === PHASE.RESULT) note = '結果を表示している。まもなく次の試合を始められる';
  else if (isHost) note = '人がそろったら「開始」を押す（1人でも始められる）';
  else note = 'ホストの開始を待っている';
  setText(noteEl, note);

  if (teamBtn) {
    setText(teamBtn, myTeam === TEAM.A ? 'チーム B に変える' : myTeam === TEAM.B ? 'チーム A に変える' : 'チームを変える');
    teamBtn.dataset.canSwitch = (inLobby && !!myTeam && otherCount < cfg.room.teamMax) ? '1' : '';
  }
  if (startBtn) startBtn.dataset.canStart = (isHost && inLobby) ? '1' : '';
}

export function init() {
  codeEl = $('lobby-code'); copyBtn = $('lobby-copy');
  listA = $('lobby-list-a'); listB = $('lobby-list-b');
  countA = $('lobby-count-a'); countB = $('lobby-count-b');
  noteEl = $('lobby-note');
  teamBtn = $('lobby-team'); startBtn = $('lobby-start'); leaveBtn = $('lobby-leave');

  if (copyBtn) copyBtn.addEventListener('click', copyInvite);
  if (teamBtn) teamBtn.addEventListener('click', () => {
    const you = state.you;
    if (!you) return;
    run(() => actions.setTeam(you.team === TEAM.A ? TEAM.B : TEAM.A));
  });
  if (startBtn) startBtn.addEventListener('click', () => run(() => actions.startMatch()));
  if (leaveBtn) leaveBtn.addEventListener('click', () => run(() => actions.leaveRoom()));
}

export function update() {
  const room = state.room, you = state.you;
  if (!room) return;
  // 中身が変わったときだけ作り直す
  const members = Array.isArray(room.members) ? room.members : [];
  const sig = [room.code, room.phase, room.hostId, you ? you.id : '', you ? you.team : '',
    members.map((m) => (m ? `${m.id}:${m.slot}:${m.team}:${m.name}` : '')).join('|')].join('#');
  if (sig !== lastSig) { lastSig = sig; render(room, you); }
  setDisabled(teamBtn, busy || !(teamBtn && teamBtn.dataset.canSwitch));
  setDisabled(startBtn, busy || !(startBtn && startBtn.dataset.canStart));
  setDisabled(leaveBtn, busy);
}
