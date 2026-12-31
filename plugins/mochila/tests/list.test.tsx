import { expect, test } from 'claude-code/testing'

import type { Conversation } from '../types'
import { fakeDesktop, HOUR, NOW, ROW, START, WORK } from './fakes'

const MINUTE = 60_000

/** A conversation last used in the other account. */
const talk = (id: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  path: `/c/${id}.jsonl`,
  cwd: '/me/shop',
  account: 'b',
  at: NOW,
  busyAt: null,
  window: null,
  ...over,
})

/** The end of its file. A compaction's summary is newer than what was said, but nobody said it. */
const file = (saidAt: number, title?: string) =>
  [
    title ? { type: 'custom-title', customTitle: title } : { type: 'mode' },
    { type: 'assistant', uuid: '1', timestamp: new Date(saidAt).toISOString() },
    { type: 'user', uuid: '2', timestamp: new Date(NOW).toISOString(), isCompactSummary: true },
  ]
    .map(row => JSON.stringify(row))
    .join('\n')

test('there is nothing to bring over without a conversation in another account whose file is still there', async ($, on) => {
  const { files } = fakeDesktop(on, { stored: { conversations: [talk('mine', { account: 'a' }), talk('deleted')] } })
  files['/c/mine.jsonl'] = file(NOW, '这里的')
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  expect(await ui.find({ key: 'copy' })).toBeTruthy()
  expect(await ui.find({ key: 'list' })).toBeFalsy()
})

test('conversations of other accounts are listed by when something was last said', async ($, on) => {
  // Every open conversation is noted again when the plugin is updated, whenever it was last used.
  const conversations = [talk('old', { at: NOW, cwd: '/me/notes' }), talk('new', { at: NOW - MINUTE }), talk('deleted')]
  const { files } = fakeDesktop(on, { stored: { conversations } })
  files['/c/old.jsonl'] = file(NOW - 50 * HOUR)
  files['/c/new.jsonl'] = file(NOW - 5 * MINUTE, '登录模块')
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: '登录模块' })).toBeFalsy()
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })

  expect((await ui.findAll({ type: 'Button', text: '接过来' })).map(button => button.key)).toEqual(['bring-new', 'bring-old'])
  expect(await ui.find({ type: 'Text', text: '登录模块' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: 'shop' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: '5 分钟前' })).toBeTruthy()
  // Without a title the folder stands for it, and is not said twice.
  expect((await ui.findAll({ type: 'Text', text: 'notes' })).map(text => text.props.dimColor)).toEqual([undefined])
  expect(await ui.find({ type: 'Text', text: '2 天前' })).toBeTruthy()

  await ui.press({ key: 'close' })
  expect(await ui.find({ type: 'Button', text: '接过来' })).toBeFalsy()
})

test('what a scheduled task did by itself is not listed, and takes nobody’s place', async ($, on) => {
  const alarms = Array.from({ length: 12 }, (_, i) => talk(`alarm-${i}`, { at: NOW - i * MINUTE }))
  const world = fakeDesktop(on, { stored: { conversations: [...alarms, talk('old', { at: NOW - 50 * HOUR })] } })
  const listed = { cwd: '/me/shop', at: NOW, isArchived: false, isRun: true, turns: 1, parent: '', isThere: true, isTrusted: true }
  alarms.forEach(({ path }) => (world.files[path] = file(NOW)))
  world.files['/c/old.jsonl'] = file(NOW - 50 * HOUR, '登录模块')
  world.lists = { [WORK.folder]: alarms.map(({ id }) => ({ ...listed, id })) }
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  expect((await ui.findAll({ type: 'Button', text: '接过来' })).map(button => button.key)).toEqual(['bring-old'])

  // When Claude's lists cannot be read, nobody can tell them apart.
  world.lists = null
  await ui.press({ key: 'close' })
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  expect(await ui.findAll({ type: 'Button', text: '接过来' })).toHaveLength(8)
})

test('one that is brought over opens in this window', async ($, on) => {
  const { files, opened, started, toasts } = fakeDesktop(on, { stored: { conversations: [talk('x')] } })
  files['/c/x.jsonl'] = file(NOW, '登录模块')
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  await ui.press({ key: 'bring-x' })
  expect(opened).toEqual(['claude://resume?session=x'])
  expect([started, toasts]).toEqual([[], []])
  expect(await ui.find({ key: 'bring-x' })).toBeFalsy()
})

test('when that does not work, it says why and the list stays', async ($, on) => {
  const world = fakeDesktop(on, { stored: { conversations: [talk('x')] } })
  world.files['/c/x.jsonl'] = file(NOW, '登录模块')
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  world.canOpen = false
  await ui.press({ key: 'bring-x' })
  expect(world.toasts).toEqual(['没能打开，可以再试一次。'])

  // With two windows open, macOS would choose which one shows it.
  world.canOpen = true
  world.beside = ['/x/Claude-B']
  await ui.press({ key: 'bring-x' })
  expect(world.toasts.at(-1)).toBe('另一个账号的 Claude 还开着。请先退出它，再试一次。')
  expect(world.opened).toEqual([])

  world.beside = []
  await ui.press({ key: 'bring-x' })
  expect(world.opened).toEqual(['claude://resume?session=x'])
})

test('a phone does not change what the Mac shows', async ($, on) => {
  const { files } = fakeDesktop(on, { stored: { conversations: [talk('x')] } })
  files['/c/x.jsonl'] = file(NOW, '登录模块')
  await $.session.start(START)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone' })
  await phone.press({ key: 'more' })
  expect(await phone.find({ key: 'list' })).toBeFalsy()
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'list' })
  expect(await ui.find({ key: 'bring-x' })).toBeTruthy()
  expect(await phone.find({ key: 'bring-x' })).toBeFalsy()
})
