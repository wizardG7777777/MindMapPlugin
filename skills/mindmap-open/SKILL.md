---
name: mindmap-open
description: 用统一接口在 Codex、Kimi Code 等宿主中打开可原地保存的 MindMap 图。用于打开已有图、生成示例后交给用户编辑，以及请用户在图上测试交互。
---

### 打开可编辑导图

1. 选定目标 HTML。编辑已有图就用原文件。手动测试构建产物时使用独立测试副本；项目的 `npm run prepare:verification` 会准备测试目录，更新构建会重新生成 `dist/html/maps/minimal.html`。
2. **在浏览器所在的普通 Windows 宿主启动服务。** Codex 的 Windows 隔离环境可能允许监听回环地址，但内置浏览器无法连接。使用 `exec_command` 时，在启用沙箱的 Windows 环境为启动和下一步的检查分别使用 `sandbox_permissions: "require_escalated"`，说明仅为指定图文件启动本机服务和核验宿主连接。无需管理员权限，不改系统网络设置。权限被拒绝时，明确说明尚未获得原地保存能力，不能降级为普通打开交付。
3. 所有宿主都执行 `npm run --silent mindmap -- open "<图文件路径>" --url`，独立包执行 `node mindmap.mjs open "<图文件路径>" --url`。若尚未构建请先执行 `npm run build`。保留进程。仅在工具内部解析标准输出的一行 JSON，检查 `mode` 为 `edit`，从 `url` 片段中提取数字端口 `port`。
4. 在**另一次独立的宿主进程**中执行 `node app/scripts/mindmap.ts check <port>`，独立包用 `node mindmap.mjs check <port>`。它只发本机预检请求。必须退出码为 0 且输出 `MindMap host preflight OK`。检查失败时不要交付该请求，先确认启动和检查均运行于浏览器宿主。不能用监听成功、进程存活、环境变量或同一沙箱内的浏览器测试代替宿主检查。
5. 在同一个编排工具调用内完成启动、独立检查和交付。将完整的 `url` 直接交给宿主浏览器。Codex 在内存中组装 `{placement:"right",target:{type:"browser",url}}` 并传给 `open_in_codex`。其他宿主按本身的导航 API 打开同一地址。不得输出请求、地址、凭据或把它们放进文件、外部命令参数和回复。无私密管道时省略 `--url`，直接使用默认浏览器，保留服务进程。
6. 宿主返回 queued 时告知已排队，不能据此宣称浏览器已连接。看到正常“保存”且没有未连接提示，才表示页面完成了绑定。若交付需要验证写入，在独立测试副本上实测并读回。编辑期间保留绑定进程。命令行读写、会话关闭和兼容性见[文件接口](../../docs/design/file-interface.md)。

普通打开 HTML 时首次保存仍可选择位置。带绑定的页面连接失败时保留草稿，使用“重试连接”或明确选择“保存副本”。请勿刷新未保存的草稿。直接打开旧版 HTML 使用原配资源，绑定打开使用当前编辑器并保留原引用，需新版提示与恢复能力时可用 `npm run upgrade:copy -- --v3 "原图.html" "新版副本.html"` 独立升级。
