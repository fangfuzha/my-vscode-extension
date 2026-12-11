/**
 * Skill 来源链接解析。
 *
 * 这一层是纯函数：不碰文件系统、不跑 git，便于单测。
 *
 * 支持的写法：
 * - 仓库主页：https://github.com/owner/repo、https://github.com/owner/repo.git
 * - 子目录：https://github.com/owner/repo/tree/<branch>/<path>
 * - GitLab 子目录：https://gitlab.com/owner/repo/-/tree/<branch>/<path>
 * - SSH：git@host:owner/repo.git、ssh://git@host/owner/repo.git
 */
import * as path from 'node:path';

/** scp 风格：git@github.com:owner/repo.git。 */
const SCP_LIKE = /^(?:([^@/]+)@)?([^:/]+):(.+)$/;

/** 带协议的写法。 */
const SCHEME_LIKE = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i;

/** tree 段：GitHub 用 owner/repo/tree/...，GitLab 用 owner/repo/-/tree/...。 */
const TREE_SEGMENT = /^tree$/;

/** 解析出来的来源。 */
export interface SkillSource {
  /** 交给 git clone 的仓库地址。 */
  repo: string;
  /** 仓库内的子目录，空表示仓库根。 */
  subdir: string;
  /** 分支或 tag，空表示默认分支。 */
  branch: string;
  /** 主机名。 */
  host: string;
  /** 仓库路径里的 owner 部分。 */
  owner: string;
  /** 仓库名（不含 .git）。 */
  repoName: string;
}

/** 去掉末尾的 .git。 */
function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, '');
}

/**
 * 解析 skill 来源链接。
 *
 * 解析不出来时返回 undefined，由调用方给出提示。
 */
export function parseSkillSource(input: string): SkillSource | undefined {
  const raw = input.trim();
  if (!raw) {
    return undefined;
  }

  const scheme = SCHEME_LIKE.exec(raw);
  if (scheme) {
    const protocol = scheme[1].toLowerCase();
    const rest = scheme[2];
    const slash = rest.indexOf('/');
    const authority = slash === -1 ? rest : rest.slice(0, slash);
    const path = slash === -1 ? '' : rest.slice(slash + 1);

    const at = authority.lastIndexOf('@');
    const host = at === -1 ? authority : authority.slice(at + 1);

    const segments = path.split('/').filter(Boolean);
    if (segments.length < 2) {
      return undefined;
    }

    // 找 tree 段：GitHub 是 tree，GitLab 是 - / tree
    let treeIndex = segments.findIndex((segment) => TREE_SEGMENT.test(segment));
    if (treeIndex === -1 && segments[segments.length - 2] === '-') {
      const candidate = segments.length - 3;
      if (candidate >= 0 && TREE_SEGMENT.test(segments[candidate])) {
        treeIndex = candidate;
      }
    }

    let repoSegments = segments;
    let branch = '';
    let subdir = '';
    // tree 段必须落在 owner/repo 之后，而且后面还要有分支名
    if (treeIndex >= 2 && segments.length > treeIndex + 1) {
      repoSegments = segments.slice(0, treeIndex);
      // GitLab 的写法是 owner/repo/-/tree/...，那个 "-" 不是仓库路径的一部分
      if (repoSegments[repoSegments.length - 1] === '-') {
        repoSegments = repoSegments.slice(0, -1);
      }
      branch = segments[treeIndex + 1] ?? '';
      subdir = segments.slice(treeIndex + 2).join('/');
    }

    const owner = repoSegments.slice(0, -1).join('/');
    const repoName = stripGitSuffix(repoSegments[repoSegments.length - 1]);
    if (!owner || !repoName) {
      return undefined;
    }

    return {
      repo: protocol + '://' + authority + '/' + repoSegments.join('/'),
      subdir,
      branch,
      host,
      owner,
      repoName
    };
  }

  // scp 风格：git@host:owner/repo.git
  const scp = SCP_LIKE.exec(raw);
  if (scp) {
    const host = scp[2];
    const segments = scp[3].split('/').filter(Boolean);
    if (segments.length < 2) {
      return undefined;
    }
    const owner = segments.slice(0, -1).join('/');
    const repoName = stripGitSuffix(segments[segments.length - 1]);
    if (!owner || !repoName) {
      return undefined;
    }
    return {
      repo: raw,
      subdir: '',
      branch: '',
      host,
      owner,
      repoName
    };
  }

  return undefined;
}

