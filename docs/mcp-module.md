# MCP 模块（Context7 + DeepWiki）

MCP（Model Context Protocol）相关能力统一放在这一篇里说明。扩展注册了两个 MCP 服务器：
**Context7**（最新库文档检索）与 **DeepWiki**（公开仓库的 AI 生成文档）。

## 目录结构

```
src/context7/mcp.ts   Context7 MCP 服务器的定义与认证
src/deepwiki/mcp.ts   DeepWiki MCP 服务器的定义与认证
src/deepwiki/connection.ts   DeepWiki / Devin 端点解析与自检判定（纯函数，不依赖 vscode）
src/deepwiki/probe.ts         DeepWiki 连接自检（真实网络请求，10 秒超时）
```

两个文件结构对称，各自导出一个 `register*Mcp(context, store)`，返回 `{ refresh }`，
由 `src/extension.ts` 在 `activate` 里注册。

## 清单层

`contributes.mcpServerDefinitionProviders` 声明了两个 provider：

```json
{
  "id": "fangfuzha/context7",
  "label": "Context7"
},
{
  "id": "fangfuzha/deepwiki",
  "label": "DeepWiki"
}
```

VS Code 会为每个 provider 调用 `vscode.lm.registerMcpServerDefinitionProvider` 注册的
`provideMcpServerDefinitions()`，返回一个 `McpHttpServerDefinition`。

## Context7

### 连接地址

| 模式 | 地址 |
| --- | --- |
| token（默认） | `https://mcp.context7.com/mcp` |
| oauth | `https://mcp.context7.com/mcp/oauth` |

### 认证

- **token 模式**：面板里填写的 API key 存在 `context.secrets`（键名 `context7.apiKey`），
  作为 `Authorization: Bearer <key>` 头注入请求
- **oauth 模式**：不注入任何头，认证交给 VS Code 的 OAuth 流程

### 密钥可用性校验

token 模式在构造请求头之前会先校验密钥是否仍然可用：

1. 前缀必须是 `ctx7sk-`，否则直接判为 `invalid`
2. 向 `https://context7.com/api/v2/libs/search?libraryName=react` 发一个 `HEAD` 请求，带同样的 Bearer 头
3. 状态码映射：
   - `401` / `403` → `invalid`
   - `402` / `429` / 2xx → `valid`
   - 其他 → `unknown`
   - 网络异常 → `unknown`
4. 请求超时 10 秒（`AbortSignal.timeout`）

结果带 TTL 缓存，避免每次刷新都打一次网络：

| 结果 | 缓存时长 |
| --- | --- |
| `valid` | 10 分钟 |
| `invalid` | 5 分钟 |
| `unknown` | 1 分钟 |

同一个密钥的并发请求会合并（in-flight 去重），只发一次网络请求。

校验为 `invalid` 时，扩展**不会阻断使用**，而是退化成匿名访问，并弹一次警告：
「Context7: the configured API key was rejected. Continuing with anonymous access.」
（同一个密钥只警告一次）。

### 缓存击穿标识

`McpHttpServerDefinition` 的第三个参数是「版本串」，用密钥的 FNV-1a 指纹（8 位十六进制）拼成
`<mode>:<fingerprint>`。密钥变了指纹就变，VS Code 侧的定义缓存随之失效并重新拉取。
匿名模式或 oauth 模式下这一段固定为 `anonymous`。

### 命令

| 命令 | 标题 | 出现条件 |
| --- | --- | --- |
| `my-vscode-extension.context7.useTokenMode` | Switch to Context7 API Token Mode | 当前不在 oauth 模式 |
| `my-vscode-extension.context7.checkApiKey` | Check Context7 API Key | 当前不在 oauth 模式 |
| `my-vscode-extension.context7.useOAuthMode` | Switch to Context7 OAuth Mode | 当前在 oauth 模式 |

三个命令都会写回 `context7.authMode` 并触发 `refresh()`。

