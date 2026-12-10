// 构建管理面板的样式：src/styles/panel.css（Tailwind 源） -> media/panel.css（产物）
//
// 用法：node scripts/build-panel-css.mjs
//
// 产物直接进版本库并随扩展打包（package.json 的 files 含 media/**），
// 扩展运行时不再需要 Tailwind，也不需要联网。
//
// 不直接调用 tailwindcss 的 shell 入口：那条路径在本机会静默失败，
// 这里统一走 Node 脚本并在构建后校验产物，避免"看起来成功但没有产物"。
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = path.join(root, 'src', 'styles', 'panel.css');
const output = path.join(root, 'media', 'panel.css');

const cli = path.join(
  root,
  'node_modules',
  '@tailwindcss',
  'cli',
  'dist',
  'index.mjs'
);

if (!fs.existsSync(cli)) {
  console.error('找不到 Tailwind CLI，请先执行 pnpm install');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [cli, '--input', input, '--output', output, '--minify'],
  { cwd: root, stdio: 'inherit' }
);

if (result.status !== 0) {
  console.error('Tailwind 构建失败，退出码 ' + result.status);
  process.exit(result.status ?? 1);
}

if (!fs.existsSync(output) || fs.statSync(output).size === 0) {
  console.error('Tailwind 构建结束但没有产出 media/panel.css');
  process.exit(1);
}

console.log(
  '面板样式已生成：media/panel.css（' + fs.statSync(output).size + ' 字节）'
);
