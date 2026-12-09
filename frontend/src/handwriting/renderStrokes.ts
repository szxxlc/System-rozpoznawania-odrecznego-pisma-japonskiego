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
  /** Colour every stroke and mark it with its number and a direction arrow (for a finished sample). */
  annotate?: boolean
}

const STROKE_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#65a30d']
const MIN_ARROW_SPAN = 12 // display px between the points that define the direction of an arrow
const ARROW_SIZE = 9

type Pt = { x: number; y: number }

// A filled arrow head at `tip`, pointing along from -> tip; skipped when the stroke is too short to have a direction.
function drawArrowHead(ctx: CanvasRenderingContext2D, from: Pt, tip: Pt) {
  const angle = Math.atan2(tip.y - from.y, tip.x - from.x)
  ctx.beginPath()
  ctx.moveTo(tip.x, tip.y)
  for (const side of [-1, 1]) {
    ctx.lineTo(tip.x - ARROW_SIZE * Math.cos(angle - side * 0.45), tip.y - ARROW_SIZE * Math.sin(angle - side * 0.45))
  }
  ctx.closePath()
  ctx.fill()
}

function annotateStroke(ctx: CanvasRenderingContext2D, points: Pt[], number: number) {
  const first = points[0]
  const last = points[points.length - 1]
  const from = [...points].reverse().find((p) => Math.hypot(last.x - p.x, last.y - p.y) >= MIN_ARROW_SPAN)
  if (from) drawArrowHead(ctx, from, last)
  ctx.font = 'bold 14px sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(String(number), Math.max(8, first.x - 10), Math.max(8, first.y - 10))
}

/** Clears the canvas and draws the strokes, optionally scaled and cut at a time (for replay). */
export function renderStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[], options: RenderOptions): void {
  const { dpr, size, scale = 1, upToT = Infinity, annotate = false } = options
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size, size)
  ctx.strokeStyle = INK_COLOR
  ctx.lineWidth = INK_WIDTH
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  strokes.forEach((stroke, index) => {
    const points = stroke.points.filter((p) => p.t <= upToT)
    if (points.length === 0) return
    if (annotate) {
      ctx.strokeStyle = STROKE_COLORS[index % STROKE_COLORS.length]
      ctx.fillStyle = ctx.strokeStyle
    }
    ctx.beginPath()
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * scale, p.y * scale) : ctx.lineTo(p.x * scale, p.y * scale)))
    // A single point is drawn as a dot thanks to the round cap.
    if (points.length === 1) ctx.lineTo(points[0].x * scale, points[0].y * scale)
    ctx.stroke()
    if (annotate) annotateStroke(ctx, points.map((p) => ({ x: p.x * scale, y: p.y * scale })), index + 1)
  })
}
