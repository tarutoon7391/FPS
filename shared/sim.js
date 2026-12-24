// プレイヤーの1ステップ（docs/02_仕様書.md §4.1）。サーバーとブラウザが同じこのファイルを使う。
// Three.js・DOM・Node の機能は使わない。音・揺れ・描画は入れず、代わりに出来事を返す。
import { BTN, FLAG, SEV, WEAPON_ID } from './constants.js';
import { collideCircle, groundAt } from './collide.js';
import { spreadDir } from './rng.js';

/** まだ場に出ていないプレイヤーを作る */
export function createPlayer(cfg, slot) {
  return {
    slot, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0,
    onGround: true, sprinting: false, ads: false,
    crouch: false, duck: 0,          // duck = しゃがみの度合い（0 = 立ち、1 = しゃがみきった）
    hp: 0, dead: true,
    ammo: cfg.weapons[WEAPON_ID].mag, shotReadyAt: 0, reloadEndAt: 0,
    pt: 0,
  };
}

/** 出撃・復活。point = { x, z, yaw } */
export function spawn(player, cfg, point) {
  player.x = point.x; player.y = 0; player.z = point.z;
  player.vx = 0; player.vy = 0; player.vz = 0;
  player.yaw = point.yaw; player.pitch = 0;
  player.onGround = true; player.sprinting = false; player.ads = false;
  player.crouch = false; player.duck = 0;
  player.hp = cfg.player.hpMax; player.dead = false;
  player.ammo = cfg.weapons[WEAPON_ID].mag;
  player.shotReadyAt = 0; player.reloadEndAt = 0;
}

/** しゃがみきったときに、目と当たりの形が下がる量（m） */
export function crouchDrop(cfg) { return cfg.player.eyeHeight - cfg.player.crouchEyeHeight; }

/** 今の目の高さ（足もとから。しゃがみの度合いで下がる） */
export function eyeHeightOf(p, cfg) { return cfg.player.eyeHeight - crouchDrop(cfg) * (p.duck || 0); }

/**
 * 入力1個ぶん進める。player を書きかえ、出来事の配列を返す。
 * input = { seq, mx, mz, yaw, pitch, buttons }（mx・mz は -1〜1）
 */
