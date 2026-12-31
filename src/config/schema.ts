import * as vscode from 'vscode';

/**
 * 扩展所有可配置项的声明式描述。
 * 新增功能 = 在这里加一个 section / field，
 * 面板、存储与同步会自动跟着扩展。
 */

export type FieldType = 'text' | 'password' | 'select' | 'checkbox' | 'color';

export interface FieldOption {
  value: string;
  label?: string;
}

export interface FieldDescriptor {
  key: string;
  type: FieldType;
  label: string;
  hint?: string;
  options?: FieldOption[];
  defaultValue: string | boolean;
  dynamicOptions?: 'licenses';
  storage?: 'secret';
  /** 所属分组 id，对应 SectionDescriptor.groups。 */
  group?: string;
}

/** 面板里的字段分组，用来给同类型的选项起一个小标题。 */
export interface GroupDescriptor {
  id: string;
  title: string;
}

export interface ActionDescriptor {
  id: string;
  label: string;
  action: string;
  variant?: 'primary' | 'secondary';
}

/** 分区里的说明条目，用来给「没有配置项」的功能页写介绍。 */
export interface SectionDetailDescriptor {
  /** 说明条目的 id，占位符为 {{section.<分区>.detail.<detailId>}}。 */
  detailId: string;
  text: string;
}

export interface SectionDescriptor {
  id: string;
  title: string;
  description?: string;
  /** 说明条目，占位符为 {{section.<id>.detail.<detailId>}}。 */
  details?: SectionDetailDescriptor[];
  fields?: FieldDescriptor[];
  actions?: ActionDescriptor[];
  groups?: GroupDescriptor[];
  status?: 'auth';
}

/**
 * 侧栏导航分组。
 *
 * 面板左侧按分组列出分区，分组顺序与成员由这里定义，
 * scripts/check-panel.mjs 会校验 media/panel.html 里的分组与这里一致。
 */
export interface NavGroupDescriptor {
  id: string;
  title: string;
  sections: string[];
}

export const NAV_GROUPS: NavGroupDescriptor[] = [
  {
    id: 'general',
    title: vscode.l10n.t('General'),
    sections: ['license', 'svg', 'highlight', 'backup']
  },
  {
    id: 'ai',
    title: vscode.l10n.t('AI capabilities'),
    sections: ['skills', 'context7', 'deepwiki']
  },
  {
    id: 'integration',
    title: vscode.l10n.t('Integration'),
    sections: ['github', 'openInGitHub', 'systemEditor']
  },
  {
    id: 'tooling',
    title: vscode.l10n.t('Language and diagnostics'),
    sections: ['json5', 'logs']
  }
];

