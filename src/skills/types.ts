/**
 * Skill 导入相关的数据结构。
 *
 * 持久化部分（SkillImport）存在 globalState 里，会参与 Settings Sync，
 * 所以同步到别的机器的是「来源链接」，内容由各机器自己拉取。
 */

/** 一条导入记录（持久化）。 */
export interface SkillImport {
  /** 稳定 id，管理操作用它定位。 */
  id: string;
  /** SKILL.md 里声明的 name，同时是安装目录名。 */
  name: string;
  /** 仓库地址，直接交给 git clone。 */
  repo: string;
  /** 仓库内的子目录，空表示仓库根目录。 */
  subdir: string;
  /** 分支或 tag，空表示仓库默认分支。 */
  branch: string;
  /** 用户当初输入的原始链接，面板上展示用。 */
  source: string;
  /** 是否跟随仓库自动更新。 */
  autoUpdate: boolean;
  /** 当前已安装的 commit。 */
  installedCommit?: string;
  /** 导入时间（毫秒时间戳）。 */
  importedAt: number;
}

/** 运行时状态，不持久化。 */
export interface SkillStatus {
  import: SkillImport;
  /** 本机是否已经装好。 */
  installed: boolean;
  /** 远端是否有新 commit。 */
  hasUpdate: boolean;
  /** 最近一次检查到的远端 commit。 */
  remoteCommit?: string;
  /** 出错时的说明。 */
  error?: string;
}

/** 安装时写进技能目录的标记文件，说明这个技能由本扩展管理。 */
export interface SkillMarker {
  /** 固定值，用来识别「这是本扩展装的」。 */
  managedBy: string;
  repo: string;
  subdir: string;
  branch: string;
  commit?: string;
  importedAt: number;
}

/** 标记文件名与 managedBy 取值。 */
export const MARKER_FILE = '.vscode-skill.json';
export const MANAGED_BY = 'fangfuzha-vscode-extension';
