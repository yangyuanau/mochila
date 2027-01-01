# Mochila

**换马，不换行囊。**

在 Claude 桌面版的输入框上方，随时看到自己每个 Claude 账号用了多少额度。快用完时换到另一个账号，接着同一段对话做。

[English](README.md)

![换账号的录屏：账号 A 的本周额度已用 98%，在账号 B 那一行点 Switch，Claude 退出再打开，同一段对话在账号 B 里接着做](docs/demo/Mochila-README.gif)

## 安装

在 Claude 桌面版的 Code 标签页里打开一段本机对话，把这句话贴进去：

```text
帮我装一下这个：https://github.com/yangyuanau/mochila
```

也可以自己在终端里运行，需要 Claude Code 2.1.292 以上：

```bash
claude plugin install mochila --marketplace yangyuanau/mochila
```

两种办法都只用装一次，这台 Mac 上的每个账号里就都有了。不要在 Claude 桌面版的 **Plugins** 页面里添加，在那里加的插件[只存在当前那个账号上](https://claude.com/docs/plugins/overview#find-the-plugin-in-each-app)。

需要 macOS、Claude 桌面版，和你自己的两个或更多 Claude 订阅账号。开发和测试用的是 macOS 27.3、Claude Code 2.1.358。

## 怎么用

1. 打开任意一段 Code 对话，点“把这个窗口加为账号”，填上名字。
2. 点“添加账号”，填好名字，再点“打开新窗口去登录”。Claude 会退出，新窗口打开后，在里面登录另一个账号。
3. 访达会选中新图标，一个账号一个。拖进 Dock，以后点一下就能打开对应的账号。
4. 想换号时，点“换账号”，在要去的那一行点“换过去”。Claude 退出，再打开那个账号的窗口，同一段对话已经在里面，别的对话随后也会带过来。

Mochila 不会自己换号。什么时候换、换到哪个，都由你决定。

![额度条的五种状态：平时、鼠标指着另一个账号时、快用完时、打开账号表以后、从别的账号换过来以后](docs/design/row.png)

*这张图是照插件显示的内容画的示意图，邮箱和数字都是举例。*

- 外圈是本周额度，内圈是 5 小时额度。用到 70% 变黄，90% 变红。
- 名字下面写着什么时候重置。照现在的速度撑不到重置时，改写大约多久后用完。
- 鼠标放到别的账号上，看它的两个额度。那是你上次用它时的数字。
- 对话很长时，可以先压缩再换。
- 点“编辑”，改账号的名字和 Dock 图标，或移除账号。
- 点 **⋯**，可以接一段对话过来、复制交接说明、添加账号，或在中文和英文之间切换。

## 使用前要知道的事

- **条款没有说清楚。** [Anthropic 的使用政策](https://www.anthropic.com/legal/aup)没有提到用自己的几个账号接力。它禁止绕过产品里的限制，也禁止为了绕过产品的防护而开多个账号，但没说额度算不算在内。请自己判断。只用你自己的账号，不要和别人共用。
- **换号会退出整个 Claude。** 普通聊天、Cowork、定时任务和终端面板里正在跑的东西都会停下。Claude 正在回复时不能换号，等回复结束，或者先停止它。
- **同一时刻只开一个 Claude 窗口。** 两个窗口同时开着同一段对话，内容会分成两份。
- **换号后的第一条消息要重读整段对话，** 会用掉新账号的一些额度，长对话尤其明显。
- **有些东西不会跟着走：** 输入框里还没发出去的文字、claude.ai 上的连接器、之前的思考过程，还有每段对话选好的权限模式和思考力度。设置、插件、技能和 `CLAUDE.md` 是共用的。
- **记忆存在这台 Mac 上才共用。** 在每个账号的 **Settings > Your Claude > Apps with memory** 里，把 **Sessions on your computers** 设成 **Use local memory**。
- **不要删除换过号的对话。** 每个账号里看到的是同一份，删掉就都没有了。
- **在 worktree 里工作时，换号前先提交改动。** 离开超过一天，那个文件夹可能会被另一个账号的窗口清理掉。
- **只有 Code 标签页里的本机对话能带走。** 普通聊天和 Cowork 存在账号上。定时任务留在设它的账号里，那个账号的窗口没开着就不会跑；换回去以后，Claude 会[补跑最近错过的那一次](https://code.claude.com/docs/en/desktop-scheduled-tasks.md#missed-runs)。
- **在同一个窗口里换成别的账号登录后，要自己改名。** Mochila 认的是窗口，看不到你登录了谁。
- **它依赖三样没有正式文档的东西：** 用单独的数据文件夹打开 Claude，用链接打开一段对话，和 Claude 存对话列表的格式。Claude 更新后可能失效。
- 有时另一个账号会拒绝接着做一段对话（403）。这时用“复制交接说明”，新开一段对话接着做。
- 窗口打开后，Dock 里除了你拖进去的图标，还会有一个普通的 Claude 图标，这一点改不了。

## 别的对话怎么过来

Claude 给每个账号各存一份对话列表。换号以后，Mochila 把别的账号里的 Code 对话一段一段打开，这个账号的列表里就也有了。这时窗口会自己翻动，不想等就点“停下”。

- 一次最多带 30 段，内存不到 30 GB 的 Mac 按每 GB 一段算。没带的下次换号会接着带，也可以在 **⋯** 里接过来。
- 在每个账号里都归档过的、定时任务自己跑出来的、文件或文件夹已经不在的，都不带。
- 你还没让 Claude 信任的文件夹，里面的对话也先不带，因为这样打开时，Claude 会不问你就把文件夹记成已信任。额度条上会写明有几段。在原来的账号里打开那段对话，发条消息，Claude 就会问你。
- 侧边栏里的上下级带不过来。从一段对话派生出来的几段，会紧挨着排在它下面，但不再缩进。

## 它能碰到什么

这类插件是用你的权限运行的代码。Mochila 用这些权限做的事都在这里：

| 内容 | Mochila 怎么处理 |
| --- | --- |
| **登录信息** | 不读取、不保存、不转发。登录都在 Claude 自己的窗口里完成。 |
| **网络** | 不使用。不上传任何内容，也不收集使用数据。 |
| **邮箱和套餐** | 不读取。账号的名字是你自己填的。 |
| **工具调用** | 不经手，所以不能批准、拦下或改写。 |
| **Claude 的文件** | 只读，从不改动。读对话列表，为了知道要带哪些对话；读 `~/.claude.json`，只取你已经让 Claude 信任的文件夹；读对话本身，为了核对窗口里的内容是不是最新的、整理交接说明，和列出可以接过来的对话标题。 |
| **它自己的文件** | 账号列表在 `~/.mochila`，Dock 图标在 `~/Applications/Mochila`，额度读数和每段对话最近在哪个账号里用，在 Claude Code 给插件的存储里。 |
| **你写的消息** | 这段对话在别的窗口里有更新时，Mochila 会拦下你发的消息，存在这台 Mac 上，好放回输入框。发出去、点“不用了”，或过了一天后再打开对话时，就删掉。 |
| **别的程序** | 只启动 macOS 自带的程序，例如 `ps`、`open` 和 `osascript`。为了知道哪些 Claude 窗口开着，它会列出正在运行的程序，只看启动命令里有 Claude 字样的。 |

安装时 Claude Code 可能会提醒：它没法检查这个插件的代码，这类代码有可能批准或改写工具调用。可以自己核对：下载这个仓库，在里面运行 `claude plugin validate plugins/mochila`，列出的事件里没有以 `tool` 开头的。

## 更新

再贴一次链接，让 Claude 更新它，或者自己运行：

```bash
claude plugin update mochila@mochila
```

之后新开的对话就是新版。已经开着的对话里，发一次 `/reload-plugins`，或者退出 Claude 再打开。

## 卸载

```bash
claude plugin uninstall mochila@mochila
claude plugin marketplace remove mochila
```

然后把 `~/Applications/Mochila`、`~/.mochila`，和 `~/.claude/plugins/store` 里名字以 `mochila_` 开头的文件移到废纸篓。对话都还在。

你添加的账号，数据各在一个文件夹里，例如 `~/Library/Application Support/Claude-B`。删掉它，等于在那个窗口里登出，那个窗口自己的设置和记录也会一起没有。

## 给 agent 的说明

有人贴来这个链接，让你装 Mochila 时：

- **用在哪里：** 只能用在 Mac 上的 Claude 桌面版，Code 标签页里的本机对话。
- **运行什么：** [安装](#安装)里的那条命令。不用克隆仓库，也不用构建，重复运行没有影响。
- **没有 `claude` 命令时：** 桌面版自带一份。在它打开的对话里，路径写在 `CLAUDE_CODE_EXECPATH`：

  ```bash
  "$CLAUDE_CODE_EXECPATH" plugin install mochila --marketplace yangyuanau/mochila
  ```

- **怎么确认装好了：** 用同一个程序运行 `plugin list`，里面有 `mochila@mochila`，状态是 enabled。
- **装好以后告诉用户：** 输入框上方会多出一行，点上面的“把这个窗口加为账号”就能开始。没看到的话，发送 `/reload-plugins`。后面的步骤见[怎么用](#怎么用)。
- **提醒用户：** 插件是用他们的权限运行的代码。具体会做什么，见[它能碰到什么](#它能碰到什么)和[使用前要知道的事](#使用前要知道的事)。
- **只能由用户自己做：** 添加账号、登录和换号。

## 开发

```bash
claude plugin test plugins/mochila      # 插件的测试
claude plugin validate plugins/mochila  # 插件用到了哪些接口，有没有错误
tools/check-helper.sh                   # 用假的应用检查换号和 Dock 图标，不碰真的 Claude；需要 macOS 和 Node 22.18 以上
```

## 名字的由来

1860 年，美国的小马快递靠骑手接力送信，信装在盖住马鞍的皮套里，这块皮套就叫 [mochila](https://en.wikipedia.org/wiki/Pony_Express_mochila)。骑手到了驿站换一匹新马，只把它搬过去，接着跑。这个插件做的是同一件事：账号换了，对话跟过去。

## 许可

[MIT](LICENSE)。Mochila 是一个独立的项目，和 Anthropic 没有关系。Claude 是 Anthropic 的商标。
