// 校验 src/github/ 下的纯函数：remote 解析与各 provider 的 URL 构造。
// 用法：pnpm run compile && node scripts/check-github.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 直接跑 tsc 的编译产物，避免在脚本里手写 TypeScript 转译。
const { parseGitUrl, toWebBase, toFilePath } = await import(
  pathToFileURL(path.join(root, 'out', 'github', 'remote.js')).href
);
const { resolveProvider } = await import(
  pathToFileURL(path.join(root, 'out', 'github', 'providers.js')).href
);
const { fsPathFromArgs } = await import(
  pathToFileURL(path.join(root, 'out', 'github', 'args.js')).href
);

const SHA = 'f9f2dcbf56e88ee3612c9890a6df1cfd4dde8c5e';

// --- parseGitUrl ---
const github = parseGitUrl('git@github.com:user/repo.git');
assert.equal(github.host, 'github.com');
assert.equal(github.owner, 'user');
assert.equal(github.name, 'repo');
assert.equal(github.fullName, 'user/repo');

assert.equal(parseGitUrl('https://github.com/user/repo.git').host, 'github.com');
assert.equal(parseGitUrl('https://github.com/user/repo').name, 'repo');
assert.equal(parseGitUrl('ssh://git@github.com/user/repo.git').host, 'github.com');
assert.equal(parseGitUrl('https://token@github.com/user/repo.git').host, 'github.com');
// 自建 GitHub Enterprise：owner 可以有多段
assert.equal(parseGitUrl('git@ghe.example.com:org/team/repo.git').owner, 'org/team');
// 端口
assert.equal(parseGitUrl('ssh://git@github.com:22/user/repo.git').port, '22');
assert.equal(parseGitUrl('ssh://git@github.com:22/user/repo.git').host, 'github.com');
// 解析不出来
assert.equal(parseGitUrl(''), undefined);
assert.equal(parseGitUrl('   '), undefined);
assert.equal(parseGitUrl('not-a-url'), undefined);
assert.equal(parseGitUrl('https://github.com/onlyowner'), undefined);

// --- toWebBase / toFilePath ---
assert.equal(toWebBase(github, 'https'), 'https://github.com/user/repo');
assert.equal(toWebBase(github, 'http'), 'http://github.com/user/repo');
assert.equal(toFilePath('src/app.ts'), '/src/app.ts');
assert.equal(toFilePath('my docs/read me.md'), '/my%20docs/read%20me.md');

// --- provider 解析 ---
const baseOptions = {
  providerType: 'unknown',
  providerProtocol: 'https',
  gitHubDomain: 'github.com',
  giteaDomain: 'gitea.io',
  useCommitShaInUrl: false,
  requireSelectionForLines: false,
  customProviderPath: 'https://git.example.com/repos/',
  customBlobPath: '+',
  customLinePrefix: '#',
  defaultPullRequestBranch: 'integration',
  alwaysOpenInDefaultBranch: false
};

function context(remoteUrl, overrides = {}) {
  return {
    gitUrl: parseGitUrl(remoteUrl),
    sha: SHA,
    branch: 'master',
    options: { ...baseOptions, ...overrides }
  };
}

// GitHub
{
  const provider = resolveProvider(parseGitUrl('https://github.com/user/repo.git'), baseOptions);
  const ctx = context('https://github.com/user/repo.git');
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt'),
    `https://github.com/user/repo/blob/${SHA}/sampleDirectory/sampleTestFile.txt`
  );
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt', 123),
    `https://github.com/user/repo/blob/${SHA}/sampleDirectory/sampleTestFile.txt#L123`
  );
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt', 123, 130),
    `https://github.com/user/repo/blob/${SHA}/sampleDirectory/sampleTestFile.txt#L123-L130`
  );
  assert.equal(provider.webUrl(ctx, ''), `https://github.com/user/repo/tree/${SHA}`);
  assert.equal(provider.prUrl(ctx), 'https://github.com/user/repo/pull/new/master');
}

// GitHub，ssh remote 也走 https
{
  const provider = resolveProvider(parseGitUrl('git@github.com:user/repo.git'), baseOptions);
  const ctx = context('git@github.com:user/repo.git');
  assert.equal(provider.webUrl(ctx, '/a.txt'), `https://github.com/user/repo/blob/${SHA}/a.txt`);
}

// 自建 GitHub 域名
{
  const options = { ...baseOptions, gitHubDomain: 'github.testdomain.com' };
  const provider = resolveProvider(
    parseGitUrl('https://github.testdomain.com/user/repo.git'),
    options
  );
  const ctx = context('https://github.testdomain.com/user/repo.git', {
    gitHubDomain: 'github.testdomain.com'
  });
  assert.equal(
    provider.webUrl(ctx, '/a.txt'),
    `https://github.testdomain.com/user/repo/blob/${SHA}/a.txt`
  );
}

// 自定义协议 http
{
  const options = { ...baseOptions, providerProtocol: 'http' };
  const provider = resolveProvider(parseGitUrl('https://github.com/user/repo.git'), options);
  const ctx = context('https://github.com/user/repo.git', { providerProtocol: 'http' });
  assert.equal(
    provider.webUrl(ctx, '/a.txt'),
    `http://github.com/user/repo/blob/${SHA}/a.txt`
  );
}

