// 固定ステップのゲームループ。計算は tickRate（60Hz）、送信は sendRate（30Hz）。
// タイマーが遅れても、ステップの回数で追いつくので計算の速さは変わらない。
import { performance } from 'node:perf_hooks';

/**
 * @param opts.tickRate 1秒間の計算回数
 * @param opts.sendRate 1秒間の送信回数
 * @param opts.onTick   () => void
 * @param opts.onSend   () => void
 * @returns ループを止める関数
 */
export function startLoop({ tickRate, sendRate, onTick, onSend }) {
  const stepMs = 1000 / tickRate;
  const sendMs = 1000 / sendRate;
  let nextStep = performance.now();
  let nextSend = nextStep;
  let timer = null;
  let running = true;

  function run() {
    if (!running) return;
    const now = performance.now();
    // 0.25秒以上遅れたら（止まっていたなど）追いつくのをあきらめる
    if (now - nextStep > 250) nextStep = now;
    if (now - nextSend > 250) nextSend = now;
    while (now >= nextStep) {
      try { onTick(); } catch (e) { console.error('ティックの処理で失敗', e); }
      nextStep += stepMs;
    }
    if (now >= nextSend) {
      try { onSend(); } catch (e) { console.error('送信の処理で失敗', e); }
      nextSend += sendMs;
      if (now >= nextSend) nextSend = now + sendMs;
    }
    timer = setTimeout(run, Math.max(0, Math.min(nextStep, nextSend) - performance.now()));
  }

  run();
  return function stop() {
    running = false;
    clearTimeout(timer);
  };
}
