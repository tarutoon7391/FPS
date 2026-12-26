// 空（リアル寄り）。大気の色・太陽・雲をシェーダー1枚で描き、世界の光と霧の色も空に合わせる。
// 既定は快晴（DEFAULT_SKY）。URL に ?sky=名前 があればその空にする（確認用）。?sky=flat なら今までの単色の空。
// 大気の色の式は、three.js の Sky（Preetham の式）をもとにしている。雲は高さの違う2枚（わた雲・すじ雲）。
import * as THREE from 'three';

// ---- 見た目だけの数値
const DEG = Math.PI / 180;
const CLOUD_TIME_SCALE = 1;              // 雲の流れる速さの倍率
const LIGHT_DIST = 50;                   // 太陽の光を置く距離（向きだけが意味を持つ）
export const DEFAULT_SKY = 'clear';      // 既定の空
const FLAT_SKY = 'flat';                 // ?sky=flat: 空のシェーダーを使わない（単色の空）

/**
 * 空の候補。
 *   sunAz / sunEl: 太陽の方角（0 = -z、90 = +x）と高さ（度）
 *   turbidity / rayleigh / mie / mieG: 大気（にごり、青さ、かすみ、太陽のまわりのにじみ）
 *   exposure / sat: 空の明るさと、色の濃さ
 *   cover: わた雲の量（0〜1）  cirrus: すじ雲の量（0〜1）
 *   cloudLit / cloudShade: 雲の日なたと日かげの色（明るさこみ）
 *   sun / hemi / fog: 世界の光（太陽の色と強さ、空と地面の色と強さ、霧の色）
 */
export const SKY_PRESETS = {
  // 快晴の昼。濃い青、うすいすじ雲だけ
  clear: {
    label: '快晴',
    sunAz: 18, sunEl: 50, turbidity: 2.0, rayleigh: 1.7, mie: 0.004, mieG: 0.82, exposure: 0.27, sat: 2.2,
    cover: 0.0, cirrus: 0.5, cloudScale: 1.0, cloudSoft: 0.16, wind: [0.006, 0.002],
    cloudLit: [1.10, 1.09, 1.07], cloudShade: [0.40, 0.45, 0.55], silver: 0.6, ground: [0.46, 0.56, 0.66],
    sun: { color: 0xfff3dc, intensity: 2.5 }, hemi: { sky: 0xcfe2ff, ground: 0x72695c, intensity: 1.7 }, fog: 0xb9d2ea,
  },
  // 晴れ。わた雲が流れる
  cumulus: {
    label: '晴れ・わた雲',
    sunAz: 18, sunEl: 44, turbidity: 2.6, rayleigh: 1.5, mie: 0.005, mieG: 0.8, exposure: 0.3, sat: 2.1,
    cover: 0.5, cirrus: 0.25, cloudScale: 1.9, cloudSoft: 0.05, wind: [0.010, 0.003],
    cloudLit: [1.18, 1.16, 1.12], cloudShade: [0.30, 0.34, 0.43], silver: 0.9, ground: [0.30, 0.32, 0.34],
    sun: { color: 0xfff1d6, intensity: 2.3 }, hemi: { sky: 0xd6e4fa, ground: 0x72695c, intensity: 1.75 }, fog: 0xbfd3e6,
  },
  // 夕方。低い太陽、雲の下がオレンジ
  dusk: {
    label: '夕方',
    sunAz: 18, sunEl: 9, turbidity: 5.0, rayleigh: 2.4, mie: 0.006, mieG: 0.83, exposure: 0.36, sat: 2.0,
    cover: 0.46, cirrus: 0.55, cloudScale: 1.6, cloudSoft: 0.09, wind: [0.008, 0.002],
    cloudLit: [1.25, 0.62, 0.30], cloudShade: [0.13, 0.12, 0.20], silver: 1.6, ground: [0.20, 0.17, 0.18],
    sun: { color: 0xffb070, intensity: 2.2 }, hemi: { sky: 0xb7b4d8, ground: 0x6a5a52, intensity: 1.35 }, fog: 0xd9b59a,
  },
  // 曇り。一面の雲、影のないやわらかい光
  overcast: {
    label: '曇り',
    sunAz: 18, sunEl: 38, turbidity: 8.0, rayleigh: 0.8, mie: 0.01, mieG: 0.7, exposure: 0.45, sat: 2.0,
    cover: 1.0, cirrus: 0.0, cloudScale: 1.1, cloudSoft: 0.2, wind: [0.012, 0.004],
    cloudLit: [0.80, 0.82, 0.85], cloudShade: [0.30, 0.32, 0.36], silver: 0.5, ground: [0.25, 0.27, 0.29],
    sun: { color: 0xe8eef5, intensity: 0.9 }, hemi: { sky: 0xdfe6ee, ground: 0x6b6a68, intensity: 2.5 }, fog: 0xaab4bf,
  },
  // 厚く暗い雲。切れ間から光がもれる
  storm: {
    label: '厚い雲と切れ間',
    sunAz: 18, sunEl: 24, turbidity: 3.0, rayleigh: 1.4, mie: 0.004, mieG: 0.8, exposure: 0.27, sat: 2.0,
    cover: 0.895, cirrus: 0.0, cloudScale: 1.1, cloudSoft: 0.09, wind: [0.020, 0.006],
    cloudLit: [0.46, 0.46, 0.46], cloudShade: [0.07, 0.075, 0.085], silver: 0.85, ground: [0.16, 0.17, 0.19],
    sun: { color: 0xffe2b8, intensity: 1.5 }, hemi: { sky: 0xb4bfce, ground: 0x5d5b5a, intensity: 1.7 }, fog: 0x8e99a6,
  },
};

