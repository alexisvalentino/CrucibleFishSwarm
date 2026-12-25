import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[CrucibleFish UI ErrorBoundary]', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[#0d0e11] p-6 text-center text-[#eceef2]">
          <div className="max-w-md rounded-2xl border border-amber-500/35 bg-[#15171c] p-6 shadow-xl">
            <h1 className="text-base font-semibold text-amber-300">UI Recovered From Render Error</h1>
            <p className="mt-2 text-xs text-[#9aa3b2]">
              Your backend simulation is still running safely. Click below to restore the view.
            </p>
            <pre className="mt-3 max-h-28 overflow-auto rounded-lg bg-[#0d0e11] p-2.5 text-left text-[11px] text-rose-300">
              {this.state.error.message}
            </pre>
            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-[#052010] hover:bg-emerald-400"
              >
                Recover View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-[#2a2e38] bg-[#1b1e25] px-3.5 py-2 text-xs font-medium text-[#d4d8e2] hover:text-white"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </StrictMode>,
)
