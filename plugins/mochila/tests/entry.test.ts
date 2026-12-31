import { expect, test } from 'claude-code/testing'

import type { Account } from '../types'
import { entryFileName, newAccount } from '../hooks/entry'
import { WORDS } from '../hooks/words'
import { ME, WORK } from './fakes'

const { zh } = WORDS

const base: Account = { id: 'a', name: '', folder: '/x', letter: 'A', color: '#3B82F6' }

test('entries never overwrite each other', async () => {
  const a = { ...base, id: 'a', name: 'me/work: x' }
  const b = { ...base, id: 'b', name: 'Me/Work: X' }
  expect(entryFileName(a, [a], zh)).toBe('me-work- x.app')
  // To macOS, names that differ in capitals alone are the same.
  expect([entryFileName(a, [a, b], zh), entryFileName(b, [a, b], zh)]).toEqual(['me-work- x (a).app', 'Me-Work- X (b).app'])
})

test('an entry has a name that Finder shows', async () => {
  expect(entryFileName({ ...base, name: '..hidden' }, [], zh)).toBe('hidden.app')
  expect(entryFileName({ ...base, letter: 'Q' }, [], zh)).toBe('账号 Q.app')
  expect(new TextEncoder().encode(entryFileName({ ...base, name: '很长的名字'.repeat(40) }, [], zh)).length).toBeLessThan(256)
})

test('a new account gets its own folder, letter and colour', async () => {
  const added = newAccount([ME], 'w@example.com', '/me', [])
  expect(added).toEqual({ ...WORK, name: 'w@example.com', folder: '/me/Library/Application Support/Claude-B' })
  // What an earlier account left behind is not taken over.
  expect(newAccount([], 'x', '/me', ['Claude-A', 'Claude-B']).folder).toBe('/me/Library/Application Support/Claude-C')
})
