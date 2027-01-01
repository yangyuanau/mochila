import { expect, test } from 'claude-code/testing'

import type { Limit, Reading } from '../types'
import { elementsIn, keyed, textsIn } from './drawing'
import type { Drawn } from './drawing'
import { fakeDesktop, HOUR, ME, NOW, ROW, START, THIRD, WORK } from './fakes'

const limit = (percent: number, hours: number): Limit => ({ percent, resetsAt: NOW + hours * HOUR })
const week = (percent: number, over: Partial<Reading> = {}): Reading => ({ fiveHour: null, week: limit(percent, 50), at: NOW, ...over })
const WORKING = { ...ROW.props, isWorking: true }
/** The cells of the row in a window that is wide enough: the app does not make it wider. */
const FULL = 84
const wide = (bodyColumns: number) => ({ ...ROW, props: { ...ROW.props, bodyColumns } })

/** The drawings in an element. */
const picturesIn = (node: Parameters<typeof elementsIn>[0]) =>
  [...elementsIn(node, true)].filter(({ type }) => type === 'Svg').map(({ props }) => String(props?.source))
/** The colours in which the rings of each drawing end, from the outside in. An empty ring has none. */
const ringsIn = (node: Parameters<typeof elementsIn>[0]) =>
  picturesIn(node).map(source => [...source.matchAll(/class="tip"[^>]* fill="(#\w+)"/g)].map(([, color]) => color))

/** What shows only while a pointer is on an account. */
const hiddenIn = (node: Parameters<typeof elementsIn>[0]) => [...elementsIn(node)].filter(({ props }) => props?.display === 'none')
const bubbleOf = (drawn: Parameters<typeof elementsIn>[0], id: string) => {
  const [bubble, ...rest] = hiddenIn(drawn).filter(({ hover }) => hover?.scope === `account-${id}`)

  if (!bubble || rest.length > 0) {
    throw new Error(`account ${id} has ${bubble ? 'more than one bubble' : 'no bubble'}`)
  }

  return bubble
}
/** What a pointer has to be on for that: it is there all the time. */
const pointedAt = (node: Parameters<typeof elementsIn>[0], id: string) =>
  [...elementsIn(node, true)].filter(({ hover }) => hover?.scope === `account-${id}`)
/** The props of what has a frame in there. */
const frameIn = (node: Drawn) => [...elementsIn(node)].find(({ props }) => props?.borderStyle)?.props ?? {}
/** The one element in there. */
const onlyIn = (node: Drawn): Drawn => {
  const [child, ...rest] = node.children ?? []

  if (!child || typeof child === 'string' || rest.length > 0) {
    throw new Error(`a ${node.type} holds ${node.children?.length ?? 0} things`)
  }

  return child
}
/** What holds the element with this key. */
const holderOf = (drawn: Parameters<typeof elementsIn>[0], key: string): Drawn =>
  [...elementsIn(drawn)].find(({ children = [] }) => children.some(child => typeof child !== 'string' && child.props?.key === key)) ?? { type: 'none' }
/** The boxes around the element with this key, from the outside in. */
function around(node: Drawn, key: string): Drawn[] | null {
  for (const child of node.children ?? []) {
    const inside = typeof child === 'string' ? null : child.props?.key === key ? [] : around(child, key)

    if (inside) {
      return [node, ...inside]
    }
  }

  return null
}
/** The innermost box that holds both the block of the account in use and the end of the row. */
function sharedIn(drawn: Parameters<typeof elementsIn>[0]): Drawn {
  const [block = [], end = []] = ['account-a', 'more'].map(key => around(drawn as Drawn, key) ?? [])

  return block.filter((box, at) => box === end[at]).at(-1) ?? { type: 'none' }
}
const isInOneLine = (drawn: Parameters<typeof elementsIn>[0]) => sharedIn(drawn).props?.flexDirection !== 'column'
/** The line of the other accounts and the button, where the block has one of its own. */
const secondLineIn = (drawn: Parameters<typeof elementsIn>[0]) => (sharedIn(drawn).children?.[1] ?? { type: 'none' }) as Drawn
/** The block of the account in use, and what else belongs to it. */
const placeIn = (drawn: Parameters<typeof elementsIn>[0]) => holderOf(drawn, 'account-a')
const chipIn = (drawn: Parameters<typeof keyed>[0], id: string) => keyed(drawn, `account-${id}`).children?.[0] as Drawn

