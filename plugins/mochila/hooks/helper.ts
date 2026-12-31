import type { Words } from './words'

/** A click on this, followed by a session id, makes Claude show that conversation. */
export const LINK = 'claude://resume?session='

/**
 * Prints the id of the process that runs it, then this person's processes, each with its parent. Only Claude's come
 * with their arguments: those of other programs are none of our business, and may hold a password.
 * Without a UTF-8 locale, ps garbles folder names that are not ASCII.
 */
export const LIST =
  "echo $PPID; LC_ALL=en_US.UTF-8 /bin/ps -xww -o pid=,ppid=,args= | /usr/bin/awk '/[Cc]laude/ { print; next } { print $1, $2 }'"

/**
 * Prints the number of a turn that has just begun, and writes it down. When two moves are asked for at once, from two
 * conversations or a Dock entry, the turn that began last counts, and the helper of the other one leaves it alone.
 */
const TAKE_TURN = 'mkdir -p "$HOME/.mochila" && echo $$ | tee "$HOME/.mochila/turn"'

/**
 * Starts the helper in a process group of its own, so that it outlives the Claude window it closes.
 * Run as: /bin/bash -c START mochila HELPER [the helper's arguments but the last]
 */
export const START = `turn=$(${TAKE_TURN}) || exit; set -m; nohup /usr/bin/osascript -l JavaScript -e "$@" "$turn" </dev/null >/dev/null 2>&1 &`

/** What every script here starts with, in JavaScript for Automation. */
const SHARED = String.raw`
ObjC.import('AppKit');

const me = Application.currentApplication();
me.includeStandardAdditions = true;

const sh = line => me.doShellScript(line);
const takeTurn = () => sh('${TAKE_TURN}');
const isTurnOf = turn => sh('cat "$HOME/.mochila/turn"') === turn;
const quote = text => "'" + text.replace(/'/g, "'\\''") + "'";
const exists = path => $.NSFileManager.defaultManager.fileExistsAtPath(path);
const linkTo = session => quote('${LINK}' + session);

// An app inherits the environment of whoever opens it. That may be a session of another account.
const openApp = given => sh('/usr/bin/env -i HOME="$HOME" /usr/bin/open ' + given);

function until(seconds, isDone) {
  for (let i = 0; !isDone(); i++) {
    if (i >= seconds * 2) return false;
    delay(0.5);
  }
  return true;
}

// The windows of the app that are open, each with its data folder.
function windowsOf(app) {
  const main = app + '/Contents/MacOS/Claude';
  return sh('LC_ALL=en_US.UTF-8 /bin/ps -xww -o pid=,args= | /usr/bin/awk /Claude/').split(/[\r\n]+/)
    .map(line => /^\s*(\d+)\s+(.*)$/.exec(line))
    .filter(found => found && (found[2] === main || found[2].startsWith(main + ' ')))
    .map(([, pid, args]) => ({ pid: Number(pid), folder: (/ --user-data-dir=(.*?)(?= --|$)/.exec(args) || ['', ''])[1] }));
}
`

/**
 * What the helper and the Dock entries share. Its `relay` asks every window of the app to quit and, once all are
 * closed, opens one account's window alone. It never forces a window to quit, and reads no sign-in data. It is given:
 *
 * - `app`: the app's full path
 * - `folder`: the account's data folder; empty for the usual one
 * - `title`: what the person calls the account
 * - `session`: the conversation to bring; empty for none
 * - `moved`: what the plugin finds in the file of that name when it has loaded in that window; empty for nothing
 * - `arriving`: the file that says which conversation is on its way; the plugin removes it once that has loaded
 * - `secondsToQuit`: how long the windows have to quit
 * - `secondsToArrive`: how long the conversation has to arrive
 * - `isAnnounced`: whether a window shows what is about to happen, and offers another try itself when no window quits
 * - `texts`: what it says, in the person's language
 * - `turn`: the number of its turn; it stops as soon as another turn has begun
 */
