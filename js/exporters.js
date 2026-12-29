// Exports the machined bar as .glb (metres, Y up) or .obj/.3mf/.stl (millimetres, Z up for printing).
// Geometry arrives in cm and is never mutated; conventions match js/export.js.
import * as THREE from 'three';

const TYPES = { glb: 'model/gltf-binary', obj: 'text/plain', '3mf': 'model/3mf', stl: 'model/stl' };
const WELD_PER_MM = 1000; // 1 µm grid: merges seam duplicates, far below any real feature
const DOS_DATE = 0x21; // 1980-01-01, zip rejects 0
const enc = new TextEncoder();
const tick = () => new Promise(r => setTimeout(r, 0)); // let the UI paint before a long synchronous pass

const CONTENT_TYPES = '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/><Default Extension="png" ContentType="image/png"/></Types>';
const ROOT_RELS = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
const MODEL_RELS = '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/Textures/texture.png" Id="rel1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dtexture"/></Relationships>';

// color: the stock's colour (aluminium, brass), as a number; steel and wood keep the default grey and the grain
export async function exportPart(geometry, format, { name = 'part', textureCanvas, color } = {}) {
  if (!Object.hasOwn(TYPES, format)) throw new Error(`Unsupported export format: ${format}`);
  const base = String(name).replace(/[^\w.-]+/g, '_') || 'part';
  const canvas = textureCanvas && geometry.attributes.uv ? textureCanvas : null;
  if (format === 'glb') return { blob: await glb(geometry, canvas, color), filename: `${base}.glb` };
  const mesh = printMesh(geometry);
  if (format === 'stl') return { blob: stl(mesh), filename: `${base}.stl` };
  if (format === '3mf') return { blob: await threeMf(mesh, canvas), filename: `${base}.3mf` };
  const parts = await objParts(mesh, canvas, base);
  if (!canvas) return { blob: new Blob(parts, { type: TYPES.obj }), filename: `${base}.obj` };
  const mtl = enc.encode('newmtl material0\nKa 1 1 1\nKd 1 1 1\nKs 0.2 0.2 0.2\nmap_Kd texture.png\n');
  const entries = [
    { name: `${base}.obj`, chunks: parts },
    { name: `${base}.mtl`, chunks: [mtl] },
    { name: 'texture.png', chunks: [await pngBytes(canvas)] },
  ];
  return { blob: new Blob(zip(entries), { type: 'application/zip' }), filename: `${base}.zip` };
}

// Flat copy of an attribute, so the caller's buffers are never touched; interleaved attributes handled by getComponent.
function floats(attr, size, k = 1) {
  const out = new Float32Array(attr.count * size);
  for (let i = 0; i < attr.count; i++) for (let j = 0; j < size; j++) out[i * size + j] = attr.getComponent(i, j) * k;
  return out;
}

// cm -> mm, then rotateX(90°) so the bar's long axis (lathe Y) becomes Z.
function printMesh(geometry) {
  const pa = geometry.attributes.position, V = pa.count;
  const p = floats(pa, 3), pos = new Float32Array(3 * V);
  for (let i = 0; i < V; i++) {
    pos[3 * i] = p[3 * i] * 10; pos[3 * i + 1] = -p[3 * i + 2] * 10; pos[3 * i + 2] = p[3 * i + 1] * 10;
  }
  let nrm = null;
  if (geometry.attributes.normal) {
    const q = floats(geometry.attributes.normal, 3);
    nrm = new Float32Array(3 * V);
    for (let i = 0; i < V; i++) { nrm[3 * i] = q[3 * i]; nrm[3 * i + 1] = -q[3 * i + 2]; nrm[3 * i + 2] = q[3 * i + 1]; }
  }
  const uv = geometry.attributes.uv ? floats(geometry.attributes.uv, 2) : null;
  const corners = geometry.index ? geometry.index.array : null;
  const C = corners ? corners.length : V;
  if (C % 3) throw new Error('Geometry is not a triangle list');
  // Vertex id per triangle corner; identity when the geometry is not indexed.
  const tri = corners ?? Uint32Array.from({ length: V }, (_, i) => i);
  return { pos, nrm, uv, V, tri };
}

