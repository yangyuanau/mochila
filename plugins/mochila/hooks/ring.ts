import { levelOf } from './usage'

/** From the start of what is used to where it has got to. A drawing does not know if it is on light or dark: these are clear on both. */
const LIGHT = { suggestion: ['#2F5BFF', '#3FD2FF'], warning: ['#FF7A00', '#FFD440'], error: ['#D3104F', '#FF7548'] } as const
/** How many pieces a full ring is drawn in, each in its own shade: a drawing has no gradient that follows a curve. */
const PIECES = 24

/** How wide and high the drawings are. The large one has room for its light. */
export const SMALL = 28
export const LARGE = 54

const ESCAPES: Record<string, string> = { '<': '&lt;', '&': '&amp;' }

/** The point that many turns clockwise from the top. */
function pointAt(radius: number, turns: number): [string, string] {
  const angle = turns * 2 * Math.PI

  return [(radius * Math.sin(angle)).toFixed(2), (-radius * Math.cos(angle)).toFixed(2)]
}

function blend(from: string, to: string, part: number): string {
  const shades = [1, 3, 5].map(at => {
    const [start = 0, end = 0] = [from, to].map(color => parseInt(color.slice(at, at + 2), 16))

    return Math.round(start + (end - start) * part).toString(16).padStart(2, '0')
  })

  return `#${shades.join('')}`
}

/** A ring that is coloured clockwise from the top as far as a limit is used, with a light of this radius where that ends. */
function arcOf(radius: number, width: number, percent: number, light = width * 1.7): string {
  const [from, to] = LIGHT[levelOf(percent)]
  const track = `<circle r="${radius}" stroke="${from}" stroke-opacity="0.26" stroke-width="${width}"/>`

  if (percent === 0) {
    return track
  }

  // An arc that ends where it starts would be none at all.
  const turns = Math.min(percent, 99.9) / 100
  const count = Math.max(1, Math.round(turns * PIECES))
  const pieces = Array.from({ length: count }, (_, piece) => {
    const start = pointAt(radius, (piece / count) * turns)
    // Each one reaches a little into the next, or a fine gap would show between them.
    const end = pointAt(radius, Math.min(turns, ((piece + 1) / count) * turns + 0.003))

    return `<path d="M${start.join(' ')} A${radius} ${radius} 0 0 1 ${end.join(' ')}" stroke="${blend(from, to, (piece + 0.5) / count)}"/>`
  })
  const [x, y] = pointAt(radius, turns)

  return [
    `<radialGradient id="light-${radius}"><stop stop-color="${to}" stop-opacity="0.9"/><stop offset="1" stop-color="${to}" stop-opacity="0"/></radialGradient>`,
    track,
    `<circle cy="${-radius}" r="${width / 2}" fill="${from}"/>`,
    `<g stroke-width="${width}">${pieces.join('')}</g>`,
    `<circle cx="${x}" cy="${y}" r="${light.toFixed(2)}" fill="url(#light-${radius})"/>`,
    `<circle class="tip" cx="${x}" cy="${y}" r="${width / 2}" fill="${to}"/>`,
    `<circle cx="${x}" cy="${y}" r="${(width * 0.24).toFixed(2)}" fill="#FFFFFF"/>`,
  ].join('')
}

/** The letter stands on a dark face, which is a shade of whatever is behind it. */
function drawing(size: number, letter: string, face: number, font: number, inside: string): string {
  const [first = ''] = letter

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-size / 2} ${-size / 2} ${size} ${size}" fill="none">`,
    `<circle r="${face}" fill="#000000" fill-opacity="0.5"/>`,
    inside,
    `<text y="${(font * 0.35).toFixed(1)}" text-anchor="middle" font-family="-apple-system, system-ui, sans-serif" font-size="${font}" font-weight="700" fill="#FFFFFF">${ESCAPES[first] ?? first}</text>`,
    '</svg>',
  ].join('')
}

/** One limit, around the letter of its account. Its light goes as far as the drawing: beyond that it would be cut off. */
export function ringOf(letter: string, percent: number): string {
  return drawing(SMALL, letter, 10, 10.5, arcOf(11, 2.8, percent, SMALL / 2 - 11))
}

/** Both limits: the week outside, five hours inside. While its account is working, a spark runs along the week. */
export function ringsOf(letter: string, { week, fiveHour }: { week: number; fiveHour: number }, isWorking = false): string {
  const [, glow] = LIGHT[levelOf(Math.max(week, fiveHour))]
  const spark = [
    '<style>',
    `@keyframes run { 0% { transform: rotate(0deg); opacity: 0 } 12%, 82% { opacity: 1 } 100% { transform: rotate(${(week * 3.6).toFixed(1)}deg); opacity: 0 } }`,
    '.spark { animation: run 2.2s linear infinite }',
    '@media (prefers-reduced-motion: reduce) { .spark { animation: none; opacity: 0 } }',
    '</style>',
    '<circle class="spark" cy="-18" r="1.5" fill="#FFFFFF"/>',
  ].join('')

  return drawing(LARGE, letter, 10.6, 11.5, [
    // Light around the rings only: within them it would hide how far they go.
    `<radialGradient id="glow">${[[0.62, 0], [0.74, 0.42], [1, 0]].map(([at, strength]) => `<stop offset="${at}" stop-color="${glow}" stop-opacity="${strength}"/>`).join('')}</radialGradient>`,
    `<circle r="${LARGE / 2}" fill="url(#glow)"/>`,
    arcOf(18, 3.6, week),
    arcOf(13, 3, fiveHour),
    isWorking && week > 0 ? spark : '',
  ].join(''))
}
