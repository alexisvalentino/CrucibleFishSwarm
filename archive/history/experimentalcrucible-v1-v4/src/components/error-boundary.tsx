import { Component, type ErrorInfo, type ReactNode } from 'react'

/** Shows a recovery screen instead of a blank page if rendering fails. Saved runs stay in localStorage. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CrucibleFish crashed', error, info.componentStack)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div role="alert" className="grid h-full place-items-center bg-tv-panel p-6">
        <div className="max-w-md rounded-md border border-tv-border bg-white p-5 text-[13px] text-tv-ink-2">
          <h1 className="text-[15px] font-semibold text-tv-ink">Something went wrong</h1>
          <p className="mt-2">The page hit an error and stopped. Your saved runs are kept in this browser and will be there after a reload.</p>
          <p className="num mt-2 break-words rounded-sm bg-tv-panel px-2 py-1 text-[11px] text-tv-ink-3">{this.state.error.message}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-3 h-8 rounded bg-tv-blue px-3 text-[12px] font-medium text-white hover:bg-tv-blue-hover"
          >
            Reload
          </button>
        </div>
      </div>
    )
  }
}
