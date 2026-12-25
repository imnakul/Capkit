import type { ModelPart } from "../domain/glb";
import { multiply, project, translation, type Camera, type Matrix } from "../domain/motionCamera";
import type { ModelFinish } from "../domain/motionProject";
import type { Size } from "../domain/showcase";
import { addFragment, flatVertex, modelFragment, modelVertex, sheetFragment, sheetVertex } from "./motionShaders";

/** A painted picture. A new `version` means new content. */
export type Picture = { readonly key: string; readonly version: number; readonly canvas: OffscreenCanvas };

export type StageItem = {
  readonly picture: Picture;
  readonly world: Matrix;
  /** Stage heights. */
  readonly box: Size;
  readonly opacity: number;
  readonly model: { readonly parts: readonly ModelPart[]; readonly place: Matrix; readonly finish: ModelFinish; readonly sideways: boolean; readonly ratio: number } | null;
};

/** One camera position. The weights of all passes add up to 1. */
export type StagePass = { readonly weight: number; readonly camera: Camera; readonly items: readonly StageItem[] };

/** Percentages. */
export type StageStyle = { readonly depth: number; readonly shine: number };

/** Linear light. The lighter metal of the buttons follows the frame. */
export const finishColors: Readonly<Record<ModelFinish, readonly [number, number, number]>> = {
  graphite: [0.115, 0.118, 0.13],
  silver: [0.76, 0.77, 0.79],
  sand: [0.72, 0.6, 0.46],
  blue: [0.17, 0.26, 0.42],
};
const painted: ReadonlySet<string> = new Set(["frame", "back", "accent", "trackpad"]);

/** Depth of a card, in shares of its height. */
const thickness = 0.014;
/** Distance between the layers that make up the side of a card, in pixels. */
const layerGap = 1.2;
const maxLosses = 3;

type Program = { readonly handle: WebGLProgram; readonly at: (name: string) => WebGLUniformLocation | null };
type Target = { readonly frame: WebGLFramebuffer; readonly texture: WebGLTexture };
type Mesh = { readonly part: ModelPart; readonly array: WebGLVertexArrayObject; readonly buffers: readonly WebGLBuffer[] };

class Device {
  readonly canvas = new OffscreenCanvas(1, 1);
  readonly gl: WebGL2RenderingContext;
  /** False on cards that cannot add up many pictures without losing colour. */
  readonly precise: boolean;
  private readonly sheet: Program;
  private readonly model: Program;
  private readonly adder: Program;
  private readonly square: WebGLVertexArrayObject;
  private readonly squareBuffer: WebGLBuffer;
  private readonly pictures = new Map<string, { readonly texture: WebGLTexture; version: number }>();
  private readonly meshes = new Map<readonly ModelPart[], readonly Mesh[]>();
  private size: Size = { width: 0, height: 0 };
  private smooth: { readonly frame: WebGLFramebuffer; readonly color: WebGLRenderbuffer; readonly depth: WebGLRenderbuffer } | null = null;
  private resolved: Target | null = null;
  private total: Target | null = null;

