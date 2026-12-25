import type { AnimatedBackground, AnimatedBackgroundId } from "../domain/animatedBackgrounds";
import type { ActiveClick } from "../domain/clickEffects";
import type { Size } from "../domain/showcase";
import type { SheetCorners } from "../domain/studioCamera";
import { backgroundFragment, flatVertex, MAX_WAVES, sheetFragment, sheetVertex, wavesFragment } from "./studioShaders";

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Box = Size & { readonly x: number; readonly y: number };

export type WaveOptions = {
  readonly shockwave: boolean;
  /** Pixels the outermost wave travels. */
  readonly reach: number;
  /** 1 is the natural strength. */
  readonly strength: number;
  readonly color: string;
};

export type EffectLayer = { readonly canvas: OffscreenCanvas; readonly context: OffscreenCanvasRenderingContext2D };

/**
 * Everything `paintFrame` needs beyond a plain 2D canvas. Each painter returns
 * false when the graphics card is not available, and the caller then draws the
 * plain version of the effect.
 */
export type FrameEffects = {
  /** A cleared scratch canvas. The same name returns the same canvas again. */
  layer(name: "media" | "screen" | "sheet" | "pointer", size: Size): EffectLayer | null;
  background(target: Canvas2D, background: AnimatedBackground, stage: Size, time: number): boolean;
  /** `clicks` are in pixels of `source`, which is drawn into `box`. */
  waves(target: Canvas2D, source: OffscreenCanvas, box: Box, clicks: readonly ActiveClick[], options: WaveOptions): boolean;
  sheet(target: Canvas2D, source: OffscreenCanvas, corners: SheetCorners, stage: Size): boolean;
}

/** Longest edge of an animated background; it is soft enough to be enlarged. */
const backgroundLimit = 1600;
/** A context lost this often is a driver problem that retrying will not fix. */
const maxLosses = 3;

type ProgramName = AnimatedBackgroundId | "waves" | "sheet";
type Program = { readonly handle: WebGLProgram; readonly uniform: (name: string) => WebGLUniformLocation | null };

/** One drawing context with the programs, buffers and texture that belong to it. */
class Device {
  readonly canvas = new OffscreenCanvas(1, 1);
  readonly gl: WebGLRenderingContext;
  private readonly programs = new Map<ProgramName, Program>();
  private readonly buffer: WebGLBuffer;
  private readonly texture: WebGLTexture;

