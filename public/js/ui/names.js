// slot から名前とチームを引く。抜けた人もキルログに出せるよう、見た名前を覚えておく。
import { state } from '../state.js';

const seen = new Map();   // slot → { name, team }

/** 今の部屋の名簿を覚える（毎フレーム呼んでよい。多くて10人） */
export function sync() {
  const room = state.room;
  if (!room) { if (seen.size) seen.clear(); return; }
  const members = Array.isArray(room.members) ? room.members : [];
  for (const m of members) {
    if (!m) continue;
    const cur = seen.get(m.slot);
    if (!cur || cur.name !== m.name || cur.team !== m.team) seen.set(m.slot, { name: m.name, team: m.team });
  }
}

export function nameOf(slot) {
  const s = seen.get(slot);
  return s && s.name ? s.name : '？';
}

export function teamOf(slot) {
  const s = seen.get(slot);
  return s ? s.team : null;
}
