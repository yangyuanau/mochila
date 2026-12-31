import { expect, test } from 'claude-code/testing'

import type { Conversation } from '../types'
import { textsIn } from './drawing'
import { APP, fakeDesktop, NOW, ROW, START, START_IN_TERMINAL, WORK } from './fakes'

const MINUTE = 60_000
/** What the plugin finds in the other window: where the way led, and the conversation to end with. */
const movedTo = (to: string, last: string) => JSON.stringify({ to, last })
const TO_WORK = [APP, '/x/Claude-B', 'work@example.com', 'sid', movedTo('/x/Claude-B', 'sid'), '/me/.mochila/arriving', '60', '30']
const GOING = '正在退出 Claude，马上打开 work@example.com 的窗口。'
const REPLYING = /Claude 正在回复/
const STAYED = 'Claude 没有完全退出，所以没有换号。请看看有没有弹窗在等你回答，然后再试一次。'
const HELD_BACK = '没有发出去：这段对话在别处有更新的内容。'
const MORE = '又有对话或任务开始了，Claude 一退出它们就会停下。要继续，请再点一次。'

const talk = (id: string, over: Partial<Conversation> = {}): Conversation => ({
  id,
  path: `/c/${id}.jsonl`,
  cwd: '/work',
  account: 'a',
  at: NOW,
  busyAt: null,
  window: 10,
  ...over,
})
const SAID = [{ role: 'user' as const, text: '你好', toolUses: [] }]
const TASK = { id: '1', type: 'shell', status: 'running', description: 'npm test' }
const typed = (text: string) => ({ text, wait: false, origin: { kind: 'composer' } }) as const

type Pressable = { press: (target: { key: string }) => Promise<unknown> }

/** Opens the accounts and chooses the other one there. */
async function goToWork(ui: Pressable): Promise<void> {
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'switch-b' })
}

test('once an account is chosen, Claude quits without another question, and that account opens with this conversation', async ($, on) => {
  const { started } = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  expect(started).toEqual([TO_WORK])
  expect(await ui.find({ type: 'Text', text: GOING })).toBeTruthy()
  expect(await ui.find({ key: 'switch-b' })).toBeFalsy()
  expect(await ui.find({ key: 'choose' })).toBeFalsy()
})

test('what is said while Claude is closed is in the same language', async ($, on) => {
  const world = fakeDesktop(on, { stored: { language: 'en' } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  expect(await ui.find({ type: 'Text', text: 'Claude is quitting. The window of work@example.com opens next.' })).toBeTruthy()
  expect(world.helper).toMatch(/Claude did not quit completely/)
  expect(world.helper).not.toMatch(/[\u4e00-\u9fff]/)
})

test('while Claude quits, nothing takes the place of the notice', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  await ui.press({ key: 'account-b' })
  expect(await ui.find({ type: 'Text', text: GOING })).toBeTruthy()
  expect(await ui.find({ key: 'row-b' })).toBeFalsy()
})

test('once Claude is about to quit, a reply that begins does not bring up other advice', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  await ui.redraw({ ...ROW.props, isWorking: true })
  expect(textsIn(await ui.drawn())).toContain(GOING)
  expect(textsIn(await ui.drawn())).not.toContain('回复完才能换号')
})

test('pressing twice opens one window, not two', async ($, on) => {
  const { started } = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await Promise.allSettled([ui.press({ key: 'switch-b' }), ui.press({ key: 'switch-b' })])
  expect(started).toEqual([TO_WORK])
})

test('before anything is said here, the conversation used last in this account goes along instead', async ($, on) => {
  const conversations = [talk('old', { at: NOW - 2 }), talk('last', { at: NOW - 1 }), talk('gone', { at: NOW }), talk('theirs', { account: 'b' })]
  const world = fakeDesktop(on, { stored: { conversations } })
  Object.assign(world, { held: [], written: [] })
  Object.assign(world.files, { '/c/old.jsonl': '', '/c/last.jsonl': '', '/c/theirs.jsonl': '' })
  await $.session.start(START)
  await goToWork(await $.ui.mount(ROW))
  expect(world.started).toEqual([TO_WORK.with(3, 'last').with(4, movedTo('/x/Claude-B', 'last'))])
})