test('the account in use comes first, and all that is said of it stands in its own block', async ($, on) => {
  const readings = { a: week(96), b: week(21, { fiveHour: limit(30, 2) }) }
  fakeDesktop(on, { folder: WORK.folder, accounts: [ME, WORK, THIRD], stored: { readings } })
  await $.session.start(START)
  const drawn = await (await $.ui.mount(ROW)).drawn()
  expect(textsIn(drawn)).toEqual(['work@example.com', '5 小时额度 17:00 重置', '30%', '96%', '换账号', '⋯'])

  const blocks = ['b', 'a', 'c'].map(id => keyed(drawn, `account-${id}`))
  expect(blocks.map(block => textsIn(block))).toEqual([['work@example.com', '5 小时额度 17:00 重置', '30%'], ['96%'], []])
  expect(blocks.map(({ props }) => props?.label)).toEqual([
    'work@example.com，5 小时已用 30%，17:00 重置，正在用',
    'me@example.com，本周已用 96%',
    '账号 C，还没有读数',
  ])
  const frames = blocks.map(block => [...elementsIn(block)].map(({ props }) => props?.borderStyle).filter(Boolean))
  expect(frames).toEqual([['round'], [], []])
  const colors = blocks.map(block => [...elementsIn(block)].flatMap(({ props }) => props?.color ?? []))
  expect(colors).toEqual([[], ['error'], []])
  // The account in use has a ring for each limit, every other one for the limit it has used most.
  expect(blocks.flatMap(ringsIn)).toEqual([['#3FD2FF', '#3FD2FF'], ['#FF7548'], []])
})

