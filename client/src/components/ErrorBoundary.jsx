import React from 'react';
import { AlertTriangle, RefreshCw, Home, RotateCcw } from 'lucide-react';

// A failed dynamic import usually means a new build was deployed while the tab was open
const isChunkError = err => /dynamically imported module|Loading chunk|Importing a module script failed|error loading dynamically/i
  .test(String(err?.message || err));

/**
 * Catches render errors below it and shows a friendly card instead of a blank screen.
 * Pass `resetKey` (e.g. the pathname) so navigating elsewhere clears the error.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.reset = this.reset.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('Learnify UI error:', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) this.reset();
  }

  reset() {
    this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    const chunk = isChunkError(error);
    const card = (
      <div role="alert" className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-3xl shadow-sm p-6 sm:p-8 text-center">
        <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-50 dark:bg-rose-950/50 flex items-center justify-center mb-4">
          <AlertTriangle className="w-6 h-6 text-rose-600" aria-hidden />
        </div>
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          {chunk ? 'Learnify was updated' : 'Something went wrong on this page'}
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-2">
          {chunk
            ? 'A newer version is available. Reload to continue — your data is saved on the server.'
            : 'The page hit an unexpected error. Your data is safe. Try again, or reload the app.'}
        </p>
        {!chunk && error?.message && (
          <p className="mt-4 text-xs font-mono text-left text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded-xl p-3 break-words max-h-32 overflow-auto">
            {String(error.message)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-[#3555F5] hover:bg-[#2542D0] text-white shadow-sm">
            <RefreshCw className="w-4 h-4" aria-hidden /> Reload app
          </button>
          {!chunk && (
            <button type="button" onClick={this.reset}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 dark:border-slate-700">
              <RotateCcw className="w-4 h-4" aria-hidden /> Try again
            </button>
          )}
          <a href="/dashboard"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            <Home className="w-4 h-4" aria-hidden /> Dashboard
          </a>
        </div>
      </div>
    );

    return this.props.fullScreen
      ? <div className="min-h-screen flex items-center justify-center p-4 bg-[#F4F6FB] dark:bg-slate-950">{card}</div>
      : <div className="py-10 flex justify-center">{card}</div>;
  }
}
