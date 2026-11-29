import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HandwritingSample } from '../types/sample'
import {
  addPoints,
  clear,
  endStroke,
  initialState,
  startStroke,
  type PointerInput,
  type PointerType,
  type RecorderState,
  type Stroke,
} from './strokeRecorder'

export type Drawing = {
  strokes: Stroke[]
  canvas: HandwritingSample['canvas']
  pointerType: PointerType | null
  clearCount: number
}

const MAX_CSS_SIZE = 360
const INK_COLOR = '#0f172a'
const INK_WIDTH = 4

const currentDpr = () => window.devicePixelRatio || 1

function toInput(e: PointerEvent, rect: DOMRect): PointerInput {
  return {
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    isPrimary: e.isPrimary,
    button: e.button,
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
    timeStamp: e.timeStamp,
    pressure: e.pressure,
  }
}

// getCoalescedEvents() is missing on older iOS Safari and in non-secure contexts.
function moveEvents(e: PointerEvent): PointerEvent[] {
  const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
  return coalesced.length > 0 ? coalesced : [e]
}

export default function HandwritingCanvas({ onChange }: { onChange?: (drawing: Drawing) => void }) {
  const wrapperRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const recorder = useRef<RecorderState>(initialState)
  const clearCount = useRef(0)
  const rect = useRef<DOMRect | null>(null)
  // The CSS size changes only on mount and on clear, never in the middle of a sample.
  const [cssSize, setCssSize] = useState(MAX_CSS_SIZE)
  const [dpr, setDpr] = useState(currentDpr)

  const measure = () => Math.min(MAX_CSS_SIZE, wrapperRef.current?.clientWidth || MAX_CSS_SIZE)

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d') // null in jsdom
    if (!canvas || !ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, cssSize, cssSize)
    ctx.strokeStyle = INK_COLOR
    ctx.lineWidth = INK_WIDTH
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    for (const { points } of recorder.current.strokes) {
      ctx.beginPath()
      points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      // A single point is drawn as a dot thanks to the round cap.
      if (points.length === 1) ctx.lineTo(points[0].x, points[0].y)
      ctx.stroke()
    }
  }, [cssSize, dpr])

  // Measuring the container needs the DOM, hence the one-off state update after mount.
  // oxlint-disable-next-line react/set-state-in-effect
  useLayoutEffect(() => setCssSize(measure()), [])

  // Resizing the backing store clears it, so redraw from the recorded points.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = Math.round(cssSize * dpr)
    canvas.height = Math.round(cssSize * dpr)
    draw()
  }, [cssSize, dpr, draw])

  // matchMedia fires once per change of the resolution, so re-arm it for the new value.
  useEffect(() => {
    const query = window.matchMedia?.(`(resolution: ${dpr}dppx)`)
    if (!query) return
    const onDprChange = () => setDpr(currentDpr())
    query.addEventListener('change', onDprChange, { once: true })
    return () => query.removeEventListener('change', onDprChange)
  }, [dpr])

  const emit = () =>
    onChange?.({
      strokes: recorder.current.strokes,
      canvas: { width_css_px: cssSize, height_css_px: cssSize, device_pixel_ratio: dpr },
      pointerType: recorder.current.pointerType,
      clearCount: clearCount.current,
    })

  const size = { width: cssSize, height: cssSize }

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const next = startStroke(recorder.current, toInput(e.nativeEvent, box), size)
    if (next === recorder.current) return
    rect.current = box
    recorder.current = next
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId)
    } catch {
      // Capture is best-effort: it throws NotFoundError when the pointer is already gone (e.g. a very
      // short tap on some devices). The stroke is still recorded, so keep drawing without it.
    }
    draw()
    emit()
  }

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (recorder.current.activePointerId === null || !rect.current) return
    const box = rect.current
    recorder.current = addPoints(recorder.current, moveEvents(e.nativeEvent).map((ev) => toInput(ev, box)), size)
    draw()
    emit()
  }

  const handleUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (recorder.current.activePointerId === null || !rect.current) return
    // No point is recorded here: the last pointermove already carries the final position, while
    // pointerup repeats it (and reports pressure 0 for pens).
    recorder.current = endStroke(recorder.current, e.pointerId)
    draw()
    emit()
  }

  const handleClear = () => {
    recorder.current = clear()
    clearCount.current += 1
    rect.current = null
    const next = measure()
    setCssSize(next)
    draw() // the size may stay the same, so the effect alone would not wipe the canvas
    onChange?.({
      strokes: [],
      canvas: { width_css_px: next, height_css_px: next, device_pixel_ratio: dpr },
      pointerType: null,
      clearCount: clearCount.current,
    })
  }

  return (
    <div ref={wrapperRef} className="w-full" style={{ maxWidth: MAX_CSS_SIZE }}>
      <canvas
        ref={canvasRef}
        aria-label="Pole do pisania znaku"
        role="img"
        className="touch-none select-none rounded-2xl bg-white shadow"
        style={{ width: cssSize, height: cssSize, WebkitTouchCallout: 'none' }}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleUp}
        onLostPointerCapture={handleUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      <button
        type="button"
        onClick={handleClear}
        className="mt-3 rounded-xl border border-slate-900 px-4 py-2 font-medium hover:bg-white/50"
      >
        Wyczyść
      </button>
    </div>
  )
}
