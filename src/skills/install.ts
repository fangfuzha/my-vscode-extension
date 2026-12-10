/**
 * skill 的落盘：复制到标准技能目录，并写一个标记文件。
 *
 * 目标目录默认是 ~/.agents/skills/<name>/（agentskills.io 的通用个人技能目录）。
 * 每个由本扩展安装的技能目录里都会带一个标记文件，
 * 用来区分「这是本扩展装的」和「用户自己放的」——
 * 更新与移除只对带标记的目录动手，绝不误伤用户手写的技能。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { MANAGED_BY, MARKER_FILE, SkillMarker } from './types';

/** 个人技能根目录：~/.agents/skills（agentskills.io 的通用位置）。 */
export function skillsRoot(): string {
  return path.join(os.homedir(), '.agents', 'skills');
}

/** 某个 skill 的安装目录。 */
export function skillDirectory(name: string): string {
  return path.join(skillsRoot(), name);
}

/** 读取标记文件；不是本扩展装的就返回 undefined。 */
export async function readMarker(directory: string): Promise<SkillMarker | undefined> {
  try {
    const raw = await fs.readFile(path.join(directory, MARKER_FILE), 'utf8');
    const marker = JSON.parse(raw) as SkillMarker;
    return marker?.managedBy === MANAGED_BY ? marker : undefined;
  } catch {
    return undefined;
  }
}

/** 写标记文件。 */
export async function writeMarker(directory: string, marker: SkillMarker): Promise<void> {
  await fs.writeFile(
    path.join(directory, MARKER_FILE),
    JSON.stringify(marker, null, 2) + '\n',
    'utf8'
  );
}

/** 在目录树里找 SKILL.md（最多往下找三层），用于给出像样的错误提示。 */
export async function findSkillFiles(root: string, depth = 3): Promise<string[]> {
  const found: string[] = [];
  async function walk(current: string, level: number): Promise<void> {
    if (level > depth) {
      return;
    }
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name === '.git') {
        continue;
      }
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full, level + 1);
      } else if (entry.name === 'SKILL.md') {
        found.push(full);
      }
    }
  }
  await walk(root, 0);
  return found;
}

/**
 * 把 skill 目录安装到标准位置。
 *
 * 同名目录已存在且是本扩展装的就直接覆盖；不是本扩展装的就不动它，
 * 避免覆盖用户手写的同名技能。
 */
export async function installSkillDirectory(
  source: string,
  name: string,
  marker: SkillMarker
): Promise<{ installed: boolean; reason?: string }> {
  const target = skillDirectory(name);
  const existing = await readMarker(target).catch(() => undefined);
  if (existing === undefined) {
    const exists = await fs
      .stat(target)
      .then(() => true)
      .catch(() => false);
    if (exists) {
      // 同名目录不是本扩展装的：不碰它
      return { installed: false, reason: 'target-exists' };
    }
  }

  await fs.rm(target, { recursive: true, force: true });
  await fs.mkdir(target, { recursive: true });
  await fs.cp(source, target, {
    recursive: true,
    filter: (src) => path.basename(src) !== '.git'
  });
  await writeMarker(target, marker);
  return { installed: true };
}

/**
 * 卸载技能。
 *
 * 只有目录里带本扩展的标记时才删；否则拒绝并说明原因。
 */
export async function uninstallSkillDirectory(name: string): Promise<boolean> {
  const target = skillDirectory(name);
  const marker = await readMarker(target);
  if (!marker) {
    return false;
  }
  await fs.rm(target, { recursive: true, force: true });
  return true;
}

/** 判断某个技能是否已经装好。 */
export async function isSkillInstalled(name: string): Promise<boolean> {
  const marker = await readMarker(skillDirectory(name));
  return Boolean(marker);
}
