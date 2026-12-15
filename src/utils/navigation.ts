import { normalizeRoomCode } from './roomCode';

export type AppRoute = 'home' | 'join' | 'call' | 'ended';
export type OverlayPanel = 'none' | 'effects' | 'audio';

export interface AppHistoryState {
  route: AppRoute;
  panel: OverlayPanel;
  code?: string;
}

export interface RouteAvailabilityContext {
  hasActiveCall: boolean;
  hasEndedCall: boolean;
}

export interface ResolvedLocation {
  route: AppRoute;
  code: string;
  redirectedToHome: boolean;
}

export function normalizePathname(pathname: string): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') return '/';
  const collapsed = trimmed.replace(/\/+$/, '');
  return collapsed || '/';
}

export function resolveRouteFromLocation(
  pathname: string,
  search: string,
  context: RouteAvailabilityContext,
): ResolvedLocation {
  const cleanPath = normalizePathname(pathname);
  const params = new URLSearchParams(search);
  const queryCode = normalizeRoomCode(params.get('code') ?? '');

  if (cleanPath === '/') {
    if (queryCode.length > 0) {
      return { route: 'join', code: queryCode, redirectedToHome: false };
    }
    return { route: 'home', code: '', redirectedToHome: false };
  }

  if (cleanPath === '/join') {
    return { route: 'join', code: queryCode, redirectedToHome: false };
  }

  if (cleanPath === '/call') {
    if (context.hasActiveCall) {
      return { route: 'call', code: '', redirectedToHome: false };
    }
    return { route: 'home', code: '', redirectedToHome: true };
  }

  if (cleanPath === '/ended') {
    if (context.hasEndedCall) {
      return { route: 'ended', code: '', redirectedToHome: false };
    }
    return { route: 'home', code: '', redirectedToHome: true };
  }

  // Any unknown or unavailable route falls back cleanly to the Home page
  return { route: 'home', code: '', redirectedToHome: true };
}

export function buildUrlForRoute(route: AppRoute, code = ''): string {
  if (route === 'join') {
    const cleanCode = normalizeRoomCode(code);
    return cleanCode ? `/join?code=${encodeURIComponent(cleanCode)}` : '/join';
  }
  if (route === 'call') return '/call';
  if (route === 'ended') return '/ended';
  return '/';
}

export function normalizeHistoryState(
  rawState: unknown,
  fallbackRoute: AppRoute,
  fallbackCode = '',
): AppHistoryState {
  if (rawState && typeof rawState === 'object') {
    const candidate = rawState as Partial<AppHistoryState>;
    const route: AppRoute =
      candidate.route === 'home' ||
      candidate.route === 'join' ||
      candidate.route === 'call' ||
      candidate.route === 'ended'
        ? candidate.route
        : fallbackRoute;
    const panel: OverlayPanel =
      candidate.panel === 'effects' || candidate.panel === 'audio'
        ? candidate.panel
        : 'none';
    const code = typeof candidate.code === 'string' ? candidate.code : fallbackCode;
    return { route, panel, code };
  }
  return { route: fallbackRoute, panel: 'none', code: fallbackCode };
}
