# AGENTS.md

VS Code 扩展项目（TypeScript + esbuild + pnpm）。

## 包管理

- 用 **pnpm**（已全局安装，版本写进 `packageManager` 字段）
- 安装：`pnpm install`；脚本：`pnpm run <script>`
- 锁文件只有 `pnpm-lock.yaml`，不要生成 `package-lock.json`

## 命令

- `pnpm run typecheck` — 仅类型检查
- `pnpm run package` — 生产构建，产物 `dist/extension.js`（走 `node esbuild.js`，**不要**直接用 esbuild CLI）
- `pnpm run package:dev` — 开发构建（带 sourcemap）
- `pnpm run watch:bundle` — esbuild 监听模式
- `pnpm run vsix` — 打出 `.vsix` 安装包
- `pnpm run compile` — tsc 编译到 `out/`（可用来跑纯函数的 Node 自测）
- `node scripts/check-panel.mjs` — 校验面板 HTML 与 schema 是否一致，
  同时校验 `package.json` 的 `%key%` 占位符在两个 `package.nls` 文件里都有译文，
  以及代码里 `vscode.l10n.t()` 用到的每个 key 在两个 `l10n/bundle.l10n*.json` 里都有条目

## 目录结构

```
src/extension.ts            activate：注册命令 + 状态栏项 + 声明同步 key
src/config/
  schema.ts                 所有可配置项的声明式描述（分区 / 字段 / 操作）
  store.ts                  globalState 存储 + setKeysForSync
  backup.ts                 配置导出 / 导入命令（面板 Backup 分区与命令面板共用）
  backup-core.ts            导出包构造与导入校验（纯函数，可单测）
src/license/
  api.ts                    GitHub Licenses API + GitHub 登录会话取令牌
  commands.ts               选择/多选/默认许可证三个命令
  git.ts                    从 git 推断作者与首次提交年份
  templates.ts              占位符替换（纯函数，可单测）
  types.ts                  License / LicenseItem 类型
  writer.ts                 目标目录、文件名与写文件
src/context7/mcp.ts         Context7 MCP 服务器定义 + 认证 + 密钥校验
src/deepwiki/mcp.ts         DeepWiki MCP 服务器定义 + 认证
src/panel/panel.ts          管理面板（WebviewPanel 单例）
src/svg/
  index.ts                  SVG 模块入口：注册悬停 / 行号槽 / 编辑器操作
  hover.ts                  悬停预览
  gutter.ts                 行号槽图标
  extract.ts                在源码里定位并提取 SVG / symbol / use
  transform.ts              JSX / Blade / 模板表达式的编解码（第三方移植）
  optimize.ts               SVGO 调用与回写
  svgoPlugins.ts            按配置拼装 SVGO 插件（纯函数）
  options.ts                读取 SVG 设置并构造预览选项
  types.ts / consts.ts      公共类型与常量
src/types/svgo.d.ts         svgo 是纯 ESM，Node16 解析下需要等价类型声明
media/panel.html, panel.js, panel.css   管理面板的静态模板、脚本与样式
docs/                       按模块拆分的说明文档（SVG / MCP / 许可证）
scripts/check-panel.mjs     面板 HTML 与 schema 的一致性校验
third_party/                第三方源码的本地参考副本（不参与打包）
```

## 新增功能的做法

- 管理面板是**整个扩展的配置中心**，不只服务某一个功能：
  在 `src/config/schema.ts` 里加一个 section（字段 + 操作按钮）即可，
  存储、Settings Sync 会自动跟上
- 面板按钮通过 `postMessage({ type: "action", action })` 派发，
  由 `src/extension.ts` 的 `runAction` 映射到具体命令
- 面板文案一律在扩展侧用 `vscode.l10n.t()` 取好再传给 webview，
  HTML/JS 里不写死任何语言
- **不要改成「面板自己查翻译表」**：VS Code 的 locale 在会话内固定，面板侧查表不会带来任何
  运行期收益，却要付出第二份翻译源、放宽 CSP、重写校验的代价。
  完整取舍见 `docs/panel-localization.md`

## 面板（HTML 优先）

- 面板的三个资源都是独立静态文件：`media/panel.html`、`media/panel.js`、`media/panel.css`
- **外观写在 `media/panel.html` 里**（像普通网页那样写标签结构），
  JS 只负责填值与事件，**不建节点**
  - 文本用占位符：`{{section.<id>.title}}`、`{{field.<key>.label}}`、`{{field.<key>.hint}}`、
    `{{option.<key>.<index>}}`、`{{action.<id>.label}}`、`{{group.<section>.<group>.title}}`、`{{button.save.label}}`
  - 资源类占位符：`cspSource`、`title`、`styleUri`、`scriptUri`
  - 控件用 `data-key="<globalState key>"` 标记，脚本据此填值/取值
  - 按钮用 `data-action="<action>"` 标记，脚本据此派发 `postMessage({ type: "action", action })`
  - 互斥按钮（GitHub 登录/登出）用 `data-auth-show="signedIn|signedOut"` 标记，
    脚本按登录态只改 `hidden` 属性，两个按钮始终都写在 HTML 里
  - 新增占位符时同步更新 `panel.ts` 的 `buildTokens()` 映射