export function step(player, input, map, cfg) {
  const p = player, pc = cfg.player, w = cfg.weapons[WEAPON_ID];
  const events = [];
  p.pt += 1;
  if (p.dead) return events;

  const dt = 1 / cfg.net.tickRate;
  const btn = input.buttons | 0;
  const solids = map.solids;

  // 1. 向き
  p.yaw = input.yaw;
  p.pitch = input.pitch < -pc.pitchLimit ? -pc.pitchLimit : input.pitch > pc.pitchLimit ? pc.pitchLimit : input.pitch;

  // 2. リロードの終わり
  if (p.reloadEndAt > 0 && p.pt >= p.reloadEndAt) {
    p.reloadEndAt = 0; p.ammo = w.mag;
    events.push({ k: SEV.RELOAD_END });
  }

  // 3. 移動
  let ix = input.mx, iz = input.mz;
  const il = Math.hypot(ix, iz);
  if (il > 1) { ix /= il; iz /= il; }
  const fire = (btn & BTN.FIRE) !== 0;
  p.ads = (btn & BTN.ADS) !== 0;
  // しゃがみ: ボタンを押している間。度合い（duck）は crouchTicks かけて動く
  p.crouch = (btn & BTN.CROUCH) !== 0;
  const dStep = 1 / pc.crouchTicks;
  p.duck = p.crouch ? Math.min(1, p.duck + dStep) : Math.max(0, p.duck - dStep);
  p.sprinting = (btn & BTN.SPRINT) !== 0 && iz > 0.5 && !fire && !p.ads && !p.crouch;
  let spd = p.sprinting ? pc.sprintSpeed : pc.walkSpeed;
  if (p.ads) spd *= pc.adsSpeedMul;
  if (p.crouch && p.onGround) spd *= pc.crouchSpeedMul;
  const sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  const wx = cy * ix - sy * iz, wz = -sy * ix - cy * iz;
  const k = 1 - Math.exp(-(p.onGround ? pc.groundAccel : pc.airAccel) * dt);
  p.vx += (wx * spd - p.vx) * k;
  p.vz += (wz * spd - p.vz) * k;
  if ((btn & BTN.JUMP) !== 0 && p.onGround) {
    p.vy = pc.jumpSpeed; p.onGround = false;
    events.push({ k: SEV.JUMP });
  }
  p.vy -= pc.gravity * dt;

  // 4. 当たりと着地（速いときは動きを分けて、壁抜けを防ぐ）
  const H = pc.height - (pc.height - pc.crouchHeight) * p.duck, R = pc.radius;
  const sp = Math.hypot(p.vx, p.vz);
  const steps = Math.max(1, Math.ceil(Math.max(sp, Math.abs(p.vy)) * dt / pc.subStepDistance));
  const sdt = dt / steps;
  const wasGround = p.onGround;
  for (let i = 0; i < steps; i++) {
    p.x += p.vx * sdt; p.z += p.vz * sdt; p.y += p.vy * sdt;
    collideCircle(solids, p, R, p.y, p.y + H, pc.stepHeight);
    if (p.vy > 0) {
      // 頭をぶつけたら止める
      for (let j = 0; j < solids.length; j++) {
        const s = solids[j];
        if (s.k !== 0) continue;
        if (s.y0 > p.y + 0.9 && p.y + H > s.y0 &&
            p.x + R * 0.7 > s.x0 && p.x - R * 0.7 < s.x1 && p.z + R * 0.7 > s.z0 && p.z - R * 0.7 < s.z1) {
          p.y = s.y0 - H - 0.001; p.vy = 0;
        }
      }
    }
  }
  // 外へは出さない（外周の壁があるので、ふつうはここに来ない）
  const b = map.bounds;
  if (p.x < b.x0 + R) p.x = b.x0 + R; else if (p.x > b.x1 - R) p.x = b.x1 - R;
  if (p.z < b.z0 + R) p.z = b.z0 + R; else if (p.z > b.z1 - R) p.z = b.z1 - R;

  const gy = groundAt(solids, p.x, p.z, p.y + pc.stepHeight, R * 0.6);
  if (p.y <= gy || (wasGround && p.vy <= 0 && p.y - gy < pc.stepHeight)) {
    if (!wasGround) events.push({ k: SEV.LAND, speed: -p.vy });
    p.y = gy; p.vy = 0; p.onGround = true;
  } else {
    p.onGround = false;
  }

  // 5. 射撃とリロードの始まり
  if (p.reloadEndAt === 0) {
    if (fire) {
      if (p.ammo > 0) {
        if (p.pt >= p.shotReadyAt) {
          p.ammo -= 1;
          p.shotReadyAt = p.pt + w.cooldownTicks;
          let spread = p.ads ? w.adsSpreadDeg : w.spreadDeg;
          if (p.duck >= 1 && p.onGround) spread *= pc.crouchSpreadMul;
          const d = [];
          for (let i = 0; i < w.pellets; i++) d.push(spreadDir(p.yaw, p.pitch, spread, p.slot, input.seq, i));
          events.push({ k: SEV.FIRE, seq: input.seq, o: [p.x, p.y + eyeHeightOf(p, cfg), p.z], d });
        }
      } else {
        p.reloadEndAt = p.pt + w.reloadTicks;
        events.push({ k: SEV.RELOAD_START });
      }
    } else if ((btn & BTN.RELOAD) !== 0 && p.ammo < w.mag) {
      p.reloadEndAt = p.pt + w.reloadTicks;
      events.push({ k: SEV.RELOAD_START });
    }
  }
  return events;
}

/** プレイヤーのフラグ（FLAG の和） */
export function flagsOf(p) {
  return (p.onGround ? FLAG.ON_GROUND : 0) | (p.sprinting ? FLAG.SPRINT : 0) | (p.ads ? FLAG.ADS : 0) |
         (p.dead ? FLAG.DEAD : 0) | (p.reloadEndAt > 0 ? FLAG.RELOADING : 0) | (p.crouch ? FLAG.CROUCH : 0);
}

/**
 * → [x, y, z, vx, vy, vz, yaw, pitch, flags, hp, ammo, shotReadyAt, reloadEndAt, pt, duck]
 * 丸めない。丸めると、着地や段差のきわで予測とサーバーが1ティックだけ食い違うことがある。
 */
export function pack(p) {
  return [p.x, p.y, p.z, p.vx, p.vy, p.vz, p.yaw, p.pitch,
          flagsOf(p), p.hp, p.ammo, p.shotReadyAt, p.reloadEndAt, p.pt, p.duck];
}

/** pack の配列を player へ書き戻す */
export function unpack(a, p) {
  p.x = a[0]; p.y = a[1]; p.z = a[2]; p.vx = a[3]; p.vy = a[4]; p.vz = a[5];
  p.yaw = a[6]; p.pitch = a[7];
  const f = a[8];
  p.onGround = (f & FLAG.ON_GROUND) !== 0; p.sprinting = (f & FLAG.SPRINT) !== 0;
  p.ads = (f & FLAG.ADS) !== 0; p.dead = (f & FLAG.DEAD) !== 0; p.crouch = (f & FLAG.CROUCH) !== 0;
  p.hp = a[9]; p.ammo = a[10]; p.shotReadyAt = a[11]; p.reloadEndAt = a[12]; p.pt = a[13]; p.duck = a[14] || 0;
  return p;
}

/** 配列の Input（[seq, mx, mz, yaw, pitch, buttons, viewTick]）を step 用のオブジェクトへ */
export function inputFromWire(a) {
  return { seq: a[0], mx: a[1] / 127, mz: a[2] / 127, yaw: a[3], pitch: a[4], buttons: a[5], viewTick: a[6] };
}
