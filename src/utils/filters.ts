export type FilterId =
  | 'normal'
  | 'clarendon'
  | 'juno'
  | 'lark'
  | 'gingham'
  | 'valencia'
  | 'moon'
  | 'nashville'
  | 'lofi'
  | 'aden'
  | 'tokyo'
  | 'cinema';

export interface InstagramFilter {
  id: FilterId;
  name: string;
  swatchColors: [string, string];
  cssFilter: string;
  tintColor: string | null;
  tintOpacity: number;
  tintBlend: GlobalCompositeOperation;
  vignetteOpacity: number;
}

export const INSTAGRAM_FILTERS: InstagramFilter[] = [
  {
    id: 'normal',
    name: 'Normal',
    swatchColors: ['#3f3f46', '#18181b'],
    cssFilter: 'none',
    tintColor: null,
    tintOpacity: 0,
    tintBlend: 'source-over',
    vignetteOpacity: 0,
  },
  {
    id: 'clarendon',
    name: 'Clarendon',
    swatchColors: ['#38bdf8', '#0284c7'],
    cssFilter: 'contrast(1.2) saturate(1.32) brightness(1.04)',
    tintColor: '#7dd3fc',
    tintOpacity: 0.12,
    tintBlend: 'overlay',
    vignetteOpacity: 0.12,
  },
  {
    id: 'juno',
    name: 'Juno',
    swatchColors: ['#fb923c', '#e11d48'],
    cssFilter: 'contrast(1.16) saturate(1.42) sepia(0.08)',
    tintColor: '#fdba74',
    tintOpacity: 0.14,
    tintBlend: 'soft-light',
    vignetteOpacity: 0.15,
  },
  {
    id: 'lark',
    name: 'Lark',
    swatchColors: ['#fef08a', '#34d399'],
    cssFilter: 'contrast(0.92) brightness(1.12) saturate(1.12)',
    tintColor: '#bae6fd',
    tintOpacity: 0.14,
    tintBlend: 'screen',
    vignetteOpacity: 0,
  },
  {
    id: 'gingham',
    name: 'Gingham',
    swatchColors: ['#e7e5e4', '#a8a29e'],
    cssFilter: 'brightness(1.06) hue-rotate(-8deg) saturate(0.84) contrast(0.94)',
    tintColor: '#f5ebe0',
    tintOpacity: 0.18,
    tintBlend: 'soft-light',
    vignetteOpacity: 0.1,
  },
  {
    id: 'valencia',
    name: 'Valencia',
    swatchColors: ['#f59e0b', '#b45309'],
    cssFilter: 'contrast(1.08) brightness(1.08) sepia(0.14)',
    tintColor: '#fbbf24',
    tintOpacity: 0.16,
    tintBlend: 'soft-light',
    vignetteOpacity: 0.14,
  },
  {
    id: 'moon',
    name: 'Moon',
    swatchColors: ['#e4e4e7', '#27272a'],
    cssFilter: 'grayscale(1) contrast(1.22) brightness(1.08)',
    tintColor: null,
    tintOpacity: 0,
    tintBlend: 'source-over',
    vignetteOpacity: 0.22,
  },
  {
    id: 'nashville',
    name: 'Nashville',
    swatchColors: ['#f472b6', '#fbbf24'],
    cssFilter: 'sepia(0.22) contrast(1.14) brightness(1.06) saturate(1.2)',
    tintColor: '#f9a8d4',
    tintOpacity: 0.16,
    tintBlend: 'screen',
    vignetteOpacity: 0.12,
  },
  {
    id: 'lofi',
    name: 'Lo-Fi',
    swatchColors: ['#ef4444', '#7c2d12'],
    cssFilter: 'saturate(1.38) contrast(1.28) brightness(0.96)',
    tintColor: null,
    tintOpacity: 0,
    tintBlend: 'source-over',
    vignetteOpacity: 0.25,
  },
  {
    id: 'aden',
    name: 'Aden',
    swatchColors: ['#d8b4fe', '#fda4af'],
    cssFilter: 'hue-rotate(-14deg) contrast(0.92) saturate(0.88) brightness(1.1)',
    tintColor: '#fbcfe8',
    tintOpacity: 0.16,
    tintBlend: 'soft-light',
    vignetteOpacity: 0.08,
  },
  {
    id: 'tokyo',
    name: 'Tokyo',
    swatchColors: ['#60a5fa', '#1e1b4b'],
    cssFilter: 'contrast(1.14) saturate(1.1) brightness(0.98) hue-rotate(8deg)',
    tintColor: '#3b82f6',
    tintOpacity: 0.14,
    tintBlend: 'overlay',
    vignetteOpacity: 0.2,
  },
  {
    id: 'cinema',
    name: 'Cinema',
    swatchColors: ['#14b8a6', '#f97316'],
    cssFilter: 'contrast(1.2) saturate(1.16) sepia(0.1)',
    tintColor: '#0d9488',
    tintOpacity: 0.14,
    tintBlend: 'soft-light',
    vignetteOpacity: 0.34,
  },
];

export type BackgroundId =
  | 'none'
  | 'soft-blur'
  | 'heavy-blur'
  | 'studio-noir'
  | 'sunset-loft'
  | 'ocean-breeze'
  | 'neon-cyber'
  | 'minimal-cream'
  | 'custom';

export interface BackgroundPreset {
  id: BackgroundId;
  name: string;
  mode: 'none' | 'blur' | 'gradient' | 'custom';
  blurRadius: number;
  gradientStops: [string, string, string];
  swatchBg: string;
}

