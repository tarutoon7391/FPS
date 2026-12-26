// 自分の見た目（人と銃）の選択を、ブラウザに覚えておく。DOM は使わない（localStorage だけ）。
import { LOOK_BODY, LOOK_GUN, LOOK_DEFAULT } from '../../shared/constants.js';

const KEY = 'fps.look.v1';
const BODIES = Object.values(LOOK_BODY), GUNS = Object.values(LOOK_GUN);

/** 知らない名前は既定に直す → { body, gun } */
export function cleanLook(raw) {
  const o = raw && typeof raw === 'object' ? raw : {};
  return {
    body: BODIES.includes(o.body) ? o.body : LOOK_DEFAULT.body,
    gun: GUNS.includes(o.gun) ? o.gun : LOOK_DEFAULT.gun,
  };
}

/** 覚えてある見た目（無ければ既定） */
export function loadLook() {
  try { return cleanLook(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return cleanLook(null); }
}

export function saveLook(look) {
  try { localStorage.setItem(KEY, JSON.stringify(cleanLook(look))); } catch { /* 保存できなくても続ける */ }
}