- HTML 与 schema 必须同步：新增字段要同时加 `src/config/schema.ts` 条目与 HTML 里的 `data-key`，
  `node scripts/check-panel.mjs` 会校验两者一致（CI 也会跑）
- 分区可以用 `groups` 给字段分组（小标题），字段用 `group: '<id>'` 归属；
  校验脚本会检查分组归属与 `{{group.<section>.<group>.title}}` 占位符
- `media/panel.js` 里只有两处会动 DOM：填充许可证下拉（数据来自 API），
  以及克隆 `<template id="skill-item-template">` 渲染技能列表；
  其余一律不动 DOM 结构
- **样式底座是 Tailwind CSS v4**：源文件 `src/styles/panel.css`，产物 `media/panel.css`
  - `media/panel.css` 是**构建产物**，不要手改；改完 HTML 里的类名必须跑 `pnpm run build:css`
  - 构建脚本 `scripts/build-panel-css.mjs` 用 Node 跑 Tailwind CLI，并校验产物存在
  - 源文件用 `@import 'tailwindcss' source(none)` 关掉自动扫描 + `@source '../../media/panel.html'` 显式指定范围，
    两行都不能删：自动扫描不覆盖 `media/`，打开它又会让产物随仓库漂移
  - 产物进版本库并随扩展打包（`files` 含 `media/**`），运行时不依赖 Tailwind、不联网
- 面板外观遵循 Apple HIG：左侧分组侧栏 + 搜索、分组表单卡片、macOS 开关、底部吸底操作条；
  复选框仍是原生 `input[type=checkbox][data-key]`，只换外观，`panel.js` 的取值逻辑不变
- 设计令牌在 `src/styles/panel.css` 的 `@theme inline`：颜色映射 `--vscode-*` 变量，
  面板始终跟随用户主题；`inline` 保证工具类里直接写 `var()`
- 侧栏分组由 `src/config/schema.ts` 的 `NAV_GROUPS` 定义（id / 标题 / 成员分区），
  校验脚本会比对 HTML 的 `data-nav-group` 与它是否一致，
  并检查 HTML 里的每个类名在产物 CSS 里都有规则（防止忘了重新构建 CSS）

## 配置存储与同步

- 所有用户配置存在 `context.globalState`（**不是** settings.json）
- `context.globalState.setKeysForSync([...])` 是**全量替换**语义：
  必须在 activate 里一次性列出全部 key，多一次调用会覆盖上一次的声明
- 只有 `globalState` 有 `setKeysForSync`；`workspaceState` 没有
- 令牌**不入存储**：每次现取 `authentication.getSession("github", [], {createIfNone})`，
  绝不写进 globalState / settings / secrets

## 状态栏

- 状态栏项在 `activate` 里创建并 `show()`，因此 `activationEvents` 必须包含
  `onStartupFinished`，否则扩展不会在启动时激活，图标不出现
- 徽标随技能更新状态变化：已导入技能里有可更新项时显示 `$(law) $(cloud-download)`，
  否则只显示 `$(law)`。刷新时机：`skillsModule.refresh()` / `checkForUpdates()` 之后，
  以及技能导入 / 更新 / 移除之后（`onSkillAction` 与 `runAction` 的相关分支末尾统一调
  `updateStatus()`），不要让徽标状态卡死

## 首次使用引导（walkthrough）

- 引导声明在 `package.json` 的 `contributes.walkthroughs`，四步：打开管理面板 →
  登录 GitHub → 从仓库导入技能 → 跑一次 DeepWiki 连接自检
- 标题 / 描述 / 步骤文案全部走清单层 `%key%` + 两个 `package.nls*.json`，
  markdown 资源放 `media/walkthrough/`（已进 `files` 白名单）
- 步骤完成事件用 `completionEvents`，命令步用 `onCommand:<command id>`；
  登录 GitHub 一步没有对应命令，靠用户在面板里点，不设完成事件

## 配置备份（导出 / 导入）

- 命令 `my-vscode-extension.config.export` / `config.import`，由 `src/config/backup.ts` 注册，
  面板 Backup 分区的两个按钮与命令面板共用同一对命令
- 导出：只写 `ALL_FIELDS` 里的非密钥字段（`storage: 'secret'` 的字段不进导出包），
  落盘为 JSON（版本号 + 导出时间 + settings）
