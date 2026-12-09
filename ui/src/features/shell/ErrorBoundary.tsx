/**
 * A screen that fails to render shows what went wrong and offers to try again, instead of React unmounting the
 * whole app (the old client's Swing panels kept running after an exception; CallbackClientImpl reported it as a
 * "General error"). The session, games and other screens are untouched; "Try again" renders the screen afresh
 * from the current state.
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/primitives';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Screen failed to render', error, info.componentStack);
  }

  override render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const lines = (error.stack ?? `${error.name}: ${error.message}`).split('\n').slice(0, 10).join('\n');
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="flex w-[560px] max-w-full flex-col gap-3 rounded-lg bg-bg-2 p-5 shadow-modal">
          <h2 className="text-[15px] font-semibold text-fg">This screen ran into a problem</h2>
          <p className="text-sm text-fg-2">
            Your connection and games are still running. Try again to redraw the screen.
          </p>
          <pre className="max-h-48 overflow-auto rounded-md bg-bg-0 p-3 text-2xs whitespace-pre-wrap text-fg-muted">
            {lines}
          </pre>
          {/* the full width, as every dialog's answer buttons */}
          <Button variant="primary" className="w-full" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
}
