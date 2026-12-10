import * as vscode from 'vscode';

import { SettingsStore } from '../config/store';
import {
  DeepWikiAuthMode,
  DeepWikiStatus,
  deepWikiVersion,
  resolveDeepWikiConnection
} from './connection';

export interface DeepWikiMcp {
  refresh: () => Promise<void>;
  /** 当前实际生效的端点状态，面板用它显示「到底连的是哪个」。 */
  getStatus: () => DeepWikiStatus;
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

  const refresh = async (): Promise<void> => {
    authMode = store.get<string>('deepwiki.authMode') === 'devin' ? 'devin' : 'public';
    apiKey = (await context.secrets.get('deepwiki.apiKey'))?.trim() ?? '';
    orgId = store.get<string>('deepwiki.orgId').trim();
    resolution = resolveDeepWikiConnection(authMode, apiKey, orgId);
    definitionsChanged.fire();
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
    })
  );

  return {
    refresh,
    getStatus: () => resolution.status
  };
}
