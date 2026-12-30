import type { AnimatedBackgroundId } from "../domain/animatedBackgrounds";

/**
 * Shader sources for the Studio effects, written for WebGL 1 so they run on
 * every WebView2 build. All of them are pure functions of time and settings:
 * the same moment always paints the same picture, in the preview and the export.
 */

export const flatVertex = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const noise = `
precision highp float;
varying vec2 v_uv;
uniform vec2 u_res;
uniform float u_time;
uniform float u_grain;
uniform vec3 u_c[4];

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += amp * vnoise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3;
    amp *= 0.5;
  }
  return sum;
}
vec2 centered() {
  return (v_uv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
}
`;

/** Dither hides banding in slow gradients even when the grain slider is at zero. */
const finish = `
void main() {
  vec3 color = shade(centered());
  float g = hash(floor(v_uv * u_res) + 0.5) - 0.5;
  color += g * (1.5 / 255.0 + u_grain * 0.16);
  gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
}`;

const bodies: Record<AnimatedBackgroundId, string> = {
  // Four soft lights drifting over each other.
  mesh: `
vec3 shade(vec2 p) {
  float t = u_time * 0.25;
  p += 0.12 * vec2(fbm(p * 1.4 + t * 0.4), fbm(p * 1.4 - t * 0.3 + 4.0));
  vec2 a = vec2(-0.55 + 0.22 * sin(t), 0.32 + 0.14 * cos(t * 1.3));
  vec2 b = vec2(0.58 + 0.18 * cos(t * 0.9), 0.28 + 0.2 * sin(t * 0.7));
  vec2 c = vec2(0.1 + 0.3 * sin(t * 0.6 + 2.0), -0.42 + 0.12 * cos(t));
  float wa = exp(-2.6 * dot(p - a, p - a));
  float wb = exp(-2.9 * dot(p - b, p - b));
  float wc = exp(-3.2 * dot(p - c, p - c));
  vec3 color = u_c[0];
  color = mix(color, u_c[1], wa);
  color = mix(color, u_c[2], wb);
  color = mix(color, u_c[3], wc);
  return color;
}`,
  // Lit folds of cloth: the slope of a warped height field stands in for light.
  silk: `
float folds(vec2 p, float t) {
  p += 0.35 * vec2(fbm(p * 0.9 + t * 0.12), fbm(p * 0.9 + 5.2 - t * 0.1));
  return sin(p.x * 3.2 + p.y * 5.4 + 2.4 * fbm(p * 1.1 + t * 0.08) + t * 0.35);
}
vec3 shade(vec2 p) {
  float t = u_time;
  float h = folds(p, t);
  float e = 0.012;
  vec2 slope = vec2(folds(p + vec2(e, 0.0), t) - h, folds(p + vec2(0.0, e), t) - h) / e;
  vec3 n = normalize(vec3(-slope * 0.16, 1.0));
  float light = clamp(dot(n, normalize(vec3(-0.45, 0.6, 0.65))), 0.0, 1.0);
  float gloss = pow(clamp(dot(n, normalize(vec3(-0.3, 0.45, 0.85))), 0.0, 1.0), 26.0);
  vec3 color = mix(u_c[0], u_c[1], smoothstep(-1.0, 1.0, h));
  color = mix(color, u_c[2], smoothstep(0.35, 1.0, light) * 0.55);
  color *= 0.45 + 0.75 * light;
  return color + u_c[3] * gloss * 0.32;
}`,
  // Poured ink: noise bent by noise, with a wet edge along each swirl.
  liquid: `
vec3 shade(vec2 p) {
  float t = u_time * 0.16;
  vec2 q = vec2(fbm(p * 1.5 + t), fbm(p * 1.5 + vec2(5.2, 1.3) - t));
  vec2 r = vec2(fbm(p * 1.5 + 2.6 * q + vec2(1.7, 9.2) + t * 0.7), fbm(p * 1.5 + 2.6 * q + vec2(8.3, 2.8) - t * 0.6));
  float f = fbm(p * 1.3 + 2.8 * r);
  vec3 color = mix(u_c[0], u_c[1], smoothstep(0.25, 0.75, f));
  color = mix(color, u_c[2], smoothstep(0.35, 0.85, r.x) * 0.8);
  float edge = smoothstep(0.05, 0.0, abs(f - 0.5)) * 0.18;
  color = mix(color, u_c[3], edge + smoothstep(0.55, 0.95, q.y) * 0.5);
  return color;
}`,
  // Curtains of light over a dark sky.
  aurora: `
float curtain(vec2 p, float t, float seed) {
  float base = -0.12 + 0.24 * fbm(vec2(p.x * 1.1 + seed, t * 0.12 + seed)) + 0.07 * sin(p.x * 2.4 + t * 0.3 + seed);
  float height = p.y - base;
  float streak = 0.55 + 0.45 * vnoise(vec2(p.x * 9.0 + 2.0 * fbm(vec2(p.x * 3.0, t * 0.2)) + seed * 3.0, t * 0.25));
  return smoothstep(-0.05, 0.03, height) * exp(-height * 3.6) * streak;
}
vec3 shade(vec2 p) {
  float t = u_time;
  vec3 color = mix(u_c[0] * 1.35, u_c[0] * 0.7, v_uv.y);
  color += u_c[1] * curtain(p + vec2(0.0, 0.18), t, 1.7) * 0.75;
  color += u_c[2] * curtain(p * 1.1 + vec2(0.4, 0.02), t * 0.8, 5.1) * 0.6;
  color += u_c[3] * curtain(p * 0.9 + vec2(-0.3, -0.12), t * 0.65, 9.4) * 0.45;
  return color;
}`,
  // Shafts of light from the top corner, as through a window.
  rays: `
vec3 shade(vec2 p) {
  float t = u_time;
  vec2 origin = vec2(-0.62 * u_res.x / u_res.y, 0.72);
  vec2 d = p - origin;
  float angle = atan(d.y, d.x);
  float dist = length(d);
  float beams = 0.55 * vnoise(vec2(angle * 9.0 + t * 0.10, t * 0.08))
              + 0.30 * vnoise(vec2(angle * 21.0 - t * 0.14, 3.0))
              + 0.15 * vnoise(vec2(angle * 47.0 + t * 0.09, 8.0));
  beams = smoothstep(0.32, 0.85, beams);
  float fade = exp(-dist * 0.85);
  vec3 color = mix(u_c[0], u_c[1], smoothstep(1.7, 0.0, dist) * 0.75);
  color += u_c[2] * beams * fade * 0.95;
  color += u_c[3] * exp(-dist * 3.2) * 0.55;
  return color;
}`,
  // The lit edge of a planet, breathing slowly.
  horizon: `
vec3 shade(vec2 p) {
  float t = u_time;
  vec2 center = vec2(0.04 * sin(t * 0.12), -1.62);
  float dist = length(p - center) - 1.42;
  float along = 0.5 + 0.5 * sin(p.x * 1.6 + t * 0.22);
  float breathe = 1.0 + 0.10 * sin(t * 0.5);
  float glow = exp(-max(dist, 0.0) * 5.0 / breathe);
  float rim = exp(-abs(dist) * 60.0);
  float inside = smoothstep(0.02, -0.22, dist);
  float haze = 0.75 + 0.5 * fbm(vec2(p.x * 2.0 + t * 0.06, dist * 3.0 - t * 0.05));
  vec3 tone = mix(u_c[1], u_c[2], along);
  vec3 color = u_c[0] * (1.0 + 0.5 * v_uv.y);
  color += tone * glow * haze * (dist > 0.0 ? 0.9 : 0.0);
  color = mix(color, u_c[0] * 0.45 + tone * exp(dist * 9.0) * 0.5, dist > 0.0 ? 0.0 : max(inside, 0.35));
  return color + u_c[3] * rim * 0.75;
}`,
};

