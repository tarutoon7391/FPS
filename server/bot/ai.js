// CPU（bot）の頭。サーバーの中で動き、人と同じ「入力」を1ティックに1個作る。
// 位置や当たりを直接いじることはしない。作った入力は、人の入力と同じ道（game.pushInputs）を通る。
import { BTN, WEAPON_ID } from '../../shared/constants.js';
import { raycastWorld } from '../../shared/collide.js';
import { crouchDrop, eyeHeightOf } from '../../shared/sim.js';

const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const r4 = (v) => Math.round(v * 10000) / 10000;
function wrap(a) {
  a %= Math.PI * 2;
  if (a > Math.PI) a -= Math.PI * 2; else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}
// 種から決まる乱数（テストで同じ動きになるように）
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * @param opts { cfg, map, nav, slot, seed, avoid }  avoid は入らない場所の印（相手チームのスポーンのまわり。無くてもよい）
 * @returns {{ think(tick, me, enemies): number[] }}
 *   me = Player（shared/sim.js）、enemies = [{ slot, x, y, z, dead }]
 *   返すのは配列の Input: [seq, mx, mz, yaw, pitch, buttons, viewTick]
 */
const AVOID_LOOK_STEPS = [0.25, 0.6, 1];   // spawnAvoidLook の何倍先を見るか

