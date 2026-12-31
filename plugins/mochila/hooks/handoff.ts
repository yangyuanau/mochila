import type { EngineInterface } from 'claude-code'

import { isMessage, rowIn } from './conversations'
import type { Row } from './conversations'
import { wordsOf } from './language'
import { output } from './mac'
import type { Words } from './words'

/** How much of a file is read at once. The engine allows 4 MiB, counting what it puts in place of a cut character. */
const PIECE_BYTES = 3 * 1024 * 1024
const RECENT_MESSAGES = 6
/** The most characters of each part. Together they stay below 12,000, which is little enough to paste and read. */
const LONGEST = { task: 1_800, message: 800, files: 1_500, answer: 2_200 }

/** What Claude Code adds to a person's words, or writes in their place. */
const ADDED =
  /<(system-reminder|artifact-view-context|command-message|local-command-[a-z]+|bash-[a-z]+)\b[^>]*>[^]*?<\/\1>|^\[Request interrupted by user[^\]]*\]$/gm
const COMMAND = /<command-name>([^]*?)<\/command-name>\s*(?:<command-args>([^]*?)<\/command-args>)?/g

const EDITORS = ['Edit', 'Write', 'NotebookEdit']

type Part = { type?: unknown; text?: unknown; name?: unknown; input?: { file_path?: unknown; notebook_path?: unknown } }

function partsOf({ message }: Row): Part[] {
  const content = message?.content

  return typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : []
}

function textOf(row: Row): string {
  return partsOf(row)
    .flatMap(({ type, text }) => (type === 'text' && typeof text === 'string' ? text : []))
    .join('\n')
}

/** What the person wrote; empty when the row holds something else. */
function saidIn(row: Row): string {
  const isTheirs = row.type === 'user' && !row.isMeta && !row.isCompactSummary && (row.origin?.kind ?? 'human') === 'human'

  return isTheirs
    ? textOf(row)
        .replace(ADDED, '')
        .replace(COMMAND, (_, name: string, given = '') => (given.trim() ? `${name.trim()} ${given.trim()}` : ''))
        .trim()
    : ''
}

function filesIn(row: Row): string[] {
  return partsOf(row).flatMap(({ type, name, input }) => {
    const file = input?.file_path ?? input?.notebook_path

    return type === 'tool_use' && EDITORS.includes(String(name)) && typeof file === 'string' ? file : []
  })
}

/** The text, or its two ends when it is longer than that. */
function shortened(text: string, most: number, { gap }: Words['note']): string {
  if (text.length <= most) {
    return text
  }

  const between = `\n${gap}\n`
  const half = Math.floor((most - between.length) / 2)
  // An emoji that is cut in two is no character any more.
  const start = text.slice(0, half).replace(/[\uD800-\uDBFF]$/, '')
  const end = text.slice(-half).replace(/^[\uDC00-\uDFFF]/, '')

  return `${start}${between}${end}`
}

/** The files as a list, those touched last at its end; of too many, the first are only counted. */
function listed(files: readonly string[], { earlierFiles }: Words['note']): string {
  const lines: string[] = []
  let left = LONGEST.files

  for (const file of [...files].reverse()) {
    left -= file.length

    if (left < 0) {
      break
    }

    lines.unshift(`- ${file}`)
  }

  const more = files.length - lines.length

  return [...(more > 0 ? [`- ${earlierFiles(more)}`] : []), ...lines].join('\n')
}

/** What another conversation needs to go on from this one; empty when nobody has said anything yet. */
export function buildNote(transcript: string, path: string, { note }: Words): string {
  const said: string[] = []
  const files = new Set<string>()
  let folder = ''
  let answer = ''
  let hasSummary = false

  for (const line of transcript.split('\n')) {
    const row = rowIn(line)

    if (!row) {
      continue
    }

    for (const file of filesIn(row)) {
      files.delete(file)
      files.add(file)
    }

    folder = typeof row.cwd === 'string' ? row.cwd : folder
    hasSummary ||= row.isCompactSummary === true

    if (isMessage(row)) {
      const text = saidIn(row)
      said.push(...(text ? [text] : []))
      answer = (row.type === 'assistant' && !row.isApiErrorMessage && textOf(row).trim()) || answer
    }
  }

  const [task, ...later] = said

  if (task === undefined) {
    return ''
  }

  const recent = later.slice(-RECENT_MESSAGES).map((text, i) => `${i + 1}. ${shortened(text, LONGEST.message, note)}`)
  const parts = [
    note.start,
    note.record(path),
    hasSummary ? note.summary : '',
    folder ? note.folder(folder) : '',
    `## ${note.task}\n\n${shortened(task, LONGEST.task, note)}`,
    recent.length > 0 ? `## ${note.recent}\n\n${recent.join('\n\n')}` : '',
    files.size > 0 ? `## ${note.files}\n\n${listed([...files], note)}` : '',
    answer ? `## ${note.answer}\n\n${shortened(answer, LONGEST.answer, note)}` : '',
  ]

  return `${parts.filter(Boolean).join('\n\n')}\n`
}

/** Whether a line may matter to the note. What tools gave back does not, and makes up most of a file. */
const mayMatter = (line: string) => /"type":"(?:user|assistant)"/.test(line) && !line.includes('"type":"tool_result"')

/** The note about the conversation in this file; empty when there is nothing to tell, or the file cannot be read. */
export async function noteFor($: EngineInterface, path: string): Promise<string> {
  const lines: string[] = []
  let rest = ''

  try {
    const { size } = await $.fs.stat(path)

    for (let offset = 0; offset < size; offset += PIECE_BYTES) {
      const found = `${rest}${await $.fs.read(path, { offset, length: PIECE_BYTES })}`.split('\n')
      rest = found.pop() ?? ''
      lines.push(...found.filter(mayMatter))
    }
  } catch {
    return ''
  }

  return buildNote([...lines, rest].join('\n'), path, await wordsOf($))
}

/** Puts a note about this conversation on the clipboard, to be pasted into a new one. */
export async function copyNote($: EngineInterface): Promise<void> {
  const note = await noteFor($, (await $.session.info()).transcriptPath)
  // Without a locale it would take each byte for a letter.
  const isCopied = note !== '' && (await output($, ['/usr/bin/pbcopy'], { stdin: note, env: { LC_ALL: 'en_US.UTF-8' } })) !== null

  const { noteCopied, noteNotCopied, nothingToNote } = await wordsOf($)

  $.ui.toast(isCopied ? noteCopied : note ? noteNotCopied : nothingToNote)
}
