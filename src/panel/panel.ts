import * as vscode from 'vscode';

import { SettingsStore } from '../config/store';
import { NAV_GROUPS, SECTIONS } from '../config/schema';
import { DeepWikiCheckResult, DeepWikiStatus } from '../deepwiki/connection';
import { checkMessage } from '../deepwiki/probe';
import type { SkillsPayload } from '../skills/manager';
import { fetchAllLicenses, getSessionAccount, RateLimitError, signOut } from '../license/api';
import { LicenseItem } from '../license/types';

let panel: vscode.WebviewPanel | undefined;

/**
 * 许可证列表缓存。
 * GitHub 匿名 API 只有 60 次/小时，自动拉取必须缓存，
 * 否则每开一次面板就消耗一次配额。
 */
let licenseCache: LicenseItem[] | undefined;

export interface ManagerDeps {
  store: SettingsStore;
  getToken: (interactive: boolean) => Promise<string | undefined>;
  onSettingsChanged: () => void;
  runAction: (action: string) => Promise<void>;
  /** DeepWiki 当前实际生效的端点状态（含最近一次自检结果）。 */
  getDeepWikiStatus: () => DeepWikiStatus & { lastCheck?: DeepWikiCheckResult };
  /** 面板要显示的技能数据。 */
  getSkillsPayload: () => SkillsPayload;
  /** 处理面板发来的技能操作。 */
  onSkillAction: (
    action: string,
    payload: {
      id?: string;
      url?: string;
      subdir?: string;
      branch?: string;
      value?: boolean;
    }
  ) => Promise<void>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildTokens(): Record<string, string> {
  const tokens: Record<string, string> = {};

  for (const section of SECTIONS) {
    tokens[`section.${section.id}.title`] = section.title;
    if (section.description) {
      tokens[`section.${section.id}.description`] = section.description;
    }

    for (const detail of section.details ?? []) {
      tokens[`section.${section.id}.detail.${detail.detailId}`] = detail.text;
    }

    for (const group of section.groups ?? []) {
      tokens[`group.${section.id}.${group.id}.title`] = group.title;
    }

    for (const field of section.fields ?? []) {
      tokens[`field.${field.key}.label`] = field.label;
      if (field.hint) {
        tokens[`field.${field.key}.hint`] = field.hint;
      }
      (field.options ?? []).forEach((option, index) => {
        tokens[`option.${field.key}.${index}`] = option.label ?? option.value;
      });
    }

    for (const action of section.actions ?? []) {
      tokens[`action.${action.id}.label`] = action.label;
    }
  }

  tokens['title'] = vscode.l10n.t('Manager');
  tokens['heading'] = vscode.l10n.t('Manager');
  tokens['button.save.label'] = vscode.l10n.t('Save');
  tokens['button.reset.label'] = vscode.l10n.t('Reset');
  tokens['search.placeholder'] = vscode.l10n.t('Search settings');
  tokens['search.empty'] = vscode.l10n.t('No matching settings');

  for (const group of NAV_GROUPS) {
    tokens[`nav.${group.id}.title`] = group.title;
  }
  tokens['search.placeholder'] = vscode.l10n.t('Search settings');
  tokens['search.empty'] = vscode.l10n.t('No matching settings');

  for (const group of NAV_GROUPS) {
    tokens[`nav.${group.id}.title`] = group.title;
  }

  return tokens;
}

function panelStrings() {
  return {
    heading: vscode.l10n.t('Manager'),
    save: vscode.l10n.t('Save'),
    reset: vscode.l10n.t('Reset'),
    noLicense: vscode.l10n.t('No license selected'),
    loading: vscode.l10n.t('Loading licenses...'),
    saved: vscode.l10n.t('Settings saved.'),
    resetDone: vscode.l10n.t('Settings reset.'),
    signedOut: vscode.l10n.t('Not signed in (anonymous API limit: 60 requests/hour)'),
    context7Configured: vscode.l10n.t('Context7 API key configured.'),
    context7NotConfigured: vscode.l10n.t('No Context7 API key configured.')
  };
}

async function renderHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri
): Promise<string> {
  const template = await vscode.workspace.fs.readFile(
    vscode.Uri.joinPath(extensionUri, 'media', 'panel.html')
  );
  const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'panel.css'));
  const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'media', 'panel.js'));

  const tokens: Record<string, string> = {
    cspSource: webview.cspSource,
    styleUri: cssUri.toString(),
    scriptUri: jsUri.toString(),
    ...buildTokens()
  };

  return new TextDecoder()
    .decode(template)
    .replace(/\{\{([\w.]+)\}\}/g, (match, key: string) => escapeHtml(tokens[key] ?? ''));
}

/**
 * DeepWiki 生效状态。
 *
 * 只把状态带给面板，绝不把请求头带过去——请求头里有 API key。
 * lastCheck 只透 ok / status / outcome 三个字段，message 由扩展侧
 * 现取（checkMessage 复用自检模块的同一份文案），不传原始对象。
 */
function deepWikiPayload(
  status: DeepWikiStatus & { lastCheck?: DeepWikiCheckResult }
): Record<string, unknown> {
  let text: string;
  if (status.target === 'devin') {
    text = status.hasOrgId
      ? vscode.l10n.t('Using Devin MCP with the configured organization.')
      : vscode.l10n.t(
          'Using Devin MCP. No organization ID is set, so only organization-scoped service user keys work.'
        );
  } else if (status.fallback === 'no-api-key') {
    text = vscode.l10n.t(
      'No Devin API key is configured, so the public DeepWiki endpoint is used (public repositories only).'
    );
  } else {
    text = vscode.l10n.t('Using the public DeepWiki endpoint (public repositories only).');
  }

  const lastCheck = status.lastCheck;
  if (lastCheck) {
    text += ' ' + checkMessage(lastCheck.outcome, status.target);
  }

  return {
    mode: status.mode,
    target: status.target,
    hasApiKey: status.hasApiKey,
    hasOrgId: status.hasOrgId,
    fallback: status.fallback,
    text,
    lastCheck: lastCheck
      ? { ok: lastCheck.ok, status: lastCheck.status, outcome: lastCheck.outcome }
      : undefined
  };
}

