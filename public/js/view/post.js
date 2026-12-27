// 画面全体の仕上げ（見た目だけ）。世界と手元の銃をいったん1枚の絵に描き、
// 光のにじみ・色味・コントラスト・周りの暗さ・粒を足してから画面に出す。ゲームの決まりには関わらない。
import * as THREE from 'three';

// ---- 見た目だけの数値
const BLOOM_LEVELS = 3;            // にじみを何段の細かさで作るか（1/4、1/8、1/16）
const BLOOM_FIRST_DIV = 4;         // 最初の段の細かさ（画面の何分の1か）
const MSAA_SAMPLES = 4;            // 絵に描くときのギザギザ消し（WebGL2 のとき）
const SHOULDER_START = 0.9, SHOULDER_END = 1.05;   // 明るすぎる所を白へなだらかに寄せる範囲
// 絵に描くときは、霧の混ざり方が画面へじかに描くときより濃く見える（three は、画面へは表示用の色で、絵へは光の量で霧を混ぜる）。
// 遠くが白っぽくなりすぎないように、仕上げを使う間は霧を遠くへずらす
const FOG_NEAR_SCALE = 1.15, FOG_FAR_SCALE = 1.4;

/**
 * 仕上げの種類。
 *   exposure: 明るさの倍率 / contrast: 明暗の差（0 で元のまま）/ saturation: あざやかさ（1 で元のまま）
 *   shadows・highlights: 暗い所・明るい所に掛ける色 / fade: 黒を少し浮かせる量
 *   bloom: 光のにじみの強さ、bloomThreshold: にじみ始める明るさ
 *   vignette: 画面の周りの暗さ / grain: 粒 / aberration: 画面の端の色ずれ / sharpen: 輪郭の強さ
 */
export const POST_STYLES = {
  natural: {
    label: 'ひかえめ',
    exposure: 1.0, contrast: 0.22, saturation: 1.04, shadows: [0.97, 1.0, 1.05], highlights: [1.03, 1.0, 0.96], fade: 0.0,
    bloom: 0.5, bloomThreshold: 0.92, vignette: 0.24, grain: 0.012, aberration: 0.0, sharpen: 0.15,
  },
  vivid: {
    label: 'くっきり・あざやか',
    exposure: 1.04, contrast: 0.42, saturation: 1.22, shadows: [0.98, 1.0, 1.04], highlights: [1.02, 1.0, 0.98], fade: 0.0,
    bloom: 0.5, bloomThreshold: 0.93, vignette: 0.18, grain: 0.0, aberration: 0.0, sharpen: 0.5,
  },
  cinema: {
    label: '映画ふう',
    exposure: 0.98, contrast: 0.36, saturation: 0.94, shadows: [0.86, 1.0, 1.12], highlights: [1.1, 1.0, 0.86], fade: 0.03,
    bloom: 0.9, bloomThreshold: 0.9, vignette: 0.46, grain: 0.03, aberration: 0.0016, sharpen: 0.1,
  },
  dry: {
    label: '乾いた色',
    exposure: 1.0, contrast: 0.5, saturation: 0.66, shadows: [0.96, 1.0, 1.03], highlights: [1.02, 1.01, 0.97], fade: 0.02,
    bloom: 0.4, bloomThreshold: 0.93, vignette: 0.34, grain: 0.022, aberration: 0.0006, sharpen: 0.4,
  },
  warm: {
    label: 'あたたかい光',
    exposure: 1.03, contrast: 0.28, saturation: 1.08, shadows: [1.02, 0.98, 1.0], highlights: [1.09, 1.0, 0.89], fade: 0.01,
    bloom: 1.0, bloomThreshold: 0.89, vignette: 0.3, grain: 0.012, aberration: 0.0, sharpen: 0.12,
  },
};

/** いつも使う仕上げ */
export const POST_DEFAULT = 'dry';
/** URL でこう書くと、仕上げを使わない（今までどおり画面へじかに描く。重いときの逃げ道） */
const POST_OFF = 'off';

/**
 * 使う仕上げの名前。ふだんは POST_DEFAULT。
 * URL の ?post=名前 で自分の画面だけ切りかえられる（?post=off なら null = 仕上げ無し）
 */
