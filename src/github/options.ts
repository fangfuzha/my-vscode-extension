/**
 * 从设置存储里读取 provider 相关配置。
 *
 * 配置项与上游扩展 ziyasal/vscode-open-in-github 的设置一一对应，
 * 但存放在 globalState 而不是 settings.json，与本扩展其他配置保持一致。
 */
import { SettingsStore } from '../config/store';
import { ProviderOptions } from './providers';

/** 读取当前生效的 provider 配置。 */
export function readProviderOptions(store: SettingsStore): ProviderOptions {
  return {
    providerType: store.get<string>('github.providerType'),
    providerProtocol: store.get<string>('github.providerProtocol'),
    gitHubDomain: store.get<string>('github.gitHubDomain'),
    giteaDomain: store.get<string>('github.giteaDomain'),
    useCommitShaInUrl: store.get<boolean>('github.useCommitShaInUrl'),
    requireSelectionForLines: store.get<boolean>('github.requireSelectionForLines'),
    customProviderPath: store.get<string>('github.customProviderPath'),
    customBlobPath: store.get<string>('github.customBlobPath'),
    customLinePrefix: store.get<string>('github.customLinePrefix'),
    defaultPullRequestBranch: store.get<string>('github.defaultPullRequestBranch'),
    alwaysOpenInDefaultBranch: store.get<boolean>('github.alwaysOpenInDefaultBranch')
  };
}
