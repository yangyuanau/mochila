import type { EngineInterface, RenderChildren, RenderInput } from 'claude-code'

import type { Account, Limit, Stops } from '../types'
import { LARGE, ringOf, ringsOf, SMALL } from './ring'
import type { View } from './state'
import { levelOf, percentAt, resetsAt, usedOf } from './usage'
import type { Which } from './usage'
import type { Words } from './words'

/** The account in use, and the one under the pointer: a shade that shows on light and dark. */
export const HIGHLIGHT = '#80808033'

/** The colour of a percentage, from where that is a warning. */
export const colorOf = (percent: number) => {
  const level = levelOf(percent)

  return level === 'suggestion' ? undefined : level
}

/** What each part below and above the prompt is drawn with. */
export function kitOf($: EngineInterface, e: RenderInput<'AbovePrompt'>, { readings, now, words }: View) {
  const elements = $.ui.resolve(e)
  const { Box, Text } = elements
  const isOnMac = e.surface === 'desktop'
  const note = (text: string) => <Text size="footnote">{text}</Text>

  /** Which limit, and how much of it is used. */
  const shareOf = (which: Which, limit: Limit) => {
    const percent = percentAt(limit, now)

    return [
      <Text dimColor>{`${words.limits[which]} `}</Text>,
      <Text weight="medium" tabular color={colorOf(percent)}>{`${percent}%`}</Text>,
    ]
  }

  /** The control a drawing is in says the same in words. A terminal draws no pictures: its `Svg` is an empty box. */
  const picture = (source: string, letter: string, size: number) =>
    e.surface !== 'terminal' && 'Svg' in elements ? (
      <elements.Svg source={source} alt={letter} width={size} height={size} />
    ) : (
      <Text weight="semibold">{letter}</Text>
    )

  return {
    Box,
    Button: elements.Button,
    Input: elements.Input,
    Text,
    /** How wide the band is, in cells. */
    columns: e.props.bodyColumns,
    isOnMac,
    /** Changing accounts quits Claude on this Mac: never from a phone, and never in the middle of a reply. */
    canMove: isOnMac && !e.props.isWorking,
    note,
    quiet: (text: string) => (text ? <Text dimColor size="footnote">{text}</Text> : null),
    percentage: (percent: number, size: 'footnote' | 'heading' = 'footnote') => (
      <Text size={size} weight={size === 'heading' ? 'semibold' : 'medium'} tabular color={colorOf(percent)}>{`${percent}%`}</Text>
    ),
    share: (which: Which, limit: Limit) => <Text size="footnote" wrap="truncate">{shareOf(which, limit)}</Text>,
    /** The same with its reset, in one line. */
    shareAndReset: (which: Which, limit: Limit) => {
      const reset = resetsAt(limit, now, words)

      return (
        <Text size="footnote" wrap="truncate">
          {shareOf(which, limit)}
          {reset ? <Text dimColor>{`${words.comma}${reset}`}</Text> : null}
        </Text>
      )
    },
    /** The limit an account has used most, as a ring. */
    ring: ({ id, letter }: Account) => picture(ringOf(letter, usedOf(readings[id], now, false)[0]?.percent ?? 0), letter, SMALL),
    /** Both its limits. */
    rings: ({ id, letter }: Account, isWorking = false) => {
      const { week, fiveHour } = readings[id] ?? {}
      const used = { week: week ? percentAt(week, now) : 0, fiveHour: fiveHour ? percentAt(fiveHour, now) : 0 }

      return picture(ringsOf(letter, used, isWorking), letter, LARGE)
    },
    /** A few lines, and the answers to them. */
    choice: (lines: string[], buttons: RenderChildren) => (
      <Box flexDirection="column" gap="xs">
        {lines.map(note)}
        <Box gap="sm" alignItems="center" flexWrap="wrap">{buttons}</Box>
      </Box>
    ),
  }
}

export type Kit = ReturnType<typeof kitOf>

/** What stops when Claude quits, one line each. A worktree is at risk only once its account has been left for a while. */
export function linesOf({ running, background, isInWorktree }: Stops, words: Words, isComingBack = false): string[] {
  return [
    running.length > 0 ? words.othersStop(running.length) : '',
    background > 0 ? words.tasksStop(background) : '',
    isInWorktree && !isComingBack ? words.worktree : '',
  ].filter(Boolean)
}
