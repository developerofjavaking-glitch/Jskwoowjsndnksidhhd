import * as THREE from 'three';
import { Blocks, isSolidBlock } from '../world/blocks';
import { CHUNK_HEIGHT, SEA_LEVEL } from '../world/terrainGenerator';
import type { VoxelWorld } from '../world/voxelWorld';
import type { Inventory } from '../core/inventory';
import { VoxelMob, type MobType } from './mob';

const MAX_MOBS = 18;
const LAND_TYPES: readonly MobType[] = ['sheep', 'cow', 'pig', 'chicken'];

const _tmpTarget = new THREE.Vector3();
const _tmpToM = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();

export class MobManager {
  readonly group = new THREE.Group();
  world: VoxelWorld | null = null;
  inventory: Inventory | null = null;

  private readonly mobs: VoxelMob[] = [];
  private spawnTimer = 1.2;

  update(delta: number, playerPos: THREE.Vector3): void {
    if (!this.world || this.world.dimension !== 0) return;

    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (m.group.position.distanceTo(playerPos) > 54.0) {
        this.group.remove(m.group);
        m.dispose();
        this.mobs.splice(i, 1);
      } else {
        m.update(delta);
      }
    }

    this.spawnTimer -= delta;
    if (this.spawnTimer <= 0 && this.mobs.length < MAX_MOBS) {
      this.spawnTimer = 1.6;
      this.trySpawnOne(playerPos);
    }
  }

  clearAll(): void {
    for (const m of this.mobs) {
      this.group.remove(m.group);
      m.dispose();
    }
    this.mobs.length = 0;
  }

  private trySpawnOne(playerPos: THREE.Vector3): void {
    if (!this.world) return;
    const ang = Math.random() * Math.PI * 2;
    const dist = 12.0 + Math.random() * 20.0;
    const x = Math.floor(playerPos.x + Math.cos(ang) * dist);
    const z = Math.floor(playerPos.z + Math.sin(ang) * dist);
    if (this.world.getBlock(x, 0, z) === -1) return;

    for (let y = CHUNK_HEIGHT - 4; y > 2; y--) {
      const b = this.world.getBlock(x, y, z);
      if (b === Blocks.WATER) {
        const fish = new VoxelMob(
          'fish',
          this.world,
          new THREE.Vector3(x + 0.5, Math.min(y - 0.8, SEA_LEVEL - 1.0), z + 0.5),
        );
        this.group.add(fish.group);
        this.mobs.push(fish);
        return;
      }
      if (b === Blocks.GRASS || b === Blocks.SAND) {
        let kind: MobType;
        let sy = y + 1;
        if (Math.random() < 0.22) {
          kind = 'parrot';
          sy = y + 6.0 + Math.random() * 6.0;
        } else {
          kind = LAND_TYPES[Math.floor(Math.random() * LAND_TYPES.length)];
        }
        const mob = new VoxelMob(kind, this.world, new THREE.Vector3(x + 0.5, sy, z + 0.5));
        this.group.add(mob.group);
        this.mobs.push(mob);
        return;
      }
      if (isSolidBlock(b)) return;
    }
  }

  tryAttack(origin: THREE.Vector3, dir: THREE.Vector3, dmg: number, reach = 4.8): boolean {
    let best: VoxelMob | null = null;
    let bestD = reach;
    _tmpDir.copy(dir).normalize();

    for (const m of this.mobs) {
      _tmpTarget.copy(m.group.position);
      _tmpTarget.y += m.mobType !== 'fish' ? 0.7 : 0.0;
      _tmpToM.subVectors(_tmpTarget, origin);
      const dist = _tmpToM.length();
      if (dist > bestD || dist < 0.05) continue;
      const align = _tmpToM.divideScalar(dist).dot(_tmpDir);
      if (align > 0.82) {
        best = m;
        bestD = dist;
      }
    }
    if (!best) return false;
    const died = best.takeDamage(dmg, origin);
    if (died) {
      if (this.inventory) {
        this.inventory.addItem(best.dropItem, best.dropQty);
      }
      const idx = this.mobs.indexOf(best);
      if (idx >= 0) this.mobs.splice(idx, 1);
      this.group.remove(best.group);
      best.dispose();
    }
    return true;
  }

  dispose(): void {
    this.clearAll();
  }
}