### 上下文

`setContext('myVscodeExtension.context7AuthMode', mode)` 让命令面板按当前模式显示不同的命令。

## DeepWiki

### 连接地址

| 模式 | 地址 | 认证头 |
| --- | --- | --- |
| public（默认） | `https://mcp.deepwiki.com/mcp` | 无 |
| devin（有密钥） | `https://mcp.devin.ai/mcp` | `Authorization: Bearer <Devin API key>`，有组织 ID 时再加 `X-Org-Id: <org id>` |
| devin（没密钥） | 回退到 `https://mcp.deepwiki.com/mcp` | 无 |

端点选择逻辑在 `src/deepwiki/connection.ts` 的 `resolveDeepWikiConnection()`，
是纯函数，脱离扩展宿主也能测：`pnpm run compile && node scripts/check-deepwiki.mjs`。

### 密钥存放

Devin API key 存在 `context.secrets`（键名 `deepwiki.apiKey`），
面板里是密码输入框，清空即删除。面板的 **Get Devin API key** 按钮会打开
`https://app.devin.ai/settings/api-keys`（组织 ID 也在这个页面顶部）。

组织 ID 存在 `globalState`（键名 `deepwiki.orgId`），面板里是普通文本框。

### 组织 ID（X-Org-Id）

按官方文档（docs.devin.ai/work-with-devin/devin-mcp）：

| 密钥类型 | 前缀 | 是否需要 `X-Org-Id` |
| --- | --- | --- |
| 组织作用域的 service user key | `cog_` | 不需要，组织会自动解析 |
| 企业级 service user key / 个人访问令牌 | `cog_` | 需要 |
| 旧版 API key | `apk_` / `apk_user_` | 只支持仓库文档类工具 |

所以组织 ID 是**可选**的：填了就发 `X-Org-Id`，没填就只带 `Authorization`。

### 没有密钥时的回退

Devin 模式下如果没填 API key，扩展**不会**配一个残缺的请求出去，而是回退到公开的
`https://mcp.deepwiki.com/mcp`：功能不中断，只是能力范围退回「只能读公开仓库」。
面板上会显示当前实际生效的端点与原因（见下）。

### 生效状态

面板的 DeepWiki 分区底部有一行状态，显示当前实际连的是哪个端点：

| 状态 | 面板文案 |
| --- | --- |
| public 模式 | 正在使用公开的 DeepWiki 端点（仅公开仓库） |
| devin 模式 + 密钥 + 组织 ID | 正在使用 Devin MCP，并已指定组织 |
| devin 模式 + 密钥，无组织 ID | 正在使用 Devin MCP。未设置组织 ID，只有组织作用域的 service user key 可用 |
| devin 模式，无密钥 | 未配置 Devin API 密钥，已改用公开的 DeepWiki 端点（仅公开仓库） |

状态由扩展侧算好再传给 webview（`src/panel/panel.ts` 的 `deepWikiPayload()`），
**请求头不会传给 webview**——里面含 API key。

### 刷新机制

- 监听 `context.secrets.onDidChange`，密钥变化时重新读取并触发定义刷新
- `provideMcpServerDefinitions` 每次都按当前模式重新计算地址与请求头
- `resolveMcpServerDefinition` 在 VS Code 真正建立连接时再刷新一次请求头

### 连接自检

DeepWiki 分区可以跑一次**真实**连接自检（命令 `my-vscode-extension.deepwiki.checkConnection`，
`src/deepwiki/probe.ts` 的 `probeDeepWikiConnection()`）：

1. 按当前生效端点与请求头发一次 MCP `initialize` 的 JSON-RPC POST
   （streamable HTTP：`Content-Type: application/json`，
   `Accept: application/json, text/event-stream`），10 秒超时（`AbortController`）
2. 依据 HTTP 状态与响应体判定结果：

