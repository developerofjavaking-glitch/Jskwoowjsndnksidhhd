import React, { useEffect, useRef, useState } from 'react';
import { GameEngine, type HudSnapshot } from './core/gameEngine';
import { loadSettings, saveSettings, type GameSettings } from './core/settings';
import { createWorld, deleteWorld, listWorlds, loadWorldMeta, type WorldMeta } from './core/worldSave';
import { Inventory, RECIPES } from './core/inventory';
import { BlockIcon, Hud } from './components/Hud';

type Screen = 'title' | 'worlds' | 'create' | 'confirm' | 'settings';

const INITIAL_HUD: HudSnapshot = {
  mode: 'menu',
  loadingTitle: 'Generating world...',
  loadingSeed: 0,
  loadingProgress: 0,
  dimension: 0,
  fps: 60,
  x: 0,
  y: 0,
  z: 0,
  chunks: 0,
  health: 20,
  maxHealth: 20,
  hunger: 20,
  maxHunger: 20,
  breath: 10,
  maxBreath: 10,
  headUnderwater: false,
  fireTimer: 0,
  hurtFlash: 0,
  flying: false,
  creative: false,
  hotbarIds: [],
  counts: {},
  allCounts: {},
  selectedSlot: 0,
  nearTable: false,
  hasTable: false,
  pointerLocked: false,
  inventoryRevision: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [screen, setScreen] = useState<Screen>('title');
  const [settingsReturn, setSettingsReturn] = useState<'title' | 'pause'>('title');
  const [settings, setSettings] = useState<GameSettings>(() => loadSettings());

  const [worlds, setWorlds] = useState<WorldMeta[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [newName, setNewName] = useState('New World 1');
  const [newSeed, setNewSeed] = useState('');
  const [newCreative, setNewCreative] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new GameEngine(el, loadSettings(), {
      onHudUpdate: (snap) => setHud(snap),
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const refreshWorlds = (pickId?: string) => {
    const list = listWorlds();
    setWorlds(list);
    if (pickId && list.some((w) => w.id === pickId)) {
      setSelectedId(pickId);
    } else if (list.length > 0 && !list.some((w) => w.id === selectedId)) {
      setSelectedId(list[0].id);
    } else if (list.length === 0) {
      setSelectedId('');
    }
  };

  const openWorlds = () => {
    refreshWorlds();
    setScreen('worlds');
  };

  const openCreate = () => {
    const list = listWorlds();
    setNewName(`New World ${list.length + 1}`);
    setNewSeed('');
    setNewCreative(false);
    setScreen('create');
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const meta = createWorld(newName, newSeed, newCreative);
    setSelectedId(meta.id);
    engineRef.current?.startWorld(meta);
  };

  const handlePlaySelected = () => {
    const meta = loadWorldMeta(selectedId);
    if (!meta) return;
    engineRef.current?.startWorld(meta);
  };

  const handleDeleteConfirm = () => {
    if (selectedId) deleteWorld(selectedId);
    refreshWorlds();
    setScreen('worlds');
  };

  const updateSetting = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setSettings((prev) => {
      const next = { ...prev, [key]: value };
      saveSettings(next);
      engineRef.current?.applySettings(next);
      return next;
    });
  };

  const showMenuOverlay = hud.mode === 'menu';
  const showSettingsPage =
    (showMenuOverlay && screen === 'settings') ||
    (hud.mode === 'paused' && settingsReturn === 'pause' && screen === 'settings');

  const nearTable = hud.nearTable || hud.hasTable;
  const selectedWorldMeta = worlds.find((w) => w.id === selectedId) ?? null;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#1a130e]">
      {/* Isolated WebGL canvas container */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full" />

      {/* Title Screen */}
      {showMenuOverlay && screen === 'title' && (
        <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 px-4">
          <img
            src="/assets/logo.png"
            alt="Hyper Craft"
            className="pixelated w-[min(780px,90vw)] h-auto drop-shadow-[0_6px_0_rgba(36,23,14,0.85)]"
          />
          <p className="text-xl font-bold text-[#fdf3df] hc-text-outline mb-2">
            Build. Explore. Endless land.
          </p>
          <button
            type="button"
            onClick={openWorlds}
            className="hc-btn w-[min(360px,82vw)] h-16 text-2xl"
          >
            Play
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsReturn('title');
              setScreen('settings');
            }}
            className="hc-btn w-[min(360px,82vw)] h-16 text-2xl"
          >
            Settings
          </button>
          <div className="fixed left-4 bottom-3 text-sm font-bold text-[#fdf3df] hc-text-outline">
            Hyper Craft v2.0
          </div>
        </div>
      )}

      {/* Select World Screen */}
      {showMenuOverlay && screen === 'worlds' && (
        <div className="fixed inset-0 bg-[#0d0805]/45 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline">Select World</h2>
          <div className="hc-panel w-[min(680px,94vw)] h-[280px] p-3 overflow-y-auto flex flex-col gap-2">
            {worlds.length === 0 ? (
              <div className="flex-1 flex items-center justify-center text-xl font-bold text-[#fdf3df] hc-text-outline">
                No worlds yet. Create one!
              </div>
            ) : (
              worlds.map((w) => {
                const dateStr = new Date(w.lastPlayed * 1000).toISOString().slice(0, 10);
                const modeLabel = w.creative ? 'Creative (fly)' : 'Walk';
                const active = w.id === selectedId;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => setSelectedId(w.id)}
                    className={`hc-btn w-full min-h-[72px] px-4 py-2 text-left flex flex-col justify-center ${
                      active ? 'hc-btn-active ring-2 ring-[#a7d46f]' : ''
                    }`}
                  >
                    <span className="text-lg font-bold leading-snug">{w.name}</span>
                    <span className="text-sm font-medium opacity-90">
                      Seed {w.seed} &nbsp;|&nbsp; {modeLabel} &nbsp;|&nbsp; {dateStr}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="flex flex-wrap justify-center gap-3 w-[min(680px,94vw)]">
            <button
              type="button"
              disabled={!selectedWorldMeta}
              onClick={handlePlaySelected}
              className="hc-btn flex-1 min-w-[200px] h-14 text-xl"
            >
              Play Selected World
            </button>
            <button
              type="button"
              onClick={openCreate}
              className="hc-btn flex-1 min-w-[200px] h-14 text-xl"
            >
              Create New World
            </button>
          </div>
          <div className="flex flex-wrap justify-center gap-3 w-[min(680px,94vw)]">
            <button
              type="button"
              disabled={!selectedWorldMeta}
              onClick={() => setScreen('confirm')}
              className="hc-btn flex-1 min-w-[200px] h-14 text-xl"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setScreen('title')}
              className="hc-btn flex-1 min-w-[200px] h-14 text-xl"
            >
              Back
            </button>
          </div>
        </div>
      )}

      {/* Confirm Delete */}
      {showMenuOverlay && screen === 'confirm' && selectedWorldMeta && (
        <div className="fixed inset-0 bg-[#0d0805]/70 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline text-center">
            Delete &ldquo;{selectedWorldMeta.name}&rdquo;?
          </h2>
          <p className="text-lg font-bold text-[#fdf3df] hc-text-outline">
            This world will be lost forever.
          </p>
          <button
            type="button"
            onClick={handleDeleteConfirm}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={() => setScreen('worlds')}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Create New World */}
      {showMenuOverlay && screen === 'create' && (
        <form
          onSubmit={handleCreate}
          className="fixed inset-0 bg-[#0d0805]/55 flex flex-col items-center justify-center gap-3 px-4"
        >
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline">Create New World</h2>
          <label className="text-base font-bold text-[#fdf3df] hc-text-outline">World Name</label>
          <input
            type="text"
            value={newName}
            maxLength={32}
            onChange={(e) => setNewName(e.target.value)}
            className="hc-input w-[min(460px,88vw)] h-12 px-3 text-lg"
          />
          <label className="text-base font-bold text-[#fdf3df] hc-text-outline mt-1">
            Seed (leave empty for a random world)
          </label>
          <input
            type="text"
            value={newSeed}
            placeholder="Random"
            onChange={(e) => setNewSeed(e.target.value)}
            className="hc-input w-[min(460px,88vw)] h-12 px-3 text-lg"
          />
          <button
            type="button"
            onClick={() => setNewCreative((v) => !v)}
            className={`hc-btn w-[min(460px,88vw)] h-14 text-xl mt-1 ${newCreative ? 'hc-btn-active' : ''}`}
          >
            {newCreative ? 'Game Mode: Creative (fly)' : 'Game Mode: Walk'}
          </button>
          <div className="flex gap-3 w-[min(460px,88vw)] mt-1">
            <button type="submit" className="hc-btn flex-1 h-14 text-xl">
              Create
            </button>
            <button
              type="button"
              onClick={() => setScreen('worlds')}
              className="hc-btn flex-1 h-14 text-xl"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Settings Page */}
      {showSettingsPage && (
        <div className="fixed inset-0 bg-[#0d0805]/55 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline">Settings</h2>

          <div className="w-[min(460px,88vw)] flex flex-col gap-1 items-center">
            <span className="text-lg font-bold text-[#fdf3df] hc-text-outline">
              Render distance: {settings.renderDistance} chunks
            </span>
            <input
              type="range"
              min={2}
              max={8}
              step={1}
              value={settings.renderDistance}
              onChange={(e) => updateSetting('renderDistance', Number(e.target.value))}
              className="w-full accent-[#6fa548]"
            />
          </div>

          <div className="w-[min(460px,88vw)] flex flex-col gap-1 items-center">
            <span className="text-lg font-bold text-[#fdf3df] hc-text-outline">
              Look sensitivity: {settings.sensitivity.toFixed(1)}
            </span>
            <input
              type="range"
              min={0.3}
              max={2.5}
              step={0.1}
              value={settings.sensitivity}
              onChange={(e) => updateSetting('sensitivity', Number(e.target.value))}
              className="w-full accent-[#6fa548]"
            />
          </div>

          <button
            type="button"
            onClick={() => updateSetting('autoJump', !settings.autoJump)}
            className={`hc-btn w-[min(460px,88vw)] h-14 text-xl ${settings.autoJump ? 'hc-btn-active' : ''}`}
          >
            Auto jump: {settings.autoJump ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => updateSetting('showFps', !settings.showFps)}
            className={`hc-btn w-[min(460px,88vw)] h-14 text-xl ${settings.showFps ? 'hc-btn-active' : ''}`}
          >
            Show FPS: {settings.showFps ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => {
              setScreen('title');
              setSettingsReturn('title');
            }}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Done
          </button>
        </div>
      )}

      {/* Loading World Overlay */}
      {hud.mode === 'loading' && (
        <div className="fixed inset-0 bg-[#0d0805]/95 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline">{hud.loadingTitle}</h2>
          <p className="text-lg font-bold text-[#fdf3df] hc-text-outline">
            Seed: {hud.loadingSeed}
          </p>
          <div className="w-[min(460px,86vw)] h-8 bg-[#1f1813] border-3 border-[#3b2617] rounded overflow-hidden">
            <div
              className="h-full bg-[#6fa548] border-r-2 border-[#3f6628] transition-all duration-100"
              style={{ width: `${Math.min(100, Math.round(hud.loadingProgress * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Active HUD */}
      {hud.mode === 'playing' && (
        <Hud hud={hud} showFps={settings.showFps} engineRef={engineRef} />
      )}

      {/* Crafting Overlay */}
      {hud.mode === 'crafting' && (
        <div className="fixed inset-0 bg-[#0d0805]/65 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-3xl font-bold text-[#fdf3df] hc-text-outline text-center">
            Crafting {nearTable ? '(Table Ready)' : '(Need Table for Tools)'}
          </h2>
          <div className="hc-panel w-[min(660px,94vw)] max-h-[340px] p-3 overflow-y-auto flex flex-col gap-2">
            {RECIPES.map((r) => {
              const costEntries = Object.entries(r.cost);
              const canCraft =
                (!r.table || nearTable) &&
                (hud.creative ||
                  costEntries.every(([idStr, qty]) => {
                    const id = Number(idStr);
                    return (hud.allCounts[id] ?? 0) >= qty;
                  }));
              const costText = costEntries
                .map(([idStr, qty]) => `${qty}x ${Inventory.getItemName(Number(idStr))}`)
                .join(', ');
              const tag = r.table && !nearTable ? ' [Table]' : '';
              return (
                <button
                  key={r.name}
                  type="button"
                  disabled={!canCraft}
                  onClick={() => engineRef.current?.craft(r)}
                  className="hc-btn w-full min-h-[54px] px-4 flex items-center gap-3 text-left text-base"
                >
                  <BlockIcon itemId={r.out} size={28} />
                  <span>
                    {r.name}{tag} — Need: {costText}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => engineRef.current?.resume()}
            className="hc-btn w-[min(280px,80vw)] h-14 text-xl"
          >
            Close
          </button>
        </div>
      )}

      {/* Pause Menu */}
      {hud.mode === 'paused' && !showSettingsPage && (
        <div className="fixed inset-0 bg-[#0d0805]/55 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-4xl font-bold text-[#fdf3df] hc-text-outline">Game Paused</h2>
          <button
            type="button"
            onClick={() => engineRef.current?.resume()}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Back to Game
          </button>
          <button
            type="button"
            onClick={() => {
              setSettingsReturn('pause');
              setScreen('settings');
            }}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Settings
          </button>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.quitToTitle();
              setScreen('title');
            }}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Save and Quit to Title
          </button>
        </div>
      )}

      {/* Death Screen */}
      {hud.mode === 'dead' && (
        <div className="fixed inset-0 bg-[#0d0805]/75 flex flex-col items-center justify-center gap-4 px-4">
          <h2 className="text-5xl font-bold text-[#ff4444] hc-text-outline">YOU DIED!</h2>
          <button
            type="button"
            onClick={() => engineRef.current?.respawn()}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Respawn
          </button>
          <button
            type="button"
            onClick={() => {
              engineRef.current?.quitToTitle();
              setScreen('title');
            }}
            className="hc-btn w-[min(360px,82vw)] h-14 text-xl"
          >
            Quit to Title
          </button>
        </div>
      )}
    </div>
  );
}
