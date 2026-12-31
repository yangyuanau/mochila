import { expect, test } from 'claude-code/testing'

import { fakeDesktop, NOW, ROW, START, WORK } from './fakes'

const lastUsedIn = (account: string) => ({
  conversations: [{ id: 'sid', path: '/c/sid.jsonl', cwd: '/work', account, at: NOW - 1, busyAt: null, window: null }],
})
const KNOWN = { hasWarned: true }
const SAME_ONE = '对话在每个账号的窗口里都是同一份：在一边删掉，另一边也就没有了。'
const REFUSED = /没能接上这段对话/
const TALK = JSON.stringify({ type: 'user', uuid: '2', message: { role: 'user', content: '把登录模块拆开' } })

test('the first time a conversation comes from another account, it is said that every window shows the same one', async ($, on) => {
  const { stored } = fakeDesktop(on, { folder: WORK.folder, stored: lastUsedIn('a') })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: SAME_ONE })).toBeTruthy()
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ type: 'Text', text: SAME_ONE })).toBeFalsy()
  expect(stored.hasWarned).toBe(true)
})

test('it is not said again', async ($, on) => {
  fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: SAME_ONE })).toBeFalsy()
})

for (const [what, stored] of [['new', {}], ['that was used here before', lastUsedIn('b')]] as const) {
  test(`a conversation ${what} comes from nowhere`, async ($, on) => {
    fakeDesktop(on, { folder: WORK.folder, stored })
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    expect(await ui.find({ type: 'Text', text: SAME_ONE })).toBeFalsy()
    await $.classic.StopFailure({ error: 'invalid_request', error_details: '403 Forbidden' })
    expect(await ui.find({ type: 'Text', text: REFUSED })).toBeFalsy()
  })
}

test('an account that may not go on with a conversation offers a note to go on from in a new one', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
  world.files['/c/sid.jsonl'] = TALK
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await $.classic.StopFailure({ error: 'invalid_request', error_details: '403 Forbidden' })
  expect(await ui.find({ type: 'Text', text: REFUSED })).toBeTruthy()

  world.canCopy = false
  await ui.press({ key: 'copy' })
  world.canCopy = true
  await ui.press({ key: 'copy' })
  expect(world.toasts).toEqual(['没能复制，可以再试一次。', '交接说明已复制。新开一段对话，粘贴进去就能接着做。'])
  expect(world.copied.length).toBe(1)
  expect(world.copied[0]).toMatch(/把登录模块拆开/)
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ key: 'copy' })).toBeFalsy()
})

const FAILURES = [
  { why: 'a refusal that is only told in words', e: { error: 'unknown', last_assistant_message: 'API Error: 403 no' }, isRefused: true },
  { why: 'a failure without details', e: { error: 'invalid_request' }, isRefused: true },
  { why: 'another failure', e: { error: 'invalid_request', error_details: '400 Bad Request, request 14031' }, isRefused: false },
  { why: 'a limit', e: { error: 'rate_limit' }, isRefused: false },
  { why: 'an overload', e: { error: 'overloaded' }, isRefused: false },
  { why: 'a fault of the server', e: { error: 'server_error' }, isRefused: false },
] as const

for (const { why, e, isRefused } of FAILURES) {
  test(`after a move, ${why} ${isRefused ? 'counts' : 'does not count'} as a refusal`, async ($, on) => {
    fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
    await $.session.start(START)
    const ui = await $.ui.mount(ROW)
    await $.classic.StopFailure(e)
    expect(Boolean(await ui.find({ type: 'Text', text: REFUSED }))).toBe(isRefused)
  })
}

test('while Claude quits, a refusal does not take the place of the notice', async ($, on) => {
  fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'switch-a' })
  await $.classic.StopFailure({ error: 'invalid_request', error_details: '403 Forbidden' })
  expect(await ui.find({ type: 'Text', text: /正在退出 Claude/ })).toBeTruthy()
})

test('once this account has replied, the conversation is at home here', async ($, on) => {
  fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await $.classic.Stop({ stop_hook_active: false })
  await $.classic.StopFailure({ error: 'invalid_request', error_details: '403 Forbidden' })
  expect(await ui.find({ type: 'Text', text: REFUSED })).toBeFalsy()
})

test('the note can also be copied when Claude does not quit, and at any time behind ⋯', async ($, on) => {
  const world = fakeDesktop(on, { stored: KNOWN })
  world.canStart = false
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'switch-b' })
  await ui.press({ key: 'copy' })
  expect(world.toasts).toEqual(['这段对话里还没有可以交接的内容。'])
  await ui.press({ key: 'cancel' })

  world.files['/c/sid.jsonl'] = TALK
  await ui.press({ key: 'more' })
  await ui.press({ key: 'copy' })
  expect(world.copied.length).toBe(1)
})

test('a phone is not offered the note, which would land on the clipboard of the Mac', async ($, on) => {
  fakeDesktop(on, { folder: WORK.folder, stored: { ...lastUsedIn('a'), ...KNOWN } })
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, surface: 'mobile' })
  await $.classic.StopFailure({ error: 'invalid_request', error_details: '403 Forbidden' })
  expect(await ui.find({ key: 'copy' })).toBeFalsy()
  await ui.press({ key: 'more' })
  expect(await ui.find({ key: 'copy' })).toBeFalsy()
})
