import { expect, test } from 'claude-code/testing'

import type { Conversation } from '../types'
import { elementsIn, keyed, textsIn } from './drawing'
import { APP, fakeDesktop, ME, NOW, ROW, START, WORK } from './fakes'

const FILE = '/me/.mochila/accounts.json'
const ENTRIES = '/me/Applications/Mochila'
const NEW = { ...WORK, folder: '/me/Library/Application Support/Claude-B' }
/** Its window has yet to be signed in to and can show no conversation, but the plugin there will know which one it was. */
const TO_NEW = [APP, NEW.folder, 'work@example.com', '', JSON.stringify({ to: NEW.folder, last: 'sid' }), '/me/.mochila/arriving', '60', '30']

async function turns(count: number): Promise<void> {
  for (let i = 0; i < count; i += 1) {
    await null
  }
}

/** Until an entry is being made. If none ever is, the test fails instead of waiting for good. */
async function untilBuilding(world: { isBuilding: boolean }): Promise<void> {
  for (let i = 0; !world.isBuilding && i < 100_000; i += 1) {
    await null
  }

  expect(world.isBuilding).toBe(true)
}

type Pressable = { press: (target: { key: string }) => Promise<unknown> }

/** Opens an account's editor the way there is: from the table of all accounts. */
async function edit(ui: Pressable, id: string): Promise<void> {
  await ui.press({ key: 'account-a' })
  await ui.press({ key: `edit-${id}` })
}

const talk = (id: string): Conversation => ({ id, path: `/c/${id}.jsonl`, cwd: '/work', account: 'a', at: NOW, busyAt: NOW, window: 10 })

test('another account is added by signing in to it in a window of its own', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add' })
  expect(await ui.find({ key: 'add' })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /Claude 会先退出，再打开一个新窗口，请在那里登录/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /没发出去的文字不会跟过去/ })).toBeTruthy()
  await ui.input({ key: 'name-', text: ' work@example.com ', kind: 'change' })
  await ui.press({ key: 'log-in' })

  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, NEW])
  expect(world.started).toEqual([TO_NEW])
  expect(world.built).toEqual([
    `${ENTRIES}/work@example.com.app B #F97316`,
    `${ENTRIES}/me@example.com.app A #3B82F6`,
    `show ${ENTRIES}/work@example.com.app ${ENTRIES}/me@example.com.app`,
  ])
  expect(await ui.find({ type: 'Text', text: /马上打开 work@example.com 的窗口/ })).toBeTruthy()
})

test('an account needs no name, and nobody is asked for its plan', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add' })
  expect(textsIn(await ui.drawn()).filter(text => /Pro|Max|Ultra|套餐/.test(text))).toEqual([])
  await ui.press({ key: 'log-in' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, { ...NEW, name: '' }])
  expect(await ui.find({ type: 'Text', text: /马上打开 账号 B 的窗口/ })).toBeTruthy()
})

test('pressing again and again adds one account', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add' })
  const presses: Promise<unknown>[] = []

  for (let i = 0; i < 20; i += 1) {
    presses.push(ui.press({ key: 'log-in' }))
    await turns(20)
  }

  await Promise.allSettled(presses)
  expect(JSON.parse(world.files[FILE]!).length).toBe(2)
  expect(world.started.length).toBe(1)
})

test('what signing in would stop is said here too, and nothing is added while there is more than that', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME], stored: { conversations: [talk('x')] } })
  // What an earlier account left in the folder of the next letter is not taken over.
  world.files['/me/Library/Application Support/Claude-B/config.json'] = '{}'
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add' })
  expect(await ui.find({ type: 'Text', text: /还有 1 段对话正在进行/ })).toBeTruthy()
  world.stored.conversations = [talk('x'), talk('y')]
  await ui.input({ key: 'name-', text: 'third', kind: 'change' })
  await ui.press({ key: 'log-in' })
  expect([world.started, world.toasts.length, JSON.parse(world.files[FILE]!)]).toEqual([[], 1, [ME]])
  expect(await ui.find({ type: 'Text', text: /还有 2 段对话正在进行/ })).toBeTruthy()
  expect((await ui.find({ key: 'name-' }))?.props.value).toBe('third')

  const folder = '/me/Library/Application Support/Claude-C'
  world.canBuild = false
  await ui.press({ key: 'log-in' })
  expect(JSON.parse(world.files[FILE]!)[1].folder).toBe(folder)
  expect(world.toasts.at(-1)).toBe('没能生成 Dock 图标，可以之后在“编辑”里再试。')
  expect(world.started).toEqual([[APP, folder, 'third', '', JSON.stringify({ to: folder, last: 'sid' }), '/me/.mochila/arriving', '60', '30']])
})

