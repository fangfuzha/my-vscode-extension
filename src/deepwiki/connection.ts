/**
 * DeepWiki / Devin MCP 端点解析。
 *
 * 这个文件刻意不依赖 vscode：端点选择是纯逻辑，脱离扩展宿主也能单测。
 *
 * 官方文档（docs.devin.ai/work-with-devin/devin-mcp）：
 * - 公开端点 https://mcp.deepwiki.com/mcp 不需要认证，只能读公开仓库。
 * - Devin 端点 https://mcp.devin.ai/mcp 需要 API key；
 *   企业级 service user key 与个人访问令牌还需要 X-Org-Id 标头，
 *   组织作用域（org-scoped）的 service user key 会自动解析出组织，不需要该标头。
 */

export type DeepWikiAuthMode = 'public' | 'devin';

/** 实际生效的服务端点。 */
export type DeepWikiTarget = 'deepwiki' | 'devin';

export const publicServerUrl = 'https://mcp.deepwiki.com/mcp';
export const devinServerUrl = 'https://mcp.devin.ai/mcp';

export interface DeepWikiStatus {
  /** 面板上选择的连接模式。 */
  mode: DeepWikiAuthMode;
  /** 实际连到的端点。 */
  target: DeepWikiTarget;
  hasApiKey: boolean;
  hasOrgId: boolean;
  /** 回退到公开端点的原因；正常生效时为空。 */
  fallback: 'no-api-key' | undefined;
}

export interface DeepWikiResolution {
  url: string;
  headers: Record<string, string>;
  status: DeepWikiStatus;
}

/**
 * 根据连接模式、API key 与组织 ID 解析出实际使用的端点与请求头。
 *
 * 没有 API key 时回退到公开的 DeepWiki 端点：功能不中断，
 * 只是退回到「只能读公开仓库」的能力范围。
 */
export function resolveDeepWikiConnection(
  mode: DeepWikiAuthMode,
  apiKey: string,
  orgId: string
): DeepWikiResolution {
  const key = apiKey.trim();
  const org = orgId.trim();
  const hasApiKey = key.length > 0;
  const hasOrgId = org.length > 0;

  if (mode === 'public' || !hasApiKey) {
    return {
      url: publicServerUrl,
      headers: {},
      status: {
        mode,
        target: 'deepwiki',
        hasApiKey,
        hasOrgId,
        fallback: mode === 'devin' ? 'no-api-key' : undefined
      }
    };
  }

  const headers: Record<string, string> = { Authorization: `Bearer ${key}` };
  // 组织作用域的 service user key 不需要 X-Org-Id；缺省时按官方要求不传。
  if (hasOrgId) {
    headers['X-Org-Id'] = org;
  }

  return {
    url: devinServerUrl,
    headers,
    status: { mode, target: 'devin', hasApiKey, hasOrgId, fallback: undefined }
  };
}

/** 一次连接自检的判定类别。 */
export type DeepWikiCheckOutcome = 'ok' | 'auth' | 'wrong-endpoint' | 'unreachable' | 'http';

/**
 * 连接自检的结果。
 *
 * `message` 已经本地化，可直接展示给用户或传 webview；
 * 日志里只允许出现端点 host、HTTP 状态与 outcome，绝不能出现请求头。
 */
export interface DeepWikiCheckResult {
  ok: boolean;
  /** HTTP 状态码；网络不可达或超时为 'network'。 */
  status: number | 'network';
  outcome: DeepWikiCheckOutcome;
  /** 已本地化的短句。 */
  message: string;
}

/**
 * 按 HTTP 状态码与「是否拿到 JSON-RPC 响应」判定自检结果。
 *
 * 判定规则：
 * - 2xx 且拿到 JSON-RPC 响应 → ok
 * - 401 / 403 → auth（密钥或组织 ID 无效）
 * - 404 / 405 → wrong-endpoint（端点不对）
 * - 网络错误 / 超时 → unreachable（由调用方在 catch 里直接给出）
 * - 其他（含 2xx 但没有 JSON-RPC 响应）→ http（意外状态）
 */
export function classifyDeepWikiCheck(
  status: number,
  hasJsonRpcResponse: boolean
): DeepWikiCheckOutcome {
  if (status === 401 || status === 403) {
    return 'auth';
  }
  if (status === 404 || status === 405) {
    return 'wrong-endpoint';
  }
  if (status >= 200 && status < 300 && hasJsonRpcResponse) {
    return 'ok';
  }
  return 'http';
}

/** 判断响应体是不是 JSON-RPC 响应（initialize 的 result 或 error 报文）。 */
export function looksLikeJsonRpc(body: string): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return false;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return false;
  }
  const record = parsed as Record<string, unknown>;
  return record['jsonrpc'] === '2.0' && ('result' in record || 'error' in record);
}

/**
 * 从 streamable HTTP 的 SSE 响应体里取出第一条 JSON-RPC 报文。
 *
 * MCP 的 streamable HTTP 传输允许把 JSON-RPC 报文包在 `data:` 行里返回，
 * 自检只关心握手有没有拿到响应体，所以逐行找第一条即可。
 */
export function extractJsonRpcFromSse(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) {
      continue;
    }
    const payload = trimmed.slice('data:'.length).trim();
    if (payload && payload !== '[DONE]') {
      return payload;
    }
  }
  return undefined;
}

/**
 * MCP 服务器定义的版本串。
 *
 * VS Code 用它判断是否需要重新解析定义，所以要把端点与凭据都编码进去：
 * 换端点、换 key、换组织都要触发一次重连。
 */
export function deepWikiVersion(status: DeepWikiStatus, apiKey: string): string {
  return `${status.target}:${status.fallback ?? 'ok'}:${fingerprint(apiKey)}`;
}

/** FNV-1a 指纹：只用来判断「凭据有没有变」，不泄露内容。 */
export function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}
