# 开发与发布指南

本指南集中记录跨模块的工程约定。具体功能行为请查阅[文档总索引](./README.md)里的对应模块文档。

## 项目结构

VS Code 扩展以 TypeScript 编写，使用 esbuild 打包。主要入口与模块：

| 路径 | 内容 |
| --- | --- |
| `src/extension.ts` | 激活扩展、注册命令、状态栏与同步 key |
| `src/config/` | 配置 schema、存储、导入与导出 |
| `src/panel/panel.ts` | 管理面板 Webview 与状态消息 |
| `src/license/`、`src/svg/`、`src/github/`、`src/highlight/`、`src/json5/` | 功能模块 |
| `src/context7/`、`src/deepwiki/` | MCP 服务器 |
| `src/skills/` | Agent Skills 导入与管理 |
| `media/panel.html`、`panel.js`、`panel.css` | 管理面板静态资源 |
| `docs/` | 按模块组织的功能与工程说明 |
| `scripts/` | 构建、校验与自测脚本 |

## 包管理与常用命令

使用 pnpm，版本记录在 `package.json` 的 `packageManager` 字段。依赖锁文件只有 `pnpm-lock.yaml`，不要生成 `package-lock.json`。

| 命令 | 用途 |
| --- | --- |
| `pnpm install` | 安装依赖 |
| `pnpm run typecheck` | 仅类型检查 |
| `pnpm run compile` | tsc 编译到 `out/`，供单元测试使用 |
| `pnpm run test` | 编译并运行单元测试 |
| `pnpm run build:css` | 构建管理面板 CSS |
| `pnpm run package` | 生产构建，产物为 `dist/extension.js` |
| `pnpm run package:dev` | 带 sourcemap 的开发构建 |
| `pnpm run watch:bundle` | esbuild 监听构建 |
| `pnpm run vsix` | 打包 VSIX |
| `pnpm run vsce:ls` | 查看 VSIX 文件清单 |
| `node scripts/check-panel.mjs` | 校验面板结构、schema、清单与运行时本地化 |

打包固定通过 `node esbuild.js` 调用 esbuild Node API；本机 esbuild CLI 可能静默成功但不生成产物。
面板 CSS 由 `scripts/build-panel-css.mjs` 构建；修改 HTML 类名后运行 `pnpm run build:css`。

## 新功能与管理面板

管理面板是扩展的统一配置中心。每个新功能都必须在面板中有说明和/或配置项；根据功能需要，在 `src/config/schema.ts` 增加分区、字段或操作，并在 `media/panel.html` 同步静态结构。面板按钮通过 `postMessage({ type: "action", action })` 交给 `src/extension.ts` 的 `runAction` 处理。

- 面板三个资源保持独立静态文件：`media/panel.html`、`media/panel.js`、`media/panel.css`。
- HTML 负责页面结构与外观，JS 负责填值、事件和筛选，不动态创建页面结构。许可证选项和技能列表是既有的数据渲染例外。
- 控件用 `data-key` 关联配置；按钮用 `data-action` 派发操作；新增字段需同时更新 schema 与 HTML。
- 分区、分组和侧栏导航由 `src/config/schema.ts` 声明；`node scripts/check-panel.mjs` 校验其与 HTML 是否一致，以及 HTML 所用类名是否存在于构建 CSS。
- Tailwind 源配置在 `src/styles/panel.css`，`media/panel.css` 是构建产物，不手动编辑。保留 `source(none)` 与显式 `@source` 范围，避免扫描范围或产物随仓库漂移。
- 面板样式应遵循现有主题令牌与设计模式；具体结构、交互和 CSS 生成规则见[面板 UI 文档](./panel-ui.md)。
- 面板文案必须由扩展侧 `vscode.l10n.t()` 获取并注入 HTML。具体占位符和两条本地化链路见[面板本地化文档](./panel-localization.md)。

## 配置存储与同步

- 普通用户配置保存在 `context.globalState`，不是 `settings.json`；密钥保存在 VS Code SecretStorage。
- `globalState.setKeysForSync([...])` 是全量替换语义。在激活时一次性声明所有需要同步的 key，不能分多次调用。
- 不持久化认证令牌；按需通过 VS Code Authentication API 获取。
- 面板是配置入口；导入配置成功后刷新依赖设置的功能。备份格式、密钥排除与导入确认规则见[配置备份文档](./config-backup.md)。

## 状态栏与首次使用引导

- 状态栏在 `activate` 时创建并显示，因此 `package.json` 的 `activationEvents` 必须包含 `onStartupFinished`。
- 技能有可更新项时显示 `$(law) $(cloud-download)`，否则显示 `$(law)`。技能导入、更新、移除或更新检测完成后都要刷新徽标状态。
- Walkthrough 声明在 `package.json` 的 `contributes.walkthroughs`。清单文案使用 `%key%` 与根目录的 `package.nls*.json`；引导 Markdown 资源放在 `media/walkthrough/`，并确保打包白名单包含资源。

## 测试与模块文档

- 单元测试使用 Node 内置 `node:test`，测试文件放在被测纯函数模块旁的 `src/**/*.test.ts`；测试不依赖 VS Code 宿主、不访问网络。
- 新增纯函数模块时增加对应测试，并确认 `scripts/run-tests.mjs` 会收集编译后的测试。
- 涉及宿主能力的检查使用现有 `scripts/check-*.mjs` 自测脚本。
- 新增模块时在 `docs/` 下补对应说明，并更新[文档总索引](./README.md)。测试约定详见[单元测试文档](./testing.md)。

## 本地化

扩展使用两条独立的本地化链路，均以英文原文作为 key：

- 清单静态文案（命令标题、分类、扩展描述等）：`package.json` 中使用 `%key%`，译文放 `package.nls.json` 与 `package.nls.zh-cn.json`。
- 运行时文案：使用 `vscode.l10n.t("English text", { args })`，译文放 `l10n/bundle.l10n.json` 与 `l10n/bundle.l10n.zh-cn.json`。

VS Code 不做 locale 回退；非英文环境按精确 locale 文件名加载。新增文案需在两个对应语言文件中同步维护；新增语言文件还需加入 `package.json` 的 `files` 白名单。`node scripts/check-panel.mjs` 会检查当前清单占位符与运行时 key 的译文完整性。

## 打包与发布

- 用 `package.json` 的 `files` 白名单控制 VSIX 内容，不使用 `.vscodeignore`；新增运行时或展示资源时同步加入白名单。
- esbuild 已将运行时依赖打入 `dist/extension.js`，VSIX 无需包含 `node_modules`。所有 vsce 调用必须带 `--no-dependencies`；本地查看文件清单用 `pnpm run vsce:ls`。
- CI 工作流位于 `.github/workflows/ci.yml`；Marketplace 发布工作流位于 `.github/workflows/publish.yml`，使用 OIDC 受信发布，不保存 PAT。
- CI 与发布工作流当前使用 Node 22。发布流程与版本校验以工作流定义为准。

## 代码约定

- `dist/extension.js` 是固定打包入口；`package.json` 的 `main` 指向它。
- `tsconfig.json` 显式声明 Node 与 VS Code 类型。
- 静态贡献文案放在 `package.json` 的 `contributes`，运行期文案使用 `vscode.l10n.t()`。
- 运行期诊断使用 `src/logger.ts` 的 `logInfo`、`logWarn`、`logError`，不要使用 `console.log`。
- `.gitignore` 使用显式放行白名单；新增顶层目录或文件时检查并补充对应放行规则。
- 移植第三方代码时保留上游版权头；第三方依赖的特殊打包处理记录在对应模块文档或源码声明中。