test('with no conversation at all, the other account opens without one', async ($, on) => {
  const world = fakeDesktop(on)
  Object.assign(world, { held: [], written: [] })
  await $.session.start(START)
  await goToWork(await $.ui.mount(ROW))
  expect(world.started).toEqual([TO_WORK.with(3, '').with(4, movedTo('/x/Claude-B', ''))])
})

test('an account that was never open has yet to be signed in to, so its window is sent no conversation', async ($, on) => {
  const world = fakeDesktop(on)
  delete world.files[`${WORK.folder}/config.json`]
  await $.session.start(START)
  await goToWork(await $.ui.mount(ROW))
  expect(world.started).toEqual([TO_WORK.with(3, '')])
  expect(world.built.length).toBe(3)
})

for (const { what, begin } of [
  { what: 'another conversation', begin: 'talk' },
  { what: 'a background task', begin: 'task' },
] as const) {
  test(`when ${what} has begun since the accounts were opened, it takes a second press`, async ($, on) => {
    const world = fakeDesktop(on, { stored: { conversations: [talk('x', { busyAt: NOW })] } })
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    await ui.press({ key: 'choose' })
    if (begin === 'talk') {
      world.stored.conversations = [talk('x', { busyAt: NOW }), talk('y', { busyAt: NOW })]
    } else {
      await $.classic.Stop({ stop_hook_active: false, background_tasks: [TASK] })
    }

    await ui.press({ key: 'switch-b' })
    expect([world.started, world.toasts]).toEqual([[], [MORE]])
    expect(await ui.find({ type: 'Text', text: begin === 'talk' ? /还有 2 段对话正在进行/ : /1 个后台任务/ })).toBeTruthy()
    await ui.press({ key: 'switch-b' })
    expect(world.started).toEqual([TO_WORK])
  })
}

test('when less is running by then, one press is enough', async ($, on) => {
  const world = fakeDesktop(on, { stored: { conversations: [talk('x', { busyAt: NOW }), talk('y', { busyAt: NOW })] } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  world.stored.conversations = [talk('y', { busyAt: NOW })]
  await ui.press({ key: 'switch-b' })
  expect(world.started).toEqual([TO_WORK])
})

for (const { how, ends, reason } of [
  { how: 'done', ends: () => ({ messages: SAID }), reason: null },
  { how: 'refused', ends: () => ({ skip: '没有可以压缩的内容' }), reason: /没能压缩.*没有换号。原因：没有可以压缩的内容$/ },
  { how: 'broken', ends: () => Promise.reject(new Error('no answer')), reason: /没能压缩.*没有换号。原因：./ },
]) {
  test(`compacting first: ${how}`, async ($, on) => {
    const world = fakeDesktop(on, { tokens: 300_000 })
    const did: string[] = []
    // As in Claude Desktop, where only the command compacts, and answers with the text of an error.
    on('command.run', async (_, { command }) => {
      did.push(`/${command}, ${world.started.length} started`)

      return $.session.compact({ trigger: 'manual', messages: SAID }).then(() => ({}), error => ({ text: String(error) }))
    })
    on('session.compact', ends)
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    await ui.press({ key: 'choose' })
    await ui.press({ key: 'compact' })
    await ui.press({ key: 'switch-b' })
    await world.clock.settle()
    expect(did).toEqual(['/compact, 0 started'])
    expect(world.started).toEqual(reason ? [] : [TO_WORK])
    expect(world.toasts.length).toBe(reason ? 1 : 0)
    expect(world.toasts[0] ?? '').toMatch(reason ?? /^$/)
    expect(Boolean(await ui.find({ key: 'choose' }))).toBe(reason !== null)
  })
}

test('a long conversation moves as it is unless compacting was chosen', async ($, on) => {
  const { started } = fakeDesktop(on, { tokens: 300_000 })
  await $.session.start(START)
  await goToWork(await $.ui.mount(ROW))
  expect(started).toEqual([TO_WORK])
})

for (const { what, begins, isMore } of [
  { what: 'another conversation has begun to reply', begins: talk('y', { busyAt: NOW }), isMore: true },
  { what: 'nothing has begun', begins: talk('y'), isMore: false },
]) {
  test(`after minutes of compacting, when ${what}, ${isMore ? 'it takes another press' : 'it goes on by itself'}`, async ($, on) => {
    const agreed = talk('x', { busyAt: NOW })
    const world = fakeDesktop(on, { tokens: 300_000, stored: { conversations: [agreed] } })
    on('session.compact', () => ({ messages: SAID }))
    on('command.run', async () => {
      world.stored.conversations = [agreed, begins]
      world.tokens = undefined
      await $.session.compact({ trigger: 'manual', messages: SAID })

      return {}
    })
    await $.session.start(START)
    await $.classic.Stop({ stop_hook_active: false, background_tasks: [TASK] })
    const ui = await $.ui.mount(ROW)
    await ui.press({ key: 'choose' })
    await ui.press({ key: 'compact' })
    await ui.press({ key: 'switch-b' })
    await world.clock.settle()
    expect(world.started).toEqual(isMore ? [] : [TO_WORK])

    if (isMore) {
      expect(world.toasts).toEqual([MORE])
      expect(await ui.find({ type: 'Text', text: /还有 2 段对话正在进行/ })).toBeTruthy()
      // There is nothing left to compact.
      expect(await ui.find({ key: 'compact' })).toBeFalsy()
      await ui.press({ key: 'switch-b' })
      expect(world.started).toEqual([TO_WORK])
    }
  })
}

test('when a step after compacting fails, there is a way on that does not compact again', async ($, on) => {
  const world = fakeDesktop(on, { tokens: 300_000 })
  let compactions = 0
  on('session.compact', () => ({ messages: SAID }))
  on('command.run', async () => {
    compactions += 1
    await $.session.compact({ trigger: 'manual', messages: SAID })
    world.locked = 'conversations'

    return {}
  })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'compact' })
  await ui.press({ key: 'switch-b' })
  await world.clock.settle()
  expect(world.started).toEqual([])
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeTruthy()
  world.locked = ''
  await ui.press({ key: 'again' })
  expect([compactions, world.started]).toEqual([1, [TO_WORK]])
})

