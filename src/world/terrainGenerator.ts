import { Blocks } from './blocks';
import { SimplexFbmNoise, clamp, lerp, posmod, smoothstep } from './noise';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 80;
export const SEA_LEVEL = 32;
export const NETHER_SEA = 24;
export const LAYER = CHUNK_SIZE * CHUNK_SIZE;
const TREE_CELL = 6;
const PORTAL_CELL = 4;

export interface SpawnSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export class TerrainGenerator {
  readonly worldSeed: number;
  readonly dimension: number; // 0 = Overworld, 1 = Nether

  private readonly _continent: SimplexFbmNoise;
  private readonly _hills: SimplexFbmNoise;
  private readonly _mountain: SimplexFbmNoise;
  private readonly _river: SimplexFbmNoise;
  private readonly _warp: SimplexFbmNoise;
  private readonly _forest: SimplexFbmNoise;
  private readonly _patch: SimplexFbmNoise;
  private readonly _netherBiome: SimplexFbmNoise;

  constructor(seedValue: number, dim = 0) {
    this.worldSeed = seedValue & 0x7fffffff;
    this.dimension = dim;
    this._continent = this.makeNoise(11, 0.0028, 4);
    this._hills = this.makeNoise(23, 0.014, 3);
    this._mountain = this.makeNoise(37, 0.0045, 3);
    this._river = this.makeNoise(41, 0.0030, 2);
    this._warp = this.makeNoise(53, 0.012, 2);
    this._forest = this.makeNoise(67, 0.009, 2);
    this._patch = this.makeNoise(71, 0.05, 2);
    this._netherBiome = this.makeNoise(89, 0.009, 2);
  }

  private makeNoise(offset: number, freq: number, octaves: number): SimplexFbmNoise {
    return new SimplexFbmNoise((this.worldSeed + offset * 7919) & 0x7fffffff, freq, octaves);
  }

  heightAt(x: number, z: number): number {
    if (this.dimension === 1) {
      const h1 = this._hills.getNoise2D(x, z) * 10.0;
      const c1 = this._continent.getNoise2D(x * 1.6, z * 1.6) * 14.0;
      return clamp(Math.round(28.0 + c1 + h1), 10, 48);
    }

    const c = this._continent.getNoise2D(x, z) + 0.07;
    let base: number;
    if (c < -0.28) {
      base = SEA_LEVEL - 15.0 + (c + 0.28) * 8.0;
    } else if (c < -0.10) {
      base = lerp(SEA_LEVEL - 15.0, SEA_LEVEL - 4.0, (c + 0.28) / 0.18);
    } else if (c < 0.0) {
      base = lerp(SEA_LEVEL - 4.0, SEA_LEVEL + 1.0, (c + 0.10) / 0.10);
    } else if (c < 0.18) {
      base = lerp(SEA_LEVEL + 1.0, SEA_LEVEL + 4.0, c / 0.18);
    } else {
      base = SEA_LEVEL + 4.0 + (c - 0.18) * 14.0;
    }

    const land = clamp((c + 0.04) / 0.2, 0.0, 1.0);
    const hills = this._hills.getNoise2D(x, z);
    base += hills * lerp(2.0, 6.0, land);

    const wx = x + this._warp.getNoise2D(x, z) * 28.0;
    const wz = z + this._warp.getNoise2D(x + 913, z - 481) * 28.0;
    const r = Math.abs(this._river.getNoise2D(wx, wz));

    let m = smoothstep(0.08, 0.5, this._mountain.getNoise2D(x, z));
    m *= land * smoothstep(0.05, 0.28, r);
    base += m * (26.0 + 12.0 * Math.abs(hills));

    if (base > SEA_LEVEL - 5.0) {
      const carve = 1.0 - smoothstep(0.035, 0.13, r);
      base = lerp(base, Math.min(base, SEA_LEVEL - 3.8), carve);
    }

    return clamp(Math.round(base), 4, CHUNK_HEIGHT - 12);
  }

