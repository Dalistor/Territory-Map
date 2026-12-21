// The picture of a designated territory that the admin pastes into WhatsApp:
// OSM tiles framing the whole territory, its outline, every block with its
// number, and a header with who has it and since when.
//
// Drawn in the renderer on an off-DOM canvas (the CSP already allows the OSM
// tile host). The maths -- framing, tile list, projection, header text, file
// name -- is pure and lives at the top; the canvas and `Image` work is at the
// bottom and is the only part that needs a browser.
import type { LatLng } from '../../shared/geo'
import type { Block } from '../../shared/models'
import { territoryNumber } from '../../shared/models'
import { formatDate } from '../formatDate'

const TILE_SIZE = 256
const MAX_ZOOM = 19
const MIN_ZOOM = 1
const MAP_WIDTH = 1200
const MAP_HEIGHT = 900
const MAP_MARGIN = 60
const HEADER_HEIGHT = 96
const TILE_URL = (z: number, x: number, y: number): string =>
  `https://tile.openstreetmap.org/${z}/${x}/${y}.png`

/** A position in world pixels at some zoom (Web Mercator, origin top-left). */
export interface WorldPoint {
  readonly x: number
  readonly y: number
}

export function projectToWorld(point: LatLng, zoom: number): WorldPoint {
  const scale = TILE_SIZE * 2 ** zoom
  const sin = Math.sin((point.lat * Math.PI) / 180)
  return {
    x: ((point.lng + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale
  }
}

export interface Framing {
  readonly zoom: number
  /** World pixel shown at the map's top-left corner. */
  readonly originX: number
  readonly originY: number
  readonly width: number
  readonly height: number
}

/**
 * The largest whole zoom at which every point fits in `width`x`height` with
 * `margin` pixels free on each side, centred on the points' bounding box.
 */
export function frameTerritory(
  points: readonly LatLng[],
  width: number,
  height: number,
  margin: number
): Framing {
  const fits = (zoom: number): Framing | null => {
    const world = points.map((point) => projectToWorld(point, zoom))
    const minX = Math.min(...world.map((p) => p.x))
    const maxX = Math.max(...world.map((p) => p.x))
    const minY = Math.min(...world.map((p) => p.y))
    const maxY = Math.max(...world.map((p) => p.y))
    if (maxX - minX > width - 2 * margin || maxY - minY > height - 2 * margin) return null
    return {
      zoom,
      originX: (minX + maxX) / 2 - width / 2,
      originY: (minY + maxY) / 2 - height / 2,
      width,
      height
    }
  }
  for (let zoom = MAX_ZOOM; zoom > MIN_ZOOM; zoom -= 1) {
    const framing = fits(zoom)
    if (framing !== null) return framing
  }
  return fits(MIN_ZOOM) ?? { zoom: MIN_ZOOM, originX: 0, originY: 0, width, height }
}

export interface TileRef {
  readonly z: number
  readonly x: number
  readonly y: number
  /** Where the tile's top-left corner lands on the map, in pixels. */
  readonly dx: number
  readonly dy: number
}

/** Only the tiles the map shows -- the OSM usage policy asks for no more. */
export function tilesFor(framing: Framing): TileRef[] {
  const count = 2 ** framing.zoom
  const first = (origin: number): number => Math.floor(origin / TILE_SIZE)
  const last = (origin: number, size: number): number => Math.floor((origin + size - 1) / TILE_SIZE)
  const tiles: TileRef[] = []
  for (
    let ty = Math.max(0, first(framing.originY));
    ty <= last(framing.originY, framing.height);
    ty += 1
  ) {
    if (ty >= count) break
    for (let tx = first(framing.originX); tx <= last(framing.originX, framing.width); tx += 1) {
      tiles.push({
        z: framing.zoom,
        // The world wraps horizontally.
        x: ((tx % count) + count) % count,
        y: ty,
        dx: tx * TILE_SIZE - framing.originX,
        dy: ty * TILE_SIZE - framing.originY
      })
    }
  }
  return tiles
}

export function toMapPixel(point: LatLng, framing: Framing): WorldPoint {
  const world = projectToWorld(point, framing.zoom)
  return { x: world.x - framing.originX, y: world.y - framing.originY }
}

/** Where a block's number is written: its area centroid (bbox centre if degenerate). */
export function labelPoint(ring: readonly LatLng[]): LatLng {
  let area = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]
    const b = ring[(i + 1) % ring.length]
    const cross = a.lng * b.lat - b.lng * a.lat
    area += cross
    cx += (a.lng + b.lng) * cross
    cy += (a.lat + b.lat) * cross
  }
  if (Math.abs(area) > 1e-18) return { lat: cy / (3 * area), lng: cx / (3 * area) }
  const lats = ring.map((p) => p.lat)
  const lngs = ring.map((p) => p.lng)
  return {
    lat: (Math.min(...lats) + Math.max(...lats)) / 2,
    lng: (Math.min(...lngs) + Math.max(...lngs)) / 2
  }
}

/** "Centro - N5" -> "Centro": the trailing number is shown on its own. */
export function territoryAreaName(name: string): string {
  const stripped = name.replace(/[\s\-–—]*N?\s*\d+\s*$/i, '').trim()
  return stripped === '' ? name.trim() : stripped
}