test('a compaction of something else does not count as this one', async ($, on) => {
  const world = fakeDesktop(on, { tokens: 300_000 })
  on('session.compact', (_, { trigger, agentId }) =>
    trigger === 'manual' && agentId === undefined ? { skip: '还不行' } : { messages: SAID },
  )
  on('command.run', async () => {
    await $.session.compact({ trigger: 'manual', messages: SAID })
    await $.session.compact({ trigger: 'manual', agentId: 'helper', messages: SAID })
    await $.session.compact({ trigger: 'precompute', messages: SAID })

    return {}
  })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'compact' })
  await ui.press({ key: 'switch-b' })
  await world.clock.settle()
  expect(world.started).toEqual([])
  expect(world.toasts[0] ?? '').toMatch(/原因：还不行$/)
})

test('a window that is behind does not compact, which would drop what is new elsewhere', async ($, on) => {
  const world = fakeDesktop(on, { tokens: 300_000 })
  const did: string[] = []
  on('command.run', (_, { command }) => {
    did.push(command)

    return {}
  })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.written.push('3')
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'compact' })
  await ui.press({ key: 'switch-b' })
  await world.clock.settle()
  expect([did, world.started]).toEqual([[], []])
  expect(await ui.find({ key: 'reopen' })).toBeTruthy()
})

test('when Claude is still there after 70 seconds, it says so and offers another try', async ($, on) => {
  const { clock, started } = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  await clock.advance(69_000)
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeFalsy()
  await clock.advance(1_000)
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeTruthy()
  await ui.press({ key: 'again' })
  expect(started).toEqual([TO_WORK, TO_WORK])
})

test('another try stops nothing new without saying so', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  await world.clock.advance(70_000)
  world.stored.conversations = [talk('x', { busyAt: NOW + 70_000 })]
  await ui.press({ key: 'again' })
  expect([world.started.length, world.toasts]).toEqual([1, [MORE]])
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /还有 1 段对话正在进行/ })).toBeTruthy()
  await ui.press({ key: 'again' })
  expect(world.started.length).toBe(2)
})

