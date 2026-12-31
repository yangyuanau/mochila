#!/bin/bash
# Runs the real helper from hooks/helper.ts and real Dock entries from hooks/entry.ts against hidden stand-in apps, each
# in a folder of its own that is also its home. They only ask windows of the app they are given to quit, so the real
# Claude is left alone, and so is a move that is under way.
# Takes about three quarters of a minute. Needs macOS and Node 22.18 or newer.
set -uo pipefail +B # macOS's own bash would take the braces of a script apart.
unset LANG LC_ALL LC_CTYPE # As for a program that the Dock starts.
cd "$(dirname "$0")/../plugins/mochila" || exit 1

HOOKS=$PWD/hooks
script() { # Prints a script from hooks/, given as an expression.
  NODE_NO_WARNINGS=1 node --input-type=module -e "
    import { registerHooks } from 'node:module';
    registerHooks({ resolve: (name, from, next) => next(/^\.\/\w+$/.test(name) ? name + '.ts' : name, from) });
    const [helper, entry, { WORDS }] = await Promise.all(['helper', 'entry', 'words'].map(name => import('file://$HOOKS/' + name + '.ts')));
    process.stdout.write($1);"
}
START=$(script helper.START) && HELPER=$(script 'helper.helperIn(WORDS.zh)') && LIST=$(script helper.LIST) || exit 1
LISTS=$(script helper.LISTS) && BRING=$(script helper.BRING) || exit 1
BUILD=$(script entry.BUILD) && DRAW=$(script entry.DRAW) || exit 1

T=$(cd "$(mktemp -d)" && pwd -P)
trap 'pkill -f "$T/"; rm -rf "$T"' EXIT

# The stand-in writes down each link it gets, what the plugin could read by then ("seen"), and what it was given of the
# environment of whoever opened it. After as many links as "needed" says, it does what the plugin does when a
# conversation has loaded: it removes "arriving". Not for the conversation that "lost" names.
# Windows whose arguments hold the text in "stubborn" refuse to quit; "quits" has a line for each time one was asked to.
cat > "$T/stand-in.applescript" <<'APPLESCRIPT'
on sh(theCommand)
	set here to do shell script "dirname " & quoted form of POSIX path of (path to me)
	return do shell script "cd " & quoted form of here & "; " & theCommand
end sh
on open location theLink
	sh("echo " & quoted form of theLink & " >> links; cat .mochila/moved bringing >> seen; echo >> seen; env | grep ^OF_THE_OTHER_ACCOUNT= >> inherited; [ $(wc -l < links) -lt $(cat needed) ] || tail -n 1 links | grep -qx \".*=$(cat lost)\" || rm -f arriving")
end open location
on quit
	if sh("echo >> quits; [ ! -e stubborn ] || ! LC_ALL=en_US.UTF-8 ps -o args= -p $PPID | grep -qF -- \"$(cat stubborn)\" || echo yes") is "yes" then return
	continue quit
end quit
on reopen
	sh("echo >> reopened")
end reopen
APPLESCRIPT
/usr/bin/osacompile -s -o "$T/Claude.app" "$T/stand-in.applescript" 2> "$T/errors" || { cat "$T/errors"; exit 1; }
mv "$T/Claude.app/Contents/MacOS/applet" "$T/Claude.app/Contents/MacOS/Claude"
/usr/libexec/PlistBuddy -c 'Set :CFBundleExecutable Claude' -c 'Add :LSUIElement bool true' "$T/Claude.app/Contents/Info.plist"
codesign --force --sign - "$T/Claude.app" 2> /dev/null

