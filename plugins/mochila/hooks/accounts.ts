import type { EngineInterface } from 'claude-code'

import type { Account } from '../types'
import { homeOf } from './mac'
import type { Words } from './words'

/** For the Dock entries. A white letter is clear on each of them. */
export const COLORS = ['#3B82F6', '#F97316', '#22A06B', '#9333EA', '#DC4C3E'] as const

/** What the person calls the account, else its letter. */
export function titleOf(account: Account, words: Words): string {
  return account.name || words.account(account.letter)
}

/** Where the accounts are written down, as the person is told. */
export const FILE = '~/.mochila/accounts.json'

/**
 * What the file with the accounts holds. The person may write in it too, so it can have entries that cannot be used,
 * which are kept as they are. A text that is no list at all is broken.
 */
export type AccountsFile = { accounts: Account[]; unusable: unknown[]; isBroken: boolean }

const NOTHING: AccountsFile = { accounts: [], unusable: [], isBroken: false }
const BROKEN: AccountsFile = { ...NOTHING, isBroken: true }

export function parseAccounts(text: string): AccountsFile {
  if (text.trim() === '') {
    return NOTHING
  }

  let rows: unknown

  try {
    rows = JSON.parse(text)
  } catch {
    return BROKEN
  }

  if (!Array.isArray(rows)) {
    return BROKEN
  }

  const accounts: Account[] = []
  const unusable: unknown[] = []

  for (const row of rows) {
    const { id, name, folder, letter, color } = (row ?? {}) as Record<string, unknown>
    const isKnown = accounts.some(account => account.id === id)

    // Without a full path we cannot tell which window is the account's.
    if (typeof id !== 'string' || id === '' || isKnown || typeof folder !== 'string' || !/^$|^~?\//.test(folder)) {
      unusable.push(row)
      continue
    }

    accounts.push({
      id,
      name: typeof name === 'string' ? name.trim() : '',
      folder,
      letter: typeof letter === 'string' && letter.trim() ? letter.trim() : id.charAt(0).toUpperCase(),
      color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : COLORS[accounts.length % COLORS.length]!,
    })
  }

  return { accounts, unusable, isBroken: false }
}

/**
 * An account for a data folder, with the next free colour and the next letter that is free and not skipped. The person
 * can give it a name.
 */
export function accountFor(folder: string, all: readonly Account[], isSkipped = (_letter: string) => false): Account {
  const isFree = (letter: string) =>
    !isSkipped(letter) && !all.some(account => account.letter === letter || account.id === letter.toLowerCase())
  const letter = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find(isFree) ?? String(all.length + 1)
  const color = COLORS.find(unused => !all.some(account => account.color === unused)) ?? COLORS[all.length % COLORS.length]!

  return { id: letter.toLowerCase(), name: '', folder, letter, color }
}

async function fileOf($: EngineInterface): Promise<string> {
  return FILE.replace('~', await homeOf($))
}

/** The person's accounts. The file is only read: one that is broken may be in the middle of being edited. */
export async function loadAccounts($: EngineInterface): Promise<AccountsFile> {
  const file = await fileOf($)
  const home = await homeOf($)

  try {
    const held = (await $.fs.exists(file)) ? parseAccounts(await $.fs.read(file)) : NOTHING

    return { ...held, accounts: held.accounts.map(account => ({ ...account, folder: account.folder.replace(/^~/, home) })) }
  } catch {
    return BROKEN
  }
}

/** Writes the accounts down, in one step: another window that reads the file meanwhile finds the old or the new one. */
export async function saveAccounts($: EngineInterface, accounts: readonly Account[], unusable: readonly unknown[] = []): Promise<void> {
  const file = await fileOf($)
  const fresh = `${file}.${await $.clock.now()}`
  await $.fs.write(fresh, `${JSON.stringify([...accounts, ...unusable], null, 2)}\n`)
  await $.fs.rename(fresh, file)
}
