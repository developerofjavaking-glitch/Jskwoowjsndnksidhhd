import { Blocks, BLOCK_NAMES } from '../world/blocks';

export const Items = {
  STICK: 100,
  MUTTON: 101,
  BEEF: 102,
  PORKCHOP: 103,
  CHICKEN_MEAT: 104,
  RAW_FISH: 105,
  WOOD_SWORD: 200,
  WOOD_AXE: 201,
  WOOD_PICKAXE: 202,
  STONE_SWORD: 203,
  STONE_AXE: 204,
  STONE_PICKAXE: 205,
} as const;

export const ITEM_NAMES: Record<number, string> = {
  [Items.STICK]: 'Stick',
  [Items.MUTTON]: 'Mutton',
  [Items.BEEF]: 'Beef',
  [Items.PORKCHOP]: 'Porkchop',
  [Items.CHICKEN_MEAT]: 'Chicken',
  [Items.RAW_FISH]: 'Fish',
  [Items.WOOD_SWORD]: 'Wood Sword',
  [Items.WOOD_AXE]: 'Wood Axe',
  [Items.WOOD_PICKAXE]: 'Wood Pickaxe',
  [Items.STONE_SWORD]: 'Stone Sword',
  [Items.STONE_AXE]: 'Stone Axe',
  [Items.STONE_PICKAXE]: 'Stone Pickaxe',
};

export const ITEM_COLORS: Record<number, string> = {
  [Items.STICK]: '#8c6239',
  [Items.MUTTON]: '#e07b7b',
  [Items.BEEF]: '#b84444',
  [Items.PORKCHOP]: '#f09aa4',
  [Items.CHICKEN_MEAT]: '#f2cfa8',
  [Items.RAW_FISH]: '#5fb3c7',
  [Items.WOOD_SWORD]: '#b58246',
  [Items.WOOD_AXE]: '#a6743d',
  [Items.WOOD_PICKAXE]: '#996935',
  [Items.STONE_SWORD]: '#b8bfc7',
  [Items.STONE_AXE]: '#9aa1a8',
  [Items.STONE_PICKAXE]: '#8c939a',
};

export const FOOD_RESTORE: Record<number, number> = {
  [Items.MUTTON]: 5,
  [Items.BEEF]: 6,
  [Items.PORKCHOP]: 6,
  [Items.CHICKEN_MEAT]: 4,
  [Items.RAW_FISH]: 4,
};

export const TOOL_DAMAGE: Record<number, number> = {
  [Items.WOOD_SWORD]: 6,
  [Items.STONE_SWORD]: 9,
  [Items.WOOD_AXE]: 4,
  [Items.STONE_AXE]: 6,
  [Items.WOOD_PICKAXE]: 3,
  [Items.STONE_PICKAXE]: 4,
};

export interface Recipe {
  name: string;
  out: number;
  qty: number;
  table: boolean;
  cost: Record<number, number>;
}

export const RECIPES: readonly Recipe[] = [
  { name: 'Planks x4 (from Log)', out: Blocks.PLANKS, qty: 4, table: false, cost: { [Blocks.LOG]: 1 } },
  { name: 'Planks x4 (from Birch)', out: Blocks.PLANKS, qty: 4, table: false, cost: { [Blocks.BIRCH_LOG]: 1 } },
  { name: 'Sticks x4', out: Items.STICK, qty: 4, table: false, cost: { [Blocks.PLANKS]: 2 } },
  { name: 'Crafting Table', out: Blocks.CRAFTING_TABLE, qty: 1, table: false, cost: { [Blocks.PLANKS]: 4 } },
  { name: 'Wood Sword', out: Items.WOOD_SWORD, qty: 1, table: true, cost: { [Blocks.PLANKS]: 2, [Items.STICK]: 1 } },
  { name: 'Wood Axe', out: Items.WOOD_AXE, qty: 1, table: true, cost: { [Blocks.PLANKS]: 3, [Items.STICK]: 2 } },
  { name: 'Wood Pickaxe', out: Items.WOOD_PICKAXE, qty: 1, table: true, cost: { [Blocks.PLANKS]: 3, [Items.STICK]: 2 } },
  { name: 'Stone Sword', out: Items.STONE_SWORD, qty: 1, table: true, cost: { [Blocks.COBBLE]: 2, [Items.STICK]: 1 } },
  { name: 'Stone Axe', out: Items.STONE_AXE, qty: 1, table: true, cost: { [Blocks.COBBLE]: 3, [Items.STICK]: 2 } },
  { name: 'Stone Pickaxe', out: Items.STONE_PICKAXE, qty: 1, table: true, cost: { [Blocks.COBBLE]: 3, [Items.STICK]: 2 } },
];

