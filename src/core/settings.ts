export interface GameSettings {
  renderDistance: number;
  sensitivity: number;
  autoJump: boolean;
  showFps: boolean;
}

const KEY = 'hypercraft_settings_v2';

const DEFAULT_SETTINGS: GameSettings = {
  renderDistance: 4,
  sensitivity: 1.0,
  autoJump: true,
  showFps: true,
};

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      renderDistance: Math.max(2, Math.min(8, Math.round(parsed.renderDistance ?? 4))),
      sensitivity: Math.max(0.3, Math.min(2.5, Number(parsed.sensitivity ?? 1.0))),
      autoJump: parsed.autoJump ?? true,
      showFps: parsed.showFps ?? true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Ignore storage quota errors
  }
}
