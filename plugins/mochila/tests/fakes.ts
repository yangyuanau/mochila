import { mock } from 'claude-code/testing'
import type { EngineInterface, On } from 'claude-code'

import type { Listed } from '../hooks/bring'
import { BRING, LISTS } from '../hooks/helper'
import type { Account } from '../types'

type World = {
  files?: Record<string, string>
  stored?: Record<string, unknown>
  /** What a program answers. Without it, no program can be started. */
  run?: (argv: readonly string[]) => { exitCode?: number; stdout?: string }
  /** The conversation in this window: its file, and the ids of the messages the window holds. Without it, none. */
  conversation?: { path: string; holds: string[] }
}

const MOST_READ = 4 * 1024 * 1024

/** What macOS answers when it is asked for the person's languages. */
const languagesAs = (...languages: string[]) => `(\n${languages.map(language => `    "${language}"`).join(',\n')}\n)\n`

/**
 * Stands for the engine in the tests of one module: files, store, clock, toasts and programs are in memory, and it
 * rejects where the real one does. The Mac speaks Chinese. (The `$` of the test kit is the engine's own side, which has none of a plugin's
 * calls.)
 */
export function fakeEngine({ files = {}, stored = {}, run, conversation }: World = {}) {
  const toasts: string[] = []
  const ran: (readonly string[])[] = []
  const asked: string[] = []
  const wrote: string[] = []
  const versions: Record<string, number> = {}
  const versionOf = (key: string) => versions[key] ?? (key in stored ? 1 : 0)
  const held = (path: string): string => {
    const text = files[path]

    if (text === undefined) {
      throw new Error(`ENOENT: ${path}`)
    }

    return text
  }
  const inWindow = () => {
    if (!conversation) {
      throw new Error('no conversation')
    }

    return conversation
  }
  const engine = {
    env: { get: async (name: string) => (name === 'HOME' ? '/me' : undefined) },
    clock: { now: async () => 1_000 },
    store: {
      get: async (key: string, options?: { isVersioned?: boolean }) =>
        options?.isVersioned ? { value: stored[key], version: versionOf(key) } : stored[key],
      set: async (key: string, value: unknown, options?: { ifVersion?: number }) => {
        if (options?.ifVersion !== undefined && options.ifVersion !== versionOf(key)) {
          return { isSet: false, version: versionOf(key) }
        }

        versions[key] = versionOf(key) + 1
        stored[key] = value

        return { isSet: true, version: versionOf(key) }
      },
    },
    ui: { toast: (text: string) => void toasts.push(text) },
    process: {
      run: async (argv: readonly string[]) => {
        if (argv[0] === '/usr/bin/defaults') {
          asked.push(argv.at(-1)!)

          return { exitCode: 0, stdout: languagesAs('zh-Hans-CN') }
        }

        ran.push(argv)

        if (!run) {
          throw new Error(`cannot start ${argv[0]}`)
        }

        return { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...run(argv) }
      },
    },
    session: {
      info: async () => ({ transcriptPath: inWindow().path }),
      messages: async ({ last }: { last: number }) =>
        inWindow().holds.slice(-last).map(uuid => ({ role: 'user', text: '', toolUses: [], uuid })),
    },
    fs: {
      exists: async (path: string) => path in files,
      stat: async (path: string) => ({ kind: 'file', size: held(path).length }),
      read: async (path: string, { offset = 0, length = Infinity }: { offset?: number; length?: number } = {}) => {
        const text = held(path).slice(offset, offset + length)

        if (text.length > MOST_READ) {
          throw new Error(`EFBIG: ${path}`)
        }

        return text
      },
      write: async (path: string, text: string) => {
        wrote.push(path)
        files[path] = text
      },
      remove: async (path: string) => {
        held(path)
        delete files[path]
      },
      rename: async (from: string, to: string) => {
        files[to] = held(from)
        delete files[from]
      },
    },
  }

  return { $: engine as unknown as EngineInterface, files, stored, toasts, ran, asked, wrote }
}

/** Three in the afternoon of a Wednesday, wherever the tests run. */
export const NOW = new Date(2026, 11, 30, 15, 0).getTime()
export const HOUR = 3_600_000
export const APP = '/Applications/Claude.app'
export const ME: Account = { id: 'a', name: 'me@example.com', folder: '', letter: 'A', color: '#3B82F6' }
export const WORK: Account = { id: 'b', name: 'work@example.com', folder: '/x/Claude-B', letter: 'B', color: '#F97316' }
export const THIRD: Account = { id: 'c', name: '', folder: '/x/Claude-C', letter: 'C', color: '#22A06B' }

type Desktop = {
  /** The data folder of the window this session is in; null for a terminal. */
  folder?: string | null
  accounts?: Account[]
  stored?: Record<string, unknown>
  /** The languages of the Mac, the preferred one first. */
  languages?: string[]
  /** How long the conversation is. After a compaction the real engine does not know that until the next reply. */
  tokens?: number
  cwd?: string
  /** The conversation's file. */
  transcript?: string
}

