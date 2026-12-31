import { expect, test } from 'claude-code/testing'

import { toBring } from '../hooks/bring'
import type { Listed } from '../hooks/bring'
import type { Conversation } from '../types'
import { textsIn } from './drawing'
import { APP, fakeDesktop, HOUR, ME, NOW, ROW, START, THIRD, WORK } from './fakes'

const USUAL = '/me/Library/Application Support/Claude'
const MOVED = '/me/.mochila/moved'
const BRINGING = '/me/.mochila/bringing'
const TURN = '/me/.mochila/turn'
const PROGRESS = /正在带过来/

/** A conversation as Claude lists it, last used this many hours ago. */
const listed = (id: string, hours: number, over: Partial<Listed> = {}): Listed => ({
  id,
  cwd: `/work/${id}`,
  at: NOW - hours * HOUR,
  isArchived: false,
  isRun: false,
  turns: 3,
  parent: '',
  isThere: true,
  isTrusted: true,
  ...over,
})

/** What the helper is given to bring these, in this order. */
const toGo = (sessions: string[], { last = 'sid', left = 0, untrusted = 0, folder = WORK.folder } = {}) => [
  APP, '10', folder, last, '/me/.mochila/arriving', BRINGING, '15', String(left), String(untrusted), ...sessions,
]

/** What it writes down on the way. */
const step = (over: object = {}) => JSON.stringify({ turn: '7', step: 6, total: 9, left: 0, untrusted: 0, last: 'sid', at: NOW, ...over })

test('what comes along is what the other accounts list, and this one does not', () => {
  const others = [
    listed('new', 1),
    listed('old', 9),
    listed('here', 2),
    listed('put-away-here', 3),
    listed('put-away-there', 4, { isArchived: true }),
    listed('gone', 5, { isThere: false }),
    // What a scheduled task did by itself is no conversation on its account's list either.
    listed('alarm', 6, { isRun: true, turns: 1 }),
    // A third account has it too, and used it last.
    listed('old', 0),
  ]
  const mine = [listed('here', 7), listed('put-away-here', 8, { isArchived: true })]
  // The one used last comes last, so that it ends on top.
  expect(toBring(mine, others, 30)).toEqual({ sessions: ['new', 'old'], left: 0, untrusted: 0 })
  expect(toBring(mine, [], 30)).toEqual({ sessions: [], left: 0, untrusted: 0 })
})

test('what a scheduled task did by itself stays behind, until somebody goes on there', () => {
  const run = (id: string, turns: number) => listed(id, 1, { isRun: true, turns })
  // An account that such a run was brought to before lists it as any other conversation, and counts from there.
  const brought = (id: string, turns: number) => listed(id, 2, { turns })
  const others = [run('alarm', 1), run('talk', 2), run('late', 1), brought('late', 1), run('old', 1), brought('old', 0), run('fails', 0)]
  expect(toBring([], others, 30).sessions.toSorted()).toEqual(['late', 'talk'])
})

test('those in a folder that Claude has yet to ask about stay behind', () => {
  // Opening one would have Claude take the folder for trusted, and nobody would be asked.
  const strange = { isTrusted: false }
  const others = [
    listed('here', 1, strange),
    listed('unknown', 2, strange),
    listed('gone', 3, { ...strange, isThere: false }),
    listed('put-away', 4, { ...strange, isArchived: true }),
    listed('alarm', 5, { ...strange, isRun: true, turns: 1 }),
    listed('a', 6),
    listed('b', 7),
  ]
  expect(toBring([listed('here', 1)], others, 1)).toEqual({ sessions: ['a'], left: 1, untrusted: 1 })
})

test('when they are too many, the latest of each folder comes before the rest', () => {
  const others = [
    listed('shop-1', 1, { cwd: '/shop' }),
    listed('shop-2', 2, { cwd: '/shop' }),
    listed('shop-3', 3, { cwd: '/shop' }),
    listed('notes', 40, { cwd: '/notes' }),
    listed('blog', 50, { cwd: '/blog' }),
  ]
  expect(toBring([], others, 4)).toEqual({ sessions: ['blog', 'notes', 'shop-2', 'shop-1'], left: 1, untrusted: 0 })
  expect(toBring([], others, 2)).toEqual({ sessions: ['notes', 'shop-1'], left: 3, untrusted: 0 })
})

