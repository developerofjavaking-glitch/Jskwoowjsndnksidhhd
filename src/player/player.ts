import * as THREE from 'three';
import { Blocks, dropForBlock, isSolidBlock } from '../world/blocks';
import { CHUNK_HEIGHT } from '../world/terrainGenerator';
import type { VoxelWorld } from '../world/voxelWorld';
import { Inventory } from '../core/inventory';
import type { MobManager } from '../mobs/mobManager';
import type { GameSettings } from '../core/settings';

const HALF = 0.3;
const TALL = 1.8;
const EYE = 1.62;
const WALK = 4.4;
const SPRINT = 6.0;
const FLY = 11.0;
const JUMP = 8.6;
const GRAVITY = 28.0;
const REACH = 6.0;

const _eyePos = new THREE.Vector3();
const _fwd = new THREE.Vector3();

export class VoxelPlayer {
  readonly camera: THREE.PerspectiveCamera;
  readonly highlight: THREE.LineSegments;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();

  world: VoxelWorld | null = null;
  inventory: Inventory | null = null;
  mobManager: MobManager | null = null;
  settings: GameSettings;

  yaw = 0;
  pitch = -0.15;
  onFloor = false;
  inWater = false;
  headUnderwater = false;
  inLava = false;
  flying = false;
  frozen = true;
  isDead = false;

  maxHealth = 20;
  health = 20;
  maxHunger = 20;
  hunger = 20;
  maxBreath = 10;
  breath = 10;
  fireTimer = 0;
  hurtFlash = 0;

  moveInputX = 0;
  moveInputY = 0; // -1 forward, +1 backward
  jumpHeld = false;
  downHeld = false;

  onDied?: () => void;
  onPortal?: () => void;

  private fallStartY = 0;
  private wasFalling = false;
  private breathTick = 0;
  private drownTick = 0;
  private fireTick = 0;
  private hungerDrain = 0;
  private regenTick = 0;
  private portalCooldown = 2.0;

  constructor(camera: THREE.PerspectiveCamera, settings: GameSettings) {
    this.camera = camera;
    this.settings = settings;
    this.camera.rotation.order = 'YXZ';

    const box = new THREE.BoxGeometry(1.004, 1.004, 1.004);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    const mat = new THREE.LineBasicMaterial({ color: 0x0d0d0d });
    this.highlight = new THREE.LineSegments(edges, mat);
    this.highlight.visible = false;
    this.applyLook();
  }