export const RELAY = String.raw`${SHARED}
const fill = (text, names) => text.replace(/{(\w+)}/g, (_, name) => names[name]);

function say(text, buttons) {
  me.activate();
  return me.displayDialog(text, { withTitle: 'Mochila', buttons: buttons, defaultButton: buttons.length }).buttonReturned;
}

function relay({ app, folder, title, session, moved, arriving, secondsToQuit, secondsToArrive, isAnnounced, texts, turn }) {
  const windows = () => windowsOf(app).map(({ pid }) => pid);
  const isMyTurn = () => isTurnOf(turn);
  // How many windows are still open in the end. None count once another turn has begun.
  const closeAll = () => {
    const asked = [];
    let left = 0;
    until(secondsToQuit, () => {
      const open = isMyTurn() ? windows() : [];
      for (const pid of open.filter(pid => !asked.includes(pid))) {
        // On a busy Mac it can take seconds until macOS knows a window that is already running. Each is asked once.
        const window = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
        if (!window.isNil() && window.terminate) asked.push(pid);
      }
      left = open.length;
      return left === 0;
    });
    return left;
  };
  // Has every window quit. False when the person leaves it at that, or another turn has begun.
  const makeRoom = isToldInWindow => {
    const before = windows().length;
    for (let left = closeAll(); left > 0; left = closeAll()) {
      if (isToldInWindow && left === before) {
        // The person may answer only now what Claude asks before it quits, and then nothing would be open any more.
        if (!until(secondsToQuit * 5, () => !isMyTurn() || windows().length === 0) || !isMyTurn()) return false;
        if (say(fill(texts.closed, { title }), [texts.stay, texts.open]) !== texts.open) return false;
      } else if (say(texts.stuck, [texts.stay, texts.again]) !== texts.again) {
        return false;
      }
    }
    return isMyTurn();
  };
  const open = () => openApp((windows().length ? '' : '-n ') + '-a ' + quote(app)
    + (session ? ' ' + linkTo(session) : '')
    + (folder ? ' --args ' + quote('--user-data-dir=' + folder) : ''));
  const isUpdating = () => sh("pgrep -f 'com.anthropic.claudefordesktop.[S]hipIt' || true") !== '';
  const hasArrived = () => !exists(arriving);

  try {
    if (isAnnounced && windows().length) delay(2); // Time to read it.

    if (!makeRoom(isAnnounced)) return;
    until(180, () => !isUpdating());
    if (!makeRoom(false)) return; // An update may have opened Claude again.

    if (moved) sh('printf %s ' + quote(moved) + ' > "$HOME/.mochila/moved"');
    if (session) sh('printf %s ' + quote(session) + ' > ' + quote(arriving));
    open();

    for (let tries = 0; session && !until(secondsToArrive, () => !isMyTurn() || hasArrived()); tries++) {
      const isGivenUp = tries > 0 && say(fill(texts.lost, { title }), [texts.giveUp, texts.again]) === texts.giveUp;
      if (!isMyTurn()) return;
      if (isGivenUp) return sh('rm -f ' + quote(arriving));
      open();
    }
  } catch (error) {
    say(fill(texts.failed, { title }) + '\n\n' + error.message, [texts.ok]);
  }
}
`

/** Changes accounts for the plugin. Its arguments are what `relay` is given, in that order, but for two. */
export const helperIn = ({ dialogs }: Words) => `${RELAY}
const texts = ${JSON.stringify(dialogs)};

function run([app, folder, title, session, moved, arriving, secondsToQuit, secondsToArrive, turn]) {
  relay({ app, folder, title, session, moved, arriving, secondsToQuit, secondsToArrive, isAnnounced: true, texts, turn });
}
`

/**
 * Reads the conversations that a window lists, given its data folder: of each the id, the folder, when it was last used,
 * whether it is archived, whether a scheduled task did it by itself, and which one it was started from. It changes
 * nothing.
 */
const LISTED = String.raw`
ObjC.import('Foundation');

const files = $.NSFileManager.defaultManager;
const namesIn = folder => ObjC.deepUnwrap(files.contentsOfDirectoryAtPathError(folder, null)) || [];
const pathsIn = folder => namesIn(folder).map(name => folder + '/' + name);
const textIn = file => $.NSString.stringWithContentsOfFileEncodingError(file, $.NSUTF8StringEncoding, null).js || '';

function conversationIn(file) {
  try {
    const { sessionId, cliSessionId: id, cwd, lastActivityAt: at, isArchived, scheduledTaskId, completedTurns, spawnedFrom } = JSON.parse(textIn(file));
    const row = { id, cwd, at, isArchived: isArchived === true, isRun: Boolean(scheduledTaskId), turns: completedTurns || 0 };
    return /^[\w-]+$/.test(id) && cwd && at ? { sessionId, above: (spawnedFrom || {}).sessionId, row } : null;
  } catch (error) {
    return null; // It is being written, or is something else.
  }
}

function listedIn(folder) {
  const found = pathsIn(folder + '/claude-code-sessions').flatMap(pathsIn).flatMap(pathsIn)
    .filter(file => /\/local_[^/]*\.json$/.test(file)).map(conversationIn).filter(Boolean);
  const ids = new Map(found.map(({ sessionId, row }) => [sessionId, row.id]));
  return found.map(({ above, row }) => ({ ...row, parent: (above && ids.get(above)) || '' }));
}
`

/**
 * Prints what the windows of the accounts list, as JSON: the memory of this Mac in GB and, for each data folder, its
 * conversations, whether the file and the folder of each are still there, and whether the person has told Claude to
 * trust that folder.
 * Its arguments: the folder with the conversations' files, the file in which Claude Code notes that, of which it uses
 * nothing else, then the data folders.
 */
