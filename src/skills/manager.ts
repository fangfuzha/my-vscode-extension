/**
 * Skill 导入管理：把 git 仓库里的 skill 装到标准技能目录，并跟踪更新。
 *
 * 职责分工：
 * - source.ts  解析来源链接（纯函数）
 * - git.ts     调 git CLI（纯 Node）
 * - install.ts 落盘到 ~/.agents/skills，并写管理标记
 * - manager.ts 串起整个流程，并维护导入记录
 *
 * 导入记录存在 globalState 里，会随 Settings Sync 同步到别的机器；
 * 同步的是「来源链接」，技能内容由每台机器自己拉取。
 */
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';

import { logError, logInfo } from '../logger';
import {
  cloneRepo,
  currentCommit,
  lsRemoteCommit,
  updateRepo
} from './git';
import {
  findSkillFiles,
  installSkillDirectory,
  readMarker,
  skillDirectory,
  uninstallSkillDirectory
} from './install';
import {
  buildSkillCandidates,
  isValidSkillName,
  parseSkillFrontmatter,
  parseSkillSource,
  SkillCandidate
} from './source';
import { MANAGED_BY, SkillImport, SkillMarker, SkillStatus } from './types';

/** 面板需要的技能数据（文案在扩展侧取好，面板不查翻译表）。 */
export interface SkillsPayload {
  items: SkillPayloadItem[];
  emptyText: string;
}

export interface SkillPayloadItem {
  id: string;
  name: string;
  source: string;
  installed: boolean;
  hasUpdate: boolean;
  autoUpdate: boolean;
  statusText: string;
  autoUpdateLabel: string;
  updateLabel: string;
  removeLabel: string;
}

export interface SkillsModule {
  /** 重新读取导入记录。 */
  refresh: () => Promise<void>;
  /** 当前所有导入记录及其运行时状态。 */
  getStatuses: () => SkillStatus[];
  /** 面板直接消费的技能数据。 */
  getPayload: () => SkillsPayload;
  /** 从链接导入一个 skill。 */
  importSkill: (url: string, subdir?: string, branch?: string) => Promise<boolean>;
  /** 扫描仓库里全部 skill 候选（克隆到临时目录，用完清理）。 */
  scanRepoCandidates: (
    url: string,
    branch?: string,
    scratchRoot?: string
  ) => Promise<SkillCandidate[]>;
  /** 从仓库批量导入多个 skill；selections 是 subdir 列表。 */
  importSkills: (
    url: string,
    branch?: string,
    selections?: string[]
  ) => Promise<{ ok: string[]; failed: { subdir: string; reason: string }[] }>;
  /** 更新指定 skill。 */
  update: (id: string) => Promise<boolean>;
  /** 移除指定 skill。 */
  remove: (id: string) => Promise<boolean>;
  /** 切换某个 skill 的自动更新。 */
  setAutoUpdate: (id: string, value: boolean) => Promise<void>;
  /** 检查是否有更新；autoUpdate 的会直接更新。 */
  checkForUpdates: (options?: { notify?: boolean }) => Promise<void>;
}

/** 导入记录在 globalState 里的键。 */
export const IMPORTS_KEY = 'skills.imports';

