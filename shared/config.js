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
          nameMaxLength: 12, maxMembers: 10, teamMax: 5, resultSec: 10 },   // teamMax は1チームの人数の上限。部屋ごとに 1〜teamMax で選べる
  match: { killTarget: 30, timeLimitSec: 300, respawnSec: 3 },
  player: { radius: 0.38, height: 1.75, eyeHeight: 1.62, hpMax: 100,
            walkSpeed: 6.3, sprintSpeed: 9.4, adsSpeedMul: 0.62,
            jumpSpeed: 8.6, gravity: 24, groundAccel: 12, airAccel: 2.5,
            stepHeight: 0.45, pitchLimit: 1.55, subStepDistance: 0.25,
            // しゃがみ: 目と当たりの形が crouchEyeHeight ぶんまで下がり、遅くなり、弾がばらけにくくなる
            crouchHeight: 1.25, crouchEyeHeight: 1.12, crouchSpeedMul: 0.5,
            crouchTicks: 8,               // 立ち⇔しゃがみにかかる時間（0.13秒）
            crouchSpreadMul: 0.7 },
  hitbox: { bodyRadius: 0.38, bodyTop: 1.45, headRadius: 0.20, headCenterY: 1.60 },
  // CPU（空きを埋める bot）。強さはここで決まる。今は弱め（人が1対1ならまず勝てるくらい）
  // 強くするには: aimNoiseDeg を小さく、reactionTicks を小さく、pauseTicks を短く、sprint を true に
  bot: { namePrefix: 'CPU',
         reactionTicks: 36,           // 相手を見つけてから撃ち始めるまで（0.6秒）
         turnSpeed: 5.5,              // 向きを回す速さ（rad/秒）
         aimNoiseDeg: 5.5,            // 狙いのずれ（度。大きいほど当たらない）
         fireConeDeg: 3.0,            // 狙いがこの角度に入っている間だけ撃つ
         burstTicks: [4, 9], pauseTicks: [25, 55],    // 撃つ長さと休む長さ
         crouchChance: 0.3, crouchTicks: [50, 110],   // 撃ち始めにしゃがむ割合と、しゃがんでいる長さ
         sprint: false,               // 相手を探すときに走るか
         engageRange: 60, keepNear: 6, keepFar: 22,   // 見つけられる距離と、保ちたい間合い（m）
         spawnAvoidRadius: 7,         // 相手のスポーン点からこの距離（m）より中へは歩いて入らない（出待ちを減らす）
         spawnAvoidLook: 0.7,         // その手前で止まるために、進む向きのこの距離（m）先を見る
         repathTicks: 30, losTicks: 4, stuckTicks: 45, stuckDistance: 0.4 },
  weapons: {
    rifle: { name: 'ライフル', damage: 20, headMul: 2, cooldownTicks: 7, mag: 28,
             reloadTicks: 120, spreadDeg: 1.3, adsSpreadDeg: 0.3, pellets: 1, auto: true, range: 200 },
  },
};