export const LISTS = String.raw`${LISTED}
const exists = path => files.fileExistsAtPath(path);

// The folders that the person has told Claude to trust.
function trustedIn(config) {
  try {
    const noted = Object.entries(JSON.parse(textIn(config)).projects);
    return new Set(noted.filter(([, project]) => project.hasTrustDialogAccepted === true).map(([folder]) => folder));
  } catch (error) {
    return new Set();
  }
}

// The main checkout of a worktree. That one has to name the worktree as well, or any folder could claim to be one.
function mainOf(worktree) {
  const [, own, main] = /^gitdir: ((.*)\/\.git\/worktrees\/[^/\n]+)$/m.exec(textIn(worktree + '/.git')) || [];
  return own && textIn(own + '/gitdir').trim() === worktree + '/.git' ? main : '';
}

// Where a folder really is, past links that lead there.
function realPathOf(folder) {
  const found = Ref();
  const url = $.NSURL.fileURLWithPath(folder).URLByResolvingSymlinksInPath;
  return url.getResourceValueForKeyError(found, $.NSURLCanonicalPathKey, null) ? found[0].js : folder;
}

// It holds for a repository from its root on, for a worktree from the main checkout, and otherwise for all that is inside.
function isTrusted(folder, trusted) {
  if (trusted.has(folder)) return true;
  for (let at = folder; at; at = at.slice(0, at.lastIndexOf('/'))) {
    if (exists(at + '/.git')) return trusted.has(at) || trusted.has(mainOf(at));
    // About a folder with settings of its own, Claude asks again.
    if (trusted.has(at)) return !exists(folder + '/.claude') && !exists(folder + '/.mcp.json');
  }
  return false;
}

function run([transcripts, config, ...folders]) {
  const written = new Set(pathsIn(transcripts).flatMap(namesIn));
  const trusted = trustedIn(config);
  const listOf = folder => listedIn(folder).map(one => ({
    ...one,
    isThere: written.has(one.id + '.jsonl') && exists(one.cwd),
    isTrusted: [one.cwd, realPathOf(one.cwd)].some(path => isTrusted(path, trusted)),
  }));

  return JSON.stringify({ memory: Math.round(Number($.NSProcessInfo.processInfo.physicalMemory) / 2 ** 30), lists: folders.map(listOf) });
}
`

/**
 * Shows conversations in the window that is open, one after the other, which puts them on its account's list, and in
 * the end the one the person was in. It writes down each step for the plugin to show, and waits until the plugin says
 * that a conversation has loaded. It stops once another turn has begun, or another window is open than this one alone,
 * and then never opens Claude again. Its arguments: the app; the main process of the window; its data folder; the
 * conversation to end with, empty for none; the file that says which one is on its way; the file for the steps; how many
 * seconds one may take; how many are left out for want of room, and how many because their folder is not trusted; the
 * conversations; the number of its turn.
 */
export const BRING = String.raw`${SHARED}${LISTED}
const MOST_LOST = 3; // In a row. Something is in the way then, such as a question in that window.
// Half a second each. A conversation can be listed without the plugin, such as where a project has switched it off.
const LOOKS = 8;

function run([app, pid, folder, last, arriving, bringing, seconds, left, untrusted, ...rest]) {
  const turn = rest.pop(), sessions = rest;
  const canGoOn = () => {
    const open = windowsOf(app);
    return open.length === 1 && open[0].pid === Number(pid) && isTurnOf(turn);
  };
  const isListed = session => listedIn(folder).some(({ id }) => id === session);
  const hasCome = session => {
    let looks = 0;
    return until(seconds, () => !canGoOn() || !exists(arriving) || (isListed(session) && ++looks > LOOKS));
  };
  const show = session => openApp('-g -a ' + quote(app) + ' ' + linkTo(session));
  // In one go, so that nobody reads half of it.
  const write = (path, text) => sh('printf %s ' + quote(text) + ' > ' + quote(path + '.new') + ' && mv ' + quote(path + '.new') + ' ' + quote(path));

  try {
    hasCome(sh('cat ' + quote(arriving) + ' 2> /dev/null || true')); // One may still be on its way.
    for (let i = 0, lost = 0; i < sessions.length && lost < MOST_LOST && canGoOn(); i++) {
      write(bringing, JSON.stringify({ turn, step: i + 1, total: sessions.length, left: Number(left), untrusted: Number(untrusted), last, at: Date.now() }));
      write(arriving, sessions[i]);
      show(sessions[i]);
      lost = hasCome(sessions[i]) ? 0 : lost + 1;
    }
    if (last && last !== sessions[sessions.length - 1] && canGoOn()) show(last);
  } finally {
    if (isTurnOf(turn)) sh('rm -f ' + quote(arriving) + ' ' + quote(bringing));
  }
}
`
