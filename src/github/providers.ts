/**
 * Git 托管服务商（provider）适配层。
 *
 * URL 形态与上游扩展 ziyasal/vscode-open-in-github 保持一致：
 * - GitHub       /blob/<ref><path>            行号 #L12 / #L12-L20
 * - GitLab       /blob/<ref><path>            行号 #L12
 * - Gitea        /src/branch/<ref><path>      行号 #L12
 * - Bitbucket    /src/<sha><path>             行号 #<file>-12
 * - VisualStudio ?version=GB<ref>&path=&line=
 * - 自定义       <customProviderPath>/<blobPath>/<ref><path>
 *
 * 这一层是纯函数：不读配置、不碰文件系统，配置由调用方注入，便于单测。
 */
import path from 'path';

import { GitUrl, stripGitSuffix, toWebBase } from './remote';

/** provider 相关配置，取自管理面板。 */
export interface ProviderOptions {
  /** provider 类型：unknown / github / gitlab / gitea / bitbucket / visualstudio.com / custom。 */
  providerType: string;
  /** 浏览器访问协议，https 或 http。 */
  providerProtocol: string;
  /** 自建 GitHub 域名。 */
  gitHubDomain: string;
  /** 自建 Gitea 域名。 */
  giteaDomain: string;
  /** URL 里是否使用提交 SHA 而不是分支名（Gitea 的 commit/ 与 branch/ 路径之分）。 */
  useCommitShaInUrl: boolean;
  /** 只有编辑器里有选区时才在链接里带行号。 */
  requireSelectionForLines: boolean;
  /** 自定义 provider 的站点根路径。 */
  customProviderPath: string;
  /** 自定义 provider 里连接仓库路径与文件路径的片段。 */
  customBlobPath: string;
  /** 自定义 provider 的行号前缀。 */
  customLinePrefix: string;
  /** 拉取请求的目标分支。 */
  defaultPullRequestBranch: string;
  /** 自定义 provider 是否始终指向默认分支。 */
  alwaysOpenInDefaultBranch: boolean;
}

/** 生成链接所需的上下文。 */
export interface LinkContext {
  /** 解析出来的仓库地址。 */
  gitUrl: GitUrl;
  /** 当前 HEAD 的提交 SHA。网页链接锚定到它，与上游行为一致。 */
  sha: string;
  /** 当前分支名。拉取请求链接用它。 */
  branch: string;
  /** provider 配置。 */
  options: ProviderOptions;
}

/** 一个 provider 能生成的两种链接。 */
export interface GitProvider {
  /** 文件（或仓库根）在网页上的地址。 */
  webUrl(context: LinkContext, filePath: string, line?: number, endLine?: number): string;
  /** 新建拉取请求页面的地址。 */
  prUrl(context: LinkContext): string;
}

/** 各 provider 共享的基类。 */
abstract class BaseProvider implements GitProvider {
  constructor(protected readonly options: ProviderOptions) {}

  /** 浏览器可访问的仓库根地址。 */
  baseUrl(gitUrl: GitUrl): string {
    return toWebBase(gitUrl, this.options.providerProtocol);
  }

  abstract webUrl(context: LinkContext, filePath: string, line?: number, endLine?: number): string;

  abstract prUrl(context: LinkContext): string;
}

/** GitHub / GitHub Enterprise。 */
class GitHubProvider extends BaseProvider {
  webUrl(context: LinkContext, filePath: string, line?: number, endLine?: number): string {
    const base = this.baseUrl(context.gitUrl);
    if (filePath) {
      // 单行只写 #L12，多行写成 #L12-L20（与上游一致）。
      return (
        `${base}/blob/${context.sha}${filePath}` +
        (line ? '#L' + line : '') +
        (endLine && endLine !== line ? '-L' + endLine : '')
      );
    }
    return `${base}/tree/${context.sha}`;
  }

  prUrl(context: LinkContext): string {
    return `${this.baseUrl(context.gitUrl)}/pull/new/${context.branch}`;
  }
}

/** GitLab。 */
class GitLabProvider extends BaseProvider {
  webUrl(context: LinkContext, filePath: string, line?: number): string {
    const base = this.baseUrl(context.gitUrl);
    if (filePath) {
      return `${base}/blob/${context.sha}${filePath}` + (line ? '#L' + line : '');
    }
    return `${base}/tree/${context.sha}`;
  }

  prUrl(): string {
    throw new Error("Doesn't support Merge Request from URL in GitLab yet");
  }
}

