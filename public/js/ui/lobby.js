// ロビー: ルームコード、チームごとの名前、チーム変更、開始、抜ける。
import cfg from '../../../shared/config.js';
import { TEAM, PHASE, LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE, LOOK_STAGE_DEFAULT } from '../../../shared/constants.js';
import { state, actions } from '../state.js';
import { $, setText, setHidden, setDisabled, clear, el } from './dom.js';
import { actionErrorText } from './messages.js';
import * as toast from './toast.js';

let codeEl, copyBtn, listA, listB, countA, countB, noteEl, teamBtn, startBtn, leaveBtn, sizeSel, botsChk, configNote, bodySel, gunSel, stageSel;
// 見た目の選択肢に出す名前
const BODY_LABELS = { [LOOK_BODY.FIELD]: '迷彩の戦闘服', [LOOK_BODY.BLACK]: '黒い特殊部隊', [LOOK_BODY.TEAM]: 'チーム色の戦闘服' };
const STAGE_LABELS = { [LOOK_STAGE.YARD]: '港のコンテナ置き場', [LOOK_STAGE.DESERT]: '砂漠の町', [LOOK_STAGE.CITY]: '街の路地' };
const GUN_LABELS = { [LOOK_GUN.CARBINE]: '黒いカービン', [LOOK_GUN.TAN]: '砂色のカービン＋ドットサイト', [LOOK_GUN.WOOD]: '木と鉄のライフル' };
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

/** その部屋の1チームの人数（古い形の RoomState なら設定の上限） */
function teamSizeOf(room) {
  const n = Number(room.teamSize);
  return Number.isInteger(n) && n >= 1 && n <= cfg.room.teamMax ? n : cfg.room.teamMax;
}

function renderList(listEl, countEl, list, room, you) {
  clear(listEl);
  const size = teamSizeOf(room);
  setText(countEl, `${list.length} / ${size}`);
  if (!listEl) return;
  // ロビーでは CPU はまだ居ない。開始したら入るぶんを、先に見せておく
  const botsToCome = room.fillBots && room.phase === PHASE.LOBBY ? Math.max(0, size - list.length) : 0;
  if (!list.length && !botsToCome) { listEl.appendChild(el('li', 'empty', 'まだ誰もいない')); return; }
  for (const m of list) {
    const li = el('li', you && m.id === you.id ? 'me' : '');
    li.appendChild(el('span', 'name', m.name));
    if (m.bot) li.appendChild(el('span', 'badge cpu', 'CPU'));
    if (you && m.id === you.id) li.appendChild(el('span', 'badge', '自分'));
    if (m.id === room.hostId) li.appendChild(el('span', 'badge host', 'ホスト'));
    listEl.appendChild(li);
  }
  if (botsToCome) listEl.appendChild(el('li', 'empty', `＋ CPU ${botsToCome} 体（開始で入る）`));
}

function render(room, you) {
  setText(codeEl, room.code);
  const a = membersOf(room, TEAM.A), b = membersOf(room, TEAM.B);
  renderList(listA, countA, a, room, you);
  renderList(listB, countB, b, room, you);

  const isHost = !!you && room.hostId === you.id;
  const inLobby = room.phase === PHASE.LOBBY;
  const myTeam = you ? you.team : null;
  const otherCount = (myTeam === TEAM.A ? b : a).filter((m) => !m.bot).length;
  const size = teamSizeOf(room);

  // 部屋の設定（変えられるのはホストだけ、ロビーの間だけ）
  if (sizeSel) { sizeSel.value = String(size); sizeSel.dataset.canEdit = (isHost && inLobby) ? '1' : ''; }
  if (botsChk) { botsChk.checked = !!room.fillBots; botsChk.dataset.canEdit = (isHost && inLobby) ? '1' : ''; }
  if (stageSel) { stageSel.value = STAGE_LABELS[room.stage] ? room.stage : LOOK_STAGE_DEFAULT; stageSel.dataset.canEdit = (isHost && inLobby) ? '1' : ''; }
  setText(configNote, isHost ? '' : '（ホストが決める）');

  setHidden(startBtn, !isHost);
  let note;
  if (room.phase === PHASE.PLAYING) note = '試合中。まもなく出撃する';
  else if (room.phase === PHASE.RESULT) note = '結果を表示している。まもなく次の試合を始められる';
  else if (isHost) note = room.fillBots ? '「開始」を押すと、空きに CPU が入って始まる' : '人がそろったら「開始」を押す（1人でも始められる）';
  else note = 'ホストの開始を待っている';
  setText(noteEl, note);

  if (teamBtn) {
    setText(teamBtn, myTeam === TEAM.A ? 'チーム B に変える' : myTeam === TEAM.B ? 'チーム A に変える' : 'チームを変える');
    teamBtn.dataset.canSwitch = (inLobby && !!myTeam && otherCount < size) ? '1' : '';
  }
  if (startBtn) startBtn.dataset.canStart = (isHost && inLobby) ? '1' : '';

  // 自分の見た目（変えられるのはロビーの間だけ）
  const mine = you && Array.isArray(room.members) ? room.members.find((m) => m && m.id === you.id) : null;
  if (bodySel) { bodySel.value = (mine && BODY_LABELS[mine.body]) ? mine.body : LOOK_DEFAULT.body; bodySel.dataset.canEdit = (inLobby && mine) ? '1' : ''; }
  if (gunSel) { gunSel.value = (mine && GUN_LABELS[mine.gun]) ? mine.gun : LOOK_DEFAULT.gun; gunSel.dataset.canEdit = (inLobby && mine) ? '1' : ''; }
}

