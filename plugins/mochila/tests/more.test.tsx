import { expect, test } from 'claude-code/testing'

import { textsIn } from './drawing'
import { fakeDesktop, ROW, START } from './fakes'

test('behind ⋯ is what belongs to no account', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect((await ui.find({ key: 'more' }))?.props.label).toBe('更多')
  await ui.press({ key: 'more' })
  const texts = textsIn(await ui.drawn())
  expect(texts.slice(texts.indexOf('⋯') + 1)).toEqual(['复制交接说明', '添加账号', '语言', '中文', 'English', '收起'])
  await ui.press({ key: 'more' })
  expect(textsIn(await ui.drawn()).at(-1)).toBe('⋯')
  await ui.press({ key: 'more' })
  await ui.press({ key: 'close' })
  expect(textsIn(await ui.drawn()).at(-1)).toBe('⋯')
})

test('the language can be changed there, which every open conversation follows', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'zh' })
  expect(textsIn(await ui.drawn())).toContain('换账号')
  await ui.press({ key: 'en' })
  expect(textsIn(await ui.drawn())).toContain('Switch account')
  expect(world.stored.language).toBe('en')
  // The one that is spoken stands out.
  expect([(await ui.find({ key: 'zh' }))?.props.plain, (await ui.find({ key: 'en' }))?.props.plain]).toEqual([true, undefined])

  // Changed back in another conversation.
  world.stored.language = 'zh'
  await world.clock.advance(60_000)
  expect(textsIn(await ui.drawn())).toContain('换账号')
})
