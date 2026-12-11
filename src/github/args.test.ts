/**
 * src/github/args.ts 的单元测试：命令参数形态归一化。
 * 该模块不 import vscode，用结构化类型描述 Uri。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fsPathFromArgs } from './args';

test('无参数返回 undefined', () => {
  assert.equal(fsPathFromArgs(undefined), undefined);
});

test('单个 file Uri 取 fsPath', () => {
  assert.equal(
    fsPathFromArgs({ scheme: 'file', fsPath: 'D:/repo/a.ts' }),
    'D:/repo/a.ts'
  );
});

test('非 file 协议返回 undefined', () => {
  assert.equal(fsPathFromArgs({ scheme: 'untitled', fsPath: 'Untitled-1' }), undefined);
});

test('多选数组取第一个 file 协议项', () => {
  const args = [
    { scheme: 'git', fsPath: '/x' },
    { scheme: 'file', fsPath: '/repo/a.ts' }
  ];
  assert.equal(fsPathFromArgs(args), '/repo/a.ts');
});

test('多选数组里没有 file 项返回 undefined', () => {
  assert.equal(fsPathFromArgs([{ scheme: 'untitled', fsPath: 'u' }]), undefined);
});

test('裸 { fsPath } 对象直接取路径', () => {
  assert.equal(fsPathFromArgs({ fsPath: '/repo/b.ts' }), '/repo/b.ts');
});
