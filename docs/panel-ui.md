# 管理面板界面（Manager Panel UI）

本文说明管理面板的界面实现：文件分工、Tailwind 构建流水线、设计令牌与 macOS 视觉规范、
以及开关、侧栏分组、搜索这三种交互的落地方式。

界面相关的问题（文案从哪来、为什么不改成面板自译）见 [panel-localization.md](./panel-localization.md)。

## 文件分工

| 文件 | 角色 |
| --- | --- |
| `media/panel.html` | 结构与外观都在这里写（标签结构 + Tailwind 工具类） |
| `media/panel.js` | 只负责填值、派发事件与筛选，不建节点（唯一例外：填充许可证下拉） |
| `src/styles/panel.css` | 样式**源文件**：Tailwind 入口 + 设计令牌 + 少量组件类 |
| `media/panel.css` | 样式**构建产物**，由上面的源文件生成，不要手改 |
| `scripts/build-panel-css.mjs` | 构建脚本：`src/styles/panel.css` → `media/panel.css` |
| `src/panel/panel.ts` | Webview 的创建、HTML 渲染与占位符（token）注入 |
| `src/config/schema.ts` | 全部可配置项的声明式描述，以及侧栏分组 `NAV_GROUPS` |
| `scripts/check-panel.mjs` | 校验 HTML 与 schema 一致、占位符齐全、l10n 不漏译 |

约定与项目根目录的 `AGENTS.md` 一致：**外观写在 HTML 里**，JavaScript 不建 DOM 结构。

## Tailwind 构建流水线

样式底座是 Tailwind CSS v4，构建产物直接进版本库：

```bash
pnpm run build:css        # 只构建样式
pnpm run package          # 先构建样式，再打 dist/extension.js（生产）
pnpm run package:dev      # 同上，带 sourcemap
pnpm run watch:bundle     # 先构建样式，再监听打包
```

- 源文件 `src/styles/panel.css` 用 `@import 'tailwindcss' source(none);` 关掉自动扫描，
  再用 `@source '../../media/panel.html';` 显式声明扫描范围。
  Tailwind 的自动扫描不覆盖 `media/`，而打开自动扫描又会让仓库里任何文件的类名串进产物、
  产物大小与内容随仓库漂移——所以这两行都不能删。
- 构建脚本用 Node 跑 Tailwind CLI（`node_modules/@tailwindcss/cli`），
  不用 shell 里的 `tailwindcss` 命令，并在结束后校验产物存在且非空——避免「看起来成功但没有产物」。
- 产物 `media/panel.css` 随扩展打包（`package.json` 的 `files` 白名单含 `media/**`），
  运行时不依赖 Tailwind，也不需要联网。

> **改了 `media/panel.html` 里的类名后，必须重新构建 CSS**，否则新样式不生效。
> CI 与发布都会重新构建，但本地预览时别忘了这一步。

## 设计令牌与主题跟随

令牌写在 `src/styles/panel.css` 的 `@theme inline` 里：

```css
@theme inline {
  --color-app: var(--vscode-editor-background, #f5f5f7);
  --color-fg: var(--vscode-foreground, #1d1d1f);
  --color-accent: var(--vscode-button-background, #007aff);
  --font-sans: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'SF Pro Text', ...);
}
```

- 颜色一律映射到 VS Code 注入的 `--vscode-*` 变量，括号里的值是变量缺失时的兜底（macOS 观感）。
  面板因此始终跟随用户当前主题，深色/浅色/高对比度都不用单独处理。
- `inline` 的含义：工具类里直接写 `var(--vscode-...)`，而不是把当前主题的值算死，
  主题切换时无需重新构建 CSS。
- 想加新的语义色，就在这里加一条 `--color-*`，之后 HTML 里用 `bg-*` / `text-*` / `border-*` 即可。

## macOS 视觉规范的落地

界面按 Apple Human Interface Guidelines 的思路做，落在具体元素上：

- **左侧分组侧栏**：分组标题用 11px 大写字距放大的次要文字；选中项是圆角底色（淡强调色）而不是下划线。
- **分组表单**：每个分组是 inset 圆角卡片，行之间用发丝线分隔，标题与说明在卡片之外。
- **控件字号 13px**，与 macOS 控件内容字号一致；系统字体优先（`--vscode-font-family` → `-apple-system` → `SF Pro Text`）。
- **开关**：见下节。
- **底部吸底操作条**：保存/重置固定在内容区底部，带半透明背景与背景模糊（`backdrop-blur`）。

