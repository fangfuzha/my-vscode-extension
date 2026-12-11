# JSON5 语法高亮模块

本扩展接管 `.json5` 文件的语法高亮，规则按 **JSON5 2.x 最新规范**（json5.org）编写。

实现参考了社区扩展 [mrmlnc/vscode-json5](https://github.com/mrmlnc/vscode-json5)（MIT，
其 grammar 又源自 [wiredmax/language-json5](https://github.com/wiredmax/language-json5)，同为 MIT）。
上游版权与许可见根目录的 `NOTICE.md`，该文件会随 vsix 一起分发。

## 组成

| 文件 | 职责 |
| --- | --- |
| `syntaxes/json5.json` | TextMate grammar，scopeName `source.json5` |
| `json5.configuration.json` | 语言配置：注释、括号与自动补全对 |
| `src/json5/format.ts` | 纯函数：解析、格式化与诊断位置换算（不依赖 vscode） |
| `src/json5/diagnostic.ts` | DiagnosticCollection：打开 / 变更（防抖）/ 保存时校验 |
| `src/json5/index.ts` | 模块入口：注册格式化提供器、诊断与两条命令 |
| `scripts/check-json5.mjs` | 用 vscode-textmate 跑一遍分词断言规则，并覆盖 format.ts 的纯函数 |

## 覆盖的 JSON5 2.x 特性

| 特性 | 说明 |
| --- | --- |
| 单引号字符串 | `string.quoted.single.json5`，与双引号字符串区分着色 |
| 双引号字符串 | `string.quoted.double.json5` |
| 行注释 / 块注释 / 文档注释 | `//`、`/* */`、`/** */` |
| 未加引号的键 | 完整 ECMAScript IdentifierName：ASCII、`$`、Unicode 字母（如 `ключ`） |
| 十六进制数字 | `0xDEADBEEF`，位数不限 |
| 前导 / 尾随小数点 | `.5`、`5.` |
| 指数 | `1e-3` |
| 有符号无穷与 NaN | `+Infinity`、`-Infinity`、`NaN` |
| 转义序列 | `\'`、`\"`、`\\`、`\b`、`\f`、`\n`、`\r`、`\t`、`\v`、`\0`、`\xHH`、`\uXXXX` |
| 尾逗号 | 数组与对象都允许，不报分隔符错误 |
| 非法转义 | 标为 `invalid.illegal.unrecognized-string-escape.json5` |

相比 mrmlnc.vscode-json5 的那份 grammar，这里补上了它按 JSON5 1.x 时代规范遗漏的部分：
`\v`、`\0`、`\xHH` 转义，`.5` / `5.` 形式的数字，`+Infinity`，
以及按完整 IdentifierName 匹配未加引号的键（原实现只按单字符匹配）。

## 冲突提示

本扩展声明了 language id `json5` 与 scopeName `source.json5`。
若同时安装了 **mrmlnc.vscode-json5**，两者会争抢同一个语言，请**二选一**：
装本扩展的话，卸载 mrmlnc.vscode-json5 即可。

## 自测

```bash
node scripts/check-json5.mjs
```

脚本用 `vscode-textmate` + `vscode-oniguruma` 真正跑一遍分词，
断言注释、字符串、各类转义、标识符键与各类数字都命中了预期的 scope，
并确认尾逗号不会被误报成错误。CI 里也会跑这一步。

## 格式化与诊断

在语法高亮之上，模块还给 `.json5` 文件补了两件事：格式化与语法诊断。

### 命令

| 命令 id | 作用 |
| --- | --- |
| `my-vscode-extension.json5.format` | 格式化当前 .json5 文档（解析 → 重写 → 整篇替换） |
| `my-vscode-extension.json5.validate` | 立即校验当前 .json5 文档，并用通知给出结果 |

`editor.action.formatDocument` / `editor.action.formatSelection` 会分别落到
`registerDocumentFormattingEditProvider` 与 `registerDocumentRangeFormattingEditProvider`
上：整篇格式化按缩进设置重写整个文档；选区格式化只处理本身是完整 JSON5 值的选区，
否则交给整篇格式化。

### 缩进来源

缩进宽度与是否用空格取自编辑器设置 `editor.tabSize` / `editor.insertSpaces`
（按文档作用域读取），由 `JSON5.stringify(value, null, indent)` 生成缩进。
原文件末尾是否有换行会被保留。

### 解析失败时的行为

- **格式化绝不改动文档**：解析失败时格式化提供器返回空编辑，错误交给诊断与命令提示。
- 诊断把 json5 报的 1 基行列换算成编辑器范围，标出 `DiagnosticSeverity.Error`，
  消息形如 `Invalid JSON5 at line {0}, column {1}: {2}`。
- 解析成功会清空该文件的诊断。

### 诊断刷新时机

- 文档打开时立即校验；
- 文档变更时按约 300ms 防抖校验（连续输入只会在停顿后跑一次）；
- 文档保存时立即校验；
- 管理面板的「重新校验」会调用模块的 `refresh()`，重验当前可见的 .json5 文档。

## 在管理面板里

JSON5 模块没有任何配置项，因此它在管理面板里是一个**说明页**：
侧栏「语言与诊断」分组下的「JSON5」分区会列出这项能力覆盖的语法
（注释、单引号字符串、无引号键、尾随逗号、各种数字写法），
方便用户知道装上这个扩展之后编辑器多了什么。
格式化与诊断两条命令可在该分区加两个操作按钮（`format` / `validate`）触发。
