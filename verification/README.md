# 验证记录

- [直接打开本地 HTML 并写回原图](../app/test/browser/direct-save.mjs) · `1.0.8` 发布验收（2027-01-02）。Windows 上通过一键安装启动本机服务，禁用所有扩展，在 Chrome 159 和 Edge 159 从 `file://` 打开共享资源图、独立图及含 40 个节点、15 条非空笔记的 1.0.6 装备树的新版副本。按钮和 Ctrl+S 写回、逐条笔记读回、同名副本隔离、资源引用保留、重开、CLI 更新自动刷新及冲突保护通过。已有本地草稿时保留原页。用安装生成的 Windows 登录快捷方式重新启动服务，验证同端口恢复、重复安装复用进程及移除启动项。
  [文件关联测试](../app/test/browser/native-link.mjs)另测无服务时拖入授权、选错文件、内容不符、拒绝授权及自动刷新。详见[本机文件服务](../docs/design/file-interface.md#双击后自动关联原图)。
  在另一次本机独立安装中，两款浏览器分别通过保存按钮和 Ctrl+S 写回同一份装备树副本，均无额外下载。通过安装后的 CLI 更新首节点标题，从执行命令到页面可见，Chrome 为 572 毫秒、Edge 为 556 毫秒。恢复测试前的全部数据后逐字节比对通过。执行实际登录快捷方式重启服务后，两款浏览器再次打开均显示 40 个节点，无遗留草稿。没有重启 Windows。macOS 和 Linux 仅检查启动配置生成，未在对应系统上实测。
  发布前通过类型检查和 310 项单元测试。[一键安装](../app/test/install.mjs)覆盖离线 npx、自动发现、重复安装、`--skip-service` 和卸载。另测从 1.0.7 升级、卸载后的离线编辑，以及安装包的 Chrome 读写。公开包只含清单中的 10 个文件、README 和 package.json。官网在 17 种语言下检查了 19 个示例、安装提示、复制命令及 6 种宽度，并验证了主题、节点缩放和独立导出。

- [HTML 预览宿主兼容性](../app/test/browser/host-preview.mjs) · `1.0.7` 预览兼容性修复。类型检查和 308 项单元测试通过。运行 `npm run test:host-preview`。Chrome、Edge、Firefox 覆盖宿主附加属性、样式、脚本、浮层、存储受限、独立导出和重复字段拒绝。Chrome 与 Edge 的[原生文件关联](../app/test/browser/native-link.mjs)另测带宿主标记的独立 HTML、错误文件拒绝及改盘刷新。
  Codex 文件预览中已确认可显示节点。文件预览的原生授权弹窗尚未验证。在 Codex 内置浏览器的本地绑定会话中，使用同一份数据的独立副本验证保存按钮写回、Ctrl+S、外部更新自动刷新、未保存笔记冲突保护与合并。测试后核对 21 个节点、20 条连线和 11 条笔记均与原数据一致。
  发布前验证了公开安装包的离线安装和 Skills 注册。Firefox 在页面关闭后仍曾保留一条零字节预连接约 5.3 秒，超过原测试的 5 秒上限。[文件接口回归](../app/test/browser/file-interface.mjs)仅对 Firefox 将等待上限调至 12 秒，保持正常退出码断言，连续两轮新旧文件的保存、刷新和退出均通过。

- [自动草稿与保存冲突](../app/test/browser/draft-recovery.mjs) · `1.0.6` 草稿保护。独立构建、类型检查和 308 项单元测试通过。运行 `npm run test:drafts`，用真实文件复测无改动时自动刷新、输入中外部改盘、换端口恢复、同字段保护、不同字段合并、保存前版本冲突以及草稿空间不足。验证双标签页恢复后，原标签切换到磁盘版前会重新写入自己的草稿。另见[草稿存储](../app/test/bound-drafts.test.ts)与[保存顺序和合并规则](../app/test/draft-journal.test.ts)。Edge 中用含 15 个节点、14 条连线、8 条笔记的独立副本逐项检查，重开后两处本地修改和外部标题均保留。

- [分支内自动配色](../app/test/node-theme-slots.test.ts) · `1.0.5` 源码版本，未单独发布 npm 包。独立构建、类型检查和 297 项单元测试通过。覆盖长链、同一父节点下的 12 个子节点、显式分组、移动节点和跨分支新增。用相同布局复现 11 个节点的分支后，标题由单色变为四种主题色，10 对父子节点均能以颜色区分。[浏览器回归](../app/test/browser/node-themes.mjs)在 Chrome、Edge 和 Firefox 中核对七套主题的实际填色、固定色、恢复、撤销和保存重开。

- [官网示例与多语言菜单](showcase/README.md) · `1.0.4`。覆盖 17 种语言、19 个示例，以及正式官网「现代网页」中的主题色映射、自由拖动、五种比例锁定和独立 HTML 导出。

- [节点大小与比例锁定](node-size/README.md) · `1.0.4`。覆盖八个调节柄、五种比例、非矩形外框、编辑时换行、碰撞避让、撤销和绑定保存重开。

- [节点主题配色](../app/test/browser/node-themes.mjs) · `1.0.3` 本地验证版。覆盖七套主题、五种形状、按分支分配主题色、保留固定颜色、恢复当前视图的主题配色、撤销和保存重开。

- [安装与受限环境回归](agent-skills/README.md#版本-102) · `1.0.2`。覆盖 npm 11 和 12 的打包结果、指定 Codex、隔离资源目录和独立 HTML 导出。在 912×996 视口用 26 个节点验证首次适屏与手动缩放。[修复前](agent-skills/viewport-fit-1.0.1.png) · [修复后](agent-skills/viewport-fit-1.0.2.png)。

- [同侧自动连接点排序](../app/test/automatic-ports.test.ts) · `1.0.0-alpha.77`。在 71.1% 缩放下重放“现代网页”，保持节点、关系和连线 ID 不变，两处交叉均消失。[修复前](port-order/web-before.png) · [修复后](port-order/web-after.png)。Chrome 逐一渲染四条边的 24 种 ID 排列，每种均为零交叉。Firefox 复测原始排列同样通过。
  将[研发组](port-order/fan-in.png)拖至 (−470, 280)，65% 缩放下五个连接点的位置集合保持不变，最近两点相距 17.95 屏幕像素。Chrome 和 Firefox 的[拖拽、箭头方向与保存重开检查](../app/test/browser/edge-directions.mjs)均通过。手动固定的端点、自环和双向外绕线不参与同侧重排。

- [DeepSeek Harness 技能发现](agent-skills/README.md#deepseek-harness) · CLI `1.0.0-alpha.74`。通过 DeepSeek Harness `0.3.0-rc.4` 的注册表和文件系统提供方验证共享技能、专用目录覆盖、调用标记及接口文档读取。

- [跨 Agent 自动检测与手动补选](agent-skills/README.md) · CLI `1.0.0-alpha.73`。Windows 和 WSL Ubuntu 使用同一份离线包，验证共享目录去重、空白环境、手动补选、指定技能目录，以及 75 个用户级目标对应的 25 个目录。上游 `skills ls -g` 能发现安装结果。

- [一条命令安装 CLI 和 Agent 技能](../app/test/install.mjs) · CLI `1.0.0-alpha.72`，编辑器 `1.0.0-alpha.71`。同一份本地 tgz 在 Windows x64（Node 24.18.0、npm 11.16.0）和 WSL Ubuntu 22.04（Node 22.18.0、npm 11.6.0）通过离线安装、清除 npx 缓存后独立调用、重复安装、技能备份和移除、自定义内容保护及冲突检测。临时用户目录和 npm 前缀由测试提供。运行 `npm run test:install` 可复测，已有包可通过 `npm run test:install -- dist/mindmap-plugin-cli-1.0.0-alpha.72.tgz` 指定。
  另在隔离目录检查客户端发现结果。Ubuntu 上 Codex CLI 0.179.0 的 `skills/list` 在用户目录外的项目中返回 `mindmap-open`，范围为 `user`、已启用。Windows 上 Claude Code 2.1.296 初始化返回的用户命令包含 `mindmap-open`。此项只核对技能发现，未向模型发送请求。常规测试无需安装这两个客户端。原生 macOS 待实机验证。

- 数据集主题 · `1.0.0-alpha.70` · [单元测试](../app/test/document-codec.test.ts)覆盖同一数据集统一选用主题、旧版冲突处理、复制和新增视图、导出、撤销及无效引用。[浏览器回归](../app/test/browser/workspace.mjs)从顶部“主题”切换七套内置风格，检查菜单只显示主题名称和勾选状态，核对对照图和节点关系图同步、其他数据集隔离、保存重开及“格式”菜单无配色入口。运行 `npm run test:workspace` 可复测。

- [运行资源、主题与独立 HTML](persistent-runtime/README.md) · `1.0.0-alpha.68` · 安装、升级、卸载、旧图迁移、离线编辑及重开。

- [圆角节点退出编辑后残留滚动条](../app/test/browser/node-scroll.mjs) · 在 `1.0.0-alpha.67` 工作区验证
  编辑框的滚动条占用了 15 px，退出编辑后正文被挤到第二行，滚动条因此一直保留。收起的圆角节点改用 `flex-basis: auto` 按内容重新排版，保留原有的 `24rem` 高度上限。
  Edge 复测时，正文可用宽度从 330 px 恢复到 345 px，内容高度从 94 px 恢复到 66 px。长文仍可滚动，缩短后滚动条消失。运行 `npm run test:node-scroll` 验证 Chrome，构建后用 `node app/test/browser/node-scroll.mjs --edge` 或 `--firefox` 复测。

- [跨平台打开与外部修改刷新](portable-open/README.md) · `1.0.0-alpha.66` · 浏览器关联原文件、外部更新、回环绑定与跨环境验证。

- [CLI 离线安装与跨平台回归](cli-package/README.md) · `1.0.0-alpha.66` · Node.js 22.18.0、npm 本地和全局安装、浏览器保存及旧图重开。

- [Firefox 直接打开与原地编辑](firefox/README.md) · `1.0.0-alpha.64` · 下载重开、文件切换、原地写回、断线副本、SVG 框选与三浏览器回归。

- [Windows 宿主绑定及断线恢复](file-binding/README.md) · `1.0.0-alpha.51` · 独立宿主连接预检、临时文件真实写回和故障恢复。

- [2026-12-20 Codex 与 Kimi Code 联合回归](file-binding/README.md) · `1.0.0-alpha.63` · 统一文件接口、原地保存、旧图绑定、直接打开与跨端刷新。
- [2026-12-18 多视图编辑与旧图兼容](multiple-views/README.md) · `1.0.0-alpha.62` · 覆盖柱宽与柱高独立调整、重合点合集、扇区百分比、连线避让、统一右键菜单、选择与复制、连线改接、详情与配色、跨视图编辑和保存重开。

- [2026-12-12 往返曲线的箭头接入修复](undirected-edges/README.md#研发组的入向箭头) · `1.0.0-alpha.48.mixed.2` · `2c6cf51`
  `Smooth exterior return curves into arrowheads and verify the visible approach`
  曲线在箭头前完成转弯，线身沿箭尾中心接入。四个方向的几何测试通过。在 Chrome 中将研发组拖到远处，松手并保存重开后，箭头仍与线身对齐，五个连接点保持分离。[修复前](undirected-edges/bend-before.png) · [修复后](undirected-edges/bend-after.png)

- [2026-10-19 首次保存授权修复](first-save/README.md)：alpha.30 保留已有 HTML 的内存修改并在保存时授权；128 项检查及真实临时文件写回通过，浏览器授权实测与当前草稿恢复待继续。

- [2026-10-19 轻量边文本](edge-label-light/evidence.json)：alpha.28 去掉无对象焦点说明的边框、底色和阴影；120 项回归检查、构建及源图一致性检查通过，实际视觉待用户确认。

- [2026-10-19 边文本常驻预览](edge-label-preview/README.md)：alpha.27 将非空说明改为无焦点也可查看，双击编辑；120 项检查通过，本地视觉交互待用户测试。

- [2026-10-18 连线说明编辑](edge-label/README.md)：alpha.26 补齐双击输入、纯文本限长、撤销和保存；自动检查与源文件核验通过，原生页面交互待用户确认。

- [2026-10-18 编辑状态右键菜单修复](context-menu-editing/README.md)：alpha.25 让标题、正文和笔记输入框复用对象菜单；108 项测试及 Codex 短按后立即右键、文字选区、草稿和删除撤销检查通过。

- [2026-10-18 右键位置新建节点](context-menu-create/README.md)：alpha.24 复用五种形状二级菜单，在原右键点创建独立节点；104 项测试和 Codex 浏览器检查通过，包含坐标、避让、标题焦点和撤销。

- [2026-10-18 空白画布右键修复](context-menu-canvas/README.md)：alpha.23 让画布空白打开应用默认风格的空状态菜单，不借用旧焦点执行命令；101 项既有测试及 Codex 浏览器回归检查通过。

- [2026-10-18 首版右键菜单](context-menu/README.md)：alpha.22 的 101 项测试、类型检查及构建通过；Codex HTTP 预览验证六项对象功能、编辑焦点分离及删除整体撤销，复用形状排版图，原文件保留。

- [2026-10-18 双向贝塞尔环](reciprocal-bezier/evidence.json)：alpha.21 共 92 项检查通过；双向曲线向相反侧分离，同向平行曲线分开，保留端点及独立边操作；几何示意已检查，用户已确认本地页面双向环显示清楚，两条边均能独立选中。
- [2026-10-18 非矩形节点排版](shape-layout/evidence.json)：alpha.20 共 86 项检查通过；分别设置标题／正文安全区与按钮位置，菱形标题色区缩至 36%，三个轮廓裁切标识独立；原生视觉及编辑／展开待用户确认。
- [2026-10-18 建边起点粗描边](connection-start/evidence.json)：alpha.19 复用五种形态及展开卡片的焦点描边，随建边草稿显示和清除；84 项既有测试、类型检查和构建通过，用户已确认本地页面起点粗框清晰显示，选完终点或按 Esc 后正常清除。
- [2026-10-17 四向自动连接点](automatic-ports/evidence.json)：alpha.18 的 84 项检查通过；覆盖 16 对候选、轮廓、同距稳定、手势期间冻结、松手重选、取消／撤销及基础布局保存；用户已在本地页面确认拖动中保持连接点、松手后切换为下边连上边、Cmd+Z 恢复位置与连接点均正常。
- [2026-10-17 连线菜单图标](line-menu-icons/evidence.json)：alpha.17 的 75 项检查通过；从实际图标组件导出 25px／84px 对照图，核对箭头对称、方向及边距；原生本地菜单视觉待用户确认。
- [2026-10-17 折线回折修复](orthogonal-routing/evidence.json)：alpha.16 的 75 项检查，覆盖同侧端点多余突起、上下移动、近距离、全部端点方向与不同尺寸；用户已确认在本地页面将“现代”上下拖动时，顶部折线均正常且无多余突起。
- [2026-10-17 连线二级菜单](edge-menu/evidence.json)：alpha.15 的 68 项检查，包含共用菜单状态、两阶段建边、轮廓投影、三种路径、线型修改及源文本往返；用户已确认本地 HTML 中创建折线、选中后从工具栏改为直线、Cmd+Z 恢复折线均正常。
- [2026-10-17 节点二级菜单](node-menu/evidence.json)：alpha.14 的 61 项检查，包含悬停／固定菜单状态、五种形状操作与源文本往返；用户已确认本地 HTML 的悬停展开／移出关闭、单击固定／外部关闭均正常；形状视觉仍待验收。
- [2026-10-17 阅读字号](reading-type/evidence.json)：alpha.13 的类型检查、56 项既有测试、构建资源与字号补偿计算检查；已在 Codex 打开本地 HTML，尚未实测本地页面字号。
- [2026-10-16 悬浮展开](floating-expansion/evidence.json)：alpha.12 的 56 项检查；展开覆盖、阴影和前后顺序、原布局与视野保持、长笔记、窗口变化、收起与撤销的浏览器验证。
- [2026-10-16 展开阅读占比](expanded-viewport/evidence.json)：alpha.11 的 54 项检查，展开屏幕面积约 52%、4:3 比例、窗口变化、工具区域避让与整体撤销的浏览器实测。
- [2026-10-16 4:3 自适应卡片](card-ratio/evidence.json)：alpha.10 的 50 项检查，以及收起、展开、长正文、图片尺寸变化、连线、避让和联动撤销的浏览器验证。
- [2026-10-16 编辑焦点节点长按拖拽](focused-node-drag/evidence.json)：alpha.8 的 45 项检查，以及编辑框长按激活、直接拖动选字和草稿保留的浏览器验证。
- [2026-10-16 长按圆形进度环](hold-progress/evidence.json)：alpha.6 的 42 项检查，以及 Codex 内置浏览器的进度递增、激活后消失和提前松开清除验证。
- [2026-10-16 长按等待缩短至 500 毫秒](drag-hold-500ms.json)：alpha.5 的 40 项检查，以及 Codex 内置浏览器约 503 毫秒激活记录；另开试用图，保留原页面未保存的位置调整。
- [2026-10-16 alpha.3/alpha.4 交互验证](interactions-alpha4/evidence.json)：画布平移的人工反馈、节点长按拖动的最终人工通过与页面坐标/连线/撤销核验，以及 40 项自动检查；保留初期失败记录，不将自动检查等同于宿主实测。
- [2026-10-15—16 HTML 文件流程里程碑](html-milestone/README.md)：alpha.2 的 22 项检查，以及 Chrome、Codex 本地打开、真实保存、Agent 改盘自动刷新、草稿丢弃和历史清空的实际验证。

## 历史验收记录

上一轮实现的验收记录已归档，不能作为新架构的验证证据。

- [CLI 0.2.0 验收记录](../docs/archive/2026-10-09-previous-design/snapshot/verification/0.2.0.json)
- [布局验收记录](../docs/archive/2026-10-09-previous-design/snapshot/verification/layouts.json)
- [WebUI 验收记录](../docs/archive/2026-10-09-previous-design/snapshot/verification/webui.json)
- [完整归档入口](../docs/archive/2026-10-09-previous-design/README.md)