// Stores one vertex per distinct quantised position; seams and non-indexed input collapse into one.
function weld(pos, V) {
  const remap = new Uint32Array(V), reps = [], keys = [], buckets = new Map();
  for (let v = 0; v < V; v++) {
    const x = Math.round(pos[3 * v] * WELD_PER_MM), y = Math.round(pos[3 * v + 1] * WELD_PER_MM), z = Math.round(pos[3 * v + 2] * WELD_PER_MM);
    const h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    const ids = buckets.get(h) ?? [];
    buckets.set(h, ids);
    let u = ids.find(i => keys[3 * i] === x && keys[3 * i + 1] === y && keys[3 * i + 2] === z);
    if (u === undefined) { u = reps.length; reps.push(v); keys.push(x, y, z); ids.push(u); }
    remap[v] = u;
  }
  return { remap, reps };
}

// Welded corner ids, without the zero-area triangles that welding collapses (slicers call those non-manifold).
function solid({ pos, V, tri }) {
  const { remap, reps } = weld(pos, V), W = [], O = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = remap[tri[t]], b = remap[tri[t + 1]], c = remap[tri[t + 2]];
    if (a === b || b === c || c === a) continue;
    W.push(a, b, c); O.push(tri[t], tri[t + 1], tri[t + 2]);
  }
  return { reps, W, O };
}

// Builds text in blocks so no single giant string is ever concatenated.
function blocks(count, line, per = 4096) {
  const out = [];
  for (let i = 0; i < count; i += per) {
    const s = [];
    for (let j = i, e = Math.min(count, i + per); j < e; j++) s.push(line(j));
    out.push(enc.encode(s.join('\n') + '\n'));
  }
  return out;
}

async function glb(geometry, canvas, color) {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(floats(geometry.attributes.position, 3, 0.01), 3)); // cm -> m, Y stays up
  if (geometry.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(floats(geometry.attributes.normal, 3), 3));
  if (canvas) g.setAttribute('uv', new THREE.BufferAttribute(floats(geometry.attributes.uv, 2), 2));
  if (geometry.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(geometry.index.array), 1));
  const map = canvas ? Object.assign(new THREE.CanvasTexture(canvas), { colorSpace: THREE.SRGBColorSpace }) : null;
  const material = new THREE.MeshStandardMaterial({ color: canvas ? 0xffffff : color ?? 0xcfd6de, map, metalness: .35, roughness: .5 });
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'part';
  const buf = await new GLTFExporter().parseAsync(mesh, { binary: true });
  g.dispose(); material.dispose(); map?.dispose();
  return new Blob([buf], { type: TYPES.glb });
}

function stl(mesh) {
  const { pos } = mesh, { O: tri } = solid(mesh);
  const T = tri.length / 3, buf = new ArrayBuffer(84 + 50 * T), dv = new DataView(buf);
  new Uint8Array(buf, 0, 80).set(enc.encode('binary STL, millimetres, Z up')); // must not start with "solid": some slicers then parse it as ASCII
  dv.setUint32(80, T, true);
  for (let t = 0; t < T; t++) {
    const a = 3 * tri[3 * t], b = 3 * tri[3 * t + 1], c = 3 * tri[3 * t + 2];
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1; // degenerate face keeps a zero normal
    let o = 84 + 50 * t;
    dv.setFloat32(o, nx / len, true); dv.setFloat32(o + 4, ny / len, true); dv.setFloat32(o + 8, nz / len, true); o += 12;
    for (const k of [a, b, c]) {
      dv.setFloat32(o, pos[k], true); dv.setFloat32(o + 4, pos[k + 1], true); dv.setFloat32(o + 8, pos[k + 2], true); o += 12;
    }
  }
  return new Blob([buf], { type: TYPES.stl });
}

// Positions are welded so the solid is closed; uv and normals stay per source vertex.
async function objParts(mesh, canvas, base) {
  await tick();
  const { pos, nrm, uv, V } = mesh, { reps, W, O } = solid(mesh);
  const hasN = !!nrm, hasUv = !!uv;
  const ref = c => { const k = O[c] + 1, v = W[c] + 1; return hasUv || hasN ? (hasUv ? `${v}/${k}` : `${v}/`) + (hasN ? `/${k}` : '') : `${v}`; };
  const parts = [enc.encode(canvas ? `mtllib ${base}.mtl\nusemtl material0\n` : '')];
  parts.push(...blocks(reps.length, i => { const o = 3 * reps[i]; return `v ${pos[o].toFixed(4)} ${pos[o + 1].toFixed(4)} ${pos[o + 2].toFixed(4)}`; }));
  if (hasUv) parts.push(...blocks(V, i => `vt ${uv[2 * i].toFixed(6)} ${uv[2 * i + 1].toFixed(6)}`));
  if (hasN) parts.push(...blocks(V, i => `vn ${nrm[3 * i].toFixed(4)} ${nrm[3 * i + 1].toFixed(4)} ${nrm[3 * i + 2].toFixed(4)}`));
  parts.push(...blocks(W.length / 3, t => `f ${ref(3 * t)} ${ref(3 * t + 1)} ${ref(3 * t + 2)}`));
  return parts;
}

