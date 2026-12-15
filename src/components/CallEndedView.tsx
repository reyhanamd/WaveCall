import { PhoneOff } from 'lucide-react';
import { formatCallDuration } from '../utils/callState';

interface CallEndedViewProps {
  remoteName: string;
  durationSeconds: number;
  endReason: string | null;
  onReturnToLobby: () => void;
}

export function CallEndedView({
  remoteName,
  durationSeconds,
  endReason,
  onReturnToLobby,
}: CallEndedViewProps) {
  return (
    <main className="flex min-h-[calc(100dvh-56px)] items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-red-50 text-red-500">
          <PhoneOff className="h-6 w-6" />
        </div>

        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Call ended</h1>
        <p className="mt-2 text-sm text-slate-500">
          {endReason || `Your video call with ${remoteName} has ended.`}
        </p>

        <p className="mt-4 font-mono text-sm font-semibold tabular-nums text-slate-700">
          {formatCallDuration(durationSeconds)}
        </p>

        <p className="mt-2 text-xs text-slate-400">
          No recording or call history was saved.
        </p>

        <button
          type="button"
          onClick={onReturnToLobby}
          className="mt-6 min-h-[48px] w-full rounded-xl bg-[#0095F6] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#0084db] active:scale-[0.99]"
        >
          Back to Home
        </button>
      </div>
    </main>
  );
}