/** SKILL.md frontmatter 里允许的 name：小写字母、数字、连字符。 */
const SKILL_NAME = /^[a-z0-9-]{1,64}$/;

/** 判断 name 是否合法（不合法会导致 Copilot 静默不加载）。 */
export function isValidSkillName(name: string): boolean {
  return SKILL_NAME.test(name);
}

/**
 * 解析 SKILL.md 的 YAML frontmatter。
 *
 * 只取 name 与 description 两个字段，不引入 YAML 依赖：
 * frontmatter 的格式在 skill 规范里是固定的「key: value」列表。
 */
export function parseSkillFrontmatter(
  content: string
): { name?: string; description?: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) {
    return {};
  }
  const lines = match[1].split(/\r?\n/);
  const result: { name?: string; description?: string } = {};

  for (let index = 0; index < lines.length; index += 1) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(lines[index]);
    if (!field) {
      continue;
    }
    const key = field[1].toLowerCase();
    if (key !== 'name' && key !== 'description') {
      continue;
    }

    let value = field[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length > 1) ||
      (value.startsWith("'") && value.endsWith("'") && value.length > 1)
    ) {
      value = value.slice(1, -1);
    } else if (value === '>' || value === '|' || value === '>-' || value === '|-') {
      // YAML 块标量：正文在后面缩进的若干行里
      const folded = value.startsWith('>');
      const parts: string[] = [];
      let cursor = index + 1;
      while (cursor < lines.length && (/^\s+\S/.test(lines[cursor]) || !lines[cursor].trim())) {
        if (lines[cursor].trim()) {
          parts.push(lines[cursor].trim());
        }
        cursor += 1;
      }
      value = parts.join(folded ? ' ' : '\n');
      index = cursor - 1;
    }

    if (key === 'name') {
      result.name = value;
    } else {
      result.description = value;
    }
  }
  return result;
}

/** 仓库扫描出的 skill 候选（批量导入的 QuickPick 数据源）。 */
export interface SkillCandidate {
  /** 仓库内相对目录，空串表示仓库根。 */
  subdir: string;
  /** frontmatter 里的 name；缺失时 undefined。 */
  name?: string;
  /** frontmatter 里的 description，仅展示用。 */
  description?: string;
  /** 是否可导入（QuickPick 里 disabled 由它决定）。 */
  valid: boolean;
  /** 不可导入的原因，valid 为 true 时不填。 */
  reason?: string;
}

/**
 * 把 findSkillFiles 找到的 SKILL.md 解析成候选列表。
 *
 * 纯函数：不碰 vscode、不自己读文件，读取动作由调用方注入，
 * 便于单测覆盖。foundFiles 是绝对路径，cloneDir 是克隆根目录。
 */
export async function buildSkillCandidates(
  foundFiles: string[],
  cloneDir: string,
  readFile: (file: string) => string | Promise<string>
): Promise<SkillCandidate[]> {
  const candidates: SkillCandidate[] = [];
  const seen = new Set<string>();

  for (const file of foundFiles) {
    const relativeDir = path.relative(cloneDir, path.dirname(file));
    const subdir = relativeDir.split(path.sep).join('/');
    if (seen.has(subdir)) {
      continue;
    }
    seen.add(subdir);

    const directoryName = subdir ? path.basename(subdir) : path.basename(cloneDir);
    const content = await readFile(file);
    const frontmatter = parseSkillFrontmatter(content);

    let valid = true;
    let reason: string | undefined;
    if (!frontmatter.name) {
      valid = false;
      reason = 'SKILL.md has no name field.';
    } else if (!isValidSkillName(frontmatter.name)) {
      valid = false;
      reason = 'Invalid skill name "' + frontmatter.name + '". Use lowercase letters, numbers and hyphens only.';
    } else if (frontmatter.name !== directoryName) {
      valid = false;
      reason = 'Skill name "' + frontmatter.name + '" does not match its directory name "' + directoryName + '".';
    }

    candidates.push({
      subdir,
      name: frontmatter.name,
      description: frontmatter.description,
      valid,
      ...(reason ? { reason } : {})
    });
  }

  candidates.sort((a, b) => a.subdir.localeCompare(b.subdir));
  return candidates;
}
