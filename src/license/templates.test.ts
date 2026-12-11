/**
 * src/license/templates.ts 的单元测试：占位符替换按声明式 token 列表处理，
 * 不按 license key 分支（wtfpl 的硬编码年份除外）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  applyAuthor,
  applyYear,
  renderLicenseBody
} from './templates';

test('applyAuthor：替换所有作者占位符 token', () => {
  const text = 'Copyright [fullname] and <name of author> and [name of copyright owner] and [copyright holder]';
  assert.equal(
    applyAuthor(text, 'Alice'),
    'Copyright Alice and Alice and Alice and Alice'
  );
});

test('applyAuthor：无占位符时原样返回', () => {
  const text = 'Copyright 2026 Alice';
  assert.equal(applyAuthor(text, 'Alice'), text);
});

test('applyYear：替换年份 token', () => {
  const text = 'Copyright <year> [year] [yyyy]';
  assert.equal(applyYear(text, '2026', 'mit'), 'Copyright 2026 2026 2026');
});

test('applyYear：wtfpl 替换正文里第二个 2004', () => {
  const text = '2004/2004 something 2004';
  assert.equal(applyYear(text, '2026', 'wtfpl'), '2004/2026 something 2004');
});

test('renderLicenseBody：先年份后作者', () => {
  const body = 'Copyright [fullname] <year>';
  assert.equal(
    renderLicenseBody(body, 'mit', 'Alice', '2026'),
    'Copyright Alice 2026'
  );
});

test('renderLicenseBody：年份或作者为空时跳过对应替换', () => {
  const body = 'Copyright [fullname] <year>';
  // 作者为空时作者 token 原样保留，年份照常替换
  assert.equal(renderLicenseBody(body, 'mit', '', '2026'), 'Copyright [fullname] 2026');
  assert.equal(renderLicenseBody(body, 'mit', 'Alice', ''), 'Copyright Alice <year>');
});

test('renderLicenseBody：未知 key 走通用 token 列表', () => {
  const body = 'Copyright [fullname] [yyyy]';
  assert.equal(renderLicenseBody(body, 'some-new-license', 'Bob', '2024'), 'Copyright Bob 2024');
});
