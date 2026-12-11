import * as vscode from 'vscode';

import { fetchLicense, fetchLicenses, RateLimitError, UNCOMMON_LICENSES } from './api';
import { detectAuthor, detectYear } from './git';
import { LicenseSettings, SettingsStore } from '../config/store';
import { logError, logInfo } from '../logger';
import { renderLicenseBody } from './templates';
import { LicenseItem } from './types';
import { fileExists, resolveFileName, resolveTargetFolder, writeLicenseFile } from './writer';

export interface LicenseDeps {
  store: SettingsStore;
  getToken: (interactive: boolean) => Promise<string | undefined>;
  onSettingsChanged: () => void;
}

interface QuickPickLicense extends vscode.QuickPickItem {
  key?: string;
}

function toQuickPick(items: LicenseItem[], defaultKey: string): QuickPickLicense[] {
  return items.map((item) => {
    const isDefault = item.key === defaultKey || item.spdx_id === defaultKey;
    return {
      label: item.spdx_id ?? item.key,
      detail: item.name,
      description: isDefault ? vscode.l10n.t('Default') : item.description,
      alwaysShow: isDefault,
      key: item.key
    };
  });
}

/** 带一次「登录 GitHub 后重试」的限流兜底。 */
async function withRateLimitRetry<T>(
  deps: LicenseDeps,
  action: (token?: string) => Promise<T>
): Promise<T> {
  const token = await deps.getToken(false);
  try {
    return await action(token);
  } catch (error) {
    if (!(error instanceof RateLimitError)) {
      throw error;
    }

    const signIn = vscode.l10n.t('Sign in to GitHub');
    const choice = await vscode.window.showErrorMessage(
      error.resetAt
        ? vscode.l10n.t(
            'GitHub API rate limit reached. Try again after {0} or sign in to GitHub.',
            error.resetAt.toLocaleString()
          )
        : vscode.l10n.t('GitHub API rate limit reached. Sign in to GitHub and try again.'),
      signIn
    );

    if (choice !== signIn) {
      throw error;
    }

    const fresh = await deps.getToken(true);
    if (!fresh) {
      throw error;
    }
    return action(fresh);
  }
}

async function resolveAuthorAndYear(
  settings: LicenseSettings,
  folder: string
): Promise<{ author: string; year: string }> {
  let author = settings.author.trim();
  if (!author) {
    author = (await detectAuthor(folder)) ?? '';
  }

  let year = settings.year.trim();
  if (!year) {
    year = (await detectYear(folder)) ?? String(new Date().getFullYear());
  }

  return { author, year };
}

async function writeLicenses(
  deps: LicenseDeps,
  items: LicenseItem[],
  multiple: boolean
): Promise<void> {
  const folder = await resolveTargetFolder();
  if (!folder) {
    vscode.window.showErrorMessage(vscode.l10n.t('No folder to create a license.'));
    return;
  }

  const settings = deps.store.getLicense();
  const { author, year } = await resolveAuthorAndYear(settings, folder.uri.fsPath);

  for (const item of items) {
    const license = await withRateLimitRetry(deps, (token) => fetchLicense(item.key, token));
    const body = renderLicenseBody(license.body, item.key, author, year);
    const fileName = resolveFileName(settings, item.key, item.spdx_id, multiple);
    const target = vscode.Uri.joinPath(folder.uri, fileName);

    const written = await writeLicenseFile(target, body, fileName);
    if (written) {
      vscode.window.showInformationMessage(
        vscode.l10n.t('Created {0} in {1}.', fileName, folder.name)
      );
    }
  }
}

export async function addLicense(deps: LicenseDeps, multiple: boolean): Promise<void> {
  try {
    const common = await withRateLimitRetry(deps, (token) => fetchLicenses(token));
    const items = [...common, ...UNCOMMON_LICENSES];
    const settings = deps.store.getLicense();

    const quickPick: QuickPickLicense[] = toQuickPick(common, settings.defaultKey);
    quickPick.push({
      label: vscode.l10n.t('Uncommon licenses'),
      kind: vscode.QuickPickItemKind.Separator
    });
    quickPick.push(...toQuickPick(UNCOMMON_LICENSES, settings.defaultKey));

    const selected = await vscode.window.showQuickPick(quickPick, {
      canPickMany: multiple,
      placeHolder: multiple
        ? vscode.l10n.t('Select one or more licenses to create.')
        : vscode.l10n.t('Select a license to create.')
    });

    if (!selected) {
      return;
    }

    const picked = (Array.isArray(selected) ? selected : [selected]).filter(
      (item): item is QuickPickLicense => Boolean(item.key)
    );
    if (picked.length === 0) {
      return;
    }

    await writeLicenses(
      deps,
      picked.map((item) => items.find((entry) => entry.key === item.key)).filter(Boolean) as LicenseItem[],
      multiple
    );
  } catch (error) {
    vscode.window.showErrorMessage(
      vscode.l10n.t('Failed to fetch licenses: {0}', (error as Error).message)
    );
  }
}