  constructor() {
    const gl = this.canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      // The plain drawing is steadier than a processor pretending to be a graphics card.
      failIfMajorPerformanceCaveat: true,
    });
    if (gl === null) throw new Error("WebGL 2 is not available");
    this.gl = gl;
    this.precise = gl.getExtension("EXT_color_buffer_float") !== null || gl.getExtension("EXT_color_buffer_half_float") !== null;
    this.sheet = compile(gl, sheetVertex, sheetFragment);
    this.model = compile(gl, modelVertex, modelFragment);
    this.adder = compile(gl, flatVertex, addFragment);
    this.square = gl.createVertexArray();
    this.squareBuffer = gl.createBuffer();
    gl.bindVertexArray(this.square);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.squareBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.enable(gl.BLEND);
  }

  resize(size: Size): void {
    if (size.width === this.size.width && size.height === this.size.height) return;
    const { gl } = this;
    this.dropTargets();
    this.size = size;
    this.canvas.width = size.width;
    this.canvas.height = size.height;
    // Reading the limits waits for the card, so it only happens here.
    const samples = Math.min(4, Number(gl.getParameter(gl.MAX_SAMPLES)));
    const buffer = (format: number, attachment: number): WebGLRenderbuffer => {
      const created = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, created);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, size.width, size.height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attachment, gl.RENDERBUFFER, created);
      return created;
    };
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    this.smooth = { frame, color: buffer(gl.RGBA8, gl.COLOR_ATTACHMENT0), depth: buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT) };
    this.resolved = this.target(gl.RGBA8);
    this.total = this.target(this.precise ? gl.RGBA16F : gl.RGBA8);
  }

  private target(format: number): Target {
    const { gl } = this;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, this.size.width, this.size.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("The graphics card cannot draw at this size");
    return { frame, texture };
  }

  private dropTargets(): void {
    const { gl } = this;
    for (const target of [this.resolved, this.total]) {
      if (target === null) continue;
      gl.deleteFramebuffer(target.frame);
      gl.deleteTexture(target.texture);
    }
    if (this.smooth !== null) {
      gl.deleteFramebuffer(this.smooth.frame);
      gl.deleteRenderbuffer(this.smooth.color);
      gl.deleteRenderbuffer(this.smooth.depth);
    }
    this.resolved = null;
    this.total = null;
    this.smooth = null;
  }

  private show({ key, version, canvas }: Picture): void {
    const { gl } = this;
    let entry = this.pictures.get(key);
    if (entry === undefined) {
      entry = { texture: gl.createTexture(), version: Number.NaN };
      this.pictures.set(key, entry);
      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      // Keeps text readable on a surface seen from the side.
      const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
      if (sharp !== null) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    if (entry.version === version) return;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.generateMipmap(gl.TEXTURE_2D);
    entry.version = version;
  }

  /** Frees pictures and models that are no longer on the stage. */
  keep(keys: ReadonlySet<string>, models: ReadonlySet<readonly ModelPart[]>): void {
    const { gl } = this;
    for (const [key, { texture }] of this.pictures) {
      if (keys.has(key)) continue;
      gl.deleteTexture(texture);
      this.pictures.delete(key);
    }
    for (const [parts, meshes] of this.meshes) {
      if (models.has(parts)) continue;
      for (const mesh of meshes) {
        gl.deleteVertexArray(mesh.array);
        for (const buffer of mesh.buffers) gl.deleteBuffer(buffer);
      }
      this.meshes.delete(parts);
    }
  }

  render(passes: readonly StagePass[], style: StageStyle): void {
    const { gl, smooth, resolved, total } = this;
    if (smooth === null || resolved === null || total === null) return;
    const { width, height } = this.size;
    const single = passes.length === 1 && passes[0]?.weight === 1;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    if (!single) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, total.frame);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    for (const pass of passes) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, smooth.frame);
      gl.depthMask(true);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      this.drawItems(pass, style);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, smooth.frame);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, resolved.frame);
      gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      if (!single) this.add(resolved.texture, total.frame, pass.weight);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.add(single ? resolved.texture : total.texture, null, 1);
  }

  private add(texture: WebGLTexture, frame: WebGLFramebuffer | null, weight: number): void {
    const { gl, adder } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(adder.handle);
    gl.uniform1f(adder.at("u_weight"), weight);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindVertexArray(this.square);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private drawItems({ camera, items }: StagePass, style: StageStyle): void {
    const placed = items.map((item) => {
      const modelView = multiply(camera.view, item.world);
      return { item, modelView, depth: modelView[14] ?? 0 };
    });
    // The far ones first: soft edges need something behind them.
    placed.sort((a, b) => a.depth - b.depth);
    for (const { item, modelView } of placed) {
      if (item.opacity <= 0.001) continue;
      if (item.model === null) this.drawSheet(item, modelView, camera, style);
      else this.drawModel(item, item.model, modelView, camera, style);
    }
  }

  private drawSheet({ picture, box, opacity }: StageItem, modelView: Matrix, camera: Camera, style: StageStyle): void {
    const { gl, sheet, size } = this;
    const matrix = multiply(camera.projection, modelView);
    const deep = thickness * box.height;
    const reach = sideReach(matrix, box, deep, size);
    const normal = facing(modelView);
    const [x, y, z] = normal;
    const seenFromFront = x * (modelView[12] ?? 0) + y * (modelView[13] ?? 0) + z * (modelView[14] ?? 0) < 0;
    const blurLimit = size.height * 0.03;
    const blur = (style.depth / 100) * size.height * 0.14;
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(sheet.handle);
    gl.bindVertexArray(this.square);
    this.show(picture);
    gl.uniformMatrix4fv(sheet.at("u_mvp"), false, matrix);
    gl.uniformMatrix4fv(sheet.at("u_modelView"), false, modelView);
    gl.uniform2f(sheet.at("u_size"), box.width, box.height);
    // Room around the picture for its smooth or blurred edge.
    gl.uniform1f(sheet.at("u_grow"), (2 * (style.depth > 0 ? blurLimit + 2 : 2)) / Math.max(24, reach.shortest));
    gl.uniform3f(sheet.at("u_normal"), ...normal);
    gl.uniform1f(sheet.at("u_ratio"), box.width / box.height);
    gl.uniform1f(sheet.at("u_opacity"), opacity);
    gl.uniform1f(sheet.at("u_shine"), style.shine / 100 * 0.5);
    gl.uniform1f(sheet.at("u_focus"), camera.distance);
    gl.uniform1f(sheet.at("u_blur"), blur);
    gl.uniform1f(sheet.at("u_blurLimit"), blurLimit);
    const layers = Math.min(48, Math.floor(reach.side / layerGap));
    const layer = (index: number, edge: boolean): void => {
      gl.uniform1f(sheet.at("u_z"), index === 0 ? 0 : (-deep * index) / layers);
      gl.uniform1f(sheet.at("u_edge"), edge ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    if (seenFromFront) {
      for (let index = layers; index > 0; index -= 1) layer(index, true);
      layer(0, false);
    } else {
      // Seen from behind it is only the back of a card.
      for (let index = 0; index <= layers; index += 1) layer(index, true);
    }
  }

  private drawModel(item: StageItem, model: NonNullable<StageItem["model"]>, modelView: Matrix, camera: Camera, style: StageStyle): void {
    const { gl, model: program } = this;
    const placed = multiply(modelView, model.place);
    const meshes = this.meshes.get(model.parts) ?? this.load(model.parts);
    const finish = finishColors[model.finish];
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(program.handle);
    this.show(item.picture);
    gl.uniformMatrix4fv(program.at("u_mvp"), false, multiply(camera.projection, placed));
    gl.uniformMatrix4fv(program.at("u_modelView"), false, placed);
    gl.uniform1f(program.at("u_opacity"), item.opacity);
    gl.uniform1f(program.at("u_sideways"), model.sideways ? 1 : 0);
    gl.uniform1f(program.at("u_ratio"), model.ratio);
    gl.uniform1f(program.at("u_shine"), style.shine / 100 * 0.5);
    const draw = (): void => {
      for (const { part, array } of meshes) {
        gl.uniform1f(program.at("u_screen"), part.role === "screen" ? 1 : 0);
        gl.uniform3f(program.at("u_color"), ...(painted.has(part.role) ? finish : part.color));
        gl.uniform1f(program.at("u_metal"), part.metallic);
        gl.uniform1f(program.at("u_rough"), part.roughness);
        gl.bindVertexArray(array);
        gl.drawElements(gl.TRIANGLES, part.indices.length, gl.UNSIGNED_SHORT, 0);
      }
    };
    if (item.opacity < 1) {
      // Depth first, so a half see-through device does not show its inside.
      gl.colorMask(false, false, false, false);
      draw();
      gl.colorMask(true, true, true, true);
    }
    draw();
  }

  private load(parts: readonly ModelPart[]): readonly Mesh[] {
    const { gl } = this;
    const meshes = parts.map((part): Mesh => {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const buffers = ([[0, 3, part.positions], [1, 3, part.normals], [2, 2, part.uvs]] as const).flatMap(([location, size, values]) => {
        if (values === null) return [];
        const buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
        return [buffer];
      });
      const indices = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.indices, gl.STATIC_DRAW);
      return { part, array, buffers: [...buffers, indices] };
    });
    this.meshes.set(parts, meshes);
    return meshes;
  }

  dispose(): void {
    this.keep(new Set(), new Set());
    this.dropTargets();
    for (const { handle } of [this.sheet, this.model, this.adder]) this.gl.deleteProgram(handle);
    this.gl.deleteVertexArray(this.square);
    this.gl.deleteBuffer(this.squareBuffer);
    // Browsers allow only a few contexts at once, so this one is handed back now.
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

function compile(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
  const handle = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (shader === null) throw new Error("WebGL could not create a shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(handle, shader);
    gl.deleteShader(shader);
  }
  ["a_pos", "a_normal", "a_uv"].forEach((name, location) => { gl.bindAttribLocation(handle, location, name); });
  gl.linkProgram(handle);
  if (gl.getProgramParameter(handle, gl.LINK_STATUS) !== true) throw new Error(gl.getProgramInfoLog(handle) ?? "The 3D drawing could not be prepared");
  const locations = new Map<string, WebGLUniformLocation | null>();
  return {
    handle,
    at: (name): WebGLUniformLocation | null => {
      let location = locations.get(name);
      if (location === undefined) {
        location = gl.getUniformLocation(handle, name);
        locations.set(name, location);
      }
      return location;
    },
  };
}

function facing(modelView: Matrix): [number, number, number] {
  const [x, y, z] = [modelView[8] ?? 0, modelView[9] ?? 0, modelView[10] ?? 1];
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** How many pixels of a card's side can be seen, and its shortest edge. */
export function sideReach(matrix: Matrix, box: Size, deep: number, stage: Size): { readonly side: number; readonly shortest: number } {
  const back = multiply(matrix, translation(0, 0, -deep));
  const corners = ([[-1, 1], [1, 1], [1, -1], [-1, -1]] as const).map(([x, y]) => {
    const at = (from: Matrix): { x: number; y: number } => {
      const point = project(from, (x * box.width) / 2, (y * box.height) / 2, 0);
      // A corner beside or behind the camera has no place on the stage; close to it is good enough.
      const w = Math.max(0.05, point.w) * 2;
      return { x: (point.x / w) * stage.width, y: (point.y / w) * stage.height };
    };
    return { near: at(matrix), far: at(back) };
  });
  const edges = corners.map(({ near }, index) => {
    const next = corners[(index + 1) % 4]?.near ?? near;
    return Math.hypot(next.x - near.x, next.y - near.y);
  });
  return {
    side: Math.max(...corners.map(({ near, far }) => Math.hypot(near.x - far.x, near.y - far.y))),
    shortest: Math.min(...edges),
  };
}

/** Motion's 3D stage. The graphics card is only used once something is drawn. */
export class MotionGl {
  private device: Device | null = null;
  private losses = 0;
  private broken = false;

  get available(): boolean {
    return !this.broken;
  }

  /** Starts the graphics card now and reports whether it can be used. */
  probe(): boolean {
    return this.run(() => undefined);
  }

  /** How many moments may be added up for motion blur. */
  moments(wanted: number): number {
    return this.device?.precise === false ? 1 : wanted;
  }

  /**
   * The finished picture on a see-through canvas, or null without a graphics
   * card. The canvas is used again by the next call. `kept` names the pictures
   * that stay in the memory of the card for later shots.
   */
  render(size: Size, passes: readonly StagePass[], style: StageStyle, kept: ReadonlySet<string>): OffscreenCanvas | null {
    const done = this.run((device) => {
      device.resize(size);
      device.render(passes, style);
      const items = passes.flatMap((pass) => pass.items);
      device.keep(kept, new Set(items.flatMap((item) => item.model === null ? [] : [item.model.parts])));
    });
    return done ? this.device?.canvas ?? null : null;
  }

  /** Starts over with a new context when the old one was lost, as Studio's effects do. */
  private run(paint: (device: Device) => void): boolean {
    while (!this.broken) {
      try {
        this.device ??= new Device();
        paint(this.device);
        if (!this.device.gl.isContextLost()) return true;
      } catch {
        if (this.device?.gl.isContextLost() !== true) this.broken = true;
      }
      this.device?.dispose();
      this.device = null;
      this.losses += 1;
      if (this.losses >= maxLosses) this.broken = true;
    }
    return false;
  }

  close(): void {
    this.device?.dispose();
    this.device = null;
  }
}
