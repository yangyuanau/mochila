/** What this plugin speaks: Chinese or English. */
export type Language = 'zh' | 'en'

/**
 * One of the person's own accounts, as they described it. `folder` is the full path of the data folder
 * its Claude window uses; an empty one is the usual window.
 */
export type Account = { id: string; name: string; folder: string; letter: string; color: string }

/** One limit window: how much of it is used, and when it resets (epoch ms). */
export type Limit = { percent: number; resetsAt: number | null }

/** What an account last reported, and when. A window it did not report is null. */
export type Reading = { fiveHour: Limit | null; week: Limit | null; at: number }

/** The last reading of each account, by its id. */
export type Readings = Record<string, Reading>

/** A conversation this plugin has seen. */
export type Conversation = {
  id: string
  /** Its file, and the folder it works in. */
  path: string
  cwd: string
  /** The account it was last used in, and when. */
  account: string
  at: number
  /** When it was last seen replying; null when it is not. */
  busyAt: number | null
  /** The main process of the window it was in; null when that was not written down. */
  window: number | null
}

/** What the list shows of a conversation: its title, the folder it works in, and when something was last said in it. */
export type Offer = { id: string; title: string; folder: string; at: number }

/**
 * A message that was held back. It is in the prompt box again, unless that did not take it or Claude has been opened
 * anew since: then it is offered above the prompt.
 */
export type Unsent = { text: string; isInBox: boolean }

/**
 * Conversations of other accounts are being shown in this window, one after the other, which puts them on its list:
 * how far that is, how many there was no room for, how many stay behind since their folder is not trusted yet, and the
 * conversation it ends with (empty for none).
 */
export type Bringing = { step: number; total: number; left: number; untrusted: number; last: string }

/** What is wrong with the file that holds the accounts: it cannot be read, or this many of its entries cannot be used. */
export type FileProblem = 'broken' | number

/** An open Claude window: its main process, the app it runs from, and its data folder (empty: the usual one). */
export type Window = { pid: number; app: string; folder: string }

/** What stops when Claude quits. */
export type Stops = {
  /** The other conversations that are replying or waiting for an answer, by id. */
  running: string[]
  /** How many background tasks this conversation has. */
  background: number
  isInWorktree: boolean
}

/** What is open below the row. `stops` is what is said there of a press that has Claude quit. */
export type Panel =
  /** Every account with its limits, to choose one. */
  | {
      kind: 'accounts'
      stops: Stops
      /** The length of this conversation, once it is long enough to matter. */
      tokens: number | null
      canCompact: boolean
      compactFirst: boolean
    }
  /** On the way to an account; to this window's own when it is opened again. */
  | { kind: 'compacting' | 'leaving' | 'stuck'; to: string; stops: Stops }
  /** What belongs to no account. */
  | { kind: 'more' }
  /** The account's editor; `entry` is what came of making its Dock entry, null when that was not asked for. */
  | { kind: 'edit'; id: string; entry: 'made' | 'failed' | null }
  /** Another account to add. */
  | { kind: 'add'; stops: Stops }
  /** Whether to remove this account. */
  | { kind: 'forget'; id: string }
  | { kind: 'list'; offers: Offer[] }
  /** This conversation has gone on elsewhere. */
  | { kind: 'stale'; stops: Stops }
  /** Said once: that a conversation from another account is the same one there. */
  | { kind: 'arrived' }
  /** This account may not go on with a conversation from another one. */
  | { kind: 'refused' }

declare module 'claude-code' {
  interface PluginState {
    mochila: {
      /** The Claude window this session is in; null for a terminal, or before that is known. */
      window: Window | null
      accounts: Account[]
      fileProblem: FileProblem | null
      readings: Readings
      /** The conversations this plugin has seen, in any account, whose files are still there. */
      conversations: Conversation[]
      /** How many background tasks were still running when the last reply ended. */
      background: number
      /** Whether this conversation comes from another account and has not had a reply here yet. */
      isNewHere: boolean
      /** The ids of messages this window has had last. Going back to an earlier one takes them off its list. */
      hadLast: string[]
      unsent: Unsent | null
      /** Whether the person chose to go on in a window that is behind. It holds for one message. */
      mayBeStale: boolean
      bringing: Bringing | null
      panel: Panel | null
      language: Language
      now: number
    }
  }
}
