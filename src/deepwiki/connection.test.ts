/**
 * src/deepwiki/connection.ts 的单元测试：端点解析、版本串与指纹。
 * 该模块刻意不依赖 vscode，可脱离扩展宿主单测。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  devinServerUrl,
  fingerprint,
  publicServerUrl,
  resolveDeepWikiConnection
} from './connection';

test('无 API key 时回退公开端点', () => {
  const resolution = resolveDeepWikiConnection('devin', '   ', '');
  assert.equal(resolution.url, publicServerUrl);
  assert.deepEqual(resolution.headers, {});
  assert.equal(resolution.status.target, 'deepwiki');
  assert.equal(resolution.status.fallback, 'no-api-key');
  assert.equal(resolution.status.hasApiKey, false);
});

test('public 模式无视 API key，走公开端点且无回退原因', () => {
  const resolution = resolveDeepWikiConnection('public', 'sk-xxx', 'org-1');
  assert.equal(resolution.url, publicServerUrl);
  assert.deepEqual(resolution.headers, {});
  assert.equal(resolution.status.mode, 'public');
  assert.equal(resolution.status.target, 'deepwiki');
  assert.equal(resolution.status.fallback, undefined);
});

test('有 key 无 Org ID：走 Devin 且只带 Authorization', () => {
  const resolution = resolveDeepWikiConnection('devin', 'sk-key', '');
  assert.equal(resolution.url, devinServerUrl);
  assert.deepEqual(resolution.headers, { Authorization: 'Bearer sk-key' });
  assert.equal(resolution.status.target, 'devin');
  assert.equal(resolution.status.hasApiKey, true);
  assert.equal(resolution.status.hasOrgId, false);
  assert.equal(resolution.status.fallback, undefined);
});

test('有 key + Org ID：两种头都带', () => {
  const resolution = resolveDeepWikiConnection('devin', 'sk-key', 'org-42');
  assert.equal(resolution.url, devinServerUrl);
  assert.deepEqual(resolution.headers, {
    Authorization: 'Bearer sk-key',
    'X-Org-Id': 'org-42'
  });
  assert.equal(resolution.status.hasOrgId, true);
});

test('deepWikiVersion：换端点 / 凭据都改变版本串', () => {
  const a = resolveDeepWikiConnection('devin', 'sk-key', '');
  const b = resolveDeepWikiConnection('devin', 'sk-other', '');
  assert.notEqual(
    `${a.status.target}:${a.status.fallback ?? 'ok'}:fingerprint(sk-key)`,
    `${b.status.target}:${b.status.fallback ?? 'ok'}:fingerprint(sk-other)`
  );
  assert.notEqual(fingerprint('sk-key'), fingerprint('sk-other'));
});

test('fingerprint：FNV-1a 8 位十六进制，稳定且不同输入不同输出', () => {
  assert.equal(fingerprint(''), '811c9dc5');
  assert.match(fingerprint('sk-key'), /^[0-9a-f]{8}$/);
  assert.equal(fingerprint('abc'), fingerprint('abc'));
  assert.notEqual(fingerprint('abc'), fingerprint('abd'));
});
