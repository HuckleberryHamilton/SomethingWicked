// @ts-check
// Tiny WebGL2 renderer: one lit program for flat-shaded meshes (and a
// variant of it with the see-through cutaway), one additive point-sprite
// program for particles. No dependencies.
// rev27: on Rich, the frame goes through post.js before the screen.

import { Post, defaultGrade } from './post.js';
export { defaultGrade };

/**
 * How far (m, at the player's depth) the centre of the see-through circle is
 * lifted up the screen from the player, toward the camera along the sight
 * line. Small, so the player sits just below the middle of the circle with a
 * little more opening ahead (up the screen) than behind (Ham asked for the
 * circle a little lower, Dec 13). The ground and anything below the knees
 * stay solid either way. The circle's radius is cutR.
 */
export const CUT_LIFT = 2.0;

const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aCol;
layout(location=3) in float aSway;
uniform mat4 uVP;
uniform mat4 uM;
uniform mat4 uLVP;
uniform float uTime;
uniform float uWind;
out vec3 vCol;
out vec3 vN;
out vec3 vW;
out vec4 vL;
out float vCut;
out float vSw;
out float vMat;
void main(){
  vec4 w = uM * vec4(aPos, 1.0);
  // sway carries the cutaway mark too: 8 and up means "may dissolve"
  float cut = step(7.5, aSway);
  float aSw = aSway - cut * 8.0;
  vCut = cut;
  vSw = max(aSw, 0.0);
  // below zero it is not sway but what the thing is made of (geo.js shine, glow)
  vMat = max(-aSw, 0.0);
  // wind: two slow waves and a flutter, stronger the higher up a leaf is
  if (aSw > 0.0) {
    float ph = w.x * 0.21 + w.z * 0.17;
    float g = sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.7 + ph * 2.3) * 0.3 + sin(uTime * 7.1 + w.x * 1.7) * 0.1;
    w.x += g * aSw * 0.085 * uWind;
    w.z += (sin(uTime * 1.1 + ph * 1.3) * 0.5) * aSw * 0.05 * uWind;
  }
  vN = mat3(uM) * aNor;
  vCol = aCol;
  vW = w.xyz;
  vL = uLVP * w;
  gl_Position = uVP * w;
}`;

// Lit shader: sun (with an optional shadow map), sky hemisphere, up to four
// point lights (fires, lanterns, glows), a rim of sky light on silhouettes,
// tint for hit flashes, distance fog, and a gentle filmic tone curve.
const FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vCol;
in vec3 vN;
in vec3 vW;
in vec4 vL;
in float vCut;
in float vSw;
in float vMat;
uniform float uDetail;
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uCam;
uniform vec4 uTint;
uniform vec3 uFog;
uniform vec2 uFogR;
uniform float uLit;
uniform float uAlpha;
uniform sampler2DShadow uShadow;
uniform float uShadowOn;
uniform float uTexel;
uniform float uExpo;
uniform vec4 uPL[4];
uniform vec3 uPC[4];
// rev27, the Rich look: softer shadows, light through leaves, mist pooling low
uniform float uRich;
uniform vec4 uMist;
uniform vec3 uMistCol;
uniform float uCloud;
uniform float uTime;
#ifdef CUT
uniform vec4 uFocus;
// the camera's own forward axis: steady while you move, unlike the line to
// the heir, which wobbles with every step and snapshot
uniform vec3 uCutDir;
uniform float uCutR;
uniform vec3 uCutCol;
#endif
out vec4 o;
#ifdef CUT
// Cutaway: marked scenery inside a cone from the camera to the player, and
// nearer than the player, is eaten away by small shapes that lap over each
// other: crescent moons for witches, ankhs for hunters (Ham, Dec 14). The
// shapes sit on a grid pinned to the world and each one is in or out whole:
// in while its centre is inside the circle (a little further or nearer for
// each, so the edge is ragged), so as you walk whole moons or ankhs click on
// ahead of you and off behind, nothing dissolving by degrees. The ones near
// you swell into blobs that run together, so the middle is clear as before.
// Shapes are signed distances in the plane through the player that faces
// the camera (metres, x to the right of the screen, y up it). Discard keeps
// depth honest (no sorting), and only the draws that touch the cone use this
// variant of the shader.
uniform float uCutShape;
float sdBox(vec2 p, vec2 b){ vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
// a crescent: a disc of radius r at the origin with a disc of radius rb at
// bite taken out of it
float sdMoon(vec2 p, float r, vec2 bite, float rb){ return max(length(p) - r, rb - length(p - bite)); }
// an ankh about 2 units tall, the crossing at the origin: stem below, arms
// out to the sides, an open loop on top
float sdAnkh(vec2 p){
  float stem = sdBox(p - vec2(0.0, -0.5), vec2(0.24, 0.55));
  float arms = sdBox(p, vec2(0.66, 0.18));
  vec2 l = (p - vec2(0.0, 0.5)) * vec2(1.25, 1.0);
  float loop = abs(length(l) - 0.33) - 0.12;
  return min(min(stem, arms), loop);
}
float h2(vec2 p){ p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// one shape of size sz (m, about its half height), tipped a little by its seed
float shapeAt(vec2 p, float sz, float seed){
  vec2 r = normalize(vec2(1.0, (seed - 0.5) * (uCutShape > 0.5 ? 0.5 : 1.8)));
  p = vec2(r.x * p.x + r.y * p.y, r.x * p.y - r.y * p.x);
  if (uCutShape > 0.5) return sdAnkh(p / sz) * sz;
  return sdMoon(p, sz, vec2(sz * 0.55, sz * 0.35), sz * 0.8);
}
// Signed distance (m) to the edge of the hole: below 0 is cut away. Large
// when this fragment is not in the cone at all.
float cutaway(){
  if (vCut < 0.5 || uFocus.w <= 0.0) return 99.0;
  // The plane faces the camera's own forward axis, not the line from the
  // camera to the heir. That line tips a little whenever the heir's pace
  // changes against the trailing camera (a step, a stop, a late snapshot),
  // and the grid below is pinned by projecting world position onto the
  // plane's axes: hundreds of metres from the valley's middle, a tip of a
  // tenth of a degree slid every shape a metre and popped them on and off
  // (Ham, Dec 14: stutter while walking or auto-gathering).
  vec3 toP = uFocus.xyz - uCam;
  vec3 dir = uCutDir;
  float dP = dot(toP, dir);
  vec3 toF = vW - uCam;
  float t = dot(toF, dir);
  if (t <= 0.0 || t > dP - 0.5) return 99.0;
  // where this point lands at the player's depth, from the player: a circle
  // on screen, its centre lifted CUT_LIFT up the screen (toward the camera
  // along the sight line) so the player sits just below its middle
  vec3 up = normalize(vec3(0.0, 1.0, 0.0) - dir * dir.y);
  vec3 rt = cross(dir, up);
  vec3 q = toF * (dP / t) - toP - up * ${CUT_LIFT.toFixed(2)};
  vec2 p = vec2(dot(q, rt), dot(q, up));
  float perp = length(p);
  if (perp > uCutR + 2.5) return 99.0;
  // ease in just in front of the player (so a crown right over them still
  // goes), and leave the ground and anything below their knees alone
  // (bridges, plots, stumps): the hole shrinks away rather than fades
  float f = (1.0 - smoothstep(dP - 1.2, dP - 0.2, t)) * smoothstep(uFocus.y - 0.75, uFocus.y - 0.4, vW.y) * uFocus.w;
  if (f <= 0.01) return 99.0;
  // the shapes: one per 2.8 m cell of a grid pinned to the world, nudged off
  // its centre. A swollen one reaches about 3.4 m, so the nine nearest cells
  // are all that can touch this point.
  vec2 an = vec2(dot(uFocus.xyz, rt), dot(uFocus.xyz, up));
  vec2 b = floor((p + an) / 2.8) - 1.0;
  float d = 99.0;
  for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) {
    vec2 id = b + vec2(float(i), float(j));
    vec2 c = (id + 0.5 + (vec2(h2(id + 7.1), h2(id + 3.3)) - 0.5) * 0.4) * 2.8 - an;
    float dc = length(c);
    float k = h2(id + 5.7);
    // whole or not at all: out past its own edge, between 70% and 90% of the circle
    if (dc > uCutR * (0.7 + 0.2 * k)) continue;
    float h = h2(id);
    float sh = shapeAt(p - c, 1.74 * (0.85 + 0.3 * h), h);
    // near you (inside 40% to 60% of the circle) it swells to run into its neighbours
    if (dc < uCutR * (0.4 + 0.2 * k)) sh -= 1.4;
    d = min(d, sh);
  }
  return d + (1.0 - f) * uCutR * 0.6;
}
#endif
// Surface detail: there are no textures, so the world's flat colours get a
// light procedural pass in world space. Leaves clump, bark and stone run in
// vertical grain, open ground is mottled in patches and speckled up close.
// It fades out with distance (no shimmer far off), and uDetail is 0 on the
// lite setting and for bodies.
float hh(vec2 p){ p = fract(p * 0.3183099 + vec2(0.71, 0.113)); p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
float n2(vec2 x){
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 detail(vec3 col, vec3 n, float dist){
  float fade = uDetail * (1.0 - smoothstep(28.0, 75.0, dist));
  if (fade <= 0.0) return col;
  vec3 a = abs(n);
  // the plane the surface mostly faces
  vec2 q = a.y > 0.62 ? vW.xz : (a.x > a.z ? vW.zy : vW.xy);
  float k;
  if (vSw > 0.02) {
    // leaves: soft clumps with darker gaps between them
    float c = n2(q * 3.4 + vW.y * 0.7) * 0.7 + n2(q * 8.1) * 0.3;
    k = 0.8 + 0.34 * c;
  } else if (a.y < 0.62) {
    // bark and rock faces: grain that runs up and down, and a few cracks
    float g = n2(vec2(q.x * 6.0, q.y * 0.8)) * 0.65 + n2(q * 4.3) * 0.35;
    float crack = 1.0 - smoothstep(0.0, 0.05, abs(n2(q * 1.7) - 0.5));
    k = 0.84 + 0.26 * g - 0.12 * crack;
  } else {
    // open ground and tops: speckle up close
    float sp = n2(q * 2.3) * 0.6 + n2(q * 9.7) * 0.4;
    k = 0.9 + 0.2 * sp;
  }
  // broad patches that lean warm or cool, so a meadow is not one green
  float big = n2(vW.xz * 0.09 + 3.1);
  vec3 lean = mix(vec3(1.045, 1.0, 0.92), vec3(0.95, 1.02, 1.05), big);
  return mix(col, col * k * lean, fade);
}
float shade(){
  if (uShadowOn < 0.5) return 1.0;
  vec3 p = vL.xyz / vL.w * 0.5 + 0.5;
  if (p.x <= 0.01 || p.x >= 0.99 || p.y <= 0.01 || p.y >= 0.99 || p.z >= 1.0) return 1.0;
  float z = p.z - 0.0012;
  if (uRich > 0.5) {
    // eight taps on a ring and a half: a softer, rounder edge
    float r = 0.0;
    r += texture(uShadow, vec3(p.xy + vec2(-1.50, 0.30) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(1.45, -0.42) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(0.35, 1.48) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(-0.40, -1.46) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(-0.62, 0.62) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(0.62, 0.62) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(0.62, -0.62) * uTexel, z));
    r += texture(uShadow, vec3(p.xy + vec2(-0.62, -0.62) * uTexel, z));
    vec2 e2 = abs(p.xy - 0.5) * 2.0;
    return mix(r * 0.125, 1.0, smoothstep(0.8, 0.98, max(e2.x, e2.y)));
  }
  float s = texture(uShadow, vec3(p.xy + vec2(-0.6, -0.6) * uTexel, z))
          + texture(uShadow, vec3(p.xy + vec2(0.6, -0.6) * uTexel, z))
          + texture(uShadow, vec3(p.xy + vec2(-0.6, 0.6) * uTexel, z))
          + texture(uShadow, vec3(p.xy + vec2(0.6, 0.6) * uTexel, z));
  // fade out toward the edge of the shadow box
  vec2 e = abs(p.xy - 0.5) * 2.0;
  float edge = smoothstep(0.8, 0.98, max(e.x, e.y));
  return mix(s * 0.25, 1.0, edge);
}
// Rich: mist that pools in the low ground and drifts, thicker away from you
float mist(vec3 w, float dist){
  float h = w.y - uMist.x;
  float dn = n2(w.xz * 0.055 + vec2(uTime * 0.06, uTime * 0.035)) * 0.65 + n2(w.xz * 0.16 - vec2(uTime * 0.09, 0.0)) * 0.35;
  float m = uMist.y * (1.0 - smoothstep(-0.8, 2.4, h)) * (0.45 + 0.55 * dn) * smoothstep(uMist.z, uMist.w, dist);
  return clamp(m, 0.0, 0.8);
}
vec3 tone(vec3 c){
  // linear through the midtones, a soft shoulder above, so fires and
  // highlights roll off instead of clipping; then a touch more colour
  c *= uExpo;
  vec3 k = max(c - 0.78, 0.0);
  c = min(c, 0.78) + k / (1.0 + k * 2.2);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(vec3(l), c, 1.12);
}
void main(){
#ifdef CUT
  // cut away inside the shape, with a thin glowing rim just outside it
  float cutD = cutaway();
  if (cutD < 0.0) discard;
  float edge = 1.0 - smoothstep(0.0, 0.45, cutD);
#endif
  vec3 n = normalize(vN);
  if (!gl_FrontFacing) n = -n;
  vec3 V = normalize(uCam - vW);
  vec3 alb = detail(vCol, n, distance(vW, uCam));
  float nl = dot(n, uSun);
  // wrapped diffuse: the terminator softens like painted light
  float d = clamp((nl + 0.25) / 1.25, 0.0, 1.0);
  float hemi = 0.5 + 0.5 * n.y;
  float sh = nl > -0.1 ? mix(1.0, shade(), uShadowOn) : 1.0;
  // Rich: cloud shadows drifting slowly over the valley
  if (uRich > 0.5 && uCloud > 0.0) sh *= 1.0 - uCloud * smoothstep(0.4, 0.68, n2(vW.xz * 0.014 + uTime * vec2(0.010, 0.006)) * 0.72 + n2(vW.xz * 0.037 - uTime * vec2(0.004, 0.011)) * 0.28);
  vec3 amb = mix(uGround, uSky, hemi) * (0.3 + 0.16 * hemi);
  vec3 light = amb + uSunCol * d * 0.78 * (0.25 + 0.75 * sh);
  // rim: a thin edge of sky light on the far side of things
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  light += uSky * rim * 0.22 * (0.4 + 0.6 * sh);
  if (uRich > 0.5 && vSw > 0.02) {
    // sun through the leaves: the shaded side of a crown glows a little
    light += uSunCol * vec3(0.85, 1.0, 0.55) * (max(-nl, 0.0) * 0.32 + pow(max(dot(V, -uSun), 0.0), 3.0) * 0.18) * (0.5 + 0.5 * sh);
  }
  for (int i = 0; i < 4; i++) {
    vec3 L = uPL[i].xyz - vW;
    float dd = length(L);
    float a = max(0.0, 1.0 - dd / max(0.01, uPL[i].w));
    a *= a;
    light += uPC[i] * a * (0.45 + 0.55 * max(dot(n, L / max(dd, 0.001)), 0.0));
  }
  // polished metal: the sun's highlight and a little sky in it
  if (vMat > 0.02 && vMat < 1.0) {
    vec3 hv = normalize(uSun + V);
    float sp = pow(max(dot(n, hv), 0.0), 26.0);
    light += vMat * (uSunCol * sp * 1.9 * (0.3 + 0.7 * sh) + uSky * 0.3 * smoothstep(0.2, 1.0, reflect(-V, n).y));
  }
  vec3 lit = tone(alb * light);
  // its own light: coals, crystals, eyes in the dark
  vec3 c = mix(vCol, lit, uLit * (1.0 - smoothstep(1.4, 1.9, vMat)));
  c = mix(c, uTint.rgb, uTint.a);
  float f = clamp((distance(vW, uCam) - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0);
  c = mix(c, uFog, f * f);
  if (uRich > 0.5 && uMist.y > 0.0) c = mix(c, uMistCol, mist(vW, distance(vW, uCam)));
#ifdef CUT
  // the glowing rim of the hole
  c = mix(c, uCutCol, edge * 0.7) + uCutCol * edge * 0.15;
#endif
  o = vec4(c, uAlpha);
}`;