export const SECTIONS: SectionDescriptor[] = [
  {
    id: 'license',
    title: vscode.l10n.t('License'),
    description: vscode.l10n.t('Default settings for generating LICENSE files.'),
    fields: [
      {
        key: 'license.default',
        type: 'select',
        label: vscode.l10n.t('Default license'),
        hint: vscode.l10n.t('The license list is loaded automatically from GitHub.'),
        defaultValue: '',
        dynamicOptions: 'licenses'
      },
      {
        key: 'license.author',
        type: 'text',
        label: vscode.l10n.t('Author'),
        hint: vscode.l10n.t('Leave empty to use git config user.name.'),
        defaultValue: ''
      },
      {
        key: 'license.year',
        type: 'text',
        label: vscode.l10n.t('Year'),
        hint: vscode.l10n.t('Leave empty to use the first commit year.'),
        defaultValue: ''
      },
      {
        key: 'license.filename',
        type: 'text',
        label: vscode.l10n.t('File name'),
        hint: vscode.l10n.t('GPL and Unlicense still use their conventional names.'),
        defaultValue: 'LICENSE'
      },
      {
        key: 'license.extension',
        type: 'select',
        label: vscode.l10n.t('File extension'),
        defaultValue: '',
        options: [
          { value: '', label: vscode.l10n.t('None') },
          { value: '.md' },
          { value: '.txt' }
        ]
      },
      {
        key: 'license.useConventionalFilename',
        type: 'checkbox',
        label: vscode.l10n.t('Use conventional file names'),
        defaultValue: true
      }
    ],
    actions: [
      {
        id: 'loadLicenses',
        label: vscode.l10n.t('Refresh license list'),
        action: 'loadLicenses',
        variant: 'secondary'
      },
      {
        id: 'add',
        label: vscode.l10n.t('Add license'),
        action: 'addLicense',
        variant: 'primary'
      },
      {
        id: 'addMultiple',
        label: vscode.l10n.t('Add multiple licenses'),
        action: 'addMultipleLicenses',
        variant: 'secondary'
      },
      {
        id: 'addDefault',
        label: vscode.l10n.t('Add default license'),
        action: 'addDefaultLicense',
        variant: 'secondary'
      },
      {
        id: 'update',
        label: vscode.l10n.t('Update license'),
        action: 'updateLicense',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'svg',
    title: vscode.l10n.t('SVG'),
    description: vscode.l10n.t(
      'Hover and gutter previews for SVG inside source code, plus SVGO optimization.'
    ),
    groups: [
      { id: 'preview', title: vscode.l10n.t('Preview options') },
      { id: 'optimize', title: vscode.l10n.t('SVGO optimization options') }
    ],
    fields: [
      {
        key: 'svg.enableHover',
        type: 'checkbox',
        label: vscode.l10n.t('Enable hover preview'),
        hint: vscode.l10n.t('Show a preview when hovering SVG markup in source files.'),
        defaultValue: true,
        group: 'preview'
      },
      {
        key: 'svg.showGutterPreview',
        type: 'checkbox',
        label: vscode.l10n.t('Show gutter icons'),
        hint: vscode.l10n.t('Show a small SVG thumbnail next to the line numbers.'),
        defaultValue: true,
        group: 'preview'
      },

      {
        key: 'svg.removeClasses',
        type: 'checkbox',
        label: vscode.l10n.t('Remove class attributes'),
        hint: vscode.l10n.t(
          'Only applies to standalone .svg files. Inline framework SVGs always keep their classes.'
        ),
        defaultValue: true,
        group: 'optimize'
      },
      {
        key: 'svg.removeComments',
        type: 'checkbox',
        label: vscode.l10n.t('Remove comments'),
        hint: vscode.l10n.t('Remove XML comments while optimizing.'),
        defaultValue: true,
        group: 'optimize'
      },
      {
        key: 'svg.removeDoctype',
        type: 'checkbox',
        label: vscode.l10n.t('Remove DOCTYPE'),
        hint: vscode.l10n.t('Remove the <!DOCTYPE> declaration while optimizing.'),
        defaultValue: true,
        group: 'optimize'
      },
      {
        key: 'svg.cleanupIds',
        type: 'checkbox',
        label: vscode.l10n.t('Clean up unused IDs'),
        hint: vscode.l10n.t(
          'Disabled by default because it can break sprites, references and animations.'
        ),
        defaultValue: false,
        group: 'optimize'
      },
      {
        key: 'svg.floatPrecision',
        type: 'text',
        label: vscode.l10n.t('Float precision'),
        hint: vscode.l10n.t('Decimal places kept for numbers, from 0 to 10.'),
        defaultValue: '3',
        group: 'optimize'
      },
      {
        key: 'svg.multipass',
        type: 'checkbox',
        label: vscode.l10n.t('Multipass optimization'),
        hint: vscode.l10n.t('Keep optimizing until the output stops shrinking.'),
        defaultValue: true,
        group: 'optimize'
      },

      {
        key: 'svg.removeViewBox',
        type: 'checkbox',
        label: vscode.l10n.t('Remove viewBox'),
        hint: vscode.l10n.t('Delete the viewBox attribute. This breaks responsive scaling.'),
        defaultValue: false,
        group: 'optimize'
      },
      {
        key: 'svg.removeDimensions',
        type: 'checkbox',
        label: vscode.l10n.t('Remove width and height'),
        hint: vscode.l10n.t(
          'Delete the root width and height attributes so the SVG fills its container.'
        ),
        defaultValue: false,
        group: 'optimize'
      },
      {
        key: 'svg.prefixIds',
        type: 'checkbox',
        label: vscode.l10n.t('Prefix IDs'),
        hint: vscode.l10n.t('Prefix every ID to avoid conflicts when inlining several icons.'),
        defaultValue: false,
        group: 'optimize'
      },
      {
        key: 'svg.mergePaths',
        type: 'checkbox',
        label: vscode.l10n.t('Merge paths'),
        hint: vscode.l10n.t('Turn it off if CSS targets a single path.'),
        defaultValue: true,
        group: 'optimize'
      },
      {
        key: 'svg.convertShapeToPath',
        type: 'checkbox',
        label: vscode.l10n.t('Convert shapes to paths'),
        hint: vscode.l10n.t('Convert rect, circle and ellipse into path elements.'),
        defaultValue: true,
        group: 'optimize'
      },
      {
        key: 'svg.collapseGroups',
        type: 'checkbox',
        label: vscode.l10n.t('Collapse groups'),
        hint: vscode.l10n.t('Turn it off if CSS targets a group element.'),
        defaultValue: true,
        group: 'optimize'
      }
    ],
    actions: [
      {
        id: 'optimizeWithPreview',
        label: vscode.l10n.t('Optimize with preview'),
        action: 'optimizeWithPreview',
        variant: 'secondary'
      },
      {
        id: 'optimizeWorkspace',
        label: vscode.l10n.t('Optimize workspace SVG'),
        action: 'optimizeWorkspace',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'highlight',
    title: vscode.l10n.t('Highlight'),
    description: vscode.l10n.t(
      'Highlight every occurrence of the selected text in the editor and mark it in the minimap.'
    ),
    groups: [
      { id: 'appearance', title: vscode.l10n.t('Appearance') },
      { id: 'matching', title: vscode.l10n.t('Matching') }
    ],
    fields: [
      {
        key: 'highlight.enable',
        type: 'checkbox',
        label: vscode.l10n.t('Enable selection highlight'),
        hint: vscode.l10n.t(
          'Highlight the selected text everywhere it appears in the current document.'
        ),
        defaultValue: true,
        group: 'appearance'
      },
      {
        key: 'highlight.backgroundColor',
        type: 'color',
        label: vscode.l10n.t('Text background color'),
        hint: vscode.l10n.t(
          'Background color of the highlighted text in the editor. Pick a color or type any CSS color.'
        ),
        defaultValue: '#d4d4d4',
        group: 'appearance'
      },
      {
        key: 'highlight.overviewRulerColor',
        type: 'color',
        label: vscode.l10n.t('Minimap marker color'),
        hint: vscode.l10n.t(
          'Color of the marker shown in the minimap and the overview ruler. Pick a color or type any CSS color.'
        ),
        defaultValue: '#ff00c7',
        group: 'appearance'
      },
      {
        key: 'highlight.matchWholeDocument',
        type: 'checkbox',
        label: vscode.l10n.t('Match whole document'),
        hint: vscode.l10n.t(
          'Also match occurrences outside the current selection, in the whole document.'
        ),
        defaultValue: true,
        group: 'matching'
      },
      {
        key: 'highlight.maxSelectionLength',
        type: 'text',
        label: vscode.l10n.t('Maximum selection length'),
        hint: vscode.l10n.t(
          'Selections longer than this many characters are not matched against the document.'
        ),
        defaultValue: '200',
        group: 'matching'
      }
    ],
    actions: [
      {
        id: 'clearHighlight',
        label: vscode.l10n.t('Clear highlight'),
        action: 'clearHighlight',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'backup',
    title: vscode.l10n.t('Backup'),
    description: vscode.l10n.t(
      'Export or import your extension settings. Secret fields such as API keys are never exported.'
    ),
    actions: [
      {
        id: 'exportConfig',
        label: vscode.l10n.t('Export settings'),
        action: 'exportConfig',
        variant: 'secondary'
      },
      {
        id: 'importConfig',
        label: vscode.l10n.t('Import settings'),
        action: 'importConfig',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'github',
    title: vscode.l10n.t('GitHub account'),
    description: vscode.l10n.t(
      'Signing in raises the GitHub API limit from 60 to 5000 requests per hour. The token is managed by VS Code and never stored.'
    ),
    status: 'auth',
    actions: [
      {
        id: 'signIn',
        label: vscode.l10n.t('Sign in to GitHub'),
        action: 'signIn',
        variant: 'primary'
      },
      {
        id: 'signOut',
        label: vscode.l10n.t('Sign out'),
        action: 'signOut',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'openInGitHub',
    title: vscode.l10n.t('Open in GitHub'),
    description: vscode.l10n.t(
      'Build a link to the current file on GitHub, GitLab, Gitea, Bitbucket, VisualStudio.com or a custom host.'
    ),
    groups: [
      { id: 'provider', title: vscode.l10n.t('Provider') },
      { id: 'custom', title: vscode.l10n.t('Custom host') }
    ],
    fields: [
      {
        key: 'github.providerType',
        type: 'select',
        label: vscode.l10n.t('Provider type'),
        hint: vscode.l10n.t(
          'Force a provider instead of detecting it from the remote URL. Use custom for a self-hosted site.'
        ),
        defaultValue: 'unknown',
        group: 'provider',
        options: [
          { value: 'unknown', label: vscode.l10n.t('Detect from the remote URL') },
          { value: 'github', label: 'GitHub' },
          { value: 'gitlab', label: 'GitLab' },
          { value: 'gitea', label: 'Gitea' },
          { value: 'bitbucket', label: 'Bitbucket' },
          { value: 'visualstudio.com', label: 'VisualStudio.com' },
          { value: 'custom', label: vscode.l10n.t('Custom') }
        ]
      },
      {
        key: 'github.providerProtocol',
        type: 'select',
        label: vscode.l10n.t('Provider protocol'),
        hint: vscode.l10n.t('Use http for hosts that do not support https.'),
        defaultValue: 'https',
        group: 'provider',
        options: [
          { value: 'https', label: 'https' },
          { value: 'http', label: 'http' }
        ]
      },
      {
        key: 'github.gitHubDomain',
        type: 'text',
        label: vscode.l10n.t('GitHub domain'),
        hint: vscode.l10n.t('Custom domain for GitHub Enterprise.'),
        defaultValue: 'github.com',
        group: 'provider'
      },
      {
        key: 'github.giteaDomain',
        type: 'text',
        label: vscode.l10n.t('Gitea domain'),
        hint: vscode.l10n.t('Custom domain for a self-hosted Gitea.'),
        defaultValue: 'gitea.io',
        group: 'provider'
      },
      {
        key: 'github.requireSelectionForLines',
        type: 'checkbox',
        label: vscode.l10n.t('Require a selection for line numbers'),
        hint: vscode.l10n.t(
          'Only include line numbers in the link when the editor has a selection.'
        ),
        defaultValue: false,
        group: 'provider'
      },
      {
        key: 'github.useCommitShaInUrl',
        type: 'checkbox',
        label: vscode.l10n.t('Use the commit path on Gitea'),
        hint: vscode.l10n.t(
          'Gitea only: link to commit/<sha> instead of branch/<sha>. Other providers always link to the commit.'
        ),
        defaultValue: false,
        group: 'provider'
      },
      {
        key: 'github.alwaysOpenInDefaultBranch',
        type: 'checkbox',
        label: vscode.l10n.t('Always open the default branch'),
        hint: vscode.l10n.t(
          'Custom host only: always link to the default pull request branch instead of the current one.'
        ),
        defaultValue: false,
        group: 'custom'
      },
      {
        key: 'github.customProviderPath',
        type: 'text',
        label: vscode.l10n.t('Custom provider path'),
        hint: vscode.l10n.t('Root URL of the self-hosted repository, e.g. https://git.example.com/repos/'),
        defaultValue: '',
        group: 'custom'
      },
      {
        key: 'github.customBlobPath',
        type: 'text',
        label: vscode.l10n.t('Custom blob path'),
        hint: vscode.l10n.t('Path segment between the repository and the file, e.g. blob or +.'),
        defaultValue: '+',
        group: 'custom'
      },
      {
        key: 'github.customLinePrefix',
        type: 'text',
        label: vscode.l10n.t('Custom line prefix'),
        hint: vscode.l10n.t('Prefix before the line number, e.g. # or #L.'),
        defaultValue: '#',
        group: 'custom'
      },
      {
        key: 'github.defaultPullRequestBranch',
        type: 'text',
        label: vscode.l10n.t('Default pull request branch'),
        hint: vscode.l10n.t('Target branch when creating a pull request.'),
        defaultValue: 'integration',
        group: 'custom'
      }
    ]
  },
  {
    id: 'systemEditor',
    title: vscode.l10n.t('System Editor'),
    description: vscode.l10n.t(
      'Open files with the operating system default application from VS Code.'
    ),
    details: [
      {
        detailId: 'openOnce',
        text: vscode.l10n.t(
          'To open a file once, choose System Editor from the Explorer Open With menu.'
        )
      },
      {
        detailId: 'default',
        text: vscode.l10n.t(
          'To always open a file type externally, add its pattern to workbench.editorAssociations in user or workspace settings.'
        )
      },
      {
        detailId: 'example',
        text: vscode.l10n.t(
          'Example: "*.xmind": "fangfuzha-vscode-extension.openWithSystemEditor".'
        )
      },
      {
        detailId: 'electron',
        text: vscode.l10n.t(
          'Files are opened through VS Code, avoiding inherited ELECTRON_RUN_AS_NODE issues with Electron-based apps.'
        )
      }
    ],
    actions: [
      {
        id: 'configureSystemEditor',
        label: vscode.l10n.t('Configure file associations'),
        action: 'configureSystemEditor',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'context7',
    title: vscode.l10n.t('Context7'),
    description: vscode.l10n.t(
      'Connect AI assistants to up-to-date library documentation through the Context7 MCP server.'
    ),
    fields: [
      {
        key: 'context7.apiKey',
        type: 'password',
        label: vscode.l10n.t('Context7 API key'),
        hint: vscode.l10n.t(
          'Optional. Get one from context7.com/dashboard. Clear the field to remove the current key.'
        ),
        defaultValue: '',
        storage: 'secret'
      },
      {
        key: 'context7.authMode',
        type: 'select',
        label: vscode.l10n.t('Context7 authentication mode'),
        hint: vscode.l10n.t(
          'Use an API token or let VS Code handle the Context7 OAuth sign-in flow.'
        ),
        defaultValue: 'token',
        options: [
          { value: 'token', label: vscode.l10n.t('API token') },
          { value: 'oauth', label: vscode.l10n.t('OAuth sign-in') }
        ]
      }
    ]
  },
  {
    id: 'deepwiki',
    title: vscode.l10n.t('DeepWiki'),
    description: vscode.l10n.t(
      'Read public repository documentation with DeepWiki, or use Devin authentication for private repositories.'
    ),
    fields: [
      {
        key: 'deepwiki.authMode',
        type: 'select',
        label: vscode.l10n.t('DeepWiki connection mode'),
        hint: vscode.l10n.t(
          'Public mode uses DeepWiki without authentication. Devin mode uses your Devin API key for private repositories; without a key it falls back to the public endpoint.'
        ),
        defaultValue: 'public',
        options: [
          { value: 'public', label: vscode.l10n.t('Public DeepWiki') },
          { value: 'devin', label: vscode.l10n.t('Devin authenticated') }
        ]
      },
      {
        key: 'deepwiki.apiKey',
        type: 'password',
        label: vscode.l10n.t('Devin API key'),
        hint: vscode.l10n.t(
          'Required for Devin mode. Generate a key at app.devin.ai/settings/api-keys. When it is empty, the public DeepWiki endpoint is used instead.'
        ),
        defaultValue: '',
        storage: 'secret'
      },
      {
        key: 'deepwiki.orgId',
        type: 'text',
        label: vscode.l10n.t('Devin organization ID'),
        hint: vscode.l10n.t(
          'Optional. Required for enterprise service user keys and personal access tokens; organization-scoped service user keys resolve the organization automatically. Find it at the top of the Devin API settings page.'
        ),
        defaultValue: ''
      }
    ],
    actions: [
      {
        id: 'openDeepWikiApiKeys',
        label: vscode.l10n.t('Get Devin API key'),
        action: 'openDeepWikiApiKeys',
        variant: 'secondary'
      },
      {
        id: 'checkConnection',
        label: vscode.l10n.t('Check DeepWiki connection'),
        action: 'checkConnection',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'skills',
    title: vscode.l10n.t('Skills'),
    description: vscode.l10n.t(
      'Import Agent Skills from a git repository. The repository link is stored in Settings Sync, so the skill can be pulled again on another machine.'
    ),
    details: [
      {
        detailId: 'links',
        text: vscode.l10n.t(
          'Supported links: a repository home page, a subdirectory link (tree/<branch>/<path>), or an SSH link (git@host:owner/repo.git).'
        )
      },
      {
        detailId: 'install',
        text: vscode.l10n.t(
          'Skills are installed into ~/.agents/skills, the default personal skill directory of VS Code. Copilot discovers them from there.'
        )
      },
      {
        detailId: 'update',
        text: vscode.l10n.t(
          'Each skill can follow its repository automatically, or you can update it by hand when a new commit is detected.'
        )
      },
      {
        detailId: 'builtin',
        text: vscode.l10n.t(
          'Two skills ship with the extension: one guides the agent to the Context7 MCP server for library documentation, the other to the DeepWiki or Devin MCP server for repository documentation.'
        )
      }
    ],
    fields: [
      {
        key: 'skills.source',
        type: 'text',
        label: vscode.l10n.t('Repository link'),
        hint: vscode.l10n.t(
          'For example https://github.com/owner/repo, https://github.com/owner/repo/tree/main/skills/demo, or git@github.com:owner/repo.git'
        ),
        defaultValue: ''
      },
      {
        key: 'skills.subdir',
        type: 'text',
        label: vscode.l10n.t('Subdirectory'),
        hint: vscode.l10n.t(
          'Optional. Only needed when the link does not point at the skill directory, for example with SSH links.'
        ),
        defaultValue: ''
      },
      {
        key: 'skills.branch',
        type: 'text',
        label: vscode.l10n.t('Branch or tag'),
        hint: vscode.l10n.t('Optional. Leave empty to use the default branch of the repository.'),
        defaultValue: ''
      }
    ],
    actions: [
      {
        id: 'skills.import',
        label: vscode.l10n.t('Import skill'),
        action: 'importSkill',
        variant: 'primary'
      },
      {
        id: 'skills.check',
        label: vscode.l10n.t('Check for updates'),
        action: 'checkSkillUpdates',
        variant: 'secondary'
      },
      {
        id: 'skills.importFromRepo',
        label: vscode.l10n.t('Import skills from repository (multi-select)'),
        action: 'importFromRepo',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'json5',
    title: vscode.l10n.t('JSON5'),
    description: vscode.l10n.t(
      'Syntax highlighting for JSON5 2.x files. There is nothing to configure: the language is registered as soon as the extension is activated.'
    ),
    details: [
      {
        detailId: 'comments',
        text: vscode.l10n.t(
          'Line comments (//) and block comments (/* */) are highlighted, including the comment markers themselves.'
        )
      },
      {
        detailId: 'strings',
        text: vscode.l10n.t(
          'Single-quoted strings, unquoted keys and trailing commas are supported, as required by JSON5 2.x.'
        )
      },
      {
        detailId: 'numbers',
        text: vscode.l10n.t(
          'Hexadecimal, leading and trailing decimal points, plus and minus signs, and infinity or NaN are recognized.'
        )
      },
      {
        detailId: 'usage',
        text: vscode.l10n.t(
          'Files ending in .json5 are highlighted automatically; the language id is json5.'
        )
      }
    ],
    actions: [
      {
        id: 'format',
        label: vscode.l10n.t('Format JSON5 document'),
        action: 'formatJson5',
        variant: 'primary'
      },
      {
        id: 'validate',
        label: vscode.l10n.t('Validate JSON5 document'),
        action: 'validateJson5',
        variant: 'secondary'
      }
    ]
  },
  {
    id: 'logs',
    title: vscode.l10n.t('Diagnostics'),
    description: vscode.l10n.t(
      'Runtime diagnostics of this extension are written to the "My Extension" output channel.'
    ),
    details: [
      {
        detailId: 'what',
        text: vscode.l10n.t(
          'The channel records activation, module registration, command runs, network failures and skill imports.'
        )
      },
      {
        detailId: 'how',
        text: vscode.l10n.t(
          'Open it with the button below, or run "My Extension: Show Extension Log" from the command palette.'
        )
      }
    ],
    actions: [
      {
        id: 'showLog',
        label: vscode.l10n.t('Show extension log'),
        action: 'showLog',
        variant: 'secondary'
      }
    ]
  }
];

export const ALL_FIELDS: FieldDescriptor[] = SECTIONS.flatMap((section) => section.fields ?? []);

/** Skill 导入记录在 globalState 里的键名，会随 Settings Sync 同步。 */
export const SKILL_IMPORTS_KEY = 'skills.imports';

export const SYNC_KEYS: readonly string[] = [
  ...ALL_FIELDS.filter((field) => field.storage !== 'secret').map((field) => field.key),
  SKILL_IMPORTS_KEY
];

export const FIELD_BY_KEY = new Map(ALL_FIELDS.map((field) => [field.key, field]));

