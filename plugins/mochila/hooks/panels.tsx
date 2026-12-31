import type { EngineInterface, RenderChildren } from 'claude-code'

import type { Account, Language, Offer, Panel, Stops } from '../types'
import { COLORS, titleOf } from './accounts'
import { bringAllHere, scheduledRuns } from './bring'
import { offersOf } from './conversations'
import {
  askToForget,
  backToAccounts,
  changeLanguage,
  closePanel,
  describe,
  finishAdding,
  forget,
  keepDraft,
  makeEntry,
  startAdding,
  type,
  typed,
} from './editor'
import { copyNote } from './handoff'
import { linesOf } from './kit'
import type { Kit } from './kit'
import { bringOver, moveTo, reopenHere } from './move'
import { allowNext, show, turnTo, view } from './state'
import type { View } from './state'
import { tableOf } from './table'
import { agoOf } from './usage'
import { LANGUAGES } from './words'

const WIDTHS = { label: 8, name: 31, letter: 8 }

/** Lists the conversations that can be brought here. Their titles are read now, and written down nowhere. */
async function openList($: EngineInterface): Promise<void> {
  const runs = await scheduledRuns($)
  const offers = await offersOf($, (await view($)).elsewhere.filter(({ id }) => !runs.has(id)))
  await turnTo($, () => ({ kind: 'list', offers }))
}

/** Lets one message through although this window is behind. */
async function goOnHere($: EngineInterface): Promise<void> {
  await allowNext($)
  await show($, null)
}