/** 使う空の名前。URL の ?sky=名前 があればそれ、無い・知らない名前なら既定。単色の空（?sky=flat）なら null */
export function skyNameFromUrl() {
  if (typeof location === 'undefined') return DEFAULT_SKY;
  const m = /[?&]sky=([a-z0-9_-]+)/i.exec(location.search || '');
  if (m && m[1] === FLAT_SKY) return null;
  return m && SKY_PRESETS[m[1]] ? m[1] : DEFAULT_SKY;
}

const VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    // カメラの位置は無視して向きだけ使い、いちばん奥（far）に置く
    vec4 p = projectionMatrix * vec4((viewMatrix * vec4(position, 0.0)).xyz, 1.0);
    gl_Position = p.xyww;
  }`;

const FRAG = /* glsl */`
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform vec3 uBetaR;
  uniform vec3 uBetaM;
  uniform float uSunE;
  uniform float uMieG;
  uniform float uExposure;
  uniform float uSat;
  uniform vec3 uGround;
  uniform float uCover;
  uniform float uCirrus;
  uniform float uCloudScale;
  uniform float uCloudSoft;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShade;
  uniform float uSilver;
  uniform vec2 uDrift;

  const float PI = 3.141592653589793;
  const float RAYLEIGH_ZENITH = 8.4e3;
  const float MIE_ZENITH = 1.25e3;
  const float SUN_COS = 0.99995667694;
  const vec3 SKY_TINT = vec3(1.0, 0.92, 1.06);   // 緑がかった青を、少し深い青へ寄せる

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
               mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  const mat2 ROT = mat2(0.8, 0.6, -0.6, 0.8);
  float fbm4(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = ROT * p * 2.03 + 11.7; a *= 0.5; }
    return s / 0.9375;
  }
  float fbm6(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = ROT * p * 2.03 + 11.7; a *= 0.5; }
    return s / 0.984375;
  }

  // 大気（Preetham）。dir は正規化ずみ
  vec3 extinction(float cosZenith) {
    float za = acos(max(0.0, cosZenith));
    float inv = 1.0 / (cos(za) + 0.15 * pow(93.885 - za * 180.0 / PI, -1.253));
    return exp(-(uBetaR * RAYLEIGH_ZENITH * inv + uBetaM * MIE_ZENITH * inv));
  }
  vec3 atmosphere(vec3 dir, float cosTheta, out vec3 Fex) {
    Fex = extinction(dir.y);
    float rPhase = 0.05968310366 * (1.0 + pow(cosTheta * 0.5 + 0.5, 2.0));
    float g2 = uMieG * uMieG;
    float mPhase = 0.07957747155 * (1.0 - g2) / pow(1.0 - 2.0 * uMieG * cosTheta + g2, 1.5);
    vec3 scat = (uBetaR * rPhase + uBetaM * mPhase) / (uBetaR + uBetaM);
    vec3 Lin = pow(uSunE * scat * (1.0 - Fex), vec3(1.5));
    Lin *= mix(vec3(1.0), pow(uSunE * scat * Fex, vec3(0.5)), clamp(pow(1.0 - uSunDir.y, 5.0), 0.0, 1.0));
    vec3 c = (Lin + vec3(0.1) * Fex) * 0.04 + vec3(0.0, 0.0003, 0.00075);
    // uSat: 色の濃さ（Preetham の出力はそのままだと白っぽい）
    return pow(c, vec3(uSat / 2.4)) * SKY_TINT;
  }

  float billow4(vec2 p) {
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 4; i++) { s += a * abs(2.0 * vnoise(p) - 1.0); p = ROT * p * 2.07 + 5.3; a *= 0.5; }
    return s / 0.9375;
  }
  // わた雲の濃さ（0〜1 くらい）。大きな配置 × 中くらいのかたまりを、細かいもこもこで削る
  float cumulusDensity(vec2 uv) {
    vec2 warp = vec2(fbm4(uv * 1.3 + 3.1), fbm4(uv * 1.3 + 17.3)) - 0.5;
    float shape = fbm4(uv * 0.42 + warp * 0.22);
    float puffs = fbm6(uv * 1.5 + warp * 0.5);
    float d = shape * 0.6 + puffs * 0.4;
    d -= billow4(uv * 5.0 + warp * 1.2) * 0.11;
    return d;
  }

  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    vec3 dir = normalize(vDir);
    float cosTheta = dot(dir, uSunDir);
    vec3 Fex;
    vec3 sky = atmosphere(vec3(dir.x, max(dir.y, 0.0), dir.z), cosTheta, Fex);
    vec3 sunFex = extinction(uSunDir.y);
    vec3 sunTint = sunFex / max(max(sunFex.r, sunFex.g), max(sunFex.b, 1e-4));
    float sunUp = smoothstep(-0.03, 0.04, uSunDir.y);

    // 太陽の円と、まわりのにじみ
    float disk = smoothstep(SUN_COS, SUN_COS + 0.00002, cosTheta);
    float c01 = max(cosTheta, 0.0);
    // 雲と太陽の色は「画面に出る明るさ」で決めてあるので、空の露出で割っておく
    float inv = 1.0 / uExposure;
    vec3 glare = sunTint * (pow(c01, 2200.0) * 6.0 + pow(c01, 300.0) * 0.5 + pow(c01, 40.0) * 0.09) * sunUp * inv;
    vec3 sunDisk = sunTint * disk * 80.0 * sunUp * inv;

    vec3 col = sky + glare;
    float sunVis = 1.0;   // 雲にかくれていない太陽の割合

    if (dir.y > -0.02) {
      float up = max(dir.y, 0.0);

      // すじ雲（高い所のうすい雲）
      if (uCirrus > 0.001) {
        vec2 cuv = dir.xz / (up + 0.22) * 0.9 + uDrift * 0.35 + 40.0;
        vec2 st = vec2(cuv.x * 0.34 + cuv.y * 0.12, cuv.y * 1.25 - cuv.x * 0.2);
        float w = fbm4(st * 1.4 + 5.0);
        float streak = fbm6(st * vec2(1.6, 4.2) + w * 2.2);
        float patchy = smoothstep(0.38, 0.72, fbm4(cuv * 0.33 + 9.0));
        float ci = smoothstep(0.46, 0.92, streak) * patchy * uCirrus;
        ci *= smoothstep(0.0, 0.2, up);
        vec3 ciCol = (mix(uCloudLit * 0.92, uCloudLit * sunTint * 1.2, 0.5) + sunTint * pow(c01, 10.0) * 0.5 * uSilver) * inv;
        col = mix(col, ciCol, clamp(ci * 0.75, 0.0, 1.0));
        sunVis *= 1.0 - ci * 0.35;
      }

      // わた雲
      if (uCover > 0.001) {
        float dist = 1.0 / (up + 0.085);
        vec2 uv = dir.xz * dist * uCloudScale + uDrift;
        float d = cumulusDensity(uv);
        // cover が 0.8 をこえると切れ間が急に減り、1 で一面の雲になる
        float full = smoothstep(0.8, 1.0, uCover);
        float edge = 0.575 - uCover * 0.26 - max(uCover - 0.8, 0.0) * 1.6;
        float a = smoothstep(edge, edge + uCloudSoft, d);
        if (a > 0.002) {
          // 太陽のほうへ少しずらした所の濃さで、日なたと日かげを決める
          vec2 toSun = normalize(uSunDir.xz + vec2(1e-4)) * (0.10 + 0.16 * (1.0 - uSunDir.y));
          float dSun = cumulusDensity(uv + toSun);
          float thick = clamp((d - max(edge, 0.33)) / 0.17, 0.0, 1.0);
          float sunSide = clamp(0.5 + (d - dSun) * 7.0, 0.0, 1.0);
          // 厚い所（雲の底）は暗く、ふちと太陽の側は明るい
          float lit = clamp(1.0 - thick * thick * 0.95 + (sunSide - 0.5) * 0.9, 0.0, 1.0);
          lit *= 0.55 + 0.45 * sunSide;
          vec3 cc = mix(uCloudShade, uCloudLit, lit);
          // 太陽の近くでは、うすい所が透けて光る。一面の雲では、太陽のあたりがぼんやり明るい
          float thin = 1.0 - thick;
          cc += sunTint * uSilver * (pow(c01, 6.0) * thin * 0.5 + pow(c01, 48.0) * (0.4 + thin) * 1.6 * (1.0 - full * 0.8));
          cc += sunTint * uSilver * full * pow(c01, 3.0) * (0.55 - thick * 0.3);
          cc *= inv;
          // 遠くの雲は空の色にとける（一面の雲では、雲と同じ灰色にとける）
          float haze = 1.0 - exp(-dist * 0.075);
          vec3 farCol = mix(sky * 1.03 + glare * 0.4, (uCloudLit * 0.62 + uCloudShade * 0.38) * inv, full);
          cc = mix(cc, farCol, clamp(haze, 0.0, 1.0) * 0.9);
          a *= smoothstep(-0.02, 0.05, dir.y);
          col = mix(col, cc, a);
          sunVis *= 1.0 - a;
        }
      }
    }
    col += sunDisk * sunVis;

    // 地平線より下は、かすんだ地面の色
    float below = smoothstep(0.0, -0.22, dir.y);
    col = mix(col, uGround * (0.55 + 0.45 * sunUp) * inv, below);

    col = aces(col * uExposure);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
    // 色の段が見えないよう、わずかにざらつかせる
    gl_FragColor.rgb += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