test('with several accounts, adding one more is behind ⋯', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ key: 'add' })).toBeFalsy()
  await ui.press({ key: 'more' })
  await ui.press({ key: 'add' })
  await ui.input({ key: 'name-', text: 'never mind', kind: 'change' })
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ key: 'name-' })).toBeFalsy()
  await ui.press({ key: 'more' })
  await ui.press({ key: 'add' })
  expect((await ui.find({ key: 'name-' }))?.props.value).toBe('')
})

test('in the middle of a reply an account can be described, but not signed in to', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, props: { ...ROW.props, isWorking: true } })
  await edit(ui, 'b')
  expect(await ui.find({ key: 'name-b' })).toBeTruthy()
  await ui.press({ key: 'more' })
  await ui.press({ key: 'add' })
  expect(await ui.find({ key: 'log-in' })).toBeFalsy()
  expect(textsIn(await ui.drawn())).toContain('回复完才能去登录')
  await ui.redraw({ ...ROW.props, isWorking: false })
  expect(await ui.find({ key: 'log-in' })).toBeTruthy()
})

test('the editor holds the name and the Dock icon, with the words beside the fields and room for them', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  const drawn = await ui.drawn()
  expect(textsIn(keyed(drawn, 'editor-b'))).toEqual(['名字', '保存', 'Dock 图标', ' ', '✓', ' ', ' ', ' ', '生成图标', '移除这个账号', '返回'])
  // A label or a name of its own for Enter would take room from the field.
  const fields = [...elementsIn(drawn)].filter(({ children }) => children?.some(child => typeof child !== 'string' && child.type === 'Input'))
  expect(fields.map(({ props, children }) => [props?.width, children])).toMatchObject([
    [31, [{ props: { key: 'name-b', value: 'work@example.com', submitLabel: '↵' } }]],
    [8, [{ props: { key: 'letter-b', value: 'B', submitLabel: '↵' } }]],
  ])
  expect([...elementsIn(drawn)].filter(({ type, props }) => type === 'Input' && props?.label)).toEqual([])
})

test('a name is saved with the button, with Enter, or by leaving the editor, and the accounts show it', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const nameNow = () => JSON.parse(world.files[FILE]!)[1].name
  await edit(ui, 'b')
  await ui.input({ key: 'name-b', text: '一', kind: 'change' })
  await ui.press({ key: 'save-b' })
  expect([nameNow(), textsIn(keyed(await ui.drawn(), 'row-b'))[0]]).toEqual(['一', '一'])
  await ui.press({ key: 'edit-b' })
  await ui.input({ key: 'name-b', text: '二' })
  expect([nameNow(), textsIn(keyed(await ui.drawn(), 'row-b'))[0]]).toEqual(['二', '二'])
  for (const [name, way] of [['三', 'back'], ['四', 'more'], ['五', 'account-a'], ['六', 'choose']] as const) {
    await ui.press({ key: 'account-b' })
    if (!(await ui.find({ key: 'edit-b' }))) {
      await ui.press({ key: 'account-b' })
    }

    await ui.press({ key: 'edit-b' })
    await ui.input({ key: 'name-b', text: name, kind: 'change' })
    await ui.press({ key: way })
    expect(nameNow()).toBe(name)
    expect(await ui.find({ type: 'Input' })).toBeFalsy()
  }
})

test('an account that has been open before is given no Dock entry unasked', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'choose' })
  await ui.press({ key: 'switch-a' })
  expect(world.started.length).toBe(1)
  expect(world.built).toEqual([])
})

