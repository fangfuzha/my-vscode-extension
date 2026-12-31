import * as vscode from 'vscode';

import { SettingsStore } from './config/store';
import { registerConfigBackup } from './config/backup';
import { initLogger, logError, logInfo, showLog } from './logger';
import { registerContext7Mcp } from './context7/mcp';
import { registerDeepWikiMcp } from './deepwiki/mcp';
import { getSessionToken } from './license/api';
import { addDefaultLicense, addLicense, registerLicenseUpdateCommand, updateLicenseFile } from './license/commands';
import {
  loadLicenseOptions,
  openManagerPanel,
  refreshAuthState,
  signOutSession
} from './panel/panel';
import { registerSvgModule } from './svg';
import { registerHighlightModule } from './highlight';
import { registerGitHubModule } from './github';
import { registerSkillsModule } from './skills/manager';
import { registerJson5Module } from './json5';
import { registerSystemEditor } from './systemEditor';

export function activate(context: vscode.ExtensionContext): void {
  initLogger(context);
  logInfo('扩展已激活，开始注册功能');

  try {
    activateFeatures(context);
  } catch (error) {
    logError('扩展激活失败', error);
    throw error;
  }
}

function activateFeatures(context: vscode.ExtensionContext): void {
  const store = new SettingsStore(context);
  // 一次性声明参与 Settings Sync 的全部 key。
  store.init();

  const context7Mcp = registerContext7Mcp(context, store);
  const deepWikiMcp = registerDeepWikiMcp(context, store);
  const svgModule = registerSvgModule(context, store);
  const highlightModule = registerHighlightModule(context, store);
  const githubModule = registerGitHubModule(context, store);
  const skillsModule = registerSkillsModule(context);
  registerJson5Module(context);
  registerSystemEditor(context);
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  status.command = 'my-vscode-extension.openManager';
  context.subscriptions.push(status);

  const updateStatus = () => {
    const hasUpdate = skillsModule.getStatuses().some((item) => item.hasUpdate);
    status.text = hasUpdate ? '$(law) $(cloud-download)' : '$(law)';
    status.tooltip = hasUpdate
      ? vscode.l10n.t('Skills with updates available. Click to open the manager.')
      : vscode.l10n.t('Open Manager');
    status.show();
  };

  updateStatus();
  void context7Mcp.refresh();

  // 技能：先读记录，稍后再去查更新，不阻塞激活；查完刷新状态栏徽标
  void skillsModule
    .refresh()
    .then(() => skillsModule.checkForUpdates())
    .finally(updateStatus);

  const deps = {
    store,
    getToken: getSessionToken,
    onSettingsChanged: updateStatus,
    getDeepWikiStatus: () => deepWikiMcp.getStatus(),
    getSkillsPayload: () => skillsModule.getPayload(),
    onSkillAction: async (
      action: string,
      payload: {
        id?: string;
        url?: string;
        subdir?: string;
        branch?: string;
        value?: boolean;
      }
    ) => {
      switch (action) {
        case 'import':
          await skillsModule.importSkill(payload.url ?? '', payload.subdir, payload.branch);
          break;
        case 'update':
          if (payload.id) {
            await skillsModule.update(payload.id);
          }
          break;
        case 'remove':
          if (payload.id) {
            await skillsModule.remove(payload.id);
          }
          break;
        case 'autoUpdate':
          if (payload.id) {
            await skillsModule.setAutoUpdate(payload.id, Boolean(payload.value));
          }
          break;
        case 'check':
          await skillsModule.checkForUpdates();
          break;
        default:
          break;
      }
      // 技能的导入 / 更新 / 移除都会改变徽标状态，用完统一重算
      updateStatus();
    },
    runAction: async (action: string): Promise<void> => {
      switch (action) {
        case 'loadLicenses':
          // 手动刷新：忽略缓存强制重新拉取
          await loadLicenseOptions(deps, true);
          break;
        case 'addLicense':
          await addLicense(deps, false);
          break;
        case 'addMultipleLicenses':
          await addLicense(deps, true);
          break;
        case 'addDefaultLicense':
          await addDefaultLicense(deps);
          break;
        case 'signIn':
          await getSessionToken(true);
          await refreshAuthState(deps);
          break;
        case 'signOut':
          await signOutSession();
          await refreshAuthState(deps);
          break;
        case 'refreshContext7':
          await context7Mcp.refresh();
          break;
        case 'refreshDeepWiki':
          await deepWikiMcp.refresh();
          break;
        case 'refreshSvg':
          svgModule.refresh();
          break;
        case 'refreshHighlight':
          highlightModule.refresh();
          break;
        case 'refreshGithub':
          githubModule.refresh();
          break;
        case 'clearHighlight':
          highlightModule.clear();
          break;
        case 'showLog':
          showLog();
          break;
        case 'importSkill':
          await skillsModule.importSkill(
            store.get<string>('skills.source'),
            store.get<string>('skills.subdir'),
            store.get<string>('skills.branch')
          );
          updateStatus();
          break;
        case 'checkSkillUpdates':
          await skillsModule.checkForUpdates();
          updateStatus();
          break;
        case 'updateLicense':
          await updateLicenseFile(deps);
          break;
        case 'checkConnection':
          await deepWikiMcp.checkConnection();
          break;
        case 'importFromRepo':
          await vscode.commands.executeCommand('my-vscode-extension.skills.importFromRepo');
          updateStatus();
          break;
        case 'exportConfig':
          await vscode.commands.executeCommand('my-vscode-extension.config.export');
          break;
        case 'importConfig':
          await vscode.commands.executeCommand('my-vscode-extension.config.import');
          break;

        case 'openDeepWikiApiKeys':
          await vscode.env.openExternal(
            vscode.Uri.parse('https://app.devin.ai/settings/api-keys')
          );
          break;
        case 'formatJson5':
          await vscode.commands.executeCommand('my-vscode-extension.json5.format');
          break;
        case 'validateJson5':
          await vscode.commands.executeCommand('my-vscode-extension.json5.validate');
          break;
        case 'configureSystemEditor':
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            'workbench.editorAssociations'
          );
          break;
        case 'optimizeWithPreview':
          await svgModule.optimizeWithPreview();
          break;
        case 'optimizeWorkspace':
          await svgModule.optimizeWorkspace();
          break;
        default:
          break;
      }
    }
  };

  // 配置导出 / 导入命令（注册即用，命令内部自行读写 store）
  registerConfigBackup(context, store);
  // 「更新已有 LICENSE」命令与它的 diff 预览 provider
  context.subscriptions.push(...registerLicenseUpdateCommand(deps));

  context.subscriptions.push(
    vscode.commands.registerCommand('my-vscode-extension.openManager', () =>
      openManagerPanel(context, deps)
    ),
    vscode.commands.registerCommand('my-vscode-extension.license.add', () =>
      addLicense(deps, false)
    ),
    vscode.commands.registerCommand('my-vscode-extension.license.addMultiple', () =>
      addLicense(deps, true)
    ),
    vscode.commands.registerCommand('my-vscode-extension.license.addDefault', () =>
      addDefaultLicense(deps)
    ),
    vscode.commands.registerCommand('my-vscode-extension.showLog', () => {
      showLog();
    }),
    vscode.commands.registerCommand('my-vscode-extension.skills.import', () =>
      openManagerPanel(context, deps)
    ),
    vscode.commands.registerCommand('my-vscode-extension.skills.checkUpdates', async () => {
      await skillsModule.checkForUpdates();
    })
  );

  logInfo('扩展功能注册完成');
}

export function deactivate(): void {
  // Nothing to clean up yet.
}
