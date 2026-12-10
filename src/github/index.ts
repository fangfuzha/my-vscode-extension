/**
 * 「在 GitHub 打开」模块：把当前文件（或选区）定位到 Git 托管站点上的对应位置。
 *
 * 能力与上游扩展 ziyasal/vscode-open-in-github 对齐：
 * - 支持 GitHub / GitLab / Gitea / Bitbucket / VisualStudio.com 与自定义站点
 * - 三条命令：在浏览器打开、复制链接、打开新建拉取请求页面
 * - 链接锚定到当前提交 SHA
 */
import * as vscode from 'vscode';
import * as fs from 'fs/promises';

import { SettingsStore } from '../config/store';
import { logError, logInfo } from '../logger';
import { CommandArgs, fsPathFromArgs } from './args';
import {
  findRepositoryRoot,
  getCurrentBranch,
  getFileStatus,
  getHeadCommit,
  getRemoteUrl,
  toRepoRelativePath
} from './git';
import { readProviderOptions } from './options';
import { LinkContext, ProviderOptions, resolveProvider } from './providers';
import { parseGitUrl, toFilePath } from './remote';

export interface GitHubModule {
  /** 重新读取设置。 */
  refresh: () => void;
}

/** 命令统一使用的上下文。 */
interface CommandContext {
  /** 目标文件的绝对路径。 */
  filePath: string;
  /** 起始行，1 基。 */
  line?: number;
  /** 结束行，1 基。 */
  endLine?: number;
}

/**
 * 最近一次活动的文本编辑器。
 *
 * Markdown Preview 之类的 webview 获得焦点时 `activeTextEditor` 会变成 undefined，
 * 但预览对应的源文件通常刚编辑过，用它兜底就能拿到正确的目标。
 */
let lastTextEditor: vscode.TextEditor | undefined;

/**
 * 找到可以当作用户意图的文本编辑器。
 *
 * 优先级：当前活动编辑器 → 最近一次活动的编辑器 → 任意可见的编辑器。
 * Markdown Preview 这类 webview 获得焦点时 activeTextEditor 是 undefined，
 * 这时 lastTextEditor 通常就是预览所对应的源文件编辑器。
 */
function pickTextEditor(): vscode.TextEditor | undefined {
  return (
    vscode.window.activeTextEditor ??
    lastTextEditor ??
    vscode.window.visibleTextEditors[0]
  );
}

/**
 * 从命令参数或编辑器状态取出目标文件与行号。
 *
 * 右键传了路径就以它为准（资源管理器里右键别的文件时不会跳到编辑器当前文件）；
 * 行号只在目标文件正是某个编辑器时才取。
 */
function resolveContext(
  args: CommandArgs,
  requireSelectionForLines: boolean
): CommandContext | undefined {
  const fsPath = fsPathFromArgs(args);
  const editor = pickTextEditor();

  if (!fsPath) {
    if (!editor) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t('No active editor or file selected')
      );
      return undefined;
    }
    const current = editor.document.uri;
    if (current.scheme !== 'file') {
      void vscode.window.showErrorMessage(
        vscode.l10n.t('No active editor or file selected')
      );
      return undefined;
    }
    return withLineRange(editor, editor.document.uri.fsPath, requireSelectionForLines);
  }

  const owner = editor?.document.uri.fsPath === fsPath ? editor : undefined;
  return withLineRange(owner, fsPath, requireSelectionForLines);
}

/** 附加行号信息；没有对应编辑器时只给路径。 */
function withLineRange(
  editor: vscode.TextEditor | undefined,
  filePath: string,
  requireSelectionForLines: boolean
): CommandContext {
  if (!editor || requireSelectionForLines && editor.selection.isEmpty) {
    return { filePath };
  }
  const start = editor.selection.start.line + 1;
  const end = editor.selection.end.line + 1;
  return {
    filePath,
    line: Math.min(start, end),
    endLine: Math.max(start, end)
  };
}

/** 已解析出的链接信息。 */
interface ResolvedLink {
  url: string;
  repoName: string;
  branch: string;
  relativePath: string;
  status: 'clean' | 'modified' | 'untracked';
}

