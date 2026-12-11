# 单元测试

纯函数模块的单元测试，用 Node 内置的 `node:test` + `node:assert/strict`，
不引入任何测试框架依赖。

## 怎么跑

```bash
pnpm run test        # 编译到 out/ 后跑全部测试
```

等价于手动两步：

```bash
pnpm run compile
node scripts/run-tests.mjs
```

CI（`.github/workflows/ci.yml`）在 Compile 步骤之后直接跑
`node scripts/run-tests.mjs`（CI 已经编译过，不重复编译）。

`scripts/run-tests.mjs` 的行为：

- 递归收集 `out/` 下所有 `*.test.js`，显式列文件交给 `node --test` 执行
  （不依赖 shell glob 展开，Node 22 与 Node 26 行为一致）；
- `out/` 不存在或一个测试文件都没有时以非零退出并给出提示；
- 子进程退出码原样透传，有测试失败即非零。

## 覆盖哪些模块

| 测试文件 | 被测模块 | 关键用例 |
| --- | --- | --- |
| `src/skills/source.test.ts` | `src/skills/source.ts` | 四种来源链接（仓库主页 / `tree` 子目录 / GitLab `-/tree/` / SSH，含分支名带斜杠）；`description: >` 等 YAML 块标量；`isValidSkillName` |
| `src/license/templates.test.ts` | `src/license/templates.ts` | 声明式 token 列表的作者 / 年份替换；wtfpl 硬编码年份的第二个 2004；年份或作者为空时跳过 |
| `src/deepwiki/connection.test.ts` | `src/deepwiki/connection.ts` | 无 key 回退公开端点；public 模式；Devin 只带 `Authorization`；带 `X-Org-Id`；版本串与 FNV-1a 指纹 |
| `src/github/args.test.ts` | `src/github/args.ts` | 无参数 / 单 Uri / 非 file 协议 / 多选数组 / 裸 `{ fsPath }` |
| `src/github/remote.test.ts` | `src/github/remote.ts` | scp、ssh:// 带端口、https 带 token、子域名 `source`、`toWebBase` / `toFilePath` |
| `src/skills/install.test.ts` | `src/skills/install.ts` | 标记文件读写往返；同名目录无标记不覆盖、带标记覆盖；卸载只动带标记目录 |

## 新增测试的约定

- **命名与位置**：测试文件叫 `<模块>.test.ts`，放在被测模块旁边
  （`src/skills/source.test.ts` 对应 `src/skills/source.ts`），
  这样 tsc 编译到 `out/` 后 `run-tests.mjs` 自然收集到。
- **只测纯函数**：被测模块必须不 import `vscode`（如 `deepwiki/connection.ts` 的注释所述，
  端点选择这类纯逻辑刻意与扩展宿主解耦）。带 I/O 的模块只测其中不碰网络、不跑 git 的部分。
- **不碰网络、不跑真实 git**：不在测试里执行 `git ls-remote` / `clone`，
  不依赖机器上的全局 git 配置。需要 HOME 的测试把 HOME/USERPROFILE
  指向工作区内的临时目录并在 `t.after` 里删除。
- **临时产物**：只能放在工作区内，结束前删掉；不要写 Desktop / Downloads / home / 系统 temp。
- **运行时文案**：测试文件本身不依赖 vscode，尽量不出现 `vscode.l10n.t()`。
- **验证命令**：改完跑 `pnpm run test`；纯函数模块历史上也跑
  `node scripts/check-*.mjs` 自测脚本，两者互补。
