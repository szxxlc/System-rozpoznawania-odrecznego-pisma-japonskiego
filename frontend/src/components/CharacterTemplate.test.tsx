import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { classById, classes } from '../classes'
import CharacterTemplate from './CharacterTemplate'

describe('CharacterTemplate', () => {
  it('renders a hiragana class with an accessible label', () => {
    render(<CharacterTemplate classId={0} />)
    const el = screen.getByRole('img', { name: 'Wzorzec znaku あ (a)' })
    expect(el).toHaveTextContent('あ')
  })

  it('renders a katakana class with an accessible label', () => {
    const ka = classes.find((c) => c.script === 'katakana')!
    render(<CharacterTemplate classId={ka.id} />)
    expect(screen.getByRole('img', { name: `Wzorzec znaku ${ka.character} (${ka.romaji})` })).toHaveTextContent(ka.character)
  })

  it('uses the same box for every class', () => {
    render(<CharacterTemplate classId={0} size={100} />)
    expect(screen.getByRole('img')).toHaveStyle({ width: '100px', height: '100px' })
  })
})

describe('classById', () => {
  it('throws for an unknown id', () => {
    expect(() => classById(999)).toThrow('Unknown class id: 999')
  })
})
