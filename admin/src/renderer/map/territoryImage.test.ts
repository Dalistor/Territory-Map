import { describe, expect, it } from 'vitest'
import { frameTerritory, suggestedImageFileName, toMapPixel } from './territoryImage'

describe('frameTerritory', () => {
  it('keeps every point inside the map with the margin, at the largest zoom that fits', () => {
    const points = [
      { lat: -23.31, lng: -51.17 },
      { lat: -23.3, lng: -51.15 },
      { lat: -23.32, lng: -51.16 }
    ]
    const framing = frameTerritory(points, 1200, 900, 60)
    for (const point of points) {
      const { x, y } = toMapPixel(point, framing)
      expect(x).toBeGreaterThanOrEqual(60 - 1e-6)
      expect(x).toBeLessThanOrEqual(1200 - 60 + 1e-6)
      expect(y).toBeGreaterThanOrEqual(60 - 1e-6)
      expect(y).toBeLessThanOrEqual(900 - 60 + 1e-6)
    }
    const tighter = frameTerritory(points, 1200 / 2 ** 1, 900 / 2 ** 1, 60)
    expect(tighter.zoom).toBeLessThan(framing.zoom)
  })
})

describe('suggestedImageFileName', () => {
  it('uses the territory number, or a slug of the name without one', () => {
    expect(suggestedImageFileName('Centro - N5')).toBe('territorio-5.png')
    expect(suggestedImageFileName('Jardim São José')).toBe('territorio-jardim-sao-jose.png')
  })
})
