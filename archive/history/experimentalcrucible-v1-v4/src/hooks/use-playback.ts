import { useCallback, useEffect, useRef, useState } from 'react'

const MS_PER_DAY = 260

/** True when the person asked their system for less motion. Playback then jumps to the end and stays still. */
export const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/**
 * Replays a finished run day by day. Playback only reveals numbers that already exist: it never runs the
 * simulation. `day` is undefined when not replaying, and the charts then show the whole run.
 */
export function usePlayback(last: number) {
  const [day, setDay] = useState<number>()
  const [playing, setPlaying] = useState(false)
  const raf = useRef<number | undefined>(undefined)
  const t0 = useRef(0)
  const from = useRef(0)

  const stop = useCallback(() => {
    if (raf.current !== undefined) cancelAnimationFrame(raf.current)
    raf.current = undefined
    setPlaying(false)
  }, [])

  const play = useCallback(() => {
    if (prefersReducedMotion()) {
      setDay(undefined)
      return
    }
    // Starting at the end (or not started) begins again from day 0.
    from.current = day === undefined || day >= last ? 0 : day
    t0.current = performance.now()
    setDay(from.current)
    setPlaying(true)
  }, [day, last])

  useEffect(() => {
    if (!playing) return
    const tick = (now: number) => {
      const d = Math.min(last, from.current + Math.floor((now - t0.current) / MS_PER_DAY))
      setDay(d)
      if (d >= last) {
        raf.current = undefined
        setPlaying(false)
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => {
      if (raf.current !== undefined) cancelAnimationFrame(raf.current)
    }
  }, [playing, last])

  /** Drag to a day: pauses and shows the run up to it. */
  const seek = useCallback(
    (d: number) => {
      stop()
      setDay(Math.max(0, Math.min(last, d)))
    },
    [stop, last],
  )
  /** Back to showing the whole run. */
  const reset = useCallback(() => {
    stop()
    setDay(undefined)
  }, [stop])

  return { day, playing, play, pause: stop, seek, reset }
}