- 导入：先校验 JSON 与结构，再过滤出可导入字段，弹窗确认覆盖数量后才写 `store.update`；
  未知键与密钥类键只提示、不写入
- 导入成功后要刷新依赖这些设置的功能（MCP、SVG 等），命令内部自行处理

## 单元测试

- `pnpm run test` = `pnpm run compile` + `node scripts/run-tests.mjs`，CI 在 Compile 后跑
- 测试文件放 `src/**/*.test.ts`，只测纯函数（模板替换、端点解析、链接解析等），
  不碰网络、不依赖 vscode 宿主；需要宿主能力的走 `scripts/check-*.mjs` 自测脚本
- 新增纯函数模块时同步补一个 `*.test.ts`，并在 `scripts/run-tests.mjs` 里登记

## GitHub API 与限流

- 列表 `GET https://api.github.com/licenses`，正文 `GET /licenses/{key}`
- 匿名 60 次/小时/IP；用 VS Code 内置 GitHub 登录会话后 5000 次/小时
- 命中限流时抛 `RateLimitError`（带 reset 时间），命令侧提示「登录 GitHub」并重试一次
- 响应头 `x-ratelimit-remaining` 为 0、缺失、或状态 429 时判定为限流
  （实测 GitHub 的 403 有时完全不带限流响应头）

## Skill 导入

- 模块在 `src/skills/`：`source.ts`（链接与 frontmatter 解析，纯函数）、
  `git.ts`（git CLI）、`install.ts`（落盘与标记文件）、`manager.ts`（编排）
- 支持的链接：仓库主页、`tree/<branch>/<path>` 子目录、GitLab 的 `/-/tree/`、SSH `git@host:owner/repo.git`
- 装到 `~/.agents/skills/<name>/`；目录里写 `.vscode-skill.json` 标记，
  **只更新/移除带标记的目录**，不碰用户自己放的同名技能
- 导入记录存在 `globalState` 的 `skills.imports`，该键在 `SYNC_KEYS` 里显式列出，
  所以同步的是**链接**，内容由每台机器自己拉
- 更新检测用 `git ls-remote` 比对 commit（任意 host、SSH 都行，不消耗 API 配额）
- SKILL.md 的 `name` 必须合法且与目录名一致，否则 Copilot 会静默不加载，导入时要拦下来
- 纯函数改动后跑 `pnpm run compile && node scripts/check-skills.mjs`
- 扩展自带两个技能（`skills/<name>/SKILL.md`），用 `contributes.chatSkills` 贡献点静态贡献：
  - VS Code **没有**稳定的运行时注册技能 API，`vscode.chat.registerSkillProvider()` 是提案接口
    （`vscode.proposed.chatPromptFiles`），稳定版不能启用，不适合发布
  - 目录名必须与 SKILL.md 的 `name` 一致；`package.json` 的 `files` 必须含 `skills/**`

## MCP 服务器（Context7 / DeepWiki）

- 两个 MCP 服务器定义在 `src/context7/mcp.ts` 与 `src/deepwiki/mcp.ts`，
  端点解析的纯函数放在 `src/deepwiki/connection.ts`（不依赖 vscode，可单测）
- DeepWiki 端点：
  - 公开 `https://mcp.deepwiki.com/mcp`（无需认证，只能读公开仓库）
  - Devin `https://mcp.devin.ai/mcp`（需要 `Authorization: Bearer <key>`，
    企业级密钥与个人访问令牌还要 `X-Org-Id: <org id>`；
    组织作用域的 service user key 会自动解析组织，不需要该头）
- **Devin 模式下没有 API key 就回退到公开端点**，不要发残缺请求；
  面板底部状态行要显示当前实际生效的端点与原因
- 状态由扩展侧算好再传给 webview，**请求头绝不进 webview**（里面有 API key）
- 端点选择逻辑改动后跑 `pnpm run compile && node scripts/check-deepwiki.mjs`

## 打包内容控制

- **所有 vsce 调用必须带 `--no-dependencies`**（`pnpm run vsix`、`pnpm run vsce:ls` 已带）
  - 原因：vsce 的依赖探测会执行 `npm list --production --parseable --depth=99999`，
    这个深层遍历会把**嵌套包自己的 devDependencies**（如 svgo 的 eslint / playwright / vitest）
    报成 missing，把根项目的 devDependencies 报成 invalid，命令直接以 ELSPROBLEMS 失败。
    pnpm 与 npm 扁平布局下都复现，与 npm 版本、布局都无关。
  - 本项目也不需要它：运行时依赖已被 esbuild 打进 `dist/extension.js`（只 external `vscode`），
    扩展不需要随包携带 node_modules
  - 本地要列打包内容时用 `pnpm run vsce:ls`，不要手敲 `vsce ls`

- 用 `package.json` 的 `files` 字段做**白名单**，不使用 `.vscodeignore`
  （vsce 要求二者互斥；同时存在会直接报错）