stand_in() { mkdir "$T/应用 $1" && cd "$T/应用 $1" && cp -R ../Claude.app . && echo 1 > needed; }
open_window() { /usr/bin/open -n -a "$PWD/Claude.app" --args "--user-data-dir=$1"; }
windows() { /bin/sh -c "$LIST" | grep -E "^ *[0-9]+ +[0-9]+ $PWD/Claude.app/Contents/MacOS/Claude"; }
has() { [ "$(windows | wc -l)" -eq "$1" ]; }
shows() { has 1 && windows | grep -qF -- "--user-data-dir=$1"; }
helper_is_there() { pgrep -f "^/usr/bin/osascript .*$PWD/Claude.app " > /dev/null; }
helper_is_done() { ! pgrep -f "$PWD/Claude.app " > /dev/null; }
entry_is_done() { ! pgrep -f "$PWD/入口/" > /dev/null; }
sent() { [ "$(cat links 2> /dev/null | wc -l)" -eq "$1" ]; }
eventually() { for _ in $(seq 1 100); do "$@" && return; sleep 0.2; done; return 1; }
# A script whose dialogs are written to "said" instead, and answered with what "answer" holds, else with the last button.
# What "meanwhile" says happens before the answer.
silent() {
  printf '%s\nfunction say(text, buttons) { return sh("cd %s; echo " + quote(text) + " >> said; [ ! -e meanwhile ] || /bin/sh meanwhile; cat answer 2> /dev/null || echo " + quote(buttons[buttons.length - 1])) }' "$1" "'$PWD'"
}
relay() { HOME=$PWD /bin/bash -c "$START"$'\n'"${AFTER-}" mochila "$(silent "$HELPER")" "$PWD/Claude.app" "$1" 'the other account' "$2" "${MOVED-}" "$PWD/arriving" "${3-15}" "${4-15}"; }
# Brings conversations to the window that is open, on b. The first argument is the one to end with.
bring() {
  local last=$1; shift
  HOME=$PWD /bin/bash -c "$START" mochila "$BRING" "$PWD/Claude.app" "$(windows | awk '{ print $1 }')" "$PWD/b" "$last" "$PWD/arriving" "$PWD/bringing" "${EACH-15}" 7 2 "$@"
}
came() { [ "$(sed 's/.*=//' links | xargs)" = "$1" ]; }
entry() { silent "$(script "entry.entryScript({ app: '$PWD/Claude.app', folder: '$1', title: 'the other account', texts: WORDS.${2-zh}.dialogs })")"; }
click() { HOME=$PWD /usr/bin/osascript -l JavaScript -e "$(entry "$1")"; }
build() { /bin/bash -c "$BUILD" entry "$1" "$2" mochila.b "made of $3" B "$3" "$DRAW" "$(entry "$PWD/b")" > /dev/null; }