export class Inventory {
  items: Record<number, number> = {};
  creative: boolean;
  onChange?: () => void;

  constructor(isCreative = false) {
    this.creative = isCreative;
  }

  addItem(itemId: number, qty = 1): void {
    if (itemId <= 0 || qty <= 0) return;
    this.items[itemId] = (this.items[itemId] ?? 0) + qty;
    this.onChange?.();
  }

  countOf(itemId: number): number {
    return this.items[itemId] ?? 0;
  }

  consume(itemId: number, qty = 1): boolean {
    if (this.creative) return true;
    const cur = this.countOf(itemId);
    if (cur < qty) return false;
    const next = cur - qty;
    if (next <= 0) {
      delete this.items[itemId];
    } else {
      this.items[itemId] = next;
    }
    this.onChange?.();
    return true;
  }

  hasCraftingTable(): boolean {
    return this.creative || this.countOf(Blocks.CRAFTING_TABLE) > 0;
  }

  canCraft(recipe: Recipe, nearTable = false): boolean {
    if (recipe.table && !(nearTable || this.hasCraftingTable())) return false;
    if (this.creative) return true;
    for (const [reqStr, needed] of Object.entries(recipe.cost)) {
      if (this.countOf(Number(reqStr)) < needed) return false;
    }
    return true;
  }

  craft(recipe: Recipe, nearTable = false): boolean {
    if (!this.canCraft(recipe, nearTable)) return false;
    if (!this.creative) {
      for (const [reqStr, needed] of Object.entries(recipe.cost)) {
        this.consume(Number(reqStr), needed);
      }
    }
    this.addItem(recipe.out, recipe.qty);
    return true;
  }

  getHotbarIds(): number[] {
    if (this.creative) {
      return [
        Blocks.GRASS, Blocks.DIRT, Blocks.STONE, Blocks.SAND, Blocks.LOG,
        Blocks.PLANKS, Blocks.LEAVES, Blocks.COBBLE, Blocks.GLASS,
      ];
    }
    return Object.keys(this.items)
      .map(Number)
      .filter((id) => (this.items[id] ?? 0) > 0)
      .sort((a, b) => a - b)
      .slice(0, 9);
  }

  toSaveDict(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(this.items)) {
      if (v > 0) out[k] = v;
    }
    return out;
  }

  loadSaveDict(d: Record<string, number> | undefined): void {
    this.items = {};
    if (!d) return;
    for (const [k, v] of Object.entries(d)) {
      const id = Number(k);
      const qty = Math.trunc(Number(v));
      if (id > 0 && qty > 0) this.items[id] = qty;
    }
  }

  static isBlock(itemId: number): boolean {
    return itemId > 0 && itemId < 100;
  }

  static isFood(itemId: number): boolean {
    return itemId in FOOD_RESTORE;
  }

  static isTool(itemId: number): boolean {
    return itemId in TOOL_DAMAGE;
  }

  static getDamageFor(itemId: number): number {
    return TOOL_DAMAGE[itemId] ?? 2;
  }

  static getFoodValue(itemId: number): number {
    return FOOD_RESTORE[itemId] ?? 0;
  }

  static getItemName(itemId: number): string {
    if (itemId >= 0 && itemId < BLOCK_NAMES.length) return BLOCK_NAMES[itemId];
    return ITEM_NAMES[itemId] ?? 'Item';
  }

  static getItemColor(itemId: number): string {
    return ITEM_COLORS[itemId] ?? '#888888';
  }
}

export const CREATIVE_HOTBAR: number[] = [
  Blocks.GRASS, Blocks.DIRT, Blocks.STONE, Blocks.SAND, Blocks.LOG,
  Blocks.PLANKS, Blocks.LEAVES, Blocks.COBBLE, Blocks.GLASS,
  Blocks.CRAFTING_TABLE, Blocks.OBSIDIAN, Blocks.GLOWSTONE, Items.WOOD_SWORD, Items.STONE_PICKAXE,
];