test('for the account in use it says when it runs out, or else when it resets', async ($, on) => {
  const world = fakeDesktop(on, { stored: { readings: { a: week(95) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const says = async () => {
    const drawn = await ui.drawn()

    return [...textsIn(keyed(drawn, 'account-a')).slice(1), ...textsIn(keyed(drawn, 'detail-a')), ringsIn(drawn)[0]?.length]
  }
  expect(await says()).toEqual(['本周额度约 6 小时后用完', '95%', '本周：95%', '周五 17:00 重置', 1])
  for (const [reading, ...said] of [
    [week(30), '本周额度周五 17:00 重置', '30%', '本周：30%', '周五 17:00 重置', 1],
    [week(100), '本周额度周五 17:00 重置', '100%', '本周：100%', '周五 17:00 重置', 1],
    // One whose reset has passed counts as unused, and its ring is empty.
    [{ ...week(95), week: limit(95, -1) }, '本周额度已重置', '0%', '本周：0%', '已重置', 0],
    [{ ...week(30), week: { percent: 30, resetsAt: null } }, '本周额度', '30%', '本周：30%', 1],
  ] as const) {
    world.stored.readings = { a: reading }
    await world.clock.advance(60_000)
    expect(await says()).toEqual(said)
  }
})

test('the number belongs to the limit that is spoken of, also when the other one is used more', async ($, on) => {
  // Five hours are half over and 60 % used; the week is 92 % used, but lasts until its reset.
  fakeDesktop(on, { stored: { readings: { a: { fiveHour: limit(60, 2.5), week: limit(92, 10), at: NOW } } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const block = keyed(await ui.drawn(), 'account-a')
  expect(textsIn(block)).toEqual(['me@example.com', '5 小时额度约 2 小时后用完', '60%'])
  expect(block.props?.label).toBe('me@example.com，5 小时已用 60%，约 2 小时后用完，正在用')
  // Being that close to either is a reason to change accounts.
  expect((await ui.find({ key: 'choose' }))?.props.variant).toBe('primary')
})

test('a pointer on another account shows its usage beside it, and the account in use stays as it is', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(95), b: week(92, { fiveHour: limit(74, 2) }) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(wide(FULL))
  const drawn = await ui.drawn()
  const bubble = bubbleOf(drawn, 'b')
  // As Claude shows its own: a limit, and below it when that resets.
  expect(textsIn({ type: 'Box', children: bubble.children })).toEqual(['5 小时：74%', '17:00 重置', '本周：92%', '周五 17:00 重置'])
  expect([...elementsIn(bubble)].flatMap(({ props }) => props?.color ?? [])).toEqual(['warning', 'error'])
  // Its ground hides what is below, and its frame says that this is meant.
  const { borderStyle, borderColor, backgroundColor } = frameIn(bubble)
  expect([borderStyle, borderColor, backgroundColor]).toEqual(['round', 'promptBorder', 'inverseText'])

  // It is no part of the block, and begins where both accounts end.
  expect([...elementsIn(placeIn(drawn))].flatMap(({ hover }) => hover?.scope ?? [])).toEqual(['account-a', 'account-a'])
  expect(pointedAt(drawn, 'b')).toEqual([chipIn(drawn, 'b')])
  expect(Number(bubble.props?.left)).toBeGreaterThan(Number(frameIn(keyed(drawn, 'account-a')).width) + Number(chipIn(drawn, 'b').props?.width))
})

test('what a pointer is on and what it brings out are made as Claude Desktop is known to need them', async ($, on) => {
  // In 0.3.0 the app brought out a plain Box for a Box with a group and a ground. In 0.3.1 it did nothing: there the one
  // had a group alone, and the other a frame of its own and a button.
  fakeDesktop(on, { accounts: [ME, WORK, THIRD], stored: { readings: { a: week(95), b: week(92) } } })
  await $.session.start(START)
  const drawn = await (await $.ui.mount(wide(FULL))).drawn()

  for (const id of ['a', 'b', 'c']) {
    const [box, ...rest] = pointedAt(keyed(drawn, `account-${id}`), id)
    expect(rest).toEqual([])
    expect(Object.keys(box?.hover ?? {}).sort()).toEqual(['backgroundColor', 'scope'])
    // The app itself lights what a pointer is on, with round corners. A second ground would show, so this one does not.
    expect(box?.hover?.backgroundColor).toBe(box?.props?.backgroundColor ?? '#80808001')

    const bubble = bubbleOf(drawn, id)
    expect(bubble.hover).toEqual({ scope: `account-${id}`, display: 'flex' })
    expect(Object.keys(bubble.props ?? {}).filter(name => /border|padding|background/.test(name))).toEqual([])
  }

  expect(['b', 'c'].flatMap(id => [...elementsIn(bubbleOf(drawn, id))]).filter(({ type }) => type === 'Button')).toEqual([])
})

test('a pointer on the account in use shows the same in its own block, beside its rings', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(95, { fiveHour: limit(30, 2) }), b: week(2) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(wide(FULL))
  const drawn = await ui.drawn()
  const bubble = bubbleOf(drawn, 'a')
  expect(placeIn(drawn).children).toContain(bubble)
  expect(textsIn({ type: 'Box', children: bubble.children })).toEqual(['5 小时：30%', '17:00 重置', '本周：95%', '周五 17:00 重置'])
  // The app lays a light over a button that a pointer is on, as large as that button and with round corners. This one is
  // as large as the block, so the block lights up as a whole. Within the bubble the light was a frame in the frame (0.3.2).
  const button = onlyIn(bubble)
  const { props: card } = onlyIn(button)
  const block = frameIn(keyed(drawn, 'account-a'))
  expect([button.props?.key, bubble.props?.left, bubble.props?.top]).toEqual(['detail-a', 0, 0])
  expect([card?.width, card?.height]).toEqual([block.width, block.height])
  expect(card?.backgroundColor).toBeUndefined()

  // The rings are 54 pixels wide, a cell is not quite nine, a padding of one is eight. Up to its frame it hides all that
  // is beside them, and keeps as far from that at the side as above and below.
  const frame = onlyIn(onlyIn(button)).props
  expect([frame?.borderStyle, frame?.backgroundColor, card?.justifyContent, card?.alignItems]).toEqual(['round', 'inverseText', 'flex-end', 'center'])
  const beside = Number(card?.paddingRight) * 8
  const above = ((Number(card?.height) - Number(frame?.minHeight)) / 2) * 20
  expect((Number(card?.width) - Number(frame?.width)) * 8.82 - beside).toBeGreaterThan(57)
  expect(Math.abs(beside - above)).toBeLessThan(1)
  await ui.press({ key: 'detail-a' })
  expect(await ui.find({ key: 'row-b' })).toBeTruthy()
})

/** The narrowest row that is tried, in cells. The one on the screenshot of 2027-01-01 had 45. */
const NARROWEST = 24
/** What an account can have used, and how wide the app then draws its bubble, in full and in short, in pixels: measured in its font. */
const AROUND = 2 * 8.2
const BETWEEN = 10.4
const BUBBLES = {
  en: [
    { reading: week(98), width: 89.7 + AROUND, short: 78.9 + AROUND },
    { reading: week(98, { fiveHour: limit(61, 1.5) }), width: 88.9 + BETWEEN + 89.7 + AROUND, short: 75.9 + BETWEEN + 78.9 + AROUND },
    // A Wednesday is wider than other days, and long times are longer.
    // As wide as it gets beside the account where the window is as wide as usual.
    {
      reading: { ...week(98, { fiveHour: limit(61, 1.5) }), week: limit(98, 74) },
      width: 88.9 + BETWEEN + 93.8 + AROUND,
      short: 75.9 + BETWEEN + 78.9 + AROUND,
    },
    {
      reading: { ...week(98, { fiveHour: limit(61, 1.5) }), week: limit(98, 155) },
      width: 88.9 + BETWEEN + 100.3 + AROUND,
      short: 75.9 + BETWEEN + 78.9 + AROUND,
    },
    {
      reading: { fiveHour: limit(100, 9.5), week: limit(100, 121.5), at: NOW },
      width: 118.7 + BETWEEN + 117.2 + AROUND,
      short: 83.7 + BETWEEN + 84.1 + AROUND,
    },
  ],
  zh: [
    { reading: week(98, { fiveHour: limit(61, 1.5) }), width: 76.8 + BETWEEN + 84.9 + AROUND, short: 76.8 + BETWEEN + 67.2 + AROUND },
    {
      reading: { fiveHour: limit(100, 9.5), week: limit(100, 121.5), at: NOW },
      width: 88 + BETWEEN + 85.6 + AROUND,
      short: 84.6 + BETWEEN + 72.4 + AROUND,
    },
  ],
}

for (const [language, kinds] of Object.entries(BUBBLES)) {
  for (const [kind, { reading, width: whole, short }] of kinds.entries()) {
    test(`however wide the window is, a bubble never lies on a ring or on half of anything: ${language} ${kind + 1}`, async ($, on) => {
      const more = ['c', 'd', 'e'].map(id => ({ ...THIRD, id, letter: id.toUpperCase(), folder: `/x/Claude-${id}` }))
      const world = fakeDesktop(on, { stored: { language, readings: Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map(id => [id, reading])) } })
      await $.session.start(START)
      const seen = new Set<string>()
      /** How wide a bubble is that says this: whether it says "resets", or only when. */
      const widthOf = (children: Drawn['children']) => (/resets|重置/i.test(textsIn({ type: 'Box', children }).join()) ? whole : short)

      for (const others of [1, 2, 4]) {
        world.files['/me/.mochila/accounts.json'] = JSON.stringify([ME, WORK, ...more].slice(0, others + 1))
        await world.clock.advance(60_000)
        const ui = await $.ui.mount({ ...ROW, requestId: `${others}` })

        for (let columns = NARROWEST; columns <= FULL; columns += 1) {
          await ui.redraw(wide(columns).props)
          const drawn = await ui.drawn()
          const isOneLine = isInOneLine(drawn)
          // Where the last column of the others begins, in pixels. Its rings end 34 later, its percentages go from 42 to 75.
          const last = (isOneLine ? 282.2 + 8 : 0) + (others > 2 ? 79.4 + 8 : 0)
          const bubbles = hiddenIn(drawn).filter(({ hover }) => hover?.scope !== 'account-a')
          // Where the button begins: measured on two screenshots, away from its round corners.
          const button = columns * 8.82 - 160.6
          // They have one wherever they stand in one line with the button: in more than one, it would not find them.
          expect(bubbles.length).toBe(last + 79.4 + 8 + 165.8 < columns * 8.82 ? others : 0)

          // That of the account in use is as wide as its block has room, and what it says stays in it.
          const own = bubbleOf(drawn, 'a')
          expect(columns < 30 || Number(frameIn(own).width) * 8.82 > widthOf(own.children)).toBe(true)

          for (const [at, { props, children = [] }] of bubbles.entries()) {
            const width = widthOf(children)
            const frame = frameIn({ type: 'Box', children })
            const isPressed = children.some(child => typeof child !== 'string' && child.type === 'Button')
            const left = Number(props?.left) * 8.82
            const isBeside = left > last + 79.4
            expect(isBeside || (left > last + 34 && left < last + 42)).toBe(true)

            // It may touch the edge of the button, which is round: the app says only how many whole cells the row has.
            const isFree = left + width < button + 3
            // The percentages it hides only where it has to. Chinese is taken to be some pixels wider than it is.
            expect(isBeside || last + 82 + width > (isFree ? button : columns * 8.82) - 15).toBe(true)
            // Without room before the button it goes on to the right edge, and is that button.
            expect(isFree || Math.abs(Number(props?.left) + Number(frame.minWidth) - columns) < 0.1).toBe(true)
            expect(left + width).toBeLessThan(columns * 8.82 + 5)
            expect(isPressed).toBe(!isBeside || frame.minWidth !== undefined)

            // Beside the accounts it is as high as the one it belongs to. What it covers it hides from top to bottom.
            const isLow = !isOneLine && others === 1
            const small = isLow ? [undefined, 0, undefined] : others === 1 ? [0.35, undefined, undefined] : at % 2 === 0 ? [0, undefined, undefined] : [undefined, 0, undefined]
            expect([props?.top, props?.bottom, frame.minHeight]).toEqual(!isPressed ? small : isLow ? [undefined, 0, 2.3] : [0, undefined, 3])
            seen.add(frame.minWidth !== undefined ? 'over the button' : isBeside ? 'beside' : 'over the percentage')
          }
        }
      }

      expect([...seen].sort()).toEqual(['beside', 'over the button', 'over the percentage'])
    })
  }
}

test('with one other account a window of the usual width has room for its bubble and the button', async ($, on) => {
  const world = fakeDesktop(on, { languages: ['en-AU'] })
  await $.session.start(START)

  for (const [at, { reading }] of BUBBLES.en.slice(0, 3).entries()) {
    world.stored.readings = { b: reading }
    await world.clock.advance(60_000)
    const { props } = bubbleOf(await (await $.ui.mount({ ...wide(FULL), requestId: `${at}` })).drawn(), 'b')
    expect([props?.left, props?.right, props?.top]).toEqual([42.3, undefined, 0.35])
  }
})

test('a bubble without room for all of its words says only when a limit resets', async ($, on) => {
  const { reading } = BUBBLES.en.at(-1)!
  fakeDesktop(on, { languages: ['en-AU'], stored: { readings: { a: reading, b: reading } } })
  await $.session.start(START)
  const ui = await $.ui.mount(wide(FULL))
  const says = async (id: string) => textsIn({ type: 'Box', children: bubbleOf(await ui.drawn(), id).children })
  const whole = ['5-hour: 100%', 'Resets Thu 12:30 AM', 'Weekly: 100%', 'Resets Mon 4:30 PM']
  const short = ['5-hour: 100%', 'Thu 12:30 AM', 'Weekly: 100%', 'Mon 4:30 PM']
  expect([await says('a'), await says('b')]).toEqual([short, whole])
  // In a narrow window the block is as wide as the row.
  await ui.redraw(wide(45).props)
  expect([await says('a'), await says('b')]).toEqual([whole, whole])
  await ui.redraw(wide(32).props)
  expect([await says('a'), await says('b')]).toEqual([short, short])
  // Where there is not even room for that, the words end in the bubble, not beyond it.
  const frame = [...elementsIn(bubbleOf(await ui.drawn(), 'a'))].find(({ props }) => props?.borderStyle)
  expect((frame?.children as Drawn[]).map(({ props }) => props?.minWidth)).toEqual([0, 0])
})

test('a bubble that covers what can be pressed does the same, and lights up as a whole', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(95), b: week(2, { fiveHour: limit(74, 2) }) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(wide(66))
  // The frame is in the button, not the other way round: the light of the app would be a second frame in it.
  const frame = onlyIn(onlyIn(bubbleOf(await ui.drawn(), 'b'))).props
  expect([frame?.borderStyle, frame?.backgroundColor]).toEqual(['round', 'inverseText'])
  await ui.press({ key: 'detail-b' })
  expect(await ui.find({ key: 'row-b' })).toBeTruthy()
})

test('the other accounts stand in columns of two, as high as the block', async ($, on) => {
  const more = ['c', 'd'].map(id => ({ ...THIRD, id, letter: id.toUpperCase(), folder: `/x/Claude-${id}` }))
  fakeDesktop(on, { accounts: [ME, WORK, ...more] })
  await $.session.start(START)
  const columnsIn = (node: Parameters<typeof elementsIn>[0]) =>
    [...elementsIn(node)]
      .filter(({ children = [] }) => children.some(child => typeof child !== 'string' && /^account-[bcd]$/.test(String(child.props?.key))))
      .map(({ props, children = [] }) => [props?.flexDirection, ...children.map(child => (typeof child === 'string' ? child : child.props?.key))])
  const drawn = await (await $.ui.mount(ROW)).drawn()
  expect(columnsIn(drawn)).toEqual([['column', 'account-b', 'account-c'], ['column', 'account-d']])

  // Unless it is given its padding, the app puts twelve pixels above and below what has a frame.
  const { height, paddingY, paddingLeft } = frameIn(keyed(drawn, 'account-a'))
  expect([height, holderOf(drawn, 'more').props?.minHeight]).toEqual([3, 3])
  expect(54 + 2 * Number(paddingY) * 8 + 2).toBeLessThan(3 * 20)
  expect(Number(paddingLeft)).toBeLessThan(1)

  // Lines of a terminal are too high for that, and there is nothing to point with.
  const terminal = await (await $.ui.mount({ ...ROW, surface: 'terminal', requestId: 'terminal' })).drawn()
  expect(columnsIn(terminal).map(([, ...keys]) => keys)).toEqual([['account-b'], ['account-c'], ['account-d']])
  expect(hiddenIn(terminal)).toEqual([])
})

test('however narrow the window is, nothing in the row lies on anything else', async ($, on) => {
  const more = ['c', 'd', 'e', 'f'].map(id => ({ ...THIRD, id, letter: id.toUpperCase(), folder: `/x/Claude-${id}` }))
  const world = fakeDesktop(on)
  await $.session.start(START)
  const narrowest: number[] = []

  for (const others of [0, 1, 2, 3, 5]) {
    world.files['/me/.mochila/accounts.json'] = JSON.stringify([ME, WORK, ...more].slice(0, others + 1))
    await world.clock.advance(60_000)
    const ui = await $.ui.mount({ ...ROW, requestId: `${others}` })
    const chips = Math.ceil(others / 2) * (79.4 + 8)
    const inOneLine: number[] = []

    for (let columns = NARROWEST; columns <= FULL; columns += 1) {
      await ui.redraw(wide(columns).props)
      const drawn = await ui.drawn()
      const block = frameIn(keyed(drawn, 'account-a'))
      const end = holderOf(drawn, 'more')
      expect(end.props?.flexShrink).toBe(0)

      if (isInOneLine(drawn)) {
        // The block, the others, and the end of the row: measured on the screenshot of 2027-01-01.
        expect(282.2 + 8 + chips + 165.8).toBeLessThan(columns * 8.82)
        expect([block.width, end.props?.minHeight]).toEqual([32, 3])
        inOneLine.push(columns)
        continue
      }

      // The block is as wide as the row. What has no room in the line below it goes on in another one.
      expect([block.width, block.height]).toEqual([columns, 3])
      const line = secondLineIn(drawn)
      expect([line.props?.flexWrap, line.props?.justifyContent]).toEqual(['wrap', 'flex-end'])
      expect(line.children).toContain(end)
      // A bubble is placed in a line that the others share with the button.
      expect(hiddenIn(line).length === 0 || chips + 165.8 < columns * 8.82).toBe(true)
    }

    // From some width on it is always one line.
    expect(inOneLine).toEqual(Array.from({ length: FULL - inOneLine[0]! + 1 }, (_, at) => inOneLine[0]! + at))
    narrowest.push(inOneLine[0]!)
  }

  expect(narrowest).toEqual([52, 62, 62, 72, 82])
})

test('in a narrow window a bubble below the block has room there, and that of the block is as wide as the block', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME, WORK], stored: { readings: { a: week(55), b: week(98, { fiveHour: limit(61, 1.5) }) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(wide(45))
  const drawn = await ui.drawn()
  expect(textsIn(drawn)).toEqual(['me@example.com', '本周额度周五 17:00 重置', '55%', '98%', '换账号', '⋯'])

  // A bubble of two lines is 46 pixels high. It begins at the foot of its line, and must not reach the block.
  const line = secondLineIn(drawn)
  const gap = { xs: 8, sm: 12, md: 16 }[String(sharedIn(drawn).props?.gap)]
  expect(Number(line.props?.minHeight) * 20 + Number(gap)).toBeGreaterThan(46)
  expect(line.children).toContain(bubbleOf(drawn, 'b'))

  const own = onlyIn(onlyIn(bubbleOf(drawn, 'a')))
  expect([own.props?.width, own.props?.height]).toEqual([45, 3])
  // It begins where it does in a wide window, beside the rings.
  expect(Math.abs(45 - Number(onlyIn(own).props?.width) - (32 - 24.6))).toBeLessThan(0.01)

  // Two of the others are as high as the block, and the bubble of each has room beside them.
  world.files['/me/.mochila/accounts.json'] = JSON.stringify([ME, WORK, THIRD])
  await world.clock.advance(60_000)
  expect(secondLineIn(await ui.drawn()).props?.minHeight).toBe(3)

  // While a window is being dragged smaller the app keeps the old drawing: the button then goes below, not over the block.
  await ui.redraw(wide(FULL).props)
  expect(sharedIn(await ui.drawn()).props?.flexWrap).toBe('wrap')
})

test('of a limit that has been reset, or has never told when it will be, the bubble says no more than that', async ($, on) => {
  const readings = { b: { fiveHour: limit(74, -1), week: { percent: 40, resetsAt: null }, at: NOW } }
  fakeDesktop(on, { languages: ['en-AU'], accounts: [ME, WORK, THIRD], stored: { readings } })
  await $.session.start(START)
  const drawn = await (await $.ui.mount(ROW)).drawn()
  const said = (id: string) => textsIn({ type: 'Box', children: bubbleOf(drawn, id).children })
  expect(said('b')).toEqual(['5-hour: 0%', 'Has reset', 'Weekly: 40%'])
  expect(said('c')).toEqual(['No reading yet'])
})

test('only while Claude is replying something moves, and only in the account that is being used', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(95), b: week(40) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const moves = async () => picturesIn(await ui.drawn()).map(source => source.includes('animation'))
  expect(await moves()).toEqual([false, false])
  await ui.redraw(WORKING)
  expect(await moves()).toEqual([true, false])
})

test('from 90 % on the way to another account is the main button, as long as the accounts are not open', async ($, on) => {
  const world = fakeDesktop(on, { stored: { readings: { a: week(89.9), b: week(100) } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const variant = async () => (await ui.find({ key: 'choose' }))?.props.variant
  expect(await variant()).toBe('secondary')
  world.stored.readings = { a: week(90) }
  await world.clock.advance(60_000)
  expect(await variant()).toBe('primary')
  await ui.press({ key: 'choose' })
  expect(await variant()).toBe('secondary')
})

test('on a Mac in English it speaks English', async ($, on) => {
  const readings = { a: week(95), b: week(2, { fiveHour: limit(74, 9) }) }
  fakeDesktop(on, { languages: ['en-AU', 'zh-Hans-AU'], accounts: [ME, { ...WORK, name: '' }], stored: { readings } })
  await $.session.start(START)
  const drawn = await (await $.ui.mount(ROW)).drawn()
  expect(textsIn(drawn)).toEqual(['me@example.com', 'Weekly runs out in ~6 h', '95%', '74%', 'Switch account', '⋯'])
  expect(keyed(drawn, 'account-a').props?.label).toBe('me@example.com, Weekly: 95% used, runs out in ~6 h, in use')
  expect(keyed(drawn, 'account-b').props?.label).toBe('Account B, 5-hour: 74% used')
  const bubble = textsIn({ type: 'Box', children: bubbleOf(drawn, 'b').children })
  expect(bubble).toEqual(['5-hour: 74%', 'Resets Thu 12 AM', 'Weekly: 2%', 'Resets Fri 5 PM'])
})

test('while Claude is replying, the place of the button says when it comes back', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, props: WORKING })
  expect(await ui.find({ key: 'choose' })).toBeFalsy()
  expect(textsIn(await ui.drawn())).toContain('回复完才能换号')
  await ui.redraw(ROW.props)
  expect(await ui.find({ key: 'choose' })).toBeTruthy()
  expect(textsIn(await ui.drawn())).not.toContain('回复完才能换号')

  // It never has the button.
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone', props: WORKING })
  expect(textsIn(await phone.drawn())).not.toContain('回复完才能换号')
})

test('a phone shows the figures, but cannot make the Mac change accounts', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(96), b: week(21) } } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, surface: 'mobile' })
  expect((await ui.find({ key: 'account-b' }))?.props.label).toBe('work@example.com，本周已用 21%')
  expect(await ui.find({ key: 'choose' })).toBeFalsy()
  await ui.press({ key: 'account-b' })
  expect(await ui.find({ key: 'row-b' })).toBeTruthy()
  expect(await ui.find({ key: 'switch-b' })).toBeFalsy()
})

