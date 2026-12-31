import * as vscode from 'vscode';

import { logError, logInfo } from '../logger';

const VIEW_TYPE = 'fangfuzha-vscode-extension.openWithSystemEditor';

class SystemEditorProvider implements vscode.CustomReadonlyEditorProvider {
  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  async resolveCustomEditor(
    document: vscode.CustomDocument,
    panel: vscode.WebviewPanel
  ): Promise<void> {
    panel.webview.html = `<!DOCTYPE html>
      <html><body>${vscode.l10n.t('Opening in system editor...')}</body></html>`;

    try {
      const opened = await vscode.env.openExternal(document.uri);
      if (!opened) {
        throw new Error(`VS Code could not open ${document.uri.toString()}`);
      }
      logInfo(`已在系统编辑器中打开：${document.uri.toString()}`);
    } catch (error) {
      logError('在系统编辑器中打开文件失败', error);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Could not open file in system editor: {0}', document.uri.fsPath)
      );
    } finally {
      setTimeout(() => panel.dispose(), 0);
    }
  }
}

export function registerSystemEditor(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(VIEW_TYPE, new SystemEditorProvider())
  );
}