the_list_leaves_out_what_other_programs_were_started_with() {
  /bin/sh -c 'sleep 3; : a-password' & sleep 0.3
  /bin/sh -c "$LIST" > list; grep -qE "^ *$! +[0-9]+ *$" list && ! grep -q a-password list
}
both_windows_quit_and_one_opens_with_the_conversation() {
  open_window "$PWD/a" && open_window "$PWD/b" && eventually has 2 && MOVED="it's {}" relay "$PWD/Claude 工作" sid
  sleep 1; eventually helper_is_done && shows "$PWD/Claude 工作" && [ "$(cat links)" = 'claude://resume?session=sid' ] && [ ! -e arriving ] && [ "$(cat seen)" = "it's {}" ]
}
it_carries_on_when_the_group_that_started_it_is_killed() {
  open_window "$PWD/a" && eventually has 1 || return
  set -m; AFTER='sleep 60' relay "$PWD/b" sid & eventually helper_is_there && kill -- "-$!"
  eventually helper_is_done && shows "$PWD/b" && [ -e links ]
}
the_window_inherits_nothing_from_the_account_it_was_opened_from() {
  open_window "$PWD/a" && eventually has 1 && OF_THE_OTHER_ACCOUNT=token relay "$PWD/b" sid
  sleep 1; eventually helper_is_done && shows "$PWD/b" && [ -e links ] && [ ! -s inherited ]
}
a_window_that_macos_does_not_know_yet_is_asked_to_quit_later() {
  local main="$PWD/Claude.app/Contents/MacOS/Claude"
  (exec -a "$main" /bin/bash -c 'sleep 5; exec "$1" "--user-data-dir=$2"' - "$main" "$PWD/a") &
  eventually has 1 && relay "$PWD/b" sid
  sleep 1; eventually helper_is_done && shows "$PWD/b" && [ -e links ]
}
nothing_opens_while_a_window_refuses_to_quit() {
  touch stubborn; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" sid 2
  sleep 1; eventually helper_is_done && shows "$PWD/a" && [ ! -e links ] && [ ! -e arriving ] && [ ! -e said ] && [ "$(wc -l < quits)" -eq 1 ]
}
# A window asks something before it quits, and gets its answer only when the helper no longer waits for it.
quit_late() {
  touch stubborn; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" sid 2 || return
  eventually test -s quits; sleep 8; [ ! -e said ] && shows "$PWD/a" && rm stubborn
}
late() { kill "$(windows | awk '{ print $1 }')" && sleep 1 && eventually helper_is_done; }
when_the_window_quits_late_it_asks_whether_to_go_on() {
  quit_late && late && shows "$PWD/b" && [ "$(cat links)" = 'claude://resume?session=sid' ] && [ "$(cat said)" = 'Claude 已经退出了。现在打开“the other account”的窗口吗？' ]
}
when_the_window_quits_late_the_person_can_leave_it_at_that() {
  echo 先不换 > answer; quit_late && late && has 0 && [ -e said ] && [ ! -e links ]
}
# Without an app and without waiting: the helper finds one window at its first looks, this many times, and then none.
whenever_the_window_quits_it_is_never_said_that_it_has_not() {
  local looks jobs=()
  for looks in 1 2 3 4 5 6 7 8; do
    (mkdir $looks && cd $looks && HELPER+="
      let looks = $looks;
      function windowsOf() { return looks-- > 0 ? [{ pid: 99999999, folder: '' }] : []; }
      delay = () => {};" && relay "$PWD/b" sid 1 1 && eventually helper_is_done && grep -q '^没能打开' said && ! grep -q '没有完全退出' said) &
    jobs+=($!)
  done
  for job in "${jobs[@]}"; do wait "$job" || return; done
}
another_try_takes_over_from_the_one_before() {
  quit_late && relay "$PWD/b" sid; sleep 1; eventually helper_is_done && shows "$PWD/b" && [ "$(wc -l < links)" -eq 1 ] && [ ! -e said ]
}
# Two moves at once, from two conversations or a Dock entry: the second is pressed this many seconds after the first.
overlap() {
  open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" one 15 5; sleep "$1"; relay "$PWD/c" two 15 5
  sleep 1; eventually helper_is_done && shows "$PWD/c" && [ "$(tail -n 1 links)" = 'claude://resume?session=two' ] && [ ! -e said ]
}
of_two_moves_at_the_same_time_the_later_one_counts() { overlap 0; }
of_two_moves_a_second_apart_the_later_one_counts() { overlap 1; }
of_two_moves_two_seconds_apart_the_later_one_counts() { overlap 2; }
of_two_moves_three_seconds_apart_the_later_one_counts() { overlap 3; }
when_a_window_quits_for_both_moves_only_the_later_one_opens() {
  touch stubborn; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" one 30 5; eventually test -s quits; rm stubborn
  relay "$PWD/c" two 30 5; sleep 1; eventually helper_is_done && shows "$PWD/c" && [ "$(cat links)" = 'claude://resume?session=two' ]
}
# What another move opens is none of the earlier helper's business.
once_another_move_has_begun_its_window_is_not_asked_to_quit() {
  echo "$PWD/a" > stubborn; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" sid 4 && eventually test -s quits || return
  echo another > .mochila/turn; open_window "$PWD/c"; eventually helper_is_done; sleep 1; has 2
}
once_another_move_has_begun_nothing_more_is_said_of_a_lost_link() {
  echo 9 > needed; relay "$PWD/b" sid 15 4 && eventually sent 2 || return
  echo another > .mochila/turn; eventually helper_is_done && [ ! -e said ]
}
an_answer_that_comes_after_another_move_has_begun_does_nothing() {
  echo 9 > needed; echo 'echo another > .mochila/turn' > meanwhile
  relay "$PWD/b" sid 15 1 && eventually test -e said && eventually helper_is_done && eventually sent 2 && sleep 1 && sent 2
}
without_a_conversation_only_the_window_opens() {
  open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" ''
  sleep 1; eventually helper_is_done && eventually shows "$PWD/b" && [ ! -e links ] && [ ! -e arriving ] && [ ! -e .mochila/moved ]
}
a_link_that_was_lost_is_sent_again_to_the_same_window() {
  echo 2 > needed; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" sid 15 5
  sleep 1; eventually helper_is_done && shows "$PWD/b" && [ "$(wc -l < links)" -eq 2 ] && [ ! -e arriving ]
}

when_only_some_windows_quit_it_says_so() {
  open_window "$PWD/a" && open_window "$PWD/b" && eventually has 2 && echo "$PWD/a" > stubborn && echo 先不换 > answer && relay "$PWD/b" sid 3
  sleep 1; eventually helper_is_done && shows "$PWD/a" && [ "$(grep -c '^Claude 没有完全退出' said)" -eq 1 ] && [ ! -e links ]
}
it_tries_again_when_the_person_wants_it_to() {
  open_window "$PWD/a" && open_window "$PWD/b" && eventually has 2 && echo "$PWD/a" > stubborn && relay "$PWD/b" sid 3
  eventually test -e said && rm stubborn; eventually helper_is_done && shows "$PWD/b" && [ "$(wc -l < links)" -eq 1 ]
}
a_link_that_never_arrives_can_be_given_up() {
  echo 9 > needed; echo 算了 > answer; open_window "$PWD/a" && eventually has 1 && relay "$PWD/b" sid 15 2
  sleep 1; eventually helper_is_done && shows "$PWD/b" && eventually sent 2 && grep -q '^“the other account”的窗口已经打开，但' said && [ ! -e arriving ]
}
when_the_app_is_gone_it_says_so() {
  rm -r Claude.app; relay "$PWD/b" ''
  sleep 1; eventually helper_is_done && grep -q '^没能打开“the other account”的窗口' said
}
an_entry_opens_its_account_and_leaves_word_for_the_plugin() {
  click "$PWD/b" && eventually shows "$PWD/b" && [ ! -e said ] && [ "$(cat .mochila/moved)" = "{\"to\":\"$PWD/b\",\"last\":\"\"}" ]
}

they_come_one_by_one_and_in_the_end_the_one_from_before_is_shown() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=60 bring last one two three || return
  eventually came 'one two' && sleep 2 && came 'one two' && [ "$(cat arriving)" = two ] || return
  grep -qF '"step":2,"total":3,"left":7,"untrusted":2,"last":"last"' bringing && grep -qF "\"turn\":\"$(cat .mochila/turn)\"" bringing || return
  rm arriving; eventually helper_is_done && eventually came 'one two three last' && [ ! -e arriving ] && [ ! -e bringing ]
}
the_one_from_before_is_not_shown_twice_when_it_comes_last() {
  open_window "$PWD/b" && eventually has 1 && bring two one two
  sleep 1; eventually helper_is_done && sleep 1 && came 'one two'
}
one_that_never_loads_is_skipped() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=1 bring last one two three
  sleep 1; eventually helper_is_done && eventually came 'one two three last' && [ ! -e arriving ] && [ ! -e bringing ]
}
when_three_in_a_row_do_not_load_it_gives_up() {
  open_window "$PWD/b" && eventually has 1 && echo 99 > needed && EACH=1 bring last one two three four five
  sleep 1; eventually helper_is_done && eventually came 'one two three last' && [ ! -e arriving ] && [ ! -e bringing ]
}
# In a folder that Claude does not trust yet a conversation gets on the list, but the plugin never loads. Each has a few
# seconds even so, since one that does load shows how to stop.
those_that_are_listed_without_loading_hold_nobody_up() {
  mkdir -p b/claude-code-sessions/x/y; local one
  for one in one two three four; do echo '{"cliSessionId":"'$one'","cwd":"/work","lastActivityAt":1}' > b/claude-code-sessions/x/y/local_$one.json; done
  open_window "$PWD/b" && eventually has 1 && echo 99 > needed && EACH=60 bring last one two three four && eventually came 'one two' || return
  eventually came 'one two three four last' && eventually helper_is_done && [ "$SECONDS" -ge 16 ] && [ ! -e arriving ] && [ ! -e bringing ]
}
once_another_move_has_begun_no_more_are_brought() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=60 bring last one two three && eventually came 'one two' || return
  echo another > .mochila/turn; eventually helper_is_done && sleep 1 && came 'one two' && [ -e arriving ]
}
# Stopping is a turn of its own, with nothing to bring but the conversation from before.
when_it_is_stopped_the_one_from_before_is_shown_after_the_one_on_its_way() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=60 bring last one two three && eventually came 'one two' || return
  EACH=60 bring last; sleep 2; came 'one two' && rm arriving; eventually helper_is_done && eventually came 'one two last' && [ ! -e bringing ]
}
claude_is_not_opened_again_once_it_has_quit() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=60 bring last one two three && eventually came 'one two' || return
  kill "$(windows | awk '{ print $1 }')"; eventually helper_is_done && sleep 1 && has 0 && came 'one two' && [ ! -e arriving ] && [ ! -e bringing ]
}
a_window_that_was_opened_anew_is_left_alone() {
  open_window "$PWD/b" && eventually has 1 && echo two > lost && EACH=60 bring last one two three && eventually came 'one two' || return
  kill "$(windows | awk '{ print $1 }')"; eventually has 0; open_window "$PWD/b"; eventually helper_is_done && sleep 1 && has 1 && came 'one two'
}
with_a_second_window_open_nothing_is_brought() {
  open_window "$PWD/b" && eventually has 1 && local mine && mine=$(windows | awk '{ print $1 }') && open_window "$PWD/a" && eventually has 2 || return
  windows() { echo "$mine"; }; bring last one; sleep 1; eventually helper_is_done && sleep 1 && [ ! -e links ] && [ ! -e bringing ]
}
the_lists_of_the_accounts_are_read() {
  local one="账号 一/claude-code-sessions/x/y" two="账号 二/claude-code-sessions/z/y"
  mkdir -p work projects/-a projects/-b "$one" "$two/local_4.json" && touch projects/-a/first.jsonl projects/-a/archived.jsonl projects/-a/no-folder.jsonl projects/-b/second.jsonl "$one/.DS_Store" "$one/../archived.idx" || return
  row() { printf '{"cliSessionId":"%s","cwd":"%s","lastActivityAt":%s,"isArchived":%s,"title":"it'"'"'s 标题","more":{"cwd":"/no","cliSessionId":"no"}}' "$@"; }
  row first "$PWD/work" 5 false > "$one/local_1.json"; row archived "$PWD/work" 6 true > "$one/local_2.json"
  row no-folder "$PWD/gone" 7 false > "$one/local_3.json"; row no-file "$PWD/work" 8 false > "$one/local_4.json"
  echo '{"cliSessionId":' > "$one/local_5.json"; echo '{"cwd":"/never/begun"}' > "$one/local_6.json"; row 'a b' "$PWD/work" 9 false > "$one/local_7.json"
  row other "$PWD/work" 9 false > "$one/deleted.json"; row second "$PWD/work" 10 false > "$two/local_1.json"
  # What a scheduled task did by itself, one in which somebody went on, and one that was started from another.
  more() { printf '{"sessionId":"%s","cliSessionId":"%s","cwd":"%s","lastActivityAt":%s,"isArchived":false,%s}' "$@"; }
  touch projects/-a/alarm.jsonl projects/-a/talk.jsonl projects/-a/above.jsonl projects/-a/below.jsonl
  more local_a alarm "$PWD/work" 11 '"scheduledTaskId":"every-day","completedTurns":1' > "$one/local_8.json"
  more local_b talk "$PWD/work" 12 '"scheduledTaskId":"every-day","completedTurns":2' > "$one/local_9.json"
  more local_c below "$PWD/work" 13 '"spawnedFrom":{"sessionId":"local_d","title":"x"}' > "$one/local_10.json"
  more local_d above "$PWD/work" 14 '"spawnedFrom":{"sessionId":"local_gone"}' > "$one/local_11.json"
  echo '{"oauthAccount":{},"projects":{"'"$PWD"'/work":{"hasTrustDialogAccepted":true}}}' > claude.json
  /usr/bin/osascript -l JavaScript -e "$LISTS" "$PWD/projects" "$PWD/claude.json" "$PWD/账号 一" "$PWD/账号 二" "$PWD/nowhere" > lists || return
  node -e '
    const { memory, lists } = JSON.parse(require("fs").readFileSync("lists", "utf8")), work = process.cwd() + "/work", gone = process.cwd() + "/gone";
    const row = (id, cwd, at, isArchived, isThere, over) => ({ id, cwd, at, isArchived, isRun: false, turns: 0, parent: "", isThere, isTrusted: cwd === work, ...over });
    lists.forEach(list => list.sort((a, b) => a.at - b.at));
    require("assert").deepStrictEqual(lists, [
      [row("first", work, 5, false, true), row("archived", work, 6, true, true), row("no-folder", gone, 7, false, false), row("no-file", work, 8, false, false),
        row("alarm", work, 11, false, true, { isRun: true, turns: 1 }), row("talk", work, 12, false, true, { isRun: true, turns: 2 }),
        row("below", work, 13, false, true, { parent: "above" }), row("above", work, 14, false, true)],
      [row("second", work, 10, false, true)],
      [],
    ]);
    process.exit(memory === Math.round(require("os").totalmem() / 2 ** 30) ? 0 : 1);'
}

