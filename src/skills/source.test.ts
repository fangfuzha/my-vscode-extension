/**
 * src/skills/source.ts 的单元测试：链接解析、frontmatter 解析、name 合法性。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  isValidSkillName,
  parseSkillFrontmatter,
  parseSkillSource
} from './source';

test('parseSkillSource：仓库主页', () => {
  const source = parseSkillSource('https://github.com/owner/repo');
  assert.deepEqual(source, {
    repo: 'https://github.com/owner/repo',
    subdir: '',
    branch: '',
    host: 'github.com',
    owner: 'owner',
    repoName: 'repo'
  });
});

test('parseSkillSource：带 .git 的仓库主页', () => {
  const source = parseSkillSource('https://github.com/owner/repo.git');
  assert.equal(source?.repoName, 'repo');
  // repo 字段保留 .git 后缀（git clone 两种写法都接受）
  assert.equal(source?.repo, 'https://github.com/owner/repo.git');
});

test('parseSkillSource：tree 子目录', () => {
  const source = parseSkillSource('https://github.com/owner/repo/tree/main/skills/foo');
  assert.deepEqual(source, {
    repo: 'https://github.com/owner/repo',
    subdir: 'skills/foo',
    branch: 'main',
    host: 'github.com',
    owner: 'owner',
    repoName: 'repo'
  });
});

test('parseSkillSource：分支名含斜杠（当前按单段解析）', () => {
  // 现状：segments 按 / 切分后 branch 只取 tree 后的第一段，
  // 含斜杠的分支名会被拆成 branch + subdir 的一部分，记录为已知限制。
  const source = parseSkillSource(
    'https://github.com/owner/repo/tree/feature/x/skills/foo'
  );
  assert.equal(source?.branch, 'feature');
  assert.equal(source?.subdir, 'x/skills/foo');
});

test('parseSkillSource：GitLab 的 -/tree/ 写法', () => {
  const source = parseSkillSource(
    'https://gitlab.com/owner/repo/-/tree/main/skills/foo'
  );
  assert.deepEqual(source, {
    repo: 'https://gitlab.com/owner/repo',
    subdir: 'skills/foo',
    branch: 'main',
    host: 'gitlab.com',
    owner: 'owner',
    repoName: 'repo'
  });
});

test('parseSkillSource：GitLab 分支名含斜杠（当前按单段解析）', () => {
  const source = parseSkillSource(
    'https://gitlab.com/owner/repo/-/tree/fix/a/skills/foo'
  );
  assert.equal(source?.branch, 'fix');
  assert.equal(source?.subdir, 'a/skills/foo');
});

test('parseSkillSource：SSH scp 风格', () => {
  const source = parseSkillSource('git@github.com:owner/repo.git');
  assert.deepEqual(source, {
    repo: 'git@github.com:owner/repo.git',
    subdir: '',
    branch: '',
    host: 'github.com',
    owner: 'owner',
    repoName: 'repo'
  });
});

test('parseSkillSource：SSH ssh:// 风格', () => {
  const source = parseSkillSource('ssh://git@gitlab.com/owner/repo.git');
  assert.equal(source?.host, 'gitlab.com');
  assert.equal(source?.repoName, 'repo');
});

test('parseSkillSource：无法解析的输入返回 undefined', () => {
  assert.equal(parseSkillSource(''), undefined);
  assert.equal(parseSkillSource('   '), undefined);
  assert.equal(parseSkillSource('not a url'), undefined);
  assert.equal(parseSkillSource('https://github.com/onlyowner'), undefined);
});

test('isValidSkillName：小写字母、数字、连字符，长度 1-64', () => {
  assert.equal(isValidSkillName('my-skill'), true);
  assert.equal(isValidSkillName('skill123'), true);
  assert.equal(isValidSkillName('a'), true);
  assert.equal(isValidSkillName('a'.repeat(64)), true);
  assert.equal(isValidSkillName('My-Skill'), false);
  assert.equal(isValidSkillName('my_skill'), false);
  assert.equal(isValidSkillName('my skill'), false);
  assert.equal(isValidSkillName(''), false);
  assert.equal(isValidSkillName('a'.repeat(65)), false);
});

test('parseSkillFrontmatter：简单 key: value', () => {
  const result = parseSkillFrontmatter('---\nname: demo\ndescription: does things\n---\nbody');
  assert.equal(result.name, 'demo');
  assert.equal(result.description, 'does things');
});

test('parseSkillFrontmatter：description: > 块标量不再解析成 ">”', () => {
  const content = [
    '---',
    'name: demo',
    'description: >',
    '  This is a long',
    '  description that folds.',
    '---',
    'body'
  ].join('\n');
  const result = parseSkillFrontmatter(content);
  assert.equal(result.description, 'This is a long description that folds.');
});

test('parseSkillFrontmatter：description: | 块标量按换行拼接', () => {
  const content = [
    '---',
    'name: demo',
    'description: |',
    '  line one',
    '  line two',
    '---',
    'body'
  ].join('\n');
  const result = parseSkillFrontmatter(content);
  assert.equal(result.description, 'line one\nline two');
});

test('parseSkillFrontmatter：description: >- 折叠并去尾随空白', () => {
  const content = [
    '---',
    'name: demo',
    'description: >-',
    '  folded',
    '  text',
    '---',
    'body'
  ].join('\n');
  assert.equal(parseSkillFrontmatter(content).description, 'folded text');
});

test('parseSkillFrontmatter：description: |- 保留换行', () => {
  const content = [
    '---',
    'name: demo',
    'description: |-',
    '  literal',
    '  lines',
    '---',
    'body'
  ].join('\n');
  assert.equal(parseSkillFrontmatter(content).description, 'literal\nlines');
});

test('parseSkillFrontmatter：双引号只去最外层引号', () => {
  const result = parseSkillFrontmatter('---\nname: "quoted"\ndescription: "a \\"b\\""\n---\n');
  assert.equal(result.name, 'quoted');
  // 现状：不处理转义，内层 \\" 原样保留，记录为已知限制
  assert.equal(result.description, 'a \\"b\\"');
});

test('parseSkillFrontmatter：无 frontmatter 返回空对象', () => {
  assert.deepEqual(parseSkillFrontmatter('just body'), {});
});

test('parseSkillFrontmatter：块标量后紧跟非缩进行即终止', () => {
  const content = [
    '---',
    'name: demo',
    'description: >',
    '  folded',
    'other: value',
    '---',
    'body'
  ].join('\n');
  const result = parseSkillFrontmatter(content);
  assert.equal(result.description, 'folded');
});