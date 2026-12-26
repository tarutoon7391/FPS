// レンダラー・カメラ・光（Three.js r171）。
import * as THREE from 'three';
import { applySky, skyNameFromUrl } from './sky.js';

// ---- 見た目だけの数値
// 空・光・霧の色は、ふつうは sky.js が空に合わせて上書きする。ここの値は ?sky=flat と ?svg のときに使う
const SKY_COLOR = 0x9fc4e8;
const FOG_NEAR = 70, FOG_FAR = 190;
const HEMI_SKY = 0xe6efff, HEMI_GROUND = 0x6f675c, HEMI_INTENSITY = 1.9;
const SUN_COLOR = 0xfff4e0, SUN_INTENSITY = 2.1;
const SUN_DIR = [18, 40, 12];
const MAX_PIXEL_RATIO = 1.5;             // 高解像度の画面でも重くしない
export const FOV_BASE = 75;
const VM_FOV = 55;                        // 銃（ビューモデル）用のカメラ

/** 描画に使うものの置き場。ok が false のときは WebGL が使えない */
export const gfx = {
  ok: false, canvas: null, renderer: null,
  scene: null, camera: null,          // 世界
  lights: null,                       // { hemi, sun, vmHemi, vmSun }（空に合わせて色を変える）
  vmScene: null, vmCamera: null,      // 自分の銃（上から重ねて描く）
};

export function resize() {
  if (!gfx.ok) return;
  const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
  gfx.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
  gfx.renderer.setSize(w, h, false);
  for (const c of [gfx.camera, gfx.vmCamera]) { c.aspect = w / h; c.updateProjectionMatrix(); }
}

export function initScene() {
  const canvas = document.getElementById('view');
  gfx.canvas = canvas;
  if (!canvas) { console.error('canvas#view が見つからない'); return; }
  // 画面いっぱいに広げる（CSS が無くても崩れないように）
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', display: 'block' });

  try {
    gfx.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    gfx.renderer.autoClear = false;     // 世界 → 深度だけ消す → 銃、の順に自分で描く
  } catch (e) {
    console.error('WebGL を始められなかった', e);
    gfx.renderer = null;
  }

  gfx.scene = new THREE.Scene();
  gfx.scene.background = new THREE.Color(SKY_COLOR);
  gfx.scene.fog = new THREE.Fog(SKY_COLOR, FOG_NEAR, FOG_FAR);
  gfx.camera = new THREE.PerspectiveCamera(FOV_BASE, 1, 0.08, 400);
  gfx.camera.rotation.order = 'YXZ';

  const hemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY);
  gfx.scene.add(hemi);
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.position.set(SUN_DIR[0], SUN_DIR[1], SUN_DIR[2]);
  gfx.scene.add(sun);

  gfx.vmScene = new THREE.Scene();
  gfx.vmCamera = new THREE.PerspectiveCamera(VM_FOV, 1, 0.01, 10);
  const vmHemi = new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY);
  gfx.vmScene.add(vmHemi);
  const vmSun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY * 0.8);
  vmSun.position.set(-1, 2, 1.5);
  gfx.vmScene.add(vmSun);
  gfx.lights = { hemi, sun, vmHemi, vmSun };

  if (!gfx.renderer) return;
  gfx.ok = true;
  // 空（既定は快晴）。シェーダーが動かない環境では、空の色に合わせた単色の背景が見える
  const skyName = skyNameFromUrl();
  if (skyName) applySky(gfx, skyName);
  resize();
  window.addEventListener('resize', resize);
}

/** URL に ?svg があるか（WebGL が使えない環境で、形と向きだけ確かめるための簡易描画） */
export const SVG_WANTED = typeof location !== 'undefined' && /[?&]svg\b/.test(location.search);

/**
 * 確認用: WebGL の代わりに、three の SVGRenderer で描く。色と光は本物と違い、とても遅い。
 * initScene() が WebGL を作れなかったあとに呼ぶ。できたら true
 */
export async function initSvgFallback() {
  if (gfx.ok || !gfx.scene) return false;
  try {
    const { SVGRenderer } = await import('/vendor/three-addons/renderers/SVGRenderer.js');
    const r = new SVGRenderer();
    r.autoClear = false;
    r.clearDepth = () => {};
    r.setQuality('low');
    Object.assign(r.domElement.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', display: 'block' });
    gfx.canvas.parentNode.insertBefore(r.domElement, gfx.canvas);
    gfx.canvas.style.display = 'none';
    gfx.scene.fog = null;
    gfx.renderer = r;
    gfx.svg = true;
    gfx.ok = true;
    resize();
    window.addEventListener('resize', resize);
    return true;
  } catch (e) {
    console.error('SVG での簡易描画も始められなかった', e);
    return false;
  }
}
