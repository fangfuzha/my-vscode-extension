/**
 * git 命令行封装。
 *
 * 只做「拉取」这一件事，不解析 git 自己的配置：
 * - ls-remote 用来判断远端有没有新 commit（任意 host、SSH 链接都能用）
 * - clone / fetch 用来把 skill 内容取下来
 *
 * 走 git CLI 而不是自己实现协议，是为了让 SSH 密钥、credential helper、
 * 代理等全部沿用用户自己的 git 环境。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);

/** 执行一条 git 命令，返回标准输出。 */
export async function git(args: string[], cwd?: string): Promise<string> {
  const result = await exec('git', args, {
    cwd,
    timeout: 180_000,
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true
  });
  return result.stdout;
}

/**
 * 取远端某个引用的 commit。
 *
 * branch 为空时取远端默认分支（HEAD）。
 * 找不到时返回 undefined，调用方按「无法判断是否有更新」处理。
 */
export async function lsRemoteCommit(
  repo: string,
  branch?: string
): Promise<string | undefined> {
  const args = ['ls-remote', repo];
  if (branch) {
    args.push(branch, 'refs/heads/' + branch, 'refs/tags/' + branch);
  } else {
    args.push('HEAD');
  }

  const stdout = await git(args);
  for (const line of stdout.split('\n')) {
    const parts = line.trim().split(/\s+/);
    const sha = parts[0];
    const ref = parts[1];
    if (!sha || !ref) {
      continue;
    }
    if (!branch) {
      if (ref === 'HEAD') {
        return sha;
      }
      continue;
    }
    if (
      ref === branch ||
      ref === 'refs/heads/' + branch ||
      ref === 'refs/tags/' + branch
    ) {
      return sha;
    }
  }
  return undefined;
}

/** 浅克隆到指定目录。 */
export async function cloneRepo(
  repo: string,
  branch: string,
  destination: string
): Promise<void> {
  const args = ['clone', '--depth', '1'];
  if (branch) {
    args.push('--branch', branch);
  }
  args.push('--', repo, destination);
  await git(args);
}

/** 取本地克隆的当前 commit。 */
export async function currentCommit(directory: string): Promise<string | undefined> {
  try {
    return (await git(['rev-parse', 'HEAD'], directory)).trim();
  } catch {
    return undefined;
  }
}

/**
 * 更新本地克隆并返回新的 commit。
 *
 * 用 fetch + reset --hard 而不是 pull：浅克隆下 pull 容易产生冲突，
 * 而我们要的就是「直接对齐远端」。
 */
export async function updateRepo(
  directory: string,
  branch: string
): Promise<string | undefined> {
  await git(['fetch', '--depth', '1', 'origin', branch || 'HEAD'], directory);
  await git(['reset', '--hard', 'FETCH_HEAD'], directory);
  return currentCommit(directory);
}
