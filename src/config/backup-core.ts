/**
 * 配置导出 / 导入的纯函数。
 *
 * 这个文件刻意不依赖 vscode：过滤与校验逻辑可脱离扩展宿主直接单测。
 * vscode 相关的 IO（对话框、写文件、通知）放在 backup.ts。
 */

/** 字段元信息（与 schema.ts 的 FieldDescriptor 子集一致）。 */
export interface FieldInfo {
  key: string;
  storage?: 'secret';
  defaultValue: string | boolean;
}

export interface ExportPackage {
  version: string;
  exportedAt: string;
  settings: Record<string, string | boolean>;
}

export interface ImportValidationOk {
  ok: true;
  settings: Record<string, unknown>;
}

export interface ImportValidationError {
  ok: false;
  error: string;
}

export type ImportValidationResult = ImportValidationOk | ImportValidationError;

export interface ImportFilterResult {
  /** 可写入 globalState 的键值对。 */
  accepted: Record<string, string | boolean>;
  /** 被忽略的键名（不在 FIELD_BY_KEY 里或 storage === 'secret'）。 */
  ignored: string[];
}

/**
 * 从 store.getAll() 的结果中剔除 storage === 'secret' 的字段，
 * 组装成可导出的 settings 对象。
 */
export function buildExportSettings(
  allFields: readonly FieldInfo[],
  values: Record<string, string | boolean>
): Record<string, string | boolean> {
  const settings: Record<string, string | boolean> = {};
  for (const field of allFields) {
    if (field.storage === 'secret') {
      continue;
    }
    settings[field.key] = values[field.key] ?? field.defaultValue;
  }
  return settings;
}

/**
 * 校验导入的 JSON 结构：
 * - 必须是对象
 * - 必须包含 settings 属性且 settings 是对象
 */
export function validateImportJson(raw: unknown): ImportValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'The file must contain a JSON object.' };
  }
  const record = raw as Record<string, unknown>;
  if (!('settings' in record)) {
    return { ok: false, error: 'The file is missing the "settings" property.' };
  }
  const settings = record['settings'];
  if (typeof settings !== 'object' || settings === null || Array.isArray(settings)) {
    return { ok: false, error: 'The "settings" property must be a JSON object.' };
  }
  return { ok: true, settings: settings as Record<string, unknown> };
}

/**
 * 把校验通过的 settings 按 FIELD_BY_KEY 过滤：
 * - 只接受在 FIELD_BY_KEY 里存在且 storage !== 'secret' 的 key
 * - 只接受 string 或 boolean 类型的值
 * - 其余 key 列入 ignored，返回给调用方展示
 */
export function filterImportableSettings(
  settings: Record<string, unknown>,
  fieldByKey: ReadonlyMap<string, FieldInfo>
): ImportFilterResult {
  const accepted: Record<string, string | boolean> = {};
  const ignored: string[] = [];

  for (const [key, value] of Object.entries(settings)) {
    const field = fieldByKey.get(key);
    if (!field || field.storage === 'secret') {
      ignored.push(key);
      continue;
    }
    if (typeof value === 'string' || typeof value === 'boolean') {
      accepted[key] = value;
    } else {
      ignored.push(key);
    }
  }

  return { accepted, ignored };
}