async function threeMf(mesh, canvas) {
  await tick();
  const { pos, tri, V, uv } = mesh;
  const { reps, W, O } = solid(mesh);
  const T = W.length / 3;
  // Texture coords are per triangle corner in 3MF, so welding stays position-only (keeps the mesh watertight).
  const texOf = new Int32Array(V).fill(-1), texList = [];
  if (canvas) {
    const seen = new Map();
    for (const v of O) {
      if (texOf[v] >= 0) continue;
      const u = uv[2 * v], w = uv[2 * v + 1];
      const key = (Math.round(u * 65535) + 2 ** 20) * 2 ** 21 + Math.round(w * 65535) + 2 ** 20;
      let id = seen.get(key);
      if (id === undefined) { id = texList.length / 2; seen.set(key, id); texList.push(u, w); }
      texOf[v] = id;
    }
  }
  const parts = [enc.encode('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:m="http://schemas.microsoft.com/3dmanufacturing/material/2015/02">\n<resources>\n')];
  if (canvas) {
    parts.push(enc.encode('<m:texture2d id="1" path="/3D/Textures/texture.png" contenttype="image/png" tilestyle="wrap" filter="auto"/>\n<m:texture2dgroup id="2" texid="1">\n'));
    parts.push(...blocks(texList.length / 2, i => `<m:tex2coord u="${texList[2 * i].toFixed(6)}" v="${texList[2 * i + 1].toFixed(6)}"/>`));
    parts.push(enc.encode('</m:texture2dgroup>\n'));
  }
  parts.push(enc.encode('<object id="3" type="model">\n<mesh>\n<vertices>\n'));
  parts.push(...blocks(reps.length, i => {
    const o = 3 * reps[i];
    return `<vertex x="${pos[o].toFixed(4)}" y="${pos[o + 1].toFixed(4)}" z="${pos[o + 2].toFixed(4)}"/>`;
  }));
  parts.push(enc.encode('</vertices>\n<triangles>\n'));
  parts.push(...blocks(T, t => {
    const tex = canvas ? ` pid="2" p1="${texOf[O[3 * t]]}" p2="${texOf[O[3 * t + 1]]}" p3="${texOf[O[3 * t + 2]]}"` : '';
    return `<triangle v1="${W[3 * t]}" v2="${W[3 * t + 1]}" v3="${W[3 * t + 2]}"${tex}/>`;
  }));
  parts.push(enc.encode('</triangles>\n</mesh>\n</object>\n</resources>\n<build><item objectid="3"/></build>\n</model>\n'));
  const entries = [
    { name: '[Content_Types].xml', chunks: [enc.encode(CONTENT_TYPES)] },
    { name: '_rels/.rels', chunks: [enc.encode(ROOT_RELS)] },
    { name: '3D/3dmodel.model', chunks: parts },
  ];
  if (canvas) {
    entries.push({ name: '3D/_rels/3dmodel.model.rels', chunks: [enc.encode(MODEL_RELS)] });
    entries.push({ name: '3D/Textures/texture.png', chunks: [await pngBytes(canvas)] });
  }
  return new Blob(zip(entries), { type: TYPES['3mf'] });
}

async function pngBytes(canvas) {
  const b = await new Promise(r => canvas.toBlob(r, 'image/png'));
  if (!b) throw new Error('Texture could not be encoded as PNG');
  return new Uint8Array(await b.arrayBuffer());
}

// Stored (method 0) zip: a 3MF is only a zip, and compression is not worth the CPU on a phone.
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(chunks) {
  let c = -1;
  for (const bytes of chunks) for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const { name, chunks } of entries) {
    const nameBytes = enc.encode(name);
    const size = chunks.reduce((s, b) => s + b.byteLength, 0), crc = crc32(chunks);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x800, true); // 0x800: UTF-8 names
    lh.setUint16(12, DOS_DATE, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, nameBytes.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x800, true);
    ch.setUint16(14, DOS_DATE, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, nameBytes.length, true); ch.setUint32(42, offset, true);
    local.push(new Uint8Array(lh.buffer), nameBytes, ...chunks);
    central.push(new Uint8Array(ch.buffer), nameBytes);
    offset += 30 + nameBytes.length + size;
  }
  const cdSize = central.reduce((s, b) => s + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return [...local, ...central, new Uint8Array(end.buffer)];
}
