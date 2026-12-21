// The drawing plan of the territory picture the admin shares on WhatsApp: OSM
// tiles framing the whole territory, its outline, every block with its number,
// a header with who holds it and since when. This module decides every number
// in that picture -- framing, tile list, pixel positions, label text, file
// name -- and hands the result to the native Canvas code as plain data. The
// native side only draws; it computes nothing.
//
// The maths is ported from `admin/src/renderer/map/territoryImage.ts` on
// purpose (duplicated, not imported): the two clients ship separately and must
// not share a module across the package boundary.
//
// Pure module: no react-native, no HTTP, no storage.
import type { LatLng } from './models';
import { territoryNumber } from './models';

const TILE_SIZE = 256;
const MAX_ZOOM = 19;
const MIN_ZOOM = 1;
const MAP_WIDTH = 1200;
const MAP_HEIGHT = 900;
const MAP_MARGIN = 60;
const HEADER_HEIGHT = 96;
const ATTRIBUTION = '© OpenStreetMap';

const tileUrl = (z: number, x: number, y: number): string =>
  `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** A position in world pixels at some zoom (Web Mercator, origin top-left). */
export interface WorldPoint {
  readonly x: number;
  readonly y: number;
}

/** A point on the image, in pixels, origin top-left. */
export interface ImagePoint {
  readonly x: number;
  readonly y: number;
}

export function projectToWorld(point: LatLng, zoom: number): WorldPoint {
  const scale = TILE_SIZE * 2 ** zoom;
  const sin = Math.sin((point.lat * Math.PI) / 180);
  return {
    x: ((point.lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

export interface Framing {
  readonly zoom: number;
  /** World pixel shown at the map's top-left corner. */
  readonly originX: number;
  readonly originY: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The largest whole zoom at which every point fits in `width`x`height` with
 * `margin` pixels free on each side, centred on the points' bounding box.
 */
export function frameTerritory(
  points: readonly LatLng[],
  width: number,
  height: number,
  margin: number,
): Framing {
  const fits = (zoom: number): Framing | null => {
    const world = points.map((point) => projectToWorld(point, zoom));
    const minX = Math.min(...world.map((p) => p.x));
    const maxX = Math.max(...world.map((p) => p.x));
    const minY = Math.min(...world.map((p) => p.y));
    const maxY = Math.max(...world.map((p) => p.y));
    if (maxX - minX > width - 2 * margin || maxY - minY > height - 2 * margin) return null;
    return {
      zoom,
      originX: (minX + maxX) / 2 - width / 2,
      originY: (minY + maxY) / 2 - height / 2,
      width,
      height,
    };
  };
  for (let zoom = MAX_ZOOM; zoom > MIN_ZOOM; zoom -= 1) {
    const framing = fits(zoom);
    if (framing !== null) return framing;
  }
  return fits(MIN_ZOOM) ?? { zoom: MIN_ZOOM, originX: 0, originY: 0, width, height };
}

export interface TileRef {
  readonly url: string;
  /** Where the tile's top-left corner lands on the map area, in pixels. */
  readonly dx: number;
  readonly dy: number;
}

/** Only the tiles the map shows -- the OSM usage policy asks for no more. */
export function tilesFor(framing: Framing): TileRef[] {
  const count = 2 ** framing.zoom;
  const first = (origin: number): number => Math.floor(origin / TILE_SIZE);
  const last = (origin: number, size: number): number =>
    Math.floor((origin + size - 1) / TILE_SIZE);
  const tiles: TileRef[] = [];
  for (
    let ty = Math.max(0, first(framing.originY));
    ty <= last(framing.originY, framing.height);
    ty += 1
  ) {
    if (ty >= count) break;
    for (let tx = first(framing.originX); tx <= last(framing.originX, framing.width); tx += 1) {
      tiles.push({
        // The world wraps horizontally.
        url: tileUrl(framing.zoom, ((tx % count) + count) % count, ty),
        dx: tx * TILE_SIZE - framing.originX,
        dy: ty * TILE_SIZE - framing.originY,
      });
    }
  }
  return tiles;
}

export function toMapPixel(point: LatLng, framing: Framing): ImagePoint {
  const world = projectToWorld(point, framing.zoom);
  return { x: world.x - framing.originX, y: world.y - framing.originY };
}

/** Where a block's number is written: its area centroid (bbox centre if degenerate). */
export function labelPoint(ring: readonly LatLng[]): LatLng {
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const cross = a.lng * b.lat - b.lng * a.lat;
    area += cross;
    cx += (a.lng + b.lng) * cross;
    cy += (a.lat + b.lat) * cross;
  }
  if (Math.abs(area) > 1e-18) return { lat: cy / (3 * area), lng: cx / (3 * area) };
  const lats = ring.map((p) => p.lat);
  const lngs = ring.map((p) => p.lng);
  return {
    lat: (Math.min(...lats) + Math.max(...lats)) / 2,
    lng: (Math.min(...lngs) + Math.max(...lngs)) / 2,
  };
}

/** "Centro - N5" -> "Centro": the trailing number is shown on its own. */
export function territoryAreaName(name: string): string {
  const stripped = name.replace(/[\s\-–—]*N?\s*\d+\s*$/i, '').trim();
  return stripped === '' ? name.trim() : stripped;
}

/** Local date as dd/mm/aaaa, from the calendar digits of the device's clock. */
export function formatImageDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

export interface TerritoryImageHeader {
  readonly title: string;
  readonly leader: string;
  readonly since: string;
}

export function imageHeader(
  territoryName: string,
  leaderName: string,
  startedAt: Date,
): TerritoryImageHeader {
  const number = territoryNumber(territoryName);
  const area = territoryAreaName(territoryName);
  return {
    title: number === null ? territoryName.trim() : `Território ${number} · ${area}`,
    leader: `Dirigente: ${leaderName}`,
    since: `Início: ${formatImageDate(startedAt)}`,
  };
}

export function suggestedImageFileName(territoryName: string): string {
  const number = territoryNumber(territoryName);
  if (number !== null) return `territorio-${number}.png`;
  const slug = territoryName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `territorio-${slug === '' ? 'mapa' : slug}.png`;
}

export interface TerritoryImageInput {
  readonly territoryName: string;
  readonly boundary: readonly LatLng[];
  readonly blocks: readonly { readonly number: number; readonly polygon: readonly LatLng[] }[];
  readonly leaderName: string;
  readonly startedAt: Date;
}

export interface TerritoryImagePlan {
  readonly width: number;
  /** `headerHeight + mapHeight`. */
  readonly height: number;
  readonly headerHeight: number;
  /**
   * Everything below in map coordinates; the native side offsets it by
   * `headerHeight` when it draws on the full image.
   */
  readonly mapHeight: number;
  readonly header: { readonly title: string; readonly leader: string; readonly since: string };
  /** `dx`/`dy`: top-left of the 256 px tile, in map-area pixels. */
  readonly tiles: readonly { readonly url: string; readonly dx: number; readonly dy: number }[];
  /** Map-area pixels. */
  readonly boundary: readonly ImagePoint[];
  readonly blocks: readonly {
    readonly label: string;
    readonly outline: readonly ImagePoint[];
    readonly labelAt: ImagePoint;
  }[];
  readonly attribution: string;
  readonly fileName: string;
}

/**
 * The full drawing plan of the territory picture. The framing covers the
 * boundary and every block, so no block is cut off at the edge.
 */
export function territoryImagePlan(input: TerritoryImageInput): TerritoryImagePlan {
  const points = [...input.boundary, ...input.blocks.flatMap((block) => block.polygon)];
  const framing = frameTerritory(points, MAP_WIDTH, MAP_HEIGHT, MAP_MARGIN);
  return {
    width: MAP_WIDTH,
    height: HEADER_HEIGHT + MAP_HEIGHT,
    headerHeight: HEADER_HEIGHT,
    mapHeight: MAP_HEIGHT,
    header: imageHeader(input.territoryName, input.leaderName, input.startedAt),
    tiles: tilesFor(framing),
    boundary: input.boundary.map((point) => toMapPixel(point, framing)),
    blocks: input.blocks.map((block) => ({
      label: String(block.number),
      outline: block.polygon.map((point) => toMapPixel(point, framing)),
      labelAt: toMapPixel(labelPoint(block.polygon), framing),
    })),
    attribution: ATTRIBUTION,
    fileName: suggestedImageFileName(input.territoryName),
  };
}
