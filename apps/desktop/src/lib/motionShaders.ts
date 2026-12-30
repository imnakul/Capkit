/*
 * Motion's shaders. Colours are premultiplied. The picture arrives as sRGB
 * and leaves unchanged when it faces the viewer; only the metal and glass of
 * the 3D devices are lit in linear light.
 */

const header = `#version 300 es
precision highp float;
`;

export const sheetVertex = `${header}
in vec2 a_pos;
uniform mat4 u_mvp;
uniform mat4 u_modelView;
uniform vec2 u_size;
uniform float u_grow;
uniform float u_z;
out vec2 v_uv;
out vec3 v_eye;
void main() {
  vec2 grown = a_pos * (1.0 + u_grow);
  vec4 point = vec4(grown * u_size, u_z, 1.0);
  v_uv = vec2(0.5 + grown.x, 0.5 - grown.y);
  v_eye = (u_modelView * point).xyz;
  gl_Position = u_mvp * point;
}`;

/** A soft bar of light that crosses the picture as it turns. */
const shine = `
float shineAt(vec2 uv, vec3 normal, float ratio) {
  float along = (uv.x - 0.5) * 0.8 + (uv.y - 0.5) * 0.35 / max(ratio, 0.4);
  float place = normal.x * 1.9 - normal.y * 0.9;
  float wide = smoothstep(0.34, 0.0, abs(along - place + 0.28));
  float thin = smoothstep(0.05, 0.0, abs(along - place - 0.16));
  // Nothing covers a picture that faces the viewer.
  return (wide * 0.75 + thin * 0.45) * smoothstep(0.02, 0.22, length(normal.xy));
}`;

export const sheetFragment = `${header}
in vec2 v_uv;
in vec3 v_eye;
uniform sampler2D u_picture;
uniform vec3 u_normal;
uniform float u_ratio;
uniform float u_opacity;
uniform float u_edge;
uniform float u_shine;
uniform float u_focus;
uniform float u_blur;
uniform float u_blurLimit;
out vec4 o_color;
${shine}
/** One pixel of the output, in shares of the picture. It keeps the edges smooth. */
vec2 g_pixel;
vec4 at(vec2 uv, float bias) {
  vec2 inside = clamp(min(uv, 1.0 - uv) / g_pixel + 0.5, 0.0, 1.0);
  return texture(u_picture, clamp(uv, 0.0, 1.0), bias) * inside.x * inside.y;
}
vec4 blurred(vec2 uv, float radius) {
  vec2 across = dFdx(uv) * radius;
  vec2 down = dFdy(uv) * radius;
  float bias = max(0.0, log2(radius * 0.55));
  vec4 total = at(uv, bias) * 1.2;
  float weight = 1.2;
  for (int i = 0; i < 22; i++) {
    float turn = float(i) + 0.5;
    float far = sqrt(turn / 22.0);
    float angle = turn * 2.399963;
    total += at(uv + across * cos(angle) * far + down * sin(angle) * far, bias);
    weight += 1.0;
  }
  return total / weight;
}
void main() {
  g_pixel = max(abs(dFdx(v_uv)) + abs(dFdy(v_uv)), vec2(1e-5));
  float depth = -v_eye.z;
  float radius = min(u_blurLimit, u_blur * abs(depth - u_focus) / max(depth, 0.01));
  vec4 color = radius > 0.7 ? blurred(v_uv, radius) : at(v_uv, -0.25);
  if (u_edge > 0.0) {
    // The side of the card takes the colour of its border, lit from above.
    float light = 0.42 + 0.3 * smoothstep(0.55, 0.0, v_uv.y);
    color = vec4(color.rgb * light, color.a);
  } else if (u_shine > 0.0) {
    color.rgb += (color.a - color.rgb) * shineAt(v_uv, u_normal, u_ratio) * u_shine;
  }
  o_color = color * u_opacity;
}`;

export const modelVertex = `${header}
in vec3 a_pos;
in vec3 a_normal;
in vec2 a_uv;
uniform mat4 u_mvp;
uniform mat4 u_modelView;
out vec3 v_eye;
out vec3 v_normal;
out vec2 v_uv;
void main() {
  vec4 eye = u_modelView * vec4(a_pos, 1.0);
  v_eye = eye.xyz;
  v_normal = mat3(u_modelView) * a_normal;
  v_uv = a_uv;
  gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

export const modelFragment = `${header}
in vec3 v_eye;
in vec3 v_normal;
in vec2 v_uv;
uniform sampler2D u_picture;
uniform float u_screen;
uniform float u_sideways;
uniform float u_ratio;
uniform vec3 u_color;
uniform float u_metal;
uniform float u_rough;
uniform float u_opacity;
uniform float u_shine;
out vec4 o_color;
${shine}
/* A photo studio: dark floor, soft walls, a large lamp above and a strip on each side. */
vec3 studio(vec3 dir, float rough) {
  float soft = 0.06 + rough * 0.6;
  vec3 room = mix(vec3(0.10, 0.10, 0.115), vec3(0.46, 0.48, 0.52), smoothstep(-0.7, 0.9, dir.y));
  float top = smoothstep(0.55 - soft, 0.55 + soft, dir.y) * smoothstep(-0.9, 0.2, dir.z);
  float left = smoothstep(0.62 - soft, 0.62 + soft, -dir.x) * smoothstep(0.75, 0.2, abs(dir.y));
  float right = smoothstep(0.78 - soft, 0.78 + soft, dir.x) * smoothstep(0.8, 0.3, abs(dir.y));
  float front = smoothstep(0.7, 1.0, dir.z) * 0.22;
  return room + vec3(1.0, 0.985, 0.96) * top * 1.5 + vec3(0.9, 0.95, 1.0) * left * 1.35 + vec3(1.0, 0.97, 0.93) * right * 0.8 + front;
}
vec3 toDisplay(vec3 light) {
  vec3 held = light * (1.0 + light * 0.08) / (1.0 + light * 0.32);
  return pow(clamp(held, 0.0, 1.0), vec3(1.0 / 2.2));
}
void main() {
  vec3 normal = normalize(v_normal);
  vec3 view = normalize(-v_eye);
  float facing = max(dot(normal, view), 0.0);
  float edge = pow(1.0 - facing, 5.0);
  vec3 mirrored = reflect(-view, normal);
  vec3 color;
  if (u_screen > 0.5) {
    vec2 uv = u_sideways > 0.5 ? vec2(v_uv.y, 1.0 - v_uv.x) : v_uv;
    vec4 picture = texture(u_picture, uv, -0.35);
    color = picture.rgb + (1.0 - picture.a) * vec3(0.0);
    color += (1.0 - color) * (shineAt(uv, normal, u_ratio) * u_shine + edge * 0.35);
  } else {
    vec3 base = mix(vec3(0.04), u_color, u_metal);
    vec3 fresnel = base + (max(vec3(1.0 - u_rough), base) - base) * edge;
    vec3 mirror = studio(mirrored, u_rough) * fresnel;
    vec3 even = studio(normal, 1.0) * u_color * (1.0 - u_metal);
    color = toDisplay(mirror + even * 0.85);
  }
  o_color = vec4(color, 1.0) * u_opacity;
}`;

export const flatVertex = `${header}
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

/** Adds one finished picture to the running total. */
export const addFragment = `${header}
in vec2 v_uv;
uniform sampler2D u_picture;
uniform float u_weight;
out vec4 o_color;
void main() {
  o_color = texture(u_picture, v_uv) * u_weight;
}`;