  surfaceBlock(x: number, z: number, h: number): number {
    if (this.dimension === 1) {
      const nb = this._netherBiome.getNoise2D(x, z);
      if (nb < -0.22) return Blocks.SOUL_SAND;
      if (nb > 0.28) return Blocks.BASALT;
      return Blocks.NETHERRACK;
    }

    const p = this._patch.getNoise2D(x, z);
    if (h <= SEA_LEVEL + 1) {
      if (h < SEA_LEVEL - 6 && p > 0.35) return Blocks.STONE;
      return Blocks.SAND;
    }
    if (h > SEA_LEVEL + 18 + Math.trunc(p * 6.0) || p > 0.56) return Blocks.STONE;
    return Blocks.GRASS;
  }

  private hash(x: number, z: number): number {
    let h = (Math.imul(x, 374761393) + Math.imul(z, 668265263) + Math.imul(this.worldSeed, 1274126177)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1103515245) | 0;
    return (h ^ (h >>> 16)) & 0x7fffffff;
  }

  generate(cx: number, cz: number): Uint8Array {
    const data = new Uint8Array(LAYER * CHUNK_HEIGHT);
    if (this.dimension === 1) {
      this.generateNether(data, cx, cz);
      return data;
    }

    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wx = cx * CHUNK_SIZE + x;
        const wz = cz * CHUNK_SIZE + z;
        const h = this.heightAt(wx, wz);
        const top = this.surfaceBlock(wx, wz, h);
        const sub = top === Blocks.GRASS ? Blocks.DIRT : top;
        const col = z * CHUNK_SIZE + x;

        data[col] = Blocks.BEDROCK;
        data[col + LAYER] = this.hash(wx + 19, wz + 37) % 100 < 60 ? Blocks.BEDROCK : Blocks.STONE;
        data[col + 2 * LAYER] = this.hash(wx + 71, wz + 97) % 100 < 25 ? Blocks.BEDROCK : Blocks.STONE;

        for (let y = 3; y < h - 3; y++) {
          data[col + y * LAYER] = Blocks.STONE;
        }
        for (let y = Math.max(3, h - 3); y < h; y++) {
          data[col + y * LAYER] = sub;
        }
        data[col + h * LAYER] = top;
        for (let y = h + 1; y <= SEA_LEVEL; y++) {
          data[col + y * LAYER] = Blocks.WATER;
        }
      }
    }

    this.plantTrees(data, cx, cz);
    this.tryPlaceOverworldPortal(data, cx, cz);
    return data;
  }

  private generateNether(data: Uint8Array, cx: number, cz: number): void {
    for (let z = 0; z < CHUNK_SIZE; z++) {
      for (let x = 0; x < CHUNK_SIZE; x++) {
        const wx = cx * CHUNK_SIZE + x;
        const wz = cz * CHUNK_SIZE + z;
        const h = this.heightAt(wx, wz);
        const top = this.surfaceBlock(wx, wz, h);
        const col = z * CHUNK_SIZE + x;
        data[col] = Blocks.BEDROCK;
        data[col + (CHUNK_HEIGHT - 1) * LAYER] = Blocks.BEDROCK;
        const nb = this._netherBiome.getNoise2D(wx, wz);

        for (let y = 1; y < h; y++) {
          data[col + y * LAYER] = nb > 0.28 && y > h - 5 ? Blocks.BASALT : Blocks.NETHERRACK;
        }
        data[col + h * LAYER] = top;

        for (let y = h + 1; y <= NETHER_SEA; y++) {
          data[col + y * LAYER] = Blocks.LAVA;
        }

        if (nb > 0.30 && h > NETHER_SEA && this.hash(wx, wz) % 24 === 0) {
          const ph = 4 + (this.hash(wx + 5, wz + 7) % 8);
          for (let dy = 1; dy < ph; dy++) {
            if (h + dy < CHUNK_HEIGHT - 8) {
              data[col + (h + dy) * LAYER] = Blocks.BASALT;
            }
          }
        }

        const ceilH = clamp(
          CHUNK_HEIGHT - 10 - Math.round(Math.abs(this._hills.getNoise2D(wx + 400, wz - 200)) * 12.0),
          56,
          CHUNK_HEIGHT - 3,
        );
        for (let y = ceilH; y < CHUNK_HEIGHT - 1; y++) {
          data[col + y * LAYER] = Blocks.NETHERRACK;
        }
        if (this.hash(wx + 313, wz + 199) % 45 === 0 && ceilH > 58) {
          data[col + (ceilH - 1) * LAYER] = Blocks.GLOWSTONE;
          data[col + (ceilH - 2) * LAYER] = Blocks.GLOWSTONE;
        }
      }
    }

    // Guarantee return portal inside chunk (0, 0)
    if (cx === 0 && cz === 0) {
      const px = 6;
      const pz = 6;
      const py = 32;
      for (let dz = -3; dz <= 4; dz++) {
        for (let dx = -3; dx <= 6; dx++) {
          const tx = clamp(px + dx, 0, CHUNK_SIZE - 1);
          const tz = clamp(pz + dz, 0, CHUNK_SIZE - 1);
          data[tx + tz * CHUNK_SIZE + (py - 1) * LAYER] =
            Math.abs(dx) <= 2 && Math.abs(dz) <= 2 ? Blocks.OBSIDIAN : Blocks.NETHERRACK;
          for (let dy = 0; dy < 7; dy++) {
            data[tx + tz * CHUNK_SIZE + (py + dy) * LAYER] = Blocks.AIR;
          }
        }
      }
      this.stampPortalFrame(data, px, py, pz);
    }
  }

  private tryPlaceOverworldPortal(data: Uint8Array, cx: number, cz: number): void {
    const isSpawnNeighbor = cx === 2 && cz === 1;
    const isRareCell =
      posmod(cx, PORTAL_CELL) === 0 &&
      posmod(cz, PORTAL_CELL) === 0 &&
      !(cx === 0 && cz === 0) &&
      this.hash(cx * 31, cz * 17) % 100 < 42;
    if (!isSpawnNeighbor && !isRareCell) return;

    const lx = 6;
    const lz = 7;
    const wx = cx * CHUNK_SIZE + lx;
    const wz = cz * CHUNK_SIZE + lz;
    let h = this.heightAt(wx, wz);
    if (h <= SEA_LEVEL + 1) {
      if (!isSpawnNeighbor) return;
      h = SEA_LEVEL + 2;
    }
    const py = h + 1;
    if (py + 6 >= CHUNK_HEIGHT) return;

    for (let dx = -1; dx <= 4; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const tx = lx + dx;
        const tz = lz + dz;
        if (tx >= 0 && tx < CHUNK_SIZE && tz >= 0 && tz < CHUNK_SIZE) {
          data[tx + tz * CHUNK_SIZE + h * LAYER] =
            this.hash(tx, tz) % 3 !== 0 ? Blocks.NETHERRACK : Blocks.OBSIDIAN;
          for (let dy = 1; dy <= 5; dy++) {
            data[tx + tz * CHUNK_SIZE + (h + dy) * LAYER] = Blocks.AIR;
          }
        }
      }
    }
    this.stampPortalFrame(data, lx, py, lz);
  }

  private stampPortalFrame(data: Uint8Array, lx: number, py: number, lz: number): void {
    for (let dy = 0; dy < 5; dy++) {
      for (let dx = 0; dx < 4; dx++) {
        const tx = lx + dx;
        if (tx < 0 || tx >= CHUNK_SIZE || py + dy >= CHUNK_HEIGHT) continue;
        const border = dx === 0 || dx === 3 || dy === 0 || dy === 4;
        data[tx + lz * CHUNK_SIZE + (py + dy) * LAYER] = border ? Blocks.OBSIDIAN : Blocks.PORTAL;
      }
    }
  }

  private plantTrees(data: Uint8Array, cx: number, cz: number): void {
    const minX = cx * CHUNK_SIZE - 2;
    const maxX = cx * CHUNK_SIZE + CHUNK_SIZE + 1;
    const minZ = cz * CHUNK_SIZE - 2;
    const maxZ = cz * CHUNK_SIZE + CHUNK_SIZE + 1;

    const gz0 = Math.floor(minZ / TREE_CELL);
    const gz1 = Math.floor(maxZ / TREE_CELL);
    const gx0 = Math.floor(minX / TREE_CELL);
    const gx1 = Math.floor(maxX / TREE_CELL);

    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const hs = this.hash(gx, gz);
        const tx = gx * TREE_CELL + 1 + (hs % 4);
        const tz = gz * TREE_CELL + 1 + ((hs >>> 4) % 4);
        if (tx < minX || tx > maxX || tz < minZ || tz > maxZ) continue;

        const f = this._forest.getNoise2D(tx, tz);
        let chance = 0.04;
        if (f > 0.18) chance = 0.9;
        else if (f > -0.08) chance = 0.2;
        if (((hs >>> 8) & 1023) / 1023.0 > chance) continue;

        const h = this.heightAt(tx, tz);
        if (h <= SEA_LEVEL + 1 || this.surfaceBlock(tx, tz, h) !== Blocks.GRASS) continue;

        const trunk = 4 + ((hs >>> 20) % 3);
        const birch = ((hs >>> 24) % 4) === 0;
        this.placeTree(data, tx - cx * CHUNK_SIZE, h + 1, tz - cz * CHUNK_SIZE, trunk, birch, hs);
      }
    }
  }

  private placeTree(data: Uint8Array, lx: number, y: number, lz: number, trunk: number, birch: boolean, hs: number): void {
    const leaf = birch ? Blocks.BIRCH_LEAVES : Blocks.LEAVES;
    const wood = birch ? Blocks.BIRCH_LOG : Blocks.LOG;

    for (let dy = trunk - 2; dy <= trunk + 1; dy++) {
      const r = dy < trunk ? 2 : 1;
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && (dy >= trunk || ((hs >>> (dx + dz + 8)) & 1) === 0)) {
            continue;
          }
          const px = lx + dx;
          const pz = lz + dz;
          if (px < 0 || px >= CHUNK_SIZE || pz < 0 || pz >= CHUNK_SIZE || y + dy >= CHUNK_HEIGHT) continue;
          const i = px + pz * CHUNK_SIZE + (y + dy) * LAYER;
          if (data[i] === Blocks.AIR) data[i] = leaf;
        }
      }
    }

    if (lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE) {
      for (let dy = 0; dy < trunk; dy++) {
        if (y + dy < CHUNK_HEIGHT) {
          data[lx + lz * CHUNK_SIZE + (y + dy) * LAYER] = wood;
        }
      }
    }
  }

  findSpawn(): SpawnSpot {
    if (this.dimension === 1) {
      return { x: 8.0, y: 32.5, z: 4.5, yaw: 0.0 };
    }
    let fallback: SpawnSpot | null = null;
    for (let ring = 0; ring < 160; ring++) {
      const radius = ring * 12;
      const steps = Math.max(1, ring * 6);
      for (let s = 0; s < steps; s++) {
        const a = (Math.PI * 2 * s) / steps;
        const x = Math.round(Math.cos(a) * radius);
        const z = Math.round(Math.sin(a) * radius);
        const h = this.heightAt(x, z);
        if (h <= SEA_LEVEL + 1 || h > SEA_LEVEL + 12 || this.surfaceBlock(x, z, h) !== Blocks.GRASS) {
          continue;
        }
        const spot: SpawnSpot = { x: x + 0.5, y: h + 1, z: z + 0.5, yaw: 0.0 };
        if (!fallback) fallback = spot;
        for (let d = 0; d < 8; d++) {
          const ang = (Math.PI * 2 * d) / 8.0;
          const dx = Math.cos(ang);
          const dz = Math.sin(ang);
          if (this.heightAt(x + Math.trunc(dx * 26), z + Math.trunc(dz * 26)) < SEA_LEVEL) {
            spot.yaw = Math.atan2(-dx, -dz);
            return spot;
          }
        }
      }
      if (ring > 45 && fallback) return fallback;
    }
    return fallback ?? { x: 0.5, y: CHUNK_HEIGHT - 2, z: 0.5, yaw: 0.0 };
  }
}
