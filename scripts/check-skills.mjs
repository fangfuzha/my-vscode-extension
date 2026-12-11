// 校验 src/skills/ 下的纯函数：来源链接解析与 SKILL.md frontmatter 解析。
// 用法：pnpm run compile && node scripts/check-skills.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 直接跑 tsc 的编译产物，避免在脚本里手写 TypeScript 转译。
const { parseSkillSource, parseSkillFrontmatter, isValidSkillName, buildSkillCandidates } = await import(
  pathToFileURL(path.join(root, 'out', 'skills', 'source.js')).href
);

// --- 仓库主页 ---
{
  const source = parseSkillSource('https://github.com/owner/repo');
  assert.equal(source.repo, 'https://github.com/owner/repo');
  assert.equal(source.subdir, '');
  assert.equal(source.branch, '');
  assert.equal(source.host, 'github.com');
  assert.equal(source.owner, 'owner');
  assert.equal(source.repoName, 'repo');
}

// 带 .git 后缀
{
  const source = parseSkillSource('https://github.com/owner/repo.git');
  assert.equal(source.repo, 'https://github.com/owner/repo.git');
  assert.equal(source.repoName, 'repo');
}

// --- 子目录链接 ---
{
  const source = parseSkillSource(
    'https://github.com/owner/repo/tree/main/skills/demo'
  );
  assert.equal(source.repo, 'https://github.com/owner/repo');
  assert.equal(source.branch, 'main');
  assert.equal(source.subdir, 'skills/demo');
  assert.equal(source.repoName, 'repo');
}

// 只有分支没有子目录
{
  const source = parseSkillSource('https://github.com/owner/repo/tree/dev');
  assert.equal(source.branch, 'dev');
  assert.equal(source.subdir, '');
}

// GitLab 的 /-/tree/ 写法
{
  const source = parseSkillSource(
    'https://gitlab.com/owner/repo/-/tree/main/skills/demo'
  );
  assert.equal(source.repo, 'https://gitlab.com/owner/repo');
  assert.equal(source.branch, 'main');
  assert.equal(source.subdir, 'skills/demo');
}

// 仓库名恰好叫 tree 时不能误判
{
  const source = parseSkillSource('https://github.com/owner/tree');
  assert.equal(source.repo, 'https://github.com/owner/tree');
  assert.equal(source.subdir, '');
  assert.equal(source.repoName, 'tree');
}

// --- SSH ---
{
  const source = parseSkillSource('git@github.com:owner/repo.git');
  assert.equal(source.repo, 'git@github.com:owner/repo.git');
  assert.equal(source.host, 'github.com');
  assert.equal(source.owner, 'owner');
  assert.equal(source.repoName, 'repo');
  assert.equal(source.subdir, '');
}

{
  const source = parseSkillSource('ssh://git@git.example.com:2222/owner/repo.git');
  assert.equal(source.host, 'git.example.com:2222');
  assert.equal(source.owner, 'owner');
  assert.equal(source.repoName, 'repo');
}

// --- 解析不出来 ---
assert.equal(parseSkillSource(''), undefined);
assert.equal(parseSkillSource('   '), undefined);
assert.equal(parseSkillSource('https://github.com/owner'), undefined);
assert.equal(parseSkillSource('not a url'), undefined);

// --- frontmatter ---
{
  const parsed = parseSkillFrontmatter(
    '---\nname: webapp-testing\ndescription: Tests web apps\n---\n\nBody'
  );
  assert.equal(parsed.name, 'webapp-testing');
  assert.equal(parsed.description, 'Tests web apps');
}

{
  const parsed = parseSkillFrontmatter('---\nname: "quoted-name"\n---\n');
  assert.equal(parsed.name, 'quoted-name');
}

// YAML 块标量：description: > 后跟缩进正文
{
  const parsed = parseSkillFrontmatter(
    '---\nname: academy-guide\ndescription: >\n  A long description that\n  spans two lines.\n---\n'
  );
  assert.equal(parsed.name, 'academy-guide');
  assert.equal(parsed.description, 'A long description that spans two lines.');
}

// 没有 frontmatter
assert.deepEqual(parseSkillFrontmatter('# just markdown\n'), {});
assert.deepEqual(parseSkillFrontmatter(''), {});

// --- name 合法性 ---
assert.equal(isValidSkillName('webapp-testing'), true);
assert.equal(isValidSkillName('skill2'), true);
assert.equal(isValidSkillName('My-Skill'), false);
assert.equal(isValidSkillName('my_skill'), false);
assert.equal(isValidSkillName('my/skill'), false);
assert.equal(isValidSkillName('a'.repeat(65)), false);

