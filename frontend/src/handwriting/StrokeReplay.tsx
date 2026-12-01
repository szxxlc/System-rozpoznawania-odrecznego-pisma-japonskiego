import { useCallback, useEffect, useRef } from 'react'
import { renderStrokes } from './renderStrokes'
import type { Stroke } from './strokeRecorder'
import type { HandwritingSample } from '../types/sample'

const DISPLAY_SIZE = 320

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type Props = { strokes: Stroke[]; canvas: HandwritingSample['canvas'] }

/** Read-only view of a recorded sample; "Odtwórz" replays the strokes in their real timing. */
export default function StrokeReplay({ strokes, canvas }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frame = useRef<number | null>(null)
  const dpr = window.devicePixelRatio || 1
  const scale = DISPLAY_SIZE / canvas.width_css_px
  const duration = Math.max(0, ...strokes.flatMap((s) => s.points.map((p) => p.t)))

  const draw = useCallback(
    (upToT?: number) => {
      const ctx = canvasRef.current?.getContext('2d') // null in jsdom
      if (ctx) renderStrokes(ctx, strokes, { dpr, size: DISPLAY_SIZE, scale, upToT })
    },
    [strokes, dpr, scale],
  )

  const stop = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
  }

  useEffect(() => {
    const element = canvasRef.current
    if (element) {
      element.width = Math.round(DISPLAY_SIZE * dpr)
      element.height = Math.round(DISPLAY_SIZE * dpr)
    }
    draw()
    return stop
  }, [dpr, draw])

  const replay = () => {
    stop()
    if (prefersReducedMotion()) {
      draw()
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const elapsed = now - start
      draw(elapsed)
      frame.current = elapsed < duration ? requestAnimationFrame(step) : null
    }
    frame.current = requestAnimationFrame(step)
  }

  return (
    <div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Zapis próbki"
        className="rounded-2xl bg-white shadow"
        style={{ width: DISPLAY_SIZE, height: DISPLAY_SIZE }}
      />
      <button
        type="button"
        onClick={replay}
        className="mt-3 rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50"
      >
        Odtwórz
      </button>
    </div>
  )
}
