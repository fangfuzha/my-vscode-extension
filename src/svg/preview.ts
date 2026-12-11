import * as vscode from 'vscode';

import { logError } from '../logger';
import { baseNameOfPath } from './utils';

/** 优化后内容的虚拟文档 scheme：对比预览右栏，只读、不落盘。 */
export const SVG_PREVIEW_SCHEME = 'svg-optimized-preview';

/**
 * 对比预览的虚拟文档提供者。
 * 优化结果按 uri 缓存，由 vscode.diff 打开时按需提供，不写任何真实文件。
 */
export class OptimizedSvgContentProvider implements vscode.TextDocumentContentProvider {
  private readonly documents = new Map<string, string>();

  /** 登记一份优化后内容，并返回对应的虚拟文档 Uri。 */
  register(uri: vscode.Uri, content: string): vscode.Uri {
    this.documents.set(uri.toString(), content);
    return uri;
  }

  /** 丢弃某个虚拟文档的内容缓存。 */
  clear(uri: vscode.Uri): void {
    this.documents.delete(uri.toString());
  }

  /** 清空全部缓存。 */
  clearAll(): void {
    this.documents.clear();
  }

  provideTextDocumentContent(uri: vscode.Uri): string {
    return this.documents.get(uri.toString()) ?? '';
  }
}

/** 为源文件生成唯一的虚拟文档 Uri；token 保证同一文件多次预览不会串内容。 */
export function createPreviewUri(fileUri: vscode.Uri, token: string): vscode.Uri {
  return vscode.Uri.parse(
    `${SVG_PREVIEW_SCHEME}:${encodeURIComponent(fileUri.path)}?t=${token}`
  );
}

/**
 * 打开「原文件 vs 优化结果」的 diff 对比，等用户在信息条里点「应用 / 放弃」。
 * 返回 true 表示用户确认应用；false 表示放弃（或直接关掉信息条）。
 */
export async function openOptimizedDiffAndConfirm(
  provider: OptimizedSvgContentProvider,
  document: vscode.TextDocument,
  optimized: string
): Promise<boolean> {
  const uri = provider.register(
    createPreviewUri(document.uri, String(Date.now())),
    optimized
  );
  const name = baseNameOfPath(document.uri.path);

  try {
    await vscode.commands.executeCommand(
      'vscode.diff',
      document.uri,
      uri,
      vscode.l10n.t('Optimized SVG: {0}', name)
    );
  } catch (error) {
    provider.clear(uri);
    logError('打开优化对比失败', error);
    throw error;
  }

  const applyLabel = vscode.l10n.t('Apply');
  const discardLabel = vscode.l10n.t('Discard');
  const choice = await vscode.window.showInformationMessage(
    vscode.l10n.t('Apply the optimized SVG to {0}?', name),
    applyLabel,
    discardLabel
  );

  provider.clear(uri);
  return choice === applyLabel;
}