test('a Dock entry is made when asked for, and made anew when its letter, colour or name changes', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  // Without an entry, a new colour makes none.
  await edit(ui, 'b')
  await ui.press({ key: 'color-b-#22A06B' })
  expect((await ui.find({ key: 'color-b-#22A06B' }))?.text).toBe('✓')
  expect((await ui.find({ key: 'color-b-#F97316' }))?.text).not.toBe('✓')
  expect(world.built).toEqual([])

  world.canBuild = false
  await ui.press({ key: 'entry-b' })
  expect(await ui.find({ type: 'Text', text: '没能生成，可以再试一次。' })).toBeTruthy()
  world.canBuild = true
  await ui.press({ key: 'entry-b' })
  expect(await ui.find({ type: 'Text', text: /把它拖进 Dock/ })).toBeTruthy()
  const path = `${ENTRIES}/work@example.com.app`
  expect(world.built).toEqual([`${path} B #22A06B`, `show ${path}`])

  await ui.input({ key: 'letter-b', text: ' 工作', kind: 'change' })
  await ui.input({ key: 'name-b', text: '工作', kind: 'change' })
  await ui.press({ key: 'save-b' })
  expect(world.built.slice(2)).toEqual([`${ENTRIES}/工作.app 工 #22A06B`])
  expect(JSON.parse(world.files[FILE]!)[1]).toEqual({ ...WORK, name: '工作', letter: '工', color: '#22A06B' })
  expect(Object.keys(world.files).filter(file => file.startsWith(ENTRIES))).toEqual([`${ENTRIES}/工作.app/Contents/Info.plist`])
})

test('Enter in the letter field keeps the letter, and leaves the icon there to go on with', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  await ui.input({ key: 'letter-b', text: ' w' })
  expect(JSON.parse(world.files[FILE]!)[1].letter).toBe('W')
  expect(await ui.find({ key: 'entry-b' })).toBeTruthy()
})

test('Dock entries change their language along with the plugin', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME, { ...WORK, name: '' }] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  await ui.press({ key: 'entry-b' })
  await ui.press({ key: 'more' })
  await ui.press({ key: 'en' })
  // The other account has no entry, and is given none.
  expect(world.built.slice(2)).toEqual([`${ENTRIES}/Account B.app B #F97316`])
  expect(Object.keys(world.files).filter(file => file.startsWith(ENTRIES))).toEqual([`${ENTRIES}/Account B.app/Contents/Info.plist`])
})

test('Dock entries of an earlier version are made anew, by the first conversation that has this one', async ($, on) => {
  const world = fakeDesktop(on)
  const entry = `${ENTRIES}/work@example.com.app`
  // Nothing about the account has changed since, only what an entry does.
  const madeFrom = encodeURIComponent(JSON.stringify([APP, WORK.folder, WORK.name, WORK.letter, WORK.color, 'zh']))
  const old = `<string>mochila.b</string><string>${madeFrom}</string>`
  world.files[`${entry}/Contents/Info.plist`] = old
  await $.session.start(START)
  await world.clock.settle()
  // The other account has none, and is given none.
  expect(world.built).toEqual([`${entry} B #F97316`])

  world.files[`${entry}/Contents/Info.plist`] = old
  await $.session.start(START)
  await world.clock.settle()
  expect(world.built.length).toBe(1)
})

test('something else with the name of an entry is left alone, and holds up neither the other entry nor the move', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [ME] })
  const other = `${ENTRIES}/me@example.com.app/Contents/Info.plist`
  world.files[other] = 'not ours'
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add' })
  await ui.press({ key: 'log-in' })
  expect(world.files[other]).toBe('not ours')
  expect(world.built).toEqual([`${ENTRIES}/账号 B.app B #F97316`, `show ${ENTRIES}/账号 B.app`])
  expect(world.toasts).toEqual(['没能生成 Dock 图标，可以之后在“编辑”里再试。'])
  expect(world.started.length).toBe(1)
})

