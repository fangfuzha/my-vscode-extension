import * as vscode from 'vscode';

import { logError, logInfo } from '../logger';
import { SettingsStore } from '../config/store';
import {
  DeepWikiAuthMode,
  DeepWikiCheckResult,
  DeepWikiStatus,
  deepWikiVersion,
  resolveDeepWikiConnection
} from './connection';
import { describeCheck, probeDeepWikiConnection } from './probe';

export interface DeepWikiMcp {
  refresh: () => Promise<void>;
  /** 当前实际生效的端点状态，面板用它显示「到底连的是哪个」。 */
  getStatus: () => DeepWikiStatus & { lastCheck?: DeepWikiCheckResult };
  /** 跑一次真实连接自检并返回结果（命令与面板按钮共用）。 */
  checkConnection: () => Promise<DeepWikiCheckResult>;
}

export function registerDeepWikiMcp(
  context: vscode.ExtensionContext,
  store: SettingsStore
): DeepWikiMcp {
  const definitionsChanged = new vscode.EventEmitter<void>();

  let authMode: DeepWikiAuthMode =
    store.get<string>('deepwiki.authMode') === 'devin' ? 'devin' : 'public';
  let apiKey = '';
  let orgId = store.get<string>('deepwiki.orgId').trim();
  let resolution = resolveDeepWikiConnection(authMode, apiKey, orgId);
  /** 最近一次自检结果；没跑过自检时为 undefined，面板状态行可据此显示。 */
  let lastCheck: DeepWikiCheckResult | undefined;

  const refresh = async (): Promise<void> => {
    authMode = store.get<string>('deepwiki.authMode') === 'devin' ? 'devin' : 'public';
    apiKey = (await context.secrets.get('deepwiki.apiKey'))?.trim() ?? '';
    orgId = store.get<string>('deepwiki.orgId').trim();
    resolution = resolveDeepWikiConnection(authMode, apiKey, orgId);
    definitionsChanged.fire();
  };

  const checkConnection = async (): Promise<DeepWikiCheckResult> => {
    const result = await probeDeepWikiConnection(resolution);
    lastCheck = result;
    logInfo(describeCheck(resolution, result));
    return result;
  };

  void refresh();

  context.subscriptions.push(
    definitionsChanged,
    context.secrets.onDidChange((event) => {
      if (event.key === 'deepwiki.apiKey') {
        void refresh();
      }
    }),
    vscode.lm.registerMcpServerDefinitionProvider('fangfuzha/deepwiki', {
      onDidChangeMcpServerDefinitions: definitionsChanged.event,
      provideMcpServerDefinitions(): vscode.McpServerDefinition[] {
        return [
          new vscode.McpHttpServerDefinition(
            'DeepWiki',
            vscode.Uri.parse(resolution.url),
            resolution.headers,
            deepWikiVersion(resolution.status, apiKey)
          )
        ];
      },
      resolveMcpServerDefinition(server: vscode.McpHttpServerDefinition) {
        server.headers = resolution.headers;
        return server;
      }
    }),
    vscode.commands.registerCommand('my-vscode-extension.deepwiki.checkConnection', async () => {
      const result = await checkConnection();
      if (result.ok) {
        void vscode.window.showInformationMessage(result.message);
      } else {
        void vscode.window.showErrorMessage(result.message);
        logError(`DeepWiki connection check failed: ${result.outcome} (status=${result.status})`);
      }
    })
  );

  return {
    refresh,
    getStatus: () => ({ ...resolution.status, lastCheck }),
    checkConnection
  };
}
