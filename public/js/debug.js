// 動作確認用の表示。URL に ?debug をつけると、画面の左下にエラーと状態を出す。
// ふだんは何もしない。
export function initDebug({ state, gfx }) {
  if (typeof location === 'undefined' || !/[?&]debug\b/.test(location.search)) return () => {};
  const el = document.createElement('pre');
  el.id = 'debug';
  Object.assign(el.style, {
    position: 'fixed', left: '4px', bottom: '4px', margin: '0', padding: '4px 6px', zIndex: '9999',
    font: '11px/1.3 monospace', color: '#cfe', background: 'rgba(0,0,0,0.6)', pointerEvents: 'none',
    maxWidth: '70vw', maxHeight: '45vh', overflow: 'hidden', whiteSpace: 'pre-wrap',
  });
  document.body.appendChild(el);
  const errors = [];
  const add = (s) => { errors.push(String(s).slice(0, 300)); if (errors.length > 6) errors.shift(); };
  window.addEventListener('error', (e) => add(`error: ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => add(`reject: ${e.reason && e.reason.message ? e.reason.message : e.reason}`));
  const origError = console.error.bind(console);
  console.error = (...a) => { add('console.error: ' + a.map((x) => (x && x.message) || String(x)).join(' ')); origError(...a); };

  let frames = 0, fps = 0, t0 = performance.now(), shown = 0;
  return function update() {
    frames++;
    const now = performance.now();
    if (now - t0 >= 1000) { fps = Math.round(frames * 1000 / (now - t0)); frames = 0; t0 = now; }
    if (now - shown < 250) return;
    shown = now;
    const me = state.me;
    const f = (v) => (typeof v === 'number' ? v.toFixed(2) : String(v));
    const others = [...state.players.values()].map((p) => `#${p.slot}${p.team}(${f(p.x)},${f(p.y)},${f(p.z)})f${p.flags}`).join(' ');
    el.textContent = [
      `webgl=${gfx.ok} fps=${fps} screen=${state.screen} conn=${state.net.connected} ping=${state.net.pingMs}`,
      me ? `me slot=${me.slot} pos=(${f(me.x)},${f(me.y)},${f(me.z)}) r=(${f(me.rx)},${f(me.ry)},${f(me.rz)}) yaw=${f(me.yaw)} hp=${me.hp} ammo=${me.ammo} dead=${me.dead} pt=${me.pt}` : 'me=null',
      state.match ? `score=${state.match.score} left=${f(state.match.timeLeftSec)}` : 'match=null',
      `others: ${others}`,
      ...errors,
    ].join('\n');
  };
}
