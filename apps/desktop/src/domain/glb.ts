import { z } from "zod";

/*
 * Reads the 3D devices. They are plain: one mesh for each part, no textures,
 * no animation, no transforms. Anything else is refused instead of half drawn.
 */

export type ModelPart = {
  /** What the part is, such as "frame" or "screen". */
  readonly role: string;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Only the screen has them. The first is across, the second down. */
  readonly uvs: Float32Array | null;
  readonly indices: Uint16Array;
  /** Linear light, 0 to 1. */
  readonly color: readonly [number, number, number];
  readonly metallic: number;
  readonly roughness: number;
};

const index = z.number().int().nonnegative();
const documentSchema = z.object({
  bufferViews: z.array(z.object({ byteOffset: index.default(0), byteLength: index, byteStride: index.optional() })),
  accessors: z.array(z.object({
    bufferView: index, byteOffset: index.default(0), componentType: z.number(), count: index, type: z.string(),
  })),
  materials: z.array(z.object({
    pbrMetallicRoughness: z.object({
      baseColorFactor: z.tuple([z.number(), z.number(), z.number(), z.number()]).default([1, 1, 1, 1]),
      metallicFactor: z.number().default(1),
      roughnessFactor: z.number().default(1),
    }),
  })),
  meshes: z.array(z.object({
    name: z.string(),
    primitives: z.array(z.object({
      attributes: z.object({ POSITION: index, NORMAL: index, TEXCOORD_0: index.optional() }),
      indices: index,
      material: index,
    })),
  })),
});
type Document = z.infer<typeof documentSchema>;

const magic = 0x46546c67;
const jsonChunk = 0x4e4f534a;
const dataChunk = 0x004e4942;
const float = 5126;
const short = 5123;

/** @throws when the file is damaged or uses something these models do not need. */
export function readGlb(file: ArrayBuffer): readonly ModelPart[] {
  const view = new DataView(file);
  if (file.byteLength < 20 || view.getUint32(0, true) !== magic) throw new Error("This is not a 3D model");
  let document: Document | null = null;
  let data: ArrayBuffer | null = null;
  for (let at = 12; at + 8 <= file.byteLength;) {
    const length = view.getUint32(at, true);
    const kind = view.getUint32(at + 4, true);
    const start = at + 8;
    if (start + length > file.byteLength) throw new Error("The 3D model is cut off");
    if (kind === jsonChunk) document = documentSchema.parse(JSON.parse(new TextDecoder().decode(new Uint8Array(file, start, length))) as unknown);
    if (kind === dataChunk) data = file.slice(start, start + length);
    at = start + length;
  }
  if (document === null || data === null) throw new Error("The 3D model is incomplete");
  const { meshes, materials } = document;
  const read = accessorReader(document, data);

  return meshes.flatMap(({ name, primitives }) => primitives.map((primitive): ModelPart => {
    const { POSITION, NORMAL, TEXCOORD_0 } = primitive.attributes;
    const positions = new Float32Array(read(POSITION, "VEC3", float));
    const normals = new Float32Array(read(NORMAL, "VEC3", float));
    const uvs = TEXCOORD_0 === undefined ? null : new Float32Array(read(TEXCOORD_0, "VEC2", float));
    const indices = new Uint16Array(read(primitive.indices, "SCALAR", short));
    const vertices = positions.length / 3;
    if (normals.length !== positions.length || (uvs !== null && uvs.length !== vertices * 2) || indices.some((entry) => entry >= vertices)) {
      throw new Error("The 3D model is damaged");
    }
    const material = materials[primitive.material]?.pbrMetallicRoughness;
    if (material === undefined) throw new Error("The 3D model is damaged");
    const [red, green, blue] = material.baseColorFactor;
    return { role: name, positions, normals, uvs, indices, color: [red, green, blue], metallic: material.metallicFactor, roughness: material.roughnessFactor };
  }));
}

function accessorReader(document: Document, data: ArrayBuffer): (id: number, type: string, component: number) => ArrayBuffer {
  return (id, type, component) => {
    const accessor = document.accessors[id];
    const buffer = accessor === undefined ? undefined : document.bufferViews[accessor.bufferView];
    if (accessor === undefined || buffer === undefined) throw new Error("The 3D model is damaged");
    const values = type === "VEC3" ? 3 : type === "VEC2" ? 2 : 1;
    const step = values * (component === float ? 4 : 2);
    if (accessor.type !== type || accessor.componentType !== component || (buffer.byteStride ?? step) !== step) {
      throw new Error("The 3D model uses a format CapKit cannot read");
    }
    const start = buffer.byteOffset + accessor.byteOffset;
    const length = accessor.count * step;
    if (accessor.byteOffset + length > buffer.byteLength || start + length > data.byteLength) throw new Error("The 3D model is damaged");
    // A copy, because the parts inside the file do not start at even places.
    return data.slice(start, start + length);
  };
}
