import type { ChunkEdits } from '../world/voxelWorld';

export interface WorldMeta {
  id: string;
  name: string;
  seed: number;
  creative: boolean;
  dimension: number;
  health: number;
  hunger: number;
  inventory: Record<string, number>;
  player?: [number, number, number, number, number];
  flying?: boolean;
  slot?: number;
  lastPlayed: number;
}

const WORLDS_KEY = 'hypercraft_worlds_v2';
const editsKey = (id: string, dim: number) => `hypercraft_edits_v2_${id}_${dim}`;

export function seedFromText(text: string): number {
  const t = text.trim();
  if (!t) return (Math.random() * 0x7fffffff) | 0;
  if (/^-?\d+$/.test(t)) return Number.parseInt(t, 10) & 0x7fffffff;
  let h = 2166136261;
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h & 0x7fffffff;
}

export function listWorlds(): WorldMeta[] {
  try {
    const raw = localStorage.getItem(WORLDS_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw) as WorldMeta[];
    if (!Array.isArray(arr)) return [];
    return arr.filter((w) => w && typeof w.id === 'string' && typeof w.seed === 'number').sort((a, b) => b.lastPlayed - a.lastPlayed);
  } catch {
    return [];
  }
}

function writeWorldList(list: WorldMeta[]): void {
  try {
    localStorage.setItem(WORLDS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWorldMeta(id: string): WorldMeta | null {
  return listWorlds().find((w) => w.id === id) ?? null;
}

export function createWorld(worldName: string, seedText: string, creative: boolean): WorldMeta {
  const id = `w${Date.now()}_${Math.floor(Math.random() * 100000)}`;
  const clean = worldName.trim();
  const meta: WorldMeta = {
    id,
    name: clean || 'New World',
    seed: seedFromText(seedText),
    creative,
    dimension: 0,
    health: 20,
    hunger: 20,
    inventory: {},
    lastPlayed: Math.floor(Date.now() / 1000),
  };
  saveWorld(meta, {}, {});
  return meta;
}

export function saveWorld(meta: WorldMeta, overworldEdits: ChunkEdits, netherEdits: ChunkEdits = {}): void {
  const list = listWorlds().filter((w) => w.id !== meta.id);
  list.unshift({ ...meta, lastPlayed: Math.floor(Date.now() / 1000) });
  writeWorldList(list);
  try {
    localStorage.setItem(editsKey(meta.id, 0), JSON.stringify(overworldEdits));
    if (Object.keys(netherEdits).length > 0 || localStorage.getItem(editsKey(meta.id, 1))) {
      localStorage.setItem(editsKey(meta.id, 1), JSON.stringify(netherEdits));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function loadWorldEdits(id: string, dim = 0): ChunkEdits {
  try {
    const raw = localStorage.getItem(editsKey(id, dim));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as ChunkEdits;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function deleteWorld(id: string): void {
  const list = listWorlds().filter((w) => w.id !== id);
  writeWorldList(list);
  try {
    localStorage.removeItem(editsKey(id, 0));
    localStorage.removeItem(editsKey(id, 1));
  } catch {
    // Ignore
  }
}