async function currentState(deps: ManagerDeps) {
  const account = await getSessionAccount();
  const signedIn = Boolean(await deps.getToken(false));
  return {
    values: await deps.store.getAll(),
    context7Configured: await deps.store.hasContext7ApiKey(),
    signedIn,
    authText: signedIn
      ? vscode.l10n.t('Signed in as {0}', account ?? '')
      : vscode.l10n.t('Not signed in (anonymous API limit: 60 requests/hour)'),
    deepWiki: deepWikiPayload(deps.getDeepWikiStatus()),
    skills: deps.getSkillsPayload()
  };
}

export async function openManagerPanel(
  context: vscode.ExtensionContext,
  deps: ManagerDeps
): Promise<vscode.WebviewPanel> {
  if (panel) {
    panel.reveal(vscode.ViewColumn.Active);
    return panel;
  }

  panel = vscode.window.createWebviewPanel(
    'myVscodeExtension.manager',
    vscode.l10n.t('Manager'),
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'media')]
    }
  );

  panel.onDidDispose(() => {
    panel = undefined;
  });

  panel.webview.html = await renderHtml(panel.webview, context.extensionUri);

  panel.webview.onDidReceiveMessage(async (message) => {
    switch (message.type) {
      case 'ready': {
        const next = await currentState(deps);
        void panel?.webview.postMessage({
          type: 'init',
          values: next.values,
          signedIn: next.signedIn,
          authText: next.authText,
          deepWiki: next.deepWiki,
          skills: next.skills,
          strings: panelStrings()
        });
        // 面板打开即自动填充许可证列表（带缓存，不重复消耗 API 配额）
        void loadLicenseOptions(deps);
        break;
      }
      case 'save': {
        await deps.store.update(message.values ?? {});
        deps.onSettingsChanged();
        await deps.runAction('refreshContext7');
        await deps.runAction('refreshDeepWiki');
        await deps.runAction('refreshSvg');
        await deps.runAction('refreshHighlight');
        void panel?.webview.postMessage({
          type: 'saved',
          values: await deps.store.getAll(),
          context7Configured: await deps.store.hasContext7ApiKey(),
          deepWiki: deepWikiPayload(deps.getDeepWikiStatus()),
          skills: deps.getSkillsPayload()
        });
        break;
      }
      case 'reset': {
        await deps.store.reset();
        deps.onSettingsChanged();
        await deps.runAction('refreshContext7');
        await deps.runAction('refreshDeepWiki');
        await deps.runAction('refreshSvg');
        await deps.runAction('refreshHighlight');
        void panel?.webview.postMessage({
          type: 'saved',
          values: await deps.store.getAll(),
          context7Configured: await deps.store.hasContext7ApiKey(),
          deepWiki: deepWikiPayload(deps.getDeepWikiStatus()),
          skills: deps.getSkillsPayload(),
          reset: true
        });
        break;
      }
      case 'action': {
        await deps.runAction(message.action);
        break;
      }
      case 'skillAction': {
        await deps.onSkillAction(message.action ?? '', message);
        // 操作完把最新的技能列表推回去
        void panel?.webview.postMessage({
          type: 'skills',
          skills: deps.getSkillsPayload()
        });
        break;
      }
      default:
        break;
    }
  });

  context.subscriptions.push(panel);
  return panel;
}

/** 把许可证列表推给 webview。 */
function postLicenses(items: LicenseItem[]): void {
  void panel?.webview.postMessage({
    type: 'licenses',
    items: items.map((item) => ({
      key: item.key,
      spdxId: item.spdx_id ?? item.key,
      name: item.name
    }))
  });
}

/**
 * 加载许可证列表。
 *
 * @param force 为 true 时忽略缓存强制重新拉取（用于手动刷新）；
 *             否则优先使用会话内缓存，避免每次打开面板都消耗 GitHub API 配额。
 */
export async function loadLicenseOptions(deps: ManagerDeps, force = false): Promise<void> {
  if (licenseCache && !force) {
    postLicenses(licenseCache);
    return;
  }

  try {
    const token = await deps.getToken(false);
    const items: LicenseItem[] = await fetchAllLicenses(token);
    licenseCache = items;
    postLicenses(items);
  } catch (error) {
    const text =
      error instanceof RateLimitError
        ? error.resetAt
          ? vscode.l10n.t('GitHub API rate limit reached. Try again after {0}.', error.resetAt.toLocaleString())
          : vscode.l10n.t('GitHub API rate limit reached. Sign in to GitHub and try again.')
        : vscode.l10n.t('Failed to fetch licenses: {0}', (error as Error).message);
    void panel?.webview.postMessage({ type: 'error', message: text });
  }
}

export async function refreshAuthState(deps: ManagerDeps): Promise<void> {
  const account = await getSessionAccount();
  const signedIn = Boolean(await deps.getToken(false));
  void panel?.webview.postMessage({
    type: 'auth',
    signedIn,
    account,
    text: signedIn
      ? vscode.l10n.t('Signed in as {0}', account ?? '')
      : vscode.l10n.t('Not signed in (anonymous API limit: 60 requests/hour)')
  });
}

export async function signOutSession(): Promise<void> {
  await signOut();
}
