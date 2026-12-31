import { expect, test } from 'claude-code/testing'

import type { Conversation } from '../types'
import {
  fromElsewhere,
  isStale,
  loadConversations,
  newestIn,
  noteConversation,
  runningBeside,
  titleIn,
} from '../hooks/conversations'
import { fakeEngine } from './fakes'

const NOW = 1_000_000_000
const MINUTE = 60_000
const HERE = { pid: 10, app: '/Applications/Claude.app', folder: '' }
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
const said = (uuid: string, over: object = {}) => JSON.stringify({ type: 'user', uuid, ...over })

test('which other conversations are running', async () => {
  const all = [
    talk('me', { busyAt: NOW }),
    talk('x', { busyAt: NOW - 2 * MINUTE }),
    talk('dead', { busyAt: NOW - 4 * MINUTE }),
    talk('idle'),
  ]
  expect(runningBeside(all, 'me', NOW, [HERE]).map(c => c.id)).toEqual(['x'])
})

test('a conversation of a window that has closed since is not running, whatever it said last', async () => {
  const all = [talk('here', { busyAt: NOW }), talk('closed', { busyAt: NOW, window: 20 }), talk('unknown', { busyAt: NOW, window: null })]
  expect(runningBeside(all, 'me', NOW, [HERE]).map(c => c.id)).toEqual(['here', 'unknown'])
  // When the windows cannot be listed, better one question too many.
  expect(runningBeside(all, 'me', NOW, []).length).toBe(3)
})

test('conversations last used in another account, newest first', async () => {
  const ago = (id: string, minutes: number) => talk(id, { account: 'b', at: NOW - minutes * MINUTE })
  expect(fromElsewhere([talk('mine'), ago('old', 2), ago('new', 1)], 'a').map(c => c.id)).toEqual(['new', 'old'])
})

test('the last message of the main conversation and its title, past side work and a cut first line', async () => {
  const tail = [
    'cut","uuid":"x"}',
    '{"type":"custom-title","customTitle":"旧标题"}',
    '{"type":"assistant","uuid":"1"}',
    '{"type":"custom-title","customTitle":"登录模块"}',
    '{"type":"user","uuid":"2","isSidechain":true}',
    '{"type":"system","uuid":"3"}',
    '',
  ].join('\n')
  expect(newestIn(tail)).toEqual(['1'])
  expect(titleIn(tail)).toBe('登录模块')
  expect([newestIn('{}'), newestIn(''), newestIn('null')]).toEqual([[], [], []])
  expect([titleIn('{}'), titleIn('null')]).toEqual([null, null])
})

test('this window is behind when the file ends in a message it does not hold', async () => {
  const conversation = { path: '/c/me.jsonl', holds: ['1', '2', '3'] }
  const files = { '/c/me.jsonl': [said('1'), said('2'), said('3')].join('\n') }
  const { $ } = fakeEngine({ conversation, files })
  expect(await isStale($)).toBe(false)
  // The window holds what is not written yet.
  conversation.holds.push('4')
  expect(await isStale($)).toBe(false)
  files['/c/me.jsonl'] += `\n${said('written elsewhere')}`
  expect(await isStale($)).toBe(true)
})

test('the summary a compaction leaves at the end of the file is not news from elsewhere', async () => {
  const kept = Array.from({ length: 94 }, (_, i) => `kept ${i}`)
  const conversation = { path: '/c/me.jsonl', holds: ['summary', ...kept] }
  const files = { '/c/me.jsonl': [...kept.map(id => said(id)), said('summary', { isCompactSummary: true })].join('\n') }
  const { $ } = fakeEngine({ conversation, files })
  // The window lists the summary before all that was kept, too far back to be among the latest.
  expect(await isStale($)).toBe(false)
  // Nothing was kept.
  conversation.holds = ['summary']
  expect(await isStale($)).toBe(false)
  // Something was said elsewhere, and then compacted there.
  conversation.holds = kept
  files['/c/me.jsonl'] += `\n${said('written elsewhere')}\n${said('its summary', { isCompactSummary: true })}`
  expect(await isStale($)).toBe(true)
})

test('a message this window has had before is no news when its list has dropped it', async () => {
  const conversation = { path: '/c/me.jsonl', holds: ['1'] }
  const files = { '/c/me.jsonl': [said('1'), said('2'), said('3')].join('\n') }
  const { $ } = fakeEngine({ conversation, files })
  expect(await isStale($, ['2', '3'])).toBe(false)
  files['/c/me.jsonl'] += `\n${said('written elsewhere')}`
  expect(await isStale($, ['2', '3'])).toBe(true)
})

test('a row that Claude Code writes for itself, and no window lists, is no news either', async () => {
  const files = { '/c/me.jsonl': [said('1'), said('x', { isMeta: true })].join('\n') }
  const { $ } = fakeEngine({ conversation: { path: '/c/me.jsonl', holds: ['1'] }, files })
  expect(await isStale($)).toBe(false)
})

test('it is seen in a long conversation too, whose file is too big to read whole', async () => {
  const files = { '/c/me.jsonl': [said('1', { text: 'x'.repeat(5 * 1024 * 1024) }), said('2')].join('\n') }
  expect(await isStale(fakeEngine({ conversation: { path: '/c/me.jsonl', holds: ['1'] }, files }).$)).toBe(true)
})

test('whenever that cannot be told, this window counts as up to date', async () => {
  const behind = async (text: string | null, holds: string[] = ['1']) =>
    isStale(fakeEngine({ conversation: { path: '/c/me.jsonl', holds }, files: text === null ? {} : { '/c/me.jsonl': text } }).$)
  expect(await behind(null)).toBe(false)
  expect(await behind('')).toBe(false)
  expect(await behind('{"type":"summary"}\nnot json')).toBe(false)
  expect(await behind(said('2'), [])).toBe(false)
  expect(await isStale(fakeEngine().$)).toBe(false)
})

test('two conversations noting themselves at once are both kept', async () => {
  const { $ } = fakeEngine()
  await Promise.all([noteConversation($, talk('x')), noteConversation($, talk('y'))])
  expect((await loadConversations($)).map(c => c.id).sort()).toEqual(['x', 'y'])
})

test('a conversation is noted once, as it is now, and only the latest fifty are kept', async () => {
  const { $ } = fakeEngine({ stored: { conversations: [{ id: 'junk' }, 7, talk('x', { at: 1 }), talk('oldest', { at: 0 })] } })
  await noteConversation($, talk('x', { account: 'b', at: 2 }))
  expect(await loadConversations($)).toEqual([talk('x', { account: 'b', at: 2 }), talk('oldest', { at: 0 })])

  for (let i = 0; i < 49; i += 1) {
    await noteConversation($, talk(`c${i}`))
  }

  const kept = await loadConversations($)
  expect(kept.length).toBe(50)
  expect(kept.some(c => c.id === 'oldest')).toBe(false)
  expect(kept.some(c => c.id === 'x')).toBe(true)
})