test('another try waits for a reply to end, and is not for a phone', async ($, on) => {
  const { clock } = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone' })
  await goToWork(ui)
  await clock.advance(70_000)
  expect(await phone.find({ type: 'Text', text: STAYED })).toBeTruthy()
  expect(await phone.find({ key: 'again' })).toBeFalsy()
  await ui.redraw({ ...ROW.props, isWorking: true })
  expect(await ui.find({ key: 'again' })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: REPLYING })).toBeTruthy()
  await ui.redraw({ ...ROW.props, isWorking: false })
  expect(await ui.find({ key: 'again' })).toBeTruthy()
})

test('when a step on the way out fails, there is a way on', async ($, on) => {
  const world = fakeDesktop(on)
  world.locked = WORK.folder
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  expect(world.started).toEqual([])
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeTruthy()
  world.locked = ''
  await ui.press({ key: 'again' })
  expect(world.started).toEqual([TO_WORK])
})

test('a plugin that is loaded again starts without the old notice', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  await $.session.start(START)
  expect(await ui.find({ type: 'Text', text: GOING })).toBeFalsy()
  expect(await ui.find({ key: 'choose' })).toBeTruthy()
})

test('when the helper does not start, it says so at once', async ($, on) => {
  const world = fakeDesktop(on)
  world.canStart = false
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await goToWork(ui)
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeTruthy()
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ type: 'Text', text: STAYED })).toBeFalsy()
  expect(await ui.find({ key: 'choose' })).toBeTruthy()
})

test('a message is held back once the conversation has gone on elsewhere, unless the person goes on here', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect((await $.prompt.submit(typed('一'))).drop).toBe(undefined)
  world.written.push('3')
  expect(await $.prompt.submit(typed('二'))).toEqual({ drop: HELD_BACK })
  expect(world.filled).toEqual(['二'])
  expect((await ui.find({ key: 'reopen' }))?.text).toBe('重新打开，看最新内容')
  expect((await ui.find({ key: 'stay' }))?.text).toBe('仍然在这里继续')
  await ui.press({ key: 'stay' })
  expect(await ui.find({ key: 'reopen' })).toBeFalsy()
  expect((await $.prompt.submit(typed('二'))).drop).toBe(undefined)
  // That answer was for one message: the other window may go on as well.
  expect((await $.prompt.submit(typed('三'))).drop).toBe(HELD_BACK)
})

test('after going back to an earlier message the next one is sent, and what is written elsewhere is still noticed', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  world.held = ['1', '2', '3', '4']
  world.written = ['1', '2', '3', '4']
  await $.session.state({ status: 'idle' })
  // The window drops what came after that message, and the file keeps it.
  world.held = ['1']
  await $.session.state({ status: 'idle' })
  expect((await $.prompt.submit(typed('换个做法'))).drop).toBe(undefined)
  world.written.push('5')
  expect((await $.prompt.submit(typed('再来'))).drop).toBe(HELD_BACK)
})

test('a conversation that opens at an earlier message is not behind either, also once the plugin is loaded again', async ($, on) => {
  const world = fakeDesktop(on)
  world.written = ['1', '2', '3']
  await $.session.start(START)
  expect((await $.prompt.submit(typed('换个做法'))).drop).toBe(undefined)
  world.written.push('4')
  await $.session.start(START)
  expect((await $.prompt.submit(typed('再来'))).drop).toBe(HELD_BACK)
})

for (const kind of ['scheduled-trigger', 'task-notification', 'bridge'] as const) {
  test(`a message is held back as well when it comes from ${kind}`, async ($, on) => {
    const world = fakeDesktop(on)
    await $.session.start(START)
    world.written.push('3')
    expect((await $.prompt.submit({ text: '一', wait: false, origin: { kind } })).drop).toBe(HELD_BACK)
    expect(world.filled).toEqual([])
  })
}

test('whoever writes from a phone can go on as well, but cannot make the Mac open Claude again', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile' })
  world.written.push('3')
  expect((await $.prompt.submit({ text: '一', wait: false, origin: { kind: 'bridge' } })).drop).toBe(HELD_BACK)
  expect(await phone.find({ key: 'reopen' })).toBeFalsy()
  await phone.press({ key: 'stay' })
  expect((await $.prompt.submit({ text: '一', wait: false, origin: { kind: 'bridge' } })).drop).toBe(undefined)
})

test('during a reply the file is ahead of the window, so nothing is held back', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  world.written.push('3')
  expect((await $.prompt.submit({ ...typed('一'), turnId: 't' })).drop).toBe(undefined)
})

