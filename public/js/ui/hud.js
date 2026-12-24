// 試合中の表示: 照準、HP、弾、スコア、残り時間、遅れ、当たりの印、撃たれたときの赤い縁、復活までの秒。
import cfg from '../../../shared/config.js';
import { TEAM, WEAPON_ID } from '../../../shared/constants.js';
import { state, bus } from '../state.js';
import { $, setText, setHidden, setClass, setStyle } from './dom.js';
import { nameOf } from './names.js';

// 見た目だけの数値
const HIT_MS = 180;            // 当たりの印が出ている長さ
const HIT_MS_HEAD = 300;
const VIGNETTE_FADE = 1.6;     // 赤い縁が1秒に薄れる量
const NOTE_MS = 1600;          // 「倒した」の文が出ている長さ
const LOW_HP = 30;
const LOW_TIME_SEC = 30;
const BAD_PING_MS = 150;
const DEAD_GRACE_MS = 500;     // 倒された知らせと、自分の状態が届く順番のずれを待つ

let els = {};
let hitUntil = 0, hitLen = HIT_MS;
let vignette = 0;
let noteUntil = 0;
let respawnAt = 0, killedAt = 0, killedBy = '';

function mySlot() { return state.you ? state.you.slot : -1; }

function onHit(e) {
  if (!e || state.screen !== 'game') return;
  const me = mySlot();
  if (me < 0) return;
  const now = performance.now();
  if (e.by === me && e.to !== me) {
    hitLen = e.head ? HIT_MS_HEAD : HIT_MS;
    hitUntil = now + hitLen;
    setClass(els.hitmarker, 'head', !!e.head);
  }
  if (e.to === me) {
    const dmg = Number(e.dmg) || 0;
    vignette = Math.min(1, vignette + 0.3 + dmg / 100);
  }
}

function onKill(e) {
  if (!e || state.screen !== 'game') return;
  const me = mySlot();
  if (me < 0) return;
  const now = performance.now();
  if (e.to === me) {
    killedAt = now;
    respawnAt = now + cfg.match.respawnSec * 1000;
    killedBy = e.by !== me ? nameOf(e.by) : '';
    vignette = 1;
  } else if (e.by === me) {
    setText(els.note, `${nameOf(e.to)} を倒した${e.head ? '（ヘッドショット）' : ''}`);
    noteUntil = now + NOTE_MS;
  }
}

/** 試合が始まるたびに、前の試合の表示を消す */
export function reset() {
  hitUntil = 0; vignette = 0; noteUntil = 0; respawnAt = 0; killedAt = 0; killedBy = '';
  setStyle(els.hitmarker, 'opacity', '0');
  setStyle(els.vignette, 'opacity', '0');
  setStyle(els.note, 'opacity', '0');
  setHidden(els.respawn, true);
}

export function init() {
  els = {
    vignette: $('hud-vignette'),
    scoreA: $('hud-score-a'), scoreB: $('hud-score-b'),
    scoreANum: $('hud-score-a-num'), scoreBNum: $('hud-score-b-num'),
    time: $('hud-time'), target: $('hud-target'), ping: $('hud-ping'),
    crosshair: $('crosshair'), hitmarker: $('hitmarker'),
    note: $('hud-note'),
    respawn: $('hud-respawn'), respawnBy: $('hud-respawn-by'), respawnSec: $('hud-respawn-sec'),
    hp: $('hud-hp'), hpNum: $('hud-hp-num'), hpBar: $('hud-hp-bar'),
    ammo: $('hud-ammo'), ammoNum: $('hud-ammo-num'), weapon: $('hud-weapon'), reload: $('hud-reload'),
  };
  els.tagA = els.scoreA ? els.scoreA.querySelector('.tag') : null;
  els.tagB = els.scoreB ? els.scoreB.querySelector('.tag') : null;
  const w = cfg.weapons[WEAPON_ID];
  setText(els.weapon, w ? w.name : '');
  bus.on('hit', onHit);
  bus.on('kill', onKill);
}

