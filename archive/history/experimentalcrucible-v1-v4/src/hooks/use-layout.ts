import { useEffect, useState } from 'react'

/** What the workbench shows on screens 1024px and wider. Narrower screens use the Results / Idea tabs. */
export type LayoutMode = 'split' | 'charts' | 'panel'

export interface Layout {
  mode: LayoutMode
  /** Side panel width in px; undefined means the default share of the window. */
  panelWidth?: number
  /** Share of the chart area given to the adoption chart, 0.3 to 0.8. */
  topShare: number
}

/** Narrowest the side panel fits without clipping its two-column fields. */
export const PANEL_MIN = 360
/** The charts keep at least this much width beside the panel. */
export const CHARTS_MIN = 360
export const TOP_MIN = 0.3
export const TOP_MAX = 0.8
const DEFAULT: Layout = { mode: 'split', topShare: 0.6 }
const KEY = 'cruciblefish.layout'

function load(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Layout> | null
    if (!raw) return DEFAULT
    const mode = raw.mode === 'charts' || raw.mode === 'panel' ? raw.mode : 'split'
    const panelWidth = typeof raw.panelWidth === 'number' && Number.isFinite(raw.panelWidth) ? Math.max(PANEL_MIN, raw.panelWidth) : undefined
    const topShare = typeof raw.topShare === 'number' && Number.isFinite(raw.topShare) ? clampTop(raw.topShare) : DEFAULT.topShare
    return { mode, panelWidth, topShare }
  } catch {
    return DEFAULT
  }
}

export const clampTop = (v: number) => Math.min(TOP_MAX, Math.max(TOP_MIN, v))

/** Layout choices, kept in this browser so the workbench reopens the way it was left. */
export function useLayout() {
  const [layout, setLayout] = useState<Layout>(load)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(layout))
    } catch {
      // Storage full or blocked: the layout still works for this visit.
    }
  }, [layout])
  return {
    layout,
    setMode: (mode: LayoutMode) => setLayout((l) => ({ ...l, mode })),
    setPanelWidth: (panelWidth: number | undefined) => setLayout((l) => ({ ...l, panelWidth })),
    setTopShare: (v: number | undefined) => setLayout((l) => ({ ...l, topShare: v === undefined ? DEFAULT.topShare : clampTop(v) })),
    reset: () => setLayout(DEFAULT),
  }
}
