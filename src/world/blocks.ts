// Block IDs, names, opacity, and texture strip mappings (25 tiles, 16x16 each).

export const Blocks = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  WATER: 5,
  LOG: 6,
  LEAVES: 7,
  BEDROCK: 8,
  PLANKS: 9,
  BIRCH_LOG: 10,
  BIRCH_LEAVES: 11,
  COBBLE: 12,
  GLASS: 13,
  OBSIDIAN: 14,
  PORTAL: 15,
  NETHERRACK: 16,
  SOUL_SAND: 17,
  BASALT: 18,
  GLOWSTONE: 19,
  LAVA: 20,
  CRAFTING_TABLE: 21,
} as const;

export const TILE_COUNT = 25;

export const BLOCK_NAMES: readonly string[] = [
  'Air', 'Grass', 'Dirt', 'Stone', 'Sand', 'Water', 'Log', 'Leaves',
  'Bedrock', 'Planks', 'Birch Log', 'Birch Leaves', 'Cobblestone', 'Glass',
  'Obsidian', 'Nether Portal', 'Netherrack', 'Soul Sand', 'Basalt', 'Glowstone',
  'Lava', 'Crafting Table',
];

// 1 = fully hides neighbouring block faces.
export const BLOCK_OPAQUE = new Uint8Array([
  0, 1, 1, 1, 1, 0, 1, 1,
  1, 1, 1, 1, 1, 0,
  1, 0, 1, 1, 1, 1, 0, 1,
]);

// Texture tile index per block: [top, bottom, side].
export const BLOCK_TILES = new Int32Array([
  0, 0, 0,      // AIR
  0, 2, 1,      // GRASS
  2, 2, 2,      // DIRT
  3, 3, 3,      // STONE
  4, 4, 4,      // SAND
  5, 5, 5,      // WATER
  7, 7, 6,      // LOG
  8, 8, 8,      // LEAVES
  9, 9, 9,      // BEDROCK
  10, 10, 10,   // PLANKS
  12, 12, 11,   // BIRCH_LOG
  13, 13, 13,   // BIRCH_LEAVES
  14, 14, 14,   // COBBLE
  15, 15, 15,   // GLASS
  16, 16, 16,   // OBSIDIAN
  17, 17, 17,   // PORTAL
  18, 18, 18,   // NETHERRACK
  19, 19, 19,   // SOUL_SAND
  20, 20, 20,   // BASALT
  21, 21, 21,   // GLOWSTONE
  22, 22, 22,   // LAVA
  23, 10, 24,   // CRAFTING_TABLE
]);

export function isSolidBlock(id: number): boolean {
  return id !== Blocks.AIR && id !== Blocks.WATER && id !== Blocks.LAVA && id !== Blocks.PORTAL;
}

export function isLiquidBlock(id: number): boolean {
  return id === Blocks.WATER || id === Blocks.LAVA;
}

export function dropForBlock(id: number): number {
  if (id === Blocks.STONE) return Blocks.COBBLE;
  if (id === Blocks.GRASS) return Blocks.DIRT;
  if (id === Blocks.BIRCH_LEAVES) return Blocks.LEAVES;
  if (id === Blocks.PORTAL || id === Blocks.WATER || id === Blocks.LAVA || id === Blocks.BEDROCK || id === Blocks.AIR) {
    return Blocks.AIR;
  }
  return id;
}
