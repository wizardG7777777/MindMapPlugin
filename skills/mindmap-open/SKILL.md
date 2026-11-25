---
name: mindmap-open
description: 在 Codex 内置浏览器打开可原地保存的本地 MindMap 图。适用于用户要求打开现有 HTML 进行编辑、保存或协作测试。
---

在本项目中新建手动测试图时，先从根目录运行 `npm run prepare:verification`，把测试 HTML 及其相对引用的资源放入命令输出的测试目录。需要长期保留的测试图和配套资源放在 `test-results/retained/`。

使用随编辑器构建的 `dist/html/bind-file.mjs`（交付包根目录为 `bind-file.mjs`）。以实际图文件的绝对路径作为唯一参数，运行 `node bind-file.mjs <图文件>`。从项目源码使用时先运行根目录的 `npm run build`。只绑定用户指定或为本次任务创建的图。已有图引用的运行版本需与绑定器匹配。

将启动进程标准输出的完整 file URL 直接传给 Codex 浏览器打开工具，包括片段。URL 包含临时写入凭据，不发到聊天、不写入图或验证报告。编辑期间保持绑定进程运行；结束会话后停止该进程。按钮、Ctrl+S、Cmd+S 都写回绑定的文件。核验写入时直接从磁盘读取该路径。普通无片段的本地文件仍可以直接打开，使用编辑器原有授权流程。
