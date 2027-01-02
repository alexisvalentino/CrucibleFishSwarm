import { useEffect, useRef, useState } from 'react'
import { echarts } from './echarts-setup'
import type { ChartResult } from '../charts/spec'
import { chartSource, SOURCES } from './workspace-sources'

/** Converts a table to CSV text. Values are quoted; a leading = + - @ is neutralised so a spreadsheet will not run it. */
export function toCsv(t: ChartResult['table']): string {
  const cell = (v: string | number) => {
    let s = String(v)
    if (/^[=+\-@]/.test(s) && typeof v === 'string') s = `'${s}`
    return `"${s.replace(/"/g, '""')}"`
  }
  return [t.columns, ...t.rows].map((r) => r.map(cell).join(',')).join('\r\n')
}

export function ChartCard({ chart, height = 340, compact = false }: { chart: ChartResult; height?: number; compact?: boolean }) {
  const source = chartSource(chart)
  const el = useRef<HTMLDivElement>(null)
  const inst = useRef<ReturnType<typeof echarts.init> | null>(null)
  const [showTable, setShowTable] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [expanded, setExpanded] = useState(false)
  useEffect(() => { if (expanded) dialog.current?.showModal() }, [expanded])

  useEffect(() => {
    if (!el.current) return
    const c = echarts.init(el.current, undefined, { renderer: 'canvas' })
    inst.current = c
    const ro = new ResizeObserver(() => c.resize())
    ro.observe(el.current)
    return () => { ro.disconnect(); c.dispose(); inst.current = null }
  }, [])

  useEffect(() => {
    inst.current?.setOption(chart.option as never, true)
  }, [chart])

  const savePng = () => {
    const url = inst.current?.getDataURL({ type: 'png', pixelRatio: 2, backgroundColor: '#fff' })
    if (!url) return
    const a = document.createElement('a')
    a.href = url
    a.download = `${chart.type}.png`
    a.click()
  }
  const saveCsv = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([toCsv(chart.table)], { type: 'text/csv' }))
    a.download = `${chart.type}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <section className={`card chart ${compact ? 'compact' : ''}`} aria-label={chart.title}>
      <header>
        <div>
          <h3>{chart.title}</h3>
          {!compact && <p className="muted">{chart.question}</p>}
        </div>
        <div className="chart-tools">
          <span className={`source-badge source-${source}`} title={SOURCES[source].meaning}>{SOURCES[source].label}</span>
          {!compact && (
            <>
              <button className="ghost" onClick={() => setShowTable((s) => !s)}>{showTable ? 'Chart' : 'Table'}</button>
              {!showTable && <button className="ghost" onClick={() => setExpanded(true)}>Expand</button>}
              {!showTable && <button className="ghost" title="Download chart image" onClick={savePng}>PNG</button>}
              <button className="ghost" title="Download all rows" onClick={saveCsv}>CSV</button>
            </>
          )}
        </div>
      </header>
      {expanded && <dialog className="chart-dialog" ref={dialog} aria-label={chart.title} onClose={() => setExpanded(false)}>
        <button className="ghost" onClick={() => dialog.current?.close()}>Close</button>
        <ChartCard chart={chart} compact height={Math.max(420, height, window.innerHeight * .65)} />
      </dialog>}
      <div className="plot-scroll" hidden={showTable}><div ref={el} className="chart-body" style={{
        height: chart.type.startsWith('study_') && chart.type !== 'study_paths' ? Math.max(height, chart.table.rows.length * 26 + 80) : height,
        minWidth: chart.type === 'study_paths' ? 960 : ['trait_radar', 'churn_heatmap', 'archetype_retention', 'case_map'].includes(chart.type) ? 620 : undefined,
      }} role="img" aria-label={`${chart.title}. ${chart.question}`} /></div>
      {showTable && (
        <div className="table-wrap" style={{ maxHeight: height }}>
          <table>
            <thead><tr>{chart.table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>{chart.table.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{String(v)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      <footer>
        <p className="caveat">{chart.caveat}</p>
        {!compact && <details className="source"><summary>Data sources</summary>{chart.source.join(', ')}</details>}
      </footer>
    </section>
  )
}
