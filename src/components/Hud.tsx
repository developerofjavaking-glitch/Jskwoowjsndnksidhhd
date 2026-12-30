import React, { useEffect, useRef, useState } from 'react';
import { BLOCK_TILES, TILE_COUNT } from '../world/blocks';
import { Inventory } from '../core/inventory';
import type { GameEngine, HudSnapshot } from '../core/gameEngine';

interface HudProps {
  hud: HudSnapshot;
  showFps: boolean;
  engineRef: React.MutableRefObject<GameEngine | null>;
}

const STICK_RADIUS = 56;

export function BlockIcon({ itemId, size = 34 }: { itemId: number; size?: number }) {
  if (Inventory.isBlock(itemId)) {
    const tileIdx = BLOCK_TILES[itemId * 3 + 2] ?? 0;
    const posPct = (tileIdx / (TILE_COUNT - 1)) * 100;
    return (
      <div
        className="pixelated shrink-0"
        style={{
          width: size,
          height: size,
          backgroundImage: 'url(/assets/tiles.png)',
          backgroundSize: `${TILE_COUNT * 100}% 100%`,
          backgroundPosition: `${posPct}% 0%`,
          backgroundRepeat: 'no-repeat',
        }}
      />
    );
  }
  const color = Inventory.getItemColor(itemId);
  const tag = Inventory.getItemName(itemId).slice(0, 3).toUpperCase();
  return (
    <div
      className="flex items-center justify-center rounded-sm text-[10px] font-bold text-white shadow-inner"
      style={{ width: size, height: size, backgroundColor: color }}
    >
      {tag}
    </div>
  );
}

