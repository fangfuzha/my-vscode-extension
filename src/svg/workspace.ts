import * as vscode from 'vscode';

import { logError, logInfo } from '../logger';
import { writeOptimizedContent, toSvgoOptions } from './optimize';
import { computeOptimizedSvg, SvgoOptions } from './svgoPlugins';
import { openOptimizedDiffAndConfirm, OptimizedSvgContentProvider } from './preview';
import { SvgSettings } from './types';
import { baseNameOfPath, formatBytes } from './utils';

/** 批量模式：全部直接写回，或逐个预览确认。 */
export type WorkspaceOptimizeMode = 'all' | 'confirmEach';

/** 批量优化的结果汇总。 */
export interface WorkspaceOptimizeSummary {
  /** 成功写回（用户确认）的文件数。 */
  processed: number;
  /** 处理失败的文件数，失败原因见输出面板日志。 */
  failed: number;
  /** 累计节省的字节数。 */
  savedBytes: number;
}

/** 工作区批量优化的文件 glob 与排除项（node_modules / 构建产物等不碰）。 */
export const WORKSPACE_SVG_INCLUDE = '**/*.svg';
export const WORKSPACE_SVG_EXCLUDE = '**/{node_modules,.git,dist,out,build}/**';

/** 让用户选择批量模式；取消（未选 / 选 Cancel）时返回 undefined。 */
export async function chooseWorkspaceOptimizeMode(): Promise<WorkspaceOptimizeMode | undefined> {
  type ModeItem = vscode.QuickPickItem & { mode: WorkspaceOptimizeMode | null };
  const items: ModeItem[] = [
    { label: vscode.l10n.t('Optimize all files'), mode: 'all' },
    { label: vscode.l10n.t('Preview each file'), mode: 'confirmEach' },
    { label: vscode.l10n.t('Cancel'), mode: null }
  ];

  const picked = await vscode.window.showQuickPick(items, {
    placeHolder: vscode.l10n.t('Choose how to optimize workspace SVG files')
  });
  if (!picked || picked.mode === null) {
    return undefined;
  }
  return picked.mode;
}

/**
 * 工作区批量优化：
 * 开始前先选模式（全部写回 / 逐个预览确认 / 取消），结束后给汇总通知。
 * 单个文件失败不中断整批，失败原因记进日志并在汇总里计数。
 */
export async function optimizeWorkspaceSvg(
  settings: SvgSettings,
  provider: OptimizedSvgContentProvider
): Promise<WorkspaceOptimizeSummary | undefined> {
  const mode = await chooseWorkspaceOptimizeMode();
  if (mode === undefined) {
    logInfo('用户取消了工作区批量优化');
    return undefined;
  }

  let files: vscode.Uri[];
  try {
    files = await vscode.workspace.findFiles(WORKSPACE_SVG_INCLUDE, WORKSPACE_SVG_EXCLUDE);
  } catch (error) {
    logError('查找工作区 SVG 文件失败', error);
    void vscode.window.showErrorMessage(
      vscode.l10n.t('Failed to list workspace SVG files: {0}', (error as Error).message)
    );
    return undefined;
  }

  if (files.length === 0) {
    logInfo('工作区里没有可优化的 SVG 文件');
    void vscode.window.showInformationMessage(vscode.l10n.t('No SVG files found in workspace'));
    return undefined;
  }

  logInfo(`工作区批量优化开始：模式 ${mode}，共 ${files.length} 个文件`);

  const options: SvgoOptions = toSvgoOptions(settings);
  const summary: WorkspaceOptimizeSummary = { processed: 0, failed: 0, savedBytes: 0 };

  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t('Optimizing workspace SVG files'),
      cancellable: true
    },
    async (progress, token) => {
      for (const uri of files) {
        if (token.isCancellationRequested) {
          logInfo('用户取消了工作区批量优化');
          break;
        }

        progress.report({ message: vscode.l10n.t('Optimizing {0}', baseNameOfPath(uri.path)) });
        try {
          const document = await vscode.workspace.openTextDocument(uri);
          const original = document.getText();
          const optimized = computeOptimizedSvg(original, options);

          let applied: boolean;
          if (mode === 'all') {
            await writeOptimizedContent(document, original, optimized);
            applied = true;
          } else {
            applied = await openOptimizedDiffAndConfirm(provider, document, optimized);
          }

          if (applied) {
            summary.processed++;
            summary.savedBytes += Math.max(
              0,
              Buffer.byteLength(original) - Buffer.byteLength(optimized)
            );
          }
        } catch (error) {
          summary.failed++;
          logError(`工作区批量优化失败：${uri.toString()}`, error);
        }
      }
    }
  );

  logInfo(
    `工作区批量优化结束：已优化 ${summary.processed}，失败 ${summary.failed}，节省 ${summary.savedBytes} 字节`
  );
  void vscode.window.showInformationMessage(
    vscode.l10n.t(
      'Workspace optimization complete: {0} files optimized, {1} failed, {2} saved.',
      summary.processed,
      summary.failed,
      formatBytes(summary.savedBytes)
    )
  );
  return summary;
}