export interface TerritoryImageHeader {
  readonly title: string
  readonly leader: string
  readonly since: string
}

export function imageHeader(
  territoryName: string,
  leaderName: string,
  startedAt: Date
): TerritoryImageHeader {
  const number = territoryNumber(territoryName)
  const area = territoryAreaName(territoryName)
  return {
    title: number === null ? territoryName.trim() : `Território ${number} · ${area}`,
    leader: `Dirigente: ${leaderName}`,
    since: `Início: ${formatDate(startedAt)}`
  }
}

export function suggestedImageFileName(territoryName: string): string {
  const number = territoryNumber(territoryName)
  if (number !== null) return `territorio-${number}.png`
  const slug = territoryName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `territorio-${slug === '' ? 'mapa' : slug}.png`
}

export interface TerritoryImageInput {
  readonly territoryName: string
  readonly boundary: readonly LatLng[]
  readonly blocks: readonly Pick<Block, 'number' | 'polygon'>[]
  readonly leaderName: string
  readonly startedAt: Date
}

/** Everything the renderer needs: a PNG for the clipboard or a file. */
export type TerritoryImageGenerator = (input: TerritoryImageInput) => Promise<Uint8Array>

function loadTile(tile: TileRef): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Tile ${tile.z}/${tile.x}/${tile.y} failed to load`))
    image.src = TILE_URL(tile.z, tile.x, tile.y)
  })
}

function tracePath(
  context: CanvasRenderingContext2D,
  ring: readonly LatLng[],
  framing: Framing
): void {
  context.beginPath()
  ring.forEach((point, index) => {
    const { x, y } = toMapPixel(point, framing)
    if (index === 0) context.moveTo(x, y)
    else context.lineTo(x, y)
  })
  context.closePath()
}

function canvasToPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob === null) return reject(new Error('The PNG could not be generated'))
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject)
    }, 'image/png')
  })
}

/**
 * Rejects if any tile fails or the PNG cannot be encoded: an incomplete map
 * must never reach the clipboard or the disk.
 */
export const generateTerritoryImage: TerritoryImageGenerator = async (input) => {
  const points = [...input.boundary, ...input.blocks.flatMap((block) => block.polygon)]
  const framing = frameTerritory(points, MAP_WIDTH, MAP_HEIGHT, MAP_MARGIN)
  const tiles = tilesFor(framing)
  const images = await Promise.all(tiles.map(loadTile))

  const canvas = document.createElement('canvas')
  canvas.width = MAP_WIDTH
  canvas.height = HEADER_HEIGHT + MAP_HEIGHT
  const context = canvas.getContext('2d')
  if (context === null) throw new Error('Canvas is not available')

  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)

  // Header
  const header = imageHeader(input.territoryName, input.leaderName, input.startedAt)
  const font = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
  context.fillStyle = '#10233f'
  context.textBaseline = 'middle'
  context.textAlign = 'left'
  context.font = `700 40px ${font}`
  context.fillText(header.title, 32, 34, MAP_WIDTH - 64)
  context.fillStyle = '#5a6b83'
  context.font = `600 26px ${font}`
  context.fillText(`${header.leader}   ·   ${header.since}`, 32, 72, MAP_WIDTH - 64)

  // Map
  context.save()
  context.translate(0, HEADER_HEIGHT)
  context.beginPath()
  context.rect(0, 0, MAP_WIDTH, MAP_HEIGHT)
  context.clip()
  tiles.forEach((tile, index) => context.drawImage(images[index], tile.dx, tile.dy))

  context.lineJoin = 'round'
  tracePath(context, input.boundary, framing)
  context.fillStyle = 'rgba(21, 95, 192, 0.06)'
  context.fill()
  context.lineWidth = 5
  context.strokeStyle = '#124f9f'
  context.stroke()

  for (const block of input.blocks) {
    tracePath(context, block.polygon, framing)
    context.fillStyle = 'rgba(21, 95, 192, 0.14)'
    context.fill()
    context.lineWidth = 2.5
    context.strokeStyle = '#155fc0'
    context.stroke()
  }

  context.textAlign = 'center'
  context.font = `700 30px ${font}`
  context.lineWidth = 7
  context.lineJoin = 'round'
  for (const block of input.blocks) {
    const { x, y } = toMapPixel(labelPoint(block.polygon), framing)
    const text = String(block.number)
    context.strokeStyle = '#ffffff'
    context.strokeText(text, x, y)
    context.fillStyle = '#10233f'
    context.fillText(text, x, y)
  }

  // OSM attribution
  const attribution = '© OpenStreetMap'
  context.font = `500 18px ${font}`
  context.textAlign = 'right'
  const width = context.measureText(attribution).width
  context.fillStyle = 'rgba(255, 255, 255, 0.85)'
  context.fillRect(MAP_WIDTH - width - 20, MAP_HEIGHT - 30, width + 20, 30)
  context.fillStyle = '#10233f'
  context.fillText(attribution, MAP_WIDTH - 10, MAP_HEIGHT - 15)
  context.restore()

  return canvasToPng(canvas)
}
