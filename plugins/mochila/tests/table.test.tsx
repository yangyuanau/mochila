import { expect, test } from 'claude-code/testing'

import type { Conversation, Limit, Reading } from '../types'
import { elementsIn, keyed, textsIn } from './drawing'
import { fakeDesktop, HOUR, NOW, ROW, START, THIRD, ME, WORK } from './fakes'

const MINUTE = 60_000
const limit = (percent: number, hours: number): Limit => ({ percent, resetsAt: NOW + hours * HOUR })
const READINGS: Record<string, Reading> = {
  a: { fiveHour: null, week: limit(95, 50), at: NOW },
  b: { fiveHour: limit(74, 2), week: limit(21, 50), at: NOW - 11 * MINUTE },
}
const ABOUT =
  'Claude 会先退出，再打开那个账号的窗口，对话都带过去。普通聊天、Cowork、定时任务和终端里的东西会停下，没发出去的文字不会跟过去。'
const REPLYING = 'Claude 正在回复，结束或停止后就可以换号。'
const TASK = { id: '1', type: 'shell', status: 'running', description: 'npm test' }

const talk = (id: string, busyAt: number | null): Conversation => ({ id, path: `/c/${id}.jsonl`, cwd: '/work', account: 'a', at: NOW, busyAt, window: 10 })

/** What stands below the table, without its buttons. */
const notesIn = (texts: string[]) => texts.slice(texts.lastIndexOf('编辑') + 1).filter(text => text !== '收起')

test('the button and every account open the accounts, and close them again', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  for (const key of ['choose', 'account-a', 'account-b']) {
    expect(await ui.find({ key: 'row-b' })).toBeFalsy()
    await ui.press({ key })
    expect(await ui.find({ key: 'row-b' })).toBeTruthy()
    await ui.press({ key })
  }
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'close' })
  expect(await ui.find({ key: 'row-b' })).toBeFalsy()
})

