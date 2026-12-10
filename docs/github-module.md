# 在 GitHub 打开模块

在浏览器里打开当前文件（或选区）在 Git 托管站点上的对应位置，带行号定位。

对应源码：`src/github/`，三条命令：

| 命令 | 作用 |
| --- | --- |
| `my-vscode-extension.github.openInGitHub` | 在浏览器里打开 |
| `my-vscode-extension.github.copyLink` | 复制链接到剪贴板 |
| `my-vscode-extension.github.openPullRequest` | 打开新建拉取请求页面 |

面板分区：**在 GitHub 打开**（`openInGitHub`）。

## 与上游扩展的关系

能力对齐 [ziyasal/vscode-open-in-github](https://github.com/bugthesystem/vscode-open-in-github)：
同样的 6 种 provider（GitHub / GitLab / Gitea / Bitbucket / VisualStudio.com / 自定义）、
同样的 3 条命令、同样的快捷键与右键菜单、同样的一组 provider 配置项。

但**不转发它的命令**，仍然自己实现，原因是它有三个坑：

1. **命令不返回 URL**，只有副作用（开浏览器 / 写剪贴板）。想在面板里显示链接、
   或把链接填进别处，就拿不到结果。
2. **传 `fsPath` 会被忽略**。它的判断顺序是「有活动编辑器就用编辑器 → 否则看
   `args.fsPath`」，所以在资源管理器里右键 A 文件、编辑器停在 B 文件时会打开 B。
   本扩展改成**右键的文件优先**。
3. **它的 remote 解析靠 `find-parent-dir` 找 `.git` 目录**，worktree 与 submodule
   会出问题。本扩展走 `git rev-parse --show-toplevel`。

另外上游有一处**实际行为与文档不符**：它把 `git rev-parse HEAD` 得到的 SHA 当作
「分支名」传给了所有 provider，所以 `useCommitSHAInURL` 这个选项对 GitHub 是无效的，
两种取值下链接都锚定到 SHA。本扩展按上游的**实际行为**实现（链接锚定到提交 SHA），
但把配置项拆成语义明确的开关。

## 实现分层

| 文件 | 职责 | 是否纯函数 |
| --- | --- | --- |
| `remote.ts` | 解析 remote URL、构造仓库根地址与文件路径 | 是，可单测 |
| `providers.ts` | 各 provider 的 URL 形态 | 是，可单测 |
| `args.ts` | 解析命令参数里的目标文件路径 | 是，可单测 |
| `options.ts` | 从 globalState 读 provider 配置 | 否 |
| `git.ts` | 读仓库根目录、分支、HEAD、remote、文件状态 | 否，走 git 命令行 |
| `index.ts` | 命令注册、菜单、提示文案、打开链接 | 否 |

`remote.ts` + `providers.ts` 的自测脚本是 `scripts/check-github.mjs`，跑在
`pnpm run compile` 的产物上（CI 里对应 `compile` + `check-github` 两步）。

## provider 的 URL 形态

| provider | 文件链接 | 行号 | 仓库根链接 | PR 链接 |
| --- | --- | --- | --- | --- |
| GitHub | `/blob/<sha><path>` | `#L12` / `#L12-L20` | `/tree/<sha>` | `/pull/new/<branch>` |
| GitLab | `/blob/<sha><path>` | `#L12` | `/tree/<sha>` | 不支持 |
| Gitea | `/src/branch/<sha><path>` | `#L12` | `/src/branch/<sha>` | 不支持 |
| Bitbucket | `/src/<sha><path>` | `#<file>-12` | `/src/<sha>` | `/pull-requests/new?...` |
| VisualStudio.com | `?version=GB<sha>&path=&line=` | 同上 | `?version=GB<sha>` | 不支持 |
| 自定义 | `<root>/<blobPath>/<sha><path>` | `<linePrefix><行号>` | `<root>/tree/<sha>` | 不支持 |

Gitea 勾选「使用 commit 路径」后 `/src/branch/<sha>` 变成 `/src/commit/<sha>`。

## provider 怎么选

按 remote 的域名判断，顺序与上游一致：

1. 域名精确匹配：`github.com`（可配）、`gitlab.com`、`gitea.io`（可配）、
   `bitbucket.org`、`visualstudio.com`。
   完整域名和去掉子域名的主域名都算匹配，
   所以 `test-account.visualstudio.com` 也会落到 VisualStudio.com。
2. 面板里强制指定了 provider 类型时按子串匹配，
   自建 `gitlab.mycompany.com` 配 `gitlab` 即可。
3. 都不匹配就报「未知的 Git 服务商」。

## 配置项

面板「在 GitHub 打开」分区：

| Key | 含义 |
| --- | --- |
| `github.providerType` | 强制指定服务商，默认自动识别 |
| `github.providerProtocol` | https / http，默认 https |
| `github.gitHubDomain` | 自建 GitHub 域名，默认 `github.com` |
| `github.giteaDomain` | 自建 Gitea 域名，默认 `gitea.io` |
| `github.requireSelectionForLines` | 只有编辑器里有选区时才带行号 |
| `github.useCommitShaInUrl` | Gitea 用 `commit/<sha>` 而不是 `branch/<sha>` |
| `github.alwaysOpenInDefaultBranch` | 自定义站点始终指向默认分支 |
| `github.customProviderPath` | 自定义站点根路径 |
| `github.customBlobPath` | 自定义站点里仓库与文件之间的路径片段，默认 `+` |
| `github.customLinePrefix` | 自定义站点的行号前缀，默认 `#` |
| `github.defaultPullRequestBranch` | PR 的目标分支，默认 `integration` |

## 目标文件是怎么定的

命令可能从四个入口触发，传进来的参数形态并不一致：

| 入口 | 参数 | 取到的目标 |
| --- | --- | --- |
| 资源管理器右键 | `vscode.Uri` | 右键的那个文件 |
| 编辑器右键 | `vscode.Uri` | 右键的那个文件 |
| 命令面板 / 快捷键 | 无 | 当前编辑器里的文件 |

`args.ts` 里的 `fsPathFromArgs` 负责把这几种形态统一成文件路径：
Uri 取 `fsPath`；Uri 数组（资源管理器多选）取第一个 `file` 协议的；
`{ fsPath }` 直接取。只接受 `file` 协议——`untitled`、`git` 等协议没有磁盘路径，
拼不出仓库链接。

**没有参数时的兜底**：`vscode.window.activeTextEditor` → 最近一次活动的文本编辑器
→ 任意可见的编辑器。

第二级兜底是必要的：**Markdown Preview 是一个 webview**，获得焦点时
`activeTextEditor` 会变成 `undefined`。扩展用 `onDidChangeActiveTextEditor`
记住最近一次活动的文本编辑器，预览对应的源文件就是它。

行号只在目标文件正是某个编辑器时才附加，所以右键别的文件不会带上无关文件的行号。

## 链接是怎么算出来的

1. 用 `git rev-parse --show-toplevel` 从当前文件向上找仓库根目录。
2. 取当前分支：`git rev-parse --abbrev-ref HEAD`。
3. 取 remote 地址，优先级：当前分支配置的 remote → `origin` → remote 列表里的第一个。
4. 解析 remote URL。支持的写法：

   | 写法 | 解析结果 |
   | --- | --- |
   | `git@github.com:owner/repo.git` | github.com / owner / repo |
   | `ssh://git@github.com/owner/repo.git` | 同上 |
   | `ssh://git@github.com:22/owner/repo.git` | 同上，另带端口 22 |
   | `https://github.com/owner/repo.git` | 同上 |
   | `https://token@github.com/owner/repo.git` | 同上 |
   | `git@ghe.example.com:org/team/repo.git` | ghe.example.com / org/team / repo |

   自建 GitHub Enterprise 的 owner 允许多段。
5. 生成 URL（GitHub 为例）：

   ```text
   https://{host}/{owner}/{repo}/blob/{sha}/{相对路径}#L10-L20
   ```

   `sha` 是当前 HEAD 的提交。路径里的空白编码成 `%20`，其余字符原样保留。
   右键的是目录时不带文件路径，生成仓库根的 `tree` 链接。
6. 行号：取编辑器选区的首尾行（1 基）。单行是 `#L10`，多行是 `#L10-L20`。
   目标文件不是当前编辑器时不带行号（右键别的文件不会带上无关文件的行号）。

## 未提交改动的处理

用 `git status --porcelain` 判断文件状态：

- `clean`：直接打开；
- `modified` / `untracked`：打开后弹一条警告，提示链接指向最后一次提交，
  本地改动在网页上不可见。

不会因为有本地改动就拒绝打开——大多数时候用户就是想看已提交的内容。

## 菜单入口

| 位置 | 条件 |
| --- | --- |
| 命令面板 | 无条件（三条命令都在） |
| 编辑器右键菜单 | `resourceScheme == file`（仅「在 GitHub 打开」） |
| 资源管理器右键菜单 | `resourceScheme == file`（三条命令都在） |

快捷键与上游一致：`Ctrl+L G` 打开、`Ctrl+L C` 复制、`Ctrl+L P` 打开 PR 页面。

没有放进编辑器标题栏：那里已经有 SVG 优化按钮，再加一个会显得拥挤。

## 错误提示

| 情况 | 提示 |
| --- | --- |
| 没有活动编辑器 | 没有活动的编辑器或未选中文件 |
| 文件不在 git 仓库里 | 当前文件不在 Git 仓库中 |
| 仓库没配 remote | 该仓库没有配置 Git remote |
| remote URL 解析不了 | 无法解析 Git remote 地址：{0} |
| 仓库还没有提交 | 该仓库还没有任何提交 |
| 域名认不出来 | 未知的 Git 服务商。unknown Provider |
| 该 provider 不支持 PR | provider 自己的提示文案 |

## 日志

走 `src/logger.ts` 的 `logInfo` / `logError`，在「My Extension」输出通道里能看到
生成的完整 URL、仓库名、分支和文件状态。
