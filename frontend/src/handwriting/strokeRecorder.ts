import type { HandwritingSample } from '../types/sample'

export type Point = HandwritingSample['strokes'][number]['points'][number]
// Looser than the schema type (which requires at least one point): a stroke under construction.
export type Stroke = { points: Point[] }
export type PointerType = HandwritingSample['device']['pointer_type']

// Limits from shared/sample.schema.json.
export const MAX_STROKES = 64
export const MAX_POINTS_PER_STROKE = 5000

export type CanvasSize = { width: number; height: number }

// One sample of a pointer, already in canvas CSS px (x, y) and in PointerEvent.timeStamp ms.
export type PointerInput = {
  pointerId: number
  pointerType: string
  isPrimary: boolean
  button: number
  x: number
  y: number
  timeStamp: number
  pressure: number
}

export type RecorderState = {
  strokes: Stroke[]
  // Fixed by the first stroke; other pointer types are ignored until clear().
  pointerType: PointerType | null
  // timeStamp of the first pointerdown of the sample.
  t0: number | null
  lastT: number
  activePointerId: number | null
}

export const initialState: RecorderState = {
  strokes: [],
  pointerType: null,
  t0: null,
  lastT: 0,
  activePointerId: null,
}

const isPointerType = (v: string): v is PointerType => v === 'mouse' || v === 'pen' || v === 'touch'

const inside = (x: number, y: number, { width, height }: CanvasSize) =>
  x >= 0 && x <= width && y >= 0 && y <= height

function toPoint(state: RecorderState, input: PointerInput): { point: Point; t: number } {
  const t = Math.max(input.timeStamp - (state.t0 ?? input.timeStamp), state.lastT)
  // Pressure is meaningful only for pens; mice report a constant, touch is unreliable.
  const p = input.pointerType === 'pen' ? Math.min(1, Math.max(0, input.pressure)) : null
  return { point: { x: input.x, y: input.y, t, p }, t }
}

export function startStroke(state: RecorderState, input: PointerInput, size: CanvasSize): RecorderState {
  if (state.activePointerId !== null) return state
  if (!input.isPrimary || input.button !== 0) return state
  if (!isPointerType(input.pointerType)) return state
  if (state.pointerType !== null && state.pointerType !== input.pointerType) return state
  if (state.strokes.length >= MAX_STROKES) return state
  if (!inside(input.x, input.y, size)) return state

  const base = { ...state, t0: state.t0 ?? input.timeStamp }
  const { point, t } = toPoint(base, input)
  return {
    ...base,
    strokes: [...state.strokes, { points: [point] }],
    pointerType: input.pointerType,
    lastT: t,
    activePointerId: input.pointerId,
  }
}

// Appends points of the active pointer. The first point outside the canvas is not recorded
// and ends the stroke; later points of that pointer are ignored until the next pointerdown.
export function addPoints(state: RecorderState, inputs: PointerInput[], size: CanvasSize): RecorderState {
  if (state.activePointerId === null) return state
  const stroke = state.strokes[state.strokes.length - 1]
  const points = [...stroke.points]
  const pointerId = state.activePointerId
  let lastT = state.lastT
  let activePointerId: number | null = pointerId

  for (const input of inputs) {
    if (input.pointerId !== pointerId) continue
    if (!inside(input.x, input.y, size)) {
      activePointerId = null
      break
    }
    if (points.length >= MAX_POINTS_PER_STROKE) break
    const { point, t } = toPoint({ ...state, lastT }, input)
    points.push(point)
    lastT = t
  }
  return { ...state, strokes: [...state.strokes.slice(0, -1), { points }], lastT, activePointerId }
}

export function endStroke(state: RecorderState, pointerId: number): RecorderState {
  return state.activePointerId === pointerId ? { ...state, activePointerId: null } : state
}

export function clear(): RecorderState {
  return initialState
}