export function postStyleName() {
  if (typeof location === 'undefined') return POST_DEFAULT;
  const m = /[?&]post=([a-z]+)/.exec(location.search || '');
  if (!m) return POST_DEFAULT;
  if (m[1] === POST_OFF) return null;
  return POST_STYLES[m[1]] ? m[1] : POST_DEFAULT;
}

const VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// 明るい所だけを取り出して、小さい絵に縮める
const FRAG_BRIGHT = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold;
  void main() {
    vec3 c = (texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
            + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb) * 0.25;
    c = min(c, vec3(4.0));
    // しきいを少し超えただけの広い面（明るい空や壁）はほとんどにじませず、白に近い所ほど強くにじませる
    float l = max(c.r, max(c.g, c.b));
    float t = clamp((l - uThreshold) / max(1.0 - uThreshold, 1e-3), 0.0, 3.0);
    gl_FragColor = vec4(c * t * t, 1.0);
  }
`;

// 半分に縮める
const FRAG_DOWN = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tSrc; uniform vec2 uTexel;
  void main() {
    gl_FragColor = vec4((texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
                       + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb) * 0.25, 1.0);
  }
`;

// 1方向のぼかし（縦と横の2回に分けてかける）
const FRAG_BLUR = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tSrc; uniform vec2 uDir;
  void main() {
    vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
    c += (texture2D(tSrc, vUv + uDir * 1.3846153846).rgb + texture2D(tSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
    c += (texture2D(tSrc, vUv + uDir * 3.2307692308).rgb + texture2D(tSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
    gl_FragColor = vec4(c, 1.0);
  }
`;

// 仕上げ: にじみを足し、色を整えて、画面に出す色（sRGB）に直す
const FRAG_FINAL = /* glsl */`
  varying vec2 vUv;
  uniform sampler2D tScene; uniform sampler2D tBloom0; uniform sampler2D tBloom1; uniform sampler2D tBloom2;
  uniform vec2 uTexel; uniform float uTime;
  uniform float uExposure; uniform float uContrast; uniform float uSaturation; uniform vec3 uShadows; uniform vec3 uHighlights; uniform float uFade;
  uniform float uBloom; uniform float uVignette; uniform float uGrain; uniform float uAberration; uniform float uSharpen;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  vec3 toDisplay(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }
  // 明るすぎる所を、白へなだらかに寄せる（にじみを足した所が、べったり白く飛ばないように）
  vec3 shoulder(vec3 x) {
    vec3 over = max(x - ${SHOULDER_START.toFixed(3)}, vec3(0.0));
    vec3 soft = ${SHOULDER_START.toFixed(3)} + ${(SHOULDER_END - SHOULDER_START).toFixed(3)} * (1.0 - exp(-over / ${(SHOULDER_END - SHOULDER_START).toFixed(3)}));
    return mix(x, soft, step(vec3(${SHOULDER_START.toFixed(3)}), x));
  }

  void main() {
    vec2 d = vUv - 0.5;
    float r2 = dot(d, d) * 4.0;
    // 画面の端の色ずれ
    vec3 c = texture2D(tScene, vUv).rgb;
    if (uAberration > 0.0) {
      vec2 off = d * uAberration * (0.3 + r2);
      c.r = texture2D(tScene, vUv + off).r;
      c.b = texture2D(tScene, vUv - off).b;
    }
    // 輪郭を少し立てる
    if (uSharpen > 0.0) {
      vec3 around = (texture2D(tScene, vUv + vec2(uTexel.x, 0.0)).rgb + texture2D(tScene, vUv - vec2(uTexel.x, 0.0)).rgb
                   + texture2D(tScene, vUv + vec2(0.0, uTexel.y)).rgb + texture2D(tScene, vUv - vec2(0.0, uTexel.y)).rgb) * 0.25;
      c = max(c + (c - around) * uSharpen, vec3(0.0));
    }
    // 光のにじみ
    vec3 bloom = texture2D(tBloom0, vUv).rgb * 0.3 + texture2D(tBloom1, vUv).rgb * 0.35 + texture2D(tBloom2, vUv).rgb * 0.35;
    c += bloom * uBloom;
    c *= uExposure;

    vec3 g = shoulder(toDisplay(c));
    // 明暗の差（色あいは変えず、明るさだけ S 字に）
    float l = dot(g, vec3(0.2126, 0.7152, 0.0722));
    float l2 = mix(l, l * l * (3.0 - 2.0 * l), uContrast);
    g *= l2 / max(l, 1e-4);
    // あざやかさ
    g = mix(vec3(l2), g, uSaturation);
    // 暗い所と明るい所の色
    g *= mix(uShadows, uHighlights, smoothstep(0.05, 0.85, l2));
    // 黒を少し浮かせる
    g = g * (1.0 - uFade) + uFade;
    // 周りを暗く
    float edge = smoothstep(0.45, 1.3, length(d * vec2(1.15, 1.0)) * 1.6);
    g *= 1.0 - uVignette * edge;
    // 粒
    float n = hash12(gl_FragCoord.xy + fract(uTime) * 311.7) - 0.5;
    g += n * uGrain * (1.0 - 0.6 * l2);
    g += (hash12(gl_FragCoord.xy * 1.37 + 7.0) - 0.5) / 255.0;
    gl_FragColor = vec4(clamp(g, 0.0, 1.0), 1.0);
  }
`;

let post = null;      // { style, scene, levels, quad, mats, size, time, cam, fog, checked } か null

const makeTarget = (w, h, type, o = {}) => new THREE.WebGLRenderTarget(w, h, {
  type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  depthBuffer: !!o.depth, stencilBuffer: false, samples: o.samples || 0, generateMipmaps: false,
});

function sizes(r) {
  const v = r.getDrawingBufferSize(new THREE.Vector2());
  return { w: Math.max(1, Math.round(v.x)), h: Math.max(1, Math.round(v.y)) };
}

function levelSize(size, i) {
  const div = BLOOM_FIRST_DIV * 2 ** i;
  return { w: Math.max(2, Math.round(size.w / div)), h: Math.max(2, Math.round(size.h / div)) };
}

/**
 * 仕上げを始める。name = POST_STYLES の名前。できたら true。
 * 明るさを細かく持てる絵（浮動小数の描き先）が使えない環境では、何もせず false（今までどおり画面へじかに描く）
 */
export function initPost(gfx, name) {
  const style = POST_STYLES[name], r = gfx.renderer;
  if (!style || !r || gfx.svg || !r.getContext) return false;
  const gl = r.getContext();
  const gl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
  let type = null;
  if (gl2) { if (r.extensions.has('EXT_color_buffer_float')) type = THREE.HalfFloatType; }
  else if (r.extensions.has('OES_texture_float') && r.extensions.has('OES_texture_float_linear')) type = THREE.FloatType;
  if (type === null) return false;

  const size = sizes(r);
  const scene = makeTarget(size.w, size.h, type, { depth: true, samples: gl2 ? MSAA_SAMPLES : 0 });
  const levels = [];
  for (let i = 0; i < BLOOM_LEVELS; i++) {
    const s = levelSize(size, i);
    levels.push({ a: makeTarget(s.w, s.h, type), b: makeTarget(s.w, s.h, type) });
  }
  const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, fog: false });
  const mats = {
    bright: mat(FRAG_BRIGHT, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: style.bloomThreshold } }),
    down: mat(FRAG_DOWN, { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() } }),
    blur: mat(FRAG_BLUR, { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } }),
    final: mat(FRAG_FINAL, {
      tScene: { value: scene.texture }, tBloom0: { value: levels[0].a.texture }, tBloom1: { value: levels[1].a.texture }, tBloom2: { value: levels[2].a.texture },
      uTexel: { value: new THREE.Vector2(1 / size.w, 1 / size.h) }, uTime: { value: 0 },
      uExposure: { value: style.exposure }, uContrast: { value: style.contrast }, uSaturation: { value: style.saturation },
      uShadows: { value: new THREE.Vector3(...style.shadows) }, uHighlights: { value: new THREE.Vector3(...style.highlights) }, uFade: { value: style.fade },
      uBloom: { value: style.bloom }, uVignette: { value: style.vignette }, uGrain: { value: style.grain }, uAberration: { value: style.aberration }, uSharpen: { value: style.sharpen },
    }),
  };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mats.final);
  quad.frustumCulled = false;
  post = { style, scene, levels, quad, mats, size, time: 0, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), fog: null, checked: false };
  const fog = gfx.scene && gfx.scene.fog;
  if (fog && fog.isFog) { post.fog = { fog, near: fog.near, far: fog.far }; fog.near *= FOG_NEAR_SCALE; fog.far *= FOG_FAR_SCALE; }
  return true;
}

/** 画面の大きさが変わっていたら、描き先の絵も合わせる */
function fit(r) {
  const s = sizes(r);
  if (s.w === post.size.w && s.h === post.size.h) return;
  post.size = s;
  post.scene.setSize(s.w, s.h);
  post.levels.forEach((lv, i) => { const q = levelSize(s, i); lv.a.setSize(q.w, q.h); lv.b.setSize(q.w, q.h); });
  post.mats.final.uniforms.uTexel.value.set(1 / s.w, 1 / s.h);
}

/** 1フレームの描き始め。仕上げを使うなら、描き先を絵に切りかえて true を返す（このあと世界と銃を、いつもどおり描く） */
export function beginPost(gfx) {
  if (!post) return false;
  const r = gfx.renderer;
  fit(r);
  r.setRenderTarget(post.scene);
  if (!post.checked) {
    // 最初の1回だけ: この環境で、絵に描けるかを確かめる。だめなら片づけて、今までどおり画面へじかに描く
    const gl = r.getContext();
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      r.setRenderTarget(null);
      disposePost();
      return false;
    }
  }
  return true;
}

/** 仕上げのシェーダーのどれかが、この環境で動かなかったか（three が最初に使ったときに調べた結果を読む） */
function shaderBroken(r) {
  for (const m of Object.values(post.mats)) {
    const program = r.properties.get(m).currentProgram;
    if (program && program.diagnostics && program.diagnostics.runnable === false) return true;
  }
  return false;
}

/** 1フレームの描き終わり。描いた絵に、にじみと色味を足して画面に出す */
export function endPost(gfx, dt) {
  if (!post) return;
  const r = gfx.renderer, { quad, mats, levels, cam } = post;
  const pass = (material, target) => { quad.material = material; r.setRenderTarget(target); r.render(quad, cam); };
  const blur = (lv) => {
    const u = mats.blur.uniforms;
    u.tSrc.value = lv.a.texture; u.uDir.value.set(1 / lv.a.width, 0); pass(mats.blur, lv.b);
    u.tSrc.value = lv.b.texture; u.uDir.value.set(0, 1 / lv.a.height); pass(mats.blur, lv.a);
  };
  // 明るい所を取り出す → 縮めながらぼかす
  mats.bright.uniforms.tSrc.value = post.scene.texture;
  mats.bright.uniforms.uTexel.value.set(1 / post.size.w, 1 / post.size.h);
  pass(mats.bright, levels[0].a);
  blur(levels[0]);
  for (let i = 1; i < levels.length; i++) {
    mats.down.uniforms.tSrc.value = levels[i - 1].a.texture;
    mats.down.uniforms.uTexel.value.set(1 / levels[i - 1].a.width, 1 / levels[i - 1].a.height);
    pass(mats.down, levels[i].a);
    blur(levels[i]);
  }
  post.time += dt || 0;
  mats.final.uniforms.uTime.value = post.time;
  pass(mats.final, null);
  if (!post.checked) {
    // 最初の1回だけ: シェーダーが動かなかったら、次のフレームから画面へじかに描く
    post.checked = true;
    if (shaderBroken(r)) disposePost();
  }
}

/** 片づける（今までどおり、画面へじかに描くようになる） */
export function disposePost() {
  if (!post) return;
  post.scene.dispose();
  for (const lv of post.levels) { lv.a.dispose(); lv.b.dispose(); }
  for (const m of Object.values(post.mats)) m.dispose();
  post.quad.geometry.dispose();
  if (post.fog) { post.fog.fog.near = post.fog.near; post.fog.fog.far = post.fog.far; }
  post = null;
}
