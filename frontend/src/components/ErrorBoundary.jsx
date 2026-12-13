import React from 'react';
import { AlertTriangle } from 'lucide-react';

/**
 * Prevents the entire app from going blank (white screen) when a runtime
 * rendering error occurs. Shows the error message + recovery options instead.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  handleReload = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (typeof window !== 'undefined') {
      window.location.href = window.location.pathname;
    }
  };

  handleBackHome = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="card max-w-md w-full text-center py-10">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-red-50 ring-1 ring-red-200/70 flex items-center justify-center mb-4 text-red-600">
              <AlertTriangle size={22} />
            </div>
            <h2 className="text-lg font-semibold text-slate-900 mb-1">Something went wrong</h2>
            <p className="text-sm text-slate-500 mb-4">
              An unexpected error occurred while rendering this page. Your data is safe.
            </p>
            <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl p-3 mb-6 break-words font-mono">
              {this.state.error?.message || 'Unknown error'}
            </p>
            <div className="flex items-center justify-center gap-3">
              <button onClick={this.handleReload} className="btn-primary text-sm">
                Reload Page
              </button>
              <button onClick={this.handleBackHome} className="btn-secondary text-sm">
                Go to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
