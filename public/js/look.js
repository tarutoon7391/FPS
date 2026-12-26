// 自分の見た目（人と銃）の選択を、ブラウザに覚えておく。DOM は使わない（localStorage だけ）。
import { LOOK_BODY, LOOK_GUN, LOOK_DEFAULT, LOOK_STAGE, LOOK_STAGE_DEFAULT } from '../../shared/constants.js';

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

// ---- ステージの見た目（ホストが最後に選んだものを覚えておき、次に部屋を作ったときに使う）
const STAGE_KEY = 'fps.stage.v1';
const STAGES = Object.values(LOOK_STAGE);

/** 知らない名前は既定に直す */
export function cleanStage(raw) { return STAGES.includes(raw) ? raw : LOOK_STAGE_DEFAULT; }

/** 覚えてあるステージ（無ければ既定） */
export function loadStage() {
  try { return cleanStage(localStorage.getItem(STAGE_KEY)); } catch { return LOOK_STAGE_DEFAULT; }
}

export function saveStage(stage) {
  try { localStorage.setItem(STAGE_KEY, cleanStage(stage)); } catch { /* 保存できなくても続ける */ }
}
