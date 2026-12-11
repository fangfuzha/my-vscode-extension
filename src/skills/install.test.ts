/**
 * src/skills/install.ts 的单元测试：落盘与 .vscode-skill.json 标记文件规则。
 *
 * 只测不依赖网络与 git 的部分：把 HOME/USERPROFILE 指向工作区内的临时目录，
 * 测完删除，不碰真实的 ~/.agents/skills。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import {
  installSkillDirectory,
  isSkillInstalled,
  readMarker,
  skillDirectory,
  uninstallSkillDirectory,
  writeMarker
} from './install';
import { MANAGED_BY, MARKER_FILE, type SkillMarker } from './types';

/** 把 HOME 指向工作区内的临时目录，after 里删除。 */
async function withTempHome(t: { after: (fn: () => void | Promise<void>) => void }) {
  const home = await fs.mkdtemp(path.join(process.cwd(), '.tmp-test-home-'));
  const prevHome = process.env.HOME;
  const prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  t.after(async () => {
    process.env.HOME = prevHome;
    process.env.USERPROFILE = prevUserProfile;
    await fs.rm(home, { recursive: true, force: true });
  });
  return home;
}

/** 造一个假的 skill 源目录。 */
async function makeSourceDir(home: string, content: string): Promise<string> {
  const dir = path.join(home, 'source-' + Math.random().toString(36).slice(2));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'SKILL.md'), content, 'utf8');
  return dir;
}

function marker(overrides: Partial<SkillMarker> = {}): SkillMarker {
  return {
    managedBy: MANAGED_BY,
    repo: 'git@github.com:owner/repo.git',
    subdir: '',
    branch: '',
    importedAt: 1_700_000_000_000,
    ...overrides
  };
}

test('writeMarker / readMarker 往返一致', async (t) => {
  const home = await withTempHome(t);
  const dir = path.join(home, 'skill-a');
  await fs.mkdir(dir, { recursive: true });
  await writeMarker(dir, marker({ commit: 'abc123' }));
  const read = await readMarker(dir);
  assert.deepEqual(read, marker({ commit: 'abc123' }));
});

test('readMarker：目录无标记文件返回 undefined', async (t) => {
  const home = await withTempHome(t);
  const dir = path.join(home, 'skill-b');
  await fs.mkdir(dir, { recursive: true });
  assert.equal(await readMarker(dir), undefined);
});

test('readMarker：managedBy 不匹配返回 undefined', async (t) => {
  const home = await withTempHome(t);
  const dir = path.join(home, 'skill-c');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, MARKER_FILE),
    JSON.stringify({ managedBy: 'someone-else', repo: 'x' }),
    'utf8'
  );
  assert.equal(await readMarker(dir), undefined);
});

test('installSkillDirectory：全新安装并写标记', async (t) => {
  const home = await withTempHome(t);
  const source = await makeSourceDir(home, '---\nname: demo\n---\nbody');
  const result = await installSkillDirectory(source, 'demo', marker());
  assert.deepEqual(result, { installed: true });

  const target = skillDirectory('demo');
  assert.equal((await fs.readFile(path.join(target, 'SKILL.md'), 'utf8')).trim(), '---\nname: demo\n---\nbody');
  assert.deepEqual(await readMarker(target), marker());
  assert.equal(await isSkillInstalled('demo'), true);
});

test('installSkillDirectory：同名目录不是本扩展装的不覆盖', async (t) => {
  const home = await withTempHome(t);
  const source = await makeSourceDir(home, 'new content');
  const target = skillDirectory('demo');
  await fs.mkdir(target, { recursive: true });
  await fs.writeFile(path.join(target, 'SKILL.md'), 'user written', 'utf8');

  const result = await installSkillDirectory(source, 'demo', marker());
  assert.deepEqual(result, { installed: false, reason: 'target-exists' });
  assert.equal(
    (await fs.readFile(path.join(target, 'SKILL.md'), 'utf8')).trim(),
    'user written'
  );
});

test('installSkillDirectory：同名目录带标记则覆盖', async (t) => {
  const home = await withTempHome(t);
  const source = await makeSourceDir(home, 'updated content');
  const target = skillDirectory('demo');
  await fs.mkdir(target, { recursive: true });
  await writeMarker(target, marker({ commit: 'old' }));

  const result = await installSkillDirectory(source, 'demo', marker({ commit: 'new' }));
  assert.deepEqual(result, { installed: true });
  assert.equal(
    (await fs.readFile(path.join(target, 'SKILL.md'), 'utf8')).trim(),
    'updated content'
  );
  assert.equal((await readMarker(target))?.commit, 'new');
});

test('uninstallSkillDirectory：只删带标记的目录', async (t) => {
  await withTempHome(t);

  const managed = skillDirectory('managed');
  await fs.mkdir(managed, { recursive: true });
  await writeMarker(managed, marker());

  const manual = skillDirectory('manual');
  await fs.mkdir(manual, { recursive: true });
  await fs.writeFile(path.join(manual, 'SKILL.md'), 'user written', 'utf8');

  assert.equal(await uninstallSkillDirectory('managed'), true);
  assert.equal(await fs.access(managed).then(() => true, () => false), false);
  assert.equal(await isSkillInstalled('managed'), false);

  assert.equal(await uninstallSkillDirectory('manual'), false);
  assert.equal(
    (await fs.readFile(path.join(manual, 'SKILL.md'), 'utf8')).trim(),
    'user written'
  );
});

test('uninstallSkillDirectory：未安装的名称返回 false', async (t) => {
  await withTempHome(t);
  assert.equal(await uninstallSkillDirectory('never-installed'), false);
});