/** 解析目标文件在托管站点上的链接。 */
async function resolveLink(
  context: CommandContext,
  options: ProviderOptions,
  kind: 'web' | 'pr'
): Promise<ResolvedLink | undefined> {
  const repoRoot = await findRepositoryRoot(context.filePath);
  if (!repoRoot) {
    void vscode.window.showErrorMessage(
      vscode.l10n.t('The current file is not in a Git repository.')
    );
    return undefined;
  }

  const branch = await getCurrentBranch(repoRoot);
  const remoteUrl = await getRemoteUrl(repoRoot, branch);
  if (!remoteUrl) {
    void vscode.window.showErrorMessage(
      vscode.l10n.t('No Git remote is configured for this repository.')
    );
    return undefined;
  }

  const gitUrl = parseGitUrl(remoteUrl);
  if (!gitUrl) {
    void vscode.window.showErrorMessage(
      vscode.l10n.t('Could not understand the Git remote URL: {0}', remoteUrl)
    );
    return undefined;
  }

  const head = await getHeadCommit(repoRoot);
  if (!head) {
    void vscode.window.showErrorMessage(vscode.l10n.t('This repository has no commit yet.'));
    return undefined;
  }

  let provider;
  try {
    provider = resolveProvider(gitUrl, options);
  } catch (error) {
    void vscode.window.showWarningMessage(
      vscode.l10n.t('Unknown Git provider. {0}', (error as Error).message)
    );
    return undefined;
  }

  const relativePath = toRepoRelativePath(repoRoot, context.filePath);
  const status = await getFileStatus(repoRoot, relativePath);
  const linkContext: LinkContext = {
    gitUrl,
    sha: head,
    branch: branch ?? head,
    options
  };

  let url: string;
  if (kind === 'pr') {
    try {
      url = provider.prUrl(linkContext);
    } catch (error) {
      void vscode.window.showWarningMessage((error as Error).message);
      return undefined;
    }
  } else {
    // 与上游一致：链接锚定到提交 SHA，而不是分支名。
    // 目标是目录时不带文件路径，生成仓库根的 tree 链接。
    const isDirectory = await isDirectoryPath(context.filePath);
    const filePath = isDirectory || !relativePath ? '' : toFilePath(relativePath);
    url = provider.webUrl(linkContext, filePath, context.line, context.endLine);
  }

  return {
    url,
    repoName: gitUrl.fullName,
    branch: branch ?? head,
    relativePath,
    status
  };
}

/** 打开链接后提示本地改动在网页上不可见。 */
function warnLocalChanges(status: ResolvedLink['status']): void {
  if (status !== 'clean') {
    void vscode.window.showWarningMessage(
      vscode.l10n.t('The link points to the last commit. Local changes are not visible online.')
    );
  }
}

/** 路径是不是目录。判断不了时按文件处理。 */
async function isDirectoryPath(filePath: string): Promise<boolean> {
  try {
    return (await fs.stat(filePath)).isDirectory();
  } catch {
    return false;
  }
}

export function registerGitHubModule(
  context: vscode.ExtensionContext,
  store: SettingsStore
): GitHubModule {
  // 记住最近一次活动的文本编辑器：Markdown Preview 等 webview 获得焦点时
  // activeTextEditor 会变成 undefined，这时用它兜底。
  lastTextEditor = vscode.window.activeTextEditor;
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) {
        lastTextEditor = editor;
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      'my-vscode-extension.github.openInGitHub',
      async (args: CommandArgs) => {
        const options = readProviderOptions(store);
        const target = resolveContext(args, options.requireSelectionForLines);
        if (!target) {
          return;
        }

        try {
          const link = await resolveLink(target, options, 'web');
          if (!link) {
            return;
          }

          logInfo(
            '在 GitHub 打开：' +
              link.url +
              '（仓库 ' +
              link.repoName +
              '，分支 ' +
              link.branch +
              '，状态 ' +
              link.status +
              '）'
          );

          await vscode.env.openExternal(vscode.Uri.parse(link.url));
          warnLocalChanges(link.status);
        } catch (error) {
          logError('在 GitHub 打开失败', error);
          void vscode.window.showErrorMessage(
            vscode.l10n.t('Failed to open the GitHub link: {0}', (error as Error).message)
          );
        }
      }
    ),

    vscode.commands.registerCommand(
      'my-vscode-extension.github.copyLink',
      async (args: CommandArgs) => {
        const options = readProviderOptions(store);
        const target = resolveContext(args, options.requireSelectionForLines);
        if (!target) {
          return;
        }

        try {
          const link = await resolveLink(target, options, 'web');
          if (!link) {
            return;
          }
          await vscode.env.clipboard.writeText(link.url);
          logInfo('已复制 GitHub 链接：' + link.url);
          void vscode.window.showInformationMessage(
            vscode.l10n.t('Copied the GitHub link to the clipboard.')
          );
        } catch (error) {
          logError('复制 GitHub 链接失败', error);
          void vscode.window.showErrorMessage(
            vscode.l10n.t('Failed to copy the GitHub link: {0}', (error as Error).message)
          );
        }
      }
    ),

    vscode.commands.registerCommand(
      'my-vscode-extension.github.openPullRequest',
      async (args: CommandArgs) => {
        const options = readProviderOptions(store);
        const target = resolveContext(args, options.requireSelectionForLines);
        if (!target) {
          return;
        }

        try {
          const link = await resolveLink(target, options, 'pr');
          if (!link) {
            return;
          }
          logInfo('打开拉取请求页面：' + link.url);
          await vscode.env.openExternal(vscode.Uri.parse(link.url));
        } catch (error) {
          logError('打开拉取请求页面失败', error);
          void vscode.window.showErrorMessage(
            vscode.l10n.t('Failed to open the pull request page: {0}', (error as Error).message)
          );
        }
      }
    )
  );

  return {
    refresh: () => {
      logInfo('重新读取 GitHub 链接设置');
    }
  };
}