test('an editor that was closed while an entry was being made stays closed', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  const making = ui.press({ key: 'entry-b' })

  await untilBuilding(world)

  await Promise.all([making, ui.press({ key: 'back' })])
  expect(world.built.length).toBe(2)
  expect(await ui.find({ type: 'Input' })).toBeFalsy()
})

test('colours that are tried in quick succession leave an entry in the last one', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  await ui.press({ key: 'entry-b' })
  const first = ui.press({ key: 'color-b-#9333EA' })

  await untilBuilding(world)

  await Promise.all([first, ui.press({ key: 'color-b-#DC4C3E' })])
  expect(JSON.parse(world.files[FILE]!)[1].color).toBe('#DC4C3E')
  expect(world.built.at(-1)).toBe(`${ENTRIES}/work@example.com.app B #DC4C3E`)
})

test('an account is removed after a question, with its entry and its figures but not its data', async ($, on) => {
  const reading = { fiveHour: null, week: { percent: 40, resetsAt: null }, at: 1 }
  const world = fakeDesktop(on, { stored: { readings: { a: reading, b: reading } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'b')
  await ui.press({ key: 'entry-b' })
  await ui.press({ key: 'remove-b' })
  expect(await ui.find({ type: 'Text', text: /不会登出，也不会删除它的对话/ })).toBeTruthy()
  await ui.press({ key: 'back' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, WORK])

  await ui.press({ key: 'edit-b' })
  await ui.press({ key: 'remove-b' })
  await ui.press({ key: 'forget-b' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME])
  // The accounts are shown again, so that it can be seen to be gone.
  expect(await ui.find({ key: 'row-a' })).toBeTruthy()
  expect(await ui.find({ key: 'row-b' })).toBeFalsy()
  expect(world.built.at(-1)).toBe(`trash ${ENTRIES}/work@example.com.app`)
  expect(world.files[`${WORK.folder}/config.json`]).toBe('{}')
  expect(world.stored.readings).toEqual({ a: reading })
  expect(world.started).toEqual([])
})

test('removing the account of this window leaves the offer to add it again', async ($, on) => {
  fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'a')
  await ui.press({ key: 'remove-a' })
  await ui.press({ key: 'forget-a' })
  expect((await ui.findAll({ type: 'Button' })).map(({ key }) => key)).toEqual(['add-window'])
  await ui.press({ key: 'add-window' })
  expect(await ui.find({ key: 'editor-a' })).toBeTruthy()
})

test('when another conversation adds it again, no accounts stand open here that nobody asked for', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await edit(ui, 'a')
  await ui.press({ key: 'remove-a' })
  await ui.press({ key: 'forget-a' })
  world.files[FILE] = JSON.stringify([ME, WORK])
  await world.clock.advance(60_000)
  expect(await ui.find({ key: 'account-a' })).toBeTruthy()
  expect(await ui.find({ key: 'row-a' })).toBeFalsy()
})

const CANNOT_BE_READ = /账号文件读不懂，改好或删掉它之前，不能改动账号：~\/\.mochila\/accounts\.json/

test('a slip in the file with the accounts changes nothing here, and is said until it is put right', async ($, on) => {
  const world = fakeDesktop(on, { folder: WORK.folder })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  const slip = JSON.stringify([ME, WORK]).replace('}]', '},]')
  world.files[FILE] = slip
  await world.clock.advance(60_000)
  expect(await ui.find({ type: 'Text', text: CANNOT_BE_READ })).toBeTruthy()
  await edit(ui, 'b')
  await ui.press({ key: 'color-b-#9333EA' })
  expect(world.files).toEqual({ ...world.files, [FILE]: slip })
  expect(Object.keys(world.files).filter(path => path.startsWith('/me/.mochila'))).toEqual([FILE])

  world.files[FILE] = JSON.stringify([ME, WORK])
  await world.clock.advance(60_000)
  expect(await ui.find({ type: 'Text', text: CANNOT_BE_READ })).toBeFalsy()
  await ui.press({ key: 'color-b-#9333EA' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, { ...WORK, color: '#9333EA' }])
})