for (const [where, folder] of [['a terminal', null], ['the window of an unknown account', '/x/Claude-New']] as const) {
  test(`nothing is held back in ${where}`, async ($, on) => {
    const world = fakeDesktop(on, { folder })
    await $.session.start(START)
    world.written.push('3')
    expect((await $.prompt.submit(typed('一'))).drop).toBe(undefined)
  })
}

const UNSENT = { session: 'sid', text: '第一行\n第二行', at: NOW }

test('a message that was held back is there again once Claude has been opened again', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.written.push('3')
  await $.prompt.submit(typed(UNSENT.text))
  // It is in the prompt box, so nothing is offered yet.
  expect(await ui.find({ key: 'put-back' })).toBeFalsy()
  await ui.press({ key: 'reopen' })
  expect(world.started.length).toBe(1)
  expect(world.stored.unsent).toEqual(UNSENT)
})

test('as long as it is in the prompt box it is not offered, not even when the plugin is loaded anew', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.written.push('3')
  await $.prompt.submit(typed(UNSENT.text))
  await $.session.start(START)
  expect(world.stored.unsent).toEqual(UNSENT)
  expect(await ui.find({ key: 'put-back' })).toBeFalsy()
})

test('it is offered in the window that opens, and goes back into the prompt box', async ($, on) => {
  const world = fakeDesktop(on, { stored: { unsent: UNSENT } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone' })
  expect(await phone.find({ key: 'put-back' })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /还没发出去：“第一行/ })).toBeTruthy()
  world.canFill = false
  await ui.press({ key: 'put-back' })
  expect(world.toasts).toEqual(['没能放回输入框，可以再试一次。'])
  world.canFill = true
  world.box = '刚打的字，'
  await ui.press({ key: 'put-back' })
  expect(world.box).toBe(`刚打的字，${UNSENT.text}`)
  expect(await ui.find({ key: 'put-back' })).toBeFalsy()
  // Claude may be opened once more before it is sent.
  expect(world.stored.unsent).toEqual(UNSENT)
  await $.prompt.submit(typed('改过的'))
  expect(world.stored.unsent).toBe(undefined)
})

test('a message that was held back is kept for a day at most, whichever conversation is opened next', async ($, on) => {
  const old = { ...UNSENT, session: 'other', at: NOW - 24 * 60 * MINUTE - 1 }
  const world = fakeDesktop(on, { stored: { unsent: old } })
  await $.session.start(START)
  expect(world.stored.unsent).toBe(undefined)

  world.stored.unsent = { ...old, at: NOW - 24 * 60 * MINUTE }
  await $.session.start(START)
  expect(world.stored.unsent).toBeTruthy()
})

for (const { what, unsent } of [
  { what: 'of another conversation', unsent: { ...UNSENT, session: 'other' } },
  { what: 'from more than a day ago', unsent: { ...UNSENT, at: NOW - 24 * 60 * MINUTE - 1 } },
  { what: 'that nobody can read', unsent: { ...UNSENT, text: null } },
]) {
  test(`a message ${what} is not offered`, async ($, on) => {
    fakeDesktop(on, { stored: { unsent } })
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    expect(await ui.find({ key: 'put-back' })).toBeFalsy()
  })
}

test('it is no longer kept once the person does not want it, or has sent it after all', async ($, on) => {
  const world = fakeDesktop(on, { stored: { unsent: UNSENT } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'drop' })
  expect(await ui.find({ key: 'drop' })).toBeFalsy()
  expect(world.stored.unsent).toBe(undefined)

  world.stored.unsent = UNSENT
  await $.session.start(START)
  await $.prompt.submit(typed('先说别的'))
  expect(await ui.find({ key: 'put-back' })).toBeTruthy()
  await $.prompt.submit(typed(UNSENT.text))
  expect(await ui.find({ key: 'put-back' })).toBeFalsy()
  expect(world.stored.unsent).toBe(undefined)

  // Whatever is sent from the box that holds it takes its place.
  world.written.push('3')
  await $.prompt.submit(typed(UNSENT.text))
  await ui.press({ key: 'stay' })
  await $.prompt.submit(typed('改过的'))
  expect(world.stored.unsent).toBe(undefined)
})

