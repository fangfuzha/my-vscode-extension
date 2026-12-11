/**
 * JSON5 的解析、格式化与诊断位置换算（纯函数，不依赖 vscode）。
 *
 * json5 抛出的 SyntaxError 带 1 基的 lineNumber / columnNumber
 * （例：`JSON5: invalid character '{' at 2:1`）。这里统一归一化为
 * 1 基的 Json5ParseError，再换算成编辑器用的 0 基范围，
 * 方便 scripts/check-json5.mjs 直接覆盖。
 */
import JSON5 from 'json5';

/** json5 解析错误：行、列都是 1 基，与 json5 抛出的 lineNumber / columnNumber 一致。 */
export interface Json5ParseError {
  message: string;
  line: number;
  column: number;
}

/** 格式化选项：缩进宽度与是否用空格。 */
export interface FormatOptions {
  tabSize: number;
  insertSpaces: boolean;
}

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: Json5ParseError };

export type FormatResult = { ok: true; formatted: string } | { ok: false; error: Json5ParseError };

/** 编辑器用的 0 基范围，覆盖出错字符本身。 */
export interface Json5ErrorRange {
  startLine: number;
  startCharacter: number;
  endLine: number;
  endCharacter: number;
}

/** 把 json5 抛出的错误归一化；拿不到行列时退回 1:1。 */
export function normalizeJson5Error(error: unknown): Json5ParseError {
  const message = error instanceof Error ? error.message : String(error);
  const candidate = error as { lineNumber?: unknown; columnNumber?: unknown } | null;
  const line = Number.isInteger(candidate?.lineNumber)
    ? Number(candidate!.lineNumber)
    : 1;
  const column = Number.isInteger(candidate?.columnNumber)
    ? Number(candidate!.columnNumber)
    : 1;
  return { message, line, column };
}

/** 解析一段 JSON5 文本；失败时不抛错，把错误交给调用方。 */
export function parseJson5(text: string): ParseResult {
  try {
    return { ok: true, value: JSON5.parse(text) };
  } catch (error) {
    return { ok: false, error: normalizeJson5Error(error) };
  }
}

/**
 * 按缩进设置重写整篇文档。
 *
 * 保留原文件末尾是否有换行的习惯：原文以 \n 结尾时，格式化结果同样补一个换行。
 */
export function formatJson5(text: string, options: FormatOptions): FormatResult {
  const parsed = parseJson5(text);
  if (!parsed.ok) {
    return parsed;
  }
  const tabSize = Math.max(Math.round(options.tabSize) || 1, 1);
  const indent = options.insertSpaces ? ' '.repeat(tabSize) : '\t';
  const formatted = JSON5.stringify(parsed.value, null, indent) ?? text;
  const withTrailingNewline = text.endsWith('\n') ? formatted + '\n' : formatted;
  return { ok: true, formatted: withTrailingNewline };
}

/** 把 1 基的错误位置换算成编辑器用的 0 基范围。 */
export function rangeFromJson5Error(error: Json5ParseError): Json5ErrorRange {
  const startLine = Math.max(error.line - 1, 0);
  const startCharacter = Math.max(error.column - 1, 0);
  return {
    startLine,
    startCharacter,
    endLine: startLine,
    endCharacter: startCharacter + 1
  };
}
