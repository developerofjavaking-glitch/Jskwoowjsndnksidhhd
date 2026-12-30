import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WorldLook } from '../world/worldLook';
import { VoxelWorld, type ChunkEdits } from '../world/voxelWorld';
import { VoxelPlayer } from '../player/player';
import { MobManager } from '../mobs/mobManager';
import { Inventory, type Recipe } from './inventory';
import type { GameSettings } from './settings';
import { loadWorldEdits, saveWorld, seedFromText, type WorldMeta } from './worldSave';

export interface HudSnapshot {
  mode: 'menu' | 'loading' | 'playing' | 'paused' | 'crafting' | 'dead';
  loadingTitle: string;
  loadingSeed: number;
  loadingProgress: number;
  dimension: number;
  fps: number;
  x: number;
  y: number;
  z: number;
  chunks: number;
  health: number;
  maxHealth: number;
  hunger: number;
  maxHunger: number;
  breath: number;
  maxBreath: number;
  headUnderwater: boolean;
  fireTimer: number;
  hurtFlash: number;
  flying: boolean;
  creative: boolean;
  hotbarIds: number[];
  counts: Record<number, number>;
  allCounts: Record<number, number>;
  selectedSlot: number;
  nearTable: boolean;
  hasTable: boolean;
  pointerLocked: boolean;
  inventoryRevision: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly look: WorldLook;
  private readonly skyDome: THREE.Mesh;
  private readonly clouds: THREE.Mesh;
  private readonly player: VoxelPlayer;
  private readonly mobManager: MobManager;
  private readonly pmremTarget: THREE.WebGLRenderTarget;

  private settings: GameSettings;
  private activeWorld: VoxelWorld | null = null;
  private bgWorld: VoxelWorld | null = null;
  private bgAngle = 0;

  private meta: WorldMeta | null = null;
  private inventory = new Inventory(false);
  private overworldEdits: ChunkEdits = {};
  private netherEdits: ChunkEdits = {};
  private overworldReturnPos: THREE.Vector3 | null = null;

  private mode: HudSnapshot['mode'] = 'menu';
  private loadingTitle = 'Generating world...';
  private loadingProgress = 0;
  private dimension = 0;
  private selectedSlot = 0;
  private inventoryRevision = 0;
  private autosaveTimer = 0;
  private elapsed = 0;
  private lastTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fpsValue = 60;
  private hudAccum = 0;
  private pointerLocked = false;
  private disposed = false;
  private frameId = 0;
  private timeoutId = 0;

  // Input state
  private readonly keys = new Set<string>();

