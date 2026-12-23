// タイトル: 名前、部屋を作る、コードで参加。
import cfg from '../../../shared/config.js';
import { state, actions } from '../state.js';
import { $, setHidden, setDisabled, storeGet, storeSet } from './dom.js';
import { actionErrorText } from './messages.js';
import * as toast from './toast.js';

const NAME_KEY = 'fps.name';
let nameIn, codeIn, createBtn, joinBtn, connNote;
let busy = false;

/** コードの入力を、使える文字だけの大文字に直す */
function cleanCode(text) {
  const chars = cfg.room.codeChars;
  let out = '';
  for (const ch of String(text || '').toUpperCase()) {
    if (chars.includes(ch)) out += ch;
    if (out.length >= cfg.room.codeLength) break;
  }
  return out;
}

function currentName() {
  const name = (nameIn ? nameIn.value : '').trim().slice(0, cfg.room.nameMaxLength);
  storeSet(NAME_KEY, name);
  return name;
}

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

function create() { run(() => actions.createRoom(currentName())); }

function join() {
  const code = cleanCode(codeIn ? codeIn.value : '');
  if (code.length !== cfg.room.codeLength) {
    toast.show(`${cfg.room.codeLength}文字のコードを入れて`, true);
    if (codeIn) codeIn.focus();
    return;
  }
  run(() => actions.joinRoom(code, currentName()));
}

export function init() {
  nameIn = $('title-name'); codeIn = $('title-code');
  createBtn = $('title-create'); joinBtn = $('title-join'); connNote = $('title-conn');

  if (nameIn) {
    nameIn.maxLength = cfg.room.nameMaxLength;
    nameIn.value = (storeGet(NAME_KEY) || '').slice(0, cfg.room.nameMaxLength);
    nameIn.addEventListener('change', currentName);
    nameIn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (codeIn && cleanCode(codeIn.value).length === cfg.room.codeLength) join(); else create();
    });
  }
  if (codeIn) {
    codeIn.maxLength = cfg.room.codeLength;
    // 招待リンク（?room=ABCD）から来たら、コードを入れておく
    let fromUrl = '';
    try { fromUrl = new URLSearchParams(location.search).get('room') || ''; } catch { /* 無視 */ }
    codeIn.value = cleanCode(fromUrl);
    codeIn.addEventListener('input', () => {
      const v = cleanCode(codeIn.value);
      if (v !== codeIn.value) codeIn.value = v;
    });
    codeIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  }
  if (createBtn) createBtn.addEventListener('click', create);
  if (joinBtn) joinBtn.addEventListener('click', join);
}

export function update() {
  const off = !state.net.connected;
  setHidden(connNote, !off);
  setDisabled(createBtn, off || busy);
  setDisabled(joinBtn, off || busy);
}