function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function update(dt) {
  const now = performance.now();
  const me = state.me, match = state.match, you = state.you;

  // スコアと時間
  if (match) {
    const score = Array.isArray(match.score) ? match.score : [0, 0];
    setText(els.scoreANum, score[0] | 0);
    setText(els.scoreBNum, score[1] | 0);
    setText(els.time, fmtTime(match.timeLeftSec));
    setClass(els.time, 'low', (Number(match.timeLeftSec) || 0) <= LOW_TIME_SEC);
    setText(els.target, `${match.killTarget ?? cfg.match.killTarget} キル先取`);
  }
  const myTeam = you ? you.team : null;
  setClass(els.scoreA, 'mine', myTeam === TEAM.A);
  setClass(els.scoreB, 'mine', myTeam === TEAM.B);
  setText(els.tagA, myTeam === TEAM.A ? 'A 味方' : myTeam === TEAM.B ? 'A 敵' : 'A');
  setText(els.tagB, myTeam === TEAM.B ? 'B 味方' : myTeam === TEAM.A ? 'B 敵' : 'B');

  // 往復の遅れ
  const net = state.net || {};
  if (!net.connected) {
    setText(els.ping, '接続なし');
    setClass(els.ping, 'off', true); setClass(els.ping, 'bad', false);
  } else {
    const ms = Math.round(Number(net.pingMs) || 0);
    setText(els.ping, `${ms} ms`);
    setClass(els.ping, 'off', false); setClass(els.ping, 'bad', ms > BAD_PING_MS);
  }

  // HP と弾
  const dead = !me || !!me.dead;
  const hpMax = cfg.player.hpMax;
  const hp = me ? Math.max(0, Math.min(hpMax, Math.round(Number(me.hp) || 0))) : 0;
  setText(els.hpNum, hp);
  setStyle(els.hpBar, 'width', `${Math.round(hp / hpMax * 100)}%`);
  setClass(els.hp, 'low', hp <= LOW_HP);
  const ammo = me ? Math.max(0, Number(me.ammo) | 0) : 0;
  const reloading = !!me && !me.dead && me.reloadEndAt > 0;
  setText(els.ammoNum, ammo);
  setClass(els.ammo, 'empty', ammo === 0);
  setHidden(els.reload, !reloading);
  setClass(els.crosshair, 'dead', dead);
  setClass(els.crosshair, 'ads', !!me && !dead && !!me.ads);   // 構えている間は銃の照準で狙うので、十字は消す

  // 当たりの印
  const hitLeft = hitUntil - now;
  setStyle(els.hitmarker, 'opacity', hitLeft > 0 ? Math.min(1, hitLeft / hitLen * 1.6).toFixed(2) : '0');

  // 撃たれたときの赤い縁
  if (vignette > 0) vignette = Math.max(0, vignette - VIGNETTE_FADE * dt);
  setStyle(els.vignette, 'opacity', vignette.toFixed(2));

  // 「倒した」の文
  const noteLeft = noteUntil - now;
  setStyle(els.note, 'opacity', noteLeft > 0 ? Math.min(1, noteLeft / 400).toFixed(2) : '0');

  // 復活までの秒
  const isDead = !!me && !!me.dead;
  const waitingForState = killedAt > 0 && now - killedAt < DEAD_GRACE_MS;
  if (isDead || waitingForState) {
    setHidden(els.respawn, false);
    setText(els.respawnBy, killedBy ? `${killedBy} に倒された` : '倒された');
    const left = respawnAt > 0 ? Math.max(0, Math.ceil((respawnAt - now) / 1000)) : 0;
    setText(els.respawnSec, left);
  } else {
    setHidden(els.respawn, true);
    respawnAt = 0; killedAt = 0; killedBy = '';
  }
}
