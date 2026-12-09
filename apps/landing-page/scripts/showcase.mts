/**
 * Renders premium showcase images of the landing page.
 *
 * 1. Captures real screenshots of the running site (each section as a
 *    1440×900 "screen", the full page as contiguous slices, and the hero in
 *    every accent the Personalise picker offers).
 * 2. Lays them out in 3D compositions (plain HTML + CSS) and renders each one
 *    at 3840×2400.
 *
 * Uses the installed Microsoft Edge over the DevTools protocol, so it needs no
 * extra dependency. Serve a production build first:
 *
 *   pnpm --filter @snaphub/landing-page build
 *   pnpm --filter @snaphub/landing-page start -p 3199
 *   node apps/landing-page/scripts/showcase.mts [--url http://localhost:3199/] [--compose-only]
 *
 * `--compose-only` reuses the last captures, for iterating on layouts.
 *
 * Output: apps/landing-page/showcase-out/ (git-ignored).
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "showcase-out");
const FRAMES = join(OUT, "frames");
const EDGE_CANDIDATES = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
];
/** Screen size every section is framed at, in CSS pixels. */
const SCREEN = { width: 1440, height: 900 };
/** Composition canvas in CSS pixels; rendered at 2× for a 3840×2400 file. */
const CANVAS = { width: 1920, height: 1200 };
const SCALE = 2;

/** The accents offered by the Personalise picker, default first. */
const ACCENTS = [
  { name: "ember", hex: "#E2774F" },
  { name: "lime", hex: "#D9FF43" },
  { name: "cyan", hex: "#39E7FF" },
  { name: "violet", hex: "#7C5CFF" },
  { name: "pink", hex: "#FF4FD8" },
  { name: "amber", hex: "#FFB547" },
  { name: "green", hex: "#39FF88" },
] as const;

function argument(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value ?? fallback;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Same rule as the Personalise picker: dark ink on light accents. */
function onAccent(hex: string): string {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return luminance > 0.32 ? "#15130F" : "#FFFFFF";
}

/* -------------------------------------------------------------------------- */
/* Minimal DevTools protocol client                                            */

type Waiter = { resolve: (value: unknown) => void; reject: (error: Error) => void };

class DevTools {
  private readonly socket: WebSocket;
  private readonly waiters = new Map<number, Waiter>();
  private readonly events = new Map<string, (params: unknown) => void>();
  private nextId = 1;

  constructor(socket: WebSocket) {
    this.socket = socket;
    socket.addEventListener("message", (event) => {
      const message: unknown = JSON.parse(String(event.data));
      if (!isRecord(message)) return;
      if (typeof message.id === "number") {
        const waiter = this.waiters.get(message.id);
        this.waiters.delete(message.id);
        if (isRecord(message.error)) waiter?.reject(new Error(String(message.error.message)));
        else waiter?.resolve(message.result);
      } else if (typeof message.method === "string") {
        this.events.get(message.method)?.(message.params);
      }
    });
  }

  static async connect(url: string): Promise<DevTools> {
    const socket = new WebSocket(url);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("DevTools socket failed")), { once: true });
    });
    return new DevTools(socket);
  }

  send(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => this.waiters.set(id, { resolve, reject }));
  }

  once(method: string, timeout = 30_000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), timeout);
      this.events.set(method, () => {
        clearTimeout(timer);
        this.events.delete(method);
        resolve();
      });
    });
  }

  async evaluate(expression: string): Promise<unknown> {
    const result = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (!isRecord(result) || !isRecord(result.result)) throw new Error("Evaluation returned nothing");
    if (isRecord(result.exceptionDetails)) throw new Error(`Page script failed: ${JSON.stringify(result.exceptionDetails)}`);
    return result.result.value;
  }

  async viewport(width: number, height: number): Promise<void> {
    await this.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: SCALE, mobile: false });
  }

  async open(url: string, settle = 600): Promise<void> {
    const loaded = this.once("Page.loadEventFired");
    await this.send("Page.navigate", { url });
    await loaded;
    await this.evaluate("document.fonts.ready.then(() => true)");
    await delay(settle);
  }

  async shoot(path: string, clip: { x: number; y: number; width: number; height: number }, format: "png" | "jpeg" = "png"): Promise<void> {
    const result = await this.send("Page.captureScreenshot", {
      format,
      ...(format === "jpeg" ? { quality: 92 } : {}),
      clip: { ...clip, scale: 1 },
      captureBeyondViewport: false,
    });
    if (!isRecord(result) || typeof result.data !== "string") throw new Error("Screenshot returned no data");
    writeFileSync(path, Buffer.from(result.data, "base64"));
  }

  close(): void {
    this.socket.close();
  }
}

