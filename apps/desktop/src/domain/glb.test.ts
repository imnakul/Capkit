import { describe, expect, it } from "vitest";
import { readGlb } from "./glb";

type Change = { readonly indices?: readonly number[]; readonly type?: string; readonly stride?: number; readonly cut?: number; readonly magic?: number };

/** One triangle, as a screen. */
function triangle({ indices = [0, 1, 2], type = "VEC3", stride, cut = 0, magic = 0x46546c67 }: Change = {}): ArrayBuffer {
  const floats = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 1, 0, 0]);
  const data = new Uint8Array(floats.byteLength + 8);
  data.set(new Uint8Array(floats.buffer));
  data.set(new Uint8Array(new Uint16Array(indices).buffer), floats.byteLength);
  const text = JSON.stringify({
    bufferViews: [
      { byteLength: 36, ...(stride === undefined ? {} : { byteStride: stride }) }, { byteOffset: 36, byteLength: 36 },
      { byteOffset: 72, byteLength: 24 }, { byteOffset: 96, byteLength: 6 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type }, { bufferView: 1, componentType: 5126, count: 3, type: "VEC3" },
      { bufferView: 2, componentType: 5126, count: 3, type: "VEC2" }, { bufferView: 3, componentType: 5123, count: 3, type: "SCALAR" },
    ],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [0.1, 0.2, 0.3, 1], metallicFactor: 0.5, roughnessFactor: 0.25 } }],
    meshes: [{ name: "screen", primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
  });
  const json = new TextEncoder().encode(text.padEnd(Math.ceil(text.length / 4) * 4));
  const file = new Uint8Array(28 + json.length + data.length);
  const view = new DataView(file.buffer);
  view.setUint32(0, magic, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, file.length, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  file.set(json, 20);
  view.setUint32(20 + json.length, data.length, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  file.set(data, 28 + json.length);
  return file.buffer.slice(0, file.length - cut);
}

describe("reading a 3D device", () => {
  it("returns every part with its place, picture position and material", () => {
    const [part, ...others] = readGlb(triangle());
    expect(others).toEqual([]);
    expect(part?.role).toBe("screen");
    expect([...part?.positions ?? []]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect([...part?.uvs ?? []]).toEqual([0, 1, 1, 1, 0, 0]);
    expect([...part?.indices ?? []]).toEqual([0, 1, 2]);
    expect(part).toMatchObject({ color: [0.1, 0.2, 0.3], metallic: 0.5, roughness: 0.25 });
  });

  it.each([
    ["another kind of file", { magic: 1 }],
    ["a file that stops early", { cut: 12 }],
    ["a point that does not exist", { indices: [0, 1, 9] }],
    ["an unexpected layout", { type: "VEC4" }],
    ["interleaved data", { stride: 24 }],
  ] satisfies [string, Change][])("refuses %s", (_, change) => {
    expect(() => readGlb(triangle(change))).toThrow();
  });
});