export function backgroundFragment(id: AnimatedBackgroundId): string {
  return `${noise}${bodies[id]}${finish}`;
}

/** Most clicks bending the picture at once; older ones have faded by then. */
export const MAX_WAVES = 4;

/**
 * Bends the picture like a drop hitting water. Each wave is
 * (x, y, progress, unused) with x and y in pixels from the top left.
 */
export const wavesFragment = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform vec2 u_res;
uniform vec4 u_waves[${String(MAX_WAVES)}];
uniform int u_count;
uniform float u_reach;
uniform float u_strength;
uniform float u_shock;
uniform vec3 u_tint;

void main() {
  vec2 px = vec2(v_uv.x, 1.0 - v_uv.y) * u_res;
  vec2 push = vec2(0.0);
  float shine = 0.0;
  float split = 0.0;
  for (int i = 0; i < ${String(MAX_WAVES)}; i++) {
    if (i >= u_count) break;
    vec4 wave = u_waves[i];
    vec2 d = px - wave.xy;
    float dist = length(d);
    vec2 dir = dist > 0.5 ? d / dist : vec2(0.0);
    float age = wave.z;
    float front = u_reach * (1.0 - pow(1.0 - age, 2.2));
    float fade = pow(1.0 - age, 1.4) * smoothstep(0.0, 0.05, age);
    if (u_shock > 0.5) {
      float band = u_reach * 0.13;
      float x = (dist - front) / band;
      float ring = exp(-x * x * 2.0);
      push += dir * ring * fade * u_reach * 0.17 * u_strength;
      split += ring * fade;
      shine += exp(-x * x * 9.0) * fade * 0.5;
    } else {
      float width = u_reach * 0.17;
      float behind = front - dist;
      float envelope = smoothstep(-width * 0.55, 0.0, behind) * exp(-max(behind, 0.0) / (width * 1.9));
      float phase = behind / width * 6.2832;
      push += dir * sin(phase) * envelope * fade * u_reach * 0.055 * u_strength;
      float slope = cos(phase) * envelope * fade;
      float facing = 0.55 + 0.45 * dot(dir, normalize(vec2(-0.6, -0.8)));
      shine += slope * facing * 0.34;
    }
  }
  vec2 at = (px - push) / u_res;
  vec2 shift = u_shock > 0.5 ? push / u_res * 0.22 * split : push / u_res * 0.08;
  vec3 color = vec3(
    texture2D(u_image, clamp(vec2(at.x - shift.x, 1.0 - at.y + shift.y), 0.0, 1.0)).r,
    texture2D(u_image, clamp(vec2(at.x, 1.0 - at.y), 0.0, 1.0)).g,
    texture2D(u_image, clamp(vec2(at.x + shift.x, 1.0 - at.y - shift.y), 0.0, 1.0)).b);
  float lit = shine * min(1.0, u_strength);
  color = lit > 0.0 ? mix(color, u_tint, min(lit, 0.6)) : color * (1.0 + lit * 0.7);
  gl_FragColor = vec4(color, 1.0);
}`;

/** A flat sheet placed in 3D. Positions arrive projected, with depth in w. */
export const sheetVertex = `
attribute vec4 a_pos;
attribute vec2 a_uv;
varying vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = a_pos;
}`;

export const sheetFragment = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_image;
uniform vec2 u_texel;
void main() {
  // Four nearby samples keep small text calm where the far side is squeezed.
  vec4 color = texture2D(u_image, v_uv) * 0.4;
  color += texture2D(u_image, v_uv + u_texel * vec2(0.35, 0.35)) * 0.15;
  color += texture2D(u_image, v_uv + u_texel * vec2(-0.35, 0.35)) * 0.15;
  color += texture2D(u_image, v_uv + u_texel * vec2(0.35, -0.35)) * 0.15;
  color += texture2D(u_image, v_uv + u_texel * vec2(-0.35, -0.35)) * 0.15;
  gl_FragColor = color;
}`;