export async function addDefaultLicense(deps: LicenseDeps): Promise<void> {
  const settings = deps.store.getLicense();
  if (!settings.defaultKey) {
    vscode.window.showErrorMessage(
      vscode.l10n.t('No default license configured. Open the manager panel to set one.')
    );
    return;
  }

  try {
    const common = await withRateLimitRetry(deps, (token) => fetchLicenses(token));
    const items = [...common, ...UNCOMMON_LICENSES];
    const item = items.find(
      (entry) => entry.key === settings.defaultKey || entry.spdx_id === settings.defaultKey
    );

    if (!item) {
      vscode.window.showErrorMessage(
        vscode.l10n.t('Default license {0} was not found.', settings.defaultKey)
      );
      return;
    }

    await writeLicenses(deps, [item], false);
  } catch (error) {
    vscode.window.showErrorMessage(
      vscode.l10n.t('Failed to fetch licenses: {0}', (error as Error).message)
    );
  }
}

/** 「更新已有 LICENSE」命令 id。 */
export const LICENSE_UPDATE_COMMAND = 'my-vscode-extension.license.update';

/** diff 预览虚拟文档的 scheme（模块内注册 TextDocumentContentProvider）。 */
export const LICENSE_UPDATE_PREVIEW_SCHEME = 'license-update-preview';

const LICENSE_FILE_EXTENSIONS = ['', '.md', '.txt'];

interface ExistingLicenseFile {
  uri: vscode.Uri;
  name: string;
}

/**
 * 定位已有许可证文件的候选名：按 writer.ts 的文件名规则生成
 * （自定义名 + LICENSE / LICENCE + 惯用名 COPYING / UNLICENSE，
 * 各配 '' / '.md' / '.txt' 三种扩展）。纯函数，便于自测。
 */
export function candidateLicenseFileNames(settings: LicenseSettings): string[] {
  const baseNames = new Set<string>(['LICENSE', 'LICENCE']);
  const custom = settings.filename.trim();
  if (custom) {
    baseNames.add(custom);
  }
  if (settings.useConventionalFilename) {
    baseNames.add('COPYING');
    baseNames.add('UNLICENSE');
  }

  const names: string[] = [];
  for (const base of baseNames) {
    for (const extension of LICENSE_FILE_EXTENSIONS) {
      names.push(`${base}${extension}`);
    }
  }
  return names;
}

/** 在目标目录里找出真实存在的候选许可证文件（按 writer.ts 的文件名规则）。 */
async function findExistingLicenseFiles(
  folder: vscode.WorkspaceFolder,
  settings: LicenseSettings
): Promise<ExistingLicenseFile[]> {
  const found: ExistingLicenseFile[] = [];
  for (const name of candidateLicenseFileNames(settings)) {
    const uri = vscode.Uri.joinPath(folder.uri, name);
    if (await fileExists(uri)) {
      found.push({ uri, name });
    }
  }
  return found;
}

/** 多个候选时让用户选一个；返回 undefined 表示用户取消。 */
async function pickExistingLicenseFile(
  files: ExistingLicenseFile[]
): Promise<ExistingLicenseFile | undefined> {
  const picked = await vscode.window.showQuickPick(
    files.map((file) => ({ ...file, label: file.name })),
    { placeHolder: vscode.l10n.t('Select the LICENSE file to update.') }
  );
  return picked;
}

/** 默认许可证 key 为空时，复用「添加」命令的选择逻辑让用户选一个许可证。 */
async function pickUpdateLicense(deps: LicenseDeps): Promise<LicenseItem | undefined> {
  const common = await withRateLimitRetry(deps, (token) => fetchLicenses(token));
  const items = [...common, ...UNCOMMON_LICENSES];
  const settings = deps.store.getLicense();

  const quickPick: QuickPickLicense[] = toQuickPick(common, settings.defaultKey);
  quickPick.push({
    label: vscode.l10n.t('Uncommon licenses'),
    kind: vscode.QuickPickItemKind.Separator
  });
  quickPick.push(...toQuickPick(UNCOMMON_LICENSES, settings.defaultKey));

  const selected = await vscode.window.showQuickPick(quickPick, {
    placeHolder: vscode.l10n.t('Select a license to update.')
  });
  if (!selected?.key) {
    return undefined;
  }
  return items.find((entry) => entry.key === selected.key);
}

