# Mochila

**Fresh horse, same mailbag.**

See how much of each of your own Claude accounts is used, right above the prompt in Claude Desktop. When one runs low, switch to another and go on in the same conversation.

[简体中文](README.zh-CN.md)

![A recording of a switch: Account A has used 98% of its week. A click on Switch next to Account B makes Claude quit and open again, and the same conversation goes on in Account B](docs/demo/Mochila-README.gif)

## Install

Paste this into a local conversation in the Code tab of Claude Desktop:

```text
Install this for me: https://github.com/yangyuanau/mochila
```

Or run the command yourself in a terminal, with Claude Code 2.1.292 or later:

```bash
claude plugin install mochila --marketplace yangyuanau/mochila
```

Either way you install it once and have it in all your accounts on this Mac. Do not add it on the **Plugins** page of Claude Desktop: what you add there is [saved to one account](https://claude.com/docs/plugins/overview#find-the-plugin-in-each-app).

You need macOS, Claude Desktop, and two or more Claude subscriptions of your own. Mochila was built and tested with macOS 27.3 and Claude Code 2.1.358.

## Use

1. Open any conversation in the Code tab, click **Add this window as an account**, and give it a name.
2. Click **Add account**, give it a name, then click **Open a new window to sign in**. Claude quits. Sign in to your other account in the window that opens.
3. Finder shows a new icon for each account. Drag them into the Dock, and from then on one click opens that account.
4. To switch, click **Switch account**, then **Switch** next to the account you want. Claude quits and opens again in that account, with the same conversation. Your other conversations follow.

Mochila never switches by itself. You decide when, and to which account.

![The row in five states: most of the time, with the pointer on another account, close to a limit, with the table of accounts open, and just after a switch](docs/design/row-en.png)

*This picture is a drawing of what the plugin shows. The addresses and figures are examples.*

- The outer ring is the week, the inner one the five hours. Yellow starts at 70% used, red at 90%.
- Below the name stands when the limit resets or, if it will not last that long at your pace, roughly when it runs out.
- Point at another account to see both its limits. They are as of the last time you used it.
- A long conversation can be compacted before you switch.
- **Edit** changes the name and the Dock icon of an account, or removes it.
- **⋯** brings a conversation over, copies a handoff note, adds an account, or changes the language: English or Chinese.

## Before you use it

- **The terms leave this open.** Anthropic's [usage policy](https://www.anthropic.com/legal/aup) does not mention relaying work between your own accounts. It does forbid bypassing restrictions built into its products, and creating several accounts to get around its guardrails, without saying whether usage limits count. That is for you to judge. Use only accounts of your own, and never share one.
- **Switching quits all of Claude.** Chats, Cowork, scheduled tasks and the terminal panel stop too. While Claude is replying you cannot switch: wait for the reply to end, or stop it.
- **Keep one Claude window open at a time.** Two windows that show the same conversation would split it in two.
- **The first message after a switch reads the whole conversation again.** That uses some of the new account's limit, most of all in a long one.
- **Some things stay behind:** text you have typed but not sent, connectors from claude.ai, earlier thinking, and the permission mode and effort you chose for each conversation. Settings, plugins, skills and `CLAUDE.md` are shared.
- **Memory is shared only if it is saved on this Mac.** In each account, open **Settings > Your Claude > Apps with memory** and set **Sessions on your computers** to **Use local memory**.
- **Do not delete a conversation after a switch.** Every account shows the same one, so it would be gone from all of them.
- **Commit your changes before you switch while working in a worktree.** After more than a day away, the window of another account may clean that folder up.
- **Only local conversations in the Code tab move.** Chats and Cowork are stored in the account. Scheduled tasks belong to the account you set them up in, and run only while its window is open. When you return, Claude [makes up for the latest run it missed](https://code.claude.com/docs/en/desktop-scheduled-tasks.md#missed-runs).
- **If you sign in to a different account in the same window, rename the account yourself.** Mochila knows the window, not who is signed in to it.
- **It relies on three things that are not officially documented:** a separate data folder for each window, links that open a conversation, and the format of Claude's lists of conversations. An update of Claude may break them.
- Now and then another account refuses to go on with a conversation (403). **Copy handoff note** then lets you go on in a new one.
- Besides the icons you dragged into the Dock, an ordinary Claude icon shows up there while a window is open. That cannot be changed.

## How your other conversations follow

Claude keeps a separate list of conversations for each account. After a switch, Mochila opens the Code conversations of your other accounts one after the other, so that this account lists them too. The window changes by itself while that lasts, and **Stop** ends it.

- At most 30 are opened at a time, or one per GB of memory on a Mac with less than 30 GB. The rest follow with the next switch, or when you ask for them under **⋯**.
- Conversations stay where they are if they are archived in every account that has them, if a scheduled task did them by itself, or if their files or folder are gone.
- So do conversations in folders you have not told Claude to trust. Opened this way, Claude would trust the folder without asking you. The row says how many there are. Send a message in one of them, in the account it comes from, and Claude asks.
- The nesting in the sidebar cannot come along. Conversations started from another one end up right below it, without the indent.

## What it can reach

A plugin like this is code that runs with your permissions. This is what Mochila does with them:

| What | What Mochila does with it |
| --- | --- |
| **Sign-in data** | Never read, saved or passed on. You sign in in Claude's own window. |
| **Network** | Not used. Nothing is uploaded, and no usage data is collected. |
| **Email and plan** | Not read. You type the names of your accounts yourself. |
| **Tool calls** | No hook on them, so it cannot approve, block or change one. |
| **Files of Claude** | Only read, never changed. The lists of conversations, to know which ones to bring. `~/.claude.json`, for nothing but the folders you have told Claude to trust. The conversations themselves, to see whether a window is up to date, to write a handoff note, and to show the titles of those you can bring over. |
| **Its own files** | `~/.mochila` for the list of accounts, `~/Applications/Mochila` for the Dock icons, and the storage that Claude Code gives a plugin for the usage figures and for which account each conversation was last used in. |
| **Your messages** | When a conversation has gone on in another window, Mochila holds your message back and keeps it on this Mac, so that it can go back into the prompt box. It is deleted once you send or discard it, or when you open a conversation after more than a day. |
| **Other programs** | It starts only programs that come with macOS, such as `ps`, `open` and `osascript`. To see which Claude windows are open it lists what is running, and reads the command line only of what mentions Claude. |

When you install it, Claude Code may warn that it could not check the code, and that such code may approve or rewrite tool calls. You can check for yourself: in a copy of this repository, run `claude plugin validate plugins/mochila`. None of the events it lists starts with `tool`.

## Update

Paste the link again and ask for an update, or run this yourself:

```bash
claude plugin update mochila@mochila
```

New conversations then use the new version. In one that is already open, send `/reload-plugins`, or quit Claude and open it again.

## Uninstall

```bash
claude plugin uninstall mochila@mochila
claude plugin marketplace remove mochila
```

Then move `~/Applications/Mochila`, `~/.mochila`, and the files in `~/.claude/plugins/store` whose names start with `mochila_` to the Trash. Your conversations stay.

Each account you added has a data folder of its own, such as `~/Library/Application Support/Claude-B`. Deleting it signs you out in that window, and its settings and records go with it.

## Notes for agents

For an agent that is asked to install Mochila from this link:

- **Where it works:** only in Claude Desktop on a Mac, in local conversations of the Code tab.
- **What to run:** the command under [Install](#install). There is nothing to clone or build, and running it again does no harm.
- **If there is no `claude` command:** Claude Desktop comes with its own copy. In a conversation it started, the path is in `CLAUDE_CODE_EXECPATH`:

  ```bash
  "$CLAUDE_CODE_EXECPATH" plugin install mochila --marketplace yangyuanau/mochila
  ```

- **How to check:** `plugin list`, run with the same program, shows `mochila@mochila` as enabled.
- **What to tell the person then:** a row appears above the prompt, and **Add this window as an account** is where they start. If they do not see it, they send `/reload-plugins`. The rest is under [Use](#use).
- **What to point out:** a plugin is code that runs with the person's permissions. [What it can reach](#what-it-can-reach) and [Before you use it](#before-you-use-it) say what that means here.
- **What only the person does:** adding accounts, signing in, and switching.

## Development

```bash
claude plugin test plugins/mochila      # the plugin's tests
claude plugin validate plugins/mochila  # what it hooks and calls, and any mistakes
tools/check-helper.sh                   # switching and Dock icons, with a stand-in for Claude; needs macOS and Node 22.18 or later
```

## The name

In 1860 the riders of the Pony Express carried the mail in a [mochila](https://en.wikipedia.org/wiki/Pony_Express_mochila), a leather cover that fitted over the saddle. At each station they changed horses, and moved nothing but the mochila. Here the account changes, and the conversation goes with you.

## License

[MIT](LICENSE). Mochila is an independent project, not affiliated with Anthropic. Claude is a trademark of Anthropic.
