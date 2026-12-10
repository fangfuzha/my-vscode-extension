// 校验 src/deepwiki/connection.ts 的纯函数：端点选择与请求头。
// 用法：pnpm run compile && node scripts/check-deepwiki.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 直接跑 tsc 的编译产物，避免在脚本里手写 TypeScript 转译。
const { resolveDeepWikiConnection, deepWikiVersion, publicServerUrl, devinServerUrl } =
  await import(pathToFileURL(path.join(root, 'out', 'deepwiki', 'connection.js')).href);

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

console.log('DeepWiki 端点解析自测通过');