// GitLab
{
  const provider = resolveProvider(parseGitUrl('https://gitlab.com/user/repo.git'), baseOptions);
  const ctx = context('https://gitlab.com/user/repo.git');
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt'),
    `https://gitlab.com/user/repo/blob/${SHA}/sampleDirectory/sampleTestFile.txt`
  );
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt', 123),
    `https://gitlab.com/user/repo/blob/${SHA}/sampleDirectory/sampleTestFile.txt#L123`
  );
  assert.equal(provider.webUrl(ctx, ''), `https://gitlab.com/user/repo/tree/${SHA}`);
  assert.throws(() => provider.prUrl(ctx), /GitLab/);
}

// Gitea
{
  const provider = resolveProvider(parseGitUrl('https://gitea.io/user/repo.git'), baseOptions);
  const ctx = context('https://gitea.io/user/repo.git');
  assert.equal(
    provider.webUrl(ctx, '/a.txt'),
    `https://gitea.io/user/repo/src/branch/${SHA}/a.txt`
  );
  assert.equal(
    provider.webUrl(ctx, '/a.txt', 12),
    `https://gitea.io/user/repo/src/branch/${SHA}/a.txt#L12`
  );
}

// Gitea，勾选「使用 commit 路径」
{
  const options = { ...baseOptions, useCommitShaInUrl: true };
  const provider = resolveProvider(parseGitUrl('https://gitea.io/user/repo.git'), options);
  const ctx = context('https://gitea.io/user/repo.git', { useCommitShaInUrl: true });
  assert.equal(
    provider.webUrl(ctx, '/a.txt'),
    `https://gitea.io/user/repo/src/commit/${SHA}/a.txt`
  );
}

// Bitbucket
{
  const provider = resolveProvider(parseGitUrl('https://bitbucket.org/user/repo.git'), baseOptions);
  const ctx = context('https://bitbucket.org/user/repo.git');
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt'),
    `https://bitbucket.org/user/repo/src/${SHA}/sampleDirectory/sampleTestFile.txt`
  );
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt', 123),
    `https://bitbucket.org/user/repo/src/${SHA}/sampleDirectory/sampleTestFile.txt#sampleTestFile.txt-123`
  );
  assert.equal(provider.webUrl(ctx, ''), `https://bitbucket.org/user/repo/src/${SHA}`);
  assert.equal(
    provider.prUrl(ctx),
    'https://bitbucket.org/user/repo/pull-requests/new?source=user/repo%3A%3Amaster&dest=user/repo%3A%3Aintegration'
  );
}

// VisualStudio.com
{
  const provider = resolveProvider(
    parseGitUrl('https://test-account.visualstudio.com/project/_git/repo.git'),
    baseOptions
  );
  const ctx = context('https://test-account.visualstudio.com/project/_git/repo.git');
  assert.equal(
    provider.webUrl(ctx, '/sampleDirectory/sampleTestFile.txt', 123),
    `https://test-account.visualstudio.com/project/_git/repo?version=GB${SHA}&path=%2FsampleDirectory%2FsampleTestFile.txt&line=123`
  );
}

// 自定义 provider
{
  const options = {
    ...baseOptions,
    providerType: 'custom',
    customProviderPath: 'https://git.example.com/repos/'
  };
  const provider = resolveProvider(parseGitUrl('https://git.example.com/user/repo.git'), options);
  const ctx = context('https://git.example.com/user/repo.git', {
    providerType: 'custom',
    customProviderPath: 'https://git.example.com/repos/'
  });
  assert.equal(
    provider.webUrl(ctx, '/a.txt', 12),
    `https://git.example.com/repos/user/repo/+/${SHA}/a.txt#12`
  );
}

// 强制 providerType 覆盖域名识别
{
  const options = { ...baseOptions, providerType: 'gitlab' };
  const provider = resolveProvider(
    parseGitUrl('https://gitlab.mycompany.com/user/repo.git'),
    options
  );
  const ctx = context('https://gitlab.mycompany.com/user/repo.git', { providerType: 'gitlab' });
  assert.equal(
    provider.webUrl(ctx, '/a.txt'),
    `https://gitlab.mycompany.com/user/repo/blob/${SHA}/a.txt`
  );
}

// 未知服务商
assert.throws(
  () => resolveProvider(parseGitUrl('https://unknown.example.com/user/repo.git'), baseOptions),
  /unknown Provider/
);

// --- fsPathFromArgs：命令参数的多种形态 ---
// 命令面板 / 快捷键：不带参数
assert.equal(fsPathFromArgs(undefined), undefined);
// explorer/context：传 Uri
assert.equal(
  fsPathFromArgs({ scheme: 'file', fsPath: '/repo/src/app.ts' }),
  '/repo/src/app.ts'
);
// 非 file 协议没有磁盘路径
assert.equal(
  fsPathFromArgs({ scheme: 'untitled', fsPath: 'Untitled-1' }),
  undefined
);
assert.equal(fsPathFromArgs({ scheme: 'git', fsPath: '/repo/src/app.ts' }), undefined);
// 多选时传 Uri 数组
assert.equal(
  fsPathFromArgs([
    { scheme: 'untitled', fsPath: 'Untitled-1' },
    { scheme: 'file', fsPath: '/repo/src/app.ts' }
  ]),
  '/repo/src/app.ts'
);
// 旧形态 { fsPath }
assert.equal(fsPathFromArgs({ fsPath: '/repo/src/app.ts' }), '/repo/src/app.ts');

console.log('GitHub 链接纯函数自测通过');
