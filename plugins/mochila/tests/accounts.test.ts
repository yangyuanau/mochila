import { expect, test } from 'claude-code/testing'

import { accountFor, loadAccounts, parseAccounts, saveAccounts, titleOf } from '../hooks/accounts'
import { WORDS } from '../hooks/words'
import { fakeEngine, ME, WORK } from './fakes'

const FILE = '/me/.mochila/accounts.json'

test('a new account takes the first letter and colour that nobody has', async () => {
  const third = { ...WORK, id: 'c', letter: 'X', color: '#22A06B' }
  expect(accountFor('/x', [ME, third])).toEqual({ id: 'b', name: '', folder: '/x', letter: 'B', color: '#F97316' })
  expect(accountFor('/x', [ME, WORK, third]).letter).toBe('D')
  expect(accountFor('', []).id).toBe('a')
})

test('reads accounts, and hands back the entries it cannot use as they are', async () => {
  const malformed = [
    { name: 'no id', folder: '' },
    { id: 'a', name: 'the same id twice', folder: '/x' },
    { id: 'c', name: 'no folder' },
    { id: 'd', name: 'a folder that could be anywhere', folder: 'Claude-D' },
    null,
  ]
  const text = JSON.stringify([
    { id: 'a', name: ' me@example.com ', plan: 'Ultra', folder: '', letter: 'A', color: '#3B82F6' },
    { id: 'b', name: '', folder: '/x/Claude-B' },
    ...malformed,
  ])
  const { accounts, unusable, isBroken } = parseAccounts(text)
  expect(isBroken).toBe(false)
  expect(unusable).toEqual(malformed)
  expect(accounts.map(a => a.id)).toEqual(['a', 'b'])
  expect(accounts[0]?.name).toBe('me@example.com')
  expect(titleOf(accounts[0]!, WORDS.zh)).toBe('me@example.com')
  // The plan is what an earlier version wrote down.
  expect(accounts[0]).toEqual(ME)
  expect(accounts[1]).toEqual({ id: 'b', name: '', folder: '/x/Claude-B', letter: 'B', color: '#F97316' })
  expect(titleOf(accounts[1]!, WORDS.zh)).toBe('账号 B')
  expect(titleOf(accounts[1]!, WORDS.en)).toBe('Account B')
})

test('says when the file is broken, and an empty one is not broken', async () => {
  expect(parseAccounts('{ oops').isBroken).toBe(true)
  expect(parseAccounts('{"a":{"name":"not a list"}}').isBroken).toBe(true)
  expect(parseAccounts('').isBroken).toBe(false)
})

test('a broken file is left as it is, and one that cannot be read counts as broken', async () => {
  const { $, files } = fakeEngine({ files: { [FILE]: '{ oops' } })
  expect(await loadAccounts($)).toEqual({ accounts: [], unusable: [], isBroken: true })
  expect(files).toEqual({ [FILE]: '{ oops' })
  $.fs.read = (() => Promise.reject(new Error('EACCES'))) as never
  expect((await loadAccounts($)).isBroken).toBe(true)
})

test('no file yet means no accounts', async () => {
  expect(await loadAccounts(fakeEngine().$)).toEqual({ accounts: [], unusable: [], isBroken: false })
})

test('the file is replaced in one step, so that no other window finds half of it', async () => {
  const { $, files, wrote } = fakeEngine({ files: { [FILE]: '[]' } })
  await saveAccounts($, [ME])
  expect(wrote.length).toBe(1)
  expect(wrote).not.toContain(FILE)
  expect(Object.keys(files)).toEqual([FILE])
  expect(JSON.parse(files[FILE]!)).toEqual([ME])
})

test('a folder written with ~ is found, and what is saved is what loads', async () => {
  const { $ } = fakeEngine({ files: { [FILE]: '[{"id":"b","folder":"~/Library/Application Support/Claude-B"}]' } })
  const { accounts } = await loadAccounts($)
  expect(accounts[0]?.folder).toBe('/me/Library/Application Support/Claude-B')
  const renamed = [{ ...accounts[0]!, name: 'work@example.com' }]
  await saveAccounts($, renamed)
  expect((await loadAccounts($)).accounts).toEqual(renamed)
})
