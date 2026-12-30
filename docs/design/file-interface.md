# MindMap 统一文件接口

HTML 是唯一持久化的图表数据源。用户仍能双击文件，开发者也可以直接修改源文件。直接打开使用原图所引用的样式与脚本。编辑会话优先使用已部署且支持绑定的对应版本。其余兼容旧图由启动工具自带的编辑器打开，写回保留原格式、原运行资源引用和原路径。

## 快速使用

CLI 要求 Node.js 22.18.0 或更新版本，源码构建要求 22.20.0 或更新版本。安装后使用 `mindmap-cli`，Windows 也可用 `mindmap-cli.cmd`。在存放安装包的独立目录运行 `npx --offline --yes ./magic_mindmap-cli-1.0.5.tgz init`，默认自动注册到共享目录和检测到的用户级目录。追加 `--select` 手动选择，或用 `--skills-dir <目录>` 指定技能父目录。用 `--skip-skills` 可跳过技能。

独立包在包含 `mindmap.mjs` 的目录把下面的 `mindmap-cli` 换为 `node mindmap.mjs`。源码仓库先执行 `npm --prefix app ci`、`npm run build`，再用 `npm run --silent mindmap --` 代替 `mindmap-cli`。

```sh
mindmap-cli create "项目管理.html" "项目管理"
mindmap-cli open "项目管理.html"
```

默认在系统浏览器中原地编辑，编辑时保留进程，结束时按 Ctrl+C。用户可以通过 `open "项目管理.html" --view` 走普通 HTML 打开流程。普通打开也可编辑，`--view` 不构成只读权限。只打开可信来源的图表。移动文件时保留运行资源的相对位置或使用升级副本。

Windows 使用 PowerShell 打开浏览器，macOS 调用 `open`，Linux 桌面调用 `xdg-open`。没有桌面环境时可使用读写命令，或让能访问同一本机回环地址的浏览器宿主接收 `--url` 的输出。请勿分享带凭据的地址。通过 npm 创建的共享文档引用独立用户目录里的版本化运行资源。

### 升级、卸载和分享

从 `alpha.68` 开始，`mindmap-cli create` 创建的 HTML 使用用户目录里的固定版本编辑器。升级或卸载 npm 包之后，保留这个目录即可在原电脑上离线双击、编辑和保存。Chrome 和 Edge 通过“关联原文件”获得读写授权，Firefox 使用“下载保存”。卸载后 CLI 和绑定服务不可用。

**旧图需要单独处理。** `alpha.67` 及更早的文档可能引用旧安装目录、构建目录或测试目录。升级前先备份原图及对应的 `runtime/<版本>` 文件夹。新版 CLI 不会扫描硬盘或自动改写旧图。以下命令分别检查依赖、按旧版本迁移和创建新版副本。请选用需要的操作，输出文件须为新文件。

```sh
mindmap-cli inspect "原图.html"
mindmap-cli migrate "原图.html" "迁移版.html" --runtime-dir "./备份/runtime/1.0.0-alpha.67"
mindmap-cli upgrade "原图.html" "新版.html"
```

默认只创建副本。确认需要保留原文件名时，可将输出文件名改成 `--in-place`，如 `mindmap-cli migrate "原图.html" --in-place`。它先保存一份 `原图.html.bak`，再更新运行资源引用。备份已存在或原图有并发修改时拒绝覆盖。已有目标版本的公共资源时可省略 `--runtime-dir`。只导入可信的原运行目录。旧安装包已删除且没有旧资源时，使用 `upgrade` 为兼容的旧文档生成当前版本副本。

换电脑、发给别人或清理用户目录前，点左上角“文件 → 导出独立 HTML”，或运行 `mindmap-cli standalone "原图.html" "独立版.html"`。单文件带编辑器、样式、主题和已打包图片，可以离线继续编辑。普通“下载副本”保持原来的存储形式。只打开可信来源的 HTML。

点顶部“主题”可统一当前数据集的全部视图，包括对照图和后续新增的视图。其他数据集独立保存各自的主题。用 `mindmap-cli theme install ./manifest.json` 安装后，新建图可以直接选择。查看本机的版本和完整性可用 `mindmap-cli doctor`，部署或修复当前版本可用 `mindmap-cli repair`。

## 本机资源与主题

| 系统 | 用户数据目录 |
| --- | --- |
| Windows | `%LOCALAPPDATA%\MindMap` |
| macOS | `~/Library/Application Support/MindMap` |
| Linux | `$XDG_DATA_HOME/mindmap`，默认 `~/.local/share/mindmap` |

