// @ts-check
// rev27, the Rich look (Ham, Jan 2: "a heavy graphics pass"): the world is
// drawn into an offscreen picture first, then finished in a few cheap passes:
//
//  - bloom: fires, lanterns, glints, crystals and spells bleed light into the
//    air around them (a bright pass at half size, blurred down to 1/16 and
//    back up, the dual filter: a handful of taps a pass),
//  - shade where things meet (ambient occlusion from the depth picture, at
//    half size): the foot of a wall, under the eaves, between roots,
//  - a grade: the valley's dusk palette (Ham's purples and brass) in the
//    shadows and warm light on top, a little less of the loud greens, the
//    corners darkened a touch, and a whisper of noise so the fog never bands.
//
// All of it is off on Full and Lite, which draw straight to the screen as
// before. If the device cannot make these pictures, Rich quietly falls back
// to drawing straight to the screen too.

const FSQ = `#version 300 es
out vec2 vUv;
void main(){
  // one triangle that covers the screen
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// the bright parts only, with a soft knee, into half size (four bilinear taps)
const BRIGHT = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPx;
uniform vec2 uThr;
out vec4 o;
vec3 pick(vec3 c){
  // brightness that lets a saturated glow through but not a sunlit meadow
  float l = max(dot(c, vec3(0.299, 0.587, 0.114)) * 1.2, max(c.r, max(c.g, c.b)) - 0.08);
  float s = clamp(l - uThr.x + uThr.y, 0.0, 2.0 * uThr.y);
  s = s * s / (4.0 * uThr.y + 1e-4);
  return c * max(s, l - uThr.x) / max(l, 1e-4);
}
void main(){
  vec3 c = pick(texture(uTex, vUv + uPx * vec2(-1.0, -1.0)).rgb) + pick(texture(uTex, vUv + uPx * vec2(1.0, -1.0)).rgb)
         + pick(texture(uTex, vUv + uPx * vec2(-1.0, 1.0)).rgb) + pick(texture(uTex, vUv + uPx * vec2(1.0, 1.0)).rgb);
  o = vec4(c * 0.25, 1.0);
}`;

