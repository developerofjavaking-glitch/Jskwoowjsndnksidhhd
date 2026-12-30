import * as THREE from 'three';
import { Blocks, isSolidBlock } from '../world/blocks';
import { CHUNK_HEIGHT, SEA_LEVEL } from '../world/terrainGenerator';
import type { VoxelWorld } from '../world/voxelWorld';
import { Items } from '../core/inventory';

export type MobType = 'sheep' | 'cow' | 'pig' | 'chicken' | 'fish' | 'parrot';

export class VoxelMob {
  readonly group = new THREE.Group();
  readonly mobType: MobType;
  maxHp = 8;
  hp = 8;
  dropItem: number = Items.MUTTON;
  dropQty = 2;
  hitRadius = 0.9;

  private readonly world: VoxelWorld;
  private readonly legs: THREE.Object3D[] = [];
  private readonly wings: THREE.Object3D[] = [];
  private tail: THREE.Object3D | null = null;
  private readonly materials: THREE.MeshStandardMaterial[] = [];

  private heading = Math.random() * Math.PI * 2;
  private walkTimer = 1.5 + Math.random() * 3.0;
  private walking = true;
  private animT = 0;
  private hurtTimer = 0;
  private readonly knockback = new THREE.Vector3();
  private flyYTarget: number;

  constructor(kind: MobType, world: VoxelWorld, startPos: THREE.Vector3) {
    this.mobType = kind;
    this.world = world;
    this.group.position.copy(startPos);
    this.flyYTarget = startPos.y;
    this.buildModel(kind);
  }

