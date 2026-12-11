/**
 * src/github/remote.ts 的单元测试：git remote 解析与仓库 URL 构造。
 * 该模块是纯函数，不碰文件系统、不跑 git 命令。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  parseGitUrl,
  stripGitSuffix,
  toFilePath,
  toWebBase
} from './remote';

test('stripGitSuffix：去掉末尾 .git', () => {
  assert.equal(stripGitSuffix('owner/repo.git'), 'owner/repo');
  assert.equal(stripGitSuffix('owner/repo'), 'owner/repo');
});

test('parseGitUrl：scp 风格', () => {
  const url = parseGitUrl('git@github.com:owner/repo.git');
  assert.deepEqual(url, {
    protocol: 'ssh',
    host: 'github.com',
    port: undefined,
    pathname: '/owner/repo.git',
    owner: 'owner',
    name: 'repo',
    fullName: 'owner/repo',
    source: 'github.com'
  });
});

test('parseGitUrl：ssh:// 带端口', () => {
  const url = parseGitUrl('ssh://git@github.com:22/owner/repo.git');
  assert.equal(url?.protocol, 'ssh');
  assert.equal(url?.host, 'github.com');
  assert.equal(url?.port, '22');
});

test('parseGitUrl：https 带 token userinfo', () => {
  const url = parseGitUrl('https://token@github.com/owner/repo.git');
  assert.equal(url?.host, 'github.com');
  assert.equal(url?.owner, 'owner');
  assert.equal(url?.name, 'repo');
});

test('parseGitUrl：子域名 host 的 source 取后两段', () => {
  const url = parseGitUrl('https://account.visualstudio.com/proj/_git/repo');
  assert.equal(url?.source, 'visualstudio.com');
  assert.equal(url?.fullName, 'proj/_git/repo');
});

test('parseGitUrl：无法解析返回 undefined', () => {
  assert.equal(parseGitUrl(''), undefined);
  assert.equal(parseGitUrl('not a url'), undefined);
  assert.equal(parseGitUrl('https://github.com/onlyowner'), undefined);
});

test('toWebBase：https 根地址并去掉 .git', () => {
  const url = parseGitUrl('https://github.com/owner/repo.git');
  assert.ok(url);
  assert.equal(toWebBase(url, 'https'), 'https://github.com/owner/repo');
});

test('toWebBase：http 并带上端口', () => {
  const url = parseGitUrl('ssh://git@ghe.example.com:2222/owner/repo.git');
  assert.ok(url);
  assert.equal(toWebBase(url, 'http'), 'http://ghe.example.com:2222/owner/repo');
});

test('toFilePath：空白编码为 %20，其余原样保留', () => {
  assert.equal(toFilePath('src/a b.ts'), '/src/a%20b.ts');
  assert.equal(toFilePath('src/a.ts'), '/src/a.ts');
});
