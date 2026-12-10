/**
 * Git remote 解析与仓库 URL 构造。
 *
 * 这一层是纯函数：不碰文件系统、不跑 git 命令，便于单测。
 *
 * 字段命名对齐上游扩展使用的 git-url-parse，
 * 便于逐条比对生成的 URL 是否一致。
 */

/** 解析出来的仓库地址。 */
export interface GitUrl {
  /** 协议，例如 https、http、ssh、git。 */
  protocol: string;
  /** 主机名，不含端口。 */
  host: string;
  /** 端口，URL 里没写时为 undefined。 */
  port?: string;
  /** 仓库路径，以 / 开头，保留 .git 后缀。 */
  pathname: string;
  /** 路径里除最后一段之外的部分，例如 owner，或 VisualStudio 的 project/_git。 */
  owner: string;
  /** 路径的最后一段，即仓库名。 */
  name: string;
  /** owner/name。 */
  fullName: string;
  /**
   * 去掉子域名后的主域名，取后两段，例如
   * test-account.visualstudio.com → visualstudio.com。
   * 与上游扩展使用的 git-url-parse 字段含义一致。
   */
  source: string;
}

/** scp 风格：git@github.com:owner/repo.git。 */
const SCP_LIKE = /^(?:([^@/]+)@)?([^:/]+):(.+)$/;

/** 带协议的写法：https://host/owner/repo.git、ssh://git@host:22/owner/repo.git。 */
const SCHEME_LIKE = /^([a-z][a-z0-9+.-]*):\/\/(.*)$/i;

/** 去掉路径末尾的 .git。 */
export function stripGitSuffix(value: string): string {
  return value.replace(/\.git$/i, '');
}

/**
 * 解析 git remote URL。
 *
 * 支持：
 * - git@github.com:owner/repo.git
 * - ssh://git@github.com/owner/repo.git
 * - ssh://git@github.com:22/owner/repo.git
 * - https://github.com/owner/repo.git
 * - https://token@github.com/owner/repo.git
 *
 * 解析不出来时返回 undefined，由调用方给出提示。
 */
export function parseGitUrl(remoteUrl: string): GitUrl | undefined {
  const url = remoteUrl.trim();
  if (!url) {
    return undefined;
  }

  let protocol: string;
  let authority: string;
  let path: string;

  const scheme = SCHEME_LIKE.exec(url);
  if (scheme) {
    protocol = scheme[1].toLowerCase();
    const rest = scheme[2];
    const slash = rest.indexOf('/');
    authority = slash === -1 ? rest : rest.slice(0, slash);
    path = slash === -1 ? '' : rest.slice(slash + 1);
  } else {
    const scp = SCP_LIKE.exec(url);
    if (!scp) {
      return undefined;
    }
    protocol = 'ssh';
    authority = scp[2];
    path = scp[3];
  }

  // authority 里可能带 userinfo（git@ 或 token@）。
  const at = authority.lastIndexOf('@');
  const hostPort = at === -1 ? authority : authority.slice(at + 1);

  let host = hostPort;
  let port: string | undefined;
  const colon = hostPort.lastIndexOf(':');
  if (colon > 0 && /^\d+$/.test(hostPort.slice(colon + 1))) {
    host = hostPort.slice(0, colon);
    port = hostPort.slice(colon + 1);
  }

  const pathname = '/' + path.replace(/^\/+/, '');
  const segments = stripGitSuffix(pathname).split('/').filter(Boolean);
  if (segments.length < 2) {
    return undefined;
  }

  const name = segments[segments.length - 1];
  const owner = segments.slice(0, -1).join('/');

  // 与上游的 git-url-parse 一致：source 去掉第一段子域名。
  const hostParts = host.split('.');
  const source =
    hostParts.length > 2 ? hostParts.slice(1 - hostParts.length).join('.') : host;

  return {
    protocol,
    host,
    port,
    pathname,
    owner,
    name,
    fullName: owner + '/' + name,
    source
  };
}

/**
 * 构造浏览器可访问的仓库根地址。
 *
 * protocol 决定用 https 还是 http，GitHub Enterprise 走 http 时需要它；
 * remote 里写了端口就一并带上。
 */
export function toWebBase(gitUrl: GitUrl, protocol: string): string {
  const port = gitUrl.port ? ':' + gitUrl.port : '';
  return protocol + '://' + gitUrl.host + port + stripGitSuffix(gitUrl.pathname);
}

/**
 * 构造文件在仓库里的相对路径（带前导斜杠）。
 *
 * 上游只把空白编码成 %20，其余字符原样保留，这里保持一致。
 */
export function toFilePath(relativePath: string): string {
  return '/' + relativePath.replace(/\s/g, '%20');
}