test('both limits of every account stand beside its name, and how old the figures are', async ($, on) => {
  fakeDesktop(on, { accounts: [ME, WORK, THIRD], stored: { readings: READINGS } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  const drawn = await ui.drawn()
  expect(textsIn(keyed(drawn, 'row-a'))).toEqual(['me@example.com', '本周额度约 6 小时后用完', '本周 95%', '周五 17:00 重置', '编辑'])
  expect(textsIn(keyed(drawn, 'row-b'))).toEqual([
    'work@example.com', '11 分钟前更新', '5 小时 74%', '17:00 重置', '本周 21%', '周五 17:00 重置', '换过去', '编辑',
  ])
  expect(textsIn(keyed(drawn, 'row-c'))).toEqual(['账号 C', '还没有读数', '换过去', '编辑'])
  // One that is missing leaves its place empty, so that the others stay below each other.
  const columns = ['row-a', 'row-b', 'row-c'].map(key => [...elementsIn(keyed(drawn, key))].filter(({ props }) => props?.width === 15).length)
  expect(columns).toEqual([2, 2, 2])
  // Only the account in use stands out.
  expect(['row-a', 'row-b', 'row-c'].map(key => Boolean(keyed(drawn, key).props?.backgroundColor))).toEqual([true, false, false])
  const colors = [...elementsIn(keyed(drawn, 'row-b'))].flatMap(({ props }) => props?.color ?? [])
  expect(colors).toEqual(['warning'])
  // Both rings of each: the week is yellow or red outside, five hours inside.
  const tips = ['row-a', 'row-b', 'row-c'].map(key => {
    const [ring] = [...elementsIn(keyed(drawn, key))].filter(({ type }) => type === 'Svg')
    return [...String(ring?.props?.source).matchAll(/class="tip"[^>]* fill="(#\w+)"/g)].map(([, color]) => color)
  })
  expect(tips).toEqual([['#FF7548'], ['#3FD2FF', '#FFD440'], []])
})

test('nothing is recommended: every other account can be chosen alike, one that is used up too', async ($, on) => {
  const usedUp = { fiveHour: limit(100, 2), week: limit(100, 50), at: NOW }
  fakeDesktop(on, { accounts: [ME, WORK, THIRD], stored: { readings: { ...READINGS, b: usedUp } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  const ways = (await ui.findAll({ type: 'Button', text: '换过去' })).map(({ key, props }) => [key, props.variant ?? 'secondary'])
  expect(ways).toEqual([['switch-b', 'secondary'], ['switch-c', 'secondary']])
})

test('of this account it is not said that its figures are new, since they always are', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: { fiveHour: null, week: limit(21, 50), at: NOW } } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(textsIn(keyed(await ui.drawn(), 'row-a'))).toEqual(['me@example.com', '本周 21%', '周五 17:00 重置', '编辑'])
})

test('figures of this account that are more than an hour old say so', async ($, on) => {
  fakeDesktop(on, { stored: { readings: { a: { ...READINGS.a!, at: NOW - 3 * HOUR } } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(textsIn(keyed(await ui.drawn(), 'row-a')).slice(0, 2)).toEqual(['me@example.com', '3 小时前更新'])
})

test('below them stands what a change does, and what it would stop', async ($, on) => {
  const conversations = [talk('x', NOW), talk('y', NOW), talk('z', null)]
  const world = fakeDesktop(on, { cwd: '/work/.claude/worktrees/fix', stored: { conversations } })
  await $.session.start(START)
  await $.classic.Stop({ stop_hook_active: false, background_tasks: [TASK] })
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([
    '还有 2 段对话正在进行，会停下。',
    '这段对话有 1 个后台任务，会停下，结果不会跟过去。',
    expect.stringMatching(/worktree.*先提交改动/),
    ABOUT,
  ])

  // What has stopped by itself is no longer mentioned.
  world.stored.conversations = [talk('x', null), talk('y', null)]
  await world.clock.advance(MINUTE)
  expect(notesIn(textsIn(await ui.drawn())).length).toBe(3)
})

test('with nothing to stop, there is only what a change always does', async ($, on) => {
  const closed = { ...talk('x', NOW), window: 20 }
  fakeDesktop(on, { stored: { conversations: [closed] } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([ABOUT])
})

test('from 200,000 tokens on, compacting first can be chosen, and is not to begin with', async ($, on) => {
  fakeDesktop(on, { tokens: 200_000 })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([
    '这段对话约 20 万 token，换过去要重读一遍。先压缩更省额度，但细节只剩摘要，还要等几分钟。',
    '☐ 先压缩再换',
    ABOUT,
  ])
  await ui.press({ key: 'compact' })
  expect((await ui.find({ key: 'compact' }))?.text).toBe('☑ 先压缩再换')
  await ui.press({ key: 'compact' })
  expect((await ui.find({ key: 'compact' }))?.text).toBe('☐ 先压缩再换')
})

test('an account with nothing left cannot compact, so that is not offered', async ($, on) => {
  fakeDesktop(on, { tokens: 300_000, stored: { readings: { a: { ...READINGS.a!, week: limit(100, 50) } } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  expect(await ui.find({ key: 'compact' })).toBeFalsy()
  expect(notesIn(textsIn(await ui.drawn()))).toEqual(['这段对话约 30 万 token，换过去要重读一遍。', ABOUT])
})

test('while Claude is replying, the accounts can be looked at, and it says when one can be chosen', async ($, on) => {
  fakeDesktop(on, { tokens: 300_000, stored: { conversations: [talk('x', NOW)] } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, props: { ...ROW.props, isWorking: true } })
  await ui.press({ key: 'account-b' })
  expect(await ui.find({ key: 'switch-b' })).toBeFalsy()
  expect(await ui.find({ key: 'edit-b' })).toBeTruthy()
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([REPLYING])
  await ui.redraw(ROW.props)
  expect(await ui.find({ key: 'switch-b' })).toBeTruthy()
})

test('from 78 cells on, the limits stand beside the names', async ($, on) => {
  fakeDesktop(on, { stored: { readings: READINGS } })
  await $.session.start(START)
  for (const [columns, isBeside] of [[77, false], [78, true]] as const) {
    const ui = await $.ui.mount({ ...ROW, requestId: `${columns}`, props: { ...ROW.props, bodyColumns: columns } })
    await ui.press({ key: 'choose' })
    expect(textsIn(keyed(await ui.drawn(), 'row-b')).includes('5 小时 74%')).toBe(isBeside)
    await ui.press({ key: 'close' })
  }
})

test('in a narrow window the limits stand below the name, each with its own', async ($, on) => {
  fakeDesktop(on, { stored: { readings: READINGS } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, props: { ...ROW.props, bodyColumns: 60 } })
  await ui.press({ key: 'choose' })
  const drawn = await ui.drawn()
  expect(textsIn(keyed(drawn, 'row-a'))).toEqual(['me@example.com', '本周额度约 6 小时后用完', '编辑', '本周 95%，周五 17:00 重置'])
  expect(textsIn(keyed(drawn, 'row-b'))).toEqual([
    'work@example.com', '11 分钟前更新', '换过去', '编辑', '5 小时 74%，17:00 重置', '本周 21%，周五 17:00 重置',
  ])
})

test('a phone has the figures without what only the Mac can do', async ($, on) => {
  fakeDesktop(on, { tokens: 300_000, stored: { readings: READINGS, conversations: [talk('x', NOW)] } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, surface: 'mobile' })
  await ui.press({ key: 'account-a' })
  expect(textsIn(keyed(await ui.drawn(), 'row-b'))).toContain('5 小时 74%')
  expect((await ui.findAll({ type: 'Button', text: '换过去' })).length).toBe(0)
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([])
})

test('with one account there is nothing to say about a change', async ($, on) => {
  fakeDesktop(on, { accounts: [ME], tokens: 300_000, stored: { readings: READINGS, conversations: [talk('x', NOW)] } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'account-a' })
  expect(await ui.find({ key: 'edit-a' })).toBeTruthy()
  expect(notesIn(textsIn(await ui.drawn()))).toEqual([])
})
