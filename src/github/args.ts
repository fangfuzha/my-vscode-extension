/**
 * 命令参数解析。
 *
 * VS Code 不同入口传进来的参数形态并不一致：
 * - `explorer/context` 传 `vscode.Uri`（多选时是 Uri 数组）
 * - `editor/context` 传 `vscode.Uri`
 * - 命令面板 / 快捷键不带参数
 *
 * 这里不 import vscode，用结构化的类型描述 Uri，便于单测。
 */

/** Uri 的最小结构，只用到这两个字段。 */
export interface UriLike {
  scheme: string;
  fsPath: string;
}

/** 命令参数的所有可能形态。 */
export type CommandArgs = UriLike | UriLike[] | { fsPath?: string } | undefined;

/**
 * 从命令参数里取出目标文件的绝对路径。
 *
 * 只接受 `file` 协议的路径：untitled、git 等协议的文档没有磁盘路径，
 * 拼出来的仓库链接没有意义。
 */
export function fsPathFromArgs(args: CommandArgs): string | undefined {
  if (!args) {
    return undefined;
  }

  if (Array.isArray(args)) {
    // 资源管理器里多选时传数组，取第一个本地文件。
    return args.find((uri) => uri?.scheme === 'file')?.fsPath;
  }

  // Uri 有 scheme 属性；{ fsPath } 没有。用属性判断比 instanceof 更稳。
  if ('scheme' in args) {
    return args.scheme === 'file' ? args.fsPath : undefined;
  }

  return args.fsPath;
}