test('on a phone and in a terminal the button stays beside the block, however narrow they are', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)

  for (const surface of ['mobile', 'terminal'] as const) {
    const drawn = await (await $.ui.mount({ ...wide(40), surface, requestId: surface })).drawn()
    expect([isInOneLine(drawn), sharedIn(drawn).props?.flexWrap]).toEqual([true, undefined])
  }
})

test('a terminal draws no pictures, so the letters stand there', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: week(96), b: week(21) } } })
  await $.session.start(START)
  const drawn = await (await $.ui.mount({ ...ROW, surface: 'terminal' })).drawn()
  expect(picturesIn(drawn)).toEqual([])
  expect(textsIn(drawn).slice(0, 6)).toEqual(['A', 'me@example.com', '本周额度约 5 小时后用完', '96%', 'B', '21%'])
})

test('with one account, the button adds another one', async ($, on) => {
  fakeDesktop(on, { accounts: [ME] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ key: 'choose' })).toBeFalsy()
  expect((await ui.find({ key: 'add' }))?.text).toBe('添加账号')
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone' })
  expect(await phone.find({ key: 'add' })).toBeFalsy()
})

test('figures come in with each reply, for the account of this window', async ($, on) => {
  fakeDesktop(on, { folder: WORK.folder })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(textsIn(await ui.drawn()).slice(0, 2)).toEqual(['work@example.com', '用过一次后显示额度'])
  const rateLimits = [{ kind: 'five_hour', percentUsed: 7.4, resetsAt: new Date(NOW + HOUR).toISOString() }]
  await $.session.measure({ context: { window: 200_000 }, rateLimits, changed: ['rateLimits'] })
  expect(textsIn(await ui.drawn()).slice(0, 3)).toEqual(['work@example.com', '5 小时额度 16:00 重置', '7%'])
})