// Water: one sheet at the water line. Ripples come from a few travelling
// waves; the colour leans from the bed (shallow) to deep tea-dark, with sky
// reflected at grazing angles and the sun glinting off the crests.
const WVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNor;
layout(location=2) in vec3 aCol;
uniform mat4 uVP;
uniform float uTime;
out vec3 vW;
out vec3 vC;
void main(){
  vec3 p = aPos;
  p.y += sin(uTime * 1.4 + p.x * 0.6 + p.z * 0.4) * 0.03;
  vW = p;
  vC = aCol;
  gl_Position = uVP * vec4(p, 1.0);
}`;
const WFS = `#version 300 es
precision highp float;
in vec3 vW;
in vec3 vC;
uniform vec3 uSun;
uniform vec3 uSunCol;
uniform vec3 uSky;
uniform vec3 uCam;
uniform vec3 uFog;
uniform vec2 uFogR;
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec4 uPL[4];
uniform vec3 uPC[4];
uniform float uRich;
uniform vec4 uMist;
uniform vec3 uMistCol;
out vec4 o;
float wh(vec2 p){ p = fract(p * 0.3183099 + vec2(0.71, 0.113)); p *= 17.0; return fract(p.x * p.y * (p.x + p.y)); }
float wn(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(wh(i), wh(i + vec2(1.0, 0.0)), f.x), mix(wh(i + vec2(0.0, 1.0)), wh(i + vec2(1.0, 1.0)), f.x), f.y); }
void main(){
  // vC.r: depth 0..1, vC.g: flow (rivers run along x), vC.b: marsh murk
  float t = uTime;
  vec2 q = vW.xz;
  float flow = vC.g;
  vec2 fq = q + vec2(t * 0.9 * flow, 0.0);
  vec3 n = normalize(vec3(
    sin(fq.x * 1.7 + t * 1.3) * 0.07 + sin(fq.x * 0.6 - fq.y * 1.9 + t * 0.9) * 0.05 + sin(q.y * 3.1 + t * 2.3) * 0.02,
    1.0,
    cos(fq.y * 1.5 - t * 1.1) * 0.07 + cos(fq.x * 1.1 + fq.y * 0.7 + t * 0.7) * 0.05 + cos(q.x * 2.7 - t * 1.9) * 0.02));
  vec3 V = normalize(uCam - vW);
  float fres = 0.04 + 0.6 * pow(1.0 - max(dot(n, V), 0.0), 5.0);
  vec3 base = mix(uShallow, uDeep, smoothstep(0.0, 0.9, vC.r));
  base = mix(base, base * vec3(0.75, 0.85, 0.55), vC.b);
  vec3 H = normalize(uSun + V);
  float spec = pow(max(dot(n, H), 0.0), 160.0) * 0.55;
  // a soft band of sky reflected along the ripples
  float sheen = 0.5 + 0.5 * sin(fq.x * 0.9 + fq.y * 0.4 + t * 0.8);
  vec3 c = base * (0.7 + 0.3 * max(dot(n, uSun), 0.0)) + uSky * (fres * 0.45 + sheen * 0.05) + uSunCol * spec;
  for (int i = 0; i < 4; i++) {
    vec3 L = uPL[i].xyz - vW;
    float dd = length(L);
    float a = max(0.0, 1.0 - dd / max(0.01, uPL[i].w));
    c += uPC[i] * a * a * 0.6;
  }
  // foam where it is shallow, drifting with the flow
  float foam = smoothstep(0.18, 0.0, vC.r) * (0.5 + 0.5 * sin(q.x * 3.0 + q.y * 2.0 + t * 2.0)) * (1.0 - vC.b * 0.7);
  c += vec3(0.8, 0.85, 0.8) * foam * 0.18;
  float f = clamp((distance(vW, uCam) - uFogR.x) / (uFogR.y - uFogR.x), 0.0, 1.0);
  c = mix(c, uFog, f * f);
  if (uRich > 0.5 && uMist.y > 0.0) {
    float dn = wn(vW.xz * 0.055 + vec2(uTime * 0.06, uTime * 0.035)) * 0.65 + wn(vW.xz * 0.16 - vec2(uTime * 0.09, 0.0)) * 0.35;
    float m = uMist.y * (1.0 - smoothstep(-0.8, 2.4, vW.y - uMist.x)) * (0.45 + 0.55 * dn) * smoothstep(uMist.z, uMist.w, distance(vW, uCam));
    c = mix(c, uMistCol, clamp(m, 0.0, 0.8));
  }
  float alpha = clamp(0.55 + 0.4 * smoothstep(0.0, 0.7, vC.r) + fres * 0.2, 0.0, 0.95);
  o = vec4(c, alpha);
}`;

// Depth-only pass for the sun's shadow map.
const SVS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uLVP;
uniform mat4 uM;
void main(){ gl_Position = uLVP * uM * vec4(aPos, 1.0); }`;
const SFS = `#version 300 es
precision mediump float;
out vec4 o;
void main(){ o = vec4(1.0); }`;