test('a message that does not go back into the prompt box is offered at once', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.written.push('3')
  world.canFill = false
  await $.prompt.submit(typed(UNSENT.text))
  expect(await ui.find({ key: 'reopen' })).toBeTruthy()
  expect(await ui.find({ key: 'put-back' })).toBeTruthy()
})

test('what opening it again stops stands there before the press', async ($, on) => {
  const conversations = [talk('x', { busyAt: NOW })]
  const world = fakeDesktop(on, { folder: WORK.folder, tokens: 500_000, stored: { conversations } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const phone = await $.ui.mount({ ...ROW, surface: 'mobile', requestId: 'phone' })
  world.written.push('3')
  await $.prompt.submit(typed('一'))
  // The message is kept, so nothing is said of text that stays behind, nor of the length: this account reads on.
  const isOld = '这段对话在别处有更新的内容，这个窗口里看到的是旧的。'
  const notes = ['重新打开时 Claude 会先退出，普通聊天、Cowork 和终端里的东西会停下。', '还有 1 段对话正在进行，会停下。']
  const shown = async (drawing: typeof ui | typeof phone) => textsIn(await drawing.drawn()).slice(textsIn(await drawing.drawn()).indexOf(isOld))
  expect(await shown(ui)).toEqual([isOld, ...notes, '重新打开，看最新内容', '仍然在这里继续'])
  expect(await shown(phone)).toEqual([isOld, '仍然在这里继续'])
  await ui.press({ key: 'reopen' })
  // The account stays the same, so there is nothing for the others to come along to.
  expect(world.started).toEqual([TO_WORK.with(4, '')])
})

test('a worktree is at risk when this account is left, not when its window is opened again', async ($, on) => {
  const world = fakeDesktop(on, { cwd: '/work/.claude/worktrees/fix' })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const isSaid = async (text: string | RegExp) => Boolean(await ui.find({ type: 'Text', text }))
  world.written.push('3')
  await $.prompt.submit(typed('一'))
  expect([await isSaid(/重新打开时 Claude 会先退出/), await isSaid(/worktree/)]).toEqual([true, false])
  await ui.press({ key: 'reopen' })
  await world.clock.advance(70_000)
  expect([await isSaid(STAYED), await isSaid(/worktree/)]).toEqual([true, false])

  await ui.press({ key: 'cancel' })
  await goToWork(ui)
  await world.clock.advance(70_000)
  expect([await isSaid(STAYED), await isSaid(/worktree/)]).toEqual([true, true])
})

test('when more is running by then, opening it again takes a second press too', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.written.push('3')
  await $.prompt.submit(typed('一'))
  world.stored.conversations = [talk('x', { busyAt: NOW })]
  await ui.press({ key: 'reopen' })
  expect([world.started, world.toasts]).toEqual([[], [MORE]])
  expect(await ui.find({ type: 'Text', text: /还有 1 段对话正在进行/ })).toBeTruthy()
  await ui.press({ key: 'reopen' })
  expect(world.started.length).toBe(1)
})

test('a claude typed in the terminal panel of the app is no conversation of its window', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START_IN_TERMINAL)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text' })).toBeFalsy()
  await $.session.state({ status: 'busy' })
  expect(world.stored).toEqual({})
})

test('a conversation that has loaded says so, and is noted under the account of this window', async ($, on) => {
  const world = fakeDesktop(on, { folder: '/x/Claude-B' })
  world.files['/me/.mochila/arriving'] = 'sid'
  await $.session.start(START)
  expect(world.files['/me/.mochila/arriving']).toBe(undefined)
  expect(world.stored.conversations).toEqual([talk('sid', { account: 'b' })])
})

test('while it is replying or waiting for an answer, it says so every minute', async ($, on) => {
  const { clock, stored } = fakeDesktop(on)
  const busyAt = () => (stored.conversations as Conversation[])[0]!.busyAt
  await $.session.start(START)
  await $.session.state({ status: 'busy' })
  expect(busyAt()).toBe(NOW)
  await clock.advance(MINUTE)
  await $.session.state({ status: 'waiting' })
  await clock.advance(4 * MINUTE)
  expect(busyAt()).toBe(NOW + 5 * MINUTE)
  await $.session.state({ status: 'idle' })
  await clock.advance(MINUTE)
  expect(busyAt()).toBe(null)
})