an_entry_whose_window_is_open_only_shows_it() {
  open_window "$PWD/b" && eventually has 1 && click "$PWD/b" && eventually test -e reopened && shows "$PWD/b" && [ ! -e quits ] && [ ! -e said ]
}
an_entry_asks_before_another_account_quits() {
  mkdir .mochila; echo "[{ \"id\": \"a\", \"name\": \"小王\", \"folder\": \"~/a\" }]" > .mochila/accounts.json
  open_window "$PWD/a" && eventually has 1 && echo 先不换 > answer && click "$PWD/b" && shows "$PWD/a" && [ ! -e quits ] || return
  [ "$(cat said)" = '要退出 小王，换到 the other account 吗？正在进行的对话会停下。' ] && rm answer && click "$PWD/b" && eventually shows "$PWD/b"
}
an_entry_says_so_itself_when_nothing_quits() { # And speaks English when the person does.
  touch stubborn; echo Switch > answer; open_window "$PWD/a" && eventually has 1 && HOME=$PWD /usr/bin/osascript -l JavaScript -e "$(entry "$PWD/b" en | sed 's/secondsToQuit: 60/secondsToQuit: 2/')"
  shows "$PWD/a" && grep -q '^Quit the Claude that is open and switch to the other account?' said && grep -q '^Claude did not quit completely' said
}
an_entry_is_an_app_that_can_be_made_anew() {
  build "$PWD/入口/旧 名字.app" '' '#F97316' && codesign --verify "入口/旧 名字.app" && [ ! -e "入口/旧 名字.app/Contents/Resources/Assets.car" ] || return
  local inode; inode=$(stat -f %i "入口/旧 名字.app"); cp "入口/旧 名字.app/Contents/Resources/applet.icns" old.icns
  build "$PWD/入口/新名字.app" "$PWD/入口/旧 名字.app" '#10B981' && codesign --verify "入口/新名字.app" && [ "$(ls 入口)" = 新名字.app ] || return
  [ "$(stat -f %i "入口/新名字.app")" = "$inode" ] && ! cmp -s old.icns "入口/新名字.app/Contents/Resources/applet.icns" || return
  # The colour space of web colours, so that the icon has the very colour that was picked.
  sips -g profile "入口/新名字.app/Contents/Resources/applet.icns" | grep -q sRGB || return
  grep -q '<string>mochila.b</string>' "入口/新名字.app/Contents/Info.plist" && grep -q '<string>made of #10B981</string>' "入口/新名字.app/Contents/Info.plist" || return
  ! build "$PWD/入口/新名字.app" '' '#F97316' 2> /dev/null && [ "$(ls 入口/新名字.app)" = Contents ] || return
  # Hidden from the Dock, for the sake of whoever runs this.
  plutil -insert LSUIElement -bool true "入口/新名字.app/Contents/Info.plist" && codesign --force --sign - "入口/新名字.app" 2> /dev/null
  HOME=$PWD /usr/bin/open "$PWD/入口/新名字.app" && eventually shows "$PWD/b" && eventually entry_is_done && [ ! -e said ] || return
  build "$PWD/入口/再改名.app" "$PWD/入口/新名字.app" '#A855F7' && codesign --verify "入口/再改名.app"
}

