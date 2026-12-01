import schema from '@shared/sample.schema.json'
import { describe, expect, it } from 'vitest'
import { classSetVersion, classes } from './classes'
import { consentVersion } from './consent'
import type { Drawing } from './handwriting/HandwritingCanvas'
import { buildSample } from './sample'
import type { Writer } from './writer'

const drawing: Drawing = {
  strokes: [{ points: [{ x: 1, y: 2, t: 0, p: 0.5 }, { x: 3, y: 4, t: 10, p: 0.5 }] }],
  canvas: { width_css_px: 360, height_css_px: 360, device_pixel_ratio: 2 },
  pointerType: 'pen',
  clearCount: 2,
}
const writer: Writer = {
  writer_id: '11111111-1111-4111-8111-111111111111',
  consent_version: consentVersion,
  accepted_at: '2026-01-01T00:00:00.000Z',
  consent_recorded: true,
  writer_info: { handedness: 'left', japanese_level: null },
}
const base = {
  drawing,
  kanaClass: classes[0],
  writer,
  strokeOrderShown: false,
  sessionId: '22222222-2222-4222-8222-222222222222',
  sampleId: '33333333-3333-4333-8333-333333333333',
  createdAt: '2026-01-02T00:00:00.000Z',
}

describe('buildSample', () => {
  it('contains every field the schema requires, and only known ones', () => {
    const sample = buildSample({ ...base, mode: 'exercise' })
    expect(Object.keys(sample)).toEqual(expect.arrayContaining(schema.required))
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(Object.keys(sample)))
    for (const key of ['task', 'device', 'canvas'] as const) {
      const { required, properties } = schema.properties[key]
      expect(Object.keys(sample[key])).toEqual(expect.arrayContaining(required))
      expect(Object.keys(properties)).toEqual(expect.arrayContaining(Object.keys(sample[key])))
    }
    expect(schema.properties.task.properties.mode.enum).toContain(sample.task.mode)
    expect(schema.properties.device.properties.pointer_type.enum).toContain(sample.device.pointer_type)
  })

  it('takes versions and identifiers from their sources', () => {
    const sample = buildSample({ ...base, mode: 'exercise' })
    expect(sample.schema_version).toBe(schema.properties.schema_version.enum.at(-1))
    expect(sample.class_set_version).toBe(classSetVersion)
    expect(sample.consent_version).toBe(consentVersion)
    expect(sample.app_version).toBeTruthy()
    expect(sample.writer_id).toBe(writer.writer_id)
    expect(sample.session_id).toBe(base.sessionId)
    expect(sample.sample_id).toBe(base.sampleId)
    expect(sample.created_at).toBe(base.createdAt)
  })

  it('passes writer_info, canvas, strokes and clear_count through', () => {
    const sample = buildSample({ ...base, mode: 'exercise' })
    expect(sample.writer_info).toEqual(writer.writer_info)
    expect(sample.canvas).toEqual(drawing.canvas)
    expect(sample.strokes).toEqual(drawing.strokes)
    expect(sample.clear_count).toBe(2)
  })

  it('merges the pointer type with the device info', () => {
    const { device } = buildSample({ ...base, mode: 'exercise' })
    expect(device.pointer_type).toBe('pen')
    expect(device.user_agent).toBe(navigator.userAgent || null)
    expect(device).toHaveProperty('platform')
  })

  it('marks exercise as written from memory and collection as copied', () => {
    expect(buildSample({ ...base, mode: 'exercise' }).task).toEqual({
      expected_class_id: classes[0].id,
      expected_character: classes[0].character,
      mode: 'exercise',
      reference_glyph_shown: false,
      stroke_order_shown: false,
    })
    const collection = buildSample({ ...base, mode: 'collection' }).task
    expect(collection.mode).toBe('collection')
    expect(collection.reference_glyph_shown).toBe(true)
  })

  it('records whether the stroke order was shown', () => {
    expect(buildSample({ ...base, mode: 'collection', strokeOrderShown: true }).task.stroke_order_shown).toBe(true)
    expect(buildSample({ ...base, mode: 'collection', strokeOrderShown: false }).task.stroke_order_shown).toBe(false)
  })

  it('refuses an empty drawing or one without a pointer type', () => {
    expect(() => buildSample({ ...base, mode: 'exercise', drawing: { ...drawing, strokes: [] } })).toThrow()
    expect(() => buildSample({ ...base, mode: 'exercise', drawing: { ...drawing, pointerType: null } })).toThrow()
  })
})