export function createBot({ cfg, map, nav, slot, seed = 1, avoid = null }) {
  const bc = cfg.bot, pc = cfg.player, w = cfg.weapons[WEAPON_ID];
  const rnd = mulberry32(seed * 7919 + slot * 104729 + 13);
  const crnd = mulberry32(seed * 3571 + slot * 8191 + 7);          // しゃがむかどうかを決める乱数（ほかの動きの乱数と分ける）
  const drop = crouchDrop(cfg);
  const between = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1));
  const gauss = () => (rnd() + rnd() + rnd() + rnd() - 2) * 0.866;   // だいたい標準偏差1
  const turnPerTick = bc.turnSpeed / cfg.net.tickRate;
  const st = {
    seq: 0, yaw: 0, pitch: 0, wasDead: true,
    target: -1, visible: false, seenTicks: 0,
    path: [], repathAt: 0, losAt: 0, goalX: 0, goalZ: 0, hasGoal: false,
    burstLeft: 0, pauseLeft: 0, crouchLeft: 0,
    strafe: rnd() < 0.5 ? 1 : -1, strafeLeft: 0,
    errYaw: 0, errPitch: 0, errTYaw: 0, errTPitch: 0, errAt: 0,
    checkAt: 0, lastX: 0, lastZ: 0, unstick: 0, unstickX: 0, unstickZ: 0, wantJump: false,
  };

  function canSee(me, t) {
    const ox = me.x, oy = me.y + eyeHeightOf(me, cfg), oz = me.z;
    const dx = t.x - ox, dy = t.y + 1.2 - drop * (t.duck || 0) - oy, dz = t.z - oz, len = Math.hypot(dx, dy, dz);
    if (len > bc.engageRange) return false;
    if (len < 0.01) return true;
    return !raycastWorld(map.solids, { x: ox, y: oy, z: oz }, { x: dx / len, y: dy / len, z: dz / len }, len);
  }

  function pickPatrolGoal(me) {
    // 敵が見当たらないときは、マップのどこかへ歩く
    for (let i = 0; i < 8; i++) {
      const x = map.bounds.x0 + 2 + rnd() * (map.bounds.x1 - map.bounds.x0 - 4);
      const z = map.bounds.z0 + 2 + rnd() * (map.bounds.z1 - map.bounds.z0 - 4);
      if (Math.hypot(x - me.x, z - me.z) > 8) { st.goalX = x; st.goalZ = z; st.hasGoal = true; return; }
    }
    st.goalX = 0; st.goalZ = 0; st.hasGoal = true;
  }

  return {
    slot,
    think(tick, me, enemies) {
      st.seq += 1;
      if (me.dead) {
        st.wasDead = true; st.visible = false; st.seenTicks = 0; st.path = []; st.burstLeft = 0;
        return [st.seq, 0, 0, r4(st.yaw), 0, 0, tick];
      }
      if (st.wasDead) {
        // 出撃・復活の直後は、スポーン点の向きから始める
        st.wasDead = false; st.yaw = me.yaw; st.pitch = 0; st.path = []; st.repathAt = 0; st.hasGoal = false;
        st.lastX = me.x; st.lastZ = me.z; st.checkAt = tick + bc.stuckTicks; st.unstick = 0;
      }

      // 相手えらびと道さがし（ときどき）
      if (tick >= st.repathAt) {
        let best = -1, bestD = Infinity, bx = 0, bz = 0;
        for (const e of enemies) {
          if (e.dead) continue;
          const d = (e.x - me.x) ** 2 + (e.z - me.z) ** 2;
          if (d < bestD) { bestD = d; best = e.slot; bx = e.x; bz = e.z; }
        }
        st.target = best;
        if (best >= 0) { st.goalX = bx; st.goalZ = bz; st.hasGoal = true; }
        else if (!st.hasGoal || Math.hypot(st.goalX - me.x, st.goalZ - me.z) < 2) pickPatrolGoal(me);
        st.path = nav.path(me.x, me.z, st.goalX, st.goalZ, avoid);
        st.repathAt = tick + bc.repathTicks + (slot % 5);
      }
      let tgt = null;
      for (const e of enemies) if (e.slot === st.target && !e.dead) { tgt = e; break; }

      // 見えているか（数ティックに1回）
      if (!tgt) st.visible = false;
      else if (tick >= st.losAt) { st.visible = canSee(me, tgt); st.losAt = tick + bc.losTicks; }
      st.seenTicks = st.visible ? st.seenTicks + 1 : 0;

      // 道の先（まっすぐ歩いて行ける、いちばん先のマス）
      while (st.path.length > 1 && Math.hypot(nav.cx(st.path[0]) - me.x, nav.cz(st.path[0]) - me.z) < 0.8) st.path.shift();
      let wx = me.x, wz = me.z, hasWay = false;
      for (let i = Math.min(st.path.length, 6) - 1; i >= 0; i--) {
        const px = nav.cx(st.path[i]), pz = nav.cz(st.path[i]);
        if (i === 0 || nav.walkable(me.x, me.z, px, pz, avoid)) { wx = px; wz = pz; hasWay = true; break; }
      }
      let wdx = wx - me.x, wdz = wz - me.z;
      const wlen = Math.hypot(wdx, wdz);
      if (wlen > 0.05) { wdx /= wlen; wdz /= wlen; } else { wdx = 0; wdz = 0; hasWay = false; }

      let wantYaw = st.yaw, wantPitch = 0, moveX = 0, moveZ = 0, buttons = 0;
      if (st.visible && tgt) {
        // 撃ち合い: 相手の胸のあたりを、少しずれた狙いで追う
        if (tick >= st.errAt) {
          st.errTYaw = gauss() * bc.aimNoiseDeg * DEG; st.errTPitch = gauss() * bc.aimNoiseDeg * 0.6 * DEG;
          st.errAt = tick + between(12, 28);
        }
        st.errYaw += (st.errTYaw - st.errYaw) * 0.12; st.errPitch += (st.errTPitch - st.errPitch) * 0.12;
        // しゃがんでいる相手は、胸も低い
        const dx = tgt.x - me.x, dy = tgt.y + 1.15 - drop * 0.8 * (tgt.duck || 0) - (me.y + eyeHeightOf(me, cfg)), dz = tgt.z - me.z;
        const flat = Math.hypot(dx, dz) || 1e-6;
        wantYaw = Math.atan2(-dx, -dz) + st.errYaw;
        wantPitch = Math.atan2(dy, flat) + st.errPitch;
        // 間合い: 遠ければ寄る、近すぎれば下がる。横にも動く
        const ex = dx / flat, ez = dz / flat;
        if (st.strafeLeft <= 0) { st.strafe = -st.strafe; st.strafeLeft = between(30, 90); }
        st.strafeLeft -= 1;
        moveX = -ez * st.strafe; moveZ = ex * st.strafe;
        if (flat > bc.keepFar && hasWay) { moveX += wdx; moveZ += wdz; }
        else if (flat < bc.keepNear) { moveX -= ex; moveZ -= ez; }
        // 見つけてすぐは撃たない。狙いが合っている間だけ、区切りながら撃つ
        const offYaw = Math.abs(wrap(wantYaw - st.yaw)), offPitch = Math.abs(wantPitch - st.pitch);
        const onTarget = offYaw < bc.fireConeDeg * DEG && offPitch < bc.fireConeDeg * DEG;
        if (st.seenTicks >= bc.reactionTicks && me.reloadEndAt === 0) {
          if (st.burstLeft > 0) {
            if (onTarget) buttons |= BTN.FIRE;
            st.burstLeft -= 1;
            if (st.burstLeft === 0) st.pauseLeft = between(bc.pauseTicks[0], bc.pauseTicks[1]);
          } else if (st.pauseLeft > 0) st.pauseLeft -= 1;
          else if (onTarget) {
            st.burstLeft = between(bc.burstTicks[0], bc.burstTicks[1]); buttons |= BTN.FIRE;
            // ときどき、しゃがんで撃つ（その間は動きが遅くなり、弾がばらけにくい）
            if (st.crouchLeft <= 0 && crnd() < bc.crouchChance) {
              st.crouchLeft = bc.crouchTicks[0] + Math.floor(crnd() * (bc.crouchTicks[1] - bc.crouchTicks[0] + 1));
            }
          }
        }
      } else {
        // 探す: 道にそって走る。弾が減っていたら今のうちにこめる
        if (hasWay) {
          moveX = wdx; moveZ = wdz;
          wantYaw = Math.atan2(-wdx, -wdz);
          if (bc.sprint && Math.abs(wrap(wantYaw - st.yaw)) < 0.5) buttons |= BTN.SPRINT;
        }
        if (me.reloadEndAt === 0 && me.ammo < w.mag * 0.5) buttons |= BTN.RELOAD;
        st.burstLeft = 0; st.crouchLeft = 0;
      }
      if (st.crouchLeft > 0) { st.crouchLeft -= 1; buttons |= BTN.CROUCH; }

      // 引っかかったら、少しのあいだ別の向きへ動いて跳ぶ
      if (tick >= st.checkAt) {
        const moved = Math.hypot(me.x - st.lastX, me.z - st.lastZ);
        const trying = Math.hypot(moveX, moveZ) > 0.1;
        if (trying && moved < bc.stuckDistance && !st.visible) {
          const a = rnd() * Math.PI * 2;
          st.unstick = between(18, 32); st.unstickX = Math.cos(a); st.unstickZ = Math.sin(a);
          st.wantJump = true; st.repathAt = 0;
        }
        st.lastX = me.x; st.lastZ = me.z; st.checkAt = tick + bc.stuckTicks;
      }
      if (st.unstick > 0) {
        st.unstick -= 1; moveX = st.unstickX; moveZ = st.unstickZ;
        if (st.wantJump && me.onGround) { buttons |= BTN.JUMP; st.wantJump = false; }
      }

      // 相手のスポーンのまわりへは、撃ち合いの横歩きや引っかかり直しでも入らない（道さがしだけでは、ここがすり抜ける）
      if (avoid) {
        const here = nav.cellOf(me.x, me.z);
        if (avoid[here]) {
          // 押されたり、角をかすめたりして中に入ってしまったら、いちばん近い外のマスへ出る
          const out = nav.nearestFree(here, avoid);
          const ox = nav.cx(out) - me.x, oz = nav.cz(out) - me.z, ol = Math.hypot(ox, oz) || 1;
          moveX = ox / ol; moveZ = oz / ol;
        } else {
          const len = Math.hypot(moveX, moveZ);
          if (len > 0.01) {
            // 進む向きの少し先を、近く・中ほど・遠くの3点で見る（1点だけだと、印の角を飛びこえて見落とす）
            const ux = moveX / len, uz = moveZ / len;
            const into = (kx, kz) => AVOID_LOOK_STEPS.some((f) => avoid[nav.cellOf(me.x + ux * kx * bc.spawnAvoidLook * f, me.z + uz * kz * bc.spawnAvoidLook * f)]);
            if (into(1, 1)) {
              if (!into(1, 0)) moveZ = 0;
              else if (!into(0, 1)) moveX = 0;
              else { moveX = 0; moveZ = 0; }
            }
          }
        }
      }

      // 向きは、決まった速さでしか回せない
      st.yaw = wrap(st.yaw + clamp(wrap(wantYaw - st.yaw), -turnPerTick, turnPerTick));
      st.pitch = clamp(st.pitch + clamp(wantPitch - st.pitch, -turnPerTick, turnPerTick), -pc.pitchLimit, pc.pitchLimit);

      // 世界での向き（moveX, moveZ）を、自分から見た前後左右に直す
      const yaw = r4(st.yaw), sy = Math.sin(yaw), cy = Math.cos(yaw);
      let mz = -sy * moveX - cy * moveZ, mx = cy * moveX - sy * moveZ;
      const ml = Math.hypot(mx, mz);
      if (ml > 1) { mx /= ml; mz /= ml; }
      return [st.seq, Math.round(mx * 127), Math.round(mz * 127), yaw, r4(st.pitch), buttons, tick];
    },
  };
}