## 交互

### 开关（Switch）

复选框仍然是原生 `input[type=checkbox][data-key]`，只是用 `.mac-switch` 换了外观：

- `.checked` 语义不变，`media/panel.js` 的 `applyValues()` / `collect()` 逻辑完全不用改，
  存进 `globalState` 的仍然是布尔值。
- 样式在 `src/styles/panel.css` 的 `.mac-switch` 里：`appearance: none` + 伪元素做滑块，
  选中时背景换成 `--color-accent`、滑块平移。
- 焦点环用 `:focus-visible`，键盘操作仍然可用。

### 侧栏分组

分组定义在 `src/config/schema.ts` 的 `NAV_GROUPS`（id / 标题 / 成员分区），
标题走 `vscode.l10n.t()`，因此可以本地化：

```ts
export const NAV_GROUPS: NavGroupDescriptor[] = [
  { id: 'general', title: vscode.l10n.t('General'), sections: ['license', 'svg', 'highlight'] },
  ...
];
```

HTML 里对应 `data-nav-group="general"` 的分组块与它一一对应，
`scripts/check-panel.mjs` 会比对两边的分组与成员是否完全一致，
`{{nav.<id>.title}}` 占位符也由 `panel.ts` 的 `buildTokens()` 注入。

### 搜索

搜索框在侧栏顶部，逻辑在 `media/panel.js` 的 `applySearch()`：

- 按字段标题与提示文字过滤当前分区的行；
- 没有命中的分组与分区整块收起；
- 侧栏同步收敛，只留下还有命中的分区；
- 一个都没命中时显示「没有匹配的设置」；
- 当前分区没有命中时自动跳到第一个命中的分区；
- `Esc` 清空搜索。

搜索文案来自 `{{search.placeholder}}` 与 `{{search.empty}}` 两个占位符，
在 `l10n/bundle.l10n.json` 与 `l10n/bundle.l10n.zh-cn.json` 里各有一份译文。

## 本地化与校验

面板文案一律由扩展侧用 `vscode.l10n.t()` 取好再传给 webview，HTML/JS 里不写死任何语言。
新增文案时：

1. 运行时文案加到 `l10n/bundle.l10n.json`（英文源）与 `l10n/bundle.l10n.zh-cn.json`；
2. 清单层文案加到 `package.nls.json` 与 `package.nls.zh-cn.json`；
3. 占位符命名要符合 `scripts/check-panel.mjs` 的约定，否则校验直接失败。

跑校验：

```bash
node scripts/check-panel.mjs   # 标记一致性 + 占位符 + 双语完整性 + 类名是否进了产物 CSS
pnpm run typecheck             # TypeScript 类型检查
```

`check-panel.mjs` 会把 `media/panel.html` 里用到的每个类名拿去 `media/panel.css` 里找对应规则，
找不到就报错——这是「改了 HTML 忘了重新构建 CSS」最直接的拦网手段。

## 常见改动怎么做

| 想做的事 | 改哪里 |
| --- | --- |
| 加一个配置项 | `src/config/schema.ts` 加字段 → `media/panel.html` 加带 `data-key` 的行 → 跑 `node scripts/check-panel.mjs` |
| 调颜色 / 间距 / 字体 | `src/styles/panel.css` 的 `@theme inline` 或组件类 → `pnpm run build:css` |
| 调某个控件的样式 | 直接改 `media/panel.html` 里那个元素的 Tailwind 工具类 → `pnpm run build:css` |
| 改侧栏分组 | `src/config/schema.ts` 的 `NAV_GROUPS` + `media/panel.html` 的 `data-nav-group` 块 |
| 加文案 | 先加两个 `l10n/bundle.l10n*.json` 条目，再在 HTML 里用 `{{...}}` 占位符 |
| 改搜索规则 | `media/panel.js` 的 `applySearch()` |

改完 HTML 的类名别忘了 `pnpm run build:css`——这是最容易踩的坑。