| 结果 | 含义 | 判定 |
| --- | --- | --- |
| 成功 | 握手拿到 JSON-RPC 响应 | 2xx 且响应体能解析出 `jsonrpc: 2.0` 的 result/error 报文 |
| 密钥或组织 ID 无效 | 服务端拒绝凭据 | 401 / 403 |
| 端点不对 | 地址或方法不被接受 | 404 / 405 |
| 不可达 | 网络错误或超时 | fetch 抛错（含 10 秒超时中断） |
| 意外状态 | 其他情况（含 2xx 但没有 JSON-RPC 响应、5xx 等） | 其余 |

3. 结果类型 `DeepWikiCheckResult = { ok; status: number | 'network'; outcome; message }`，
   `message` 是已本地化的短句；成功弹 `showInformationMessage`，失败弹 `showErrorMessage`，
   同时写输出面板日志（`logInfo` / `logError`）

**自检测的是回退后的实际端点**：devin 模式没填密钥时，
`resolveDeepWikiConnection()` 已经把端点回退到公开的 `https://mcp.deepwiki.com/mcp` 且不带认证头，
自检直接按这个解析结果发请求——不会发出残缺请求，也不会谎报「devin 已连接」。

**密钥不进 webview**：自检结果只含端点 host、HTTP 状态、判定类别与本地化文案，
请求头（含 `Authorization` 与 `X-Org-Id`）既不进日志也不进任何传给 webview 的对象；
最近一次自检结果挂在 `getStatus()` 返回值的 `lastCheck` 字段上，
面板状态行由集成方决定是否展示（`src/panel/panel.ts` 的 `deepWikiPayload()`）。

## 两者共有的机制

| 机制 | 说明 |
| --- | --- |
| 定义刷新 | 每个模块持有一个 `vscode.EventEmitter<void>`，作为 `onDidChangeMcpServerDefinitions` 传给 provider |
| 密钥变更监听 | `context.secrets.onDidChange` 触发 `refresh()` |
| 面板保存联动 | 管理面板保存或重置后，`runAction('refreshContext7')` / `runAction('refreshDeepWiki')` 会重新读取配置 |
| 密钥存储 | 一律 `context.secrets`，不进 `globalState`、不参与 Settings Sync |
| 令牌来源 | Context7 用面板填写的密钥；DeepWiki 用 Devin 密钥；两者都不使用 GitHub 会话令牌 |

## 配置项

| Key | 类型 | 默认值 | 存储 | 说明 |
| --- | --- | --- | --- | --- |
| `context7.authMode` | select | `token` | globalState | `token` 或 `oauth` |
| `context7.apiKey` | password | 空 | secrets | Context7 API key，可留空走匿名访问 |
| `deepwiki.authMode` | select | `public` | globalState | `public` 或 `devin` |
| `deepwiki.apiKey` | password | 空 | secrets | Devin API key，devin 模式必需；留空则回退公开端点 |
| `deepwiki.orgId` | text | 空 | globalState | Devin 组织 ID，可选，企业级密钥与个人访问令牌需要 |

## 故障排查

| 现象 | 排查方向 |
| --- | --- |
| MCP 服务器列表里看不到 Context7 | 扩展是否激活；`activationEvents` 含 `onStartupFinished` |
| Context7 报 401 | 密钥被拒，扩展会自动降级为匿名访问并弹警告 |
| Context7 校验总是 `unknown` | 网络不通或上游无响应，10 秒超时后会退回匿名访问 |
| DeepWiki 私有仓库取不到 | 切到 devin 模式并填写有效的 Devin API key |
| 配了密钥仍连的是公开端点 | 面板状态行会提示「未配置 Devin API 密钥」，检查密钥输入框是否已保存 |
| Devin 报组织相关错误 | 企业级密钥或 PAT 需要填组织 ID（`X-Org-Id`），组织作用域密钥不需要 |
| 改了密钥但连接没变 | 密钥变更会触发 `refresh()`；仍不生效时重启窗口 |