// --- 扩展自带的技能：contributes.chatSkills ---
{
  const manifest = JSON.parse(
    fs.readFileSync(path.join(root, 'package.json'), 'utf8')
  );
  const contributions = manifest.contributes?.chatSkills ?? [];
  assert.ok(contributions.length > 0, 'package.json 里没有 contributes.chatSkills');

  for (const contribution of contributions) {
    const relative = contribution.path.replace(/^\.\//, '');
    const file = path.join(root, relative);
    assert.ok(fs.existsSync(file), '贡献的技能文件不存在：' + relative);

    // 父目录名必须与 SKILL.md 里的 name 一致，否则 Copilot 会静默不加载
    const directoryName = path.basename(path.dirname(file));
    const content = fs.readFileSync(file, 'utf8');
    const frontmatter = parseSkillFrontmatter(content);
    assert.equal(frontmatter.name, directoryName, relative + ' 的 name 与目录名不一致');
    assert.ok(isValidSkillName(frontmatter.name ?? ''), relative + ' 的 name 不合法');
    assert.ok(frontmatter.description, relative + ' 缺少 description');

    // 必须随包发布，否则装完的扩展里没有这个技能
    assert.ok(
      (manifest.files ?? []).some((pattern) => pattern === 'skills/**'),
      'package.json 的 files 里没有 skills/**，技能不会打进 vsix'
    );
  }
}

// --- 批量导入候选解析（buildSkillCandidates，纯函数）---
const read = (content) => () => content;
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');

  // 根目录的合法 skill：name 必须与克隆目录名一致
  const candidates = await buildSkillCandidates(
    [path.join(cloneDir, 'SKILL.md')],
    cloneDir,
    read('---\nname: repo\ndescription: Root skill\n---\n')
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].subdir, '');
  assert.equal(candidates[0].name, 'repo');
  assert.equal(candidates[0].description, 'Root skill');
  assert.equal(candidates[0].valid, true);
  assert.equal(candidates[0].reason, undefined);
}

// 嵌套子目录：subdir 用 / 分隔，name 与所在目录名一致
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [path.join(cloneDir, 'skills', 'demo', 'SKILL.md')],
    cloneDir,
    read('---\nname: demo\ndescription: A demo skill\n---\n')
  );
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].subdir, 'skills/demo');
  assert.equal(candidates[0].name, 'demo');
  assert.equal(candidates[0].valid, true);
}

// 没有 name：不可导入且带原因
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [path.join(cloneDir, 'skills', 'noname', 'SKILL.md')],
    cloneDir,
    read('---\ndescription: No name here\n---\n')
  );
  assert.equal(candidates[0].valid, false);
  assert.equal(candidates[0].reason, 'SKILL.md has no name field.');
}

// name 不合法（大写）：不可导入
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [path.join(cloneDir, 'skills', 'Bad-Name', 'SKILL.md')],
    cloneDir,
    read('---\nname: Bad-Name\n---\n')
  );
  assert.equal(candidates[0].valid, false);
  assert.match(candidates[0].reason, /Bad-Name/);
}

// name 与目录名不一致：不可导入，原因里两个名字都有
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [path.join(cloneDir, 'skills', 'demo', 'SKILL.md')],
    cloneDir,
    read('---\nname: other-name\n---\n')
  );
  assert.equal(candidates[0].valid, false);
  assert.match(candidates[0].reason, /other-name/);
  assert.match(candidates[0].reason, /demo/);
}

// 同一 subdir 出现多个 SKILL.md：去重只留一条
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [
      path.join(cloneDir, 'skills', 'demo', 'SKILL.md'),
      path.join(cloneDir, 'skills', 'demo', 'SKILL.md')
    ],
    cloneDir,
    read('---\nname: demo\n---\n')
  );
  assert.equal(candidates.length, 1);
}

// 候选按 subdir 排序
{
  const cloneDir = path.join(root, 'tmp-scan', 'repo');
  const candidates = await buildSkillCandidates(
    [
      path.join(cloneDir, 'skills', 'zeta', 'SKILL.md'),
      path.join(cloneDir, 'SKILL.md'),
      path.join(cloneDir, 'skills', 'alpha', 'SKILL.md')
    ],
    cloneDir,
    read('---\nname: zeta\n---\n')
  );
  assert.deepEqual(
    candidates.map((item) => item.subdir),
    ['', 'skills/alpha', 'skills/zeta']
  );
}

console.log('Skill 链接与 frontmatter 解析自测通过');
