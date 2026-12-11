/**
 * JSON5 语法诊断：文档打开、变更（防抖）与保存时校验。
 *
 * 解析失败按 json5 报的 1 基行列标出错误位置，解析成功清空该文件的诊断。
 */
import * as vscode from 'vscode';

import { parseJson5, rangeFromJson5Error } from './format';

/** 诊断防抖间隔（毫秒）。 */
const DIAGNOSTIC_DEBOUNCE_MS = 300;

/** 校验一段 JSON5 文本：成功时 diagnostics 为空，失败时带一条错误诊断。 */
export function buildDiagnostics(text: string): {
  valid: boolean;
  diagnostics: vscode.Diagnostic[];
} {
  const parsed = parseJson5(text);
  if (parsed.ok) {
    return { valid: true, diagnostics: [] };
  }
  const { error } = parsed;
  const range = rangeFromJson5Error(error);
  const diagnostic = new vscode.Diagnostic(
    new vscode.Range(
      range.startLine,
      range.startCharacter,
      range.endLine,
      range.endCharacter
    ),
    vscode.l10n.t(
      'Invalid JSON5 at line {0}, column {1}: {2}',
      error.line,
      error.column,
      error.message
    ),
    vscode.DiagnosticSeverity.Error
  );
  diagnostic.source = 'json5';
  return { valid: false, diagnostics: [diagnostic] };
}

/**
 * 持有 DiagnosticCollection，按文档生命周期刷新诊断。
 *
 * 所有 disposable 由模块入口统一 push 进 context.subscriptions。
 */
export class Json5Diagnostics {
  private readonly collection = vscode.languages.createDiagnosticCollection('json5');
  private readonly pending = new Map<string, ReturnType<typeof setTimeout>>();

  /** 立即校验一个文档。 */
  validate(document: vscode.TextDocument): void {
    if (document.languageId !== 'json5') {
      return;
    }
    const { valid, diagnostics } = buildDiagnostics(document.getText());
    if (valid) {
      this.collection.delete(document.uri);
    } else {
      this.collection.set(document.uri, diagnostics);
    }
  }

  /** 防抖校验：连续输入时只会在停顿约 300ms 后跑一次。 */
  schedule(document: vscode.TextDocument): void {
    if (document.languageId !== 'json5') {
      return;
    }
    const key = document.uri.toString();
    const existing = this.pending.get(key);
    if (existing) {
      clearTimeout(existing);
    }
    const timer = setTimeout(() => {
      this.pending.delete(key);
      this.validate(document);
    }, DIAGNOSTIC_DEBOUNCE_MS);
    this.pending.set(key, timer);
  }

  /** 重新校验当前可见的 .json5 文档（面板 refresh 时调用）。 */
  refresh(): void {
    for (const editor of vscode.window.visibleTextEditors) {
      this.validate(editor.document);
    }
  }

  /** 释放防抖定时器与诊断集合。 */
  dispose(): void {
    for (const timer of this.pending.values()) {
      clearTimeout(timer);
    }
    this.pending.clear();
    this.collection.clear();
    this.collection.dispose();
  }
}
