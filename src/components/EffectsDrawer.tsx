import { useRef, useState, type ChangeEvent } from 'react';
import {
  AR_OVERLAY_PRESETS,
  BACKGROUND_PRESETS,
  INSTAGRAM_FILTERS,
  type ArOverlayId,
  type BackgroundId,
  type FilterId,
  type VideoEffectsSettings,
} from '../utils/filters';
import { ImagePlus, RotateCcw, Sparkles, Sun, Wand2 } from 'lucide-react';

type EffectsTab = 'filters' | 'backgrounds' | 'touchup';

interface EffectsDrawerProps {
  effects: VideoEffectsSettings;
  onChange: (updater: (prev: VideoEffectsSettings) => VideoEffectsSettings) => void;
  compact?: boolean;
}

export function EffectsDrawer({ effects, onChange, compact = false }: EffectsDrawerProps) {
  const [activeTab, setActiveTab] = useState<EffectsTab>('filters');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectFilter = (filterId: FilterId) => {
    onChange((prev) => ({ ...prev, filterId }));
  };

  const selectBackground = (backgroundId: BackgroundId) => {
    if (backgroundId === 'custom' && !effects.customBgDataUrl) {
      fileInputRef.current?.click();
      return;
    }
    onChange((prev) => ({ ...prev, backgroundId }));
  };

  const selectArOverlay = (arOverlayId: ArOverlayId) => {
    onChange((prev) => ({ ...prev, arOverlayId }));
  };

  const handleUploadBackground = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : null;
      if (result) {
        onChange((prev) => ({
          ...prev,
          backgroundId: 'custom',
          customBgDataUrl: result,
        }));
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const resetEffects = () => {
    onChange((prev) => ({
      ...prev,
      filterId: 'normal',
      backgroundId: 'none',
      arOverlayId: 'none',
      beautyLevel: 0,
      ringLightLevel: 0,
      customBgDataUrl: null,
    }));
  };

  const hasActiveEffect =
    effects.filterId !== 'normal' ||
    effects.backgroundId !== 'none' ||
    effects.arOverlayId !== 'none' ||
    effects.beautyLevel > 0 ||
    effects.ringLightLevel !== 0;

  return (
    <div
      className={`w-full text-slate-900 ${
        compact
          ? 'rounded-2xl bg-white/92 p-3 shadow-lg backdrop-blur-xl'
          : 'pt-1'
      }`}
    >
      {/* Top Category Tabs + Reset */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Video effects categories"
          className="no-scrollbar flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-100 p-1 sm:gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'filters'}
            onClick={() => setActiveTab('filters')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
              activeTab === 'filters'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Filters
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'backgrounds'}
            onClick={() => setActiveTab('backgrounds')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
              activeTab === 'backgrounds'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Backgrounds
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'touchup'}
            onClick={() => setActiveTab('touchup')}
            className={`min-h-[36px] shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
              activeTab === 'touchup'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Touch-up & AR
          </button>
        </div>

        {hasActiveEffect && (
          <button
            type="button"
            onClick={resetEffects}
            aria-label="Reset all filters and effects"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:px-2.5"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Reset</span>
          </button>
        )}
      </div>

      {/* Filters Carousel */}
      {activeTab === 'filters' && (
        <div className="relative flex items-center gap-1">
          <div
            id="filters-scroll-track"
            className="no-scrollbar flex flex-1 items-center gap-3 overflow-x-auto scroll-smooth pb-1 pr-2"
          >
            {INSTAGRAM_FILTERS.map((f) => {
              const active = effects.filterId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectFilter(f.id)}
                  className="group flex shrink-0 flex-col items-center gap-1.5 focus:outline-none"
                >
                  <span
                    className={`flex h-12 w-12 items-center justify-center rounded-full p-[2px] transition-transform duration-150 group-active:scale-95 ${
                      active ? 'wc-ring-gradient scale-105' : 'bg-slate-200 group-hover:bg-slate-300'
                    }`}
                  >
                    <span
                      className="h-full w-full rounded-full border border-white/80"
                      style={{
                        background: `linear-gradient(135deg, ${f.swatchColors[0]}, ${f.swatchColors[1]})`,
                      }}
                    />
                  </span>
                  <span
                    className={`whitespace-nowrap text-[11px] font-medium ${
                      active ? 'text-slate-900 font-semibold' : 'text-slate-500 group-hover:text-slate-800'
                    }`}
                  >
                    {f.name}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Scroll more filters"
            onClick={() => {
              document.getElementById('filters-scroll-track')?.scrollBy({ left: 220, behavior: 'smooth' });
            }}
            className="hidden h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:flex"
          >
            ›
          </button>
        </div>
      )}

      {/* Backgrounds Carousel */}
      {activeTab === 'backgrounds' && (
        <div className="space-y-2.5">
          <div className="no-scrollbar flex items-center gap-3 overflow-x-auto pb-1">
            {BACKGROUND_PRESETS.map((bg) => {
              const active = effects.backgroundId === bg.id;
              return (
                <button
                  key={bg.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectBackground(bg.id)}
                  className="group flex shrink-0 flex-col items-center gap-1.5 focus:outline-none"
                >
                  <span
                    className={`flex h-12 w-12 items-center justify-center rounded-2xl p-[2px] transition-transform duration-150 group-active:scale-95 ${
                      active ? 'wc-ring-gradient scale-105' : 'bg-slate-200 group-hover:bg-slate-300'
                    }`}
                  >
                    <span
                      className="flex h-full w-full items-center justify-center rounded-[13px] border border-white/80 text-xs font-semibold text-white"
                      style={{
                        background:
                          bg.id === 'custom' && effects.customBgDataUrl
                            ? `url(${effects.customBgDataUrl}) center/cover`
                            : bg.swatchBg,
                      }}
                    >
                      {bg.id === 'custom' && !effects.customBgDataUrl && (
                        <ImagePlus className="h-4 w-4 text-white" />
                      )}
                      {bg.mode === 'blur' && (
                        <span className="text-[10px] tracking-tight text-white">
                          {bg.id === 'soft-blur' ? 'Soft' : 'Deep'}
                        </span>
                      )}
                    </span>
                  </span>
                  <span
                    className={`whitespace-nowrap text-[11px] font-medium ${
                      active ? 'text-slate-900 font-semibold' : 'text-slate-500 group-hover:text-slate-800'
                    }`}
                  >
                    {bg.name}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
            <span>Custom photos stay in browser memory only during this call.</span>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="whitespace-nowrap font-semibold text-[#0095F6] hover:text-[#0077c7]"
            >
              Upload photo
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadBackground}
            aria-label="Upload virtual background image"
            className="hidden"
          />
        </div>
      )}

      {/* Touch-up, Ring Light & AR Overlays */}
      {activeTab === 'touchup' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 px-1 py-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <Sparkles className="h-3.5 w-3.5 text-pink-500" />
                  <span>Touch-up Glow</span>
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {effects.beautyLevel}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={effects.beautyLevel}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    beautyLevel: Number(e.target.value),
                  }))
                }
                aria-label="Touch-up glow intensity"
                className="h-1.5 w-full cursor-pointer accent-[#0095F6]"
              />
            </label>

            <label className="flex flex-col gap-1.5 px-1 py-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span>Ring Light</span>
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {effects.ringLightLevel > 0 ? `+${effects.ringLightLevel}` : effects.ringLightLevel}%
                </span>
              </div>
              <input
                type="range"
                min={-30}
                max={40}
                value={effects.ringLightLevel}
                onChange={(e) =>
                  onChange((prev) => ({
                    ...prev,
                    ringLightLevel: Number(e.target.value),
                  }))
                }
                aria-label="Ring light brightness adjustment"
                className="h-1.5 w-full cursor-pointer accent-[#0095F6]"
              />
            </label>
          </div>

          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            {AR_OVERLAY_PRESETS.map((ar) => {
              const active = effects.arOverlayId === ar.id;
              return (
                <button
                  key={ar.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectArOverlay(ar.id)}
                  className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#0095F6] bg-[#0095F6]/10 text-[#0077c7]'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Wand2 className="h-3.5 w-3.5" />
                  <span>{ar.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
