import { Blocks, BLOCK_OPAQUE, BLOCK_TILES } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE } from './terrainGenerator';
import { posmod } from './noise';

const PW = 18;
const PL = PW * PW;

// 6 faces: +X, -X, +Y, -Y, +Z, -Z (CCW winding for Three.js front faces)
const CORNERS: ReadonlyArray<[number, number, number]> = [
  [1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1], // +X
  [0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0], // -X
  [0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0], // +Y
  [0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], // -Y
  [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1], // +Z
  [1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0], // -Z
];

const UVS: ReadonlyArray<[number, number]> = [
  [0, 1], [1, 1], [1, 0], [0, 0],
];

const SHADE = [0.74, 0.74, 1.0, 0.58, 0.86, 0.86];
const AO_LIGHT = [0.52, 0.70, 0.85, 1.0];
const OFF = [1, -1, PL, -PL, PW, -PW];

const AO_OFF = (() => {
  const normals: ReadonlyArray<[number, number, number]> = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ];
  const stride = [1, PL, PW];
  const out: number[] = [];
  for (let f = 0; f < 6; f++) {
    const n = normals[f];
    const base = n[0] * stride[0] + n[1] * stride[1] + n[2] * stride[2];
    for (let k = 0; k < 4; k++) {
      const c = CORNERS[f * 4 + k];
      const sides: number[] = [];
      for (let axis = 0; axis < 3; axis++) {
        if (n[axis] === 0) {
          sides.push((c[axis] > 0.5 ? 1 : -1) * stride[axis]);
        }
      }
      out.push(base + sides[0], base + sides[1], base + sides[0] + sides[1]);
    }
  }
  return new Int32Array(out);
})();

export interface SurfaceData {
  positions: Float32Array;
  uvs: Float32Array;
  tileIndices?: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}

export interface ChunkMeshResult {
  solid: SurfaceData | null;
  water: SurfaceData | null;
  lava: SurfaceData | null;
}

