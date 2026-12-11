// 校验 syntaxes/json5.json 的 JSON5 语法高亮规则，以及 src/json5/format.ts 的纯函数。
// 用法：pnpm run compile && node scripts/check-json5.mjs
//
// TextMate 会把一段文本切成多个 token（引号、注释、标点各自成段），
// 所以断言按「某个 token 的文本包含目标片段，且命中了目标 scope」来判断。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import onigModule from 'vscode-oniguruma';
import textmate from 'vscode-textmate';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const grammarPath = path.join(root, 'syntaxes', 'json5.json');

const wasm = fs.readFileSync(
  path.join(root, 'node_modules', 'vscode-oniguruma', 'release', 'onig.wasm')
);
await onigModule.loadWASM(wasm.buffer);

const grammar = JSON.parse(fs.readFileSync(grammarPath, 'utf8'));

const registry = new textmate.Registry({
  onigLib: Promise.resolve({
    createOnigScanner: (sources) => new onigModule.OnigScanner(sources),
    createOnigString: (str) => new onigModule.OnigString(str)
  }),
  loadGrammar: async (scopeName) =>
    scopeName === grammar.scopeName ? grammar : null
});

const sample = [
  '{',
  '  // 行注释',
  '  /** 文档注释 */',
  '  unquoted: "value",',
  '  $dollar_key: 1,',
  '  ключ: 2,',
  "  single: 'text',",
  "  escaped: 'a\\vb\\x41\\u00e9',",
  "  bad: 'a\\qb',",
  "  nul: 'a\\0b',",
  '  hex: 0xDEADBEEF,',
  '  leading: .5,',
  '  trailing: 5.,',
  '  exponent: 1e-3,',
  '  infinite: +Infinity,',
  '  negative: -Infinity,',
  '  notANumber: NaN,',
  '  list: [1, 2,],',
  '  flag: true,',
  '  nothing: null,'
].join('\n');

const tmGrammar = await registry.loadGrammar(grammar.scopeName);
if (!tmGrammar) {
  console.error('无法加载 grammar：' + grammar.scopeName);
  process.exit(1);
}

const lines = sample.split('\n');
let ruleStack = textmate.INITIAL;
const tokens = [];

for (const line of lines) {
  const result = tmGrammar.tokenizeLine(line, ruleStack);
  ruleStack = result.ruleStack;
  for (const token of result.tokens) {
    tokens.push({
      text: line.slice(token.startIndex, token.endIndex),
      scopes: token.scopes
    });
  }
}

const problems = [];

function expectScope(fragment, scope) {
  const hit = tokens.find(
    (token) => token.text.includes(fragment) && token.scopes.includes(scope)
  );
  if (!hit) {
    const related = tokens
      .filter((token) => token.text.includes(fragment))
      .map((token) => token.scopes.join(' | '));
    problems.push(
      '期望 ' +
        JSON.stringify(fragment) +
        ' 命中 scope ' +
        scope +
        '，实际为 ' +
        (related.length ? related.join(' / ') : '(没有相关 token)')
    );
  }
}

// 注释
expectScope('行注释', 'comment.line.double-slash.json5');
expectScope('文档注释', 'comment.block.documentation.json5');
// 字符串：单引号与双引号分别着色
expectScope('text', 'string.quoted.single.json5');
expectScope('value', 'string.quoted.double.json5');
// JSON5 2.x 的转义：\v、\0、\xHH、\uXXXX
expectScope('\\v', 'constant.character.escape.json5');
expectScope('\\x41', 'constant.character.escape.json5');
expectScope('\\u00e9', 'constant.character.escape.json5');
// 非法转义要标出来
expectScope('\\q', 'invalid.illegal.unrecognized-string-escape.json5');
expectScope('\\0', 'constant.character.escape.json5');
// 未加引号的键：ASCII、$ 前缀、Unicode 字母
expectScope('unquoted', 'string.key.json5');
expectScope('$dollar_key', 'string.key.json5');
expectScope('ключ', 'string.key.json5');
// 数字：十六进制、.5、5.、指数
expectScope('0xDEADBEEF', 'constant.hex.numeric.json5');
expectScope('.5', 'constant.dec.numeric.json5');
expectScope('5.', 'constant.dec.numeric.json5');
expectScope('1e-3', 'constant.dec.numeric.json5');
// 常量
expectScope('+Infinity', 'constant.language.json5');
expectScope('-Infinity', 'constant.language.json5');
expectScope('NaN', 'constant.language.json5');
expectScope('true', 'constant.language.json5');
expectScope('null', 'constant.language.json5');

// JSON5 允许尾逗号，不能误报分隔符错误
for (const scope of [
  'invalid.illegal.expected-array-separator.json5',
  'invalid.illegal.expected-dictionary-separator.json5'
]) {
  const hit = tokens.find((token) => token.scopes.includes(scope));
  if (hit) {
    problems.push('尾逗号被误报为错误：' + JSON.stringify(hit.text));
  }
}

if (problems.length > 0) {
  console.error('JSON5 语法高亮规则不符合预期：');
  for (const problem of problems) {
    console.error('  - ' + problem);
  }
  process.exit(1);
}

