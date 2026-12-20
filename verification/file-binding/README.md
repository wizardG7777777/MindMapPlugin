# Windows 原地保存及断线恢复

## 1.0.0-alpha.63 · 2026-12-20 联合回归

验证使用 Windows 上的 [统一文件接口](../../docs/design/file-interface.md) 和临时副本。HTML 保留原有文档格式。验证记录不保存浏览器地址或凭据。

| 实际入口 | 结果 |
|---|---|
| Codex 内置浏览器 | 通过统一命令启动，在独立宿主预检后打开原本只支持文件绑定的 alpha.62 审阅副本。将标题从「变化趋势」改为「变化趋势 · Codex」，点击保存。独立读取确认数据和原有引用保持一致 |
| Kimi Code 桌面端内置浏览器 | 在右侧浏览器地址栏打开同一测试会话，读到 Codex 写入的标题。按钮提示「保存到原文件」。改为「变化趋势 · Codex 与 Kimi Code」并保存，Codex 自动更新。刷新两个面板后标题和保存状态仍正常。独立读回并比较，只有该视图名称变化，文件未保存会话地址 |
| Kimi Code CLI 2.10.0 | 从本地 Shell 模式运行 `node app/test/browser/file-interface.mjs`。命令行独立启动服务和 Chrome，覆盖读写、关闭、重新绑定和原始 HTML 打开。直接运行独立包 `open 文件` 也成功唤起默认浏览器 Edge |
| 普通 HTML | `open 文件 --view --url` 返回本地文件地址。无需常驻服务即可打开。首次保存沿用原有选择器。普通保存、取消、新建、覆盖、再次保存和跨目录重开在临时图上通过 |

### 如何复测

1. 执行 `npm run check`、`npm test` 和 `npm run test:interface`。本轮 252 项单元测试通过。[独立包测试](../../app/test/browser/file-interface.mjs)核对创建、完整保存、过期写入拒绝、校验、局部更新、升级副本、启动和关闭，也检查编辑器不会加载旧包的不兼容脚本。
2. 再顺序执行 `npm run test:host-binding`、`npm run test:binding`、`npm run test:save-browser`、`npm run test:directions`、`npm run test:workspace`。本轮还核对了 24 个视图、卡片图和混合连线、断线与冲突恢复。通过独立进程执行 watch，确认外部更新后的内容和 revision 一致。
3. 按 [mindmap-open](../../skills/mindmap-open/SKILL.md) 启动一份含多视图的测试副本。两个内置浏览器使用同一地址顺序编辑。每次保存后先用 read 独立验证，再让下一个客户端编辑。检查标题、原格式、运行资源、记录和关系。禁止在实际用户文件上重复写入测试值。

## 1.0.0-alpha.51 · 断线恢复

## 故障与修复

Windows 隔离环境启动的绑定服务在本进程可用，另一个 Windows 进程连接时却超时。只看监听状态、服务是否存活或同一沙箱里启动的浏览器会漏报。普通宿主与隔离进程还可能继承相同的环境变量。

1. [打开操作](../../skills/mindmap-open/SKILL.md)在浏览器所在的宿主启动服务，在另一个独立的宿主进程中运行[预检](../../app/scripts/open-editable.ts)。预检只向本机回环地址请求 GET 和 PUT 的 CORS 许可并核对服务标记。请求中没有文件名、凭据或正文。
2. 宿主检查失败时停止交付。预检成功只说明可达，页面还需凭原始绑定读取文件，成功后才允许直接写回。交付请求在排队时不能据此判定标签页已通过验证。
3. [编辑器](../../app/src/app.tsx)把绑定状态与一般操作提示分开。初次连接失败允许编辑入口内容，编辑中断开时暂停轮询，保留本页内容。单击对象、修改、撤销、按 Esc 都不会消除断连提示。
4. 点击“重试连接”只重新关联原文件，不用磁盘内容替换当前草稿。启动时未读到磁盘快照，按规范化的初始 HTML 核对。会话中途断开，按原始快照和服务版本核对。点击“保存”或按 Ctrl+S 时，离线状态先重连再写入。发生冲突或授权失效时禁用原地保存，保留“保存副本…”入口。副本保存取消后草稿仍在。不要刷新或关闭未保存的页面。
5. 有效会话的外部改盘刷新规则保持原状。普通双击打开 HTML 仍需要首次选址。旧版资源保留原有交互，可通过 `npm run upgrade:copy -- --v3 "原图.html" "新副本.html"` 生成独立新版。

## 回归检查

使用 Node.js 22.18.0 以上和本机 Chrome，先在根目录执行 `npm --prefix app ci` 安装依赖。各构建命令顺序运行。

| 入口 | 覆盖范围 |
|---|---|
| `npm run check`、`npm test` | 类型、首次选址、文件会话、版本比较、回环预检、原始内容匹配与写入应答丢失 |
| `npm run test:binding` | 在[浏览器中注入故障](../../app/test/browser/binding.mjs)，覆盖启动、轮询、写回、过期、版本冲突以及旧版节点关系图 |
| `npm run test:host-binding` | 在普通 Windows 宿主启动[独立服务和 Chrome 客户端](../../app/test/browser/host-binding.mjs)，使用临时图和内存管道，验证 GET 200、PUT 204、选址次数为零和磁盘读回 |
| `npm run test:workspace`、`npm run test:save-browser`、`npm run test:directions` | 多视图、旧版首次保存、临时图、混合图与重开 |

### 跨执行环境检查

常规自动回归可能在同一个执行环境里运行。Windows 交付还要使用两个独立的宿主调用。从进程 A 运行 `node app/test/browser/host-binding.mjs --separate`，由测试编排工具私下接收一次性启动消息。进程 B 在浏览器所在宿主运行 `node app/test/browser/host-binding.mjs --client`，通过标准输入接收消息。禁止打印凭据，禁止使用命令参数或磁盘中转。仅使用脚本创建的临时目录，禁止传入用户原图。客户端经预检后打开测试页，修改标题并点击保存。服务侧独立读回目标 HTML，确认后关闭测试服务并清理对应临时目录。

验收时还应在内置浏览器用绑定标签页检查同一工作流。以编辑后的副本实际内容为依据，记录浏览器和宿主环境，区分预检通过、已排队、已连接与已写入四种结果。
