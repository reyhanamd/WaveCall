import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = 'Something went wrong while connecting to the call service.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed && typeof parsed.error === 'string' && parsed.error.length > 0) {
        readable = parsed.error;
      }
    } catch {
      if (error.message) {
        readable = error.message;
      }
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Application error caught by ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-dvh items-center justify-center bg-[#FAFAFA] px-4 text-center text-slate-900">
          <div className="w-full max-w-sm">
            <h1 className="text-xl font-bold">Unable to continue</h1>
            <p className="mt-2 text-sm text-slate-500">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[46px] w-full rounded-xl bg-[#0095F6] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0084db]"
            >
              Reload WaveCall
            </button>
          </div>
        </main>
      );
    }

    return this.props.children;
  }
}
