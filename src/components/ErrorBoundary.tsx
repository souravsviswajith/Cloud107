import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const rawMessage = error instanceof Error ? error.message : String(error);
    try {
      const parsed = JSON.parse(rawMessage) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error && parsed.operationType) {
        return {
          hasError: true,
          message: `Firestore ${parsed.operationType} failed on ${parsed.path || 'database'}: ${parsed.error}`,
        };
      }
    } catch {
      // Not a structured FirestoreErrorInfo JSON payload
    }
    return {
      hasError: true,
      message: rawMessage || 'An unexpected application error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0A0A0A] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-rose-500/30 bg-[#111111] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle size={20} className="text-rose-400 shrink-0 mt-0.5" />
              <div>
                <h1 className="text-base font-semibold">Workspace Error</h1>
                <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                  {this.state.message}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 rounded-md bg-white px-3.5 py-2 text-xs font-medium text-black hover:bg-neutral-200"
            >
              <RotateCcw size={13} />
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
