import type { Stroke } from './strokeRecorder'

export const INK_COLOR = '#0f172a'
export const INK_WIDTH = 4

export type RenderOptions = {
  dpr: number
  /** Side of the (square) drawing area in CSS px. */
  size: number
  /** Factor from recorded coordinates to display ones (display size / recorded size); default 1. */
  scale?: number
  /** Draw only points recorded up to this time (ms since the first touch); default: everything. */
  upToT?: number
}

/** Clears the canvas and draws the strokes, optionally scaled and cut at a time (for replay). */
export function renderStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], options: RenderOptions): void {
  const { dpr, size, scale = 1, upToT = Infinity } = options
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = INK_WIDTH
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const stroke of strokes) {
    const points = stroke.points.filter((p) => p.t <= upToT)
    if (points.length === 0) continue
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * scale, p.y * scale) : ctx.lineTo(p.x * scale, p.y * scale)))
    // A single point is drawn as a dot thanks to the round cap.
    if (points.length === 1) ctx.lineTo(points[0].x * scale, points[0].y * scale)
    ctx.stroke()
  }
}