可用绝对路径环境变量 `MINDMAP_DATA_HOME` 指定独立目录。已创建的文件继续引用原地址。目录下的 `runtime/<版本>` 包含 CSS、脚本、许可声明与校验清单。首次创建、升级副本或启动编辑时从包内部署，先校验大小和 SHA-256，再发布完整目录。不会直接覆盖同版本的其他完整构建。修复损坏文件时会在同级保留备份。索引 `registry.json` 可以重建，双击打开不依赖它。

沙盒拒绝访问默认目录时，先在允许持久写入的工作区设置资源目录。PowerShell 用 `$env:MINDMAP_DATA_HOME = Join-Path $PWD '.mindmap'`，macOS 和 Linux 用 `export MINDMAP_DATA_HOME="$PWD/.mindmap"`。随后在该环境中运行安装、创建和编辑命令。更换目录不会迁移旧文档。只需导出副本时，`standalone` 从安装包校验并嵌入资源，无需访问用户资源目录。`inspect` 检查独立版也无需这个目录，原图的共享资源不可读时会报告原因。

若内置浏览器禁用 `file://`，可用 `mindmap-cli open` 在系统浏览器中绑定编辑。仅预览时，可将独立 HTML 单独放在临时目录，使用仅监听 `127.0.0.1` 的静态服务打开。预览不绑定原文件。请勿将带会话凭据的地址写入聊天、日志或文件。

| 命令 | 操作 |
| --- | --- |
| `runtime list` | 列出已部署版本和完整性 |
| `doctor` | 只读检查。初次部署前返回 uninitialized，就绪后返回 ready，发现资源问题返回 damaged 并以 1 退出 |
| `repair` | 重新部署损坏或缺失的当前资源和内置主题 |
| `inspect 文件.html` | 查看模式、运行版本、所选主题、外部引用与可用性。对外部文件只检查是否存在 |
| `repair 文件.html [副本.html]` | 修复公共资源，并重新生成引用该版本的副本，支持与 migrate 相同的 --runtime-dir |
| `theme list` | 列出用户目录中的主题清单 |
| `theme install manifest.json` | 校验并安装到 `themes/<id>/<版本>/manifest.json`，按版本共存 |
| `theme remove plum@1.0.0` | 移出一个扩展版本，保留隐藏备份和已保存文档的主题快照 |

主题使用受约束的 JSON。id 以小写字母开始，包含小写字母、数字或短横线。version 采用三段数字。base 选择内置风格，colors 依次指定八个序列颜色。tokens 可选，只接受预定义的界面颜色。示例可另存为 manifest.json。

```json
{
  "id": "plum", "version": "1.0.0", "name": "梅紫", "base": "sky",
  "colors": ["#884499","#337799","#119933","#112233","#558811","#773311","#443377","#663388"],
  "tokens": {"nt-cap":"#dec5ef","mm-accent":"#683592"}
}
```

第三方包不执行脚本或任意 CSS。字体、插画和特殊绘制程序随运行资源提供。共享文档创建时保存可用主题快照，菜单按名称列出内置主题和文档已保存的主题。独立导出只携带使用中的主题快照。

独立导出会生成当前编辑器支持的多视图文件。CLI 收集正文、标题、笔记中的本地 Markdown 图片，支持 PNG、JPEG、WebP、GIF、AVIF，图片实际路径需在文档目录或子目录内。缺少图片或引用网络位置时会报错。浏览器导出需要手动选择对应文件。外部超链接仍保留原目标。添加新图片后再导出一次以打包新增素材。

## 保存方式

| 按钮 | 点击或按 Ctrl+S 后 | 后续保存和外部修改 |
| --- | --- | --- |
| 保存 | 写入已绑定文件 | 继续使用当前文件，检测到外部更新后重新读取 |
| 保存… | 由 Chrome 或 Edge 选择目标，确认写入 | 成功后绑定所选文件 |
| 下载保存 | Firefox 交给下载管理器保存 HTML，请在下载列表确认 | 每次下载一份，保留本页草稿和撤销历史，无原文件监听 |