// Preetham の式の定数（three.js の Sky と同じ）
const TOTAL_RAYLEIGH = [5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5];
const MIE_CONST = [1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14];
const SUN_CUTOFF = 1.6110731556870734, SUN_STEEP = 1.5, SUN_EE = 1000;

let mesh = null, drift = null, wind = [0, 0];

function sunDirOf(p) {
  const el = p.sunEl * DEG, az = p.sunAz * DEG;
  return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

/**
 * 空を作って世界に足し、光と霧を空に合わせる。
 * gfx.lights = { hemi, sun, vmHemi, vmSun } があれば、その色と向きも変える。
 */
export function applySky(gfx, name) {
  const p = SKY_PRESETS[name];
  if (!p || !gfx.scene) return false;
  removeSky(gfx);
  const sunDir = sunDirOf(p);
  const betaM = 0.434 * (0.2 * p.turbidity) * 10e-18 * p.mie;
  const sunE = SUN_EE * Math.max(0, 1 - Math.exp(-((SUN_CUTOFF - Math.acos(Math.min(1, Math.max(-1, sunDir.y)))) / SUN_STEEP)));
  drift = new THREE.Vector2(0, 0);
  wind = p.wind;
  const mat = new THREE.ShaderMaterial({
    name: 'SkyDome',
    vertexShader: VERT, fragmentShader: FRAG,
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uBetaR: { value: new THREE.Vector3(...TOTAL_RAYLEIGH).multiplyScalar(p.rayleigh) },
      uBetaM: { value: new THREE.Vector3(...MIE_CONST).multiplyScalar(betaM) },
      uSunE: { value: sunE },
      uMieG: { value: p.mieG },
      uExposure: { value: p.exposure },
      uSat: { value: p.sat },
      uGround: { value: new THREE.Vector3(...p.ground) },
      uCover: { value: p.cover },
      uCirrus: { value: p.cirrus },
      uCloudScale: { value: p.cloudScale },
      uCloudSoft: { value: p.cloudSoft },
      uCloudLit: { value: new THREE.Vector3(...p.cloudLit) },
      uCloudShade: { value: new THREE.Vector3(...p.cloudShade) },
      uSilver: { value: p.silver },
      uDrift: { value: drift },
    },
  });
  mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;          // 不透明なものの最後に描く（見えている空の画素だけ計算する）
  mesh.matrixAutoUpdate = false;
  gfx.scene.add(mesh);

  gfx.scene.background = new THREE.Color(p.fog);
  if (gfx.scene.fog) gfx.scene.fog.color.setHex(p.fog);
  const L = gfx.lights;
  if (L) {
    L.sun.color.setHex(p.sun.color); L.sun.intensity = p.sun.intensity;
    L.sun.position.copy(sunDir).multiplyScalar(LIGHT_DIST);
    L.hemi.color.setHex(p.hemi.sky); L.hemi.groundColor.setHex(p.hemi.ground); L.hemi.intensity = p.hemi.intensity;
    L.vmSun.color.setHex(p.sun.color); L.vmSun.intensity = p.sun.intensity * 0.8;
    L.vmHemi.color.setHex(p.hemi.sky); L.vmHemi.groundColor.setHex(p.hemi.ground); L.vmHemi.intensity = p.hemi.intensity;
  }
  return true;
}

export function removeSky(gfx) {
  if (!mesh) return;
  gfx.scene.remove(mesh);
  mesh.geometry.dispose(); mesh.material.dispose();
  mesh = null;
}

/** 毎フレーム呼ぶ。雲をゆっくり流す */
export function updateSky(dt) {
  if (!mesh) return;
  drift.x += wind[0] * dt * CLOUD_TIME_SCALE;
  drift.y += wind[1] * dt * CLOUD_TIME_SCALE;
}