const DOWN = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPx;
out vec4 o;
void main(){
  vec3 c = texture(uTex, vUv).rgb * 4.0;
  c += texture(uTex, vUv + uPx * vec2(-1.0, -1.0)).rgb + texture(uTex, vUv + uPx * vec2(1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uPx * vec2(-1.0, 1.0)).rgb + texture(uTex, vUv + uPx * vec2(1.0, 1.0)).rgb;
  o = vec4(c / 8.0, 1.0);
}`;

const UP = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uPx;
out vec4 o;
void main(){
  vec3 c = texture(uTex, vUv + uPx * vec2(-2.0, 0.0)).rgb + texture(uTex, vUv + uPx * vec2(2.0, 0.0)).rgb
         + texture(uTex, vUv + uPx * vec2(0.0, -2.0)).rgb + texture(uTex, vUv + uPx * vec2(0.0, 2.0)).rgb;
  c += (texture(uTex, vUv + uPx * vec2(-1.0, -1.0)).rgb + texture(uTex, vUv + uPx * vec2(1.0, -1.0)).rgb
      + texture(uTex, vUv + uPx * vec2(-1.0, 1.0)).rgb + texture(uTex, vUv + uPx * vec2(1.0, 1.0)).rgb) * 2.0;
  o = vec4(c / 12.0, 1.0);
}`;

// Ambient occlusion from depth alone (after McGuire's "alchemy" AO): points
// close by that stand in front of the surface darken it. Half size, eight
// taps on a turning spiral, softened when it is put on the picture.
const AO = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDepth;
uniform vec2 uNF;
uniform vec2 uTan;
uniform vec2 uProj;
uniform vec2 uSize;
uniform vec2 uFull;
uniform float uR;
uniform vec2 uFade;
out vec4 o;
float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }
// on the depth picture's own texel centres, so position and depth agree (no steps on open ground)
vec3 pos(vec2 uv){ uv = (floor(uv * uFull) + 0.5) / uFull; float z = lin(texture(uDepth, uv).r); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
void main(){
  float d = texture(uDepth, vUv).r;
  if (d >= 0.9999) { o = vec4(1.0); return; }
  vec3 P = pos(vUv);
  float z = -P.z;
  if (z > uFade.y) { o = vec4(1.0); return; }
  // the surface's facing, from neighbours a few texels off each way (a wide
  // step, because depth comes in small steps and one texel can read flat),
  // keeping the side that agrees better with this point (clean at edges)
  vec2 px = 4.0 / uFull;
  vec3 r = pos(vUv + vec2(px.x, 0.0)) - P, l = P - pos(vUv - vec2(px.x, 0.0));
  vec3 u = pos(vUv + vec2(0.0, px.y)) - P, dn = P - pos(vUv - vec2(0.0, px.y));
  vec3 ddx = abs(r.z - l.z) < 0.05 * z ? (r + l) * 0.5 : abs(r.z) < abs(l.z) ? r : l;
  vec3 ddy = abs(u.z - dn.z) < 0.05 * z ? (u + dn) * 0.5 : abs(u.z) < abs(dn.z) ? u : dn;
  vec3 N = normalize(cross(ddx, ddy));
  // the tap circle: uR metres at this depth, on the screen
  vec2 rad = uR * uProj / (2.0 * z);
  // four turns of the spiral on a 2 x 2 pattern, which the soft look-up on the picture averages away
  vec2 cell = mod(floor(gl_FragCoord.xy), 2.0);
  float a0 = (cell.x * 2.0 + cell.y) * 0.6;
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) / 8.0;
    float a = a0 + float(i) * 2.3999632;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * rad * t;
    vec3 v = pos(uv) - P;
    float vv = dot(v, v);
    // further than the circle's reach in depth: it does not count (no dark halos round heads)
    float w = 1.0 - smoothstep(uR * uR * 0.6, uR * uR * 1.4, vv);
    sum += w * max(0.0, dot(v, N) - 0.004 * z) / (vv + 0.05);
  }
  float ao = max(0.0, 1.0 - sum * 0.45);
  ao = ao * ao;
  ao = mix(ao, 1.0, smoothstep(uFade.x, uFade.y, z));
  o = vec4(vec3(ao), 1.0);
}`;

const COMP = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uAO;
uniform sampler2D uDepth;
uniform vec2 uPx;
uniform vec2 uNF;
uniform float uInk;
uniform vec2 uAOPx;
uniform float uAOK;
uniform float uBloomK;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSat;
uniform float uGreen;
uniform float uCon;
uniform float uVig;
uniform float uTime;
uniform float uDebug;
out vec4 o;
float lin(float d){ float z = d * 2.0 - 1.0; return 2.0 * uNF.x * uNF.y / (uNF.y + uNF.x - z * (uNF.y - uNF.x)); }
void main(){
  vec3 c = texture(uScene, vUv).rgb;
  if (uDebug > 0.5) { o = vec4(uDebug > 1.5 ? texture(uBloom, vUv).rgb : texture(uAO, vUv).rrr, 1.0); return; }
  if (uAOK > 0.0) {
    // each look-up lands where four texels meet, so it is their even average
    // (which takes out the 2 x 2 turn pattern), and four of those blend smoothly
    vec2 q = vUv / uAOPx * 0.5 - 0.5, b = floor(q), f = fract(q);
    float s00 = texture(uAO, (b * 2.0 + 1.0) * uAOPx).r, s10 = texture(uAO, ((b + vec2(1.0, 0.0)) * 2.0 + 1.0) * uAOPx).r;
    float s01 = texture(uAO, ((b + vec2(0.0, 1.0)) * 2.0 + 1.0) * uAOPx).r, s11 = texture(uAO, ((b + 1.0) * 2.0 + 1.0) * uAOPx).r;
    float ao = mix(mix(s00, s10, f.x), mix(s01, s11, f.x), f.y);
    c *= mix(1.0, ao, uAOK);
  }
  if (uInk > 0.0) {
    // a fine line of ink where something stands in front of what is behind
    // it, like a storybook's pen line, fading into the distance
    float zc = lin(texture(uDepth, vUv).r);
    float zn = max(max(lin(texture(uDepth, vUv + vec2(uPx.x, 0.0)).r), lin(texture(uDepth, vUv - vec2(uPx.x, 0.0)).r)),
                   max(lin(texture(uDepth, vUv + vec2(0.0, uPx.y)).r), lin(texture(uDepth, vUv - vec2(0.0, uPx.y)).r)));
    float e = smoothstep(0.025, 0.07, (zn - zc) / zc) * (1.0 - smoothstep(uNF.y * 0.2, uNF.y * 0.32, zc));
    c = mix(c, c * 0.32 + vec3(0.03, 0.02, 0.05), e * uInk);
  }
  c += texture(uBloom, vUv).rgb * uBloomK;
  // the grade: the loud greens brought down a little, a touch less colour
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  float green = clamp((c.g - max(c.r, c.b)) * 3.0, 0.0, 1.0);
  c = mix(vec3(l), c, uSat * (1.0 - uGreen * green));
  // a gentle S for depth, dusk in the shadows, warm light on top
  c = clamp(c, 0.0, 1.5);
  vec3 s = c * c * (3.0 - 2.0 * min(c, 1.0));
  c = mix(c, s, uCon);
  float shade = 1.0 - smoothstep(0.0, 0.55, l);
  c = c * mix(vec3(1.0), uGain, smoothstep(0.35, 1.0, l)) + uLift * shade;
  // corners a little darker
  vec2 q = vUv - 0.5;
  c *= 1.0 - uVig * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
  // a whisper of noise so gradients never band
  float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) / 255.0;
  o = vec4(c, 1.0);
}`;

