# MindMap

[English](./README.md) · **中文**

用一句话让 AI Agent 画出思维导图、统计图或项目排期，再用浏览器直接编辑。MindMap 支持 18 种视图和 7 套主题。图表保存在本地 HTML 文件中，也可以导出为一个能离线编辑的独立文件。

[体验在线示例](https://mindmap-plugin.vercel.app/?lang=zh-CN#mind-map) · [安装](#一条命令安装-cli-和-agent-技能) · [编辑器操作](#编辑器) · [分享与迁移](#升级卸载和分享)

## 多视图编辑器

### 一条命令安装 CLI 和 Agent 技能

需要 Node.js 22.18.0 或更高版本和随附的 npm、npx。[官网安装指南](https://mindmap-plugin.vercel.app/?lang=zh-CN#install)提供按 Agent 选择的安装命令。以下命令从 [npm](https://www.npmjs.com/package/@magic_mindmap/cli) 安装已发布的最新正式版并自动检测 Agent。

```sh
npx --yes --fetch-retries=0 --fetch-timeout=10000 @magic_mindmap/cli@latest init
```

安装完成后，重启 Agent，试试这条指令。

> 用 MindMap 画一张周末旅行计划的思维导图，分为交通、住宿和活动三个分支，画好后打开给我编辑。

下方离线示例使用 `1.0.8` 安装包。构建本地包时，CLI 版本见 `package.json`，编辑器版本见 `app/src/model.ts`。

从测试版升级时请保留 `@latest`，避免 npx 复用旧版。首次下载发生在安装器启动前，命令将单次网络请求的超时设为 10 秒，并关闭重试。慢速网络可增大超时值。禁止联网或镜像尚未同步时，可以将可信的安装包复制到目标机器离线安装。

曾安装更名前的本地测试包时，使用 `npm ls -g --depth=0` 核对。若旧包 `@mindmap-plugin/cli` 或 `@magic-inspiration/mindmap` 占用了 `mindmap-cli`，用 `npm uninstall -g 旧包名` 卸载实际安装的旧包，再安装新版。新电脑无需此步。

如果已下载可信的安装包，将它放在独立目录，进入该目录后离线安装。

```sh
npx --offline --yes ./magic_mindmap-cli-1.0.8.tgz init
```

使用 `npm run pack:public` 生成的本地包时，请填写构建输出中 `./dist/public/` 下的实际文件名。使用下载的安装包时，请按所下载的版本调整文件名。部分 npm 版本从最近的项目根目录解析相对路径。PowerShell 限制脚本时可使用 `npx.cmd` 和 `mindmap-cli.cmd`。

受限环境可用 `init --agent codex --dry-run --json` 预览共享目录 `~/.agents/skills`，无需探测其他 Agent。自动检测跳过无权限的可选目录时会给出警告。安装出错时查看 JSON 中的 `stage`、`node`、`npm` 和可选的 `hint`。需要调用栈时设置 `MINDMAP_DEBUG=1`。沙盒没有默认资源目录权限时，参见[指定资源目录](docs/design/file-interface.md#本机资源与主题)。

#### 安装内容与选项

安装器把 `mindmap-cli` 装到 npm 全局目录，部署离线编辑器与七套主题，用临时文件验证创建、读取和校验，然后注册 `mindmap-open`。从 1.0.8 起，安装器还会启动当前用户的本机文件服务，并设置登录自启。使用 `--skip-service` 可跳过这一步。可删除安装包和 npx 缓存。已经打开的 Agent 可能需要重启才能发现新技能。

默认使用 [Vercel Skills 的 Agent 检测接口](https://github.com/vercel-labs/skills/blob/main/docs/api.md)识别本机和当前目录的 Agent。安装器会向 `~/.agents/skills` 和检测到的用户级专用目录各写一份技能。Codex、Cursor、Gemini CLI 等共享同一份。没有检测到 Agent 时仅写共享目录。目录存在只是检测线索，可能包含旧配置，安装前可追加 `--dry-run` 查看位置。

| 安装选项 | 效果 |
| --- | --- |
| `--select` | 显示检测结果和编号，输入编号或 ID，多选用逗号分隔。回车采用自动方案 |
| `--agent auto,trae-cn` | 保留自动检测结果，额外注册 Trae CN |
| `--agent codex,claude-code` | 只写指定目标的技能目录。兼容旧参数 `claude` |
| `--agent deepseek-harness` | DeepSeek Harness，简写 `--agent dsh`，默认与 Codex 共用技能目录 |
| `--agent shared` | 只写共享目录 `~/.agents/skills/mindmap-open` |
| `--skills-dir "./my-agent/skills"` | 指定技能父目录，支持重复传入。与 `--agent auto` 组合可保留自动检测 |
| `--agent all` | **包括未安装的 Agent**，会创建全部受支持的用户级目录。通常用默认的 `auto` 即可 |
| `--skip-skills` | 跳过 Agent 技能注册 |
| `--skip-service` | 跳过本机文件服务的安装和启动 |
| `--prefix <目录>` | 指定可写的 npm 前缀。Windows 将该目录加入 PATH，macOS 和 Linux 将其 bin 子目录加入 PATH |
| `--dry-run` | 预览写入位置。npx 仍可能生成自己的临时缓存 |
| `--json` | 将检测结果和实际目标作为单份 JSON 输出 |

DeepSeek Harness 的 `standard` 预设支持直接读取 `~/.agents/skills`。安装器通过 `~/.dsh`、`DSH_HOME` 或 `DSH_AGENTS_HOME` 检测它，并使用 `DSH_AGENTS_HOME` 指定的共享根。只希望 DSH 读取时，可在默认配置下使用 `mindmap-cli init --skills-dir "$HOME/.dsh/skills"`。专用目录的同名技能优先，通常只需安装一份。详见 [DSH 文件系统技能规则](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.zh.md)。

只提供项目级目录的 Agent 需要显式传入 `--skills-dir`。以 Replit 为例，在目标项目根目录执行 `mindmap-cli init --skills-dir ./.agents/skills`。同一版本可重复执行，同名命令或自定义技能发生冲突时会提示并保留原文件。安装器不会替你改写 PATH。

#### 验证安装并打开图表

安装后可按需使用以下命令。

```sh
mindmap-cli doctor
mindmap-cli skills agents
mindmap-cli skills list
mindmap-cli create "项目管理.html" "项目管理"
mindmap-cli open "项目管理.html"
```

编辑期间保留启动进程。默认打开系统浏览器，使用 `--url` 可由宿主浏览器打开。双击 HTML 仍然可用。安装包内的操作说明位于 `dist/html/file-interface.md`。

**从源码运行**　构建需要 Node.js 22.20.0 或更高版本。在根目录用 `npm --prefix app ci` 准备开发依赖。运行 `npm run setup` 可直接构建并自动安装，`npm run setup -- --select` 可手动选择。运行 `npm run pack:local` 只在 `dist/` 生成离线包。运行 `npm run test:install` 在临时用户目录中验证一键安装，`npm run test:package` 验证安装后的命令和文件绑定。根包保留 `private: true`。

**发布打包**　`npm run pack:public` 从文件清单生成 `dist/public/` 下的可发布压缩包，不带开发脚本。正式版使用 `latest` 标签，测试版使用 `alpha`。官网默认使用 npm 安装命令，测试版固定版本号，两个渠道都保留安装包下载入口。尚未发布到 npm 时可用 `npm run build:site -- --direct` 生成官网直装命令。用 `node verification/showcase/smoke.mjs` 检查实际构建结果。

### 升级、卸载和分享

使用新版本的本地包重复执行安装命令即可升级。补装技能可用 `mindmap-cli init --select`。移除已知目录的技能用 `mindmap-cli skills remove --agent all`，也可只指定一个目标。**移除共享副本会影响使用它的所有 Agent。** 自定义目录需要给 `init`、`skills list` 和 `skills remove` 传入同一 `--skills-dir`。更新和移除时在技能父目录的上一级保留旧版备份。技能有自定义修改时，请先备份并移出冲突目录。

如需完整卸载，先运行 `mindmap-cli service remove` 并移除技能，再运行 `npm uninstall -g @magic_mindmap/cli`。自定义前缀需要同时传入原来的 `--prefix <目录>`。原有 `mindmap` 命令与新版分开安装，升级不会自动移除旧包。请勿从公共仓库安装同名的 `mindmap`。

从 `alpha.68` 开始，`mindmap-cli create` 创建的 HTML 使用用户目录里的固定版本编辑器。升级或卸载 npm 包之后，保留这个目录即可在原电脑上离线双击、编辑和保存。

**旧图需要单独处理。** `alpha.67` 及更早的文档可能引用旧安装目录、构建目录或测试目录。升级前先备份原图及对应的 `runtime/<版本>` 文件夹。新版 CLI 不会扫描硬盘或自动改写旧图。以下命令分别检查依赖、按旧版本迁移和创建新版副本。请选用需要的操作，输出文件须为新文件。

```sh
mindmap-cli inspect "原图.html"
mindmap-cli migrate "原图.html" "迁移版.html" --runtime-dir "./备份/runtime/1.0.0-alpha.67"
mindmap-cli upgrade "原图.html" "新版.html"
```

默认只创建副本。确认需要保留原文件名时，可将输出文件名改成 `--in-place`，如 `mindmap-cli migrate "原图.html" --in-place`。它先保存一份 `原图.html.bak`，再更新运行资源引用。备份已存在或原图有并发修改时拒绝覆盖。已有目标版本的公共资源时可省略 `--runtime-dir`。只导入可信的原运行目录。旧安装包已删除且没有旧资源时，使用 `upgrade` 为兼容的旧文档生成当前版本副本。

换电脑、发给别人或清理用户目录前，点左上角“文件 → 导出独立 HTML”，或运行 `mindmap-cli standalone "原图.html" "独立版.html"`。单文件带编辑器、样式、主题和已打包图片，可以离线继续编辑。普通“下载副本”保持原来的存储形式。只打开可信来源的 HTML。

点顶部“主题”可统一当前数据集的全部视图，包括对照图和后续新增的视图。其他数据集独立保存各自的主题。用 `mindmap-cli theme install ./manifest.json` 安装后，新建图可以直接选择。查看本机的版本和完整性可用 `mindmap-cli doctor`，部署或修复当前版本可用 `mindmap-cli repair`。

### 编辑器

**节点大小**　悬停在节点上，拖动边或角即可固定宽高。右键选择「锁定大小」或「解锁大小」。在「锁定比例」中可选择自由拖拽、4:3、16:9、1:1、3:4、9:16 或自动适应内容。五种形状均按外接矩形计算，尺寸保存在当前视图。旧图没有调节柄时，运行 `mindmap-cli upgrade "原图.html" "新版.html"` 后打开新版副本。

**主题配色**　从 1.0.5 起，每条一级分支内最多轮换四个主题色，自动错开父子节点和相邻的同级节点。要保持自定义分组，可以让 Agent 用 `themeSlots` 指定分组。手动指定颜色的节点在切换主题时保留固定色。右键可恢复单个节点，使用顶栏「主题 → 恢复主题配色」可一次恢复当前视图，支持撤销。

18 种视图默认使用碧湖。顶部“主题”提供晴空、碧湖、林间、暖阳、迈阿密 · 白天、迈阿密 · 黑夜和猫狗小窝。切换主题可一次撤销，保留已经手动标记的对象颜色。旧文档需要先用 `mindmap-cli upgrade` 创建使用新版运行资源的副本。

在图形上右键可复制、展开详情、改色或隐藏，在空白处右键可新建。按住 Ctrl 或 Shift 单击增减选择，也可从空白处拖动框选。Ctrl+D 复制，Ctrl+F 查找。单击连线选中，双击或按 F2 改说明，拖动端点改接。汇总图形可逐条查看来源。

节点关系图支持有向、无向和混合关系。在“格式 → 排版方式”中选择自由布局、网格布局、力导向布局或按直属关系分层。切回自由布局会保留当前节点位置。

从气泡边缘的白点拖到另一个气泡可添加有向连线，按住 Shift 拖动可添加无向连线。实线带箭头表示有向，虚线表示无向。颜色帮助跟踪交叉和并行的连线。拖动圆心移动气泡，选中后拖右下角的蓝色方块缩放，也可直接点击数值修改。

单击可编辑的气泡、扇区或连线后，按 Delete 删除整个对象，按 Backspace 删字。删除对象会同步到共享数据的其他视图，并一起删除它的关联线。只想在当前图中移除一项时，右键选择“仅在此图隐藏”。保存前可按 Ctrl+Z 撤销。

一份本地 HTML 可以保存多个数据集和视图。节点关系图、统计图和排期图共享数据。视图可以并排对照。单击文字或图形直接修改，Tab 在同一对象上切换，Enter 提交，Esc 放弃当前输入。切到阅读模式可锁定编辑。可用范围见[架构与交互](docs/design/multiple-views.md)、[数据格式](docs/design/document-format.md)及[审查步骤](verification/multiple-views/README.md)。

使用 Node.js 22.20.0 及以上版本。在根目录运行 `npm --prefix app ci` 安装依赖，然后运行 `npm run prepare:verification`。输出的 `studio` 是五组示例数据和 24 个视图，`starter` 从一个新节点开始。每次生成新的独立目录，单次构建不会覆盖这些测试副本。

要保留旧图并创建新版副本，运行 `npm run upgrade:copy -- --v3 "原图.html" "多视图副本.html"`。普通保存保留旧格式。请勿直接修改版本标记。开发验证使用 `npm run check`、`npm test`、`npm run test:workspace` 和[旧版回归](verification/undirected-edges/README.md)。

### 统一文件接口

构建后运行 `npm run --silent mindmap -- open "项目管理.html"`，或在独立包中运行 `node mindmap.mjs open "项目管理.html"`。默认浏览器会打开绑定了原文件的编辑器。编辑期间保留启动进程。Firefox、Chrome 和 Edge 在该模式下均可连续保存到原文件并检测外部修改。

**在 Chrome 或 Edge 双击导图即可原地保存。** 从 1.0.8 起，执行一次 `init` 后，使用新版 CLI 创建或升级的 HTML 在原路径打开时自动连接本机编辑器。点击“保存”或按 Ctrl+S 写回原文件，无需浏览器扩展。旧独立图可用 `mindmap-cli standalone "原图.html" "新版副本.html"` 生成新版副本。详见[本机文件服务](docs/design/file-interface.md#双击后自动关联原图)。

文件移动或服务不可用时，新版编辑器首次保存需要拖入或选择原文件并授权。Firefox 显示“下载保存”，点击按钮或按 Ctrl+S 会下载包含本次编辑的 HTML。每次下载独立进行，页面保留草稿和撤销历史。请在下载列表确认结果，并保留原运行资源目录。详见[浏览器兼容性与验证](verification/firefox/README.md)。

所有宿主使用相同的 [文件接口](docs/design/file-interface.md)。支持创建、读取、局部更新、完整保存、校验、监听和副本升级。需要侧栏时用 `open --url` 的私密输出，避免在会话或日志中暴露地址。用 `npm run test:interface` 验证独立交付包和旧图兼容。

### 关联原文件与自动刷新

**Codex 内置预览**　1.0.7 支持在 Codex 文件预览中直接显示独立导图。旧版独立文件可用 `mindmap-cli standalone "原图.html" "预览副本.html"` 生成新版副本。原地保存和自动刷新需要授权关联原文件或使用绑定会话。

双击新版 HTML，在支持文件句柄的浏览器中点击“关联原文件”，选择当前文件。无需运行后台服务，也能在首次保存前看到外部修改。关联会核对文件名和初始内容，保留当前草稿。请选对目录，浏览器无法核实两个同名同内容文件是否位于同一路径。首次写回时按提示授权。

Agent 可按 [mindmap-open](skills/mindmap-open/SKILL.md) 用默认浏览器直接绑定。看到 `MindMap connected` 表示编辑器已开始核对磁盘版本。编辑期间保留进程。

**草稿与保存**　1.0.6 起，编辑器自动备份本地草稿。「仅存草稿」表示改动尚未写回 HTML。按 Ctrl+S 或点击「保存」，看到「已保存」后再分享原文件。重新打开同一文件时，可选「恢复草稿」。看到「未备份」时请保留页面并下载副本。

Agent 更新文件时，页面没有改动就自动刷新。有本地改动时，编辑器保留当前内容并暂停写回。点「检查合并」可将互不冲突的改动合入编辑区，确认后再保存。双方修改同一处时，请下载当前副本，再对照磁盘版。[草稿与冲突处理](docs/design/file-interface.md#本地草稿与冲突处理)

### 官网在线试用

运行 `npm --prefix app ci` 准备依赖，再运行 `npm run build:site`。构建过程用本项目的 CLI 将 [示例数据](app/scripts/showcase-data.ts) 导出为 `site/demo.html`，其中包含与本地安装包相同的编辑器和样式。首页和图表库共用这份文档。网页示例是预制数据，浏览器内没有调用生成式 AI 服务。

用 `node verification/showcase/server.mjs` 启动只读预览。运行 `npm run test:site` 检查真实编辑、离线导出、会话隔离和禁止回写。发布时只上传构建后的 `site/` 目录，包括生成的 `demo.html`、`catalog.js` 和当前版本的公开安装包。示例只在当前标签页内修改，用户可用「文件 → 导出独立 HTML」下载可离线继续编辑的文档。

#### 多语言宣传页

页面支持 17 个语言版本。普通链接首次打开时，按浏览器首选语言列表的顺序匹配。浏览器跟随系统时，页面也会跟随系统。没有匹配项时使用英语。手动选择会保存在本机，选择「跟随浏览器」可清除偏好，下次打开或刷新时重新匹配。带有 `?lang=` 的链接优先使用指定语言，例如 `/?lang=ja#models` 打开日文气泡图，`/?lang=ar#install` 打开阿拉伯语安装指南。

`app/scripts/locales/` 按语言存放整页文案、安装提示词、演示数据和嵌入编辑器的常用操作。新增语言时按 `zh-CN.txt` 的行序及竖线分隔填写，保留花括号变量和标题强调标记。构建器校验每组字段并用原编辑器导出每种语言的文档。模型、数值、关系、命令和版本由同一份源数据提供。页面切换语言会重新加载示例，编辑后请先导出。语言适配限于官网与示例内容，下载的独立 HTML 使用随包提供的编辑器界面。

运行 `node verification/showcase/server.mjs` 可在本机预览已构建的网站。`node verification/showcase/languages.mjs` 使用 Chrome 验证所有语言、示例、剪贴板内容与 HTML 导出。测试会使用系统剪贴板。

## 兼容旧版节点关系图

`mindmap/2` 支持有向边、无向边及混合图。在左侧“连线”里选择新边的默认方向和线型，或者右键已有边改变方向。运行 `npm run prepare:verification` 可生成[两张独立审查图](verification/undirected-edges/README.md)，以输出中的 `undirected` 和 `mixed` 路径为准。

旧的 `mindmap/1` 文件继续使用匹配的运行资源。要在旧图上试验无向关系，运行 `npm run upgrade:copy -- "原图.html" "新版副本.html"`。命令只创建新文件，不覆盖已有文件。副本引用用户目录内的新版资源。

交付可编辑测试图时使用 [mindmap-open](skills/mindmap-open/SKILL.md) 的打开操作。

## 首版设计与开发记录

以下记录最初的节点关系图设计。当前多视图文档的适用范围以本页开头的文档为准。项目以 HTML、CSS 和 TypeScript 组织网页应用，固定为源文本、外观、逻辑、外壳四部分。

### 第一版文件流程里程碑

2026-10-16 已完成[第一版文件流程里程碑](app/README.md)（`1.0.0-alpha.2`）：在本机 Chrome 和 Codex 中完成本地 HTML 打开、文件授权、真实保存、Agent 改盘自动刷新、未保存草稿丢弃及撤销历史清空的实际验证。页面与授权由用户操作，文件内容、哈希及代码检查由 Agent 核验，证据见[验证记录](verification/html-milestone/README.md)。先在 `app/` 中运行 `npm ci` 安装依赖，再在根目录运行 `npm run build`、`npm run check` 和 `npm test`；原 `build:html`、`check:html`、`test:html` 继续作为同义入口。以下为完整首版设计要求，实际实现范围以里程碑记录为准。

### 渲染与应用外壳

默认圆角卡片的收起与展开采用宽高比 4:3，收起大小按可见内容自适应，展开目标至少占内容视窗面积的 52%（极端窗口比例以完整可见为限），超长内容保留内部滚动。展开为带阴影的临时浮层，可覆盖其他卡片；展开、收起和浮层尺寸变化不推动邻居或移动背景画布，原坐标与布局保留。

渲染方案：HTML 节点内容配合 SVG 连线，CSS 定义外观；拖动节点时连线必须实时跟随，不能等拖拽结束才更新。KaTeX 继续保留，允许其局部 SVG 输出；绘制结果不替代 HTML 源文本。

外壳 S1 已确定：图 HTML 只保留源文本、必要文档结构与资源引用，外观、逻辑、外壳及依赖作为按版本管理的本地公共资源，以相对路径共用。资源准备好后支持离线使用且无需安装插件；首次交付需提供对应资源，图文件不自带完整编辑器。普通保存保持资源版本，不写回运行代码或生成的工具界面。

S2 已确定：提供新建图和打开其他图，不提供另存为。新图从一个标题为“新节点”的节点开始，先在内存编辑，首次手动保存时选择文件位置；打开其他图替换当前页面中的图。允许随后删除全部节点并保存空图，打开空图不补节点。

S3 已确定：左侧竖向浮置工具栏常驻且不可收起；右上方提示临时图选址或实际诊断，已绑定且正常时隐藏；查找框位于其下方，按需打开，保留结果数量和关闭按钮。三个工具区域默认白底黑边，不随图平移缩放；参考截图不扩展功能。

S4 已确定：文件三按钮始终在左侧最上方；形状按钮有节点焦点时换形、无节点焦点时新增。手动建边先选线工具，既有自动边默认贝塞尔、复制关联边规则保持。撤销仅通过 Ctrl+Z／Cmd+Z；复制和删除保留快捷键，并增加按目标分发的右键菜单；右上角集中缩放滑块与比例、回原点和查找入口，查找只经上／下箭头逐项定位。S5 暂不展开；S6 仅使用默认主题，不提供主题选择或切换入口。

### 节点与连线

图文件采用平级节点，每条边单独指定方向和可选说明，不预设业务关系。工具栏提供圆角矩形、直角矩形、菱形、平行四边形和圆形五种形态，按 S4 分发新增或换形；形态可混用和自由切换，卡片全部内容保留，不设置图类型或业务节点类型。树是有向图的特例，不强制无环、单父或根节点数量。不提供子树折叠，保留卡片展开笔记；收起时显示所选形状，展开统一为圆角矩形并标识收起形状，不改写持久化形态。

A2 已记录：默认贝塞尔曲线，可创建直角折线或直线；曲线与折线绕开无关节点，直线可被节点覆盖；交叉边异色。显示中的说明框中心在线上、全文扩张并通常避让节点和其他可见说明框。直线空间不足时，其说明框优先级低于节点，允许被节点遮挡；当前暂不解决该极端情况。

A3 已记录：统一粗描边表示焦点，默认蓝色；框选只选择节点，不同时编辑多个正文。边单击选中，说明框仅双击编辑时显示、退出编辑隐藏，隐藏不影响保存与查找；查找只突出当前定位对象，图对象无悬停反馈（节点／连线工具菜单和右键菜单的选项高亮除外）；仅节点长按等待显示圆形进度，其他过程不增加提示。

A4 已记录：默认画布使用浅灰点阵，基础画布元素（展开阅读字号除外）等比缩放，不设最小可辨识尺寸；工具栏、查找工具和警告栏统一采用默认主题的白底黑边。A1–A4 及首版外壳产品规则已确定，技术实现与验证继续落实。

主动删除与空标题自动删除共用规则，只清除目标节点和全部入边、出边。其余节点和关系保持原样；回路、多个入边、空图和孤立节点均可保存。

### 布局与导航

首版以手动排版为主，不提供按内容场景或关系组织节点的自动排版。无碰撞时保留用户与 Agent 指定的位置；手动流程完整可用后再按具体布局场景设计自动排版，不恢复图类型字段。新建定位、局部避让、连线路径和Markdown 表格内部排版继续保留。

基础布局中的节点禁止叠放，展开阅读浮层是临时覆盖例外，不提供可保存的置顶、置底或逐层调整。用户与 Agent 指定的是期望位置，碰撞时自动移到最近空位，允许局部移动其他节点；批量选集保持内部相对位置。这是基础几何避让，不按内容场景或关系重排整张图；手动保存最终坐标，不保存层叠字段。

打开或刷新后自动调整视野以看见全部节点，随后可手动缩放；提供回原点，不提供手动显示全部或恢复 100%。查找仅按节点／边筛选，无筛选查全部文本；定位节点居中且不展开卡片，编辑焦点自动跟随保持可见。

当前图片与 Excel 式行列表格仅使用 Markdown；时序用有向边表达。不提供手绘、表格额外能力、分区边界、线框或模板。

### 设计参考

- [当前架构设计](docs/design/architecture.md)
- [源文本设计草案](docs/design/source-text.md)
- [逻辑设计草案](docs/design/logic.md)
- [外观设计草案](docs/design/appearance.md)
- [外壳设计草案](docs/design/shell.md)
- [右键菜单设计](docs/design/context-menu.md)：右键目标独立于编辑焦点；只删除命中的单个节点或边，用户删除可通过快捷键撤销；现支持七项功能，包含画布空白通过五种形状二级菜单在右键位置创建节点，不接入文字操作。
- [通用图、节点形态与内容场景](docs/design/diagram-types.md)
- [HTML 源文本示例](docs/design/examples/README.md)
- [文档入口](docs/README.md)
- [上一轮设计完整归档](docs/archive/2026-10-09-previous-design/README.md)

上一轮 CLI 与本地 WebUI 设计文档已于 2026-10-09 归档，不再作为新架构的规范。2026-10-16 已移除旧实现代码、测试、依赖和旧构建入口；当前实现位于 `app/`，历史文档、示例和验收记录仍可在归档中回查。新设计的文档不代表对应实现已经完成。
