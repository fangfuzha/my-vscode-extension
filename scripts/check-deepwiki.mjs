// 校验 src/deepwiki/connection.ts 的纯函数：端点选择、请求头与连接自检判定。
// 用法：pnpm run compile && node scripts/check-deepwiki.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 直接跑 tsc 的编译产物，避免在脚本里手写 TypeScript 转译。
const {
  resolveDeepWikiConnection,
  deepWikiVersion,
  classifyDeepWikiCheck,
  looksLikeJsonRpc,
  extractJsonRpcFromSse,
  publicServerUrl,
  devinServerUrl
} = await import(pathToFileURL(path.join(root, 'out', 'deepwiki', 'connection.js')).href);

// 公开模式：不带凭据
{
  const resolved = resolveDeepWikiConnection('public', '', '');
  assert.equal(resolved.url, publicServerUrl);
  assert.deepEqual(resolved.headers, {});
  assert.equal(resolved.status.target, 'deepwiki');
  assert.equal(resolved.status.fallback, undefined);
}

// 公开模式：即使填了密钥也不带凭据（公开端点不需要认证）
{
  const resolved = resolveDeepWikiConnection('public', 'cog_abc', 'org-1');
  assert.equal(resolved.url, publicServerUrl);
  assert.deepEqual(resolved.headers, {});
}

// Devin 模式 + 密钥 + 组织 ID
{
  const resolved = resolveDeepWikiConnection('devin', 'cog_abc', 'org-1');
  assert.equal(resolved.url, devinServerUrl);
  assert.equal(resolved.headers['Authorization'], 'Bearer cog_abc');
  assert.equal(resolved.headers['X-Org-Id'], 'org-1');
  assert.equal(resolved.status.target, 'devin');
  assert.equal(resolved.status.fallback, undefined);
}

// Devin 模式 + 密钥，没有组织 ID：只带 Authorization
// （官方说明：组织作用域的 service user key 会自动解析组织）
{
  const resolved = resolveDeepWikiConnection('devin', 'cog_abc', '');
  assert.equal(resolved.url, devinServerUrl);
  assert.equal(resolved.headers['Authorization'], 'Bearer cog_abc');
  assert.equal(resolved.headers['X-Org-Id'], undefined);
  assert.equal(resolved.status.hasOrgId, false);
}

// Devin 模式没有密钥：回退到公开端点，功能不中断
{
  const resolved = resolveDeepWikiConnection('devin', '', 'org-1');
  assert.equal(resolved.url, publicServerUrl);
  assert.deepEqual(resolved.headers, {});
  assert.equal(resolved.status.target, 'deepwiki');
  assert.equal(resolved.status.fallback, 'no-api-key');
}

// 空白字符等同于没填
{
  const resolved = resolveDeepWikiConnection('devin', '   ', '  ');
  assert.equal(resolved.url, publicServerUrl);
  assert.equal(resolved.status.hasApiKey, false);
  assert.equal(resolved.status.hasOrgId, false);
  assert.equal(resolved.status.fallback, 'no-api-key');
}

// 版本串要能区分端点与凭据，VS Code 靠它决定是否重新解析定义
{
  const first = resolveDeepWikiConnection('devin', 'key-1', 'org');
  const second = resolveDeepWikiConnection('devin', 'key-2', 'org');
  const fallback = resolveDeepWikiConnection('devin', '', 'org');
  assert.notEqual(
    deepWikiVersion(first.status, 'key-1'),
    deepWikiVersion(second.status, 'key-2')
  );
  assert.notEqual(
    deepWikiVersion(first.status, 'key-1'),
    deepWikiVersion(fallback.status, '')
  );
}

// 连接自检判定：2xx 且拿到 JSON-RPC 响应才算成功
assert.equal(classifyDeepWikiCheck(200, true), 'ok');
assert.equal(classifyDeepWikiCheck(202, true), 'ok');
assert.equal(classifyDeepWikiCheck(200, false), 'http', '2xx 但没有 JSON-RPC 响应');
assert.equal(classifyDeepWikiCheck(204, false), 'http');

// 401 / 403 → 密钥或组织 ID 无效
assert.equal(classifyDeepWikiCheck(401, true), 'auth');
assert.equal(classifyDeepWikiCheck(403, false), 'auth');

// 404 / 405 → 端点不对
assert.equal(classifyDeepWikiCheck(404, true), 'wrong-endpoint');
assert.equal(classifyDeepWikiCheck(405, false), 'wrong-endpoint');

// 其他状态（5xx、3xx 重定向后非 2xx 等）归为意外
assert.equal(classifyDeepWikiCheck(500, true), 'http');
assert.equal(classifyDeepWikiCheck(502, false), 'http');
assert.equal(classifyDeepWikiCheck(301, true), 'http');

// JSON-RPC 报文识别：initialize 的 result / error 报文都算
assert.equal(looksLikeJsonRpc('{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18"}}'), true);
assert.equal(looksLikeJsonRpc('{"jsonrpc":"2.0","id":1,"error":{"code":-32001}}'), true);
assert.equal(looksLikeJsonRpc('{"jsonrpc":"2.0"}'), false, '只有协议字段不算响应');
assert.equal(looksLikeJsonRpc('{"jsonrpc":"1.0","id":1,"result":{}}'), false, '协议版本不对');
assert.equal(looksLikeJsonRpc('<html>gateway error</html>'), false, '非 JSON 响应体');
assert.equal(looksLikeJsonRpc(''), false);

// SSE 响应体：逐行找第一条 data: 报文
{
  const sse = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{}}\n\ndata: [DONE]\n';
  assert.equal(extractJsonRpcFromSse(sse), '{"jsonrpc":"2.0","id":1,"result":{}}');
  assert.equal(extractJsonRpcFromSse('data: [DONE]\ndata: {"jsonrpc":"2.0","error":{}}'), '{"jsonrpc":"2.0","error":{}}');
  assert.equal(extractJsonRpcFromSse('data: {"jsonrpc":"2.0","id":1}\ndata: {"jsonrpc":"2.0","result":{}}'), '{"jsonrpc":"2.0","id":1}');
  assert.equal(extractJsonRpcFromSse('no sse here'), undefined);
  assert.equal(extractJsonRpcFromSse(''), undefined);
}

console.log('DeepWiki 端点解析与连接自检判定自测通过');
