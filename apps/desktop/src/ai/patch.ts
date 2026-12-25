import type { z } from "zod";

/*
 * How an AI app changes settings. It sends only what it wants to change; the
 * answer says exactly what was wrong with the rest, so it can correct itself.
 */

/** A reason written for the AI app to read. */
export class AiError extends Error {}

export type Json = Readonly<Record<string, unknown>>;
export type Range = readonly [min: number, max: number];
/** Limits by path, such as `scene.cornerRadius`. The entries of a list are written as `*`. */
export type Ranges = Readonly<Record<string, Range>>;

export function isJson(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A short fingerprint of a value (cyrb53). It only has to notice changes. */
export function versionOf(value: unknown): string {
  const text = JSON.stringify(value);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** Objects are merged; everything else, lists included, is replaced. */
export function mergeJson(current: unknown, patch: unknown): unknown {
  if (!isJson(patch)) return patch;
  const base = isJson(current) ? current : {};
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) merged[key] = mergeJson(base[key], value);
  return merged;
}

function join(path: string, key: string): string {
  return path === "" ? key : `${path}.${key}`;
}

function show(value: unknown): string {
  const text = value === undefined ? "undefined" : JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/** What of `asked` is not in `result`: unknown settings, and values that were not accepted. */
function unapplied(asked: unknown, result: unknown, path: string): string[] {
  if (Array.isArray(asked)) {
    if (!Array.isArray(result) || result.length !== asked.length) return [`${path}: not accepted`];
    return asked.flatMap((entry, index) => unapplied(entry, result[index], `${path}.${String(index)}`));
  }
  if (isJson(asked)) {
    if (!isJson(result)) return [`${path}: ${show(asked)} is not accepted`];
    return Object.entries(asked).flatMap(([key, value]) => key in result
      ? unapplied(value, result[key], join(path, key))
      : [`${join(path, key)}: there is no such setting`]);
  }
  return Object.is(asked, result) ? [] : [`${path}: ${show(asked)} is not accepted`];
}

const hex = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const colorKey = /(?:color|tint)$/i;

/** Numbers outside of what the controls allow, and text that isn't the colour it should be. */
function outOfBounds(asked: unknown, ranges: Ranges, path: string, key: string): string[] {
  if (Array.isArray(asked)) {
    return asked.flatMap((entry) => key === "colors" && typeof entry === "string" && !hex.test(entry)
      ? [`${path}: ${show(entry)} should be a colour like #1b1836`]
      : outOfBounds(entry, ranges, join(path, "*"), ""));
  }
  if (isJson(asked)) return Object.entries(asked).flatMap(([name, value]) => outOfBounds(value, ranges, join(path, name), name));
  if (typeof asked === "number") {
    const range = ranges[path];
    return range !== undefined && (asked < range[0] || asked > range[1]) ? [`${path}: ${String(asked)} should be ${String(range[0])} to ${String(range[1])}`] : [];
  }
  return typeof asked === "string" && colorKey.test(key) && !hex.test(asked) ? [`${path}: ${show(asked)} should be a colour like #1b1836`] : [];
}

function refuse(problems: readonly string[]): never {
  throw new AiError(`Nothing was changed. Correct these settings and send them again:\n${problems.slice(0, 20).map((line) => `- ${line}`).join("\n")}`);
}

/**
 * `current` with `patch` on top.
 *
 * @throws {AiError} naming every setting that is unknown, invalid or out of range. Nothing is half applied.
 */
export function applyPatch<T>(schema: z.ZodType<T>, current: unknown, patch: Json, ranges: Ranges): T {
  const limits = outOfBounds(patch, ranges, "", "");
  if (limits.length > 0) refuse(limits);
  const parsed = schema.safeParse(mergeJson(current, patch));
  if (!parsed.success) refuse(parsed.error.issues.map((issue) => `${issue.path.map(String).join(".") || "settings"}: ${issue.message}`));
  const lost = unapplied(patch, parsed.data, "");
  if (lost.length > 0) refuse(lost);
  return parsed.data;
}

/** The user's edit wins: an AI app that worked from an older state has to look again. */
export function checkVersion(sent: string, now: string): void {
  if (sent === now) return;
  throw new AiError("Nothing was changed. This was edited after you read it, probably by the user. Read it again, keep their changes, and send your edit with the new version.");
}
