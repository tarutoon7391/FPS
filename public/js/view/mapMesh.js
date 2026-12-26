// マップ（shared/maps の solids と床）をメッシュにする。
import * as THREE from 'three';
import { TEAM_CSS } from './colors.js';
import { buildStage, STAGE_PLAIN } from './stage.js';

// ---- 見た目だけの数値
const COLOR_WALL = 0x596273;       // 外周
const COLOR_WALL_A = 0x4c6a94;     // A 側（-x）の外周
const COLOR_WALL_B = 0x94584f;     // B 側（+x）の外周
const COLOR_HIGH = 0x8d949e;       // 高い箱・柱
const COLOR_LOW = 0xc49a5a;        // 低い箱
const COLOR_STAIR = 0x7fa08a;      // 階段と台
const COLOR_EDGE = 0x1d2229;
const EDGE_OPACITY = 0.45;
const FLOOR_PX_PER_M = 20;         // 床の絵の細かさ
const FLOOR_BASE = '#7c8288';
const FLOOR_GRID = 'rgba(20, 24, 30, 0.22)';
const FLOOR_GRID_BOLD = 'rgba(20, 24, 30, 0.40)';
const GRID_STEP_M = 2;
const HIGH_MIN_Y = 2.5;            // これ以上の高さは「高い箱」
const STAIR_MAX_Y = 1.7;           // 壁ぎわでこれ以下の高さは「階段」
const SVG_MODE = typeof location !== 'undefined' && /[?&]svg\b/.test(location.search || '');

function makeFloorTexture(map) {
  const b = map.bounds, w = b.x1 - b.x0, d = b.z1 - b.z0;
  const c = document.createElement('canvas');
  c.width = Math.round(w * FLOOR_PX_PER_M); c.height = Math.round(d * FLOOR_PX_PER_M);
  const g = c.getContext('2d');
  g.fillStyle = FLOOR_BASE; g.fillRect(0, 0, c.width, c.height);
  // チームの色分け: 左（-x）が A、右（+x）が B。中央へ向かって薄くなる
  const grad = g.createLinearGradient(0, 0, c.width, 0);
  grad.addColorStop(0, TEAM_CSS.A + '88'); grad.addColorStop(0.42, TEAM_CSS.A + '00');
  grad.addColorStop(0.58, TEAM_CSS.B + '00'); grad.addColorStop(1, TEAM_CSS.B + '88');
  g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);
  // 格子
  for (let m = 0; m <= w; m += GRID_STEP_M) {
    g.fillStyle = (m % 10 === 0) ? FLOOR_GRID_BOLD : FLOOR_GRID;
    g.fillRect(Math.round(m * FLOOR_PX_PER_M) - 1, 0, 2, c.height);
  }
  for (let m = 0; m <= d; m += GRID_STEP_M) {
    g.fillStyle = (m % 10 === 0) ? FLOOR_GRID_BOLD : FLOOR_GRID;
    g.fillRect(0, Math.round(m * FLOOR_PX_PER_M) - 1, c.width, 2);
  }
  // 中央の線
  g.fillStyle = 'rgba(255, 255, 255, 0.55)';
  g.fillRect(c.width / 2 - 3, 0, 6, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function classify(s, b) {
  if (s.k === 0) {
    const outside = s.x1 <= b.x0 || s.x0 >= b.x1 || s.z1 <= b.z0 || s.z0 >= b.z1;
    if (outside) return s.x1 <= b.x0 ? 'wallA' : s.x0 >= b.x1 ? 'wallB' : 'wall';
    if (s.y1 <= STAIR_MAX_Y && (s.z1 >= b.z1 - 1e-6 || s.z0 <= b.z0 + 1e-6)) return 'stair';
  }
  return s.y1 >= HIGH_MIN_Y ? 'high' : 'low';
}

/** マップのメッシュ一式を作る。→ THREE.Group（userData.dispose() で片づける。影をつける見た目なら userData.shadows が true） */
export function buildMapMesh(map, stage) {
  // stage = ステージの見た目の名前（§1.11）。plain と、?svg の簡易描画では、色を塗っただけの箱で作る
  if (stage && stage !== STAGE_PLAIN && !SVG_MODE) return buildStage(map, stage);
  const group = new THREE.Group();
  const b = map.bounds;
  const mats = {
    wall: new THREE.MeshLambertMaterial({ color: COLOR_WALL }),
    wallA: new THREE.MeshLambertMaterial({ color: COLOR_WALL_A }),
    wallB: new THREE.MeshLambertMaterial({ color: COLOR_WALL_B }),
    high: new THREE.MeshLambertMaterial({ color: COLOR_HIGH }),
    low: new THREE.MeshLambertMaterial({ color: COLOR_LOW }),
    stair: new THREE.MeshLambertMaterial({ color: COLOR_STAIR }),
  };
  const edgeMat = new THREE.LineBasicMaterial({ color: COLOR_EDGE, transparent: true, opacity: EDGE_OPACITY });
  const disposables = [...Object.values(mats), edgeMat];

  // 床
  const floorTex = makeFloorTexture(map);
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTex });
  const floorGeo = new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  group.add(floor);
  disposables.push(floorTex, floorMat, floorGeo);

  for (const s of map.solids) {
    const kind = classify(s, b);
    let geo, x, y, z;
    if (s.k === 0) {
      geo = new THREE.BoxGeometry(s.x1 - s.x0, s.y1 - s.y0, s.z1 - s.z0);
      x = (s.x0 + s.x1) / 2; y = (s.y0 + s.y1) / 2; z = (s.z0 + s.z1) / 2;
    } else {
      geo = new THREE.CylinderGeometry(s.r, s.r, s.y1 - s.y0, 20);
      x = s.x; y = (s.y0 + s.y1) / 2; z = s.z;
    }
    const mesh = new THREE.Mesh(geo, mats[kind]);
    mesh.position.set(x, y, z);
    group.add(mesh);
    disposables.push(geo);
    // ふちの線（影が無くても形が分かるように）
    if (s.k === 0 && kind !== 'wall' && kind !== 'wallA' && kind !== 'wallB') {
      const eg = new THREE.EdgesGeometry(geo);
      const edges = new THREE.LineSegments(eg, edgeMat);
      edges.position.set(x, y, z);
      group.add(edges);
      disposables.push(eg);
    }
  }

  group.userData.dispose = () => { for (const d of disposables) d.dispose(); };
  return group;
}