test('a conversation ends up right above those that were started from it', () => {
  const others = [
    listed('notes', 2),
    listed('shop', 9),
    listed('shop-new', 1, { parent: 'shop' }),
    listed('shop-old', 5, { parent: 'shop' }),
    listed('shop-old-fix', 7, { parent: 'shop-old' }),
    // Here nobody knows the one it was started from.
    listed('blog', 3, { parent: 'put-away' }),
  ]
  // The one opened last is the first on the list.
  const list = (most: number) => toBring([], others, most).sessions.toReversed()
  expect(list(30)).toEqual(['shop', 'shop-new', 'shop-old', 'shop-old-fix', 'notes', 'blog'])
  expect(list(3)).toEqual(['shop-new', 'notes', 'blog'])
})

test('conversations that were each started from the other, which cannot be, still come along', () => {
  const others = [listed('a', 1, { parent: 'b' }), listed('b', 2, { parent: 'a' }), listed('c', 3, { parent: 'c' })]
  expect(toBring([], others, 30).sessions.toSorted()).toEqual(['a', 'b', 'c'])
})

test('after a change of accounts, what is missing in this window comes along', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder, accounts: [ME, WORK, THIRD] })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = {
    [USUAL]: [listed('sid', 0), listed('a', 1), listed('b', 2)],
    [THIRD.folder]: [listed('c', 1.5)],
    [WORK.folder]: [listed('b', 2)],
  }
  await $.session.start(START)
  await world.clock.settle()
  // This conversation is here, whether or not Claude has written that down by now.
  expect(world.brought).toEqual([toGo(['c', 'a'])])
  expect(Object.keys(world.files).filter(file => file.startsWith(MOVED))).toEqual([])
  const ui = await $.ui.mount(ROW)
  expect(textsIn(await ui.drawn())).toContain('正在带过来：1 / 2 段对话。窗口会自己翻动，先别操作。')
})

test('in a new account, the one from before has its place among the others, and stays on screen', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  Object.assign(world, { held: [], written: [] })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'before' })
  world.lists = { [USUAL]: [listed('newer', 1), listed('before', 2), listed('older', 3)] }
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([toGo(['older', 'before', 'newer'], { last: 'before' })])
})

for (const [what, held, last] of [['this one', ['1', '2'], 'sid'], ['the one used last, when nothing was said here yet,', [], '']] as const) {
  test(`after a move from the Dock, ${what} stays on screen`, async ($, on) => {
    const world = fakeDesktop(on, { folder: WORK.folder })
    Object.assign(world, { held, written: held })
    world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: '' })
    world.lists = { [USUAL]: [listed('a', 1)] }
    await $.session.start(START)
    await world.clock.settle()
    expect(world.brought).toEqual([toGo(['a'], { last })])
  })
}

test('no more come than this Mac has room for, and it is said how many do not', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.memory = 8
  world.lists = { [USUAL]: Array.from({ length: 40 }, (_, i) => listed(`n${i}`, i + 1)) }
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([toGo(['n7', 'n6', 'n5', 'n4', 'n3', 'n2', 'n1', 'n0'], { left: 32 })])
  const ui = await $.ui.mount(ROW)
  expect(textsIn(await ui.drawn())).toContain('还有 32 段这次没带：一次最多带这么多。以后在 ⋯ 里可以接，下次换号也会接着带。')
})

test('on a Mac with much memory, thirty come at a time', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: Array.from({ length: 40 }, (_, i) => listed(`n${i}`, i + 1)) }
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought[0]?.slice(7, 11)).toEqual(['10', '0', 'n29', 'n28'])
})

const STAYED = '有 2 段没带：它们的文件夹，你还没让 Claude 信任。在原来的账号里打开，发条消息，Claude 会问你。'

test('it is said how many stay behind because Claude has yet to ask about their folder', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: [listed('a', 1), listed('x', 2, { isTrusted: false }), listed('y', 3, { isTrusted: false })] }
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([toGo(['a'], { untrusted: 2 })])
  expect(textsIn(await (await $.ui.mount(ROW)).drawn())).toContain(STAYED)
})

// Claude Code keeps all it has in one folder, but this file beside the usual one.
for (const [own, noted] of [['/me/.claude', '/me/.claude.json'], ['/elsewhere', '/elsewhere/.claude.json']] as const) {
  test(`whether a folder is trusted stands in ${noted} when Claude Code has its files in ${own}`, async ($, on) => {
    const world = fakeDesktop(on, { folder: WORK.folder, transcript: `${own}/projects/-work/sid.jsonl` })
    world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
    await $.session.start(START)
    await world.clock.settle()
    expect(world.looked).toEqual([`${own}/projects`, noted, WORK.folder, USUAL])
  })
}

test('a conversation that is shown on the way says how many stay behind as well', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world.files, { [BRINGING]: step({ untrusted: 2 }), [TURN]: '7\n' })
  await $.session.start(START)
  expect(textsIn(await (await $.ui.mount(ROW)).drawn())).toContain(STAYED)
})

