// ブラウザから届いた値の、型と範囲の確認（docs/02_仕様書.md §3.1・§3.3）。
// どれも「使える形に直したもの」か、だめなら null を返す。
import { BTN, TEAM, LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE } from '../../shared/constants.js';

const YAW_LIMIT = 1000;       // 向きの受け取り範囲（ブラウザは ±π に収めて送る）
const BUTTONS_MAX = Object.values(BTN).reduce((a, b) => a | b, 0);   // BTN の和の最大（ボタンを足しても、ここは直さなくてよい）
const MOVE_MAX = 127;
const SEQ_MAX = 2 ** 31;

const BODIES = Object.values(LOOK_BODY), GUNS = Object.values(LOOK_GUN), STAGES = Object.values(LOOK_STAGE);

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);

/** 名前: 制御文字と < > を取り、前後の空白を取り、長さを切る。空なら「名無し」。文字列でなければ null */
export function name(raw, cfg) {
  if (raw === undefined || raw === null) return '名無し';
  if (typeof raw !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const cleaned = raw.replace(/[\u0000-\u001f\u007f-\u009f<>]/g, '').trim();
  const cut = [...cleaned].slice(0, cfg.room.nameMaxLength).join('').trim();
  return cut || '名無し';
}

/** ルームコード: 大文字にして、文字と長さを確かめる */
export function code(raw, cfg) {
  if (typeof raw !== 'string') return null;
  const c = raw.trim().toUpperCase();
  if (c.length !== cfg.room.codeLength) return null;
  for (const ch of c) if (!cfg.room.codeChars.includes(ch)) return null;
  return c;
}

export function team(raw) {
  return raw === TEAM.A || raw === TEAM.B ? raw : null;
}

/**
 * 見た目（人と銃）→ { body, gun }。決まった名前だけ受け取る。
 * 無ければ既定。partial = true なら、書いてあるものだけ返す（どちらも無ければ null）。知らない名前や形が違えば null
 */
export function look(raw, partial = false) {
  if (raw === undefined || raw === null) return partial ? null : { ...LOOK_DEFAULT };
  if (!isObj(raw)) return null;
  const out = partial ? {} : { ...LOOK_DEFAULT };
  if (raw.body !== undefined) { if (!BODIES.includes(raw.body)) return null; out.body = raw.body; }
  if (raw.gun !== undefined) { if (!GUNS.includes(raw.gun)) return null; out.gun = raw.gun; }
  return partial && out.body === undefined && out.gun === undefined ? null : out;
}

/** `room:create` の中身 → { name, look } */
export function createPayload(p, cfg) {
  if (!isObj(p)) return null;
  const n = name(p.name, cfg), l = look(p.look);
  return n === null || l === null ? null : { name: n, look: l };
}

/** `room:join` の中身 → { code, name, look } */
export function joinPayload(p, cfg) {
  if (!isObj(p)) return null;
  const c = code(p.code, cfg), n = name(p.name, cfg), l = look(p.look);
  return c === null || n === null || l === null ? null : { code: c, name: n, look: l };
}

/** `room:look` の中身 → { body?, gun? }（どちらか片方だけでもよい） */
export function lookPayload(p) {
  return look(p, true);
}

/** `room:team` の中身 → { team } */
export function teamPayload(p) {
  if (!isObj(p)) return null;
  const t = team(p.team);
  return t === null ? null : { team: t };
}

/** `room:config` の中身 → { teamSize?, fillBots?, stage? }（どれか1つだけでもよい） */
export function configPayload(p, cfg) {
  if (!isObj(p)) return null;
  const out = {};
  if (p.teamSize !== undefined) {
    if (!isInt(p.teamSize) || p.teamSize < 1 || p.teamSize > cfg.room.teamMax) return null;
    out.teamSize = p.teamSize;
  }
  if (p.fillBots !== undefined) {
    if (typeof p.fillBots !== 'boolean') return null;
    out.fillBots = p.fillBots;
  }
  if (p.stage !== undefined) {
    if (!STAGES.includes(p.stage)) return null;
    out.stage = p.stage;
  }
  return out.teamSize === undefined && out.fillBots === undefined && out.stage === undefined ? null : out;
}

/** `net:ping` の中身 → { c } */
export function pingPayload(p) {
  if (!isObj(p) || typeof p.c !== 'number' || !Number.isFinite(p.c)) return null;
  return { c: p.c };
}

/** Input 1個: [seq, mx, mz, yaw, pitch, buttons, viewTick] */
export function input(a, cfg) {
  if (!Array.isArray(a) || a.length !== 7) return null;
  const [seq, mx, mz, yaw, pitch, buttons, viewTick] = a;
  if (!isInt(seq) || seq < 1 || seq > SEQ_MAX) return null;
  if (!isInt(mx) || mx < -MOVE_MAX || mx > MOVE_MAX) return null;
  if (!isInt(mz) || mz < -MOVE_MAX || mz > MOVE_MAX) return null;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw) || Math.abs(yaw) > YAW_LIMIT) return null;
  if (typeof pitch !== 'number' || !Number.isFinite(pitch)) return null;
  if (!isInt(buttons) || buttons < 0 || buttons > BUTTONS_MAX) return null;
  if (typeof viewTick !== 'number' || !Number.isFinite(viewTick)) return null;
  const lim = cfg.player.pitchLimit;
  const pc = pitch < -lim ? -lim : pitch > lim ? lim : pitch;
  return [seq, mx, mz, yaw, pc, buttons, viewTick];
}

/** `game:input` の中身 → Input の配列（1回に maxInputsPerMessage 個まで） */
export function inputs(p, cfg) {
  if (!isObj(p) || !Array.isArray(p.i)) return null;
  if (p.i.length < 1 || p.i.length > cfg.net.maxInputsPerMessage) return null;
  const out = [];
  for (const a of p.i) {
    const v = input(a, cfg);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}
