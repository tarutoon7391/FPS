// 自分の銃（箱を組んだライフル）。世界を描いたあと、深度を消して上から重ねて描く。
import * as THREE from 'three';
import cfg from '../../../shared/config.js';
import { WEAPON_ID } from '../../../shared/constants.js';
import { teamColor } from './colors.js';

// ---- 見た目だけの数値
const HIP_POS = [0.2, -0.19, -0.46];       // 腰だめの位置（カメラから見て）
const ADS_POS = [0, -0.118, -0.34];        // ADS の位置（照準が画面の中央に来る）
const SPRINT_POS = [0.06, -0.06, 0.04];    // ダッシュ中に足すずれ
const SPRINT_ROT = [-0.35, 0.55, 0.12];
const COLOR_BODY = 0x2a2e35, COLOR_DARK = 0x16191e, COLOR_ACCENT = 0x5b626e, COLOR_SKIN = 0xe9c9a4;
const KICK_IMPULSE = 2.0;                  // 撃ったときに後ろへ跳ねる強さ
const KICK_STIFF = 240, KICK_DAMP = 24;    // 跳ねを戻すバネ
const KICK_PITCH = 1.6;                    // 跳ねに合わせて銃口が上がる量
const BOB_FREQ = 1.5, BOB_AMP = 0.012, BOB_AMP_SPRINT = 0.026;
const FLASH_TIME = 0.05;
const FLASH_COLOR = 0xffd27a;
const RELOAD_DROP = 0.09, RELOAD_ROLL = 0.75, RELOAD_PITCH = 0.3;
const MAG_DROP = 0.3;

const RELOAD_SEC = cfg.weapons[WEAPON_ID].reloadTicks / cfg.net.tickRate;

let root = null, gun = null, mag = null, flash = null, armMat = null;
let kick = 0, kickV = 0;
let bob = 0;
let flashT = 0;
let reloadT = -1;            // リロードが始まってからの秒数（-1 ならしていない）
const magHome = new THREE.Vector3();

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

export function initViewmodel(gfx) {
  const body = new THREE.MeshLambertMaterial({ color: COLOR_BODY });
  const dark = new THREE.MeshLambertMaterial({ color: COLOR_DARK });
  const accent = new THREE.MeshLambertMaterial({ color: COLOR_ACCENT });
  armMat = new THREE.MeshLambertMaterial({ color: COLOR_SKIN });

  root = new THREE.Group();
  gun = new THREE.Group();
  // 銃の中心は機関部。前は -z
  gun.add(box(0.055, 0.085, 0.42, body, 0, 0, 0));              // 機関部
  gun.add(box(0.03, 0.03, 0.34, dark, 0, 0.012, -0.37));        // 銃身
  gun.add(box(0.05, 0.05, 0.2, accent, 0, 0.0, -0.3));          // ハンドガード
  gun.add(box(0.05, 0.075, 0.22, body, 0, -0.012, 0.31));       // ストック
  gun.add(box(0.045, 0.1, 0.05, dark, 0, -0.085, 0.1));         // グリップ
  gun.add(box(0.012, 0.03, 0.012, dark, 0, 0.058, -0.5));       // 前の照準
  gun.add(box(0.03, 0.028, 0.03, dark, 0, 0.056, 0.12));        // 後ろの照準
  mag = box(0.04, 0.15, 0.065, accent, 0, -0.11, -0.06);        // マガジン
  magHome.copy(mag.position);
  gun.add(mag);
  gun.add(box(0.06, 0.06, 0.22, armMat, 0.01, -0.06, -0.26));   // 左手（支える手）
  gun.add(box(0.07, 0.07, 0.26, armMat, 0.03, -0.12, 0.2));     // 右腕

  // 銃口の光（2枚の板を十字に）
  const flashMat = new THREE.MeshBasicMaterial({
    color: FLASH_COLOR, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: false, side: THREE.DoubleSide,
  });
  flash = new THREE.Group();
  const p1 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat);
  const p2 = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.05), flashMat);
  p2.rotation.y = Math.PI / 2;
  flash.add(p1, p2);
  flash.position.set(0, 0.012, -0.58);
  flash.visible = false;
  gun.add(flash);

  root.add(gun);
  root.visible = false;
  gfx.vmScene.add(root);
}

