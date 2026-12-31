import type { EngineInterface, ProcessRunInit } from 'claude-code'

import type { Window } from '../types'
import { helperIn, LINK, LIST, START } from './helper'
import type { Words } from './words'

const SECONDS_TO_QUIT = '60'
const SECONDS_TO_ARRIVE = '30'

type Process = { pid: number; parent: number; window: Window | null; isClaudeCode: boolean }

function processesIn(ps: string): Process[] {
  return ps.split('\n').flatMap(line => {
    const [, pid, parent, args = ''] = /^\s*(\d+)\s+(\d+)(?:\s+(.*))?$/.exec(line) ?? []

    if (pid === undefined) {
      return []
    }

    const [, app, flags = ''] = /^(\/.*\/Claude\.app)\/Contents\/MacOS\/Claude(?: (.*))?$/.exec(args) ?? []
    const folder = /(?:^| )--user-data-dir=(.*?)(?= --|$)/.exec(flags)?.[1] ?? ''
    // The app starts Claude Code through a small program of its own, whose arguments name Claude Code as well.
    const isClaudeCode = !args.includes('/Claude.app/Contents/') && /(?:^|\/)claude(?: |$)/.test(args.split(' -')[0]!)

    return [{ pid: Number(pid), parent: Number(parent), window: app ? { pid: Number(pid), app, folder } : null, isClaudeCode }]
  })
}

export function parseWindows(ps: string): Window[] {
  return processesIn(ps).flatMap(({ window }) => window ?? [])
}

/**
 * The Claude window whose conversation the process with this id belongs to. A Claude Code that was started from within
 * a conversation, by a script say, belongs to none.
 */
export function windowOf(ps: string, pid: number): Window | null {
  const processes = new Map(processesIn(ps).map(process => [process.pid, process]))
  let current = processes.get(pid)
  let sessions = 0

  while (current && !current.window) {
    sessions += current.isClaudeCode ? 1 : 0
    processes.delete(current.pid)
    current = processes.get(current.parent)
  }

  return sessions > 1 ? null : (current?.window ?? null)
}

/** What the program wrote; null when it could not run or failed. */
export async function output($: EngineInterface, argv: readonly string[], init?: ProcessRunInit): Promise<string | null> {
  try {
    const { exitCode, stdout } = await $.process.run(argv, init)

    return exitCode === 0 ? stdout : null
  } catch {
    return null
  }
}

export async function homeOf($: EngineInterface): Promise<string> {
  return (await $.env.get('HOME')) ?? ''
}

async function listed($: EngineInterface): Promise<string> {
  return (await output($, ['/bin/sh', '-c', LIST])) ?? ''
}

/** The window this session is in; null in a terminal, or when that cannot be told. */
export async function thisWindow($: EngineInterface): Promise<Window | null> {
  const ps = await listed($)

  return windowOf(ps, Number.parseInt(ps, 10))
}

/** Every Claude window of this person that is open; none when that cannot be told. */
export async function openWindows($: EngineInterface): Promise<Window[]> {
  return parseWindows(await listed($))
}

/** One of the files through which the helpers and the plugin tell each other how far they are. */
export async function fileOf($: EngineInterface, name: 'arriving' | 'bringing' | 'moved' | 'turn'): Promise<string> {
  return `${await homeOf($)}/.mochila/${name}`
}

/**
 * Has every Claude window quit and one account's opened alone, with the conversation when one is given. The plugin finds
 * what `moved` says once it has loaded there. True only says that this has begun: the window this runs in is about to
 * close.
 */
export async function openAlone(
  $: EngineInterface,
  target: { app: string; folder: string; title: string; session: string | null; moved: string; words: Words },
): Promise<boolean> {
  const { app, folder, title, session, moved, words } = target
  const given = [app, folder, title, session ?? '', moved, await fileOf($, 'arriving'), SECONDS_TO_QUIT, SECONDS_TO_ARRIVE]

  return (await output($, ['/bin/bash', '-c', START, 'mochila', helperIn(words), ...given])) !== null
}

/** Shows a conversation in this window. With a second window open, macOS would choose which one shows it, so not then. */
export async function bringHere(
  $: EngineInterface,
  window: Window,
  session: string,
): Promise<'sent' | 'crowded' | 'failed'> {
  const windows = await openWindows($)

  if (windows.length > 1) {
    return 'crowded'
  }

  if (windows[0]?.pid !== window.pid) {
    return 'failed'
  }

  return (await output($, ['/usr/bin/open', '-a', window.app, LINK + session])) === null ? 'failed' : 'sent'
}

/** Tells the helper, which may be waiting for it, that this conversation has loaded. */
export async function markArrived($: EngineInterface, session: string): Promise<void> {
  const file = await fileOf($, 'arriving')

  if ((await $.fs.exists(file)) && (await $.fs.read(file)) === session) {
    await $.fs.remove(file)
  }
}
