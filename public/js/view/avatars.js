// ほかの人のアバター（体・頭・銃・名前）。state.players を読んで動かす。
import * as THREE from 'three';
import cfg from '../../../shared/config.js';
import { FLAG } from '../../../shared/constants.js';
import { state } from '../state.js';
import { teamColor, teamCss } from './colors.js';

// ---- 見た目だけの数値（当たりの形 §1.7 に近い大きさにしてある）
const BODY_RADIUS = cfg.hitbox.bodyRadius * 0.92;
const BODY_HEIGHT = cfg.hitbox.bodyTop - 0.05;
const HEAD_RADIUS = cfg.hitbox.headRadius;
const HEAD_Y = cfg.hitbox.headCenterY;
const HEAD_COLOR = 0xf0d2b0;
const VISOR_COLOR = 0x1b1f26;
const GUN_COLOR = 0x23272e;
const SHOULDER_Y = 1.32;
const LABEL_Y = 2.12;
const LABEL_W = 1.9, LABEL_H = 0.475;
const FLASH_DECAY = 9;                 // 撃たれたときの白い光が消える速さ（1/秒）

let scene = null;
const avatars = new Map();             // slot → avatar
let geo = null, sharedMats = null;

function ensureShared() {
  if (geo) return;
  geo = {
    body: new THREE.CylinderGeometry(BODY_RADIUS, BODY_RADIUS, BODY_HEIGHT, 12),
    head: new THREE.SphereGeometry(HEAD_RADIUS, 14, 10),
    visor: new THREE.BoxGeometry(HEAD_RADIUS * 1.5, HEAD_RADIUS * 0.5, 0.06),
    gun: new THREE.BoxGeometry(0.08, 0.1, 0.72),
    arm: new THREE.BoxGeometry(0.1, 0.1, 0.42),
  };
  sharedMats = {
    head: new THREE.MeshLambertMaterial({ color: HEAD_COLOR }),
    visor: new THREE.MeshLambertMaterial({ color: VISOR_COLOR }),
    gun: new THREE.MeshLambertMaterial({ color: GUN_COLOR }),
  };
}

function makeLabel(name, team) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px system-ui, "Segoe UI", "Yu Gothic UI", Meiryo, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0, 0, 0, 0.75)'; g.lineJoin = 'round';
  g.strokeText(name, 128, 34, 244);
  g.fillStyle = teamCss(team);
  g.fillText(name, 128, 34, 244);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(LABEL_W, LABEL_H, 1);
  sprite.position.y = LABEL_Y;
  sprite.renderOrder = 10;
  return sprite;
}
function disposeLabel(sprite) {
  if (!sprite) return;
  if (sprite.material.map) sprite.material.map.dispose();
  sprite.material.dispose();
}

function createAvatar(p) {
  ensureShared();
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color: teamColor(p.team) });
  const body = new THREE.Mesh(geo.body, bodyMat);
  body.position.y = BODY_HEIGHT / 2;
  const head = new THREE.Mesh(geo.head, sharedMats.head);
  head.position.y = HEAD_Y;
  const visor = new THREE.Mesh(geo.visor, sharedMats.visor);
  visor.position.set(0, HEAD_Y + 0.02, -HEAD_RADIUS * 0.86);
  // 銃は肩の高さで上下に振る（pitch）
  const gunPivot = new THREE.Group();
  gunPivot.position.set(0, SHOULDER_Y, 0);
  const gun = new THREE.Mesh(geo.gun, sharedMats.gun);
  gun.position.set(0.2, -0.04, -0.5);
  const arm = new THREE.Mesh(geo.arm, bodyMat);
  arm.position.set(0.24, -0.08, -0.22);
  gunPivot.add(gun, arm);
  group.add(body, head, visor, gunPivot);
  scene.add(group);
  const a = { group, bodyMat, gunPivot, label: null, team: p.team, name: null, labelShown: null, flash: 0 };
  avatars.set(p.slot, a);
  return a;
}

function removeAvatar(slot) {
  const a = avatars.get(slot);
  if (!a) return;
  scene.remove(a.group);
  a.bodyMat.dispose();
  disposeLabel(a.label);
  avatars.delete(slot);
}

export function initAvatars(gfx) { scene = gfx.scene; }

/** 撃たれた人を一瞬白く光らせる */
export function flashAvatar(slot) {
  const a = avatars.get(slot);
  if (a) a.flash = 1;
}

export function clearAvatars() {
  for (const slot of [...avatars.keys()]) removeAvatar(slot);
}

export function updateAvatars(dt) {
  if (!scene) return;
  const show = state.screen === 'game' || state.screen === 'result';
  const myTeam = state.you ? state.you.team : null;
  // 居なくなった人を片づける
  for (const slot of [...avatars.keys()]) if (!state.players.has(slot)) removeAvatar(slot);

  for (const p of state.players.values()) {
    const a = avatars.get(p.slot) || createAvatar(p);
    if (a.team !== p.team) { a.team = p.team; a.bodyMat.color.setHex(teamColor(p.team)); a.name = null; }
    // 名前は味方だけ出す（壁ごしでも見える）
    const wantLabel = !!myTeam && p.team === myTeam;
    const name = String(p.name ?? '');
    if (a.name !== name || a.labelShown !== wantLabel) {
      if (a.label) { a.group.remove(a.label); disposeLabel(a.label); a.label = null; }
      if (wantLabel && name) { a.label = makeLabel(name, p.team); a.group.add(a.label); }
      a.name = name; a.labelShown = wantLabel;
    }
    const dead = ((p.flags | 0) & FLAG.DEAD) !== 0;
    a.group.visible = show && !dead && Number.isFinite(p.x) && Number.isFinite(p.z);
    if (!a.group.visible) continue;
    a.group.position.set(p.x, p.y, p.z);
    a.group.rotation.y = p.yaw || 0;
    a.gunPivot.rotation.x = p.pitch || 0;
    if (a.flash > 0) {
      a.flash = Math.max(0, a.flash - FLASH_DECAY * dt);
      a.bodyMat.emissive.setScalar(a.flash * 0.9);
    }
  }
}