export const Hud: React.FC<HudProps> = ({ hud, showFps, engineRef }) => {
  const [nameToast, setNameToast] = useState<string>('');
  const lastSlotRef = useRef(hud.selectedSlot);
  const toastTimerRef = useRef(0);
  const [stickOffset, setStickOffset] = useState<[number, number]>([0, 0]);
  const stickIdRef = useRef<number | null>(null);
  const stickOriginRef = useRef<[number, number]>([0, 0]);
  const lookIdRef = useRef<number | null>(null);
  const lookLastRef = useRef<[number, number]>([0, 0]);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  useEffect(() => {
    setIsTouchDevice('ontouchstart' in window || navigator.maxTouchPoints > 0);
  }, []);

  useEffect(() => {
    if (hud.selectedSlot !== lastSlotRef.current && hud.hotbarIds.length > 0) {
      lastSlotRef.current = hud.selectedSlot;
      const id = hud.hotbarIds[hud.selectedSlot];
      if (id) {
        setNameToast(Inventory.getItemName(id));
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = window.setTimeout(() => setNameToast(''), 1600);
      }
    }
    return () => window.clearTimeout(toastTimerRef.current);
  }, [hud.selectedSlot, hud.hotbarIds]);

  const currentItemId = hud.hotbarIds[hud.selectedSlot] ?? 0;
  const isFoodSelected = Inventory.isFood(currentItemId);

  const onStickStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    if (!t) return;
    stickIdRef.current = t.identifier;
    stickOriginRef.current = [t.clientX, t.clientY];
    setStickOffset([0, 0]);
  };

  const onStickMove = (e: React.TouchEvent) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === stickIdRef.current) {
        let dx = (t.clientX - stickOriginRef.current[0]) / STICK_RADIUS;
        let dy = (t.clientY - stickOriginRef.current[1]) / STICK_RADIUS;
        const len = Math.hypot(dx, dy);
        if (len > 1) {
          dx /= len;
          dy /= len;
        }
        setStickOffset([dx * STICK_RADIUS, dy * STICK_RADIUS]);
        engineRef.current?.setTouchStick(len > 0.12 ? dx : 0, len > 0.12 ? dy : 0);
      }
    }
  };

  const onStickEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === stickIdRef.current) {
        stickIdRef.current = null;
        setStickOffset([0, 0]);
        engineRef.current?.setTouchStick(0, 0);
      }
    }
  };

  const onLookStart = (e: React.TouchEvent) => {
    if (lookIdRef.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    lookIdRef.current = t.identifier;
    lookLastRef.current = [t.clientX, t.clientY];
  };

  const onLookMove = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === lookIdRef.current) {
        const dx = t.clientX - lookLastRef.current[0];
        const dy = t.clientY - lookLastRef.current[1];
        lookLastRef.current = [t.clientX, t.clientY];
        engineRef.current?.addTouchLook(dx, dy);
      }
    }
  };

  const onLookEnd = (e: React.TouchEvent) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === lookIdRef.current) {
        lookIdRef.current = null;
      }
    }
  };

  const dimName = hud.dimension === 1 ? 'Nether' : 'Overworld';

  return (
    <div
      className="fixed inset-0 pointer-events-none select-none overflow-hidden"
      onTouchStart={onLookStart}
      onTouchMove={onLookMove}
      onTouchEnd={onLookEnd}
      onTouchCancel={onLookEnd}
    >
      {/* Status screen tints */}
      {hud.headUnderwater && (
        <div className="absolute inset-0 bg-[#0d47a6]/38" />
      )}
      {hud.fireTimer > 0 && (
        <div className="absolute inset-0 bg-[#ff610d]/25" />
      )}
      {hud.hurtFlash > 0 && (
        <div
          className="absolute inset-0 bg-[#e61414]"
          style={{ opacity: Math.min(0.45, hud.hurtFlash) }}
        />
      )}

      {/* Crosshair */}
      <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none">
        <div className="w-6 h-[2px] bg-white/85 absolute -left-3 top-0" />
        <div className="h-6 w-[2px] bg-white/85 absolute left-0 -top-3" />
      </div>

      {/* Top-left coords / FPS */}
      {showFps && (
        <div className="absolute left-3 top-2.5 text-sm leading-tight font-bold text-[#fdf3df] hc-text-outline whitespace-pre">
          {`FPS ${hud.fps} | ${dimName}\nXYZ ${hud.x} ${hud.y} ${hud.z}\nChunks ${hud.chunks}`}
        </div>
      )}

      {/* Top-right action buttons */}
      <div className="absolute right-3 top-3 flex gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={() => engineRef.current?.openCrafting()}
          className="hc-round-btn px-3 h-11 text-xs"
        >
          CRAFT
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.actionToggleFly()}
          className={`hc-round-btn px-3 h-11 text-xs ${hud.flying ? 'hc-round-btn-active' : ''}`}
        >
          FLY
        </button>
        <button
          type="button"
          onClick={() => engineRef.current?.pause()}
          className="hc-round-btn w-11 h-11 text-xs"
        >
          II
        </button>
      </div>

      {/* Desktop controls hint when mouse is not captured */}
      {!isTouchDevice && !hud.pointerLocked && (
        <div className="absolute left-1/2 top-4 -translate-x-1/2 px-3 py-1 rounded bg-black/55 border border-[#8a5f3c] text-xs font-semibold text-[#fdf3df]">
          Click the world to look around · WASD move · Space jump · L-Click break/hit · R-Click place/eat · C craft · F fly · Esc pause
        </div>
      )}

      {/* Touch Controls (shown on touch devices) */}
      {isTouchDevice && (
        <>
          <div
            className="absolute left-5 bottom-24 w-28 h-28 rounded-full bg-black/25 border-2 border-white/50 pointer-events-auto touch-none flex items-center justify-center"
            onTouchStart={onStickStart}
            onTouchMove={onStickMove}
            onTouchEnd={onStickEnd}
            onTouchCancel={onStickEnd}
          >
            <div
              className="w-12 h-12 rounded-full bg-white/60"
              style={{ transform: `translate(${stickOffset[0]}px, ${stickOffset[1]}px)` }}
            />
          </div>

          <div className="absolute right-4 bottom-24 flex flex-col items-end gap-2.5 pointer-events-auto">
            {isFoodSelected && (
              <button
                type="button"
                onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.actionEat(); }}
                className="hc-round-btn hc-round-btn-eat w-14 h-14 text-xs"
              >
                EAT
              </button>
            )}
            <div className="flex gap-2.5 items-center">
              {hud.flying && (
                <button
                  type="button"
                  onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.setTouchDown(true); }}
                  onTouchEnd={(e) => { e.stopPropagation(); engineRef.current?.setTouchDown(false); }}
                  className="hc-round-btn w-14 h-14 text-[11px]"
                >
                  DOWN
                </button>
              )}
              <button
                type="button"
                onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.actionPlace(); }}
                className="hc-round-btn w-15 h-15 text-[11px]"
              >
                PLACE
              </button>
            </div>
            <div className="flex gap-2.5 items-center">
              <button
                type="button"
                onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.actionBreak(); }}
                className="hc-round-btn w-15 h-15 text-[11px]"
              >
                HIT/DIG
              </button>
              <button
                type="button"
                onTouchStart={(e) => { e.stopPropagation(); engineRef.current?.setTouchJump(true); }}
                onTouchEnd={(e) => { e.stopPropagation(); engineRef.current?.setTouchJump(false); }}
                className="hc-round-btn w-16 h-16 text-xs"
              >
                JUMP
              </button>
            </div>
          </div>
        </>
      )}

      {/* Survival Bars + Hotbar */}
      <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1.5">
        {nameToast && (
          <div className="text-sm font-bold text-[#fdf3df] hc-text-outline">
            {nameToast}
          </div>
        )}

        {!hud.creative && (
          <div className="w-[468px] max-w-[96vw] flex flex-col gap-1">
            {(hud.headUnderwater || hud.breath < hud.maxBreath) && (
              <div className="flex gap-1 px-0.5">
                {Array.from({ length: hud.maxBreath }, (_, i) => (
                  <div
                    key={i}
                    className={`w-3.5 h-3.5 rounded-full border ${
                      i < hud.breath
                        ? 'bg-[#47c7ff] border-[#e6faff]'
                        : 'bg-transparent border-[#99cce6]/50'
                    }`}
                  />
                ))}
              </div>
            )}
            <div className="flex justify-between items-center px-0.5">
              {/* Hearts */}
              <div className="flex gap-1">
                {Array.from({ length: 10 }, (_, i) => {
                  const hp = hud.health - i * 2;
                  return (
                    <div key={i} className="w-4 h-3.5 bg-[#1f0d0d]/80 border border-black/60 p-[2px]">
                      {hp >= 2 && <div className="w-full h-full bg-[#eb292e]" />}
                      {hp === 1 && <div className="w-1/2 h-full bg-[#eb292e]" />}
                    </div>
                  );
                })}
              </div>
              {/* Hunger */}
              <div className="flex gap-1">
                {Array.from({ length: 10 }, (_, i) => {
                  const hg = hud.hunger - (9 - i) * 2;
                  return (
                    <div key={i} className="w-4 h-3.5 bg-[#1f140d]/80 border border-black/60 p-[2px]">
                      {hg >= 2 && <div className="w-full h-full bg-[#db852e]" />}
                      {hg === 1 && <div className="w-1/2 h-full bg-[#db852e]" />}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 9-slot Hotbar */}
        <div className="flex bg-[#1f1712]/80 border-2 border-[#3b2617] p-1 gap-0.5 pointer-events-auto">
          {Array.from({ length: 9 }, (_, i) => {
            const itemId = hud.hotbarIds[i];
            const selected = i === hud.selectedSlot && hud.hotbarIds.length > 0;
            const count = itemId ? (hud.counts[itemId] ?? 0) : 0;
            return (
              <button
                key={i}
                type="button"
                onClick={() => engineRef.current?.selectSlot(i)}
                className={`relative w-12 h-12 max-sm:w-9 max-sm:h-9 flex items-center justify-center bg-white/10 ${
                  selected ? 'ring-3 ring-[#ffd159] z-10' : ''
                }`}
              >
                {itemId !== undefined && <BlockIcon itemId={itemId} size={30} />}
                {!hud.creative && itemId !== undefined && count > 1 && (
                  <span className="absolute right-0.5 bottom-0 text-[11px] font-bold text-white hc-text-outline leading-none">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
