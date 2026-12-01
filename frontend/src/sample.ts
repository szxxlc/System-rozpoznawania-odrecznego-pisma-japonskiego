import schema from '@shared/sample.schema.json'
import { classSetVersion, type KanaClass } from './classes'
import { deviceInfo } from './device'
import type { Drawing } from './handwriting/HandwritingCanvas'
import type { HandwritingSample } from './types/sample'
import type { Writer } from './writer'

export type Mode = HandwritingSample['task']['mode']

/** The schema accepts old versions too; new samples always use the newest one (last in the enum). */
const schemaVersion = schema.properties.schema_version.enum.at(-1) as HandwritingSample['schema_version']

type BuildInput = {
  drawing: Drawing
  kanaClass: KanaClass
  mode: Mode
  /** Whether the stroke-order diagram was visible while writing. */
  strokeOrderShown: boolean
  writer: Writer
  sessionId: string
  sampleId: string
  createdAt: string
}

/** Assembles the sample sent to the API (see docs/kontrakt-danych.md for where each field comes from). */
export function buildSample({ drawing, kanaClass, mode, strokeOrderShown, writer, sessionId, sampleId, createdAt }: BuildInput): HandwritingSample {
  if (drawing.strokes.length === 0 || drawing.pointerType === null) {
    throw new Error('Cannot build a sample from an empty drawing')
  }
  return {
    schema_version: schemaVersion,
    sample_id: sampleId,
    session_id: sessionId,
    writer_id: writer.writer_id,
    created_at: createdAt,
    app_version: __APP_VERSION__,
    class_set_version: classSetVersion,
    consent_version: writer.consent_version,
    task: {
      expected_class_id: kanaClass.id,
      expected_character: kanaClass.character,
      mode,
      reference_glyph_shown: mode === 'collection',
      stroke_order_shown: strokeOrderShown,
    },
    device: { pointer_type: drawing.pointerType, ...deviceInfo() },
    canvas: drawing.canvas,
    strokes: drawing.strokes as HandwritingSample['strokes'],
    clear_count: drawing.clearCount,
    writer_info: writer.writer_info,
  }
}