  private part(
    sx: number,
    sy: number,
    sz: number,
    px: number,
    py: number,
    pz: number,
    hex: string,
    pivotTop = false,
  ): THREE.Object3D {
    const pivot = new THREE.Object3D();
    pivot.position.set(px, py, pz);
    this.group.add(pivot);

    const geo = new THREE.BoxGeometry(sx, sy, sz);
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      roughness: 0.88,
      metalness: 0.0,
    });
    this.materials.push(mat);

    const mesh = new THREE.Mesh(geo, mat);
    if (pivotTop) mesh.position.y = -sy * 0.5;
    pivot.add(mesh);
    return pivot;
  }

  private buildModel(kind: MobType): void {
    switch (kind) {
      case 'sheep':
        this.maxHp = 8; this.hp = 8; this.dropItem = Items.MUTTON; this.dropQty = 2; this.hitRadius = 0.95;
        this.part(0.76, 0.62, 1.05, 0, 0.86, 0, '#f2efe9');
        this.part(0.46, 0.44, 0.48, 0, 1.04, 0.66, '#d9c5b2');
        this.part(0.48, 0.16, 0.40, 0, 1.24, 0.60, '#f2efe9');
        this.part(0.08, 0.08, 0.04, -0.12, 1.06, 0.91, '#1a1a1a');
        this.part(0.08, 0.08, 0.04, 0.12, 1.06, 0.91, '#1a1a1a');
        for (const [x, y, z] of [[-0.22, 0.55, 0.34], [0.22, 0.55, 0.34], [-0.22, 0.55, -0.34], [0.22, 0.55, -0.34]]) {
          this.legs.push(this.part(0.20, 0.55, 0.20, x, y, z, '#cfc0b2', true));
        }
        break;
      case 'cow':
        this.maxHp = 10; this.hp = 10; this.dropItem = Items.BEEF; this.dropQty = 2; this.hitRadius = 1.05;
        this.part(0.84, 0.72, 1.22, 0, 0.98, 0, '#593e2e');
        this.part(0.86, 0.36, 0.42, 0, 1.12, -0.18, '#ece8e1');
        this.part(0.52, 0.50, 0.50, 0, 1.16, 0.78, '#4a3225');
        this.part(0.42, 0.18, 0.12, 0, 1.02, 1.04, '#d1b5a5');
        this.part(0.08, 0.18, 0.08, -0.26, 1.46, 0.72, '#d8d3c8');
        this.part(0.08, 0.18, 0.08, 0.26, 1.46, 0.72, '#d8d3c8');
        this.part(0.08, 0.08, 0.04, -0.14, 1.20, 1.04, '#111111');
        this.part(0.08, 0.08, 0.04, 0.14, 1.20, 1.04, '#111111');
        for (const [x, y, z] of [[-0.26, 0.62, 0.42], [0.26, 0.62, 0.42], [-0.26, 0.62, -0.42], [0.26, 0.62, -0.42]]) {
          this.legs.push(this.part(0.22, 0.62, 0.22, x, y, z, '#3c281d', true));
        }
        break;
      case 'pig':
        this.maxHp = 8; this.hp = 8; this.dropItem = Items.PORKCHOP; this.dropQty = 2; this.hitRadius = 0.85;
        this.part(0.68, 0.52, 0.96, 0, 0.62, 0, '#f2a2ae');
        this.part(0.48, 0.44, 0.46, 0, 0.72, 0.62, '#f5aeb9');
        this.part(0.24, 0.16, 0.14, 0, 0.64, 0.88, '#e07b8d');
        this.part(0.08, 0.08, 0.04, -0.13, 0.78, 0.86, '#1a1a1a');
        this.part(0.08, 0.08, 0.04, 0.13, 0.78, 0.86, '#1a1a1a');
        for (const [x, y, z] of [[-0.20, 0.36, 0.32], [0.20, 0.36, 0.32], [-0.20, 0.36, -0.32], [0.20, 0.36, -0.32]]) {
          this.legs.push(this.part(0.18, 0.36, 0.18, x, y, z, '#e68d9b', true));
        }
        break;
      case 'chicken':
        this.maxHp = 4; this.hp = 4; this.dropItem = Items.CHICKEN_MEAT; this.dropQty = 1; this.hitRadius = 0.65;
        this.part(0.40, 0.36, 0.50, 0, 0.44, 0, '#ffffff');
        this.part(0.28, 0.32, 0.26, 0, 0.68, 0.28, '#f8f8f8');
        this.part(0.14, 0.08, 0.14, 0, 0.64, 0.46, '#f2b705');
        this.part(0.08, 0.12, 0.08, 0, 0.54, 0.43, '#d92b2b');
        this.part(0.06, 0.06, 0.03, -0.08, 0.72, 0.41, '#111111');
        this.part(0.06, 0.06, 0.03, 0.08, 0.72, 0.41, '#111111');
        this.wings.push(this.part(0.08, 0.24, 0.36, -0.24, 0.52, 0.0, '#ededed', true));
        this.wings.push(this.part(0.08, 0.24, 0.36, 0.24, 0.52, 0.0, '#ededed', true));
        this.legs.push(this.part(0.07, 0.26, 0.07, -0.10, 0.26, 0.0, '#e8b020', true));
        this.legs.push(this.part(0.07, 0.26, 0.07, 0.10, 0.26, 0.0, '#e8b020', true));
        break;
      case 'fish': {
        this.maxHp = 3; this.hp = 3; this.dropItem = Items.RAW_FISH; this.dropQty = 1; this.hitRadius = 0.7;
        const bodyCol = Math.random() > 0.45 ? '#3fa9c4' : '#f08b36';
        this.part(0.20, 0.26, 0.56, 0, 0, 0, bodyCol);
        this.part(0.04, 0.16, 0.30, 0, 0.20, -0.02, '#d9eef2');
        this.tail = this.part(0.06, 0.22, 0.24, 0, 0, -0.32, '#f5c542');
        this.part(0.04, 0.06, 0.04, -0.10, 0.04, 0.18, '#111111');
        this.part(0.04, 0.06, 0.04, 0.10, 0.04, 0.18, '#111111');
        break;
      }
      case 'parrot': {
        this.maxHp = 4; this.hp = 4; this.dropItem = Items.CHICKEN_MEAT; this.dropQty = 1; this.hitRadius = 0.65;
        const mainCol = Math.random() > 0.5 ? '#e03131' : '#2b8ae0';
        this.part(0.26, 0.34, 0.28, 0, 0, 0, mainCol);
        this.part(0.22, 0.22, 0.22, 0, 0.24, 0.08, mainCol);
        this.part(0.08, 0.16, 0.12, 0, 0.38, 0.08, '#f5d020');
        this.part(0.08, 0.08, 0.12, 0, 0.22, 0.24, '#222222');
        this.wings.push(this.part(0.32, 0.06, 0.24, -0.18, 0.08, 0.0, '#2f9e44'));
        this.wings.push(this.part(0.32, 0.06, 0.24, 0.18, 0.08, 0.0, '#f5d020'));
        this.tail = this.part(0.14, 0.06, 0.34, 0, -0.06, -0.26, '#1971c2');
        break;
      }
    }
  }

  takeDamage(dmg: number, fromPos: THREE.Vector3): boolean {
    this.hp -= dmg;
    this.hurtTimer = 0.22;
    const dx = this.group.position.x - fromPos.x;
    const dz = this.group.position.z - fromPos.z;
    const len = Math.hypot(dx, dz);
    if (len > 0.03) {
      this.knockback.set((dx / len) * 6.5, 2.2, (dz / len) * 6.5);
    }
    for (const mat of this.materials) {
      mat.emissive.setRGB(0.85, 0.1, 0.1);
      mat.emissiveIntensity = 0.85;
    }
    return this.hp <= 0;
  }

  update(delta: number): void {
    this.animT += delta;
    if (this.hurtTimer > 0) {
      this.hurtTimer -= delta;
      if (this.hurtTimer <= 0) {
        for (const mat of this.materials) {
          mat.emissive.setRGB(0, 0, 0);
          mat.emissiveIntensity = 0;
        }
      }
    }

    this.walkTimer -= delta;
    if (this.walkTimer <= 0) {
      this.walkTimer = 1.6 + Math.random() * 3.2;
      this.heading += (Math.random() - 0.5) * 2.8;
      this.walking = this.mobType === 'fish' || this.mobType === 'parrot' || Math.random() > 0.28;
      if (this.mobType === 'parrot') {
        this.flyYTarget = Math.max(
          SEA_LEVEL + 5.0,
          Math.min(CHUNK_HEIGHT - 8.0, this.group.position.y + (Math.random() - 0.5) * 5.0),
        );
      }
    }

    const dirX = Math.sin(this.heading);
    const dirZ = Math.cos(this.heading);
    this.group.rotation.y = this.heading;

    if (this.mobType === 'fish') {
      this.updateFish(delta, dirX, dirZ);
    } else if (this.mobType === 'parrot') {
      this.updateParrot(delta, dirX, dirZ);
    } else {
      this.updateLand(delta, dirX, dirZ);
    }

    if (this.knockback.lengthSq() > 0.05) {
      this.group.position.addScaledVector(this.knockback, delta);
      this.knockback.lerp(ZERO_VEC, Math.min(1, delta * 8.0));
    }
  }

  private updateLand(delta: number, dirX: number, dirZ: number): void {
    const pos = this.group.position;
    const spd = this.mobType !== 'cow' ? 1.45 : 1.2;
    if (this.walking) {
      const nx = pos.x + dirX * spd * delta;
      const nz = pos.z + dirZ * spd * delta;
      const bAhead = this.world.getBlock(Math.floor(nx), Math.floor(pos.y - 0.5), Math.floor(nz));
      const bFeet = this.world.getBlock(Math.floor(nx), Math.floor(pos.y + 0.1), Math.floor(nz));
      if (bAhead === Blocks.WATER || bAhead === -1) {
        this.heading += 2.2;
      } else if (isSolidBlock(bFeet)) {
        const bUp = this.world.getBlock(Math.floor(nx), Math.floor(pos.y + 1.1), Math.floor(nz));
        if (!isSolidBlock(bUp)) {
          pos.x = nx;
          pos.z = nz;
          pos.y = Math.floor(pos.y) + 1.0;
        } else {
          this.heading += 1.8;
        }
      } else {
        pos.x = nx;
        pos.z = nz;
        const g = this.findGroundY(Math.floor(pos.x), Math.floor(pos.y), Math.floor(pos.z));
        if (g > 0) {
          pos.y += (g - pos.y) * Math.min(1, delta * 12.0);
        }
      }
    }

    const swing = this.walking ? Math.sin(this.animT * 6.5) * 0.55 : 0;
    for (let i = 0; i < this.legs.length; i++) {
      this.legs[i].rotation.x = i % 2 === 0 ? swing : -swing;
    }
    if (this.mobType === 'chicken' && this.wings.length === 2) {
      const flap = this.walking ? Math.sin(this.animT * 8.0) * 0.28 : 0.05;
      this.wings[0].rotation.z = flap;
      this.wings[1].rotation.z = -flap;
    }
  }

  private updateFish(delta: number, dirX: number, dirZ: number): void {
    const pos = this.group.position;
    const spd = 1.75;
    const nx = pos.x + dirX * spd * delta;
    const nz = pos.z + dirZ * spd * delta;
    if (this.world.getBlock(Math.floor(nx), Math.floor(pos.y), Math.floor(nz)) === Blocks.WATER) {
      pos.x = nx;
      pos.z = nz;
    } else {
      this.heading += 2.0;
    }
    pos.y = Math.max(4.0, Math.min(SEA_LEVEL - 0.6, pos.y + Math.sin(this.animT * 2.0) * 0.35 * delta));
    if (this.tail) this.tail.rotation.y = Math.sin(this.animT * 10.5) * 0.45;
  }

  private updateParrot(delta: number, dirX: number, dirZ: number): void {
    const pos = this.group.position;
    const spd = 3.2;
    pos.x += dirX * spd * delta;
    pos.z += dirZ * spd * delta;
    const target = this.flyYTarget + Math.sin(this.animT * 2.4) * 0.8;
    pos.y += (target - pos.y) * Math.min(1, delta * 1.5);
    if (this.wings.length === 2) {
      const flap = Math.sin(this.animT * 16.0) * 0.72;
      this.wings[0].rotation.z = flap;
      this.wings[1].rotation.z = -flap;
    }
  }

  private findGroundY(x: number, curY: number, z: number): number {
    for (let y = Math.min(CHUNK_HEIGHT - 2, curY + 1); y >= Math.max(1, curY - 4); y--) {
      if (isSolidBlock(this.world.getBlock(x, y, z))) return y + 1;
    }
    return -1;
  }

  dispose(): void {
    this.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        (obj as THREE.Mesh).geometry.dispose();
      }
    });
    for (const m of this.materials) m.dispose();
  }
}

const ZERO_VEC = new THREE.Vector3(0, 0, 0);