test('when Claude’s lists cannot be read, what the plugin has seen comes along', async ($, on) => {
  const seen = (id: string, over: Partial<Conversation> = {}): Conversation => ({
    id, path: `/c/${id}.jsonl`, cwd: '/shop', account: 'a', at: NOW - HOUR, busyAt: null, window: null, ...over,
  })
  const conversations = [seen('x'), seen('older', { at: NOW - 2 * HOUR }), seen('mine', { account: 'b' }), seen('deleted'), seen('moved', { cwd: '/gone' })]
  const world = fakeDesktop(on, { folder: WORK.folder, stored: { conversations } })
  Object.assign(world.files, { '/c/x.jsonl': '', '/c/older.jsonl': '', '/c/mine.jsonl': '', '/c/moved.jsonl': '', '/shop/a': '' })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = null
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([toGo(['older', 'x'])])
})

test('when nothing is missing, nothing moves', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: [listed('a', 1)], [WORK.folder]: [listed('a', 1)] }
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([])
  expect(await (await $.ui.mount(ROW)).find({ type: 'Text', text: PROGRESS })).toBeFalsy()
})

const NOT_FOR_US = {
  'the way led to another account': JSON.stringify({ to: '/x/Claude-C', last: 'sid' }),
  'nobody can read where the way led': 'nonsense',
}

for (const [why, moved] of Object.entries(NOT_FOR_US)) {
  test(`when ${why}, nothing comes along, and the word is left alone`, async ($, on) => {
    const world = fakeDesktop(on, { folder: WORK.folder })
    world.files[MOVED] = moved
    world.lists = { [USUAL]: [listed('a', 1)] }
    await $.session.start(START)
    await world.clock.settle()
    expect([world.brought, world.files[MOVED]]).toEqual([[], moved])
  })
}

test('only one of two conversations that load at once brings the others', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: [listed('a', 1)] }
  world.raced = MOVED
  await $.session.start(START)
  await world.clock.settle()
  expect(world.brought).toEqual([])
})

test('every conversation shows how far it is, until the last one is here', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world.files, { [BRINGING]: step(), [TURN]: '7\n' })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(textsIn(await ui.drawn())).toContain('正在带过来：6 / 9 段对话。窗口会自己翻动，先别操作。')
  expect(textsIn(await ui.drawn()).filter(text => text.includes('没带'))).toEqual([])
  // Meanwhile there is one thing to do.
  expect([await ui.find({ key: 'choose' }), await ui.find({ key: 'more' })]).toEqual([undefined, undefined])

  world.files[BRINGING] = step({ step: 7 })
  await world.clock.advance(1_000)
  expect(textsIn(await ui.drawn())).toContain('正在带过来：7 / 9 段对话。窗口会自己翻动，先别操作。')

  delete world.files[BRINGING]
  await world.clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
  expect(await ui.find({ key: 'choose' })).toBeTruthy()
})

const LEFT_BEHIND = { 'another turn has begun since': step({ turn: '6' }), 'the helper was ended long ago': step({ at: NOW - 60_000 }) }

for (const [why, left] of Object.entries(LEFT_BEHIND)) {
  test(`a step that was written down before ${why} counts for nothing`, async ($, on) => {
    const world = fakeDesktop(on)
    Object.assign(world.files, { [BRINGING]: left, [TURN]: '7\n' })
    await $.session.start(START)
    await world.clock.settle()
    expect(await (await $.ui.mount(ROW)).find({ type: 'Text', text: PROGRESS })).toBeFalsy()
  })
}

test('the one who brings them waits a while for the helper to begin', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: [listed('a', 1), listed('b', 2)] }
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await world.clock.advance(3_000)
  expect(textsIn(await ui.drawn())).toContain('正在带过来：1 / 2 段对话。窗口会自己翻动，先别操作。')
  world.files[BRINGING] = step({ turn: '1', step: 2, total: 2, at: NOW + 3_000 })
  await world.clock.advance(1_000)
  expect(textsIn(await ui.drawn())).toContain('正在带过来：2 / 2 段对话。窗口会自己翻动，先别操作。')
  delete world.files[BRINGING]
  await world.clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
})

test('a helper that never begins is not waited for forever', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  world.files[MOVED] = JSON.stringify({ to: WORK.folder, last: 'sid' })
  world.lists = { [USUAL]: [listed('a', 1)] }
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await world.clock.advance(20_000)
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
})