test('a window that is no known account can be added and named', async ($, on) => {
  const { files } = fakeDesktop(on, { folder: '/x/Claude-New', accounts: [ME] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await $.session.measure({ context: { window: 200_000 }, rateLimits: [{ kind: 'seven_day', percentUsed: 9 }], changed: ['rateLimits'] })
  expect(textsIn(await ui.drawn())).toEqual(['这个窗口还没有对应的账号，加上以后会显示额度。', '把这个窗口加为账号'])

  await ui.press({ key: 'add-window' })
  // Typed, but not confirmed: leaving the editor keeps it all the same.
  await ui.input({ key: 'name-b', text: ' new@example.com ', kind: 'change' })
  await ui.press({ key: 'color-b-#22A06B' })
  expect((await ui.find({ key: 'name-b' }))?.props.value).toBe(' new@example.com ')
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Input' })).toBeFalsy()
  expect(textsIn(keyed(await ui.drawn(), 'row-b'))).toContain('new@example.com')
  expect(JSON.parse(files['/me/.mochila/accounts.json']!)).toEqual([
    ME,
    { id: 'b', name: 'new@example.com', folder: '/x/Claude-New', letter: 'B', color: '#22A06B' },
  ])
})

test('outside Claude Desktop nothing is drawn', async ($, on) => {
  fakeDesktop(on, { folder: null })
  await $.session.start(START)
  expect(textsIn(await (await $.ui.mount(ROW)).drawn())).toEqual([])
})