/** Post shader sources, for tests. */
export const POST_SHADERS = { FSQ, BRIGHT, DOWN, UP, AO, COMP };

/** What the grade does with a given place and hour (the scene fills it in each frame). */
export function defaultGrade() {
  return { lift: [0.028, 0.018, 0.045], gain: [1.05, 1.0, 0.92], sat: 0.96, green: 0.22, con: 0.18, vig: 0.28, bloom: 0.75, thr: 0.68, ao: 0.55, ink: 0.55, debug: 0 };
}

export class Post {
  /**
   * @param {WebGL2RenderingContext} gl
   * @param {(vs:string, fs:string)=>{p:any,u:any}} program
   */
  constructor(gl, program) {
    this.gl = gl;
    this.bright = program(FSQ, BRIGHT);
    this.down = program(FSQ, DOWN);
    this.up = program(FSQ, UP);
    this.comp = program(FSQ, COMP);
    /** @type {{p:any,u:any}|null} */
    this.aoProg = null;
    try { this.aoProg = program(FSQ, AO); } catch (e) { console.warn('ambient occlusion unavailable', e); }
    this.vao = gl.createVertexArray();
    this.w = 0; this.h = 0;
    /** multisample samples in use (0 = none) */
    this.samples = 0;
    /** @type {any} */
    this.t = null;
    /** set when the pictures could not be made: draw straight to the screen */
    this.broken = false;
    /** ambient occlusion on (depth textures and the AO shader both work) */
    this.aoOn = !!this.aoProg;
  }

