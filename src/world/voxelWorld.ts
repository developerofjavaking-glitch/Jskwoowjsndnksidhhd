import * as THREE from 'three';
import { Blocks } from './blocks';
import { CHUNK_HEIGHT, CHUNK_SIZE, SEA_LEVEL, TerrainGenerator } from './terrainGenerator';
import { buildChunkMesh, type SurfaceData } from './chunkMesher';
import type { WorldLook } from './worldLook';

export type ChunkEdits = Record<string, Record<number, number>>;

interface ChunkEntry {
  cx: number;
  cz: number;
  blocks: Uint8Array;
  version: number;
  built: number;
  solid: THREE.Mesh | null;
  water: THREE.Mesh | null;
  lava: THREE.Mesh | null;
}

export interface RaycastHit {
  bx: number;
  by: number;
  bz: number;
  px: number;
  py: number;
  pz: number;
  id: number;
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export class VoxelWorld {
  readonly group = new THREE.Group();
  readonly generator: TerrainGenerator;
  readonly dimension: number;
  readonly edits: ChunkEdits;
  editsDirty = false;
  renderDistance: number;

  private readonly look: WorldLook;
  private readonly chunks = new Map<string, ChunkEntry>();
  private readonly urgent = new Set<string>();
  private offsets: Array<[number, number]> = [];
  private centerX = 1 << 20;
  private centerZ = 0;

  constructor(
    seedValue: number,
    savedEdits: ChunkEdits,
    distance: number,
    look: WorldLook,
    dim = 0,
  ) {
    this.dimension = dim;
    this.generator = new TerrainGenerator(seedValue, dim);
    this.edits = savedEdits;
    this.look = look;
    this.renderDistance = distance;
    this.setRenderDistance(distance);
  }

  setRenderDistance(distance: number): void {
    this.renderDistance = distance;
    this.offsets = [];
    const limit = (distance + 0.5) * (distance + 0.5);
    for (let z = -distance; z <= distance; z++) {
      for (let x = -distance; x <= distance; x++) {
        if (x * x + z * z <= limit) {
          this.offsets.push([x, z]);
        }
      }
    }
    this.offsets.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]));
    this.centerX = 1 << 20;
    this.centerZ = 0;
  }

  updateCenter(px: number, pz: number): void {
    const cx = Math.floor(px / CHUNK_SIZE);
    const cz = Math.floor(pz / CHUNK_SIZE);
    if (cx !== this.centerX || cz !== this.centerZ) {
      this.centerX = cx;
      this.centerZ = cz;
      this.unloadFar();
    }
  }

  loadedChunkCount(): number {
    return this.chunks.size;
  }

  progress(radius: number): number {
    let total = 0;
    let done = 0;
    for (const [ox, oz] of this.offsets) {
      if (Math.abs(ox) <= radius && Math.abs(oz) <= radius) {
        total++;
        const ch = this.chunks.get(chunkKey(this.centerX + ox, this.centerZ + oz));
        if (ch && ch.built > 0) done++;
      }
    }
    return done / Math.max(1, total);
  }

  step(genBudget = 3, meshBudget = 2): void {
    // 1. Rebuild urgent chunks immediately (player dig/place)
    if (this.urgent.size > 0) {
      const toBuild = Array.from(this.urgent);
      this.urgent.clear();
      for (const key of toBuild) {
        const ch = this.chunks.get(key);
        if (ch && this.hasNeighbors(ch.cx, ch.cz)) {
          this.buildChunk(ch);
        }
      }
    }

    // 2. Generate & mesh chunks outward from center within frame budget
    let genCount = 0;
    let meshCount = 0;
    for (const [ox, oz] of this.offsets) {
      const cx = this.centerX + ox;
      const cz = this.centerZ + oz;
      const key = chunkKey(cx, cz);
      const ch = this.chunks.get(key);
      if (ch && ch.built === ch.version) continue;

      let ready = true;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nk = chunkKey(cx + dx, cz + dz);
          if (!this.chunks.has(nk)) {
            ready = false;
            if (genCount < genBudget) {
              this.generateChunk(cx + dx, cz + dz);
              genCount++;
            }
          }
        }
      }
      if (ready && meshCount < meshBudget) {
        const target = this.chunks.get(key);
        if (target) {
          this.buildChunk(target);
          meshCount++;
        }
      }
      if (genCount >= genBudget && meshCount >= meshBudget) break;
    }
  }

  private generateChunk(cx: number, cz: number): void {
    const key = chunkKey(cx, cz);
    if (this.chunks.has(key)) return;
    const blocks = this.generator.generate(cx, cz);
    const saved = this.edits[key];
    if (saved) {
      for (const k in saved) {
        const idx = Number(k);
        if (idx >= 0 && idx < blocks.length) {
          blocks[idx] = saved[idx];
        }
      }
    }
    this.chunks.set(key, {
      cx,
      cz,
      blocks,
      version: 1,
      built: 0,
      solid: null,
      water: null,
      lava: null,
    });
  }

  private hasNeighbors(cx: number, cz: number): boolean {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!this.chunks.has(chunkKey(cx + dx, cz + dz))) return false;
      }
    }
    return true;
  }

  private buildChunk(ch: ChunkEntry): void {
    const hood: Uint8Array[] = [];
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const n = this.chunks.get(chunkKey(ch.cx + dx, ch.cz + dz));
        if (!n) return;
        hood.push(n.blocks);
      }
    }
    const result = buildChunkMesh(hood);
    ch.built = ch.version;
    ch.solid = this.applySurface(ch.solid, result.solid, this.look.solid, ch.cx, ch.cz, 0);
    ch.water = this.applySurface(ch.water, result.water, this.look.water, ch.cx, ch.cz, 1);
    ch.lava = this.applySurface(ch.lava, result.lava, this.look.lava, ch.cx, ch.cz, 0);
  }

  private applySurface(
    existing: THREE.Mesh | null,
    data: SurfaceData | null,
    material: THREE.Material,
    cx: number,
    cz: number,
    renderOrder: number,
  ): THREE.Mesh | null {
    if (!data) {
      if (existing) {
        this.group.remove(existing);
        existing.geometry.dispose();
      }
      return null;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(data.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(data.uvs, 2));
    if (data.tileIndices) {
      geo.setAttribute('aTile', new THREE.BufferAttribute(data.tileIndices, 1));
    }
    geo.setAttribute('color', new THREE.BufferAttribute(data.colors, 3));
    geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
    geo.computeBoundingSphere();

    if (existing) {
      existing.geometry.dispose();
      existing.geometry = geo;
      return existing;
    }

    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(cx * CHUNK_SIZE, 0, cz * CHUNK_SIZE);
    mesh.renderOrder = renderOrder;
    this.group.add(mesh);
    return mesh;
  }

  private unloadFar(): void {
    const dataLimit = this.renderDistance + 2;
    const meshLimitSq = (this.renderDistance + 1.5) * (this.renderDistance + 1.5);
    for (const [key, ch] of this.chunks.entries()) {
      const dx = ch.cx - this.centerX;
      const dz = ch.cz - this.centerZ;
      if (Math.max(Math.abs(dx), Math.abs(dz)) > dataLimit) {
        this.freeMeshes(ch);
        this.chunks.delete(key);
        this.urgent.delete(key);
      } else if (dx * dx + dz * dz > meshLimitSq && ch.built > 0) {
        this.freeMeshes(ch);
        ch.built = 0;
      }
    }
  }

  private freeMeshes(ch: ChunkEntry): void {
    for (const m of [ch.solid, ch.water, ch.lava]) {
      if (m) {
        this.group.remove(m);
        m.geometry.dispose();
      }
    }
    ch.solid = null;
    ch.water = null;
    ch.lava = null;
  }

  getBlock(x: number, y: number, z: number): number {
    if (y < 0) return Blocks.BEDROCK;
    if (y >= CHUNK_HEIGHT) return Blocks.AIR;
    const ch = this.chunks.get(chunkKey(x >> 4, z >> 4));
    if (!ch) return -1;
    return ch.blocks[(x & 15) + (z & 15) * CHUNK_SIZE + y * 256];
  }

  setBlock(x: number, y: number, z: number, id: number): boolean {
    if (y < 1 || y >= CHUNK_HEIGHT) return false;
    const cx = x >> 4;
    const cz = z >> 4;
    const key = chunkKey(cx, cz);
    const ch = this.chunks.get(key);
    if (!ch) return false;

    const lx = x & 15;
    const lz = z & 15;
    const i = lx + lz * CHUNK_SIZE + y * 256;
    ch.blocks[i] = id;
    if (!this.edits[key]) this.edits[key] = {};
    this.edits[key][i] = id;
    this.editsDirty = true;

    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (
          (dx === -1 && lx !== 0) ||
          (dx === 1 && lx !== 15) ||
          (dz === -1 && lz !== 0) ||
          (dz === 1 && lz !== 15)
        ) {
          continue;
        }
        const nk = chunkKey(cx + dx, cz + dz);
        const other = this.chunks.get(nk);
        if (other && (other.built > 0 || (dx === 0 && dz === 0))) {
          other.version++;
          this.urgent.add(nk);
        }
      }
    }
    return true;
  }

  dig(x: number, y: number, z: number): number {
    const oldId = this.getBlock(x, y, z);
    if (oldId === Blocks.BEDROCK || oldId <= Blocks.AIR) return Blocks.AIR;
    if (!this.setBlock(x, y, z, Blocks.AIR)) return Blocks.AIR;

    const sides: Array<[number, number, number]> = [
      [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
    ];
    let wet = this.getBlock(x, y + 1, z) === Blocks.WATER;
    for (const [dx, dy, dz] of sides) {
      if (this.getBlock(x + dx, y + dy, z + dz) === Blocks.WATER) wet = true;
    }
    if (wet && y <= SEA_LEVEL && this.dimension === 0) {
      const queue: Array<[number, number, number]> = [[x, y, z]];
      let filled = 0;
      const spread: Array<[number, number, number]> = [...sides, [0, -1, 0]];
      while (queue.length > 0 && filled < 120) {
        const [cx, cy, cz] = queue.shift()!;
        if (this.getBlock(cx, cy, cz) !== Blocks.AIR) continue;
        this.setBlock(cx, cy, cz, Blocks.WATER);
        filled++;
        for (const [dx, dy, dz] of spread) {
          queue.push([cx + dx, cy + dy, cz + dz]);
        }
      }
    }
    return oldId;
  }

  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    reach: number,
  ): RaycastHit | null {
    let bx = Math.floor(ox);
    let by = Math.floor(oy);
    let bz = Math.floor(oz);

    const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
    const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
    const sz = dz > 0 ? 1 : dz < 0 ? -1 : 0;

    const delX = sx !== 0 ? Math.abs(1.0 / dx) : Infinity;
    const delY = sy !== 0 ? Math.abs(1.0 / dy) : Infinity;
    const delZ = sz !== 0 ? Math.abs(1.0 / dz) : Infinity;

    let nextX = sx !== 0 ? (sx > 0 ? bx + 1 - ox : ox - bx) * delX : Infinity;
    let nextY = sy !== 0 ? (sy > 0 ? by + 1 - oy : oy - by) * delY : Infinity;
    let nextZ = sz !== 0 ? (sz > 0 ? bz + 1 - oz : oz - bz) * delZ : Infinity;

    let px = bx;
    let py = by;
    let pz = bz;
    let t = 0;

    while (t <= reach) {
      const b = this.getBlock(bx, by, bz);
      if (b > Blocks.AIR && b !== Blocks.WATER && b !== Blocks.LAVA) {
        return { bx, by, bz, px, py, pz, id: b };
      }
      px = bx;
      py = by;
      pz = bz;
      if (nextX < nextY) {
        if (nextX < nextZ) {
          bx += sx;
          t = nextX;
          nextX += delX;
        } else {
          bz += sz;
          t = nextZ;
          nextZ += delZ;
        }
      } else {
        if (nextY < nextZ) {
          by += sy;
          t = nextY;
          nextY += delY;
        } else {
          bz += sz;
          t = nextZ;
          nextZ += delZ;
        }
      }
    }
    return null;
  }

  dispose(): void {
    for (const ch of this.chunks.values()) {
      this.freeMeshes(ch);
    }
    this.chunks.clear();
    this.urgent.clear();
  }
}
