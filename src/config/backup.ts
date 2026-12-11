import * as vscode from 'vscode';

import { ALL_FIELDS, FIELD_BY_KEY } from './schema';
import { SettingsStore } from './store';
import { logInfo, logError } from '../logger';
import {
  buildExportSettings,
  validateImportJson,
  filterImportableSettings,
  type ExportPackage,
  type FieldInfo
} from './backup-core';

export interface ConfigBackup {
  refresh(): void;
}

const DEFAULT_EXPORT_FILENAME = 'my-vscode-extension-settings.json';

export function registerConfigBackup(
  context: vscode.ExtensionContext,
  store: SettingsStore
): ConfigBackup {
  // --- Export ---
  const exportCommand = vscode.commands.registerCommand(
    'my-vscode-extension.config.export',
    async () => {
      try {
        const allValues = await store.getAll();
        const settings = buildExportSettings(ALL_FIELDS as readonly FieldInfo[], allValues);

        const workspaceFolder = vscode.workspace.workspaceFolders?.[0];
        const defaultUri = workspaceFolder
          ? vscode.Uri.joinPath(workspaceFolder.uri, DEFAULT_EXPORT_FILENAME)
          : undefined;

        const saveUri = await vscode.window.showSaveDialog({
          defaultUri,
          filters: { JSON: ['json'] },
          saveLabel: vscode.l10n.t('Export settings')
        });
        if (!saveUri) {
          return;
        }

        const pkg: ExportPackage = {
          version: context.extension.packageJSON.version,
          exportedAt: new Date().toISOString(),
          settings
        };

        await vscode.workspace.fs.writeFile(saveUri, Buffer.from(JSON.stringify(pkg, null, 2)));

        const count = Object.keys(settings).length;
        void vscode.window.showInformationMessage(
          vscode.l10n.t(
            'Settings exported to {0} ({1} fields).',
            saveUri.fsPath,
            String(count)
          )
        );
        logInfo(`Config exported to ${saveUri.fsPath} (${count} fields)`);
      } catch (error) {
        logError('Config export failed', error);
        void vscode.window.showErrorMessage(
          vscode.l10n.t('Failed to export settings: {0}', String(error))
        );
      }
    }
  );

  // --- Import ---
  const importCommand = vscode.commands.registerCommand(
    'my-vscode-extension.config.import',
    async () => {
      try {
        const openResult = await vscode.window.showOpenDialog({
          canSelectMany: false,
          filters: { JSON: ['json'] },
          openLabel: vscode.l10n.t('Import settings')
        });
        if (!openResult || openResult.length === 0) {
          return;
        }
        const fileUri = openResult[0];

        const bytes = await vscode.workspace.fs.readFile(fileUri);
        const text = Buffer.from(bytes).toString('utf-8');

        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          void vscode.window.showErrorMessage(
            vscode.l10n.t('The selected file is not valid JSON.')
          );
          return;
        }

        const validation = validateImportJson(parsed);
        if (!validation.ok) {
          void vscode.window.showErrorMessage(
            vscode.l10n.t('Invalid import file: {0}', validation.error)
          );
          return;
        }

        const { accepted, ignored } = filterImportableSettings(
          validation.settings,
          FIELD_BY_KEY as ReadonlyMap<string, FieldInfo>
        );

        if (Object.keys(accepted).length === 0) {
          void vscode.window.showWarningMessage(
            vscode.l10n.t(
              'The import file contains no settings that can be imported.'
            )
          );
          return;
        }

        const overwriteCount = Object.keys(accepted).length;
        const chosen = await vscode.window.showWarningMessage(
          vscode.l10n.t(
            'Import will overwrite {0} setting(s). Continue?',
            String(overwriteCount)
          ),
          { modal: true },
          vscode.l10n.t('Import'),
          vscode.l10n.t('Cancel')
        );

        if (chosen !== vscode.l10n.t('Import')) {
          return;
        }

        await store.update(accepted);

        const ignoredMsg =
          ignored.length > 0
            ? vscode.l10n.t(
                'Ignored {0} unknown or secret key(s): {1}',
                String(ignored.length),
                ignored.join(', ')
              )
            : '';
        void vscode.window.showInformationMessage(
          vscode.l10n.t(
            'Imported {0} setting(s).',
            String(overwriteCount)
          ) + (ignoredMsg ? ' ' + ignoredMsg : '')
        );

        logInfo(
          `Config imported: ${overwriteCount} written, ${ignored.length} ignored`
        );
      } catch (error) {
        logError('Config import failed', error);
        void vscode.window.showErrorMessage(
          vscode.l10n.t('Failed to import settings: {0}', String(error))
        );
      }
    }
  );

  context.subscriptions.push(exportCommand, importCommand);

  return {
    refresh(): void {
      // No state to refresh — commands read from store on each invocation.
    }
  };
}