  constructor(container: HTMLElement, settings: GameSettings, callbacks: EngineCallbacks) {
    this.container = container;
    this.settings = { ...settings };
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.pmremTarget.texture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xf2f7ff, 0x809070, 1.35);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff5e0, 0.9);
    sun.position.set(40, 80, 30);
    this.scene.add(sun);

    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(75, aspect, 0.1, 420);

    this.look = new WorldLook();
    this.look.setDimension(0, this.scene);
    this.look.setViewDistance(this.settings.renderDistance);

    this.skyDome = this.look.makeSkyDome();
    this.scene.add(this.skyDome);
    this.clouds = this.look.makeClouds();
    this.scene.add(this.clouds);

    this.player = new VoxelPlayer(this.camera, this.settings);
    this.scene.add(this.player.highlight);
    this.player.onDied = () => {
      this.mode = 'dead';
      this.exitPointerLock();
      this.emitHud();
    };
    this.player.onPortal = () => {
      this.switchDimension();
    };

    this.mobManager = new MobManager();
    this.scene.add(this.mobManager.group);
    this.player.mobManager = this.mobManager;

    this.initBackgroundWorld();
    this.bindEvents();
    this.lastTime = performance.now();
    this.tick();
  }

  private initBackgroundWorld(): void {
    this.disposeActiveWorld();
    if (this.bgWorld) return;
    this.look.setDimension(0, this.scene);
    this.look.setViewDistance(Math.min(4, this.settings.renderDistance));
    this.clouds.visible = true;
    const bg = new VoxelWorld(seedFromText(''), {}, 3, this.look, 0);
    this.bgWorld = bg;
    this.scene.add(bg.group);
    const sp = bg.generator.findSpawn();
    this.bgAngle = sp.yaw;
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(sp.x, Math.min(sp.y + 13.0, 76.0), sp.z);
    this.camera.rotation.set(-0.3, this.bgAngle, 0);
    bg.updateCenter(sp.x, sp.z);
    bg.step(12, 8);
    this.mode = 'menu';
    this.player.highlight.visible = false;
    this.emitHud();
  }

  private disposeBackgroundWorld(): void {
    if (!this.bgWorld) return;
    this.scene.remove(this.bgWorld.group);
    this.bgWorld.dispose();
    this.bgWorld = null;
  }

  private disposeActiveWorld(): void {
    this.mobManager.clearAll();
    if (!this.activeWorld) return;
    this.scene.remove(this.activeWorld.group);
    this.activeWorld.dispose();
    this.activeWorld = null;
    this.player.world = null;
    this.mobManager.world = null;
  }

  applySettings(next: GameSettings): void {
    this.settings = { ...next };
    this.player.settings = this.settings;
    this.look.setViewDistance(this.settings.renderDistance);
    if (this.activeWorld && this.activeWorld.renderDistance !== this.settings.renderDistance) {
      this.activeWorld.setRenderDistance(this.settings.renderDistance);
      this.activeWorld.updateCenter(this.player.position.x, this.player.position.z);
    }
  }

  startWorld(meta: WorldMeta): void {
    this.disposeBackgroundWorld();
    this.disposeActiveWorld();
    this.keys.clear();

    this.meta = { ...meta };
    this.dimension = meta.dimension ?? 0;
    this.overworldEdits = loadWorldEdits(meta.id, 0);
    this.netherEdits = loadWorldEdits(meta.id, 1);
    this.overworldReturnPos = null;

    this.inventory = new Inventory(!!meta.creative);
    this.inventory.loadSaveDict(meta.inventory);
    this.inventory.onChange = () => {
      this.inventoryRevision++;
    };
    this.selectedSlot = meta.slot ?? 0;

    this.look.setDimension(this.dimension, this.scene);
    this.look.setViewDistance(this.settings.renderDistance);
    this.clouds.visible = this.dimension === 0;

    const activeEdits = this.dimension === 1 ? this.netherEdits : this.overworldEdits;
    this.activeWorld = new VoxelWorld(meta.seed, activeEdits, this.settings.renderDistance, this.look, this.dimension);
    this.scene.add(this.activeWorld.group);

    this.player.world = this.activeWorld;
    this.player.inventory = this.inventory;
    this.player.health = meta.health ?? 20;
    this.player.hunger = meta.hunger ?? 20;
    this.player.breath = this.player.maxBreath;
    this.player.fireTimer = 0;
    this.player.hurtFlash = 0;
    this.player.isDead = false;
    this.player.frozen = true;

    if (meta.player && meta.player.length === 5) {
      this.player.position.set(meta.player[0], meta.player[1], meta.player[2]);
      this.player.yaw = meta.player[3];
      this.player.pitch = meta.player[4];
      this.player.flying = !!meta.flying;
    } else {
      const sp = this.activeWorld.generator.findSpawn();
      this.player.position.set(sp.x, sp.y, sp.z);
      this.player.yaw = sp.yaw;
      this.player.pitch = -0.15;
      this.player.flying = !!meta.creative;
    }
    this.player.applyLook();

    this.mobManager.world = this.activeWorld;
    this.mobManager.inventory = this.inventory;

    this.activeWorld.updateCenter(this.player.position.x, this.player.position.z);
    this.mode = 'loading';
    this.loadingTitle = 'Generating world...';
    this.loadingProgress = 0;
    this.autosaveTimer = 0;
    this.emitHud();
  }

  private switchDimension(): void {
    if (!this.activeWorld || !this.meta) return;
    if (this.dimension === 0) {
      this.overworldEdits = this.activeWorld.edits;
      this.overworldReturnPos = this.player.position.clone().add(new THREE.Vector3(0, 0, -2.5));
    } else {
      this.netherEdits = this.activeWorld.edits;
    }

    this.disposeActiveWorld();
    this.dimension = this.dimension === 0 ? 1 : 0;
    this.look.setDimension(this.dimension, this.scene);
    this.clouds.visible = this.dimension === 0;

    const edits = this.dimension === 1 ? this.netherEdits : this.overworldEdits;
    this.activeWorld = new VoxelWorld(this.meta.seed, edits, this.settings.renderDistance, this.look, this.dimension);
    this.scene.add(this.activeWorld.group);
    this.player.world = this.activeWorld;
    this.mobManager.world = this.activeWorld;
    this.player.frozen = true;
    this.exitPointerLock();

    if (this.dimension === 1) {
      const sp = this.activeWorld.generator.findSpawn();
      this.player.position.set(sp.x, sp.y, sp.z);
      this.player.yaw = sp.yaw;
    } else if (this.overworldReturnPos) {
      this.player.position.copy(this.overworldReturnPos);
    } else {
      const sp = this.activeWorld.generator.findSpawn();
      this.player.position.set(sp.x, sp.y, sp.z);
      this.player.yaw = sp.yaw;
    }
    this.player.applyLook();
    this.activeWorld.updateCenter(this.player.position.x, this.player.position.z);

    this.mode = 'loading';
    this.loadingTitle = this.dimension === 1 ? 'Entering the Nether...' : 'Returning to Overworld...';
    this.loadingProgress = 0;
    this.emitHud();
  }

  respawn(): void {
    if (!this.activeWorld) return;
    if (this.dimension === 1) {
      this.switchDimension();
    }
    const sp = this.activeWorld.generator.findSpawn();
    this.player.respawnAt(sp.x, sp.y, sp.z, sp.yaw);
    if (this.mode !== 'loading') {
      this.mode = 'playing';
    }
    this.emitHud();
  }

  pause(): void {
    if (this.mode !== 'playing') return;
    this.save();
    this.keys.clear();
    this.player.moveInputX = 0;
    this.player.moveInputY = 0;
    this.player.jumpHeld = false;
    this.player.downHeld = false;
    this.player.frozen = true;
    this.exitPointerLock();
    this.mode = 'paused';
    this.emitHud();
  }

  resume(): void {
    if (this.player.isDead) return;
    this.mode = 'playing';
    this.player.frozen = false;
    this.emitHud();
  }

  openCrafting(): void {
    if (this.mode !== 'playing' || this.player.isDead) return;
    this.keys.clear();
    this.player.moveInputX = 0;
    this.player.moveInputY = 0;
    this.player.frozen = true;
    this.exitPointerLock();
    this.mode = 'crafting';
    this.emitHud();
  }

  craft(recipe: Recipe): void {
    const nearTable = this.player.isNearCraftingTable() || this.inventory.hasCraftingTable();
    if (this.inventory.craft(recipe, nearTable)) {
      this.emitHud();
    }
  }

  selectSlot(slot: number): void {
    const ids = this.inventory.getHotbarIds();
    if (ids.length === 0) {
      this.selectedSlot = 0;
    } else {
      this.selectedSlot = Math.max(0, Math.min(ids.length - 1, slot));
    }
    this.emitHud();
  }

  currentItemId(): number {
    const ids = this.inventory.getHotbarIds();
    if (ids.length === 0) return 0;
    this.selectedSlot = Math.max(0, Math.min(ids.length - 1, this.selectedSlot));
    return ids[this.selectedSlot];
  }

  actionBreak(): void {
    if (this.mode !== 'playing') return;
    this.player.breakBlock(this.currentItemId());
    this.emitHud();
  }

  actionPlace(): void {
    if (this.mode !== 'playing') return;
    const id = this.currentItemId();
    if (Inventory.isFood(id)) {
      this.player.eatItem(id);
    } else {
      this.player.placeBlock(id);
    }
    this.emitHud();
  }

  actionEat(): void {
    if (this.mode !== 'playing') return;
    this.player.eatItem(this.currentItemId());
    this.emitHud();
  }

  actionToggleFly(): void {
    if (this.mode !== 'playing') return;
    this.player.toggleFly();
    this.emitHud();
  }

  setTouchStick(x: number, y: number): void {
    this.player.moveInputX = x;
    this.player.moveInputY = y;
  }

  setTouchJump(held: boolean): void {
    this.player.jumpHeld = held;
  }

  setTouchDown(held: boolean): void {
    this.player.downHeld = held;
  }

  addTouchLook(dx: number, dy: number): void {
    if (this.mode === 'playing') {
      this.player.look(dx, dy);
    }
  }

  requestPointerLock(): void {
    try {
      this.renderer.domElement.requestPointerLock?.();
    } catch {
      // Ignored in restricted iframes
    }
  }

  exitPointerLock(): void {
    try {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    } catch {
      // Ignored
    }
  }

  save(): void {
    if (!this.meta || !this.activeWorld) return;
    this.autosaveTimer = 0;
    if (this.dimension === 0) this.overworldEdits = this.activeWorld.edits;
    else this.netherEdits = this.activeWorld.edits;

    if (this.mode !== 'loading') {
      this.meta.player = [
        this.player.position.x,
        this.player.position.y,
        this.player.position.z,
        this.player.yaw,
        this.player.pitch,
      ];
      this.meta.flying = this.player.flying;
      this.meta.slot = this.selectedSlot;
      this.meta.dimension = this.dimension;
      this.meta.health = this.player.health;
      this.meta.hunger = this.player.hunger;
      this.meta.inventory = this.inventory.toSaveDict();
    }
    saveWorld(this.meta, this.overworldEdits, this.netherEdits);
    this.activeWorld.editsDirty = false;
  }

  quitToTitle(): void {
    this.save();
    this.exitPointerLock();
    this.keys.clear();
    this.meta = null;
    this.initBackgroundWorld();
  }

  private emitHud(): void {
    const ids = this.inventory.getHotbarIds();
    const clampedSlot = ids.length > 0 ? Math.max(0, Math.min(ids.length - 1, this.selectedSlot)) : 0;
    const counts: Record<number, number> = {};
    for (const id of ids) {
      counts[id] = this.inventory.countOf(id);
    }
    const allCounts: Record<number, number> = { ...this.inventory.items };
    const nearTable = this.mode === 'crafting' ? this.player.isNearCraftingTable() : false;
    this.callbacks.onHudUpdate({
      mode: this.mode,
      loadingTitle: this.loadingTitle,
      loadingSeed: this.meta?.seed ?? 0,
      loadingProgress: this.loadingProgress,
      dimension: this.dimension,
      fps: this.fpsValue,
      x: Math.floor(this.player.position.x),
      y: Math.floor(this.player.position.y),
      z: Math.floor(this.player.position.z),
      chunks: this.activeWorld?.loadedChunkCount() ?? 0,
      health: this.player.health,
      maxHealth: this.player.maxHealth,
      hunger: this.player.hunger,
      maxHunger: this.player.maxHunger,
      breath: this.player.breath,
      maxBreath: this.player.maxBreath,
      headUnderwater: this.player.headUnderwater,
      fireTimer: this.player.fireTimer,
      hurtFlash: this.player.hurtFlash,
      flying: this.player.flying,
      creative: this.inventory.creative,
      hotbarIds: ids,
      counts,
      allCounts,
      selectedSlot: clampedSlot,
      nearTable,
      hasTable: this.inventory.hasCraftingTable(),
      pointerLocked: this.pointerLocked,
      inventoryRevision: this.inventoryRevision,
    });
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'Escape') {
      if (this.mode === 'playing') this.pause();
      else if (this.mode === 'paused' || this.mode === 'crafting') this.resume();
      return;
    }
    if (this.mode !== 'playing') return;
    this.keys.add(e.code);
    if (e.code.startsWith('Digit')) {
      const num = Number(e.code.slice(5));
      if (num >= 1 && num <= 9) this.selectSlot(num - 1);
    } else if (e.code === 'KeyF') {
      this.actionToggleFly();
    } else if (e.code === 'KeyC') {
      this.openCrafting();
    } else if (e.code === 'Space') {
      e.preventDefault();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.emitHud();
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (this.mode !== 'playing' || !this.pointerLocked) return;
    this.player.look(e.movementX * 0.65, e.movementY * 0.65);
  };

  private handleMouseDown = (e: MouseEvent): void => {
    if (this.mode !== 'playing') return;
    if (e.target !== this.renderer.domElement) return;
    if (!this.pointerLocked) {
      this.requestPointerLock();
      return;
    }
    if (e.button === 0) this.actionBreak();
    else if (e.button === 2) this.actionPlace();
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.mode !== 'playing') return;
    const ids = this.inventory.getHotbarIds();
    if (ids.length === 0) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    const next = (this.selectedSlot + dir + ids.length) % ids.length;
    this.selectSlot(next);
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.mode === 'playing') e.preventDefault();
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);
    this.renderer.domElement.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    this.renderer.domElement.addEventListener('contextmenu', this.handleContextMenu);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.timeoutId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.timeoutId = window.setTimeout(cb, 80);
        }
      };
      this.timeoutId = window.setTimeout(poll, 5);
    } else {
      this.timeoutId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsed += dt;

    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.fpsValue = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    this.look.updateTime(this.elapsed);

    if (this.mode === 'menu' && this.bgWorld) {
      this.bgAngle += dt * 0.04;
      this.camera.rotation.y = this.bgAngle;
      this.bgWorld.step(4, 3);
      this.clouds.position.set(this.camera.position.x, 96, this.camera.position.z);
    } else if (this.activeWorld) {
      this.activeWorld.updateCenter(this.player.position.x, this.player.position.z);

      if (this.mode === 'loading') {
        this.activeWorld.step(10, 6);
        this.loadingProgress = this.activeWorld.progress(2);
        if (this.loadingProgress >= 1.0) {
          this.mode = 'playing';
          this.player.unstick();
          this.player.frozen = false;
        }
        this.emitHud();
      } else {
        this.activeWorld.step(3, 2);
        if (this.mode === 'playing') {
          const kx = (this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('KeyA') ? 1 : 0);
          const ky = (this.keys.has('KeyS') ? 1 : 0) - (this.keys.has('KeyW') ? 1 : 0);
          const jump = this.keys.has('Space');
          const down = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
          this.player.update(dt, kx, ky, jump, down);
          this.mobManager.update(dt, this.player.position);

          this.autosaveTimer += dt;
          if (this.autosaveTimer > 20.0) {
            this.save();
          }
        }
      }

      this.clouds.position.set(this.player.position.x, 96, this.player.position.z);
      this.skyDome.position.copy(this.camera.position);
    }

    if (this.mode === 'menu') {
      this.skyDome.position.copy(this.camera.position);
    }

    this.renderer.render(this.scene, this.camera);

    this.hudAccum += dt;
    if (this.hudAccum >= 0.1 && this.mode === 'playing') {
      this.hudAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.timeoutId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);
    this.renderer.domElement.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('wheel', this.handleWheel);
    this.renderer.domElement.removeEventListener('contextmenu', this.handleContextMenu);
    this.disposeBackgroundWorld();
    this.disposeActiveWorld();
    this.mobManager.dispose();
    this.player.dispose();
    this.look.dispose();
    this.pmremTarget.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
