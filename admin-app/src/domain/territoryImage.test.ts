// The drawing plan of the territory picture. Tested here, not through the
// native Canvas code that draws it: the plan is where every number is decided,
// and the native side only paints what it is given.
import type { LatLng } from './models';
import {
  type TerritoryImageInput,
  suggestedImageFileName,
  territoryImagePlan,
} from './territoryImage';

const SQUARE: LatLng[] = [
  { lat: -23.5, lng: -46.6 },
  { lat: -23.5, lng: -46.4 },
  { lat: -23.3, lng: -46.4 },
  { lat: -23.3, lng: -46.6 },
];

const SMALL_BLOCK: LatLng[] = [
  { lat: -23.42, lng: -46.52 },
  { lat: -23.42, lng: -46.5 },
  { lat: -23.4, lng: -46.5 },
  { lat: -23.4, lng: -46.52 },
];

const FAR_BLOCK: LatLng[] = [
  { lat: -23.32, lng: -46.42 },
  { lat: -23.32, lng: -46.41 },
  { lat: -23.31, lng: -46.41 },
  { lat: -23.31, lng: -46.42 },
];

function makeInput(overrides: Partial<TerritoryImageInput> = {}): TerritoryImageInput {
  return {
    territoryName: 'Centro - N5',
    boundary: SQUARE,
    blocks: [
      { number: 1, polygon: SMALL_BLOCK },
      { number: 2, polygon: FAR_BLOCK },
    ],
    leaderName: 'Ana Souza',
    startedAt: new Date(2026, 0, 5),
    ...overrides,
  };
}

describe('territoryImagePlan', () => {
  it('keeps the boundary and every block inside the 60 px margin of the map area', () => {
    const plan = territoryImagePlan(makeInput());

    expect(plan.width).toBe(1200);
    expect(plan.height).toBe(996);
    const points = [...plan.boundary, ...plan.blocks.flatMap((block) => block.outline)];
    for (const { x, y } of points) {
      expect(x).toBeGreaterThanOrEqual(60 - 1e-6);
      expect(x).toBeLessThanOrEqual(1140 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(60 - 1e-6);
      expect(y).toBeLessThanOrEqual(840 + 1e-6);
    }
  });

  it('places tiles that cover every pixel of the map area', () => {
    const plan = territoryImagePlan(makeInput());

    for (let y = 0; y < 900; y += 50) {
      for (let x = 0; x < 1200; x += 50) {
        const covered = plan.tiles.some(
          (tile) => x >= tile.dx && x < tile.dx + 256 && y >= tile.dy && y < tile.dy + 256,
        );
        expect(covered).toBe(true);
      }
    }
  });

  it('writes the header with the number shown apart from the area name, or the whole name without one', () => {
    const withNumber = territoryImagePlan(makeInput());
    expect(withNumber.header).toEqual({
      title: 'Território 5 · Centro',
      leader: 'Dirigente: Ana Souza',
      since: 'Início: 05/01/2026',
    });

    const withoutNumber = territoryImagePlan(makeInput({ territoryName: '  Praça Nova  ' }));
    expect(withoutNumber.header.title).toBe('Praça Nova');
  });

  it('formats the start date as dd/mm/aaaa with two-digit day and month', () => {
    const plan = territoryImagePlan(makeInput({ startedAt: new Date(2026, 11, 31) }));

    expect(plan.header.since).toBe('Início: 31/12/2026');
  });

  it('names the file after the territory number, or after a slug of the name', () => {
    expect(suggestedImageFileName('Centro - N5')).toBe('territorio-5.png');
    expect(suggestedImageFileName('Cambé 3 - N1')).toBe('territorio-1.png');
    expect(suggestedImageFileName('Vila São José')).toBe('territorio-vila-sao-jose.png');
    expect(territoryImagePlan(makeInput()).fileName).toBe('territorio-5.png');
  });
});