/** Gitea。 */
class GiteaProvider extends BaseProvider {
  webUrl(context: LinkContext, filePath: string, line?: number): string {
    const base = this.baseUrl(context.gitUrl);
    const blobPath = this.options.useCommitShaInUrl
      ? `commit/${context.sha}`
      : `branch/${context.sha}`;
    if (filePath) {
      return `${base}/src/${blobPath}${filePath}` + (line ? '#L' + line : '');
    }
    return `${base}/src/${blobPath}`;
  }

  prUrl(): string {
    throw new Error("Doesn't support Merge Request from URL in Gitea yet");
  }
}

/** Bitbucket。 */
class BitbucketProvider extends BaseProvider {
  webUrl(context: LinkContext, filePath: string, line?: number): string {
    const base = this.baseUrl(context.gitUrl);
    if (filePath) {
      const fileName = path.basename(filePath);
      return (
        `${base}/src/${context.sha}${filePath}` +
        (line ? '#' + fileName + '-' + line : '')
      );
    }
    return `${base}/src/${context.sha}`;
  }

  prUrl(context: LinkContext): string {
    const base = this.baseUrl(context.gitUrl);
    const repo = base.replace('https://bitbucket.org/', '');
    return (
      `${base}/pull-requests/new?source=${repo}%3A%3A${context.branch}` +
      `&dest=${repo}%3A%3A${this.options.defaultPullRequestBranch}`
    );
  }
}

/** VisualStudio.com。 */
class VisualStudioProvider extends BaseProvider {
  baseUrl(gitUrl: GitUrl): string {
    return 'https://' + gitUrl.host + stripGitSuffix(gitUrl.pathname);
  }

  webUrl(context: LinkContext, filePath: string, line?: number): string {
    const base = this.baseUrl(context.gitUrl);
    const query: Record<string, string | number> = { version: 'GB' + context.sha };
    if (filePath) {
      query.path = filePath;
    }
    if (line) {
      query.line = line;
    }
    return `${base}?${toQuery(query)}`;
  }

  prUrl(): string {
    throw new Error("Doesn't support Merge Request from URL in VisualStudio.com yet");
  }
}

/** 自建站点，路径结构由配置决定。 */
class CustomProvider extends BaseProvider {
  baseUrl(gitUrl: GitUrl): string {
    // 站点根路径允许以 / 结尾，这里统一去掉，避免拼出双斜杠。
    const root = this.options.customProviderPath.replace(/\/+$/, '');
    return root + stripGitSuffix(gitUrl.pathname);
  }

  webUrl(context: LinkContext, filePath: string, line?: number): string {
    const base = this.baseUrl(context.gitUrl);
    if (filePath) {
      const lineUrl = line ? `${this.options.customLinePrefix}${line}` : '';
      const branchPath = this.options.alwaysOpenInDefaultBranch
        ? this.options.defaultPullRequestBranch
        : context.sha;
      return `${base}/${this.options.customBlobPath}/${branchPath}${filePath}${lineUrl}`;
    }
    return `${base}/tree/${context.sha}`;
  }

  prUrl(): string {
    throw new Error("Doesn't support Merge Request from URL in custom git repo yet");
  }
}

/** 按 Node 的 querystring 规则拼查询串。 */
function toQuery(query: Record<string, string | number>): string {
  return Object.entries(query)
    .map(([key, value]) => key + '=' + encodeURIComponent(String(value)))
    .join('&');
}

/**
 * 按域名与配置选出 provider。
 *
 * 先按域名精确匹配；匹配不上时，若配置里的 providerType 是该域名的一部分，
 * 也用这个 provider（自建 GitLab / Gitea 就靠这条规则）。
 */
export function resolveProvider(gitUrl: GitUrl, options: ProviderOptions): GitProvider {
  const providers: [string, new (opts: ProviderOptions) => GitProvider][] = [
    [options.gitHubDomain, GitHubProvider],
    ['gitlab.com', GitLabProvider],
    [options.giteaDomain, GiteaProvider],
    ['bitbucket.org', BitbucketProvider],
    ['visualstudio.com', VisualStudioProvider],
    ['custom', CustomProvider]
  ];

  // providerType 为 unknown / 空时不参与子串匹配，避免误判。
  const forced =
    options.providerType && options.providerType !== 'unknown'
      ? options.providerType
      : '';

  for (const [domain, factory] of providers) {
    // 域名精确匹配：完整域名或去掉子域名的主域名。
    if (domain === gitUrl.host || domain === gitUrl.source) {
      return new factory(options);
    }
    // 强制指定类型时按子串匹配，自建 GitLab / Gitea 靠这条规则。
    if (forced && domain.indexOf(forced) > -1) {
      return new factory(options);
    }
  }

  throw new Error('unknown Provider');
}
