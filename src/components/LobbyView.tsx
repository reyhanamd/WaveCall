import { useEffect, useState, type FormEvent, type RefObject } from 'react';
import {
  FlipHorizontal2,
  Mic,
  MicOff,
  RefreshCw,
  Sparkles,
  Video,
  VideoOff,
} from 'lucide-react';
import type { VideoEffectsSettings } from '../utils/filters';
import { normalizeRoomCode } from '../utils/roomCode';
import type { VideoEffectsProcessor } from '../utils/videoProcessor';
import { LocalVideoView } from './LocalVideoView';
import { EffectsDrawer } from './EffectsDrawer';

export type LobbyRoleTab = 'caller' | 'receiver';

interface LobbyViewProps {
  roleTab?: LobbyRoleTab;
  onRoleTabChange?: (tab: LobbyRoleTab) => void;
  initialJoinCode?: string;
  localName: string;
  onLocalNameChange: (name: string) => void;
  errorMessage: string | null;
  onClearError: () => void;
  onCreateRoom: (displayName: string) => void;
  onJoinRoom: (roomCode: string, displayName: string) => void;
  isSubmitting?: boolean;
  effects: VideoEffectsSettings;
  onEffectsChange: (updater: (prev: VideoEffectsSettings) => VideoEffectsSettings) => void;
  isMicMuted: boolean;
  isCameraOff: boolean;
  localMediaStream: MediaStream | null;
  cameraError: string | null;
  onRetryCamera: () => void;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleFaceFlip: () => void;
  onFlipCamera: () => void;
  processorRef: RefObject<VideoEffectsProcessor | null>;
  showEffects?: boolean;
  onShowEffectsChange?: (open: boolean) => void;
}