async function launchBrowser(): Promise<{ tools: DevTools; stop: () => void }> {
  const executable = EDGE_CANDIDATES.find((candidate) => existsSync(candidate));
  if (executable === undefined) throw new Error("Microsoft Edge or Chrome is required to render the showcase");
  const profile = mkdtempSync(join(tmpdir(), "capkit-showcase-"));
  const browser = spawn(executable, [
    "--headless=new",
    // Port 0 lets the browser pick a free port. A fixed port could already
    // belong to another browser, whose tab this script would then drive.
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--hide-scrollbars",
    "--force-color-profile=srgb",
    "--allow-file-access-from-files",
    "--no-first-run",
    "about:blank",
  ], { stdio: "ignore" });
  const stop = (): void => {
    browser.kill();
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500);
  };
  // The browser writes the port it chose into the profile created for this
  // run, so only this browser's endpoint can ever be read from it.
  const portFile = join(profile, "DevToolsActivePort");
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (browser.exitCode !== null) break;
    try {
      // First line is the port; the second is the browser socket path.
      const port = Number(readFileSync(portFile, "utf8").split(/\r?\n/)[0]);
      if (!Number.isInteger(port) || port <= 0 || port > 65_535) throw new Error("The DevTools port is not written yet");
      const response = await fetch(`http://127.0.0.1:${String(port)}/json/list`);
      const targets: unknown = await response.json();
      const page = Array.isArray(targets) ? targets.find((target: unknown) => isRecord(target) && target.type === "page") : undefined;
      if (isRecord(page) && typeof page.webSocketDebuggerUrl === "string") {
        const tools = await DevTools.connect(page.webSocketDebuggerUrl);
        await tools.send("Page.enable");
        await tools.send("Runtime.enable");
        return { tools, stop };
      }
    } catch {
      // The port file or the debugging endpoint is not up yet.
    }
    await delay(200);
  }
  stop();
  throw new Error("The browser never exposed a DevTools endpoint");
}

/* -------------------------------------------------------------------------- */
/* Capture                                                                     */

type Captures = { screens: string[]; slices: string[]; accents: { name: string; hex: string; file: string }[] };

const SECTION_TOPS = `(() => {
  const nodes = [...document.querySelectorAll("main > *"), document.querySelector("footer")].filter(Boolean);
  return nodes.map((node) => Math.round(node.getBoundingClientRect().top + window.scrollY));
})()`;

async function capture(tools: DevTools, url: string): Promise<Captures> {
  mkdirSync(FRAMES, { recursive: true });
  await tools.viewport(SCREEN.width, SCREEN.height);
  await tools.open(url, 1200);
  const height = Number(await tools.evaluate("document.documentElement.scrollHeight"));
  // One tall viewport puts every section in view at once, so each scroll
  // reveal plays and the sticky nav stays at the very top.
  await tools.viewport(SCREEN.width, height);
  await delay(3500);
  const tops = await tools.evaluate(SECTION_TOPS);
  if (!Array.isArray(tops)) throw new Error("Could not measure the page sections");

  const screens: string[] = [];
  // Short closing sections clamp to the same bottom frame; keep one of each.
  const uniqueTops = [...new Set(tops.map((raw) => Math.min(Number(raw), height - SCREEN.height)))];
  for (const [index, top] of uniqueTops.entries()) {
    const file = `screen-${String(index).padStart(2, "0")}.png`;
    await tools.shoot(join(FRAMES, file), { x: 0, y: top, ...SCREEN });
    screens.push(file);
  }

  const slices: string[] = [];
  for (let y = 0, index = 0; y < height; y += SCREEN.height, index += 1) {
    const file = `slice-${String(index).padStart(2, "0")}.png`;
    await tools.shoot(join(FRAMES, file), { x: 0, y, width: SCREEN.width, height: Math.min(SCREEN.height, height - y) });
    slices.push(file);
  }

  const accents: Captures["accents"] = [];
  for (const accent of ACCENTS) {
    await tools.evaluate(`(() => {
      const style = document.getElementById("showcase-accent") ?? document.head.appendChild(Object.assign(document.createElement("style"), { id: "showcase-accent" }));
      style.textContent = ":root, .v2-theme { --token-e8nrHowCo: ${accent.hex} !important; --token-ATIq2UhXP: ${onAccent(accent.hex)} !important; }";
      return true;
    })()`);
    await delay(400);
    const file = `hero-${accent.name}.png`;
    await tools.shoot(join(FRAMES, file), { x: 0, y: 0, ...SCREEN });
    accents.push({ name: accent.name, hex: accent.hex, file });
  }
  const captures = { screens, slices, accents };
  writeFileSync(join(FRAMES, "captures.json"), JSON.stringify(captures, null, 2));
  return captures;
}

