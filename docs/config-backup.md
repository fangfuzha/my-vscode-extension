# 配置导出 / 导入

## 概述

扩展的所有用户配置存储在 `context.globalState`（不是 `settings.json`）。管理面板是唯一的配置入口。本模块提供两个命令，让用户把当前配置备份成 JSON 文件，或在另一台机器上恢复。

## 导出内容

导出文件是 JSON，结构如下：

```json
{
  "version": "1.2.3",
  "exportedAt": "2026-12-11T15:30:00.000Z",
  "settings": {
    "license.default": "mit",
    "license.author": "John Doe",
    "svg.enableHover": true,
    "highlight.backgroundColor": "#d4d4d4",
    ...
  }
}
```

- `version`：导出时扩展的版本号（`context.extension.packageJSON.version`）。
- `exportedAt`：导出时间（ISO 8601）。
- `settings`：所有非密钥字段的当前值。

### Secret 字段被排除

`storage === 'secret'` 的字段（例如 `context7.apiKey`、`deepwiki.apiKey`）**绝不**出现在导出文件中。原因：

1. **安全**：API key 不应与普通配置混在一个文件里扩散。
2. **不可迁移**：密钥绑定到具体机器 / 账户，导入到另一台机器没有意义。

导出时通过 `buildExportSettings()` 纯函数筛选——遍历 `ALL_FIELDS`，跳过 `storage === 'secret'` 的条目。

## 导入校验与忽略规则

导入流程分三步：

1. **结构校验**（`validateImportJson`）：
   - 文件必须是 JSON 对象。
   - 必须包含 `settings` 属性，且 `settings` 必须是对象。
   - 不满足时给出可读错误，不进入下一步。

2. **键过滤**（`filterImportableSettings`）：
   - 只接受在 `FIELD_BY_KEY` 里存在且 `storage !== 'secret'` 的 key。
   - 只接受 `string` 或 `boolean` 类型的值。
   - 其余 key 列入 `ignored` 数组，最终展示给用户。

3. **确认与写入**：
   - 弹出 `showWarningMessage`（modal），说明将覆盖多少个键。
   - 用户确认后调用 `store.update(accepted)` 逐条写入。
   - 通知写入数与忽略数。

## 与 Settings Sync 的关系

- **Settings Sync** 同步 `globalState` 里 `SYNC_KEYS` 列出的 key（通过 `setKeysForSync` 全量声明），在登录同一 Microsoft 账户的机器间自动同步。
- **导出文件** 用于：
  - 备份（本地存档）。
  - 跨不同步的机器迁移（例如离线机器、临时环境）。
  - 手动检查配置内容。

两者互不替代：Settings Sync 是自动的，导出文件是手动的。导入时覆盖的是 `globalState`，不影响 Settings Sync 的同步声明。

## 命令

| 命令 ID | 说明 |
|---------|------|
| `my-vscode-extension.config.export` | 导出当前配置到 JSON 文件 |
| `my-vscode-extension.config.import` | 从 JSON 文件导入配置 |

两个命令在 `registerConfigBackup()` 里注册，disposable 推入 `context.subscriptions`。