# Claude notes it for the root of a repository, for a worktree at that of the main checkout, and otherwise for all that is
# inside. It asks again about a folder with settings of its own.
only_folders_the_person_trusts_count_as_trusted() {
  mkdir -p set-up/.claude plain/sub plain/own/.claude plain/server plain/clone/.git repo/.git/worktrees/a repo/sub strange/.git/worktrees/b tree/a tree/b tree/forged unsaid said-no one/claude-code-sessions/x/y projects/-a || return
  touch plain/server/.mcp.json; ln -s "$PWD/plain" link
  echo "gitdir: $PWD/repo/.git/worktrees/a" | tee tree/a/.git > tree/forged/.git; echo "$PWD/tree/a/.git" > repo/.git/worktrees/a/gitdir
  echo "gitdir: $PWD/strange/.git/worktrees/b" > tree/b/.git; echo "$PWD/tree/b/.git" > strange/.git/worktrees/b/gitdir
  local at n=0
  for at in set-up plain plain/sub plain/own plain/server plain/clone link repo repo/sub tree/a tree/b tree/forged strange unsaid said-no; do
    n=$((n + 1)); touch "projects/-a/c$n.jsonl"; echo '{"sessionId":"local_'$n'","cliSessionId":"c'$n'","cwd":"'"$PWD/$at"'","lastActivityAt":'$n'}' > one/claude-code-sessions/x/y/local_$n.json
  done
  printf '{"projects":{"%s":{"hasTrustDialogAccepted":true},"%s":{"hasTrustDialogAccepted":true},"%s":{"hasTrustDialogAccepted":true},"%s":{"hasTrustDialogAccepted":false},"%s":{}}}' "$PWD/set-up" "$PWD/plain" "$PWD/repo" "$PWD/said-no" "$PWD/unsaid" > claude.json
  trusted() { /usr/bin/osascript -l JavaScript -e "$LISTS" "$PWD/projects" "$1" "$PWD/one" | node -pe 'JSON.parse(require("fs").readFileSync(0, "utf8")).lists[0].filter(one => one.isTrusted).map(one => one.cwd.slice(process.cwd().length + 1)).sort().join(" ")'; }
  [ "$(trusted "$PWD/claude.json")" = 'link plain plain/sub repo repo/sub set-up tree/a' ] && [ "$(trusted "$PWD/nowhere.json")" = '' ]
}

# With names of checks as arguments, only those run.
MOST=16 # At a time. Many more slow each other down so much that it tells nothing about the helper.
CHECKS=${*:-$(declare -F | awk '{print $3}' | grep _ | grep -vE '^(stand_in|open_window|helper_is_there|helper_is_done|entry_is_done|quit_late)$')}
for check in $CHECKS; do
  while [ "$(jobs -r | wc -l)" -ge $MOST ]; do sleep 0.2; done
  (SECONDS=0; stand_in "$check" && "$check" && echo "$SECONDS" > "$T/$check") 2> /dev/null &
done
wait

failed=0
for check in $CHECKS; do
  if [ -e "$T/$check" ]; then echo "ok      ${check//_/ } ($(cat "$T/$check") s)"; continue; fi
  echo "FAILED  ${check//_/ }"; failed=$((failed + 1))
  (cd "$T/应用 $check" && grep -H '' links said quits */said 2> /dev/null | sed 's/^/          /') # What had happened by then.
done
[ "$failed" -eq 0 ] && echo "$(wc -w <<< "$CHECKS" | tr -d ' ') checks passed"
exit "$failed"