export const BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'none',
    name: 'Off',
    mode: 'none',
    blurRadius: 0,
    gradientStops: ['#18181b', '#18181b', '#18181b'],
    swatchBg: 'linear-gradient(135deg, #27272a, #18181b)',
  },
  {
    id: 'soft-blur',
    name: 'Soft Blur',
    mode: 'blur',
    blurRadius: 10,
    gradientStops: ['#3f3f46', '#27272a', '#18181b'],
    swatchBg: 'linear-gradient(135deg, #52525b, #27272a)',
  },
  {
    id: 'heavy-blur',
    name: 'Deep Blur',
    mode: 'blur',
    blurRadius: 22,
    gradientStops: ['#52525b', '#27272a', '#09090b'],
    swatchBg: 'linear-gradient(135deg, #71717a, #18181b)',
  },
  {
    id: 'studio-noir',
    name: 'Studio Noir',
    mode: 'gradient',
    blurRadius: 0,
    gradientStops: ['#1f2937', '#111827', '#030712'],
    swatchBg: 'linear-gradient(135deg, #374151, #030712)',
  },
  {
    id: 'sunset-loft',
    name: 'Sunset Loft',
    mode: 'gradient',
    blurRadius: 0,
    gradientStops: ['#f97316', '#db2777', '#4c1d95'],
    swatchBg: 'linear-gradient(135deg, #f97316, #db2777, #4c1d95)',
  },
  {
    id: 'ocean-breeze',
    name: 'Ocean Breeze',
    mode: 'gradient',
    blurRadius: 0,
    gradientStops: ['#0ea5e9', '#2563eb', '#0f172a'],
    swatchBg: 'linear-gradient(135deg, #0ea5e9, #2563eb, #0f172a)',
  },
  {
    id: 'neon-cyber',
    name: 'Neon Dusk',
    mode: 'gradient',
    blurRadius: 0,
    gradientStops: ['#8b5cf6', '#ec4899', '#1e1b4b'],
    swatchBg: 'linear-gradient(135deg, #8b5cf6, #ec4899, #1e1b4b)',
  },
  {
    id: 'minimal-cream',
    name: 'Warm Studio',
    mode: 'gradient',
    blurRadius: 0,
    gradientStops: ['#f5f5f4', '#e7e5e4', '#d6d3d1'],
    swatchBg: 'linear-gradient(135deg, #f5f5f4, #d6d3d1)',
  },
  {
    id: 'custom',
    name: 'Photo',
    mode: 'custom',
    blurRadius: 0,
    gradientStops: ['#27272a', '#18181b', '#09090b'],
    swatchBg: 'linear-gradient(135deg, #0095f6, #8134af)',
  },
];

export type ArOverlayId =
  | 'none'
  | 'vignette'
  | 'film-35mm'
  | 'polaroid'
  | 'heart-aura'
  | 'sparkle-dust';

export interface ArOverlayPreset {
  id: ArOverlayId;
  name: string;
}

export const AR_OVERLAY_PRESETS: ArOverlayPreset[] = [
  { id: 'none', name: 'Clean' },
  { id: 'vignette', name: 'Vignette' },
  { id: 'film-35mm', name: '35mm Film' },
  { id: 'polaroid', name: 'Instant' },
  { id: 'heart-aura', name: 'Hearts' },
  { id: 'sparkle-dust', name: 'Sparkles' },
];

export interface VideoEffectsSettings {
  filterId: FilterId;
  backgroundId: BackgroundId;
  arOverlayId: ArOverlayId;
  beautyLevel: number; // 0 to 100
  ringLightLevel: number; // -30 to 40
  isMirrored: boolean;
  isFaceFlipped: boolean;
  customBgDataUrl: string | null;
}

export const DEFAULT_EFFECTS_SETTINGS: VideoEffectsSettings = {
  filterId: 'normal',
  backgroundId: 'none',
  arOverlayId: 'none',
  beautyLevel: 0,
  ringLightLevel: 0,
  isMirrored: true,
  isFaceFlipped: false,
  customBgDataUrl: null,
};

export function getFilterById(id: FilterId): InstagramFilter {
  return INSTAGRAM_FILTERS.find((f) => f.id === id) ?? INSTAGRAM_FILTERS[0];
}

export function getBackgroundById(id: BackgroundId): BackgroundPreset {
  return BACKGROUND_PRESETS.find((b) => b.id === id) ?? BACKGROUND_PRESETS[0];
}

export function buildCanvasFilterString(
  filter: InstagramFilter,
  beautyLevel: number,
  ringLightLevel: number,
): string {
  const parts: string[] = [];

  if (filter.cssFilter !== 'none') {
    parts.push(filter.cssFilter);
  }

  const clampedRing = Math.max(-30, Math.min(40, ringLightLevel));
  if (clampedRing !== 0) {
    const brightnessFactor = Number((1 + clampedRing / 100).toFixed(2));
    parts.push(`brightness(${brightnessFactor})`);
  }

  const clampedBeauty = Math.max(0, Math.min(100, beautyLevel));
  if (clampedBeauty > 0) {
    // Subtle brightness & warmth lift for touch-up mode; soft focus is composited separately
    const beautyBright = Number((1 + (clampedBeauty / 100) * 0.08).toFixed(2));
    const beautySaturate = Number((1 + (clampedBeauty / 100) * 0.06).toFixed(2));
    parts.push(`brightness(${beautyBright}) saturate(${beautySaturate})`);
  }

  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function hasActiveVideoEffects(effects: VideoEffectsSettings): boolean {
  return (
    effects.filterId !== 'normal' ||
    effects.backgroundId !== 'none' ||
    effects.arOverlayId !== 'none' ||
    effects.beautyLevel > 0 ||
    effects.ringLightLevel !== 0 ||
    effects.isMirrored ||
    effects.isFaceFlipped
  );
}

