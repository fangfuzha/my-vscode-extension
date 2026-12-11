# Skill 导入（Skills 模块）

管理面板可以从 git 仓库链接导入 [Agent Skills](https://agentskills.io)，
装到标准个人技能目录，供 Copilot 使用；导入记录随 Settings Sync 同步，
换一台机器只要重新拉取即可。

## 目录结构

```
src/skills/types.ts     数据结构：导入记录、运行时状态、安装标记
src/skills/source.ts    来源链接解析与 SKILL.md frontmatter 解析（纯函数）
src/skills/git.ts       git CLI 封装：ls-remote / clone / fetch
src/skills/install.ts   落盘到 ~/.agents/skills，并写管理标记
src/skills/manager.ts   导入、更新、移除、检查更新的编排
scripts/check-skills.mjs 上面纯函数的自测
```

## 支持的链接

| 写法 | 例子 | 结果 |
| --- | --- | --- |
| 仓库主页 | `https://github.com/owner/repo` | 仓库根目录里的 `SKILL.md` |
| 带 `.git` | `https://github.com/owner/repo.git` | 同上 |
| 子目录 | `https://github.com/owner/repo/tree/main/skills/demo` | 分支 `main`，子目录 `skills/demo` |
| GitLab 子目录 | `https://gitlab.com/owner/repo/-/tree/main/skills/demo` | 分支 `main`，子目录 `skills/demo` |
| SSH | `git@github.com:owner/repo.git` | 仓库根目录；子目录要用面板上的「子目录」填 |

分支名带斜杠（如 `feature/x`）在 URL 里无法与子目录区分，遇到时请在面板的
「分支或标签」里显式填写。

链接解析在 `src/skills/source.ts` 的 `parseSkillSource()`，是纯函数：

```bash
pnpm run compile && node scripts/check-skills.mjs
```

## 安装位置与标记文件

技能装到 `~/.agents/skills/<skill 名>/`。

这是 VS Code 的**默认个人技能目录**：源码里
`src/vs/workbench/contrib/chat/common/promptSyntax/config/promptFileLocations.ts`
的 `DEFAULT_SKILL_SOURCE_FOLDERS` 包含 `~/.agents/skills`（以及
`~/.copilot/skills`、`~/.claude/skills`），编辑器会从所有默认目录收集技能后交给
Copilot，因此不需要再往 `~/.copilot/skills` 镜像一份。

官方文档那张「每个 harness 一个目录」的表只列了各 harness 的**推荐**位置，
并明确说明它没有列出编辑器识别的全部目录。
- 每个目录里额外写一个 `.vscode-skill.json`，记录来源仓库、子目录、分支、
  当前 commit 与 `managedBy`，用来区分「本扩展装的」和「用户自己放的」；
- **更新与移除只对带标记的目录动手**。同名目录如果不是本扩展装的，
  导入会直接失败并提示，不会覆盖用户手写的技能；
- 目录名必须与 `SKILL.md` frontmatter 里的 `name` 一致（规范要求），
  且 `name` 只能是小写字母、数字与连字符，否则 Copilot 会静默不加载——
  导入时会在解析阶段拦下来。

## 同步

导入记录存在 `globalState` 的 `skills.imports` 键里，
该键在 `schema.ts` 的 `SYNC_KEYS` 里显式列出，因此会随 Settings Sync 同步。

同步的是**链接**，不是技能内容：另一台机器拿到同一条记录后，
面板会显示「本机还没安装」，点「立即更新」即可把内容拉下来。
本地克隆放在扩展的 `globalStorageUri/skills/<id>/repo`，不参与同步。

## 更新检查与自动更新

- 检查方式：`git ls-remote` 取远端 commit，与已安装的 commit 比较。
  这对任意 git host 与 SSH 链接都有效，也不消耗 GitHub API 配额。
- 每个技能有独立的「自动跟随更新」开关：
  - 打开：检测到新提交就自动更新；
  - 关闭：只在面板里显示「有新版本」，并弹一次通知，可手动点「立即更新」。
- 触发时机：扩展激活后异步检查一次；面板里点「检查更新」；以及每条记录的自动更新开关。
- 更新用 `git fetch --depth 1` + `git reset --hard FETCH_HEAD`，
  浅克隆下比 `git pull` 稳，不会产生合并冲突。

## 面板里的操作

| 位置 | 行为 |
| --- | --- |
| 仓库链接 / 子目录 / 分支 | 导入表单，值随 Settings Sync 同步，下次打开还在 |
| 导入技能 | 解析链接 → 克隆 → 校验 `SKILL.md` → 安装 → 写入导入记录 |
| 检查更新 | 对所有记录执行一次 `git ls-remote` |
| 单条记录的自动更新开关 | 切换后立即生效 |
| 单条记录的「立即更新」 | 拉取并重新安装该技能 |
| 单条记录的「移除」 | 删除安装目录（仅限带标记的）与本地克隆 |

面板上的技能列表是唯一的动态列表：结构写在 `media/panel.html` 的
`<template id="skill-item-template">` 里，`media/panel.js` 只克隆模板并填值，
不直接拼 HTML。

## 扩展自带的技能

扩展自己提供两个技能，用 `contributes.chatSkills` 贡献点静态贡献：

```json
{
  "contributes": {
    "chatSkills": [
      { "path": "./skills/context7-docs/SKILL.md" },
      { "path": "./skills/deepwiki-repo-docs/SKILL.md" }
    ]
  }
}
```

| 技能 | 作用 |
| --- | --- |
| `context7-docs` | 引导 agent 用 Context7 MCP 查最新的库/框架文档：先 `resolve-library-id` 再 `query-docs`，并要求匹配项目里的实际版本 |
| `deepwiki-repo-docs` | 引导 agent 用 DeepWiki / Devin MCP 摸清陌生仓库：`read_wiki_structure` → `read_wiki_contents` → `ask_wiki_question` |

两个技能目录名与 `SKILL.md` 里的 `name` 必须一致，否则 Copilot 会静默不加载；
`scripts/check-skills.mjs` 会校验这一点，同时校验 `package.json` 的 `files`
里有 `skills/**`（否则技能不会打进 vsix）。

**为什么用贡献点而不是运行时 API**：VS Code 目前没有稳定的运行时注册技能的 API。
`vscode.chat.registerSkillProvider()` 位于 `vscode.proposed.chatPromptFiles.d.ts`，
是提案接口，需要 `enabledApiProposals`，在稳定版 VS Code 上不能启用，
不适合发布到 Marketplace 的扩展。贡献点是稳定通道，代价是内容必须是扩展内的静态文件。

## 命令

| 命令 | 标题 |
| --- | --- |
| `my-vscode-extension.skills.import` | Import a skill from a git repository |
| `my-vscode-extension.skills.checkUpdates` | Check imported skills for updates |
| `my-vscode-extension.skills.importFromRepo` | Import skills from a git repository (multi-select) |

## 批量导入（一个仓库多个 skill）

命令 `my-vscode-extension.skills.importFromRepo`（面板按钮「批量导入」也走同一条链路）：

1. 弹输入框要仓库链接（预填面板里存的 `skills.source`）；
2. 克隆到临时目录扫描（`globalStorageUri/skills/_scan/<id>/repo`，用完即删），
   用 `findSkillFiles` + `parseSkillFrontmatter` + `isValidSkillName` 生成候选列表，
   扫描期间窗口底部有进度条；
3. `showQuickPick(items, { canPickMany: true })` 多选：`label` 是 skill 名，`description` 是仓库内
   子目录（空表示仓库根），`detail` 放 skill 的 description；
4. 导入选中的，汇总通知成功 n 个 / 失败 m 个及原因。

扫描范围与单条导入一致：**最多往下找三层**。候选解析是纯函数
`buildSkillCandidates(foundFiles, cloneDir, readFile)`（`src/skills/source.ts`），
不依赖 vscode，`scripts/check-skills.mjs` 覆盖。

非法项**不进多选列表**（`QuickPickItem` 没有 disabled 属性，放进列表也拦不住），
被跳过的条目连同原因写进输出面板日志。原因有三类：

- `SKILL.md` 没有 `name` 字段；
- `name` 不合法（只允许小写字母、数字、连字符）；
- `name` 与所在目录名不一致（Copilot 会静默不加载）。

记录与同步语义不变：批量导入仍然**一条记录对应一个 skill**，逐条建导入记录存进
`skills.imports`，随 Settings Sync 同步的是链接；安装复用同一套落盘与
`.vscode-skill.json` 标记规则——只更新/移除带标记的目录，不碰用户手写的同名技能。
批量导入的记录没有自己的克隆目录，「立即更新」时会先补一次克隆再照常 fetch。

## 故障排查

| 现象 | 排查方向 |
| --- | --- |
| 提示找不到 `SKILL.md` | 链接没指向技能目录；用「子目录」补上，或换成带 `tree/<branch>/<path>` 的链接 |
| 提示 skill 名不合法 | `name` 只能用小写字母、数字与连字符，且要与目录名一致 |
| 克隆失败 | SSH 链接需要本机可用的 SSH 密钥；https 链接需要能访问该主机 |
| Copilot 里看不到技能 | 确认技能装在 `~/.agents/skills/<名字>/` 且目录里有 SKILL.md；`name` 必须与目录名一致，否则会被静默忽略 |
| 提示连不上远端 | `git ls-remote` 失败，通常是网络或凭据问题，看输出面板的日志 |