  constructor() {
    const gl = this.canvas.getContext("webgl", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      // A software fallback would stutter; the plain effects look better than that.
      failIfMajorPerformanceCaveat: true,
    });
    if (gl === null) throw new Error("WebGL is not available");
    this.gl = gl;
    this.buffer = gl.createBuffer();
    this.texture = gl.createTexture();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    // Clamped and unfiltered by size, because video frames are rarely powers of two.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.disable(gl.BLEND);
  }

  use(name: ProgramName, size: Size): Program {
    const { gl, canvas } = this;
    // Only ever grown: resizing for every pass would reallocate it each frame.
    if (canvas.width < size.width) canvas.width = size.width;
    if (canvas.height < size.height) canvas.height = size.height;
    // The picture sits in the top left corner of the canvas, where drawImage reads it.
    gl.viewport(0, canvas.height - size.height, size.width, size.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let program = this.programs.get(name);
    if (program === undefined) {
      program = this.compile(name);
      this.programs.set(name, program);
    }
    gl.useProgram(program.handle);
    return program;
  }

  private compile(name: ProgramName): Program {
    const { gl } = this;
    const [vertex, fragment] = name === "waves" ? [flatVertex, wavesFragment]
      : name === "sheet" ? [sheetVertex, sheetFragment]
        : [flatVertex, backgroundFragment(name)];
    const handle = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type);
      if (shader === null) throw new Error("WebGL could not create a shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(handle, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(handle);
    if (gl.getProgramParameter(handle, gl.LINK_STATUS) !== true) {
      throw new Error(gl.getProgramInfoLog(handle) ?? "A Studio effect could not be prepared");
    }
    const locations = new Map<string, WebGLUniformLocation | null>();
    return {
      handle,
      uniform: (uniform): WebGLUniformLocation | null => {
        let location = locations.get(uniform);
        if (location === undefined) {
          location = gl.getUniformLocation(handle, uniform);
          locations.set(uniform, location);
        }
        return location;
      },
    };
  }

  upload(source: OffscreenCanvas): void {
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA, this.gl.RGBA, this.gl.UNSIGNED_BYTE, source);
  }

  /** `data` holds the attributes interleaved, in the order given. */
  drawTriangles(program: Program, attributes: readonly (readonly [string, number])[], data: readonly number[]): void {
    const { gl } = this;
    const stride = attributes.reduce((total, [, size]) => total + size, 0);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW);
    let offset = 0;
    for (const [name, size] of attributes) {
      const location = gl.getAttribLocation(program.handle, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride * 4, offset * 4);
      offset += size;
    }
    gl.drawArrays(gl.TRIANGLES, 0, data.length / stride);
  }

  dispose(): void {
    for (const program of this.programs.values()) this.gl.deleteProgram(program.handle);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteTexture(this.texture);
    // Browsers allow only a few contexts at once, so this one is handed back now.
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

const fullScreen = [-1, -1, 3, -1, -1, 3] as const;

/** Studio's graphics-card effects. Nothing is created until an effect is used. */
export class StudioGl implements FrameEffects {
  private device: Device | null = null;
  private losses = 0;
  private broken = false;
  private readonly layers = new Map<string, EffectLayer>();

  /** False once an effect had to be replaced by its plain version. */
  get available(): boolean {
    return !this.broken;
  }

  /** Starts the graphics card now and reports whether it can be used. */
  probe(): boolean {
    return this.run(() => undefined);
  }

  layer(name: "media" | "screen" | "sheet" | "pointer", size: Size): EffectLayer | null {
    if (typeof OffscreenCanvas === "undefined") return null;
    const width = Math.max(1, Math.ceil(size.width));
    const height = Math.max(1, Math.ceil(size.height));
    const existing = this.layers.get(name);
    if (existing?.canvas.width === width && existing.canvas.height === height) {
      existing.context.clearRect(0, 0, width, height);
      return existing;
    }
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context === null) return null;
    const created = { canvas, context };
    this.layers.set(name, created);
    return created;
  }

  background(target: Canvas2D, background: AnimatedBackground, stage: Size, time: number): boolean {
    const scale = Math.min(1, backgroundLimit / Math.max(stage.width, stage.height));
    const size = { width: Math.max(1, Math.round(stage.width * scale)), height: Math.max(1, Math.round(stage.height * scale)) };
    return this.run((device) => {
      const { gl } = device;
      const program = device.use(background.id, size);
      gl.uniform2f(program.uniform("u_res"), size.width, size.height);
      gl.uniform1f(program.uniform("u_time"), time * (background.speed / 100));
      gl.uniform1f(program.uniform("u_grain"), background.grain / 100);
      gl.uniform3fv(program.uniform("u_c[0]"), background.colors.flatMap(channels));
      device.drawTriangles(program, [["a_pos", 2]], fullScreen);
      target.drawImage(device.canvas, 0, 0, size.width, size.height, 0, 0, stage.width, stage.height);
    });
  }

  waves(target: Canvas2D, source: OffscreenCanvas, box: Box, clicks: readonly ActiveClick[], options: WaveOptions): boolean {
    const size = { width: source.width, height: source.height };
    const shown = clicks.slice(-MAX_WAVES);
    const waves = new Float32Array(MAX_WAVES * 4);
    shown.forEach((click, index) => waves.set([click.x, click.y, click.progress, 0], index * 4));
    return this.run((device) => {
      const { gl } = device;
      const program = device.use("waves", size);
      device.upload(source);
      gl.uniform2f(program.uniform("u_res"), size.width, size.height);
      gl.uniform4fv(program.uniform("u_waves[0]"), waves);
      gl.uniform1i(program.uniform("u_count"), shown.length);
      gl.uniform1f(program.uniform("u_reach"), Math.max(1, options.reach));
      gl.uniform1f(program.uniform("u_strength"), options.strength);
      gl.uniform1f(program.uniform("u_shock"), options.shockwave ? 1 : 0);
      gl.uniform3fv(program.uniform("u_tint"), channels(options.color));
      device.drawTriangles(program, [["a_pos", 2]], fullScreen);
      target.drawImage(device.canvas, 0, 0, size.width, size.height, box.x, box.y, box.width, box.height);
    });
  }

  sheet(target: Canvas2D, source: OffscreenCanvas, corners: SheetCorners, stage: Size): boolean {
    const size = { width: Math.ceil(stage.width), height: Math.ceil(stage.height) };
    return this.run((device) => {
      const { gl } = device;
      const program = device.use("sheet", size);
      device.upload(source);
      gl.uniform2f(program.uniform("u_texel"), 1 / source.width, 1 / source.height);
      device.drawTriangles(program, [["a_pos", 4], ["a_uv", 2]], sheetVertices(corners, size));
      target.drawImage(device.canvas, 0, 0, size.width, size.height, 0, 0, size.width, size.height);
    });
  }

  /**
   * Runs one effect, starting over with a new context if the old one was lost,
   * which a driver update, sleep or another app can cause at any moment.
   */
  private run(paint: (device: Device) => void): boolean {
    while (!this.broken) {
      try {
        this.device ??= new Device();
        paint(this.device);
        if (!this.device.gl.isContextLost()) return true;
      } catch {
        // A lost context also makes compiling and drawing fail; only that is retried.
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
    this.layers.clear();
  }
}

function channels(hex: string): readonly [number, number, number] {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (match === null) return [1, 1, 1];
  const part = (index: number): number => Number.parseInt(match[index] ?? "ff", 16) / 255;
  return [part(1), part(2), part(3)];
}

/** Two triangles of (x, y, z, w, u, v). Depth in `w` keeps the picture straight in perspective. */
export function sheetVertices(corners: SheetCorners, stage: Size): readonly number[] {
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;
  const vertex = (corner: SheetCorners[number], u: number, v: number): readonly number[] => [
    ((corner.x / stage.width) * 2 - 1) * corner.w,
    (1 - (corner.y / stage.height) * 2) * corner.w,
    0, corner.w, u, v,
  ];
  const a = vertex(topLeft, 0, 1);
  const b = vertex(topRight, 1, 1);
  const c = vertex(bottomRight, 1, 0);
  const d = vertex(bottomLeft, 0, 0);
  return [...a, ...b, ...c, ...a, ...c, ...d];
}