/** 默认 key 非空时校验它在列表里；为空时让用户选。 */
async function resolveUpdateLicense(deps: LicenseDeps): Promise<LicenseItem | undefined> {
  const settings = deps.store.getLicense();
  if (settings.defaultKey) {
    const common = await withRateLimitRetry(deps, (token) => fetchLicenses(token));
    const items = [...common, ...UNCOMMON_LICENSES];
    const item = items.find(
      (entry) => entry.key === settings.defaultKey || entry.spdx_id === settings.defaultKey
    );
    if (item) {
      return item;
    }
    vscode.window.showErrorMessage(
      vscode.l10n.t('Default license {0} was not found.', settings.defaultKey)
    );
    return undefined;
  }
  return pickUpdateLicense(deps);
}

/**
 * diff 预览内容：更新流程开始时写入，TextDocumentContentProvider 读取。
 * 同一时刻只有一条更新流程，模块级 holder 即可。
 */
const updatePreviewHolder: { content: string | undefined } = { content: undefined };

/** 「更新已有 LICENSE」主流程：定位 → 生成新内容 → diff 预览 → 确认后写回。 */
export async function updateLicenseFile(deps: LicenseDeps): Promise<void> {
  try {
    const folder = await resolveTargetFolder();
    if (!folder) {
      vscode.window.showErrorMessage(vscode.l10n.t('No folder to update a license.'));
      return;
    }

    const settings = deps.store.getLicense();
    const existing = await findExistingLicenseFiles(folder, settings);
    if (existing.length === 0) {
      vscode.window.showErrorMessage(
        vscode.l10n.t('No existing LICENSE found to update. Use an "Add" command instead.')
      );
      return;
    }
    const target =
      existing.length === 1 ? existing[0] : await pickExistingLicenseFile(existing);
    if (!target) {
      return;
    }

    const item = await resolveUpdateLicense(deps);
    if (!item) {
      return;
    }

    const license = await withRateLimitRetry(deps, (token) => fetchLicense(item.key, token));
    const { author, year } = await resolveAuthorAndYear(settings, folder.uri.fsPath);
    const body = renderLicenseBody(license.body, item.key, author, year);
    logInfo(`Updating ${target.name} with license ${item.key}`);

    updatePreviewHolder.content = body;
    const previewUri = vscode.Uri.parse(
      `${LICENSE_UPDATE_PREVIEW_SCHEME}://update/${encodeURIComponent(target.uri.fsPath)}`
    );
    await vscode.commands.executeCommand(
      'vscode.diff',
      target.uri,
      previewUri,
      vscode.l10n.t('Update {0}', target.name)
    );

    const overwrite = vscode.l10n.t('Overwrite');
    const cancel = vscode.l10n.t('Cancel');
    const choice = await vscode.window.showInformationMessage(
      vscode.l10n.t('Overwrite {0} with the regenerated content?', target.name),
      overwrite,
      cancel
    );
    if (choice !== overwrite) {
      return;
    }

    await vscode.workspace.fs.writeFile(target.uri, new TextEncoder().encode(body));
    vscode.window.showInformationMessage(vscode.l10n.t('Updated {0}.', target.name));
  } catch (error) {
    logError('Failed to update the existing LICENSE', error);
    vscode.window.showErrorMessage(
      vscode.l10n.t('Failed to update license: {0}', (error as Error).message)
    );
  }
}

/**
 * 注册「更新已有 LICENSE」命令与 diff 预览用的虚拟文档 provider。
 * 返回的 Disposable 列表由 activate 侧 push 进 context.subscriptions。
 */
export function registerLicenseUpdateCommand(deps: LicenseDeps): vscode.Disposable[] {
  const provider: vscode.TextDocumentContentProvider = {
    provideTextDocumentContent: (): string => updatePreviewHolder.content ?? ''
  };

  return [
    vscode.workspace.registerTextDocumentContentProvider(
      LICENSE_UPDATE_PREVIEW_SCHEME,
      provider
    ),
    vscode.commands.registerCommand(LICENSE_UPDATE_COMMAND, () => updateLicenseFile(deps))
  ];
}
