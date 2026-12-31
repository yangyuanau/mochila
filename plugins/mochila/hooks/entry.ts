import type { EngineInterface } from 'claude-code'

import type { Account } from '../types'
import { accountFor, loadAccounts, titleOf } from './accounts'
import { RELAY } from './helper'
import { wordsOf } from './language'
import { homeOf, output } from './mac'
import type { Words } from './words'

const LETTERS = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
const LONGEST_NAME = 60
/** Counts up whenever what an entry does changes, so that the ones people have are made anew. */
const VERSION = 2
const RENEWED = 'entries'

/**
 * The script of a Dock entry, a small app of its own. A click opens that account's window or brings it to the front.
 * While another account's window is open it asks first, since all of Claude quits then.
 */
export function entryScript(given: { app: string; folder: string; title: string; texts: Words['dialogs'] }): string {
  return `${RELAY}
const { app, folder, title, texts } = ${JSON.stringify(given)};

// What the person calls the account of a data folder; empty when it is none they have added.
function nameOf(folder) {
  try {
    const home = sh('echo "$HOME"');
    const account = JSON.parse(sh('cat "$HOME/.mochila/accounts.json"')).find(one => one.folder.replace(/^~/, home) === folder);
    return account.name || fill(texts.account, account);
  } catch (error) {
    return '';
  }
}

function run() {
  const open = windowsOf(app);
  const mine = open.find(window => window.folder === folder);

  if (mine && open.length > 1) {
    $.NSRunningApplication.runningApplicationWithProcessIdentifier(mine.pid).activateWithOptions($.NSApplicationActivateAllWindows);
    return;
  }
  if (mine) {
    sh('/usr/bin/open -a ' + quote(app));
    return;
  }
  if (open.length) {
    const other = nameOf(open[0].folder);
    const question = fill(other ? texts.quit : texts.quitUnknown, { other, title });
    if (say(question, [texts.stay, texts.change]) !== texts.change) return;
  }
  const moved = JSON.stringify({ to: folder, last: '' });
  relay({ app, folder, title, session: '', moved, arriving: '', secondsToQuit: 60, secondsToArrive: 0, isAnnounced: false, texts, turn: takeTurn() });
}
`
}

/** Draws an entry's icon: a white letter on the account's colour, in the shape and size of other apps' icons. */
export const DRAW = `
ObjC.import('AppKit');

function run([letter, color, file]) {
  const size = 1024, margin = 100, side = size - 2 * margin;
  const part = at => parseInt(color.slice(at, at + 2), 16) / 255;
  const icon = $.NSBitmapImageRep.alloc.initWithBitmapDataPlanesPixelsWidePixelsHighBitsPerSampleSamplesPerPixelHasAlphaIsPlanarColorSpaceNameBytesPerRowBitsPerPixel(null, size, size, 8, 4, true, false, $.NSCalibratedRGBColorSpace, 0, 0)
    .bitmapImageRepByRetaggingWithColorSpace($.NSColorSpace.sRGBColorSpace);
  $.NSGraphicsContext.setCurrentContext($.NSGraphicsContext.graphicsContextWithBitmapImageRep(icon));
  $.NSColor.colorWithSRGBRedGreenBlueAlpha(part(1), part(3), part(5), 1).setFill;
  $.NSBezierPath.bezierPathWithRoundedRectXRadiusYRadius($.NSMakeRect(margin, margin, side, side), 185, 185).fill;
  const look = $.NSMutableDictionary.alloc.init;
  look.setObjectForKey($.NSFont.systemFontOfSizeWeight(side * 0.62, $.NSFontWeightBold), $.NSFontAttributeName);
  look.setObjectForKey($.NSColor.whiteColor, $.NSForegroundColorAttributeName);
  const text = $(letter), box = text.sizeWithAttributes(look);
  text.drawAtPointWithAttributes($.NSMakePoint((size - box.width) / 2, (size - box.height) / 2), look);
  icon.representationUsingTypeProperties($.NSBitmapImageFileTypePNG, $()).writeToFileAtomically(file, true);
}
`

/**
 * Makes an entry with what macOS brings along. Its arguments: where it goes; where the one it replaces is, empty for
 * none; its identifier; what it was made from; the letter; the colour; the script that draws; the entry's own script.
 */
export const BUILD = String.raw`
set -euo pipefail
new=$1 old=$2 id=$3 made=$4 letter=$5 color=$6 draw=$7 script=$8
[ ! -e "$new" ] || [ "$new" -ef "$old" ] || exit 1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

/usr/bin/osascript -l JavaScript -e "$draw" "$letter" "$color" "$work/icon.png"
mkdir icon.iconset
for size in 16 32 128 256 512; do
  /usr/bin/sips -z $size $size icon.png --out icon.iconset/icon_$size"x$size.png"
  /usr/bin/sips -z $((2 * size)) $((2 * size)) icon.png --out icon.iconset/icon_$size"x$size@2x.png"
done
/usr/bin/iconutil -c icns icon.iconset

/usr/bin/osacompile -l JavaScript -o entry.app -e "$script"
cp icon.icns entry.app/Contents/Resources/applet.icns
rm -f entry.app/Contents/Resources/Assets.car
/usr/bin/plutil -remove CFBundleIconName entry.app/Contents/Info.plist || true
/usr/bin/plutil -replace CFBundleIdentifier -string "$id" entry.app/Contents/Info.plist
/usr/bin/plutil -replace Mochila -string "$made" entry.app/Contents/Info.plist
/usr/bin/codesign --force --sign - entry.app

mkdir -p "$(dirname "$new")"
if [ -n "$old" ]; then
  # Within the same folder as before, so that the Dock still finds it.
  rm -rf "$old/Contents"
  mv entry.app/Contents "$old/Contents"
  [ "$old" = "$new" ] || mv "$old" "$new"
else
  mv entry.app "$new"
fi
`

