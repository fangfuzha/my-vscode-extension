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
