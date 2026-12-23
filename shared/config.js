// 調整値の一覧（docs/02_仕様書.md §8 と1対1）。
// ゲームの決まりに関わる数値は、必ずここから読む。変えるときは仕様書も直す。
export default {
  net: {
    tickRate: 60, sendRate: 30,
    interpDelayTicks: 6,          // ほかの人を何ティック遅らせて描くか（0.1秒）
    maxRewindTicks: 15,           // 巻き戻しの上限（0.25秒）
    historyTicks: 60,             // 位置の記録を持つ長さ（1秒）
    maxInputsPerMessage: 12, inputBurstMax: 10, inputQueueKeep: 8,
    inputTimeoutTicks: 10,        // これだけ入力が無ければ空の入力で進める
    idleKickSec: 30,
    maxMessagesPerSec: 150, pingIntervalMs: 2000,
    correctionMs: 80, snapDistance: 2.0,
  },
  room: { codeLength: 4, codeChars: 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789',
          nameMaxLength: 12, maxMembers: 10, teamMax: 5, resultSec: 10 },
  match: { killTarget: 30, timeLimitSec: 300, respawnSec: 3 },
  player: { radius: 0.38, height: 1.75, eyeHeight: 1.62, hpMax: 100,
            walkSpeed: 6.3, sprintSpeed: 9.4, adsSpeedMul: 0.62,
            jumpSpeed: 8.6, gravity: 24, groundAccel: 12, airAccel: 2.5,
            stepHeight: 0.45, pitchLimit: 1.55, subStepDistance: 0.25 },
  hitbox: { bodyRadius: 0.38, bodyTop: 1.45, headRadius: 0.20, headCenterY: 1.60 },
  weapons: {
    rifle: { name: 'ライフル', damage: 20, headMul: 2, cooldownTicks: 7, mag: 28,
             reloadTicks: 120, spreadDeg: 1.3, adsSpreadDeg: 0.3, pellets: 1, auto: true, range: 200 },
  },
};