/**
 * Stands for Claude Desktop beneath the whole plugin: one window, one conversation called "sid". What the plugin does
 * outside is in `files`, `stored`, `toasts`, `filled` (texts put back into the prompt box, whose text is `box`),
 * `started` (the arguments given to each helper), `helper` (the script of the latest), `opened` (the links given to macOS), `built` (the Dock entries
 * made or moved to the Trash, and those shown in Finder) and `copied` (the texts put on the clipboard). `held` and
 * `written` are the ids of the messages in the window and in the conversation's file; `beside` are the data folders of
 * other Claude windows that are open; `locked` is a path that cannot be looked at, or a key of the store that cannot be
 * read. Each account has been open before, so its data folder is there. `lists` are the conversations that Claude lists,
 * by data folder, or null when those lists cannot be read; `looked` has the arguments given to the script that reads them;
 * `memory` is that of the Mac, in GB; `brought` has the arguments given to each helper that shows conversations one after
 * the other. `raced` is a file that another
 * conversation takes away right before this one does, and `goOn` what a helper does once it knows that the
 * conversation on its way has loaded.
 */
export function fakeDesktop(
  on: On,
  { folder = '', accounts = [ME, WORK], stored = {}, languages = ['zh-Hans-CN'], tokens = 20_000, cwd = '/work', transcript = '/c/sid.jsonl' }: Desktop = {},
) {
  const world = {
    clock: mock.clock(on, { now: NOW }),
    files: {
      '/me/.mochila/accounts.json': JSON.stringify(accounts),
      ...Object.fromEntries(accounts.map(account => [`${account.folder}/config.json`, '{}'])),
    } as Record<string, string>,
    stored: { ...stored } as Record<string, unknown>,
    toasts: [] as string[],
    tokens: tokens as number | undefined,
    filled: [] as string[],
    box: '',
    started: [] as string[][],
    brought: [] as string[][],
    lists: {} as Record<string, Listed[]> | null,
    looked: [] as string[],
    memory: 64,
    helper: '',
    opened: [] as string[],
    beside: [] as string[],
    built: [] as string[],
    copied: [] as string[],
    canStart: true,
    canOpen: true,
    canBuild: true,
    canCopy: true,
    canFill: true,
    locked: '',
    raced: '',
    goOn: () => {},
    isBuilding: false,
    held: ['1', '2'],
    written: ['1', '2'],
  }
  const textOf = (path: string) =>
    world.files[path] ??
    (path === transcript ? world.written.map(uuid => JSON.stringify({ type: 'user', uuid })).join('\n') : undefined)
  // An empty path is no path; the real engine may take it for the working folder.
  const namesIn = (path: string) => [
    ...new Set(Object.keys(world.files).flatMap(file => (path && file.startsWith(`${path}/`) ? file.slice(path.length + 1).split('/')[0]! : []))),
  ]
  const plistOf = (entry: string) => `${entry}/Contents/Info.plist`
  const flag = folder ? ` --user-data-dir=${folder}` : ''
  const here = folder === null ? '20\n20 10 claude\n10 1 -zsh' : `20\n20 10 /x/claude\n10 1 ${APP}/Contents/MacOS/Claude${flag}`
  const processes = () =>
    [here, ...world.beside.map((other, i) => `${30 + i} 1 ${APP}/Contents/MacOS/Claude --user-data-dir=${other}`)].join('\n')

  const versions: Record<string, number> = {}
  const heldAt = (path: string) => {
    const text = textOf(path)

    if (text === undefined) {
      throw new Error(`ENOENT: ${path}`)
    }

    return text
  }

  mock.env(on, { HOME: '/me' })
  on('store.get', (_, { key }) => {
    if (key === world.locked) {
      throw new Error(`EIO: ${key}`)
    }

    return { value: world.stored[key], version: versions[key] ?? 0 }
  })
  on('store.set', (_, { key, value, ifVersion }) => {
    const version = versions[key] ?? 0
    const isSet = ifVersion === undefined || ifVersion === version

    if (isSet) {
      world.stored[key] = value
      versions[key] = version + 1
    }

    return { value: { isSet, version: versions[key] ?? 0 } }
  })
  on('store.delete', (_, { key }) => {
    delete world.stored[key]
    versions[key] = 0

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('session.state', (_, e) => ({ status: e.status }))
  on('classic.Stop', () => ({}))
  on('classic.StopFailure', () => ({}))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.id', () => ({ value: 'sid' }))
  on('session.cwd', () => ({ value: cwd }))
  on('session.info', () => ({ value: { transcriptPath: transcript } }))
  on('session.usage', () => ({ value: { startedAt: NOW, context: { window: 1_000_000, tokens: world.tokens }, rateLimits: [] } }))
  on('session.messages', () => ({ value: world.held.map(uuid => ({ role: 'user', text: '', toolUses: [], uuid })) }))
  on('prompt.fill', (_, e) => {
    if (world.canFill) {
      world.filled.push(e.text)
      world.box = e.mode === 'append' ? world.box + e.text : e.text
    }

    return { isFilled: world.canFill }
  })
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text ?? '')

    return { value: undefined }
  })
  on('process.run', async (_, { argv, init }) => {
    const isHelper = argv[3] === 'mochila'
    const isLink = argv[0] === '/usr/bin/open' && argv[1] === '-a'
    const isEntry = argv[3] === 'entry'
    const isLists = argv[4] === LISTS
    const [path = '', old = '', id, made, letter, color] = argv.slice(4)
    const isInTheWay = path !== old && plistOf(path) in world.files
    // Two at a time would take each other's work apart, and once a helper has started, Claude is about to be gone.
    const isBuilt = isEntry && world.canBuild && !isInTheWay && !world.isBuilding && world.started.length === 0

    if (isBuilt) {
      world.isBuilding = true

      for (let i = 0; i < 2_000; i += 1) {
        await null
      }

      world.isBuilding = false
      delete world.files[plistOf(old)]
      world.files[plistOf(path)] = `<string>${id}</string><string>${made}</string>`
      world.built.push(`${path} ${letter} ${color}`)
    }

    if (argv[0] === '/usr/bin/open' && argv[1] === '-R') {
      world.built.push(`show ${argv.slice(2).join(' ')}`)
    }

    if (argv[0] === '/usr/bin/osascript' && !isLists) {
      delete world.files[plistOf(argv.at(-1)!)]
      world.built.push(`trash ${argv.at(-1)}`)
    }

    const isCopy = argv[0] === '/usr/bin/pbcopy'

    // Without a locale it would garble all but plain English.
    if (isCopy && world.canCopy) {
      world.copied.push(init?.env?.LC_ALL === 'en_US.UTF-8' ? init.stdin! : 'garbled')
    }

    if (isLists) {
      world.looked = argv.slice(5)
    }

    if (isHelper && argv[4] === BRING) {
      world.brought.push(argv.slice(5))
    } else if (isHelper) {
      world.started.push(argv.slice(5))
      world.helper = argv[4]!
    }

    if (isHelper && world.canStart) {
      world.files['/me/.mochila/turn'] = `${world.brought.length + world.started.length}\n`
    }

    if (isLink && world.canOpen) {
      world.opened.push(argv.at(-1)!)
    }

    const isRefused =
      (isHelper && !world.canStart) ||
      (isLink && !world.canOpen) ||
      (isEntry && !isBuilt) ||
      (isCopy && !world.canCopy) ||
      (isLists && !world.lists)
    const stdout =
      argv[0] === '/bin/sh'
        ? processes()
        : argv[0] === '/usr/bin/defaults'
          ? languagesAs(...languages)
          : isLists
            ? JSON.stringify({ memory: world.memory, lists: argv.slice(7).map(folder => world.lists?.[folder] ?? []) })
            : ''

    return { value: { exitCode: isRefused ? 1 : 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.exists', (_, e) => {
    if (e.path === world.locked) {
      throw new Error(`EPERM: ${e.path}`)
    }

    return { value: textOf(e.path) !== undefined || namesIn(e.path).length > 0 }
  })
  on('fs.list', (_, e) => ({ value: namesIn(e.path!).map(name => ({ name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false })) }))
  on('fs.stat', (_, e) => ({ value: { kind: 'file', size: heldAt(e.path).length, mtimeMs: NOW, isLink: false, version: 1 } }))
  on('fs.read', (_, e) => ({ value: heldAt(e.path) }))
  on('fs.write', (_, e) => {
    world.files[e.path] = e.text

    return { value: undefined }
  })
  on('fs.rename', (_, e) => {
    if (e.from === world.raced) {
      delete world.files[e.from]
    }

    world.files[e.to] = heldAt(e.from)
    delete world.files[e.from]

    return { value: undefined }
  })
  on('fs.remove', (_, e) => {
    delete world.files[e.path]

    if (e.path === '/me/.mochila/arriving') {
      world.goOn()
    }

    return { value: undefined }
  })

  return world
}

export const START = { cwd: '/work', surface: null, isInteractive: false } as const

/** How a `claude` typed in a terminal starts, the terminal panel of the app included. */
export const START_IN_TERMINAL = { cwd: '/work', surface: 'terminal', isInteractive: true } as const

/** The row above the prompt, as Claude Desktop asks for it. */
export const ROW = {
  plugin: 'mochila',
  component: 'AbovePrompt',
  surface: 'desktop',
  requestId: 'band',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const