const PVS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aCol;
layout(location=2) in float aSize;
uniform mat4 uVP;
uniform float uScale;
out vec4 vC;
out float vStar;
void main(){
  gl_Position = uVP * vec4(aPos, 1.0);
  // a negative size asks for a four-point star glint instead of a soft blob
  vStar = aSize < 0.0 ? 1.0 : 0.0;
  gl_PointSize = clamp(abs(aSize) * uScale / gl_Position.w, 1.0, 72.0);
  vC = aCol;
}`;

const PFS = `#version 300 es
precision mediump float;
in vec4 vC;
in float vStar;
out vec4 o;
void main(){
  vec2 d = gl_PointCoord - 0.5;
  float r = length(d);
  float a = smoothstep(0.5, 0.0, r);
  if (vStar > 0.5) {
    vec2 q = abs(d);
    float cross = max(smoothstep(0.08, 0.0, q.x) * smoothstep(0.5, 0.0, q.y), smoothstep(0.08, 0.0, q.y) * smoothstep(0.5, 0.0, q.x));
    float core = smoothstep(0.16, 0.0, r);
    a = clamp(cross * 0.9 + core, 0.0, 1.0);
    o = vec4(mix(vC.rgb, vec3(1.0), core * 0.6) * a * vC.a, a * vC.a);
    return;
  }
  o = vec4(vC.rgb * a * vC.a, a * vC.a);
}`;

const NO_MIST = new Float32Array([0, 0, 1, 2]);

/** The cutaway variant of the lit fragment shader. */
const FS_CUT = FS.replace('#version 300 es\n', '#version 300 es\n#define CUT\n');

/** Shader sources, for tests and tools. */
export const SHADERS = { VS, FS, FS_CUT, WVS, WFS, SVS, SFS, PVS, PFS };

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
  return s;
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'link');
  const u = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (info) u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

export class Renderer {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 is not available on this device');
    this.gl = gl;
    this.canvas = canvas;
    this.lit = program(gl, VS, FS);
    // the same lit shader with the cutaway compiled in: kept apart because
    // a shader that can discard costs early depth testing on many phone GPUs
    this.cut = this.lit;
    try { this.cut = program(gl, VS, FS_CUT); } catch (e) { console.warn('see-through shader unavailable', e); }
    /** the lit program in use: plain, or the cutaway variant */
    this.cur = this.lit;
    /** cutaway focus: player x, y (chest), z, strength 0..1 */
    this.focus = new Float32Array(4);
    // the see-through circle (m at your depth), lifted CUT_LIFT up the
    // screen: wide enough that one giant never hides you, and a clear patch
    // of ground around you (Ham asked for twice the old 5.5 m, Dec 13,
    // and a fifth more again, Jan 1)
    this.cutR = 13.2;
    this.cutCol = new Float32Array([1, 0.7, 0.35]);
    /** the cutaway's shape: 0 crescent moons (witches), 1 ankhs (hunters) */
    this.cutShape = 0;
    /** the camera's forward axis (unit): the cutaway's plane faces it */
    this.cutDir = new Float32Array([0, -0.82, 0.57]);
    this.pts = program(gl, PVS, PFS);
    this.sdw = program(gl, SVS, SFS);
    this.water = program(gl, WVS, WFS);
    this.time = 0;
    this.wind = 1;
    /** @type {{fbo:WebGLFramebuffer, tex:WebGLTexture, size:number}|null} */
    this.shadow = null;
    this.shadowOn = false;
    this.lvp = new Float32Array(16);
    this.ptBuf = gl.createBuffer();
    this.ptVao = gl.createVertexArray();
    gl.bindVertexArray(this.ptVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 28);
    gl.bindVertexArray(null);
    /** counted each frame for the frame meter: draw calls, vertices (three per triangle, shadow pass included), particle dots */
    this.drawCalls = 0;
    this.verts = 0;
    this.dots = 0;
    this.lost = false;
    /** rev27: the Rich look (offscreen picture, bloom, AO, grade; see post.js) */
    this.rich = false;
    /** @type {Post|null} */
    this.post = null;
    /** the framebuffer the world goes into this frame (null: the screen) */
    this.fb = null;
    /** while true, draw() renders into the shadow map instead */
    this.inShadow = false;
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
  }

  /** Upload interleaved [pos3 nor3 col3 sway1] floats. */
  mesh(data) {
    const gl = this.gl;
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 40, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 40, 36);
    gl.bindVertexArray(null);
    return { vao, buf, n: data.length / 10 };
  }

  free(m) {
    if (!m) return;
    this.gl.deleteBuffer(m.buf);
    this.gl.deleteVertexArray(m.vao);
  }

  resize(w, h, dpr) {
    const c = this.canvas;
    const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    this.gl.viewport(0, 0, W, H);
  }

  /** Lazily make the shadow map (a depth texture with hardware compare). */
  ensureShadow(size) {
    const gl = this.gl;
    if (this.shadow && this.shadow.size === size) return this.shadow;
    if (this.shadow) { gl.deleteFramebuffer(this.shadow.fbo); gl.deleteTexture(this.shadow.tex); }
    const tex = /** @type {WebGLTexture} */ (gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    const fbo = /** @type {WebGLFramebuffer} */ (gl.createFramebuffer());
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadow = ok ? { fbo, tex, size } : null;
    return this.shadow;
  }

  /** Start the shadow pass: render depth from the sun. */
  shadowBegin(lvp, size = 2048) {
    const gl = this.gl;
    const sh = this.ensureShadow(size);
    this.lvp.set(lvp);
    if (!sh) { this.shadowOn = false; return false; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, sh.fbo);
    gl.viewport(0, 0, sh.size, sh.size);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.6, 2.5);
    const { p, u } = this.sdw;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uLVP, false, lvp);
    this.shadowOn = true;
    return true;
  }

  shadowDraw(mesh, m) {
    const gl = this.gl;
    gl.uniformMatrix4fv(this.sdw.u.uM, false, m);
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
    this.drawCalls++;
    this.verts += mesh.n;
  }

  shadowEnd() {
    const gl = this.gl;
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Turn shadows off for this frame (setting off, or no support). */
  noShadow() { this.shadowOn = false; }

  /**
   * Start a frame: on Rich the world goes into an offscreen picture
   * (made here the first time, and again when the screen changes size).
   */
  startFrame() {
    this.fb = null;
    // off Rich, let its pictures go (they are big on a phone)
    if (!this.rich) { if (this.post?.t) this.post.free(); return; }
    const gl = this.gl;
    if (!this.post) {
      try { this.post = new Post(gl, (vs, fs) => program(gl, vs, fs)); } catch (e) { console.warn('Rich look unavailable', e); this.rich = false; return; }
    }
    if (this.post.ensure(this.canvas.width, this.canvas.height)) this.fb = this.post.target();
  }

  /** Finish a frame: on Rich, bloom, shade, grade and put the picture on the screen. */
  finish(grade, cam) {
    if (!this.fb || !this.post) return;
    this.post.finish(grade, cam, this);
    this.fb = null;
  }

  /** Per-frame lighting / fog / camera uniforms. */
  begin(vp, cam, env) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(env.fog[0], env.fog[1], env.fog[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    if (this.cut !== this.lit) this.frameUniforms(this.cut, vp, cam, env);
    this.frameUniforms(this.lit, vp, cam, env);
    this.cur = this.lit;
    this._alpha = 1; this._lit = 1; this._detail = 0;
    this.vp = vp;
    this.env = env;
    this.cam = cam;
  }

  /** Lighting, fog and camera uniforms for one lit program (plain or cutaway). */
  frameUniforms(prog, vp, cam, env) {
    const gl = this.gl;
    const { p, u } = prog;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform3fv(u.uSun, env.sun);
    gl.uniform3fv(u.uSunCol, env.sunCol);
    gl.uniform3fv(u.uSky, env.sky);
    gl.uniform3fv(u.uGround, env.ground || env.sky);
    gl.uniform1f(u.uExpo, env.expo ?? 1.05);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform1f(u.uWind, this.wind);
    gl.uniform3fv(u.uCam, cam);
    gl.uniform3fv(u.uFog, env.fog);
    gl.uniform2fv(u.uFogR, env.fogR);
    gl.uniform4f(u.uTint, 0, 0, 0, 0);
    gl.uniform1f(u.uLit, 1);
    gl.uniform1f(u.uAlpha, 1);
    gl.uniform1f(u.uDetail, 0);
    gl.uniformMatrix4fv(u.uLVP, false, this.lvp);
    gl.uniform1f(u.uShadowOn, this.shadowOn && this.shadow ? (env.shadowK ?? 1) : 0);
    gl.uniform1f(u.uTexel, this.shadow ? 1 / this.shadow.size : 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadow ? this.shadow.tex : null);
    gl.uniform1i(u.uShadow, 0);
    gl.uniform4fv(u['uPL[0]'], env.pl || new Float32Array(16));
    gl.uniform3fv(u['uPC[0]'], env.pc || new Float32Array(12));
    gl.uniform1f(u.uRich, this.rich ? 1 : 0);
    gl.uniform4fv(u.uMist, env.mist || NO_MIST);
    gl.uniform3fv(u.uMistCol, env.mistCol || env.fog);
    gl.uniform1f(u.uCloud, env.cloud || 0);
    if (u.uFocus) {
      gl.uniform4fv(u.uFocus, this.focus);
      gl.uniform1f(u.uCutR, this.cutR);
      gl.uniform3fv(u.uCutCol, this.cutCol);
      gl.uniform1f(u.uCutShape, this.cutShape);
      gl.uniform3fv(u.uCutDir, this.cutDir);
    }
  }

  /** Surface detail strength for what follows (0 for bodies and effects). */
  setDetail(k) {
    if (k === this._detail) return;
    this._detail = k;
    const gl = this.gl;
    for (const prog of this.cut === this.lit ? [this.lit] : [this.cut, this.lit]) { gl.useProgram(prog.p); gl.uniform1f(prog.u.uDetail, k); }
    gl.useProgram(this.cur.p);
  }

  /**
   * Draw what follows with the cutaway shader (on) or the plain one. Only the
   * draws near the line of sight to the player need it.
   */
  useCut(on) {
    const next = on && this.focus[3] > 0 ? this.cut : this.lit;
    if (next === this.cur || this.inShadow) return;
    this.cur = next;
    this.gl.useProgram(next.p);
    // alpha and lit are cached per program: set them fresh
    this._alpha = -1; this._lit = -1;
  }

  /** Draw water sheets (alpha-blended, depth-tested, not depth-writing). */
  drawWater(meshes, deep, shallow) {
    if (!meshes.length) return;
    const gl = this.gl;
    const { p, u } = this.water;
    const env = this.env;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform1f(u.uTime, this.time);
    gl.uniform3fv(u.uSun, env.sun);
    gl.uniform3fv(u.uSunCol, env.sunCol);
    gl.uniform3fv(u.uSky, env.sky);
    gl.uniform3fv(u.uCam, this.cam);
    gl.uniform3fv(u.uFog, env.fog);
    gl.uniform2fv(u.uFogR, env.fogR);
    gl.uniform3fv(u.uDeep, deep);
    gl.uniform3fv(u.uShallow, shallow);
    gl.uniform4fv(u['uPL[0]'], env.pl || new Float32Array(16));
    gl.uniform3fv(u['uPC[0]'], env.pc || new Float32Array(12));
    gl.uniform1f(u.uRich, this.rich ? 1 : 0);
    gl.uniform4fv(u.uMist, env.mist || NO_MIST);
    gl.uniform3fv(u.uMistCol, env.mistCol || env.fog);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    for (const m of meshes) { gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.n); this.drawCalls++; this.verts += m.n; }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.useProgram(this.cur.p);
  }

  /** Draw a mesh. tint = [r,g,b,amount]. */
  draw(mesh, m, tint = null, alpha = 1, lit = 1) {
    if (this.inShadow) { this.shadowDraw(mesh, m); return; }
    const gl = this.gl, u = this.cur.u;
    gl.uniformMatrix4fv(u.uM, false, m);
    if (tint) gl.uniform4fv(u.uTint, tint); else gl.uniform4f(u.uTint, 0, 0, 0, 0);
    if (alpha !== this._alpha) { gl.uniform1f(u.uAlpha, alpha); this._alpha = alpha; }
    if (lit !== this._lit) { gl.uniform1f(u.uLit, lit); this._lit = lit; }
    gl.bindVertexArray(mesh.vao);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.n);
    this.drawCalls++;
    this.verts += mesh.n;
  }

  /** Switch to alpha blending for shadows, rings, telegraphs. */
  transparent(additive = false) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
  }

  opaque() {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    this._alpha = -1; this._lit = -1;
    gl.uniform1f(this.cur.u.uAlpha, 1);
    gl.uniform1f(this.cur.u.uLit, 1);
  }

  /** Particles: Float32Array of [x y z r g b a size] × n. */
  points(data, n, scale) {
    if (!n) return;
    const gl = this.gl;
    const { p, u } = this.pts;
    gl.useProgram(p);
    gl.uniformMatrix4fv(u.uVP, false, this.vp);
    gl.uniform1f(u.uScale, scale);
    gl.bindVertexArray(this.ptVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.ptBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 8), gl.DYNAMIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, n);
    this.dots += n;
    gl.bindVertexArray(null);
    gl.useProgram(this.cur.p);
    this.drawCalls++;
  }
}
