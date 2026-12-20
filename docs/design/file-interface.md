# MindMap 统一文件接口

HTML 是唯一持久化的图表数据源。用户仍能双击文件，开发者也可以直接修改源文件。直接打开使用原图所引用的样式与脚本。编辑会话使用启动工具随附的编辑器，能打开只认识文件地址的旧版图，写回保留原格式、原运行资源引用和原路径。

## 快速使用

CLI 要求 Node.js 22.18.0 或更新版本。使用本地 npm 安装包时，在安装包所在目录运行 `npm install -g ./mindmap-1.0.0-alpha.67.tgz`，下列命令中的 `node mindmap.mjs` 换成 `mindmap`。Windows 也可用 `mindmap.cmd`。安装包已经包含编辑器和编译后的 CLI，不依赖系统安装的 TypeScript 或 esbuild。

仓库根目录先执行 `npm --prefix app ci`、`npm run build`。独立包在包含 `mindmap.mjs` 的目录使用下面的命令。仓库内也可把 `node mindmap.mjs` 换为 `npm run --silent mindmap --`。

```sh
node mindmap.mjs create "项目管理.html" "项目管理"
node mindmap.mjs open "项目管理.html"
```

默认在系统浏览器中原地编辑，编辑时保留进程，结束时按 Ctrl+C。用户可以通过 `open "项目管理.html" --view` 走普通 HTML 打开流程。普通打开也可编辑，`--view` 不构成只读权限。只打开可信来源的图表。移动文件时保留运行资源的相对位置或使用升级副本。

Windows 使用 PowerShell 打开浏览器，macOS 调用 `open`，Linux 桌面调用 `xdg-open`。没有桌面环境时可使用读写命令，或让能访问同一本机回环地址的浏览器宿主接收 `--url` 的输出。请勿分享带凭据的地址。通过 npm 创建的文件引用安装目录下的版本化运行资源，直接打开需要保留这些文件。

## 保存方式

| 按钮 | 点击或按 Ctrl+S 后 | 后续保存和外部修改 |
| --- | --- | --- |
| 保存 | 写入已绑定文件 | 继续使用当前文件，检测到外部更新后重新读取 |
| 保存… | 由 Chrome 或 Edge 选择目标，确认写入 | 成功后绑定所选文件 |
| 下载保存 | Firefox 交给下载管理器保存 HTML，请在下载列表确认 | 每次下载一份，保留本页草稿和撤销历史，无原文件监听 |

Firefox 的“打开其他图”使用文件选择框读取内容，切换成功后解除上一个文件的绑定。浏览器不会提供所选文件的真实目录，图片需要已有资源基址才能解析相对路径。下载文件使用当前编辑器的本机运行资源，请保留该目录。普通保存遇到绑定断线仍会优先重试，只有明确点击“下载副本”才会下载草稿。

## 文件操作

| 命令 | 行为 |
|---|---|
| `create 文件 [标题]` | 从起始模板创建带节点的多视图文档。目标已存在时失败 |
| `read 文件` | 返回完整的 `{revision,format,chart}`，其中 chart 保持原格式的结构。旧卡片使用 nodes，多视图使用 datasets、relations 和 views |
| `save 文件` | 从标准输入读取修改后的 `{revision,chart}`，完整替换指定文档 |
| `update 文件` | 从标准输入读取 `{revision,changes}`，按序更新，整批校验并一次写入 |
| `watch 文件` | 首次读取和外部变化时逐行输出最新快照。暂时无法读取时输出 error，继续监听。用 Ctrl+C 结束 |
| `validate 文件` | 检查源文件并返回 valid 和 diagnostics |
| `upgrade 原文件 新文件` | 将旧图转换为引用当前资源的多视图副本，保留原文件，拒绝覆盖 |
| `open 文件 [--view] [--url] [--stdio]` | 默认启动绑定服务。可选普通打开、私密地址输出与进程控制 |
| `check 端口` | 从浏览器宿主对绑定服务执行独立的本机 GET、PUT 预检 |

读写及创建命令输出 JSON，保存后使用新 revision。校验不通过返回退出码 1，参数或操作失败返回 2，诊断写入标准错误。所有 JSON 使用 UTF-8。把 revision 作为不透明字符串原样传递。冲突时先重新读取，再决定如何合并。写入同目录临时文件后复核版本并原子替换。会话之间共用同一个写锁，第三方直接操作文件不受该锁约束。避免在浏览器还有未保存草稿时从其他程序改盘，外部修改会触发刷新。

局部更新使用 JSON Pointer，支持 JSON Patch 的 add、replace 和 remove。路径从 chart 起算，数组下标从 0 开始，`-` 表示追加，`~1` 与 `~0` 分别表示斜线和波浪号。示例使用 PowerShell 在独立包内更新视图标题。

```powershell
$doc = node mindmap.mjs read "项目管理.html" | ConvertFrom-Json
$request = @{
  revision = $doc.revision
  changes = @(@{op = "replace"; path = "/views/0/name"; value = "项目关系"})
}
$request | ConvertTo-Json -Depth 10 -Compress | node mindmap.mjs update "项目管理.html"
```

## 浏览器与 Agent

直接打开本地 HTML 无需常驻进程。支持文件句柄时，点击“关联原文件”并选中当前图。浏览器允许校验文件名和内容，不提供完整本地路径。关联不会写盘或重建草稿。此后通过文件观察、每 500 毫秒检查和窗口重新聚焦检查接收变化。首次写回仍需浏览器授权。只支持下载时，使用下述绑定模式可获得连续保存与外部刷新。

默认方式为 `mindmap open "项目管理.html"`，由系统打开浏览器。编辑器通过回环地址访问指定文件。启动进程与浏览器必须能通过该地址彼此通信。要指定浏览器时可以使用以下流程。

1. 由宿主启动 `node mindmap.mjs open "项目管理.html" --url --stdio`，捕获标准输出首行的 `{mode,url}`。编辑模式应为 `edit`。普通打开返回 `view` 与本地文件地址，无常驻进程。
2. 编辑地址包含本次会话的访问凭据。只在内存中传递，禁止打印到日志、消息、命令参数或文件。无法私密接收地址时，不加 `--url` 即可在默认浏览器中打开。
3. 直接把完整地址交给浏览器。初始快照读入后，编辑器发起版本检查。首次经授权返回 304 时，服务在标准错误输出一次 `MindMap connected`。调用方也可等待编辑会话的 `session.watching`。该信号仅确认已开始同步，实际写回应以保存后读回为准。等待超过 15 秒会提示排查，进程继续等待。`check` 仅供诊断，旧调用方可继续使用 `open-editable.mjs`。
4. 浏览器中“保存”且没有断连提示表示原文件已绑定。“保存…”和“下载保存”表示尚未绑定。断开后保留页面，点“重试连接”。避免刷新未保存的草稿。
5. 使用 `--stdio` 时保持标准输入开启。结束编辑时写入一行 `close` 或关闭输入管道。宿主无法保留管道时省略 `--stdio`，保留启动进程，完成后停止该进程。

仓库内可导入 `app/scripts/chart-api.ts` 的 `charts`。它提供 create、read、save、update、validate、watch、upgrade、open 和 close。调用 `const session = await charts.open(path)` 得到本地会话，使用 `charts.close(session)` 结束。watch 返回取消监听函数。会话仅绑定指定文件，编辑地址不写入图。所有宿主共用这套实现。