function newId(): string {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

/** 读取导入记录。 */
export function readImports(context: vscode.ExtensionContext): SkillImport[] {
  const raw = context.globalState.get<string>(IMPORTS_KEY, '[]');
  try {
    const parsed = JSON.parse(raw) as SkillImport[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** 写回导入记录。 */
export async function writeImports(
  context: vscode.ExtensionContext,
  imports: SkillImport[]
): Promise<void> {
  await context.globalState.update(IMPORTS_KEY, JSON.stringify(imports));
}

/** 本地克隆目录。 */
function cloneDirectory(context: vscode.ExtensionContext, id: string): string {
  return path.join(context.globalStorageUri.fsPath, 'skills', id, 'repo');
}

/**
 * 找到 skill 所在目录。
 *
 * 优先用链接里指定的子目录；没指定就用仓库根目录。
 * 找不到时把仓库里现存的 SKILL.md 列出来，方便用户改链接。
 */
async function resolveSkillDirectory(
  cloneDir: string,
  subdir: string
): Promise<{ directory?: string; error?: string }> {
  const candidate = subdir ? path.join(cloneDir, subdir) : cloneDir;
  const skillFile = path.join(candidate, 'SKILL.md');
  const exists = await fs
    .stat(skillFile)
    .then(() => true)
    .catch(() => false);
  if (exists) {
    return { directory: candidate };
  }

  const found = await findSkillFiles(cloneDir);
  const hint = found.length
    ? vscode.l10n.t(
        'No SKILL.md in the selected directory. Found: {0}',
        found.map((item) => path.relative(cloneDir, item)).join(', ')
      )
    : vscode.l10n.t('No SKILL.md found in this repository.');
  return { error: hint };
}

export function registerSkillsModule(
  context: vscode.ExtensionContext
): SkillsModule {
  let imports = readImports(context);
  const statuses = new Map<string, SkillStatus>();

  const refresh = async (): Promise<void> => {
    imports = readImports(context);
    for (const item of imports) {
      const previous = statuses.get(item.id);
      statuses.set(item.id, {
        import: item,
        installed: previous?.installed ?? false,
        hasUpdate: previous?.hasUpdate ?? false,
        remoteCommit: previous?.remoteCommit,
        error: previous?.error
      });
    }
    // 清掉已经被删掉的记录
    for (const id of [...statuses.keys()]) {
      if (!imports.some((item) => item.id === id)) {
        statuses.delete(id);
      }
    }
  };

  const getStatuses = (): SkillStatus[] =>
    imports.map((item) => {
      const status = statuses.get(item.id);
      return (
        status ?? {
          import: item,
          installed: false,
          hasUpdate: false
        }
      );
    });

  /** 状态行文案。 */
  const statusText = (status: SkillStatus): string => {
    if (status.error) {
      return status.error;
    }
    const commit = status.import.installedCommit;
    const short = commit ? commit.slice(0, 7) : '';
    if (!status.installed) {
      return vscode.l10n.t(
        'Not installed on this machine yet. Use "Update now" to pull it.'
      );
    }
    if (status.hasUpdate) {
      return vscode.l10n.t('Update available (installed {0}).', short);
    }
    return vscode.l10n.t('Up to date ({0}).', short);
  };

  const getPayload = (): SkillsPayload => ({
    items: getStatuses().map((status) => ({
      id: status.import.id,
      name: status.import.name,
      source: status.import.source,
      installed: status.installed,
      hasUpdate: status.hasUpdate,
      autoUpdate: status.import.autoUpdate,
      statusText: statusText(status),
      autoUpdateLabel: vscode.l10n.t('Follow updates automatically'),
      updateLabel: vscode.l10n.t('Update now'),
      removeLabel: vscode.l10n.t('Remove')
    })),
    emptyText: vscode.l10n.t(
      'No skill imported yet. Paste a repository link above to import one.'
    )
  });

  const save = async (next: SkillImport[]): Promise<void> => {
    imports = next;
    await writeImports(context, next);
  };

  /**
   * 把某个导入记录对应的 skill 复制到标准目录。
   *
   * cloneDir 缺省用记录自己的克隆目录；批量导入时可以传扫描用的临时目录，
   * 省掉每选一个 skill 就克隆一次的开销。
   */
  const install = async (
    item: SkillImport,
    commit?: string,
    cloneDirOverride?: string
  ): Promise<boolean> => {
    const cloneDir = cloneDirOverride ?? cloneDirectory(context, item.id);
    const resolved = await resolveSkillDirectory(cloneDir, item.subdir);
    if (!resolved.directory) {
      statuses.set(item.id, {
        import: item,
        installed: false,
        hasUpdate: false,
        error: resolved.error
      });
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: {0}', resolved.error ?? '')
      );
      return false;
    }

    const skillFile = path.join(resolved.directory, 'SKILL.md');
    const content = await fs.readFile(skillFile, 'utf8');
    const frontmatter = parseSkillFrontmatter(content);
    if (!frontmatter.name) {
      const error = vscode.l10n.t('SKILL.md has no name field.');
      statuses.set(item.id, {
        import: item,
        installed: false,
        hasUpdate: false,
        error
      });
      void vscode.window.showErrorMessage(vscode.l10n.t('Skills: {0}', error));
      return false;
    }
    if (!isValidSkillName(frontmatter.name)) {
      const error = vscode.l10n.t(
        'Invalid skill name "{0}". Use lowercase letters, numbers and hyphens only.',
        frontmatter.name
      );
      statuses.set(item.id, {
        import: item,
        installed: false,
        hasUpdate: false,
        error
      });
      void vscode.window.showErrorMessage(vscode.l10n.t('Skills: {0}', error));
      return false;
    }

    const marker: SkillMarker = {
      managedBy: MANAGED_BY,
      repo: item.repo,
      subdir: item.subdir,
      branch: item.branch,
      commit,
      importedAt: item.importedAt
    };

    const result = await installSkillDirectory(resolved.directory, frontmatter.name, marker);
    if (!result.installed) {
      const error = vscode.l10n.t(
        'A skill named "{0}" already exists and was not installed by this extension.',
        frontmatter.name
      );
      statuses.set(item.id, {
        import: item,
        installed: false,
        hasUpdate: false,
        error
      });
      void vscode.window.showErrorMessage(vscode.l10n.t('Skills: {0}', error));
      return false;
    }

    const next = { ...item, name: frontmatter.name, installedCommit: commit };
    await save(imports.map((entry) => (entry.id === item.id ? next : entry)));
    statuses.set(item.id, {
      import: next,
      installed: true,
      hasUpdate: false,
      remoteCommit: commit
    });
    logInfo('Skill 已安装：' + frontmatter.name);
    return true;
  };

  const importSkill = async (
    url: string,
    subdir?: string,
    branch?: string
  ): Promise<boolean> => {
    const parsed = parseSkillSource(url);
    if (!parsed) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: cannot understand the repository link.')
      );
      return false;
    }

    const effectiveSubdir = (subdir ?? parsed.subdir).trim().replace(/^\/+|\/+$/g, '');
    const effectiveBranch = (branch ?? parsed.branch).trim();

    const id = newId();
    const cloneDir = cloneDirectory(context, id);
    await fs.mkdir(path.dirname(cloneDir), { recursive: true });

    try {
      await cloneRepo(parsed.repo, effectiveBranch, cloneDir);
    } catch (error) {
      logError('Skill 克隆失败：' + parsed.repo, error);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: failed to clone {0}. {1}', parsed.repo, String(error))
      );
      await fs.rm(path.dirname(cloneDir), { recursive: true, force: true });
      return false;
    }

    const commit = await currentCommit(cloneDir);
    const item: SkillImport = {
      id,
      name: path.basename(effectiveSubdir || parsed.repoName),
      repo: parsed.repo,
      subdir: effectiveSubdir,
      branch: effectiveBranch,
      source: url.trim(),
      autoUpdate: false,
      installedCommit: commit,
      importedAt: Date.now()
    };

    await save([...imports, item]);
    return install(item, commit);
  };

  /** 批量导入的临时扫描目录（globalStorageUri 下，用完即删）。 */
  function scanRoot(id: string): string {
    return path.join(context.globalStorageUri.fsPath, 'skills', '_scan', id);
  }

  /**
   * 扫描仓库里的全部 skill。
   *
   * 克隆到临时目录（默认 globalStorageUri/skills/_scan/<id>/repo），
   * 用 findSkillFiles + buildSkillCandidates 生成候选，用完清理临时目录。
   * scratchRoot 可注入，便于把克隆指到工作区内的临时目录做验证。
   */
  const scanRepoCandidates = async (
    url: string,
    branch?: string,
    scratchRootOverride?: string
  ): Promise<SkillCandidate[]> => {
    const parsed = parseSkillSource(url);
    if (!parsed) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: cannot understand the repository link.')
      );
      return [];
    }

    const effectiveBranch = (branch ?? parsed.branch).trim();
    const root = scratchRootOverride ?? scanRoot(newId());
    const cloneDir = path.join(root, 'repo');
    await fs.mkdir(root, { recursive: true });

    try {
      await cloneRepo(parsed.repo, effectiveBranch, cloneDir);
    } catch (error) {
      logError('Skill 扫描克隆失败：' + parsed.repo, error);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: failed to clone {0}. {1}', parsed.repo, String(error))
      );
      await fs.rm(root, { recursive: true, force: true });
      return [];
    }

    try {
      const found = await findSkillFiles(cloneDir);
      const candidates = await buildSkillCandidates(found, cloneDir, (file) =>
        fs.readFile(file, 'utf8')
      );
      return candidates;
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  };

  /**
   * 批量导入：selections 是 subdir 列表，逐条建导入记录并安装。
   *
   * 一条记录仍然对应一个 skill，skills.imports 的结构与同步语义不变；
   * 安装复用 install()，标记与「只更新带标记的目录」的规则完全一致。
   */
  const importSkills = async (
    url: string,
    branch?: string,
    selections: string[] = []
  ): Promise<{ ok: string[]; failed: { subdir: string; reason: string }[] }> => {
    const parsed = parseSkillSource(url);
    if (!parsed) {
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: cannot understand the repository link.')
      );
      return { ok: [], failed: [] };
    }

    const effectiveBranch = (branch ?? parsed.branch).trim();
    const root = scanRoot(newId());
    const cloneDir = path.join(root, 'repo');
    await fs.mkdir(root, { recursive: true });

    try {
      await cloneRepo(parsed.repo, effectiveBranch, cloneDir);
    } catch (error) {
      logError('Skill 批量导入克隆失败：' + parsed.repo, error);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: failed to clone {0}. {1}', parsed.repo, String(error))
      );
      await fs.rm(root, { recursive: true, force: true });
      return { ok: [], failed: [] };
    }

    const commit = await currentCommit(cloneDir);
    const ok: string[] = [];
    const failed: { subdir: string; reason: string }[] = [];

    for (const rawSelection of selections) {
      const subdir = rawSelection.trim().replace(/^\/+|\/+$/g, '');
      if (!subdir) {
        continue;
      }

      const item: SkillImport = {
        id: newId(),
        name: path.basename(subdir),
        repo: parsed.repo,
        subdir,
        branch: effectiveBranch,
        source: url.trim(),
        autoUpdate: false,
        installedCommit: commit,
        importedAt: Date.now()
      };

      await save([...imports, item]);
      const succeeded = await install(item, commit, cloneDir);
      if (succeeded) {
        ok.push(item.name);
      } else {
        const status = statuses.get(item.id);
        failed.push({ subdir, reason: status?.error ?? 'unknown error' });
        await save(imports.filter((entry) => entry.id !== item.id));
        statuses.delete(item.id);
      }
    }

    await fs.rm(root, { recursive: true, force: true });
    return { ok, failed };
  };

  const update = async (id: string): Promise<boolean> => {
    const item = imports.find((entry) => entry.id === id);
    if (!item) {
      return false;
    }
    const cloneDir = cloneDirectory(context, id);
    try {
      await fs.mkdir(path.dirname(cloneDir), { recursive: true });
      // 批量导入的记录没有自己的克隆目录：缺失时先克隆一次，之后照常 fetch 更新
      if (!(await fs.stat(cloneDir).then(() => true).catch(() => false))) {
        await cloneRepo(item.repo, item.branch, cloneDir);
      }
      const commit = await updateRepo(cloneDir, item.branch);
      const next = { ...item, installedCommit: commit };
      await save(imports.map((entry) => (entry.id === id ? next : entry)));
      statuses.set(id, {
        import: next,
        installed: true,
        hasUpdate: false,
        remoteCommit: commit
      });
      return install(next, commit);
    } catch (error) {
      logError('Skill 更新失败：' + item.repo, error);
      void vscode.window.showErrorMessage(
        vscode.l10n.t('Skills: failed to update {0}. {1}', item.name, String(error))
      );
      return false;
    }
  };

  const setAutoUpdate = async (id: string, value: boolean): Promise<void> => {
    const item = imports.find((entry) => entry.id === id);
    if (!item || item.autoUpdate === value) {
      return;
    }
    const next = { ...item, autoUpdate: value };
    await save(imports.map((entry) => (entry.id === id ? next : entry)));
    const previous = statuses.get(id);
    statuses.set(id, {
      import: next,
      installed: previous?.installed ?? false,
      hasUpdate: previous?.hasUpdate ?? false,
      remoteCommit: previous?.remoteCommit,
      error: previous?.error
    });
  };

  const remove = async (id: string): Promise<boolean> => {
    const item = imports.find((entry) => entry.id === id);
    if (!item) {
      return false;
    }
    await uninstallSkillDirectory(item.name);
    await fs.rm(path.dirname(cloneDirectory(context, id)), {
      recursive: true,
      force: true
    });
    await save(imports.filter((entry) => entry.id !== id));
    statuses.delete(id);
    logInfo('Skill 已移除：' + item.name);
    return true;
  };

  const checkForUpdates = async (options?: { notify?: boolean }): Promise<void> => {
    for (const item of imports) {
      try {
        const remote = await lsRemoteCommit(item.repo, item.branch);
        const installed = await readMarker(skillDirectory(item.name));
        const current = installed?.commit ?? item.installedCommit;
        const hasUpdate = Boolean(remote && current && remote !== current);
        const previous = statuses.get(item.id);
        statuses.set(item.id, {
          import: item,
          installed: Boolean(installed),
          hasUpdate,
          remoteCommit: remote,
          error: previous?.error
        });

        if (hasUpdate && item.autoUpdate) {
          await update(item.id);
        }
      } catch (error) {
        logError('Skill 更新检查失败：' + item.repo, error);
        const previous = statuses.get(item.id);
        statuses.set(item.id, {
          import: item,
          installed: previous?.installed ?? false,
          hasUpdate: false,
          error: vscode.l10n.t('Skills: cannot reach {0}.', item.repo)
        });
      }
    }

    const outdated = getStatuses().filter((status) => status.hasUpdate);
    if (outdated.length > 0 && options?.notify !== false) {
      const choice = await vscode.window.showInformationMessage(
        outdated.length === 1
          ? vscode.l10n.t(
              'Skill "{0}" has an update available.',
              outdated[0].import.name
            )
          : vscode.l10n.t('{0} skills have updates available.', outdated.length),
        vscode.l10n.t('Update now')
      );
      if (choice) {
        for (const status of outdated) {
          await update(status.import.id);
        }
      }
    }
  };

  // 批量导入命令：链接 → 扫描 → 多选 → 逐条导入 → 汇总
  context.subscriptions.push(
    vscode.commands.registerCommand('my-vscode-extension.skills.importFromRepo', async () => {
      const stored = context.globalState.get<string>('skills.source') ?? '';
      const url = await vscode.window.showInputBox({
        prompt: vscode.l10n.t(
          'Skills: paste the repository link to import skills from.'
        ),
        value: stored,
        ignoreFocusOut: true,
        validateInput: (value) =>
          parseSkillSource(value) ? undefined : ''
      });
      if (!url) {
        return;
      }

      const parsed = parseSkillSource(url);
      if (!parsed) {
        void vscode.window.showErrorMessage(
          vscode.l10n.t('Skills: cannot understand the repository link.')
        );
        return;
      }

      const candidates = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Window,
          title: vscode.l10n.t('Skills: scanning {0} for skills…', parsed.repo)
        },
        () => scanRepoCandidates(url)
      );

      if (candidates.length === 0) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Skills: no SKILL.md found in this repository.')
        );
        return;
      }

      // QuickPickItem 没有 disabled / canSelectMany 属性：多选只能靠
      // options.canPickMany（那样返回值才是数组），非法项也无法在列表里禁用。
      // 所以只把合法候选放进列表，非法项跳过并记进日志。
      const valid = candidates.filter((candidate) => candidate.valid);
      const invalid = candidates.filter((candidate) => !candidate.valid);

      if (valid.length === 0) {
        void vscode.window.showWarningMessage(
          vscode.l10n.t('Skills: no valid skill found in this repository.')
        );
        return;
      }

      const items: (vscode.QuickPickItem & { subdir: string })[] = valid.map(
        (candidate) => ({
          label: candidate.name ?? (candidate.subdir || '(unnamed)'),
          description: candidate.subdir,
          detail: candidate.description || '',
          subdir: candidate.subdir
        })
      );

      const picked = await vscode.window.showQuickPick(items, {
        canPickMany: true,
        placeHolder: vscode.l10n.t('Skills: choose the skills to import.')
      });
      if (!picked || picked.length === 0) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Skills: canceled.')
        );
        return;
      }

      if (invalid.length > 0) {
        logInfo(
          '批量导入跳过 ' +
            invalid.length +
            ' 个非法 skill：' +
            invalid
              .map(
                (candidate) =>
                  (candidate.subdir || '(root)') +
                  '（' +
                  (candidate.reason ?? '') +
                  '）'
              )
              .join('；')
        );
      }

      const result = await importSkills(
        url,
        undefined,
        picked.map((item) => item.subdir)
      );

      if (result.failed.length === 0) {
        void vscode.window.showInformationMessage(
          vscode.l10n.t('Skills: imported {0} skills successfully.', result.ok.length)
        );
        return;
      }

      void vscode.window.showErrorMessage(
        vscode.l10n.t(
          'Skills: imported {0} of {1} skills; {2} failed.',
          result.ok.length,
          result.ok.length + result.failed.length,
          result.failed.length
        ),
        result.failed
          .map((failure) => failure.subdir + ': ' + failure.reason)
          .join('\n')
      );
    })
  );

  return {
    refresh,
    getStatuses,
    getPayload,
    importSkill,
    scanRepoCandidates,
    importSkills,
    update,
    remove,
    setAutoUpdate,
    checkForUpdates
  };
}
