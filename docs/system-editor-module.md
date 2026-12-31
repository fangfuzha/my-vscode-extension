# 系统编辑器

扩展注册只读自定义编辑器 `fangfuzha-vscode-extension.openWithSystemEditor`，并匹配所有文件类型。
用户可以在资源管理器的「打开方式…」中选择「系统编辑器」，也可以将它设置为指定扩展名的默认编辑器：

```json
"workbench.editorAssociations": {
  "*.xmind": "fangfuzha-vscode-extension.openWithSystemEditor"
}
```

打开时通过 `vscode.env.openExternal(document.uri)` 调用操作系统默认应用；成功或失败后都会关闭临时的自定义编辑器标签。
此 API 由 VS Code 管理外部打开过程，不会像扩展直接启动子进程那样将 `ELECTRON_RUN_AS_NODE` 传递给应用，
因此可避免 Electron 默认应用因该环境变量而以 Node 模式启动的问题。失败时会写入 `My Extension` 输出通道并显示错误提示。