function readCaptures(): Captures {
  const parsed: unknown = JSON.parse(readFileSync(join(FRAMES, "captures.json"), "utf8"));
  const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  if (!isRecord(parsed) || !Array.isArray(parsed.accents)) throw new Error("Run without --compose-only first");
  const accents = parsed.accents.flatMap((item: unknown) =>
    isRecord(item) && typeof item.name === "string" && typeof item.hex === "string" && typeof item.file === "string"
      ? [{ name: item.name, hex: item.hex, file: item.file }] : []);
  return { screens: strings(parsed.screens), slices: strings(parsed.slices), accents };
}

/** The hero with the nav bar, in the default accent. */
function heroShot({ accents, screens }: Captures): string {
  return accents[0]?.file ?? pick(screens, 0);
}

/* -------------------------------------------------------------------------- */
/* Compositions                                                                */

const GRAIN = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0"/></filter><rect width="100%" height="100%" filter="url(#n)"/></svg>',
)}")`;

function page(body: string, css: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; background: #0b0c0f; }
    .canvas { position: relative; width: ${String(CANVAS.width)}px; height: ${String(CANVAS.height)}px; overflow: hidden; isolation: isolate; }
    .shot { display: block; width: ${String(SCREEN.width)}px; height: ${String(SCREEN.height)}px; border-radius: 18px; overflow: hidden;
      box-shadow: 0 0 0 1px rgba(255,255,255,0.09), 0 50px 90px -30px rgba(0,0,0,0.9); background: #18191d; }
    .shot img { display: block; width: 100%; height: 100%; object-fit: cover; object-position: top; }
    .grain { position: absolute; inset: 0; background-image: ${GRAIN}; opacity: 0.07; mix-blend-mode: overlay; pointer-events: none; z-index: 50; }
    .vignette { position: absolute; inset: 0; pointer-events: none; z-index: 40; }
    ${css}
  </style></head><body><div class="canvas">${body}<div class="vignette"></div><div class="grain"></div></div></body></html>`;
}

function shot(file: string, extra = ""): string {
  return `<div class="shot ${extra}"><img src="frames/${file}" alt=""></div>`;
}

function pick<T>(items: readonly T[], index: number): T {
  const item = items[index % items.length];
  if (item === undefined) throw new Error("Nothing was captured");
  return item;
}

/** Isometric wall of screens with the hero lifted out of the grid. */
function wall(captures: Captures): string {
  const { screens } = captures;
  const columns = 5;
  const rows = 5;
  const heroAt = { column: 2, row: 2 };
  const others = screens.slice(1);
  let cursor = 0;
  const cells: string[] = [];
  for (let column = 0; column < columns; column += 1) {
    const items: string[] = [];
    for (let row = 0; row < rows; row += 1) {
      const isHero = column === heroAt.column && row === heroAt.row;
      items.push(isHero ? shot(heroShot(captures), "hero") : shot(pick(others, cursor++)));
    }
    cells.push(`<div class="column" style="transform: translateY(${String(column % 2 === 0 ? 0 : -470)}px)">${items.join("")}</div>`);
  }
  return page(
    `<div class="glow"></div><div class="stage"><div class="plane">${cells.join("")}</div></div>`,
    `.canvas { background: radial-gradient(120% 90% at 50% 45%, #1a1512 0%, #0d0d10 55%, #08090b 100%); }
     .glow { position: absolute; left: 50%; top: 48%; width: 1300px; height: 900px; transform: translate(-50%, -50%);
       background: radial-gradient(closest-side, rgba(226,119,79,0.36), rgba(226,119,79,0.08) 55%, transparent); filter: blur(30px); }
     .stage { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
     .plane { position: absolute; left: 0; top: 0; display: flex; gap: 90px; transform-style: preserve-3d;
       transform: translate(-50%, -50%) rotateX(50deg) rotateZ(-32deg) scale(0.34); }
     .column { display: flex; flex-direction: column; gap: 90px; transform-style: preserve-3d; }
     .shot { filter: brightness(0.82); }
     .shot.hero { filter: none; transform: translateZ(200px) scale(1.18);
       box-shadow: 0 0 0 3px rgba(226,119,79,0.9), 0 0 160px 30px rgba(226,119,79,0.35), 0 120px 160px -40px rgba(0,0,0,0.95); }
     .vignette { background: radial-gradient(75% 70% at 50% 50%, transparent 35%, rgba(6,7,9,0.85) 100%); }`,
  );
}

/** The hero in a browser window, with the next screens fanned behind it. */
function cascade(captures: Captures): string {
  const { screens } = captures;
  const layers = [5, 4, 3].map((index, depth) => `<div class="layer" style="--d:${String(3 - depth)}">${shot(pick(screens, index))}</div>`);
  return page(
    `<div class="bloom"></div><div class="lines"></div><div class="stage">${layers.join("")}
      <div class="window"><div class="bar"><i></i><i></i><i></i><span></span></div>${shot(heroShot(captures))}</div></div>`,
    `.canvas { background: linear-gradient(160deg, #121317 0%, #0a0b0d 70%); }
     .bloom { position: absolute; left: -10%; bottom: -35%; width: 1500px; height: 1100px;
       background: radial-gradient(closest-side, rgba(226,119,79,0.42), rgba(226,119,79,0.1) 50%, transparent); filter: blur(40px); }
     .lines { position: absolute; inset: 0; opacity: 0.5;
       background-image: linear-gradient(rgba(255,255,255,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.035) 1px, transparent 1px);
       background-size: 80px 80px; mask-image: radial-gradient(70% 70% at 50% 50%, #000, transparent); }
     .stage { position: absolute; left: 50%; top: 50%; width: 0; height: 0; perspective: 3200px; }
     .window, .layer { position: absolute; left: 0; top: 0; }
     .window { transform: translate(-60%, -48%) scale(0.8) rotateY(16deg) rotateX(7deg) rotateZ(-1.5deg);
       border-radius: 22px; padding: 0; background: #1b1c21; box-shadow: 0 0 0 1px rgba(255,255,255,0.12), 0 90px 140px -30px rgba(0,0,0,0.95), 0 0 120px -10px rgba(226,119,79,0.25); }
     .window .shot { border-radius: 0 0 22px 22px; box-shadow: none; }
     .bar { height: 46px; display: flex; align-items: center; gap: 9px; padding: 0 20px; border-bottom: 1px solid rgba(255,255,255,0.07); }
     .bar i { width: 13px; height: 13px; border-radius: 50%; background: rgba(255,255,255,0.16); }
     .bar span { margin-left: 22px; width: 300px; height: 24px; border-radius: 8px; background: rgba(255,255,255,0.06); }
     .layer { transform: translate(calc(-26% + var(--d) * 170px), calc(-58% + var(--d) * -40px)) scale(0.64) rotateY(16deg) rotateX(7deg) rotateZ(-1.5deg) translateZ(calc(var(--d) * -260px));
       opacity: calc(1 - var(--d) * 0.22); filter: saturate(0.85) brightness(calc(1 - var(--d) * 0.12)); }
     .vignette { background: radial-gradient(90% 80% at 45% 50%, transparent 50%, rgba(6,7,9,0.8) 100%); }`,
  );
}

/** The whole page as three tilted scrolling columns. */
function columns({ slices }: Captures): string {
  const perColumn = Math.ceil(slices.length / 3);
  const groups = [0, 1, 2].map((group) => slices.slice(group * perColumn, (group + 1) * perColumn));
  const body = groups.map((group, index) => `<div class="column" style="--o:${String(index)}">${group.map((file) => `<img src="frames/${file}" alt="">`).join("")}</div>`).join("");
  return page(
    `<div class="glow"></div><div class="stage"><div class="plane">${body}</div></div>`,
    `.canvas { background: radial-gradient(110% 90% at 60% 40%, #17130f 0%, #0c0d10 60%, #08090b 100%); }
     .glow { position: absolute; right: 8%; top: 10%; width: 1100px; height: 900px;
       background: radial-gradient(closest-side, rgba(226,119,79,0.3), transparent); filter: blur(40px); }
     .stage { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
     .plane { position: absolute; left: 0; top: 0; display: flex; gap: 120px; align-items: flex-start;
       transform: translate(-50%, -50%) rotateX(38deg) rotateZ(-26deg) scale(0.3); }
     .column { width: ${String(SCREEN.width)}px; display: flex; flex-direction: column; border-radius: 26px; overflow: hidden;
       transform: translateY(calc(var(--o) * -1500px + 1500px));
       box-shadow: 0 0 0 2px rgba(255,255,255,0.1), 0 80px 140px -30px rgba(0,0,0,0.95); }
     .column img { display: block; width: 100%; }
     .vignette { background: linear-gradient(180deg, rgba(8,9,11,0.75) 0%, transparent 14%, transparent 86%, rgba(8,9,11,0.85) 100%),
       radial-gradient(90% 85% at 50% 50%, transparent 60%, rgba(6,7,9,0.6) 100%); }`,
  );
}

/** One hero per accent, fanned like a deck: the Personalise feature at a glance. */
function spectrum({ accents }: Captures): string {
  const deck = [...accents].reverse();
  const cards = deck.map((accent, index) => {
    const depth = deck.length - 1 - index;
    return `<div class="card" style="--d:${String(depth)}; --c:${accent.hex}">${shot(accent.file)}</div>`;
  }).join("");
  const front = accents[0]?.hex ?? "#E2774F";
  return page(
    `<div class="bloom"></div><div class="stage">${cards}</div>`,
    `.canvas { background: radial-gradient(100% 80% at 30% 60%, #141519 0%, #0a0b0d 75%); }
     .bloom { position: absolute; left: 8%; top: 22%; width: 1400px; height: 1000px; filter: blur(60px); opacity: 0.55;
       background: conic-gradient(from 200deg at 50% 50%, ${accents.map((accent) => accent.hex).join(", ")}, ${front}); mask-image: radial-gradient(closest-side, #000, transparent); }
     .stage { position: absolute; left: 50%; top: 50%; perspective: 3600px; transform-style: preserve-3d; }
     .card { position: absolute; left: 0; top: 0; transform-style: preserve-3d;
       transform: translate(calc(-70% + var(--d) * 118px), calc(-44% + var(--d) * -46px)) scale(0.62) rotateY(26deg) rotateX(4deg) translateZ(calc(var(--d) * -170px)); }
     .card .shot { box-shadow: 0 0 0 2px color-mix(in srgb, var(--c) 70%, transparent), 0 0 120px -20px var(--c), 0 80px 120px -30px rgba(0,0,0,0.95);
       filter: brightness(calc(1 - var(--d) * 0.07)); }
     .vignette { background: radial-gradient(85% 80% at 45% 50%, transparent 50%, rgba(6,7,9,0.85) 100%); }`,
  );
}

const COMPOSITIONS = { wall, cascade, columns, spectrum } as const;

async function main(): Promise<void> {
  const url = argument("url", "http://localhost:3199/");
  const { tools, stop } = await launchBrowser();
  try {
    const captures = process.argv.includes("--compose-only") ? readCaptures() : await capture(tools, url);
    console.log(`Captured ${String(captures.screens.length)} screens, ${String(captures.slices.length)} slices, ${String(captures.accents.length)} accents`);
    await tools.viewport(CANVAS.width, CANVAS.height);
    for (const [name, compose] of Object.entries(COMPOSITIONS)) {
      const html = join(OUT, `${name}.html`);
      writeFileSync(html, compose(captures));
      await tools.open(pathToFileURL(html).href, 900);
      const clip = { x: 0, y: 0, ...CANVAS };
      await tools.shoot(join(OUT, `capkit-showcase-${name}.png`), clip);
      await tools.shoot(join(OUT, `capkit-showcase-${name}.jpg`), clip, "jpeg");
      console.log(`Rendered ${name}`);
    }
  } finally {
    tools.close();
    stop();
  }
}

await main();
