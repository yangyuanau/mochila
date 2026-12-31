import type { EngineInterface } from 'claude-code'

import type { Account, Panel } from '../types'
import { titleOf } from './accounts'
import { closePanel, openEditor } from './editor'
import { HIGHLIGHT, linesOf } from './kit'
import type { Kit } from './kit'
import { switchTo, toggleCompactFirst } from './move'
import type { View } from './state'
import { endsIn, firstToEnd, isFresh, LIMITS, resetsAt, updatedAgo, usedOf } from './usage'

/** From this many cells on, both limits of an account stand beside its name, in columns this wide; else below it. */
const WIDE = 78
const COLUMNS = { limit: 15, actions: 14 }

/** Every account with what it has used, to choose one. None is recommended: a percentage says little across plans. */
export function tableOf($: EngineInterface, kit: Kit, view: View, shown: Extract<Panel, { kind: 'accounts' }>) {
  const { Box, Button, Text, canMove, isOnMac, note, quiet } = kit
  const { me, accounts, readings, words, now } = view
  const isWide = kit.columns >= WIDE
  const others = accounts.filter(({ id }) => id !== me?.id)

  /** When this account runs out; for one that has not been used lately, how old its figures are. */
  const detailOf = ({ id }: Account): string => {
    const reading = readings[id]

    if (!reading) {
      return words.noReading
    }

    const end = firstToEnd(usedOf(reading, now, id === me?.id))
    const isCurrent = id === me?.id && isFresh(reading, now)

    return end ? words.tells(words.limits[end.which], endsIn(end.endsAt, now, words)) : isCurrent ? '' : updatedAgo(reading.at, now, words)
  }

  const nameOf = (account: Account) => (
    <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
      <Text size="footnote" weight="semibold" wrap="truncate">{titleOf(account, words)}</Text>
      {detailOf(account) ? <Text dimColor size="footnote" wrap="truncate">{detailOf(account)}</Text> : null}
    </Box>
  )

  const actionsOf = ({ id }: Account) => (
    <Box width={isWide ? COLUMNS.actions : undefined} flexShrink={0} justifyContent="flex-end" alignItems="center" gap="xs">
      {canMove && id !== me?.id ? <Button key={`switch-${id}`} label={words.switchTo} onPress={() => switchTo($, id)} /> : null}
      <Button key={`edit-${id}`} label={words.edit} plain onPress={() => openEditor($, id)} />
    </Box>
  )

  const besideOf = (account: Account) =>
    LIMITS.map(which => {
      const limit = readings[account.id]?.[which]

      return (
        <Box width={COLUMNS.limit} flexShrink={0} flexDirection="column">
          {limit ? [kit.share(which, limit), quiet(resetsAt(limit, now, words))] : null}
        </Box>
      )
    })

  const belowOf = (account: Account) => (
    <Box columnGap="md" flexWrap="wrap">
      {LIMITS.flatMap(which => {
        const limit = readings[account.id]?.[which]

        return limit ? [kit.shareAndReset(which, limit)] : []
      })}
    </Box>
  )

  const rowOf = (account: Account) => (
    <Box
      key={`row-${account.id}`}
      alignItems="center"
      gap="sm"
      paddingX="xs"
      paddingY={isWide ? undefined : 'xs'}
      backgroundColor={account.id === me?.id ? HIGHLIGHT : undefined}
    >
      {kit.rings(account)}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        <Box alignItems="center" gap="sm">
          {nameOf(account)}
          {isWide ? besideOf(account) : null}
          {actionsOf(account)}
        </Box>
        {isWide ? null : belowOf(account)}
      </Box>
    </Box>
  )

  const length = shown.tokens === null ? '' : `${words.length(shown.tokens)}${shown.canCompact ? words.compacting : ''}`.trim()
  const canChoose = canMove && others.length > 0
  const about = others.length === 0 || !isOnMac ? '' : canMove ? words.switching : words.isReplying

  return (
    <Box flexDirection="column" gap="xs">
      {accounts.map(rowOf)}
      {canChoose ? [...linesOf(shown.stops, words), length].filter(Boolean).map(note) : null}
      {canChoose && shown.canCompact ? (
        <Box>
          <Button
            key="compact"
            label={`${shown.compactFirst ? '☑' : '☐'} ${words.compactFirst}`}
            plain
            onPress={() => toggleCompactFirst($)}
          />
        </Box>
      ) : null}
      <Box alignItems="center" gap="sm">
        <Box flexGrow={1} flexShrink={1} minWidth={0}>{quiet(about)}</Box>
        <Button key="close" label={words.close} plain onPress={() => closePanel($)} />
      </Box>
    </Box>
  )
}