export function LobbyView({
  roleTab: controlledRoleTab,
  onRoleTabChange,
  initialJoinCode = '',
  localName,
  onLocalNameChange,
  errorMessage,
  onClearError,
  onCreateRoom,
  onJoinRoom,
  isSubmitting = false,
  effects,
  onEffectsChange,
  isMicMuted,
  isCameraOff,
  localMediaStream,
  cameraError,
  onRetryCamera,
  onToggleMic,
  onToggleCamera,
  onToggleFaceFlip,
  onFlipCamera,
  processorRef,
  showEffects: controlledShowEffects,
  onShowEffectsChange,
}: LobbyViewProps) {
  const [internalRoleTab, setInternalRoleTab] = useState<LobbyRoleTab>('caller');
  const roleTab = controlledRoleTab ?? internalRoleTab;
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [internalShowEffects, setInternalShowEffects] = useState(false);
  const showEffects = controlledShowEffects ?? internalShowEffects;

  useEffect(() => {
    setJoinCode(initialJoinCode);
  }, [initialJoinCode]);

  const setShowEffectsOpen = (open: boolean) => {
    setInternalShowEffects(open);
    onShowEffectsChange?.(open);
  };

  const handleTabSwitch = (nextTab: LobbyRoleTab) => {
    setInternalRoleTab(nextTab);
    onRoleTabChange?.(nextTab);
    onClearError();
  };

  const handleCreateSubmit = (e: FormEvent) => {
    e.preventDefault();
    onCreateRoom(localName);
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    onJoinRoom(joinCode, localName);
  };

  return (
    <main className="mx-auto w-full max-w-5xl px-3.5 py-3.5 sm:px-6 sm:py-6 lg:py-10">
      <div className="grid grid-cols-1 items-center gap-4 sm:gap-6 lg:grid-cols-12 lg:gap-12">
        {/* Real Camera Preview (auto-fits device height & shape) */}
        <section
          aria-label="Camera preview"
          className="flex flex-col gap-2.5 sm:gap-3 lg:col-span-7"
        >
          <div className="relative aspect-[4/3] max-h-[38dvh] w-full overflow-hidden rounded-2xl bg-slate-950 sm:max-h-[48dvh] sm:rounded-3xl lg:max-h-none">
            <LocalVideoView
              localMediaStream={localMediaStream}
              effects={effects}
              isCameraOff={isCameraOff}
              cameraError={cameraError}
              onRetryCamera={onRetryCamera}
              processorRef={processorRef}
              label="Your live camera preview"
            />

            {/* Single-row pre-call controls */}
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-1.5 bg-gradient-to-t from-black/60 via-black/20 to-transparent px-3 py-2.5 sm:gap-2 sm:px-4 sm:py-3.5">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={onToggleMic}
                  aria-label={isMicMuted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-pressed={isMicMuted}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-11 sm:w-11 ${
                    isMicMuted
                      ? 'bg-red-500 text-white'
                      : 'bg-white/90 text-slate-900 backdrop-blur-md hover:bg-white'
                  }`}
                >
                  {isMicMuted ? <MicOff className="h-4 w-4 sm:h-5 sm:w-5" /> : <Mic className="h-4 w-4 sm:h-5 sm:w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onToggleCamera}
                  aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                  aria-pressed={isCameraOff}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-11 sm:w-11 ${
                    isCameraOff
                      ? 'bg-red-500 text-white'
                      : 'bg-white/90 text-slate-900 backdrop-blur-md hover:bg-white'
                  }`}
                >
                  {isCameraOff ? <VideoOff className="h-4 w-4 sm:h-5 sm:w-5" /> : <Video className="h-4 w-4 sm:h-5 sm:w-5" />}
                </button>

                <button
                  type="button"
                  onClick={onFlipCamera}
                  aria-label="Switch front or back camera"
                  className="flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-slate-900 backdrop-blur-md transition-colors hover:bg-white sm:h-11 sm:w-11"
                >
                  <RefreshCw className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={onToggleFaceFlip}
                  aria-label="Swap camera left to right"
                  aria-pressed={effects.isFaceFlipped}
                  className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors sm:h-11 sm:w-11 ${
                    effects.isFaceFlipped
                      ? 'bg-[#0095F6] text-white'
                      : 'bg-white/90 text-slate-900 backdrop-blur-md hover:bg-white'
                  }`}
                >
                  <FlipHorizontal2 className="h-4 w-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => setShowEffectsOpen(!showEffects)}
                aria-expanded={showEffects}
                aria-label="Toggle filters and backgrounds"
                className={`inline-flex h-10 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold backdrop-blur-md transition-colors sm:h-11 sm:px-4 ${
                  showEffects
                    ? 'bg-[#0095F6] text-white'
                    : 'bg-white/90 text-slate-900 hover:bg-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Filters</span>
              </button>
            </div>
          </div>

          {showEffects && (
            <EffectsDrawer effects={effects} onChange={onEffectsChange} />
          )}
        </section>

        {/* Simple Unboxed Call Setup */}
        <section
          aria-label="Start or join a video call"
          className="flex flex-col lg:col-span-5"
        >
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl lg:text-3xl [text-wrap:balance]">
            Video Call
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:mt-1.5 sm:text-sm">
            Create a room code or enter a code to join.
          </p>

          {/* Caller / Receiver Role Switcher */}
          <div
            role="tablist"
            aria-label="Call role"
            className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 sm:mt-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'caller'}
              onClick={() => handleTabSwitch('caller')}
              className={`min-h-[44px] whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                roleTab === 'caller'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Create Call
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'receiver'}
              onClick={() => handleTabSwitch('receiver')}
              className={`min-h-[44px] whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                roleTab === 'receiver'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Join Call
            </button>
          </div>

          {/* Name Input */}
          <div className="mt-4 sm:mt-5">
            <label
              htmlFor="display-name-input"
              className="block text-xs font-medium text-slate-600"
            >
              Your name
            </label>
            <input
              id="display-name-input"
              type="text"
              maxLength={24}
              value={localName}
              onChange={(e) => onLocalNameChange(e.target.value)}
              placeholder={roleTab === 'caller' ? 'Optional (e.g. Tahreem)' : 'Optional (e.g. Reyhan)'}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#0095F6] focus:outline-none sm:min-h-[48px] sm:px-4"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {errorMessage}
            </div>
          )}

          {roleTab === 'caller' ? (
            <form onSubmit={handleCreateSubmit} className="mt-5">
              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[48px] w-full rounded-xl bg-[#0095F6] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0084db] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? 'Creating Room...' : 'Create Room & Get Code'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleJoinSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="room-code-input"
                  className="block text-xs font-medium text-slate-600"
                >
                  Room code
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={7}
                  value={joinCode}
                  onChange={(e) => {
                    onClearError();
                    setJoinCode(normalizeRoomCode(e.target.value));
                  }}
                  placeholder="Enter 6-character code"
                  className="mt-1.5 min-h-[52px] w-full rounded-xl border border-slate-200 bg-white px-4 text-center font-mono text-lg font-semibold tracking-[0.22em] text-slate-900 uppercase placeholder:text-sm placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-[#0095F6] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="min-h-[48px] w-full rounded-xl bg-[#0095F6] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0084db] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? 'Joining Call...' : 'Join Video Call'}
              </button>
            </form>
          )}

          <p className="mt-5 text-xs text-slate-400">
            Private 1-on-1 call (strictly 2 people). Nothing is recorded or saved.
          </p>
        </section>
      </div>
    </main>
  );
}
