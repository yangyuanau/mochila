import { expect, test } from 'claude-code/testing'

import { ringOf, ringsOf } from '../hooks/ring'

/** Every arc of a drawing, from the outside in: how far round it goes, and the colour of its light end. */
function arcsIn(svg: string): string[] {
  const tips = [...svg.matchAll(/<circle class="tip" cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="[\d.]+" fill="(#\w+)"\/>/g)]

  return tips.map(([, x, y, color]) => {
    const turn = (Math.atan2(Number(x), -Number(y)) / (2 * Math.PI) + 1) % 1
    // Where the light ends is also where the coloured line ends.
    expect(svg).toContain(` ${x} ${y}" stroke="`)

    return `${Math.round(turn * 100)}% ${color}`
  })
}

test('a ring goes round as far as the limit is used, in blue, yellow and red', async () => {
  expect(arcsIn(ringOf('A', 36))).toEqual(['36% #3FD2FF'])
  expect(arcsIn(ringOf('A', 1))).toEqual(['1% #3FD2FF'])
  expect(arcsIn(ringOf('A', 70))).toEqual(['70% #FFD440'])
  expect(arcsIn(ringOf('A', 90))).toEqual(['90% #FF7548'])
  // A full one stays a ring, and an empty one shows no light at all.
  expect(arcsIn(ringOf('A', 100))).toEqual(['100% #FF7548'])
  expect(arcsIn(ringOf('A', 0))).toEqual([])
  expect(ringOf('B', 36)).toContain('>B</text>')
})

test('both limits are two rings in one: the week outside, five hours inside', async () => {
  expect(arcsIn(ringsOf('A', { week: 98, fiveHour: 41 }))).toEqual(['98% #FF7548', '41% #3FD2FF'])
  expect(arcsIn(ringsOf('A', { week: 0, fiveHour: 74 }))).toEqual(['74% #FFD440'])
  expect(ringsOf('B', { week: 98, fiveHour: 41 })).toContain('>B</text>')
})

test('the light around both rings has the colour of the one that is used most', async () => {
  const lightOf = (week: number, fiveHour: number) => ringsOf('A', { week, fiveHour }).match(/id="glow">.*?stop-color="(#\w+)"/)?.[1]
  expect([lightOf(98, 41), lightOf(20, 74), lightOf(20, 0)]).toEqual(['#FF7548', '#FFD440', '#3FD2FF'])
})

test('only the rings of an account that is working move, and not for people who want less motion', async () => {
  const used = { week: 98, fiveHour: 41 }
  expect(ringsOf('A', used)).not.toContain('animation')
  const moving = ringsOf('A', used, true)
  expect(moving).toContain('animation')
  expect(moving).toMatch(/@media \(prefers-reduced-motion: reduce\) \{[^}]*animation: none/)
  // Its light runs as far as the week is used, and there is none where nothing is.
  expect(moving).toContain('rotate(352.8deg)')
  expect(ringsOf('A', { week: 0, fiveHour: 41 }, true)).not.toContain('animation')
})

test('no light is cut off at the edge of its picture', async () => {
  for (let percent = 0; percent <= 100; percent++) {
    for (const svg of [ringOf('A', percent), ringsOf('A', { week: percent, fiveHour: 100 - percent })]) {
      const [, size] = svg.match(/viewBox="\S+ \S+ ([\d.]+)/) ?? []
      const lights = [...svg.matchAll(/<circle cx="(-?[\d.]+)" cy="(-?[\d.]+)" r="([\d.]+)" fill="url/g)]
      const reach = lights.map(([, x, y, radius]) => Math.max(Math.abs(Number(x)), Math.abs(Number(y))) + Number(radius))
      expect(Math.max(0, ...reach)).toBeLessThanOrEqual(Number(size) / 2)
    }
  }
})

test('no letter can break the drawing', async () => {
  for (const draw of [(letter: string) => ringOf(letter, 1), (letter: string) => ringsOf(letter, { week: 1, fiveHour: 1 })]) {
    expect(draw('<')).toContain('>&lt;</text>')
    expect(draw('&')).toContain('>&amp;</text>')
    expect(draw('工作用')).toContain('>工</text>')
  }
})
