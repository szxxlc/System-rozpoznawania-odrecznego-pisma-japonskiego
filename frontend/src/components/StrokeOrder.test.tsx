import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import StrokeOrder from './StrokeOrder'
import { renderIn } from '../test-helpers'

describe('StrokeOrder', () => {
  it('shows the KanjiVG diagram with attribution links', () => {
    renderIn(<StrokeOrder classId={0} />)
    const img = screen.getByRole('img', { name: 'Kolejność kresek znaku あ' })
    expect(img).toHaveAttribute('src', '/kanjivg/03042.svg')
    expect(screen.getByRole('link', { name: 'KanjiVG' })).toHaveAttribute('href', 'https://kanjivg.tagaini.net')
    expect(screen.getByRole('link', { name: '(CC BY-SA 3.0)' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by-sa/3.0/',
    )
  })
})
