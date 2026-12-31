# AGENTS.md

VS Code 扩展项目（TypeScript + esbuild + pnpm）。执行具体开发任务前，先阅读对应模块文档。

## 核心约束

- 使用 pnpm；锁文件仅保留 `pnpm-lock.yaml`。
- 每个新增功能都必须在管理面板中提供说明和/或配置项，让用户能理解用途并进行必要的控制。
- 新增功能同步更新对应的 `docs/` 模块文档。
- 管理面板文案由扩展侧使用 `vscode.l10n.t()` 获取；不要在 HTML/JS 中硬编码文案或自行查翻译表。
- 遵循现有模块、类型、错误处理与日志约定；运行期诊断写入 `My Extension` 输出通道，不用 `console.log`。
- 不手改构建产物；不要覆盖与任务无关的工作区改动。

## 文档索引

- [开发与发布指南](docs/development-guide.md)：项目结构、常用命令、配置存储、打包、国际化与发布约定。
- [文档总索引](docs/README.md)：模块文档、测试、管理面板与通用工程说明。
- 面板：[界面实现](docs/panel-ui.md)、[本地化](docs/panel-localization.md)。
- 功能模块：[SVG](docs/svg-module.md)、[许可证](docs/license-module.md)、[GitHub](docs/github-module.md)、[系统编辑器](docs/system-editor-module.md)、[高亮](docs/highlight-module.md)、[JSON5](docs/json5-module.md)、[MCP](docs/mcp-module.md)、[技能导入](docs/skills-module.md)。
- 配置与质量：[配置备份](docs/config-backup.md)、[单元测试](docs/testing.md)。