export function buildChunkMesh(hood: Uint8Array[]): ChunkMeshResult {
  const pad = new Uint8Array((CHUNK_HEIGHT + 2) * PL);
  pad.fill(Blocks.BEDROCK, 0, PL); // floor layer

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const dstLayer = (y + 1) * PL;
    for (let pz = -1; pz <= 16; pz++) {
      const row = pz < 0 ? 0 : pz > 15 ? 2 : 1;
      const base = y * 256 + posmod(pz, 16) * 16;
      const west = hood[row * 3];
      const mid = hood[row * 3 + 1];
      const east = hood[row * 3 + 2];
      const dst = dstLayer + (pz + 1) * PW;
      pad[dst] = west[base + 15];
      pad.set(mid.subarray(base, base + 16), dst + 1);
      pad[dst + 17] = east[base];
    }
  }
  // sky layer is already 0 (AIR)

  let hi = -1;
  for (let y = CHUNK_HEIGHT - 1; y >= 0; y--) {
    const start = (y + 1) * PL;
    const end = start + PL;
    let empty = true;
    for (let k = start; k < end; k++) {
      if (pad[k] !== Blocks.AIR) {
        empty = false;
        break;
      }
    }
    if (!empty) {
      hi = y;
      break;
    }
  }

  let lo = Math.max(0, hi);
  for (let y = 0; y <= hi; y++) {
    const start = (y + 1) * PL;
    const end = start + PL;
    let open = false;
    for (let k = start; k < end; k++) {
      const b = pad[k];
      if (b === Blocks.AIR || b === Blocks.WATER || b === Blocks.LAVA || b === Blocks.GLASS || b === Blocks.PORTAL) {
        open = true;
        break;
      }
    }
    if (open) {
      lo = Math.max(0, y - 1);
      break;
    }
  }

  const top = new Int32Array(PL);
  for (let c = 0; c < PL; c++) {
    let y = hi;
    while (y >= 0 && BLOCK_OPAQUE[pad[(y + 1) * PL + c]] === 0) {
      y--;
    }
    top[c] = y;
  }

  const v: number[] = [];
  const uv: number[] = [];
  const tile: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];

  const wv: number[] = [];
  const wuv: number[] = [];
  const wcol: number[] = [];
  const widx: number[] = [];

  const lv: number[] = [];
  const luv: number[] = [];
  const lcol: number[] = [];
  const lidx: number[] = [];

  const ao = [3, 3, 3, 3];

  for (let y = lo; y <= hi; y++) {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      let i = (y + 1) * PL + (z + 1) * PW + 1;
      for (let x = 0; x < CHUNK_SIZE; x++, i++) {
        const b = pad[i];
        if (b === Blocks.AIR) continue;

        if (b === Blocks.WATER) {
          const drop = pad[i + PL] !== Blocks.WATER ? 0.12 : 0.0;
          for (let f = 0; f < 6; f++) {
            const nb = pad[i + OFF[f]];
            if (nb === Blocks.WATER || BLOCK_OPAQUE[nb] === 1) continue;
            const s = wv.length / 3;
            const shade = SHADE[f];
            for (let k = 0; k < 4; k++) {
              const c = CORNERS[f * 4 + k];
              wv.push(x + c[0], y + c[1] - (c[1] > 0.5 ? drop : 0), z + c[2]);
              wuv.push(UVS[k][0], UVS[k][1]);
              wcol.push(shade, shade, shade);
            }
            widx.push(s, s + 1, s + 2, s, s + 2, s + 3);
          }
        } else if (b === Blocks.LAVA) {
          const drop = pad[i + PL] !== Blocks.LAVA ? 0.14 : 0.0;
          for (let f = 0; f < 6; f++) {
            const nb = pad[i + OFF[f]];
            if (nb === Blocks.LAVA || BLOCK_OPAQUE[nb] === 1) continue;
            const s = lv.length / 3;
            for (let k = 0; k < 4; k++) {
              const c = CORNERS[f * 4 + k];
              lv.push(x + c[0], y + c[1] - (c[1] > 0.5 ? drop : 0), z + c[2]);
              luv.push(UVS[k][0], UVS[k][1]);
              lcol.push(1, 1, 1);
            }
            lidx.push(s, s + 1, s + 2, s, s + 2, s + 3);
          }
        } else if (
          !(
            BLOCK_OPAQUE[pad[i + 1]] &&
            BLOCK_OPAQUE[pad[i - 1]] &&
            BLOCK_OPAQUE[pad[i + PL]] &&
            BLOCK_OPAQUE[pad[i - PL]] &&
            BLOCK_OPAQUE[pad[i + PW]] &&
            BLOCK_OPAQUE[pad[i - PW]]
          )
        ) {
          const emissive = b === Blocks.GLOWSTONE || b === Blocks.PORTAL;
          for (let f = 0; f < 6; f++) {
            const n = i + OFF[f];
            const nb = pad[n];
            if (
              BLOCK_OPAQUE[nb] === 1 ||
              (b === Blocks.GLASS && nb === Blocks.GLASS) ||
              (b === Blocks.PORTAL && nb === Blocks.PORTAL)
            ) {
              continue;
            }
            let light = SHADE[f];
            if (emissive) {
              light = 1.05;
            } else if (((n / PL) | 0) - 1 < top[n % PL]) {
              light *= 0.62;
            }
            const layer = BLOCK_TILES[b * 3 + (f === 2 ? 0 : f === 3 ? 1 : 2)];
            const s = v.length / 3;
            for (let k = 0; k < 4; k++) {
              const o = (f * 4 + k) * 3;
              const s1 = BLOCK_OPAQUE[pad[i + AO_OFF[o]]];
              const s2 = BLOCK_OPAQUE[pad[i + AO_OFF[o + 1]]];
              let a = 0;
              if (!(s1 === 1 && s2 === 1)) {
                a = 3 - s1 - s2 - BLOCK_OPAQUE[pad[i + AO_OFF[o + 2]]];
              }
              ao[k] = a;
              const l = light * (emissive ? 1.0 : AO_LIGHT[a]);
              const c = CORNERS[f * 4 + k];
              v.push(x + c[0], y + c[1], z + c[2]);
              uv.push(UVS[k][0], UVS[k][1]);
              tile.push(layer);
              col.push(l, l, l);
            }
            if (ao[0] + ao[2] >= ao[1] + ao[3]) {
              idx.push(s, s + 1, s + 2, s, s + 2, s + 3);
            } else {
              idx.push(s + 1, s + 2, s + 3, s + 1, s + 3, s);
            }
          }
        }
      }
    }
  }

  return {
    solid: v.length > 0
      ? {
          positions: new Float32Array(v),
          uvs: new Float32Array(uv),
          tileIndices: new Float32Array(tile),
          colors: new Float32Array(col),
          indices: new Uint32Array(idx),
        }
      : null,
    water: wv.length > 0
      ? {
          positions: new Float32Array(wv),
          uvs: new Float32Array(wuv),
          colors: new Float32Array(wcol),
          indices: new Uint32Array(widx),
        }
      : null,
    lava: lv.length > 0
      ? {
          positions: new Float32Array(lv),
          uvs: new Float32Array(luv),
          colors: new Float32Array(lcol),
          indices: new Uint32Array(lidx),
        }
      : null,
  };
}
