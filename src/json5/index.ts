/**
 * JSON5 模块入口：整篇 / 选区格式化 + 语法诊断 + 两条命令。
 *
 * 解析与生成替换文本都在 src/json5/format.ts 的纯函数里，
 * 这里只负责把它们接到 vscode 的格式化提供器、诊断集合与命令上。
 */
import * as vscode from 'vscode';

import { logInfo } from '../logger';
import { buildDiagnostics, Json5Diagnostics } from './diagnostic';
import { formatJson5, FormatOptions } from './format';

export interface Json5Module {
  /** 重新校验当前可见的 .json5 文档。 */
  refresh: () => void;
}

/** 缩进选项取自编辑器设置（editor.tabSize / editor.insertSpaces），按文档作用域读取。 */
function readIndentOptions(document: vscode.TextDocument): FormatOptions {
  const config = vscode.workspace.getConfiguration('editor', document);
  const tabSize = config.get<number>('tabSize', 4) || 4;
  const insertSpaces = config.get<boolean>('insertSpaces', true);
  return { tabSize, insertSpaces };
}

/** 整篇重写的编辑；解析失败或无变化时返回空数组（不改动文档）。 */
function fullDocumentEdits(document: vscode.TextDocument): vscode.TextEdit[] {
  const result = formatJson5(document.getText(), readIndentOptions(document));
  if (!result.ok || result.formatted === document.getText()) {
    return [];
  }
  return [new vscode.TextEdit(new vscode.Range(0, 0, document.lineCount, 0), result.formatted)];
}

/**
 * 选区格式化：选区本身是完整 JSON5 值时直接格式化它，
 * 否则返回空数组，交给整篇格式化（Shift+Alt+F）处理。
 */
function rangeEdits(document: vscode.TextDocument, range: vscode.Range): vscode.TextEdit[] {
  const selected = document.getText(range);
  if (!selected) {
    return [];
  }
  const result = formatJson5(selected, readIndentOptions(document));
  if (!result.ok || result.formatted === selected) {
    return [];
  }
  return [new vscode.TextEdit(range, result.formatted)];
}

/** 命令目标：优先当前活动编辑器，其次任意可见的 .json5 编辑器。 */
function pickJson5Editor(): vscode.TextEditor | undefined {
  return (
    vscode.window.activeTextEditor ??
    vscode.window.visibleTextEditors.find((editor) => editor.document.languageId === 'json5')
  );
}

function noJson5Editor(): void {
  void vscode.window.showWarningMessage(vscode.l10n.t('Open a .json5 file first.'));
}

/** 命令：格式化当前 .json5 文档。 */
async function formatActiveDocument(): Promise<void> {
  const editor = pickJson5Editor();
  if (!editor || editor.document.languageId !== 'json5') {
    noJson5Editor();
    return;
  }
  const result = formatJson5(editor.document.getText(), readIndentOptions(editor.document));
  if (!result.ok) {
    // 解析失败时不改动文档，错误交给诊断与提示
    void vscode.window.showErrorMessage(
      vscode.l10n.t('Cannot format JSON5: {0}', result.error.message)
    );
    return;
  }
  if (result.formatted === editor.document.getText()) {
    void vscode.window.showInformationMessage(vscode.l10n.t('The JSON5 document is already formatted.'));
    return;
  }
  const edit = new vscode.WorkspaceEdit();
  edit.set(editor.document.uri, [
    new vscode.TextEdit(new vscode.Range(0, 0, editor.document.lineCount, 0), result.formatted)
  ]);
  await vscode.workspace.applyEdit(edit);
  logInfo('已格式化 JSON5 文档');
  void vscode.window.showInformationMessage(vscode.l10n.t('Formatted the JSON5 document.'));
}

/** 命令：立即校验当前 .json5 文档并用通知给出结果。 */
function validateActiveDocument(diagnostics: Json5Diagnostics): void {
  const editor = pickJson5Editor();
  if (!editor || editor.document.languageId !== 'json5') {
    noJson5Editor();
    return;
  }
  diagnostics.validate(editor.document);
  const { valid, diagnostics: found } = buildDiagnostics(editor.document.getText());
  if (valid) {
    void vscode.window.showInformationMessage(vscode.l10n.t('The JSON5 document is valid.'));
  } else if (found.length > 0) {
    void vscode.window.showErrorMessage(found[0].message);
  }
}

export function registerJson5Module(context: vscode.ExtensionContext): Json5Module {
  const diagnostics = new Json5Diagnostics();
  context.subscriptions.push({ dispose: () => diagnostics.dispose() });

  // 诊断触发时机：打开、变更（防抖）、保存
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((document) => diagnostics.validate(document)),
    vscode.workspace.onDidChangeTextDocument((event) => diagnostics.schedule(event.document)),
    vscode.workspace.onDidSaveTextDocument((document) => diagnostics.validate(document))
  );

  // 激活时把已打开的 .json5 文档先校验一遍
  for (const document of vscode.workspace.textDocuments) {
    diagnostics.validate(document);
  }

  // 整篇格式化：Shift+Alt+F（editor.action.formatDocument）
  context.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider({ language: 'json5' }, {
      provideDocumentFormattingEdits: (document) => fullDocumentEdits(document)
    })
  );

  // 选区格式化：editor.action.formatSelection
  context.subscriptions.push(
    vscode.languages.registerDocumentRangeFormattingEditProvider({ language: 'json5' }, {
      provideDocumentRangeFormattingEdits: (document, range) => rangeEdits(document, range)
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('my-vscode-extension.json5.format', () =>
      formatActiveDocument()
    ),
    vscode.commands.registerCommand('my-vscode-extension.json5.validate', () =>
      validateActiveDocument(diagnostics)
    )
  );

  logInfo('JSON5 格式化与诊断模块已注册');

  return {
    refresh: () => diagnostics.refresh()
  };
}