  /** A colour texture of this size, linear and clamped. */
  tex(w, h) {
    const gl = this.gl;
    const t = /** @type {WebGLTexture} */ (gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  fbo(colorTex, depthTex = null) {
    const gl = this.gl;
    const f = /** @type {WebGLFramebuffer} */ (gl.createFramebuffer());
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colorTex, 0);
    if (depthTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depthTex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) throw new Error('framebuffer incomplete');
    return f;
  }

  free() {
    const gl = this.gl, t = this.t;
    if (!t) return;
    for (const x of t.texs) gl.deleteTexture(x);
    for (const x of t.fbos) gl.deleteFramebuffer(x);
    for (const x of t.rbs) gl.deleteRenderbuffer(x);
    this.t = null;
  }

  /** Make (or remake) the pictures for a screen of w × h pixels. False if they cannot be made. */
  ensure(w, h) {
    if (this.broken) return false;
    if (this.t && this.w === w && this.h === h) return true;
    this.free();
    const gl = this.gl;
    const texs = [], fbos = [], rbs = [];
    try {
      const max = gl.getParameter(gl.MAX_SAMPLES) || 0;
      // big screens get fewer samples: the picture is sharp enough already
      const want = w * h > 2.2e6 ? 2 : 4;
      const samples = Math.min(want, max);
      // the picture the world is drawn into: multisampled if it can be, resolved into a texture to read
      const color = this.tex(w, h); texs.push(color);
      const depth = /** @type {WebGLTexture} */ (gl.createTexture()); texs.push(depth);
      gl.bindTexture(gl.TEXTURE_2D, depth);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, w, h);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const resolve = this.fbo(color, depth); fbos.push(resolve);
      let draw = resolve;
      if (samples > 0) {
        const rc = /** @type {WebGLRenderbuffer} */ (gl.createRenderbuffer()); rbs.push(rc);
        gl.bindRenderbuffer(gl.RENDERBUFFER, rc);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
        const rd = /** @type {WebGLRenderbuffer} */ (gl.createRenderbuffer()); rbs.push(rd);
        gl.bindRenderbuffer(gl.RENDERBUFFER, rd);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
        draw = /** @type {WebGLFramebuffer} */ (gl.createFramebuffer()); fbos.push(draw);
        gl.bindFramebuffer(gl.FRAMEBUFFER, draw);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (!ok) throw new Error('multisample framebuffer incomplete');
      }
      // the bloom chain: 1/2, 1/4, 1/8, 1/16
      const levels = [];
      for (let i = 1; i <= 4; i++) {
        const lw = Math.max(1, w >> i), lh = Math.max(1, h >> i);
        const t = this.tex(lw, lh); texs.push(t);
        const f = this.fbo(t); fbos.push(f);
        levels.push({ t, f, w: lw, h: lh });
      }
      const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
      const aoT = this.tex(aw, ah); texs.push(aoT);
      const aoF = this.fbo(aoT); fbos.push(aoF);
      this.t = { color, depth, resolve, draw, levels, aoT, aoF, aw, ah, texs, fbos, rbs };
      this.samples = samples;
      this.w = w; this.h = h;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return true;
    } catch (e) {
      console.warn('Rich look unavailable on this device, drawing straight to the screen', e);
      this.t = { texs, fbos, rbs };
      this.free();
      this.broken = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
  }

  /** The framebuffer the world is drawn into this frame. */
  target() { return this.t ? this.t.draw : null; }

  pass(prog, fbo, w, h, tex, px) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(prog.u.uTex, 0);
    if (px && prog.u.uPx) gl.uniform2f(prog.u.uPx, px[0], px[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /**
   * Finish the frame onto the screen.
   * @param {ReturnType<typeof defaultGrade>} g
   * @param {{near:number, far:number, tanX:number, tanY:number, time:number}} cam
   * @param {{drawCalls:number}} stats
   */
  finish(g, cam, stats) {
    const gl = this.gl, T = this.t;
    if (!T) return;
    const W = this.w, H = this.h;
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(this.vao);
    const needDepth = (this.aoOn && g.ao > 0) || g.ink > 0;
    // resolve the multisampled picture (colour and depth) into textures
    if (T.draw !== T.resolve) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.draw);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.resolve);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT | (needDepth ? gl.DEPTH_BUFFER_BIT : 0), gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    }
    const L = T.levels;
    // bloom: bright parts down the chain and back up
    if (g.bloom > 0) {
      gl.useProgram(this.bright.p);
      gl.uniform2f(this.bright.u.uThr, g.thr, 0.18);
      this.pass(this.bright, L[0].f, L[0].w, L[0].h, T.color, [0.5 / W, 0.5 / H]);
      for (let i = 1; i < L.length; i++) this.pass(this.down, L[i].f, L[i].w, L[i].h, L[i - 1].t, [1 / L[i - 1].w, 1 / L[i - 1].h]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = L.length - 1; i > 0; i--) this.pass(this.up, L[i - 1].f, L[i - 1].w, L[i - 1].h, L[i].t, [0.5 / L[i].w, 0.5 / L[i].h]);
      gl.disable(gl.BLEND);
      stats.drawCalls += 7;
    }
    const aoK = this.aoOn && g.ao > 0 ? g.ao : 0;
    if (aoK > 0 && this.aoProg) {
      const A = this.aoProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.aoF);
      gl.viewport(0, 0, T.aw, T.ah);
      gl.useProgram(A.p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, T.depth);
      gl.uniform1i(A.u.uDepth, 0);
      gl.uniform2f(A.u.uNF, cam.near, cam.far);
      gl.uniform2f(A.u.uTan, cam.tanX, cam.tanY);
      gl.uniform2f(A.u.uProj, 1 / cam.tanX, 1 / cam.tanY);
      gl.uniform2f(A.u.uSize, T.aw, T.ah);
      gl.uniform2f(A.u.uFull, W, H);
      gl.uniform1f(A.u.uR, 1.8);
      gl.uniform2f(A.u.uFade, cam.far * 0.2, cam.far * 0.3);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      stats.drawCalls++;
    }
    // onto the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, W, H);
    const C = this.comp;
    gl.useProgram(C.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.color); gl.uniform1i(C.u.uScene, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, L[0].t); gl.uniform1i(C.u.uBloom, 1);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.aoT); gl.uniform1i(C.u.uAO, 2);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, T.depth); gl.uniform1i(C.u.uDepth, 3);
    gl.uniform2f(C.u.uPx, 1.5 / W, 1.5 / H);
    gl.uniform2f(C.u.uNF, cam.near, cam.far);
    gl.uniform1f(C.u.uInk, needDepth ? g.ink : 0);
    gl.uniform2f(C.u.uAOPx, 1 / T.aw, 1 / T.ah);
    gl.uniform1f(C.u.uAOK, aoK);
    gl.uniform1f(C.u.uBloomK, g.bloom);
    gl.uniform3fv(C.u.uLift, g.lift);
    gl.uniform3fv(C.u.uGain, g.gain);
    gl.uniform1f(C.u.uSat, g.sat);
    gl.uniform1f(C.u.uGreen, g.green);
    gl.uniform1f(C.u.uCon, g.con);
    gl.uniform1f(C.u.uVig, g.vig);
    gl.uniform1f(C.u.uTime, cam.time);
    gl.uniform1f(C.u.uDebug, g.debug || 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    stats.drawCalls++;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
  }
}
