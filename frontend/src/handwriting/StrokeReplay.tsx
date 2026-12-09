import { useCallback, useEffect, useRef } from 'react'
import { useT } from '../i18n/context'
import { renderStrokes } from './renderStrokes'
import type { Stroke } from './strokeRecorder'
import type { HandwritingSample } from '../types/sample'

const DISPLAY_SIZE = 320

const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

type Props = {
  strokes: Stroke[]
  canvas: HandwritingSample['canvas']
  /** Replay on mount and whenever `replayKey` changes. */
  autoPlay?: boolean
  replayKey?: number
  /** Playback speed factor (1 = recorded timing). */
  speed?: number
  /** Show the finished sample with coloured, numbered strokes and direction arrows. */
  annotated?: boolean
}

/** Read-only view of a recorded sample; the replay button replays the strokes in their real timing. */
export default function StrokeReplay({ strokes, canvas, autoPlay = false, replayKey = 0, speed = 1, annotated = false }: Props) {
  const { t } = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frame = useRef<number | null>(null)
  const speedRef = useRef(speed)
  const dpr = window.devicePixelRatio || 1
  const scale = DISPLAY_SIZE / canvas.width_css_px
  const duration = Math.max(0, ...strokes.flatMap((s) => s.points.map((p) => p.t)))

  const draw = useCallback(
    (upToT?: number) => {
      const ctx = canvasRef.current?.getContext('2d') // null in jsdom
      if (ctx) renderStrokes(ctx, strokes, { dpr, size: DISPLAY_SIZE, scale, upToT, annotate: annotated && upToT === undefined })
    },
    [strokes, dpr, scale, annotated],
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
    draw(autoPlay ? -1 : undefined) // about to replay: start from a blank canvas instead of flashing the result
    return stop
  }, [dpr, draw, autoPlay])

  useEffect(() => {
    speedRef.current = speed
  }, [speed])

  const replay = useCallback(() => {
    stop()
    if (prefersReducedMotion()) {
      draw()
      return
    }
    const start = performance.now()
    const step = (now: number) => {
      const elapsed = (now - start) * speedRef.current
      draw(elapsed)
      if (elapsed < duration) {
        frame.current = requestAnimationFrame(step)
      } else {
        frame.current = null
        if (annotated) draw() // finished: show the numbers and arrows
      }
    }
    frame.current = requestAnimationFrame(step)
  }, [draw, duration, annotated])

  useEffect(() => {
    if (autoPlay) replay()
  }, [autoPlay, replayKey, replay])

  return (
    <div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t.common.sampleReplayAria}
        className="rounded-2xl bg-white shadow"
        style={{ width: DISPLAY_SIZE, height: DISPLAY_SIZE }}
      />
      <button
        type="button"
        onClick={replay}
        className="mt-3 rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50"
      >
        {t.common.replay}
      </button>
    </div>
  )
}
