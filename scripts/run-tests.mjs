#!/usr/bin/env node
/**
 * 单元测试入口：编译产物 out/ 下所有 *.test.js 用 node --test 跑。
 *
 * 用法：
 *   node scripts/run-tests.mjs            # 跑 out/ 下全部测试
 *
 * 约定：
 * - 测试源码在 src 下与被测模块同目录的 .test.ts，与被测模块同目录，编译进 out/ 后执行；
 * - 显式传文件列表给 node --test，不依赖 shell glob 展开，Node 22 与 26 行为一致；
 * - out/ 不存在或没有任何测试文件时以非零退出并给出提示；
 * - 子进程退出码原样透传。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const outDir = join(root, 'out');

/** 递归收集目录下所有 *.test.js，返回绝对路径。 */
function collectTestFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...collectTestFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.js')) {
      found.push(full);
    }
  }
  return found;
}

if (!existsSync(outDir) || !statSync(outDir).isDirectory()) {
  console.error(
    '[run-tests] 找不到编译产物目录 out/，请先运行 pnpm run compile。'
  );
  process.exit(1);
}

const files = collectTestFiles(outDir);
if (files.length === 0) {
  console.error(
    '[run-tests] out/ 下没有 *.test.js 测试文件：请确认 src 下与被测模块同目录的 .test.ts 已编写并已编译。'
  );
  process.exit(1);
}

console.log(`[run-tests] 发现 ${files.length} 个测试文件：`);
for (const file of files) {
  console.log('  - ' + relative(root, file));
}

const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: root,
  stdio: 'inherit'
});

if (result.error) {
  console.error('[run-tests] 无法启动 node --test：' + result.error.message);
  process.exit(1);
}

process.exit(result.status ?? 1);
