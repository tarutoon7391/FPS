// 入力の待ち行列と「持ち点」（docs/02_仕様書.md §3.5）。
// サーバーの1ティックごとに持ち点が1増え（上限 inputBurstMax）、入力1個の処理で1減る。
// だから、入力を倍の速さで送っても速くは進めず、あとからまとめて送っても、実時間より先へ進めるのは上限の10ステップまで。
import { inputFromWire } from '../../shared/sim.js';

export function createInputState() {
  return {
    queue: [],      // まだ処理していない入力（step 用のオブジェクト）
    credits: 0,     // 持ち点
    lastSeq: 0,     // 受け取った一番大きい番号
    ack: 0,         // 何番まで処理した（か、捨てた）か
    starve: 0,      // 入力を1個も処理しなかったティックが何回続いているか
    idle: 0,        // 入力が届いていないティック数
  };
}

/** 届いた入力（確かめ済みの配列）を待ち行列へ。入れた数を返す */
export function enqueue(st, wires, cfg) {
  const keep = cfg.net.inputQueueKeep;
  let n = 0;
  for (const w of wires) {
    if (w[0] <= st.lastSeq) continue;          // 前より大きくない番号は捨てる
    st.lastSeq = w[0];
    st.queue.push(inputFromWire(w));
    n += 1;
    while (st.queue.length > keep) {
      // あふれたら古いものから捨てる。移動は捨て、ボタンは次へ引き継ぐ
      const dropped = st.queue.shift();
      st.ack = dropped.seq;
      st.queue[0].buttons |= dropped.buttons;
    }
  }
  if (n > 0) st.idle = 0;
  return n;
}

/**
 * 1ティックぶん消費する。run(input) を入力1個につき1回呼ぶ。
 * makeIdle() は「ボタン無し・移動無し・向きは前のまま」の入力を作る。
 * @returns このティックで進めたステップ数
 */
export function consume(st, cfg, run, makeIdle) {
  const burst = cfg.net.inputBurstMax;
  st.credits = Math.min(burst, st.credits + 1);
  st.idle += 1;
  let n = 0;
  while (st.queue.length > 0 && st.credits >= 1 && n < burst) {
    const inp = st.queue.shift();
    st.credits -= 1;
    st.ack = inp.seq;
    run(inp);
    n += 1;
  }
  if (n > 0) { st.starve = 0; return n; }
  st.starve += 1;
  if (st.starve > cfg.net.inputTimeoutTicks) {
    // 入力が止まっても無敵にならないように、空の入力で進める。これも持ち点を1使う。
    // だから、あとから遅れてまとめて届いても、取り返せるのは持ち点の上限（10ステップ）まで。
    // 持ち点を 0 にはしない: 0 にすると、回線が一瞬つまったあと待ち行列が減らず、その人の操作がずっと遅れて届くことになる
    st.credits -= 1;
    run(makeIdle());
    return 1;
  }
  return 0;
}