/** What is open below the row. What only this Mac can do is not drawn on a phone. */
export function panelOf($: EngineInterface, kit: Kit, seen: View, shown: Panel) {
  const { Box, Button, Input, Text, canMove, choice, isOnMac, note, quiet } = kit
  const { me, accounts, elsewhere, words, now } = seen
  const accountOf = (id: string) => accounts.find(account => account.id === id)
  const nameOf = (id: string) => titleOf(accountOf(id) ?? me!, words)
  const dismiss = (label: string) => <Button key="cancel" label={label} plain onPress={() => show($, null)} />
  // The clipboard is that of this Mac.
  const copy = isOnMac ? <Button key="copy" label={words.copyNote} onPress={() => copyNote($)} /> : null

  /** The words stand beside the field, not in it, where they would take its room. */
  const fieldOf = (id: string, what: 'name' | 'letter', saved: string, onEnter: () => Promise<void>) => (
    <Box width={WIDTHS[what]}>
      <Input
        key={`${what}-${id}`}
        placeholder={what === 'name' ? words.nameHint : ''}
        value={typed(id, what) ?? saved}
        submitLabel="↵"
        onInput={text => type(id, { [what]: text })}
        onSubmit={text => {
          type(id, { [what]: text })

          return onEnter()
        }}
      />
    </Box>
  )

  const lineOf = (label: string, fields: RenderChildren) => (
    <Box gap="sm" alignItems="center" flexWrap="wrap">
      <Box width={WIDTHS.label} flexShrink={0}>{quiet(label)}</Box>
      {fields}
    </Box>
  )

  const editorOf = ({ id, name, letter, color }: Account, entry: 'made' | 'failed' | null) => (
    <Box key={`editor-${id}`} flexDirection="column" gap="sm">
      {lineOf(words.name, [
        fieldOf(id, 'name', name, () => backToAccounts($)),
        <Button key={`save-${id}`} label={words.save} onPress={() => backToAccounts($)} />,
      ])}
      {isOnMac
        ? lineOf(words.icon, [
            fieldOf(id, 'letter', letter, () => keepDraft($)),
            COLORS.map(one => (
              <Button key={`color-${id}-${one}`} label={words.colors[one]} plain onPress={() => describe($, id, { color: one })}>
                <Box width={3} height={1} alignItems="center" justifyContent="center" backgroundColor={one}>
                  <Text size="footnote" color="#FFFFFF">{one === color ? '✓' : ' '}</Text>
                </Box>
              </Button>
            )),
            <Button key={`entry-${id}`} label={words.makeEntry} onPress={() => makeEntry($, id)} />,
          ])
        : null}
      {entry ? note(entry === 'made' ? words.entryMade : words.entryFailed) : null}
      <Box gap="sm" alignItems="center" justifyContent="space-between">
        {isOnMac ? <Button key={`remove-${id}`} label={words.removeThis} plain onPress={() => askToForget($, id)} /> : <Box />}
        <Button key="back" label={words.back} plain onPress={() => backToAccounts($)} />
      </Box>
    </Box>
  )

  /** What belongs to no account. */
  const moreOf = () => (
    <Box gap="sm" alignItems="center" flexWrap="wrap">
      {isOnMac && elsewhere.length > 0 ? <Button key="list" label={words.openList} onPress={() => openList($)} /> : null}
      {copy}
      {isOnMac && accounts.length > 1 ? <Button key="add" label={words.addAccount} onPress={() => startAdding($)} /> : null}
      <Box flexGrow={1} justifyContent="flex-end" alignItems="center" gap="xs">
        {quiet(words.chooseLanguage)}
        {(Object.keys(LANGUAGES) as Language[]).map(language => (
          <Button
            key={language}
            label={LANGUAGES[language]}
            plain={language === words.language ? undefined : true}
            onPress={() => changeLanguage($, language)}
          />
        ))}
        <Button key="close" label={words.close} plain onPress={() => closePanel($)} />
      </Box>
    </Box>
  )

  const newcomerOf = (stops: Stops) => (
    <Box flexDirection="column" gap="sm">
      {[words.signingIn, ...(canMove ? linesOf(stops, words) : [])].map(note)}
      {quiet(words.afterSignIn)}
      {quiet(words.aboutEntries)}
      {lineOf(words.name, fieldOf('', 'name', '', async () => {}))}
      <Box gap="sm" alignItems="center" flexWrap="wrap">
        {canMove ? (
          <Button key="log-in" label={words.signIn} variant="primary" onPress={() => finishAdding($)} />
        ) : (
          quiet(words.signInAfterReply)
        )}
        <Button key="cancel" label={words.notAdding} plain onPress={() => closePanel($)} />
      </Box>
    </Box>
  )

  const listOf = (offers: Offer[]) => (
    <Box flexDirection="column" gap="xs">
      {offers.map(({ id, title, folder, at }) => (
        <Box key={`offer-${id}`} gap="sm" alignItems="center">
          <Box flexGrow={1} flexShrink={1} minWidth={0} columnGap="sm" alignItems="center" flexWrap="wrap">
            <Text size="footnote" maxLines={1}>{title}</Text>
            {quiet(title === folder ? '' : folder)}
            {quiet(agoOf(at, now, words))}
          </Box>
          <Button key={`bring-${id}`} label={words.bringHere} onPress={() => bringOver($, id)} />
        </Box>
      ))}
      <Box justifyContent="flex-end" gap="sm" alignItems="center">
        <Button key="bring-all" label={words.bringAll} onPress={() => bringAllHere($)} />
        <Button key="close" label={words.close} plain onPress={() => closePanel($)} />
      </Box>
    </Box>
  )

  switch (shown.kind) {
    case 'accounts':
      return tableOf($, kit, seen, shown)
    case 'more':
      return moreOf()
    case 'edit': {
      const account = accountOf(shown.id)

      return account ? editorOf(account, shown.entry) : null
    }
    case 'add':
      return isOnMac ? newcomerOf(shown.stops) : null
    case 'forget': {
      const account = accountOf(shown.id)

      return account && isOnMac
        ? choice(words.farewell(titleOf(account, words)), [
            <Button key={`forget-${account.id}`} label={words.remove} onPress={() => forget($, account)} />,
            <Button key="back" label={words.keep} plain onPress={() => backToAccounts($)} />,
          ])
        : null
    }
    case 'list':
      return isOnMac ? listOf(shown.offers) : null
    case 'compacting':
      return note(words.isCompacting(nameOf(shown.to)))
    case 'leaving':
      return note(words.isLeaving(nameOf(shown.to)))
    case 'stuck': {
      const { to, stops } = shown
      const lines = canMove ? linesOf(stops, words, to === me?.id) : isOnMac ? [words.isReplying] : []

      return choice([words.isStuck, ...lines], [
        canMove ? <Button key="again" label={words.again} onPress={() => moveTo($, to, stops)} /> : null,
        copy,
        dismiss(words.notSwitching),
      ])
    }
    case 'stale':
      return choice([words.isStale, ...(canMove ? [words.reopening, ...linesOf(shown.stops, words, true)] : [])], [
        canMove ? <Button key="reopen" label={words.reopen} variant="primary" onPress={() => reopenHere($)} /> : null,
        <Button key="stay" label={words.stay} onPress={() => goOnHere($)} />,
      ])
    case 'arrived':
      return choice([words.hasArrived], dismiss(words.understood))
    case 'refused':
      return isOnMac ? choice([words.isRefused], [copy, dismiss(words.understood)]) : null
  }
}