- `files` 只列运行时必需文件与商店展示文件：`dist/**`、`media/**`、
  `l10n/bundle.l10n*.json`、`package.nls.json`、`package.nls.zh-cn.json`、`README.md`、`LICENSE`
- `package.json` 与 `README.md` 会被 vsce 强制包含；`LICENSE` 必须列进 `files`，否则不会被打进 vsix
- 新增要发布的资源（如 `CHANGELOG.md`）时，同步加进 `files`，否则不会出现

## 国际化（两条独立链路）

- **清单层**（displayName/description、命令标题、分类、配置项描述、视图名）：
  在 `package.json` 里写 `%key%` 占位符，译文放扩展根目录的
  `package.nls.json`（英文源）+ `package.nls.<locale>.json`
- **运行时**（代码里弹出的提示、错误等）：
  用 `vscode.l10n.t("English text", { args })`，源文件 `l10n/bundle.l10n.json`，
  译文 `l10n/bundle.l10n.<locale>.json`；目录由 `package.json` 的 `"l10n": "./l10n"` 指定
- 两条链路的源文件都放英文原文作为 key；新增语言时只加 `<locale>` 文件，不改源文件
- 自用扩展不引入 XLF 母版与翻译工具链：直接手改 JSON，需要新语言就复制对应文件改名
- VS Code **没有 locale 回退链**：非英文时只加载 `bundle.l10n.<精确 locale>.json` 一个文件，
  文件名必须和用户的 VS Code 显示语言精确对上；
  英文时 VS Code 根本不读 `bundle.l10n.json`，它只是给翻译工具链当 key 清单
- 新增语言文件后**必须**同步加进 `files`，否则不会打进 vsix
- 改文案时**同步改 key**：`vscode.l10n.t()` 的英文原文就是 key，
  换了句子就必须在两个 bundle 文件里同时删旧 key、加新 key；
  漏译不会报错，只会在中文环境下回落显示英文（`check-panel.mjs` 会拦）

## 发布与 CI

- `.github/workflows/ci.yml`（工作流名 CI）：PR / main 分支校验（typecheck → 面板标记一致性 → JSON5 grammar 自测 → bundle → `vsce ls --tree` 检查打包文件清单）
- `.github/workflows/publish.yml`（工作流名 Publish）：推送 `v*` 标签或手动触发，发布到 Visual Studio Marketplace
  - 认证用 **OIDC 受信发布**（`vsce publish --oidc`），不存 PAT；需要 `permissions: id-token: write`
  - 标签触发时会校验 tag 版本与 `package.json` 的 version 一致
  - 手动触发可勾选 `dry-run` 只打包不发布
- 真实发布前需在 Marketplace 后台为 publisher + 仓库 + 工作流文件（`publish.yml`）配置受信发布策略
- 工作流里的 action 一律用 **Node 24 运行**的版本：
  `actions/checkout@v7`、`actions/setup-node@v7`、`actions/upload-artifact@v7`、`pnpm/action-setup@v6`；
  旧版本（v4 一线）会持续报 Node 20 弃用警告

## 约定

- 打包入口固定为 `dist/extension.js`，manifest 的 `main` 指向它
- `tsconfig.json` 显式声明 `"types": ["node", "vscode"]`，否则 Node 内置模块类型解析不到
- 占位符替换用**声明式 token 匹配**（`templates.ts` 的 token 列表），不要按 license key 写 switch 分支
- 静态文案放 `package.json` 的 `contributes`，运行时文案用 `vscode.l10n.t()`
- 本机 esbuild CLI 会静默失败（exit 0 但无产物），必须走 Node API 脚本
- SVG 的图像预览交给 VS Code 内置的 Image Preview，扩展不再自建预览视图；
  SVG 文件的相关能力做成编辑器操作（编辑器标题栏图标 + 命令）
- 移植第三方代码必须保留上游的原始版权头
- `svgo` 是纯 ESM 包：入口必须用 `svgo/browser`（自包含浏览器构建），
  入口用 `svgo` 会把 csso / css-tree 拖进来，其 `createRequire(import.meta.url)` 在 CommonJS 产物里
  会因 `import.meta.url` 为 undefined 而在加载期抛错；类型层面用 `src/types/svgo.d.ts` 声明
- 新增功能模块时，同步在 `docs/` 下补一篇按模块组织的说明文档
- 运行期诊断信息统一写进输出面板（`src/logger.ts` 的 `logInfo` / `logWarn` / `logError`），
  不要用 `console.log`
- `.gitignore` 采用**显式放行**（白名单）策略：根目录下的一切先忽略，
  只逐条放行需要入库的目录与文件。新增顶层目录或文件时，
  必须补一条 `!/` 放行规则，否则不会被提交
