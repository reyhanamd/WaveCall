import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUrlForRoute,
  normalizeHistoryState,
  normalizePathname,
  resolveRouteFromLocation,
} from './navigation';

test('normalizePathname strips trailing slashes safely', () => {
  assert.equal(normalizePathname('/'), '/');
  assert.equal(normalizePathname('/join/'), '/join');
  assert.equal(normalizePathname(''), '/');
});

test('resolveRouteFromLocation maps valid routes and redirects unavailable pages to home', () => {
  const noSession = { hasActiveCall: false, hasEndedCall: false };

  assert.deepEqual(resolveRouteFromLocation('/', '', noSession), {
    route: 'home',
    code: '',
    redirectedToHome: false,
  });

  assert.deepEqual(resolveRouteFromLocation('/', '?code=a7k-9m2', noSession), {
    route: 'join',
    code: 'A7K9M2',
    redirectedToHome: false,
  });

  assert.deepEqual(resolveRouteFromLocation('/join', '?code=M54B8M', noSession), {
    route: 'join',
    code: 'M54B8M',
    redirectedToHome: false,
  });

  // Unavailable pages (/call without active call, /ended without ended session, unknown paths) return home
  assert.deepEqual(resolveRouteFromLocation('/call', '', noSession), {
    route: 'home',
    code: '',
    redirectedToHome: true,
  });
  assert.deepEqual(resolveRouteFromLocation('/ended', '', noSession), {
    route: 'home',
    code: '',
    redirectedToHome: true,
  });
  assert.deepEqual(resolveRouteFromLocation('/some-missing-page', '', noSession), {
    route: 'home',
    code: '',
    redirectedToHome: true,
  });

  // Active call and ended routes remain available when session exists
  assert.deepEqual(
    resolveRouteFromLocation('/call', '', { hasActiveCall: true, hasEndedCall: false }),
    { route: 'call', code: '', redirectedToHome: false },
  );
  assert.deepEqual(
    resolveRouteFromLocation('/ended', '', { hasActiveCall: false, hasEndedCall: true }),
    { route: 'ended', code: '', redirectedToHome: false },
  );
});

test('buildUrlForRoute and normalizeHistoryState handle routes and overlay panels cleanly', () => {
  assert.equal(buildUrlForRoute('home'), '/');
  assert.equal(buildUrlForRoute('join'), '/join');
  assert.equal(buildUrlForRoute('join', 'm54 b8m'), '/join?code=M54B8M');
  assert.equal(buildUrlForRoute('call'), '/call');
  assert.equal(buildUrlForRoute('ended'), '/ended');

  assert.deepEqual(normalizeHistoryState(null, 'home'), {
    route: 'home',
    panel: 'none',
    code: '',
  });
  assert.deepEqual(
    normalizeHistoryState({ route: 'call', panel: 'effects' }, 'home'),
    { route: 'call', panel: 'effects', code: '' },
  );
  assert.deepEqual(
    normalizeHistoryState({ route: 'bogus', panel: 'bad' }, 'join', 'ABC234'),
    { route: 'join', panel: 'none', code: 'ABC234' },
  );
});