export function init() {
  codeEl = $('lobby-code'); copyBtn = $('lobby-copy');
  listA = $('lobby-list-a'); listB = $('lobby-list-b');
  countA = $('lobby-count-a'); countB = $('lobby-count-b');
  noteEl = $('lobby-note');
  teamBtn = $('lobby-team'); startBtn = $('lobby-start'); leaveBtn = $('lobby-leave');
  sizeSel = $('lobby-size'); botsChk = $('lobby-bots'); configNote = $('lobby-config-note');
  bodySel = $('lobby-body'); gunSel = $('lobby-gun'); stageSel = $('lobby-stage');
  const fill = (sel, labels) => {
    if (!sel) return;
    clear(sel);
    for (const [value, text] of Object.entries(labels)) { const o = el('option', '', text); o.value = value; sel.appendChild(o); }
  };
  fill(bodySel, BODY_LABELS); fill(gunSel, GUN_LABELS); fill(stageSel, STAGE_LABELS);
  // 変えられなかったときは、表示を元に戻す（lastSig を消すと、次の update で描き直す）
  const sendLook = (patch) => {
    if (busy) { lastSig = ''; return; }
    busy = true;
    actions.setLook(patch).then((res) => { if (!res || !res.ok) toast.show(actionErrorText(res && res.code), true); })
      .catch((e) => { console.error(e); toast.show('うまくいかなかった。もう一度試して', true); })
      .finally(() => { busy = false; lastSig = ''; });
  };
  if (bodySel) bodySel.addEventListener('change', () => sendLook({ body: bodySel.value }));
  if (gunSel) gunSel.addEventListener('change', () => sendLook({ gun: gunSel.value }));

  // 変えられなかったとき（今いる人数より小さくした、など）は、表示を元に戻す
  const sendConfig = (patch, failText) => {
    if (busy) { lastSig = ''; return; }
    busy = true;
    actions.setConfig(patch).then((res) => {
      if (!res || !res.ok) toast.show(res && res.code === 'TEAM_FULL' ? failText : actionErrorText(res && res.code), true);
    }).catch((e) => { console.error(e); toast.show('うまくいかなかった。もう一度試して', true); })
      .finally(() => { busy = false; lastSig = ''; });
  };
  if (sizeSel) sizeSel.addEventListener('change', () => sendConfig({ teamSize: Number(sizeSel.value) }, '今いる人数より小さくはできない'));
  if (botsChk) botsChk.addEventListener('change', () => sendConfig({ fillBots: !!botsChk.checked }, ''));
  if (stageSel) stageSel.addEventListener('change', () => sendConfig({ stage: stageSel.value }, ''));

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
  const sig = [room.code, room.phase, room.hostId, you ? you.id : '', you ? you.team : '', room.teamSize, room.fillBots ? 1 : 0, room.stage,
    members.map((m) => (m ? `${m.id}:${m.slot}:${m.team}:${m.name}:${m.body}:${m.gun}` : '')).join('|')].join('#');
  if (sig !== lastSig) { lastSig = sig; render(room, you); }
  setDisabled(teamBtn, busy || !(teamBtn && teamBtn.dataset.canSwitch));
  setDisabled(startBtn, busy || !(startBtn && startBtn.dataset.canStart));
  setDisabled(leaveBtn, busy);
  setDisabled(sizeSel, busy || !(sizeSel && sizeSel.dataset.canEdit));
  setDisabled(botsChk, busy || !(botsChk && botsChk.dataset.canEdit));
  setDisabled(stageSel, busy || !(stageSel && stageSel.dataset.canEdit));
  setDisabled(bodySel, busy || !(bodySel && bodySel.dataset.canEdit));
  setDisabled(gunSel, busy || !(gunSel && gunSel.dataset.canEdit));
}
