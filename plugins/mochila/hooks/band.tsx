import type { On, RenderChildren } from 'claude-code'

import type { Account } from '../types'
import { FILE, titleOf } from './accounts'
import { stopBringing } from './bring'
import { BLOCK, bringsOutBubble, bubbleBeside, bubbleInBlock, CHIP, isOneLine, SPACE } from './bubble'
import { addWindow, startAdding, toggleAccounts, toggleMore } from './editor'
import { HIGHLIGHT, kitOf } from './kit'
import { panelOf } from './panels'
import { isMove, view } from './state'
import { dropUnsent, putBack } from './unsent'
import { endsIn, firstToEnd, resetsAt, usedOf } from './usage'

/** From here on, the way to another account is the main button. */
const NEAR = 90
/** The way to another account is at least this wide, in cells, also while words stand there. */
const WAY = 14
/** The block of the account in use, in cells. Without a padding of its own the app gives a wide one to what has a frame. */
const ON_MAC = { gap: 0.5, paddingY: 0.1, paddingLeft: 0.35, paddingRight: 1 }
const ELSEWHERE = { gap: 'xs', paddingRight: 'sm' } as const
/** How high the line below the block is for a single account: with the gap above it, a bubble has room. */
const LOW = 2

/** Draws the row above the prompt: the accounts with what they have used, and below them what is open or being told. */
export function drawBand(on: On): void {
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const seen = await view($)
    const { window, me, accounts, fileProblem, readings, unsent, bringing, panel, words, now } = seen

    if (e.props.hasSurvey || !window) {
      return next(e)
    }

    const kit = kitOf($, e, seen)
    const { Box, Button, Text, canMove, isOnMac, note, percentage, quiet } = kit

    // Which account this window has cannot be told while the file cannot be read.
    if (!me && fileProblem === 'broken') {
      return note(words.brokenFile(FILE))
    }

    const trouble =
      fileProblem === null ? null : note(fileProblem === 'broken' ? words.brokenFile(FILE) : words.unusableEntries(fileProblem, FILE))

    if (!me) {
      return (
        <Box gap="sm" alignItems="center" flexWrap="wrap">
          {quiet(words.unknownWindow)}
          <Button key="add-window" label={words.addWindow} onPress={() => addWindow($, window.folder)} />
          {trouble}
        </Box>
      )
    }

    const others = accounts.filter(({ id }) => id !== me.id)
    const isNarrow = isOnMac && !isOneLine(kit.columns, others.length)
    const size = isNarrow ? { ...BLOCK, width: kit.columns } : BLOCK
    const used = usedOf(readings[me.id], now, true)
    // What stops this account first; when all of it lasts until its reset, what it has used most.
    const end = firstToEnd(used)
    const tight = end ?? used[0]
    const tells = end ? endsIn(end.endsAt, now, words) : tight ? resetsAt(tight.limit, now, words) : ''
    const usedIn = (one: typeof tight) => (one ? words.used(words.limits[one.which], one.percent) : words.noReading)

    /** Each line in a Box of its own, at the left: a button may centre what fills its width. */
    const linesIn = (lines: RenderChildren[]) => (
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>{lines.map(line => <Box>{line}</Box>)}</Box>
    )

    /** All that is said of the account in use is in here: beside the others it would read as if it were theirs. */
    const block = (
      <Button
        key={`account-${me.id}`}
        label={[titleOf(me, words), usedIn(tight), tells, words.inUse].filter(Boolean).join(words.comma)}
        plain
        onPress={() => toggleAccounts($)}
      >
        <Box
          {...(isOnMac ? { ...size, ...ON_MAC } : ELSEWHERE)}
          alignItems="center"
          borderStyle="round"
          borderColor="promptBorder"
          backgroundColor={HIGHLIGHT}
          hover={bringsOutBubble(me, HIGHLIGHT)}
        >
          {kit.rings(me, e.props.isWorking)}
          {linesIn([
            <Text size="footnote" weight="semibold" wrap="truncate">{titleOf(me, words)}</Text>,
            <Text dimColor size="footnote" wrap="truncate">
              {tight ? words.tells(words.limits[tight.which], tells) : words.noReadingYet}
            </Text>,
          ])}
          {tight ? percentage(tight.percent, 'heading') : null}
        </Box>
      </Button>
    )

    const chipOf = (account: Account) => {
      const { id } = account
      const [most] = usedOf(readings[id], now, false)

      return (
        <Button key={`account-${id}`} label={`${titleOf(account, words)}${words.comma}${usedIn(most)}`} plain onPress={() => toggleAccounts($)}>
          <Box width={isOnMac ? CHIP.width : undefined} alignItems="center" gap="xs" paddingX="xs" hover={bringsOutBubble(account)}>
            {kit.ring(account)}
            {most ? percentage(most.percent) : null}
          </Box>
        </Button>
      )
    }

    // On a Mac two of them are as high as the block. In a terminal they are a line each, and stay in one row.
    const perColumn = isOnMac ? 2 : 1
    const chips = Array.from({ length: Math.ceil(others.length / perColumn) }, (_, at) => others.slice(at * perColumn, (at + 1) * perColumn))

    const isMoving = isMove(panel) || bringing !== null
    const isNear = (used[0]?.percent ?? 0) >= NEAR

    /** The way to another account; while Claude replies, when it will be back. */
    const way =
      isMoving || !isOnMac ? null : accounts.length === 1 ? (
        panel?.kind === 'add' ? null : <Button key="add" label={words.addAccount} onPress={() => startAdding($)} />
      ) : canMove ? (
        <Button key="choose" label={words.switchAccount} variant={isNear && !panel ? 'primary' : 'secondary'} onPress={() => toggleAccounts($)} />
      ) : (
        quiet(words.switchAfterReply)
      )

    /** A message that was held back and is not in the prompt box. */
    const leftover =
      unsent && !unsent.isInBox && isOnMac ? (
        <Box gap="sm" alignItems="center" flexWrap="wrap">
          <Text size="footnote" maxLines={1}>{words.unsent(unsent.text)}</Text>
          <Button key="put-back" label={words.putBack} onPress={() => putBack($)} />
          <Button key="drop" label={words.drop} plain onPress={() => dropUnsent($)} />
        </Box>
      ) : null

    /** How far the way of the other conversations to this window is. */
    const progress =
      bringing && isOnMac ? (
        <Box gap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
            {note(words.isBringing(bringing.step, bringing.total))}
            {quiet(bringing.left > 0 ? words.leftOut(bringing.left) : '')}
            {quiet(bringing.untrusted > 0 ? words.notTrusted(bringing.untrusted) : '')}
          </Box>
          <Button key="stop" label={words.stop} onPress={() => stopBringing($)} />
        </Box>
      ) : null

    const room = { flexGrow: 1, flexShrink: 1, minWidth: 0 }
    const columnGap = isOnMac ? SPACE : 'xs'

    const inUse = (
      <Box flexShrink={0}>
        {block}
        {isOnMac ? bubbleInBlock($, kit, seen, me, size) : null}
      </Box>
    )
    const beside =
      others.length > 0 ? (
        <Box columnGap={columnGap} rowGap="xs" flexWrap="wrap">
          {chips.map(column => <Box flexDirection="column">{column.map(chipOf)}</Box>)}
        </Box>
      ) : null
    const buttons = isMoving ? null : (
      <Box flexShrink={0} minHeight={isNarrow ? undefined : BLOCK.height} alignItems="center" gap="xs">
        {way ? <Box minWidth={WAY} justifyContent="flex-end">{way}</Box> : null}
        <Button key="more" label={words.more} plain onPress={() => toggleMore($)}>
          {'⋯'}
        </Button>
      </Box>
    )
    /** They come last in their line, to be drawn over what is before them. */
    const bubbles = isOnMac ? others.map((account, at) => bubbleBeside($, kit, seen, account, at, others.length)) : null

    const row = isNarrow ? (
      <Box flexDirection="column" gap="sm">
        {inUse}
        {beside || buttons ? (
          <Box minHeight={others.length > 1 ? BLOCK.height : LOW} alignItems="center" justifyContent="flex-end" gap="xs" flexWrap="wrap">
            <Box {...room}>{beside}</Box>
            {buttons}
            {bubbles}
          </Box>
        ) : null}
      </Box>
    ) : (
      // While a window is being dragged smaller, this stays the drawing: what has no room then goes below the block.
      <Box gap="xs" alignItems="flex-start" flexWrap={isOnMac ? 'wrap' : undefined}>
        <Box {...room} columnGap={columnGap} rowGap="xs" alignItems="center" flexWrap="wrap">
          {inUse}
          {beside}
        </Box>
        {buttons}
        {bubbles}
      </Box>
    )

    return (
      <Box flexDirection="column" gap="sm">
        {row}
        {trouble}
        {leftover}
        {progress}
        {panel ? panelOf($, kit, seen, panel) : null}
      </Box>
    )
  })
}