  look(dx: number, dy: number): void {
    const k = 0.0045 * this.settings.sensitivity;
    this.yaw = Math.atan2(Math.sin(this.yaw - dx * k), Math.cos(this.yaw - dx * k));
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * k));
    this.applyLook();
  }

  applyLook(): void {
    this.camera.position.set(this.position.x, this.position.y + EYE, this.position.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  eyePosition(out = _eyePos): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + EYE, this.position.z);
  }

  forward(out = _fwd): THREE.Vector3 {
    this.camera.getWorldDirection(out);
    return out;
  }

  toggleFly(): void {
    this.flying = !this.flying;
    this.velocity.y = 0;
    this.wasFalling = false;
  }

  takeDamage(amount: number): void {
    if (this.isDead || this.flying || amount <= 0) return;
    if (this.inventory?.creative) return;
    this.health = Math.max(0, this.health - amount);
    this.hurtFlash = 0.35;
    if (this.health <= 0) {
      this.isDead = true;
      this.frozen = true;
      this.onDied?.();
    }
  }

  respawnAt(x: number, y: number, z: number, newYaw = 0): void {
    this.position.set(x, y, z);
    this.yaw = newYaw;
    this.pitch = -0.1;
    this.velocity.set(0, 0, 0);
    this.health = this.maxHealth;
    this.hunger = this.maxHunger;
    this.breath = this.maxBreath;
    this.fireTimer = 0;
    this.hurtFlash = 0;
    this.wasFalling = false;
    this.portalCooldown = 2.5;
    this.isDead = false;
    this.frozen = false;
    this.applyLook();
  }

  eatItem(itemId: number): boolean {
    if (!this.inventory || !Inventory.isFood(itemId)) return false;
    if (this.hunger >= this.maxHunger && this.health >= this.maxHealth) return false;
    if (!this.inventory.consume(itemId, 1)) return false;
    const val = Inventory.getFoodValue(itemId);
    this.hunger = Math.min(this.maxHunger, this.hunger + val);
    if (this.hunger >= 16) {
      this.health = Math.min(this.maxHealth, this.health + 2);
    }
    return true;
  }

  isNearCraftingTable(): boolean {
    if (!this.world) return false;
    const px = Math.floor(this.position.x);
    const py = Math.floor(this.position.y);
    const pz = Math.floor(this.position.z);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dz = -4; dz <= 4; dz++) {
        for (let dx = -4; dx <= 4; dx++) {
          if (this.world.getBlock(px + dx, py + dy, pz + dz) === Blocks.CRAFTING_TABLE) {
            return true;
          }
        }
      }
    }
    return false;
  }

  update(delta: number, keyMoveX: number, keyMoveY: number, keyJump: boolean, keyDown: boolean): void {
    if (this.frozen || this.isDead || !this.world) return;
    if (this.world.getBlock(Math.floor(this.position.x), 0, Math.floor(this.position.z)) === -1) return;

    this.hurtFlash = Math.max(0, this.hurtFlash - delta);
    this.portalCooldown = Math.max(0, this.portalCooldown - delta);

    const feetB = this.world.getBlock(
      Math.floor(this.position.x),
      Math.floor(this.position.y + 0.45),
      Math.floor(this.position.z),
    );
    const headB = this.world.getBlock(
      Math.floor(this.position.x),
      Math.floor(this.position.y + EYE - 0.08),
      Math.floor(this.position.z),
    );
    this.inWater = feetB === Blocks.WATER || headB === Blocks.WATER;
    this.headUnderwater = headB === Blocks.WATER;
    this.inLava = feetB === Blocks.LAVA || headB === Blocks.LAVA;

    if (this.portalCooldown <= 0 && (feetB === Blocks.PORTAL || headB === Blocks.PORTAL)) {
      this.portalCooldown = 3.0;
      this.onPortal?.();
      return;
    }

    let ix = this.moveInputX + keyMoveX;
    let iy = this.moveInputY + keyMoveY;
    const ilen = Math.hypot(ix, iy);
    if (ilen > 1) {
      ix /= ilen;
      iy /= ilen;
    }
    const jump = this.jumpHeld || keyJump;
    const down = this.downHeld || keyDown;

    const aheadX = -Math.sin(this.yaw);
    const aheadZ = -Math.cos(this.yaw);
    const sideX = Math.cos(this.yaw);
    const sideZ = -Math.sin(this.yaw);
    const wishX = sideX * ix - aheadX * iy;
    const wishZ = sideZ * ix - aheadZ * iy;

    let speed = WALK;
    if (this.flying) speed = FLY;
    else if (this.inWater || this.inLava) speed = 2.6;
    else if (ilen > 0.95 && iy < -0.8 && this.hunger > 4) speed = SPRINT;

    const blend = Math.min(1, delta * 14.0);
    this.velocity.x += (wishX * speed - this.velocity.x) * blend;
    this.velocity.z += (wishZ * speed - this.velocity.z) * blend;

    if (this.flying) {
      this.velocity.y = (jump ? 8.0 : 0) - (down ? 8.0 : 0);
      this.wasFalling = false;
    } else if (this.inWater || this.inLava) {
      this.velocity.y = Math.max(this.velocity.y - 9.0 * delta, -3.0);
      if (jump) this.velocity.y = 3.8;
      this.wasFalling = false;
    } else {
      this.velocity.y = Math.max(this.velocity.y - GRAVITY * delta, -50.0);
      if (this.onFloor && jump) this.velocity.y = JUMP;
    }

    const prevOnFloor = this.onFloor;
    const blocked = this.move(this.velocity.x * delta, this.velocity.y * delta, this.velocity.z * delta);

    if (!this.flying && !this.inWater && !this.inLava) {
      if (!this.onFloor && !this.wasFalling && this.velocity.y < -1.0) {
        this.wasFalling = true;
        this.fallStartY = this.position.y;
      } else if (this.onFloor && !prevOnFloor && this.wasFalling) {
        const fallDist = this.fallStartY - this.position.y;
        this.wasFalling = false;
        if (fallDist > 3.6) {
          this.takeDamage(Math.round(fallDist - 3.0));
        }
      } else if (this.onFloor) {
        this.wasFalling = false;
      }
    }

    const wishLen = Math.hypot(wishX, wishZ);
    if (blocked && wishLen > 0.3 && !this.flying) {
      const nx = wishX / wishLen;
      const nz = wishZ / wishLen;
      const clear =
        !this.collides(this.position.x, this.position.y + 1.05, this.position.z) &&
        !this.collides(this.position.x + nx * 0.4, this.position.y + 1.05, this.position.z + nz * 0.4);
      if ((this.inWater || this.inLava) && clear) {
        this.velocity.y = 6.5;
      } else if (this.onFloor && this.settings.autoJump && clear) {
        this.velocity.y = JUMP;
      }
    }

    this.updateSurvival(delta, ilen > 0.25);

    if (this.position.y < -14.0) {
      this.takeDamage(4);
      if (!this.isDead) this.position.y = CHUNK_HEIGHT - 6;
    }

    this.applyLook();
    this.updateHighlight();
  }

  private updateSurvival(delta: number, moving: boolean): void {
    if (this.inventory?.creative) {
      this.breath = this.maxBreath;
      this.fireTimer = 0;
      return;
    }

    if (this.headUnderwater) {
      this.breathTick += delta;
      if (this.breathTick >= 1.2) {
        this.breathTick = 0;
        this.breath = Math.max(0, this.breath - 1);
      }
      if (this.breath === 0) {
        this.drownTick += delta;
        if (this.drownTick >= 1.0) {
          this.drownTick = 0;
          this.takeDamage(2);
        }
      }
    } else {
      this.breathTick = 0;
      this.drownTick = 0;
      if (this.breath < this.maxBreath) {
        this.breath = Math.min(this.maxBreath, this.breath + 1);
      }
    }

    if (this.inLava) this.fireTimer = 5.0;
    else if (this.inWater) this.fireTimer = 0;

    if (this.fireTimer > 0) {
      this.fireTimer = Math.max(0, this.fireTimer - delta);
      this.fireTick += delta;
      if (this.fireTick >= 0.75) {
        this.fireTick = 0;
        this.takeDamage(2);
      }
    } else {
      this.fireTick = 0;
    }

    if (moving && !this.flying) {
      this.hungerDrain += delta * (Math.hypot(this.moveInputX, this.moveInputY) > 0.9 ? 0.14 : 0.06);
      if (this.hungerDrain >= 4.0) {
        this.hungerDrain = 0;
        this.hunger = Math.max(0, this.hunger - 1);
      }
    }
    if (this.hunger >= 18 && this.health < this.maxHealth) {
      this.regenTick += delta;
      if (this.regenTick >= 2.2) {
        this.regenTick = 0;
        this.health = Math.min(this.maxHealth, this.health + 1);
      }
    } else if (this.hunger === 0) {
      this.regenTick += delta;
      if (this.regenTick >= 3.2) {
        this.regenTick = 0;
        this.takeDamage(1);
      }
    } else {
      this.regenTick = 0;
    }
  }

  private move(mx: number, my: number, mz: number): boolean {
    const len = Math.hypot(mx, my, mz);
    const steps = Math.max(1, Math.ceil(len / 0.4));
    const px = mx / steps;
    const py = my / steps;
    const pz = mz / steps;
    let blocked = false;
    this.onFloor = false;
    for (let s = 0; s < steps; s++) {
      if (py !== 0) this.moveAxis(1, py);
      if (px !== 0 && this.moveAxis(0, px)) blocked = true;
      if (pz !== 0 && this.moveAxis(2, pz)) blocked = true;
    }
    return blocked;
  }

  private moveAxis(axis: 0 | 1 | 2, d: number): boolean {
    let x = this.position.x;
    let y = this.position.y;
    let z = this.position.z;
    if (axis === 0) x += d;
    else if (axis === 1) y += d;
    else z += d;

    if (!this.collides(x, y, z)) {
      this.position.set(x, y, z);
      return false;
    }
    if (axis === 1) {
      if (d < 0) {
        y = Math.floor(y) + 1.0;
        this.onFloor = true;
      } else {
        y = Math.floor(y + TALL) - TALL - 0.001;
      }
      this.velocity.y = 0;
    } else if (axis === 0) {
      x = d > 0 ? Math.floor(x + HALF) - HALF - 0.001 : Math.floor(x - HALF) + 1.0 + HALF + 0.001;
    } else {
      z = d > 0 ? Math.floor(z + HALF) - HALF - 0.001 : Math.floor(z - HALF) + 1.0 + HALF + 0.001;
    }
    if (!this.collides(x, y, z)) {
      this.position.set(x, y, z);
    }
    return true;
  }

  private collides(px: number, py: number, pz: number): boolean {
    if (!this.world) return false;
    const y0 = Math.floor(py);
    const y1 = Math.floor(py + TALL - 0.001);
    const z0 = Math.floor(pz - HALF);
    const z1 = Math.floor(pz + HALF);
    const x0 = Math.floor(px - HALF);
    const x1 = Math.floor(px + HALF);
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const b = this.world.getBlock(x, y, z);
          if (b === -1 || isSolidBlock(b)) return true;
        }
      }
    }
    return false;
  }

  unstick(): void {
    while (this.collides(this.position.x, this.position.y, this.position.z) && this.position.y < CHUNK_HEIGHT - 2) {
      this.position.y += 1.0;
    }
    this.applyLook();
  }

  private updateHighlight(): void {
    if (!this.world) {
      this.highlight.visible = false;
      return;
    }
    const eye = this.eyePosition();
    const dir = this.forward();
    const hit = this.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, REACH);
    if (hit) {
      this.highlight.visible = true;
      this.highlight.position.set(hit.bx + 0.5, hit.by + 0.5, hit.bz + 0.5);
    } else {
      this.highlight.visible = false;
    }
  }

  breakBlock(equippedId = 0): void {
    if (!this.world) return;
    const eye = this.eyePosition();
    const dir = this.forward();
    if (this.mobManager?.tryAttack(eye, dir, Inventory.getDamageFor(equippedId))) {
      return;
    }
    const hit = this.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, REACH);
    if (hit && hit.id !== Blocks.BEDROCK) {
      const minedId = this.world.dig(hit.bx, hit.by, hit.bz);
      const drop = dropForBlock(minedId);
      if (drop !== Blocks.AIR && this.inventory && !this.inventory.creative) {
        this.inventory.addItem(drop, 1);
      }
    }
  }

  placeBlock(itemId: number): void {
    if (!this.world || itemId <= 0 || !Inventory.isBlock(itemId)) return;
    if (this.inventory && !this.inventory.creative && this.inventory.countOf(itemId) <= 0) return;
    const eye = this.eyePosition();
    const dir = this.forward();
    const hit = this.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, REACH);
    if (!hit || (hit.px === hit.bx && hit.py === hit.by && hit.pz === hit.bz)) return;
    if (isSolidBlock(this.world.getBlock(hit.px, hit.py, hit.pz))) return;

    const minX = this.position.x - HALF;
    const maxX = this.position.x + HALF;
    const minY = this.position.y;
    const maxY = this.position.y + TALL;
    const minZ = this.position.z - HALF;
    const maxZ = this.position.z + HALF;

    const overlaps =
      hit.px < maxX && hit.px + 1 > minX &&
      hit.py < maxY && hit.py + 1 > minY &&
      hit.pz < maxZ && hit.pz + 1 > minZ;

    if (!overlaps) {
      if (this.world.setBlock(hit.px, hit.py, hit.pz, itemId) && this.inventory && !this.inventory.creative) {
        this.inventory.consume(itemId, 1);
      }
    }
  }

  dispose(): void {
    this.highlight.geometry.dispose();
    (this.highlight.material as THREE.Material).dispose();
  }
}
