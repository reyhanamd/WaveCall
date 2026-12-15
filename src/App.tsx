import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useWebRTCCall } from './hooks/useWebRTCCall';
import {
  buildUrlForRoute,
  normalizeHistoryState,
  resolveRouteFromLocation,
  type AppRoute,
  type OverlayPanel,
} from './utils/navigation';
import { LobbyView, type LobbyRoleTab } from './components/LobbyView';
import { CallStage } from './components/CallStage';
import { CallEndedView } from './components/CallEndedView';
import { WaveCallLogo } from './components/WaveCallLogo';

export default function App() {
  const {
    callState,
    isSubmitting,
    effects,
    setEffects,
    isMicMuted,
    isCameraOff,
    audioRoute,
    setAudioRoute,
    availableAudioOutputs,
    refreshAudioOutputs,
    localMediaStream,
    cameraError,
    retryCamera,
    remoteStream,
    processorRef,
    setLocalName,
    clearError,
    createRoom,
    joinRoom,
    endCall,
    leaveCallToLobby,
    returnToLobby,
    toggleMic,
    toggleCamera,
    toggleFaceFlip,
    flipCamera,
  } = useWebRTCCall();

  const initialLocation = useMemo(() => {
    const resolved = resolveRouteFromLocation(
      window.location.pathname,
      window.location.search,
      {
        hasActiveCall: false,
        hasEndedCall: false,
      },
    );
    if (resolved.redirectedToHome && window.location.pathname !== '/') {
      window.history.replaceState({ route: 'home', panel: 'none', code: '' }, '', '/');
    }
    return resolved;
  }, []);

  const [roleTab, setRoleTab] = useState<LobbyRoleTab>(
    initialLocation.route === 'join' ? 'receiver' : 'caller',
  );
  const [joinCodePrefill, setJoinCodePrefill] = useState(initialLocation.code);
  const [overlayPanel, setOverlayPanel] = useState<OverlayPanel>('none');

  const inCallStage =
    callState.phase === 'waiting' ||
    callState.phase === 'connecting' ||
    callState.phase === 'connected';

  const callPhaseRef = useRef(callState.phase);
  const prevPhaseRef = useRef(callState.phase);
  const roleTabRef = useRef(roleTab);
  const overlayPanelRef = useRef(overlayPanel);
  const joinCodePrefillRef = useRef(joinCodePrefill);

  useEffect(() => {
    callPhaseRef.current = callState.phase;
  }, [callState.phase]);

  useEffect(() => {
    roleTabRef.current = roleTab;
  }, [roleTab]);

  useEffect(() => {
    overlayPanelRef.current = overlayPanel;
  }, [overlayPanel]);

  useEffect(() => {
    joinCodePrefillRef.current = joinCodePrefill;
  }, [joinCodePrefill]);

  // Initialize history state & fallback unavailable URLs to Home on mount
  useEffect(() => {
    if (initialLocation.redirectedToHome) {
      window.history.replaceState({ route: 'home', panel: 'none', code: '' }, '', '/');
    } else {
      window.history.replaceState(
        {
          route: initialLocation.route,
          panel: 'none',
          code: initialLocation.code,
        },
        '',
        buildUrlForRoute(initialLocation.route, initialLocation.code),
      );
    }
  }, [initialLocation]);

  // Sync call lifecycle transitions with browser history and wipe any URL room code on call start/end
  useEffect(() => {
    const prev = prevPhaseRef.current;
    const next = callState.phase;
    prevPhaseRef.current = next;

    const wasInCall = prev === 'waiting' || prev === 'connecting' || prev === 'connected';
    const isNowInCall = next === 'waiting' || next === 'connecting' || next === 'connected';

    if (!wasInCall && isNowInCall) {
      setOverlayPanel('none');
      setJoinCodePrefill('');
      joinCodePrefillRef.current = '';
      if (window.location.pathname !== '/call' || window.location.search !== '') {
        window.history.pushState({ route: 'call', panel: 'none', code: '' }, '', '/call');
      }
    } else if (wasInCall && next === 'ended') {
      setOverlayPanel('none');
      setJoinCodePrefill('');
      joinCodePrefillRef.current = '';
      window.history.replaceState({ route: 'ended', panel: 'none', code: '' }, '', '/ended');
    }
  }, [callState.phase]);

  // Handle hardware / gesture phone Back & Forward navigation
  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const phase = callPhaseRef.current;
      const hasActiveCall =
        phase === 'waiting' || phase === 'connecting' || phase === 'connected';
      const hasEndedCall = phase === 'ended';

      const resolved = resolveRouteFromLocation(
        window.location.pathname,
        window.location.search,
        { hasActiveCall, hasEndedCall },
      );

      if (resolved.redirectedToHome) {
        if (hasActiveCall) {
          leaveCallToLobby();
        } else if (hasEndedCall) {
          returnToLobby();
        }
        setJoinCodePrefill('');
        joinCodePrefillRef.current = '';
        setRoleTab('caller');
        setOverlayPanel('none');
        window.history.replaceState({ route: 'home', panel: 'none', code: '' }, '', '/');
        return;
      }

      const histState = normalizeHistoryState(event.state, resolved.route, resolved.code);

      if (resolved.route === 'home' || resolved.route === 'join') {
        if (hasActiveCall) {
          leaveCallToLobby();
          setJoinCodePrefill('');
          joinCodePrefillRef.current = '';
        } else if (hasEndedCall) {
          returnToLobby();
          setJoinCodePrefill('');
          joinCodePrefillRef.current = '';
        }
        if (resolved.route === 'join' && !joinCodePrefillRef.current && window.location.search !== '') {
          window.history.replaceState({ route: 'join', panel: 'none', code: '' }, '', '/join');
        }
        setRoleTab(resolved.route === 'join' ? 'receiver' : 'caller');
        setOverlayPanel(histState.panel);
        return;
      }

      setOverlayPanel(histState.panel);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [leaveCallToLobby, returnToLobby]);

  const handleRoleTabChange = useCallback(
    (nextTab: LobbyRoleTab) => {
      if (nextTab === roleTabRef.current && overlayPanelRef.current === 'none') {
        return;
      }
      setRoleTab(nextTab);
      setOverlayPanel('none');
      const nextRoute: AppRoute = nextTab === 'receiver' ? 'join' : 'home';
      const code = nextRoute === 'join' ? joinCodePrefillRef.current : '';
      window.history.pushState(
        { route: nextRoute, panel: 'none', code },
        '',
        buildUrlForRoute(nextRoute, code),
      );
    },
    [],
  );

  const handleOverlayPanelChange = useCallback(
    (panel: 'effects' | 'audio', open: boolean) => {
      const activeRoute: AppRoute = inCallStage
        ? 'call'
        : callState.phase === 'ended'
          ? 'ended'
          : roleTabRef.current === 'receiver'
            ? 'join'
            : 'home';
      const code = activeRoute === 'join' ? joinCodePrefillRef.current : '';

      if (open) {
        if (overlayPanelRef.current === 'none') {
          window.history.pushState(
            { route: activeRoute, panel, code },
            '',
            window.location.pathname + window.location.search,
          );
        } else {
          window.history.replaceState(
            { route: activeRoute, panel, code },
            '',
            window.location.pathname + window.location.search,
          );
        }
        setOverlayPanel(panel);
      } else {
        setOverlayPanel('none');
        const currentHistPanel = (window.history.state as { panel?: OverlayPanel } | null)?.panel;
        if (currentHistPanel && currentHistPanel !== 'none') {
          window.history.back();
        }
      }
    },
    [callState.phase, inCallStage],
  );

  const handleNavigateHome = useCallback(
    (e?: MouseEvent) => {
      e?.preventDefault();
      const wasEnded = callPhaseRef.current === 'ended';
      if (wasEnded) {
        returnToLobby();
      }
      setJoinCodePrefill('');
      joinCodePrefillRef.current = '';
      setRoleTab('caller');
      setOverlayPanel('none');
      if (window.location.pathname !== '/' || window.location.search !== '') {
        if (wasEnded) {
          window.history.replaceState({ route: 'home', panel: 'none', code: '' }, '', '/');
        } else {
          window.history.pushState({ route: 'home', panel: 'none', code: '' }, '', '/');
        }
      }
    },
    [returnToLobby],
  );

  return (
    <div className="min-h-dvh bg-[#FAFAFA] text-slate-900">
      {!inCallStage && (
        <header className="border-b border-slate-200/80 bg-white">
          <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-3 px-3.5 sm:h-14 sm:px-6">
            <a
              href="/"
              onClick={handleNavigateHome}
              className="flex shrink-0 items-center gap-2 whitespace-nowrap text-base font-bold tracking-tight text-slate-900 sm:gap-2.5 sm:text-lg"
            >
              <WaveCallLogo size={26} />
              <span>WaveCall</span>
            </a>

            <span className="text-[11px] text-slate-400 sm:text-xs">
              Private · Nothing saved
            </span>
          </div>
        </header>
      )}

      {callState.phase === 'lobby' && (
        <LobbyView
          roleTab={roleTab}
          onRoleTabChange={handleRoleTabChange}
          initialJoinCode={joinCodePrefill}
          localName={callState.localName}
          onLocalNameChange={setLocalName}
          errorMessage={callState.errorMessage}
          onClearError={clearError}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
          isSubmitting={isSubmitting}
          effects={effects}
          onEffectsChange={setEffects}
          isMicMuted={isMicMuted}
          isCameraOff={isCameraOff}
          localMediaStream={localMediaStream}
          cameraError={cameraError}
          onRetryCamera={retryCamera}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
          onToggleFaceFlip={toggleFaceFlip}
          onFlipCamera={flipCamera}
          processorRef={processorRef}
          showEffects={overlayPanel === 'effects'}
          onShowEffectsChange={(open) => handleOverlayPanelChange('effects', open)}
        />
      )}

      {inCallStage && (
        <CallStage
          callState={callState}
          remoteStream={remoteStream}
          localMediaStream={localMediaStream}
          cameraError={cameraError}
          onRetryCamera={retryCamera}
          effects={effects}
          onEffectsChange={setEffects}
          isMicMuted={isMicMuted}
          isCameraOff={isCameraOff}
          audioRoute={audioRoute}
          availableAudioOutputs={availableAudioOutputs}
          onAudioRouteChange={setAudioRoute}
          onRefreshAudioOutputs={refreshAudioOutputs}
          onToggleMic={toggleMic}
          onToggleCamera={toggleCamera}
          onToggleFaceFlip={toggleFaceFlip}
          onFlipCamera={flipCamera}
          onEndCall={endCall}
          processorRef={processorRef}
          showEffects={overlayPanel === 'effects'}
          onShowEffectsChange={(open) => handleOverlayPanelChange('effects', open)}
          showAudioSheet={overlayPanel === 'audio'}
          onShowAudioSheetChange={(open) => handleOverlayPanelChange('audio', open)}
        />
      )}

      {callState.phase === 'ended' && (
        <CallEndedView
          endReason={callState.errorMessage}
          onReturnToLobby={() => handleNavigateHome()}
        />
      )}
    </div>
  );
}