export function vmFire() {
  kickV += KICK_IMPULSE;
  flashT = FLASH_TIME;
  if (flash) flash.rotation.z = Math.random() * Math.PI;
}
export function vmReloadStart() { reloadT = 0; }
export function vmReloadEnd() { reloadT = -1; }
export function vmReset() { kick = 0; kickV = 0; reloadT = -1; flashT = 0; }

/** 腕の色をチームの色に寄せる（袖のつもり） */
export function vmSetTeam(team) { if (armMat) armMat.color.setHex(teamColor(team)); }

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * @param o.visible  出すかどうか
 * @param o.adsF     ADS の度合い（0〜1）
 * @param o.sprintF  ダッシュの度合い（0〜1）
 * @param o.speed    水平の速さ（m/秒）
 * @param o.onGround 地面にいるか
 * @param o.reloading リロード中か（sim の状態）
 */
export function updateViewmodel(dt, o) {
  if (!root) return;
  root.visible = !!o.visible;
  if (!root.visible) return;

  // 跳ねのバネ（細かく刻んで安定させる）
  let left = Math.min(dt, 0.05);
  while (left > 1e-6) {
    const h = Math.min(left, 1 / 120); left -= h;
    kickV += (-kick * KICK_STIFF - kickV * KICK_DAMP) * h;
    kick += kickV * h;
  }

  // 歩きの揺れ
  const moving = o.onGround ? Math.min(1, o.speed / cfg.player.walkSpeed) : 0;
  bob += dt * o.speed * BOB_FREQ;
  const amp = lerp(BOB_AMP, BOB_AMP_SPRINT, o.sprintF) * moving * (1 - o.adsF * 0.85);
  const bx = Math.cos(bob) * amp, by = -Math.abs(Math.sin(bob)) * amp;

  // リロード（sim が終わりを知らせるまで。知らせを取りこぼしても sim の状態で止める）
  let rl = 0, magOff = 0;
  if (reloadT >= 0) {
    if (!o.reloading && reloadT > 0.2) reloadT = -1;
    else {
      reloadT += dt;
      const t = Math.min(1, reloadT / RELOAD_SEC);
      rl = Math.sin(Math.PI * smooth(t));                           // 下げて、戻す
      const mt = t < 0.2 ? 0 : t < 0.45 ? (t - 0.2) / 0.25 : t < 0.6 ? 1 : t < 0.8 ? 1 - (t - 0.6) / 0.2 : 0;
      magOff = smooth(mt);                                          // マガジンを抜いて、差す
    }
  }
  const sF = o.sprintF * (1 - rl);

  const a = o.adsF;
  root.position.set(
    lerp(HIP_POS[0], ADS_POS[0], a) + bx + SPRINT_POS[0] * sF,
    lerp(HIP_POS[1], ADS_POS[1], a) + by + SPRINT_POS[1] * sF - RELOAD_DROP * rl,
    lerp(HIP_POS[2], ADS_POS[2], a) + kick * 0.05 + SPRINT_POS[2] * sF,
  );
  root.rotation.set(
    kick * KICK_PITCH * 0.05 + SPRINT_ROT[0] * sF + RELOAD_PITCH * rl,
    SPRINT_ROT[1] * sF,
    SPRINT_ROT[2] * sF + RELOAD_ROLL * rl,
  );
  mag.position.set(magHome.x, magHome.y - MAG_DROP * magOff, magHome.z);
  mag.visible = magOff < 0.98;

  if (flashT > 0) { flashT -= dt; flash.visible = true; flash.scale.setScalar(0.7 + Math.random() * 0.6); }
  else flash.visible = false;
}
