/**
 * DeepWiki MCP 连接自检：向当前生效端点发一次 MCP initialize 探测。
 *
 * 本文件只做网络请求；判定纯函数在 connection.ts（classifyDeepWikiCheck 等），
 * 端点与请求头来自 resolveDeepWikiConnection 的解析结果。
 *
 * 安全要求：请求头含 API key，绝不能进日志、错误消息或传给 webview 的对象；
 * 本模块只把端点 host、HTTP 状态与判定结果交出去。
 */

import * as vscode from 'vscode';

import {
  classifyDeepWikiCheck,
  DeepWikiCheckOutcome,
  DeepWikiCheckResult,
  DeepWikiResolution,
  extractJsonRpcFromSse,
  looksLikeJsonRpc
} from './connection';

/** 自检请求超时（毫秒）。 */
const checkTimeoutMs = 10_000;

/** 把 outcome 映射成已本地化的短句（命令与面板共用同一份文案）。 */
export function checkMessage(
  outcome: DeepWikiCheckOutcome,
  target: 'deepwiki' | 'devin'
): string {
  switch (outcome) {
    case 'ok':
      return vscode.l10n.t(
        target === 'devin'
          ? 'DeepWiki: connection to the Devin MCP endpoint succeeded.'
          : 'DeepWiki: connection to the public endpoint succeeded.'
      );
    case 'auth':
      return vscode.l10n.t(
        'DeepWiki: the Devin API key or organization ID was rejected by the server.'
      );
    case 'wrong-endpoint':
      return vscode.l10n.t(
        'DeepWiki: the endpoint did not accept this request; check the connection address.'
      );
    case 'unreachable':
      return vscode.l10n.t(
        'DeepWiki: the endpoint could not be reached; check the network connection.'
      );
    default:
      return vscode.l10n.t(
        'DeepWiki: the endpoint answered with an unexpected response; check the connection address.'
      );
  }
}

/** 从 URL 里取 host，只用于日志（绝不与请求头一起出现）。 */
function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * 发一次 MCP initialize 探测，返回判定结果。
 *
 * @param resolution resolveDeepWikiConnection 的结果：url 与 headers 都已按模式算好
 */
export async function probeDeepWikiConnection(
  resolution: DeepWikiResolution
): Promise<DeepWikiCheckResult> {
  let status: number | 'network' = 'network';
  let outcome: DeepWikiCheckOutcome = 'unreachable';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), checkTimeoutMs);
  try {
    const response = await fetch(resolution.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...resolution.headers
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'my-vscode-extension', version: '1.0.0' }
        }
      }),
      signal: controller.signal
    });
    status = response.status;
    const text = await response.text();
    const payload = extractJsonRpcFromSse(text) ?? (looksLikeJsonRpc(text) ? text : undefined);
    outcome = classifyDeepWikiCheck(response.status, payload !== undefined);
  } catch {
    // 超时与网络错误都归为不可达，不把底层错误原文带出去。
    outcome = 'unreachable';
  } finally {
    clearTimeout(timer);
  }

  return {
    ok: outcome === 'ok',
    status,
    outcome,
    message: checkMessage(outcome, resolution.status.target)
  };
}

/** 日志用：只输出 host、状态与判定，绝不含请求头。 */
export function describeCheck(resolution: DeepWikiResolution, result: DeepWikiCheckResult): string {
  return `host=${hostOf(resolution.url)} status=${result.status} outcome=${result.outcome}`;
}