console.log(
  'JSON5 语法高亮规则正常：' +
    tokens.length +
    ' 个 token；注释、单双引号字符串、JSON5 2.x 转义、标识符键与各类数字均正确着色'
);

// ---- 纯函数：解析、格式化与诊断位置换算 ----
// 被测代码来自 pnpm run compile 的 out/ 产物，避免在脚本里手写 TypeScript 转译。
const formatPath = path.join(root, 'out', 'json5', 'format.js');
if (!fs.existsSync(formatPath)) {
  console.error('缺少 out/json5/format.js：请先运行 pnpm run compile');
  process.exit(1);
}
const { parseJson5, formatJson5, rangeFromJson5Error } = await import(
  pathToFileURL(formatPath).href
);

const formatProblems = [];

function expectFormat(condition, label) {
  if (!condition) {
    formatProblems.push(label);
  }
}

// 解析：JSON5 语法（无引号键、注释、尾逗号、单双引号字符串）
{
  const parsed = parseJson5("{a: 1, /* note */ b: 'x', c: [1, 2,],}");
  expectFormat(parsed.ok === true, '合法 JSON5 应解析成功');
  expectFormat(parsed.ok && parsed.value.a === 1, '无引号键 a 的值应为 1');
  expectFormat(parsed.ok && parsed.value.b === 'x', "单引号字符串 b 的值应为 'x'");
  expectFormat(parsed.ok && Array.isArray(parsed.value.c), '数组 c 应为数组');
}

// 解析失败：错误带 1 基行列（json5 2.2.3 实测：'{' 报 1:2，多行文档报 4:1）
{
  const failed = parseJson5('{');
  expectFormat(failed.ok === false, "输入 '{' 应解析失败");
  expectFormat(
    failed.ok === false && failed.error.message.includes('JSON5'),
    '解析错误消息应保留 json5 原文：实际为 ' +
      JSON.stringify(failed.ok ? '' : failed.error.message)
  );
  expectFormat(
    failed.ok === false && failed.error.line === 1 && failed.error.column === 2,
    "'{' 的错误位置应为 1:2，实际为 " +
      JSON.stringify(failed.ok ? [0, 0] : [failed.error.line, failed.error.column])
  );

  const multiline = parseJson5('{\n  a: 1,\n  bad\n');
  expectFormat(multiline.ok === false, '残缺的多行文档应解析失败');
  expectFormat(
    multiline.ok === false && multiline.error.line === 4 && multiline.error.column === 1,
    '多行文档的错误位置应为 4:1（EOF 处）'
  );
}

// 格式化：按缩进设置重写，保留末尾换行习惯
{
  const spaces = formatJson5('{a:1}', { tabSize: 2, insertSpaces: true });
  expectFormat(spaces.ok === true, '格式化应成功');
  expectFormat(
    spaces.ok === true && spaces.formatted === '{\n  a: 1,\n}',
    '两空格缩进的输出应为 "{\\n  a: 1,\\n}"（json5 stringify 带尾逗号），实际为 ' +
      JSON.stringify(spaces.ok ? spaces.formatted : '')
  );

  const trailing = formatJson5('{a:1}\n', { tabSize: 2, insertSpaces: true });
  expectFormat(
    trailing.ok === true && trailing.formatted.endsWith('\n'),
    '原文末尾有换行时，格式化结果应保留换行'
  );
  const noTrailing = formatJson5('{a:1}', { tabSize: 2, insertSpaces: true });
  expectFormat(
    noTrailing.ok === true && !noTrailing.formatted.endsWith('\n'),
    '原文末尾无换行时，格式化结果不应补换行'
  );

  const tabs = formatJson5('{a:1}', { tabSize: 4, insertSpaces: false });
  expectFormat(
    tabs.ok === true && tabs.formatted === '{\n\ta: 1,\n}',
    'insertSpaces=false 时应使用制表符，实际为 ' + JSON.stringify(tabs.ok ? tabs.formatted : '')
  );
}

// 格式化失败：返回错误，不产出文本
{
  const failed = formatJson5('{', { tabSize: 2, insertSpaces: true });
  expectFormat(failed.ok === false, '解析失败的文档不应产出格式化结果');
}

// 诊断位置换算：1 基行/列 → 0 基范围
{
  const range = rangeFromJson5Error({ message: 'x', line: 2, column: 3 });
  expectFormat(
    range.startLine === 1 &&
      range.startCharacter === 2 &&
      range.endLine === 1 &&
      range.endCharacter === 3,
    '2:3 应换算为 0 基的 [1,2) 单字符范围，实际为 ' + JSON.stringify(range)
  );
}

if (formatProblems.length > 0) {
  console.error('JSON5 纯函数不符合预期：');
  for (const problem of formatProblems) {
    console.error('  - ' + problem);
  }
  process.exit(1);
}

console.log(
  'JSON5 纯函数正常：解析（含 JSON5 语法与错误行列）、格式化（空格/制表符缩进、末尾换行保留）与诊断位置换算均符合预期'
);