test('a conversation that starts with such a file says so too, and offers nothing that would write over it', async ($, on) => {
  const world = fakeDesktop(on)
  world.files[FILE] = '[,]'
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: CANNOT_BE_READ })).toBeTruthy()
  expect(await ui.find({ type: 'Button' })).toBeFalsy()
  world.files[FILE] = JSON.stringify([ME, WORK])
  await world.clock.advance(60_000)
  expect(await ui.find({ key: 'choose' })).toBeTruthy()
})

test('an entry that cannot be used is mentioned, and stays in the file when another one changes', async ($, on) => {
  const world = fakeDesktop(on)
  const third = { id: 'c', name: 'third@example.com', folder: 'Library/Claude-C' }
  world.files[FILE] = JSON.stringify([third, ME, WORK])
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: /账号文件里有 1 个条目用不了/ })).toBeTruthy()
  await edit(ui, 'b')
  await ui.press({ key: 'color-b-#9333EA' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, { ...WORK, color: '#9333EA' }, third])
  await ui.press({ key: 'remove-b' })
  await ui.press({ key: 'forget-b' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, third])
})

test('the plan that an earlier version wrote down goes with the next change', async ($, on) => {
  const world = fakeDesktop(on)
  world.files[FILE] = JSON.stringify([{ ...ME, plan: 'Ultra' }, { ...WORK, plan: 'Pro' }])
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  expect(await ui.find({ type: 'Text', text: /Ultra|Pro/ })).toBeFalsy()
  await edit(ui, 'b')
  await ui.press({ key: 'color-b-#9333EA' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([ME, { ...WORK, color: '#9333EA' }])
})

test('a window that another conversation has just added is not added a second time', async ($, on) => {
  const world = fakeDesktop(on, { accounts: [] })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  world.files[FILE] = JSON.stringify([WORK, ME])
  await ui.press({ key: 'add-window' })
  expect(JSON.parse(world.files[FILE]!)).toEqual([WORK, ME])
  expect(await ui.find({ key: 'editor-a' })).toBeTruthy()
})

test('a new account does not start with the figures of an earlier one that had its letter', async ($, on) => {
  const reading = { fiveHour: null, week: { percent: 97, resetsAt: null }, at: 1 }
  const world = fakeDesktop(on, { accounts: [], stored: { readings: { a: reading, b: reading } } })
  await $.session.start(START)
  const ui = await $.ui.mount(ROW)
  await ui.press({ key: 'add-window' })
  expect(world.stored.readings).toEqual({ b: reading })
  expect(await ui.find({ type: 'Text', text: /97%/ })).toBeFalsy()
  await ui.press({ key: 'more' })
  await ui.press({ key: 'add' })
  await ui.press({ key: 'log-in' })
  expect(JSON.parse(world.files[FILE]!).map(({ id }: { id: string }) => id)).toEqual(['a', 'b'])
  expect(world.stored.readings).toEqual({})
})

test('from a phone, names and the language can be changed, but nothing on the Mac', async ($, on) => {
  const world = fakeDesktop(on)
  await $.session.start(START)
  const ui = await $.ui.mount({ ...ROW, surface: 'mobile' })
  const buttons = async () => (await ui.findAll({ type: 'Button' })).map(({ key }) => key)
  await edit(ui, 'b')
  expect(await buttons()).toEqual(['account-a', 'account-b', 'more', 'save-b', 'back'])
  await ui.press({ key: 'more' })
  expect(await buttons()).toEqual(['account-a', 'account-b', 'more', 'zh', 'en', 'close'])

  // What was opened on the Mac is not for the phone either.
  const mac = await $.ui.mount({ ...ROW, requestId: 'mac' })
  await edit(mac, 'b')
  await mac.press({ key: 'remove-b' })
  expect(await mac.find({ key: 'forget-b' })).toBeTruthy()
  expect(await ui.find({ key: 'forget-b' })).toBeFalsy()
  await mac.press({ key: 'more' })
  await mac.press({ key: 'add' })
  expect(await mac.find({ key: 'log-in' })).toBeTruthy()
  expect(await buttons()).toEqual(['account-a', 'account-b', 'more'])
})