Firefox 的“打开其他图”使用文件选择框读取内容，切换成功后解除上一个文件的绑定。浏览器不会提供所选文件的真实目录，图片需要已有资源基址才能解析相对路径。共享文档的下载副本需要保留本机运行目录，独立文档的下载副本保留内嵌资源。普通保存遇到绑定断线仍会优先重试，只有明确点击“下载副本”才会下载草稿。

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
$doc = mindmap-cli read "项目管理.html" | ConvertFrom-Json
$request = @{
  revision = $doc.revision
  changes = @(@{op = "replace"; path = "/views/0/name"; value = "项目关系"})
}
$request | ConvertTo-Json -Depth 10 -Compress | mindmap-cli update "项目管理.html"
```

## Agent 创建思维导图

从 1.0.3 开始，`nodeGraph` 默认跟随当前数据集的主题。可见节点组成父节点指向子节点的单根树时，根节点默认使用第 0 号主题色，一级分支按连线顺序循环取其余七色。

从 1.0.5 开始，每条一级分支内最多轮换四个自动主题色。子节点避开父节点的色号，同一父节点下的子节点按连线顺序依次取色，用完后循环。比如一级分支使用 1 号色时，它的前三个子节点依次使用 3、5、7 号色。自动分配不写入文件，拖动卡片或编辑文字不改变配色。无向、多父、环形或不连通的图保留主题的基础样式，仍可显式分组。

若分组有特定含义，例如对照图的左侧和右侧，在视图上设置 `themeSlots`。以下是 `views[0]` 的局部示例，键必须是实际存在的记录 ID。同一组使用相同的 0–7 整数，主题切换时重新取色。需要跨结构编辑保持分组的节点应明确写入编号。

```json
{
  "themeSlots": { "root": 1, "left": 0, "right": 2 },
  "colors": { "right": "#426bb1" }
}
```

示例中的 `right` 有用户指定的蓝色，优先于第 2 号主题色。普通新图省略 `colors`。编辑旧图时不要猜测十六进制颜色的来源。恢复单个节点可移除对应的 `colors` 键，恢复整张视图可移除该视图的 `colors`，保留 `themeSlots` 和其他视图。界面提供「修改颜色 → 恢复默认颜色」和「主题 → 恢复主题配色」。

### 节点大小

从 1.0.4 开始，节点图在 `views[i].layout.cards[id].size` 保存用户拖动过的宽高。修改文字或坐标时保留该字段。以下 JSON Patch 为已有的 `root` 卡片设置 320 × 180 的外框并锁定 16:9 比例，用户仍可拖动调整大小。

```json
{"op":"add","path":"/views/0/layout/cards/root/size","value":{"width":320,"height":180,"ratio":"16:9"}}
```

宽度取 128–4096，高度取 80–4096，均为未缩放的图坐标。可选比例为 `4:3`、`16:9`、`1:1`、`3:4` 或 `9:16`，必须与宽高一致。需要防止拖动改变大小时，给 `size` 增加 `"locked": true`。移除 `locked` 可继续拖动，移除 `ratio` 恢复自由拖拽，移除整个 `size` 恢复自动适应内容。

## 浏览器与 Agent

直接打开本地 HTML 无需常驻进程。支持文件句柄时，点击“关联原文件”并选中当前图。浏览器允许校验文件名和内容，不提供完整本地路径。关联不会写盘或重建草稿。此后通过文件观察、每 500 毫秒检查和窗口重新聚焦检查接收变化。首次写回仍需浏览器授权。只支持下载时，使用下述绑定模式可获得连续保存与外部刷新。

默认方式为 `mindmap-cli open "项目管理.html"`，由系统打开浏览器。编辑器通过回环地址访问指定文件。启动进程与浏览器必须能通过该地址彼此通信。要指定浏览器时可以使用以下流程。

1. 由宿主启动 `mindmap-cli open "项目管理.html" --url --stdio`，捕获标准输出首行的 `{mode,url}`。编辑模式应为 `edit`。普通打开返回 `view` 与本地文件地址，无常驻进程。
2. 编辑地址包含本次会话的访问凭据。只在内存中传递，禁止打印到日志、消息、命令参数或文件。无法私密接收地址时，不加 `--url` 即可在默认浏览器中打开。
3. 直接把完整地址交给浏览器。初始快照读入后，编辑器发起版本检查。首次经授权返回 304 时，服务在标准错误输出一次 `MindMap connected`。调用方也可等待编辑会话的 `session.watching`。该信号仅确认已开始同步，实际写回应以保存后读回为准。等待超过 15 秒会提示排查，进程继续等待。`check` 仅供诊断，旧调用方可继续使用 `open-editable.mjs`。
4. 浏览器中“保存”且没有断连提示表示原文件已绑定。“保存…”和“下载保存”表示尚未绑定。断开后保留页面，点“重试连接”。避免刷新未保存的草稿。
5. 使用 `--stdio` 时保持标准输入开启。结束编辑时写入一行 `close` 或关闭输入管道。宿主无法保留管道时省略 `--stdio`，保留启动进程，完成后停止该进程。

仓库内可导入 `app/scripts/chart-api.ts` 的 `charts`。它提供 create、read、save、update、validate、watch、upgrade、open 和 close。调用 `const session = await charts.open(path)` 得到本地会话，使用 `charts.close(session)` 结束。watch 返回取消监听函数。会话仅绑定指定文件，编辑地址不写入图。所有宿主共用这套实现。
