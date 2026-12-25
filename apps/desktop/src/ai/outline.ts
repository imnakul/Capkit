import { z } from "zod";
import { isJson, type Json, type Ranges } from "./patch";

/** Settings written down compactly, one per line, with their choices and limits. */
export function outline(schema: z.ZodType, ranges: Ranges = {}): string {
  const lines: string[] = [];
  write(z.toJSONSchema(schema, { io: "output", unrepresentable: "any", reused: "inline" }), "", 0, ranges, lines);
  return lines.join("\n");
}

function options(node: Json): readonly Json[] {
  const list = node.anyOf ?? node.oneOf;
  return Array.isArray(list) ? list.filter(isJson) : [];
}

function limits(node: Json, path: string, ranges: Ranges): string {
  const range = ranges[path];
  const min = range?.[0] ?? node.minimum;
  const max = range?.[1] ?? node.maximum;
  // JSON Schema spells out the largest safe integer; that says nothing useful.
  const useful = (value: unknown): value is number => typeof value === "number" && Math.abs(value) < Number.MAX_SAFE_INTEGER;
  if (useful(min) && useful(max)) return `number ${String(min)}–${String(max)}`;
  if (useful(min)) return `number, at least ${String(min)}`;
  return useful(max) ? `number, at most ${String(max)}` : "number";
}

/** The kind of value, when it fits on one line. Null for objects and lists of objects. */
function brief(node: Json, path: string, ranges: Ranges): string | null {
  if ("const" in node) return JSON.stringify(node.const);
  if (Array.isArray(node.enum)) return node.enum.map((value) => JSON.stringify(value)).join(" | ");
  const choices = options(node);
  if (choices.length > 0) {
    const parts = choices.map((choice) => brief(choice, path, ranges));
    return parts.every((part) => part !== null) ? parts.join(" | ") : null;
  }
  if (node.type === "number" || node.type === "integer") return limits(node, path, ranges);
  if (node.type === "array") {
    const items = node.prefixItems;
    if (Array.isArray(items) && items.every(isJson)) {
      const parts = items.map((item) => brief(item, path, ranges));
      return parts.every((part) => part !== null) ? `[${parts.join(", ")}]` : null;
    }
    const inner = isJson(node.items) ? brief(node.items, `${path}.*`, ranges) : "any";
    return inner === null ? null : `list of ${inner}`;
  }
  return node.type === "object" ? null : typeof node.type === "string" ? node.type : "any";
}

function write(node: Json, path: string, depth: number, ranges: Ranges, lines: string[]): void {
  const pad = "  ".repeat(depth);
  const choices = options(node);
  if (choices.length > 0) {
    for (const choice of choices) {
      const text = brief(choice, path, ranges);
      lines.push(`${pad}- ${text ?? "object:"}`);
      if (text === null) write(choice, path, depth + 1, ranges, lines);
    }
    return;
  }
  if (node.type === "array") {
    const items = node.prefixItems;
    const entry: unknown = Array.isArray(items) ? items[0] : node.items;
    if (isJson(entry)) write(entry, `${path}.*`, depth, ranges, lines);
    return;
  }
  const properties = node.properties;
  if (!isJson(properties)) return;
  for (const [key, value] of Object.entries(properties)) {
    // An address of a file only works inside the page, and CapKit fills it in.
    if (!isJson(value) || key === "url") continue;
    const at = path === "" ? key : `${path}.${key}`;
    const text = brief(value, at, ranges);
    const count = value.type === "array" && Array.isArray(value.prefixItems) ? ` (exactly ${String(value.prefixItems.length)})` : "";
    lines.push(`${pad}${key}: ${text ?? (value.type === "array" ? `list of objects${count}:` : options(value).length > 0 ? "one of:" : "")}`.trimEnd());
    if (text === null) write(value, at, depth + 1, ranges, lines);
  }
}
