import { useMemo, useState } from 'react';
import { useWebRTCCall } from './hooks/useWebRTCCall';
import { normalizeRoomCode } from './utils/roomCode';
import { LobbyView, type LobbyRoleTab } from './components/LobbyView';
import { CallStage } from './components/CallStage';
import { CallEndedView } from './components/CallEndedView';
import { WaveCallLogo } from './components/WaveCallLogo';

export default function App() {
  const {
    callState,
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
    returnToLobby,
    toggleMic,
    toggleCamera,
    toggleFaceFlip,
    flipCamera,
  } = useWebRTCCall();

  const initialJoinParams = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const code = normalizeRoomCode(params.get('code') ?? '');
    return {
      tab: code.length > 0 ? ('receiver' as LobbyRoleTab) : ('caller' as LobbyRoleTab),
      code,
    };
  }, []);

  const [roleTab, setRoleTab] = useState<LobbyRoleTab>(initialJoinParams.tab);

  const inCallStage =
    callState.phase === 'waiting' ||
    callState.phase === 'connecting' ||
    callState.phase === 'connected';

  return (
    <div className="min-h-dvh bg-[#FAFAFA] text-slate-900">
      {!inCallStage && (
        <header className="border-b border-slate-200/80 bg-white">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
            <a
              href="/"
              className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-lg font-bold tracking-tight text-slate-900"
            >
              <WaveCallLogo size={30} />
              <span>WaveCall</span>
            </a>

            <span className="text-xs text-slate-400">
              Private · Nothing saved
            </span>
          </div>
        </header>
      )}

      {callState.phase === 'lobby' && (
        <LobbyView
          roleTab={roleTab}
          onRoleTabChange={setRoleTab}
          initialJoinCode={initialJoinParams.code}
          localName={callState.localName}
          onLocalNameChange={setLocalName}
          errorMessage={callState.errorMessage}
          onClearError={clearError}
          onCreateRoom={createRoom}
          onJoinRoom={joinRoom}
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
        />
      )}

      {callState.phase === 'ended' && (
        <CallEndedView
          remoteName={callState.remoteName}
          durationSeconds={callState.durationSeconds}
          endReason={callState.errorMessage}
          onReturnToLobby={returnToLobby}
        />
      )}
    </div>
  );
}
