import type { EngineInterface, RenderChildren } from 'claude-code'

import type { Account } from '../types'
import { titleOf } from './accounts'
import { toggleAccounts } from './editor'
import { colorOf } from './kit'
import type { Kit } from './kit'
import type { View } from './state'
import { LIMITS, percentAt, resetsAt } from './usage'

/**
 * Where things stand in the row, in cells: a bubble is placed by them. The block of the account in use is always this
 * large, so that nothing moves when its words change. The other accounts stand beside it in columns of two, each this
 * wide: its ring, then its percentage.
 */
export const BLOCK = { width: 32, height: 3 }
export const CHIP = { width: 9, ring: 4.3 }
export const SPACE = 1
/** The button at the right end of the row, with ⋯. */
const BUTTON = 17.6

/** Halfway down the row, for a bubble of two lines. */
const MIDDLE = 0.35
/** What is around the words of a bubble, and between its two limits. */
const FRAME = 1.9
const BETWEEN = 1.2

/** A ground that nobody sees. */
const UNSEEN = '#80808001'

/**
 * About how wide a text is, in cells: the app does not tell. A cell has 8.82 pixels there. A Chinese letter is as wide as
 * the font is large, another a little more than half of that. For what a bubble says, this is five pixels short at most.
 */
const widthOf = (text: string, size: number) =>
  ([...text].reduce((sum, letter) => sum + (letter > '\u2e7f' ? 1 : 0.53), 0) * size) / 8.82

type Offsets = { left: number; top?: number; bottom?: number }
type BoxSize = { width?: number; minWidth?: number; minHeight?: number }

/**
 * Where the bubble of another account lies, the first of so many being 0, when it is about this wide: never on the
 * account in use, and never on a ring, so that a pointer gets from one to the next. It has a size where it covers what
 * can be pressed: that it hides as a whole, for half a button would look broken. Null when there is no room for it.
 */
export function placeOf(columns: number, at: number, count: number, width: number): { offsets: Offsets; size?: BoxSize } | null {
  const last = BLOCK.width + SPACE + (Math.ceil(count / 2) - 1) * (CHIP.width + SPACE)
  // Beside the accounts, or from behind their rings on: over the percentages, which it says too.
  const beside = last + CHIP.width + 0.3
  const behind = last + CHIP.ring
  const button = columns - BUTTON

  // The others have a line of their own there.
  if (button < beside + 1) {
    return null
  }

  if (beside + width <= button) {
    return { offsets: { left: beside, ...(count === 1 ? { top: MIDDLE } : at % 2 === 0 ? { top: 0 } : { bottom: 0 }) } }
  }

  if (behind + width <= button) {
    return { offsets: { left: behind, top: 0 }, size: { minHeight: BLOCK.height } }
  }

  // Over the button, on to the right edge.
  const left = [beside, behind].find(start => start + width <= columns)

  return left === undefined ? null : { offsets: { left, top: 0 }, size: { minWidth: columns - left, minHeight: BLOCK.height } }
}

const groupOf = ({ id }: Account) => `account-${id}`

/**
 * The hover of the Box that shows an account: while a pointer is on it, its bubble is there. The ground is the one the
 * Box has anyway. Claude Desktop is known to heed a Box that has one here; with the group alone, nothing came.
 */
export const bringsOutBubble = (account: Account, backgroundColor = UNSEEN) => ({ scope: groupOf(account), backgroundColor })

/** What a bubble says of an account, as Claude says it of its own usage: each limit, and below it when that resets. */
function saidOf({ readings, words, now }: View, { id }: Account) {
  return LIMITS.flatMap(which => {
    const limit = readings[id]?.[which]

    if (!limit) {
      return []
    }

    const reset = resetsAt(limit, now, words)

    return [{ limit: `${words.limits[which]}${words.colon}`, percent: percentAt(limit, now), reset: `${reset.charAt(0).toUpperCase()}${reset.slice(1)}` }]
  })
}

/** About how wide a bubble is that says this, with its frame. */
function widthOfBubble({ words }: View, said: ReturnType<typeof saidOf>): number {
  const columns = said.map(({ limit, percent, reset }) => Math.max(widthOf(`${limit}${percent}%`, 13), widthOf(reset, 12)))

  return FRAME + (columns.length > 0 ? columns.reduce((sum, one) => sum + one + BETWEEN, -BETWEEN) : widthOf(words.noReading, 13))
}

/** A bubble: its frame, and what it says. */
function frameOf({ Box, Text, quiet }: Kit, { words }: View, said: ReturnType<typeof saidOf>, size: BoxSize) {
  return (
    <Box
      {...size}
      alignItems="center"
      columnGap={1.3}
      paddingX={0.9}
      paddingY={0.3}
      borderStyle="round"
      borderColor="promptBorder"
      backgroundColor="inverseText"
    >
      {said.length === 0
        ? quiet(words.noReading)
        : said.map(({ limit, percent, reset }) => (
            <Box flexDirection="column">
              <Text size="footnote" wrap="truncate">
                {limit}
                <Text color={colorOf(percent)}>{`${percent}%`}</Text>
              </Text>
              {reset ? <Text dimColor size="caption" wrap="truncate">{reset}</Text> : null}
            </Box>
          ))}
    </Box>
  )
}

/** Shows this while a pointer is on the account. It is in a plain Box, as in the version that is known to work in the app. */
function broughtOut({ Box }: Kit, account: Account, offsets: Offsets, shown: RenderChildren) {
  return (
    <Box {...offsets} position="absolute" display="none" hover={{ scope: groupOf(account), display: 'flex' }}>{shown}</Box>
  )
}

/**
 * What covers something that can be pressed does the same when it is pressed. The app lays a light over a button that a
 * pointer is on, as large as the button: so a frame is always in the button, or the light would be a second one in it.
 */
function pressable($: EngineInterface, { Button }: Kit, { words }: View, account: Account, shown: RenderChildren) {
  return (
    <Button key={`detail-${account.id}`} label={titleOf(account, words)} plain onPress={() => toggleAccounts($)}>{shown}</Button>
  )
}

/**
 * The bubble of the account in use lies in its block, beside the rings and over all that is said there. The button around
 * it is as large as the block, which so lights up as a whole.
 */
export function bubbleInBlock($: EngineInterface, kit: Kit, view: View, account: Account) {
  const { Box } = kit
  const frame = frameOf(kit, view, saidOf(view, account), { width: 24.6, minHeight: 2.3 })
  const block = <Box {...BLOCK} alignItems="center" justifyContent="flex-end" paddingRight={0.9}>{frame}</Box>

  return broughtOut(kit, account, { left: 0, top: 0 }, pressable($, kit, view, account, block))
}

/** The bubble of another account, the first of so many being 0. Null when there is no room for it. */
export function bubbleBeside($: EngineInterface, kit: Kit, view: View, account: Account, at: number, count: number) {
  const said = saidOf(view, account)
  const place = placeOf(kit.columns, at, count, widthOfBubble(view, said))

  if (!place) {
    return null
  }

  const frame = frameOf(kit, view, said, place.size ?? {})

  return broughtOut(kit, account, place.offsets, place.size ? pressable($, kit, view, account, frame) : frame)
}
