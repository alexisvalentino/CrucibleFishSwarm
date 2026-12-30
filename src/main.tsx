import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'
import { ActionToast } from './components/ActionFeedback'

class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; dismissed?: boolean }> {
  state: { error: Error | null; dismissed?: boolean } = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error, dismissed: false }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[CrucibleFish UI ErrorBoundary]', error, info)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-[#0d0e11] p-6 text-center text-[#eceef2]">
          <div className="max-w-md rounded-2xl border border-amber-500/35 bg-[#15171c] p-6 shadow-xl">
            <h1 className="text-base font-semibold">Restore the studio</h1>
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
          {!this.state.dismissed && <ActionToast text="The studio couldn’t display this view. Try recovering the view or reload the page." onDismiss={() => this.setState({ dismissed: true })} />}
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