test('it can be stopped from any conversation, and then ends with the one from before', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world.files, { [BRINGING]: step({ last: 'before', left: 3 }), [TURN]: '7\n' })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'stop' })
  expect(world.brought).toEqual([toGo([], { last: 'before', folder: USUAL })])
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
  // What it had written down belongs to an earlier turn by now.
  await world.clock.advance(5_000)
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
})

test('when it cannot be stopped, that is said', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world.files, { [BRINGING]: step(), [TURN]: '7\n' })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.canStart = false
  await ui.press({ key: 'stop' })
  expect(world.toasts).toEqual(['没能停下，可以再试一次。'])
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeTruthy()
})

test('a phone shows none of this, since it is the Mac whose window changes', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world.files, { [BRINGING]: step(), [TURN]: '7\n' })
  await $.session.start(START)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile' })
  expect(await phone.find({ type: 'Text', text: PROGRESS })).toBeFalsy()
  expect(await phone.find({ key: 'stop' })).toBeFalsy()
})

const FROM_A: Conversation = { id: 'sid', path: '/c/sid.jsonl', cwd: '/work', account: 'a', at: NOW - HOUR, busyAt: null, window: null }
const SAME_ONE = /对话在每个账号的窗口里都是同一份/

for (const [what, last, isUsed] of [['only passes by', 'another', false], ['stays on screen in the end', 'sid', true]] as const) {
  test(`a conversation that ${what} ${isUsed ? 'counts' : 'does not count'} as used here`, async ($, on) => {
    const world = fakeDesktop(on, { folder: WORK.folder, stored: { conversations: [FROM_A] } })
    Object.assign(world.files, { [BRINGING]: step({ last }), [TURN]: '7\n' })
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    expect((world.stored.conversations as Conversation[])[0]?.account).toBe(isUsed ? 'b' : 'a')
    // Said once, and not where nobody has the time to read it.
    expect(Boolean(await ui.find({ type: 'Text', text: SAME_ONE }))).toBe(isUsed)
  })
}

test('the last one to pass by does not count as used here either, however quick the helper is', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder, stored: { conversations: [FROM_A] } })
  Object.assign(world.files, { [BRINGING]: step({ step: 9, last: 'another' }), [TURN]: '7\n', '/me/.mochila/arriving': 'sid' })
  world.goOn = () => {
    delete world.files[BRINGING]
  }
  await $.session.start(START)
  expect((world.stored.conversations as Conversation[])[0]?.account).toBe('a')
  expect(world.files['/me/.mochila/arriving']).toBe(undefined)
})

test('all of them can be brought from the list as well', async ($, on) => {
  const world = fakeDesktop(on, { stored: { conversations: [{ ...FROM_A, id: 'x', path: '/c/x.jsonl', account: 'b' }] } })
  world.files['/c/x.jsonl'] = JSON.stringify({ type: 'user', uuid: '1' })
  world.lists = { [WORK.folder]: [listed('x', 1), listed('y', 2)] }
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  expect((await ui.find({ key: 'bring-all' }))?.props.label).toBe('全部带过来')
  await ui.press({ key: 'bring-all' })
  expect(world.brought).toEqual([toGo(['y', 'x'], { folder: USUAL })])
  expect(await ui.find({ type: 'Text', text: PROGRESS })).toBeTruthy()
  expect(await ui.find({ key: 'bring-all' })).toBeFalsy()
})

test('when there is nothing to bring from the list, or no way to, it says so', async ($, on) => {
  const world = fakeDesktop(on, { stored: { conversations: [{ ...FROM_A, id: 'x', path: '/c/x.jsonl', account: 'b' }] } })
  world.files['/c/x.jsonl'] = JSON.stringify({ type: 'user', uuid: '1' })
  world.lists = { [WORK.folder]: [listed('x', 1)], [USUAL]: [listed('x', 1)] }
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'more' })
  await ui.press({ key: 'list' })
  await ui.press({ key: 'bring-all' })
  expect([world.brought, world.toasts]).toEqual([[], ['别的账号里的对话，这里都有了。']])
  expect(await ui.find({ key: 'bring-all' })).toBeTruthy()

  world.lists = { [WORK.folder]: [listed('y', 1, { isTrusted: false })] }
  await ui.press({ key: 'bring-all' })
  expect(world.toasts.at(-1)).toBe(STAYED.replace('2', '1'))

  // With two windows open, macOS would choose which one shows them.
  world.lists = { [WORK.folder]: [listed('y', 1)] }
  world.beside = [WORK.folder]
  await ui.press({ key: 'bring-all' })
  expect([world.brought, world.toasts.at(-1)]).toEqual([[], '另一个账号的 Claude 还开着。请先退出它，再试一次。'])
})