const TRASH = `
ObjC.import('Foundation');

function run([path]) {
  if (!$.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(path), null, null)) throw 'not moved';
}
`

const idOf = (account: Account) => `mochila.${account.id.replace(/[^A-Za-z0-9-]/g, '-')}`

/** What an entry is made from. When this changes, the entry is out of date. */
const madeFrom = (account: Account, app: string, words: Words) =>
  encodeURIComponent(JSON.stringify([VERSION, app, account.folder, titleOf(account, words), account.letter, account.color, words.language]))

/** What an account's entry is called in Finder and the Dock. Accounts with the same name get different ones. */
export function entryFileName(account: Account, all: readonly Account[], words: Words): string {
  const nameOf = (one: Account) => [...titleOf(one, words).replace(/[/:\x00-\x1f]/g, '-').replace(/^\.+/, '')].slice(0, LONGEST_NAME).join('')
  const plain = (one: Account) => nameOf(one).normalize().toLowerCase()
  const isShared = all.some(other => other.id !== account.id && plain(other) === plain(account))

  return `${nameOf(account)}${isShared ? ` (${idOf(account).split('.')[1]})` : ''}.app`
}

/** Where every app keeps its data folder. */
export const supportOf = (home: string) => `${home}/Library/Application Support`

/** An account to sign in to in a window of its own. `taken` are the data folders there are, which it leaves alone. */
export function newAccount(all: readonly Account[], name: string, home: string, taken: readonly string[]): Account {
  const account = accountFor('', all, letter => taken.includes(`Claude-${letter}`))

  return { ...account, name, folder: `${supportOf(home)}/Claude-${account.letter}` }
}

/** The names of the data folders that an earlier account may have left. */
export async function takenFolders($: EngineInterface): Promise<string[]> {
  const support = supportOf(await homeOf($))
  const names = LETTERS.map(letter => `Claude-${letter}`)
  const isThere = await Promise.all(names.map(name => $.fs.exists(`${support}/${name}`)))

  return names.filter((_, i) => isThere[i])
}

async function entriesOf($: EngineInterface): Promise<string> {
  return `${await homeOf($)}/Applications/Mochila`
}

/** The account's entry and what it was made from, whatever it is called by now; null when there is none. */
async function findEntry($: EngineInterface, account: Account): Promise<{ path: string; plist: string } | null> {
  const folder = await entriesOf($)
  const files = await $.fs.list(folder).catch(() => [])

  for (const { name } of files) {
    const path = `${folder}/${name}`
    const plist = await $.fs.read(`${path}/Contents/Info.plist`).catch(() => '')

    if (plist.includes(`<string>${idOf(account)}</string>`)) {
      return { path, plist }
    }
  }

  return null
}

/** Makes the account's Dock entry, in place of the one it has. Its path, or null when that failed. */
async function buildEntry($: EngineInterface, account: Account, app: string): Promise<string | null> {
  const old = await findEntry($, account)
  const words = await wordsOf($)
  const { accounts } = await loadAccounts($)
  const path = `${await entriesOf($)}/${entryFileName(account, accounts, words)}`
  const script = entryScript({ app, folder: account.folder, title: titleOf(account, words), texts: words.dialogs })
  const made = madeFrom(account, app, words)
  const given = [path, old?.path ?? '', idOf(account), made, account.letter, account.color, DRAW, script]

  return (await output($, ['/bin/bash', '-c', BUILD, 'entry', ...given])) === null ? null : path
}

let last: Promise<unknown> = Promise.resolve()

/** Entries are made one after the other, each from what the one before left. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = last.then(work, work)
  last = mine

  return mine
}

/** Makes a Dock entry for each of these accounts and shows them in Finder. False when one could not be made. */
export async function giveEntries($: EngineInterface, accounts: readonly Account[], app: string): Promise<boolean> {
  const paths: string[] = []

  for (const account of accounts) {
    const path = await inTurn(() => buildEntry($, account, app))
    paths.push(...(path ? [path] : []))
  }

  // From there the person drags them into the Dock.
  if (paths.length > 0) {
    await output($, ['/usr/bin/open', '-R', ...paths])
  }

  return paths.length === accounts.length
}

/** Makes the account's entry anew when it has one, and its name, letter, colour or language is another by now. */
export async function renewEntry($: EngineInterface, id: string, app: string): Promise<void> {
  await inTurn(async () => {
    const account = (await loadAccounts($)).accounts.find(one => one.id === id)
    const entry = account ? await findEntry($, account) : null

    if (account && entry && !entry.plist.includes(`<string>${madeFrom(account, app, await wordsOf($))}</string>`)) {
      await buildEntry($, account, app)
    }
  })
}

/** Makes the entries of an earlier version of this plugin anew. Only the first conversation that has this one does. */
export async function renewOldEntries($: EngineInterface, app: string): Promise<void> {
  const { value, version } = await $.store.get(RENEWED, { isVersioned: true })

  if (value === VERSION || !(await $.store.set(RENEWED, VERSION, { ifVersion: version })).isSet) {
    return
  }

  for (const { id } of (await loadAccounts($)).accounts) {
    await renewEntry($, id, app)
  }
}

/** Moves the account's entry to the Trash, if it has one. */
export async function removeEntry($: EngineInterface, account: Account): Promise<void> {
  await inTurn(async () => {
    const entry = await findEntry($, account)

    if (entry) {
      await output($, ['/usr/bin/osascript', '-l', 'JavaScript', '-e', TRASH, entry.path])
    }
  })
}
