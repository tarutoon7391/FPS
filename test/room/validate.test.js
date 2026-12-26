// 届いた値の確認と、回数の上限（docs/02_仕様書.md §1.1・§3.1・§3.3）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import cfg from '../../shared/config.js';
import { BTN, LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE } from '../../shared/constants.js';
import * as v from '../../server/util/validate.js';
import { createRateLimiter } from '../../server/util/rateLimit.js';

test('名前: 12文字まで、制御文字と < > を取る、空なら「名無し」', () => {
  assert.equal(v.name('  たると  ', cfg), 'たると');
  assert.equal(v.name('<b>x</b>\u0000\n', cfg), 'bx/b');
  assert.equal(v.name('あ'.repeat(20), cfg), 'あ'.repeat(12));
  assert.equal(v.name('😀'.repeat(20), cfg), '😀'.repeat(12));
  assert.equal(v.name('   ', cfg), '名無し');
  assert.equal(v.name(undefined, cfg), '名無し');
  assert.equal(v.name(123, cfg), null);
  assert.deepEqual(v.createPayload({ name: 'a' }, cfg), { name: 'a', look: LOOK_DEFAULT });
  assert.equal(v.createPayload(null, cfg), null);
  assert.equal(v.createPayload('x', cfg), null);
});

test('ルームコードとチーム', () => {
  assert.equal(v.code(' abcd ', cfg), 'ABCD');
  assert.equal(v.code('ABC', cfg), null);
  assert.equal(v.code('ABC0', cfg), null, '0 は使わない文字');
  assert.equal(v.code(1234, cfg), null);
  assert.deepEqual(v.joinPayload({ code: 'wxyz', name: 'n' }, cfg), { code: 'WXYZ', name: 'n', look: LOOK_DEFAULT });
  assert.equal(v.joinPayload({ name: 'n' }, cfg), null);
  assert.deepEqual(v.teamPayload({ team: 'B' }), { team: 'B' });
  assert.equal(v.teamPayload({ team: 'C' }), null);
  assert.deepEqual(v.pingPayload({ c: 12.5 }), { c: 12.5 });
  assert.equal(v.pingPayload({ c: 'x' }), null);
});

test('入力: 型と範囲を確かめ、pitch は切る', () => {
  const all = Object.values(BTN).reduce((a, b) => a | b, 0);
  const ok = [1, 127, -127, 3.1, 0.2, all, 100.5];
  assert.deepEqual(v.input(ok, cfg), ok);
  // BTN にあるボタンは、どれも受け取る（しゃがみを足したときに、ここで弾いてしまっていた）
  for (const b of Object.values(BTN)) assert.ok(v.input([1, 0, 0, 0, 0, b, 0], cfg), `ボタン ${b}`);
  assert.deepEqual(v.input([1, 0, 0, 0, 9, 0, 0], cfg), [1, 0, 0, 0, cfg.player.pitchLimit, 0, 0]);
  assert.deepEqual(v.input([1, 0, 0, 0, -9, 0, 0], cfg)[4], -cfg.player.pitchLimit);
  const bad = [
    [0, 0, 0, 0, 0, 0, 0], [1.5, 0, 0, 0, 0, 0, 0], [1, 128, 0, 0, 0, 0, 0], [1, 0, 0.5, 0, 0, 0, 0],
    [1, 0, 0, 1001, 0, 0, 0], [1, 0, 0, NaN, 0, 0, 0], [1, 0, 0, 0, Infinity, 0, 0], [1, 0, 0, 0, 0, all + 1, 0],
    [1, 0, 0, 0, 0, -1, 0], [1, 0, 0, 0, 0, 0, NaN], [1, 0, 0, 0, 0, 0, '5'], [1, 0, 0, 0, 0, 0], 'x', null,
  ];
  for (const b of bad) assert.equal(v.input(b, cfg), null, JSON.stringify(b));
  assert.equal(v.inputs({ i: [ok, ok] }, cfg).length, 2);
  assert.equal(v.inputs({ i: [] }, cfg), null);
  assert.equal(v.inputs({ i: new Array(cfg.net.maxInputsPerMessage + 1).fill(ok) }, cfg), null);
  assert.equal(v.inputs({ i: [ok, bad[0]] }, cfg), null, '1つでもおかしければ全部捨てる');
  assert.equal(v.inputs([ok], cfg), null);
  assert.equal(v.inputs(undefined, cfg), null);
});

test('回数の上限: 1秒に max まで。次の1秒でまた通る', () => {
  let t = 0;
  const lim = createRateLimiter({ max: 3, now: () => t });
  assert.deepEqual([1, 2, 3, 4, 5].map(() => lim.allow('a')), [true, true, true, false, false]);
  assert.equal(lim.allow('b'), true, '人ごとに数える');
  assert.equal(lim.shouldWarn('a'), true);
  assert.equal(lim.shouldWarn('a'), false, '知らせるのは窓ごとに1回');
  t = 1000;
  assert.equal(lim.allow('a'), true);
  assert.equal(lim.shouldWarn('a'), true);
});

test('見た目: 決まった名前だけ受け取る。無ければ既定、知らない名前は弾く', () => {
  const look = { body: LOOK_BODY.BLACK, gun: LOOK_GUN.WOOD };
  assert.deepEqual(v.createPayload({ name: 'a', look }, cfg), { name: 'a', look });
  assert.deepEqual(v.joinPayload({ code: 'WXYZ', name: 'n', look: { gun: LOOK_GUN.TAN } }, cfg),
    { code: 'WXYZ', name: 'n', look: { body: LOOK_DEFAULT.body, gun: LOOK_GUN.TAN } }, '片方だけなら、もう片方は既定');
  assert.equal(v.createPayload({ name: 'a', look: { body: 'gold' } }, cfg), null);
  assert.equal(v.createPayload({ name: 'a', look: 'black' }, cfg), null);
  assert.equal(v.joinPayload({ code: 'WXYZ', name: 'n', look: { gun: 7 } }, cfg), null);
  // room:look は、書いてあるものだけ
  assert.deepEqual(v.lookPayload({ body: LOOK_BODY.TEAM }), { body: LOOK_BODY.TEAM });
  assert.deepEqual(v.lookPayload(look), look);
  assert.equal(v.lookPayload({}), null);
  assert.equal(v.lookPayload(null), null);
  assert.equal(v.lookPayload({ body: '<script>' }), null);
  assert.equal(v.lookPayload({ gun: LOOK_GUN.TAN, body: 'x' }), null);
});

test('部屋の設定: 人数・CPU・ステージのどれか1つだけでも受け取る。知らないステージは弾く', () => {
  assert.deepEqual(v.configPayload({ teamSize: 3 }, cfg), { teamSize: 3 });
  assert.deepEqual(v.configPayload({ fillBots: true }, cfg), { fillBots: true });
  assert.deepEqual(v.configPayload({ stage: LOOK_STAGE.CITY }, cfg), { stage: LOOK_STAGE.CITY });
  assert.deepEqual(v.configPayload({ teamSize: 2, stage: LOOK_STAGE.DESERT }, cfg), { teamSize: 2, stage: LOOK_STAGE.DESERT });
  assert.equal(v.configPayload({ stage: 'moon' }, cfg), null);
  assert.equal(v.configPayload({ stage: 1 }, cfg), null);
  assert.equal(v.configPayload({ teamSize: 0 }, cfg), null);
  assert.equal(v.configPayload({}, cfg), null);
});
