import { expect, test } from 'claude-code/testing'

import { helperIn, START } from '../hooks/helper'
import { bringHere, markArrived, openAlone, parseWindows, thisWindow, windowOf } from '../hooks/mac'
import { WORDS } from '../hooks/words'
import { fakeEngine } from './fakes'

const APP = '/Applications/Claude.app'
const PS = `
1 0
  100     1 ${APP}/Contents/MacOS/Claude
  110   100 ${APP}/Contents/Frameworks/Claude Helper.app/Contents/MacOS/Claude Helper --type=gpu-process --user-data-dir=/x
  200     1 ${APP}/Contents/MacOS/Claude --user-data-dir=/Users/me/Library/Application Support/Claude-B
  210   200 ${APP}/Contents/Helpers/disclaimer --pgroup -- /x/claude.app/Contents/MacOS/claude --args-from-env
  220   210 /Users/me/Library/Application Support/Claude/claude-code/claude.app/Contents/MacOS/claude --verbose
  230   220 /bin/zsh -c claude -p hi
  240   230 claude -p hi
  300     1 /Users/me/My Apps/Claude.app/Contents/MacOS/Claude --user-data-dir=/tmp/工作 --flag
400 1
`
const ALONE = `220
  200     1 ${APP}/Contents/MacOS/Claude --user-data-dir=/x/Claude-B
  210   200 ${APP}/Contents/Helpers/disclaimer /x/claude.app/Contents/MacOS/claude
215 210
  220   215 /x/claude.app/Contents/MacOS/claude
`
const here = { pid: 200, app: APP, folder: '/x/Claude-B' }

test('finds every Claude window, wherever the app is and whatever its folder is called', async () => {
  expect(parseWindows(PS)).toEqual([
    { pid: 100, app: APP, folder: '' },
    { pid: 200, app: APP, folder: '/Users/me/Library/Application Support/Claude-B' },
    { pid: 300, app: '/Users/me/My Apps/Claude.app', folder: '/tmp/工作' },
  ])
})

test('climbs from a session to its window; a terminal has none', async () => {
  expect(windowOf(PS, 220)?.pid).toBe(200)
  expect(windowOf(PS, 400)).toBe(null)
  expect(windowOf(PS, 999)).toBe(null)
})

test('a Claude Code that a conversation started by itself is no conversation of the window', async () => {
  expect(windowOf(PS, 230)?.pid).toBe(200)
  expect(windowOf(PS, 240)).toBe(null)
})

test('finds the window this session is in, or none when that cannot be told', async () => {
  expect(await thisWindow(fakeEngine({ run: () => ({ stdout: ALONE }) }).$)).toEqual(here)
  expect(await thisWindow(fakeEngine({ run: () => ({ exitCode: 1 }) }).$)).toBe(null)
  expect(await thisWindow(fakeEngine().$)).toBe(null)
})

const target = { app: APP, folder: '/x/Claude-B', title: 'work@example.com', session: 'sid', moved: '{}', words: WORDS.en }

test('starts the helper with the account to open and the conversation to bring', async () => {
  const { $, ran } = fakeEngine({ run: () => ({}) })
  expect(await openAlone($, target)).toBe(true)
  const given = [APP, '/x/Claude-B', 'work@example.com', 'sid', '{}', '/me/.mochila/arriving', '60', '30']
  expect(ran[0]).toEqual(['/bin/bash', '-c', START, 'mochila', helperIn(WORDS.en), ...given])
  await openAlone($, { ...target, session: null })
  expect(ran[1]?.[8]).toBe('')
})

test('says so when the helper cannot start', async () => {
  expect(await openAlone(fakeEngine({ run: () => ({ exitCode: 1 }) }).$, target)).toBe(false)
  expect(await openAlone(fakeEngine().$, target)).toBe(false)
})

test('a conversation is brought to this window only while it is the only one', async () => {
  const listing = (stdout: string) => (argv: readonly string[]) => ({ stdout: argv[0] === '/bin/sh' ? stdout : '' })
  const alone = fakeEngine({ run: listing(ALONE) })
  expect(await bringHere(alone.$, here, 'sid')).toBe('sent')
  expect(alone.ran.at(-1)).toEqual(['/usr/bin/open', '-a', APP, 'claude://resume?session=sid'])
  const two = fakeEngine({ run: listing(PS) })
  expect(await bringHere(two.$, here, 'sid')).toBe('crowded')
  expect(two.ran.some(argv => argv[0] === '/usr/bin/open')).toBe(false)
  const unknown = fakeEngine({ run: () => ({ stdout: '' }) })
  expect(await bringHere(unknown.$, here, 'sid')).toBe('failed')
  expect(unknown.ran.length).toBe(1)
})

test('tells the helper that its conversation has arrived, and leaves the word for another one', async () => {
  const MARK = '/me/.mochila/arriving'
  const { $, files } = fakeEngine({ files: { [MARK]: 'sid' } })
  await markArrived($, 'another')
  expect(files[MARK]).toBe('sid')
  await markArrived($, 'sid')
  expect(MARK in files).toBe(false)
  await markArrived($, 'sid')
})
