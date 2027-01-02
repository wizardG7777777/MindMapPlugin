# MindMap CLI

让 AI Agent 创建可编辑的本地思维导图、统计图和排期图。可以直接在浏览器里调整图形、修改数据并手动保存。[试用在线示例](https://mindmap-plugin.vercel.app/#mind-map) · [按 Agent 查看安装指南](https://mindmap-plugin.vercel.app/#install)

## 安装{{CHANNEL}} {{VERSION}}

请先安装 [Node.js](https://nodejs.org/zh-cn/download) 22.18.0 或更高版本，使用随附的 npm 和 npx。[安装指南](https://mindmap-plugin.vercel.app/#install)提供当前可用的命令。

在终端运行以下命令，自动检测已安装的 Agent。

```sh
npx --yes --fetch-retries=0 --fetch-timeout=10000 {{SPEC}} init
```

首次下载由 npx 联网完成。命令限制单次请求为 10 秒且不重试，慢速网络可调大超时。无网络时将可信压缩包放在独立文件夹中，进入该文件夹离线安装。

```sh
npx --offline --yes ./{{ARCHIVE}} init
```

安装器会把 `mindmap-cli` 写入 npm 全局目录，部署编辑器 {{EDITOR}} 与七套主题，并将 `mindmap-open` 技能注册到共享目录及自动检测到的 Agent 目录。运行前可在命令末尾加 `--dry-run` 预览目标位置。只为 Codex 安装时加 `--agent codex`，手动选择时加 `--select`。

Codex 使用共享目录 `~/.agents/skills`。沙盒只允许写入工作区时，可以用 `--prefix` 和 `--skills-dir` 分别指定 CLI 前缀和技能父目录。将 `MINDMAP_DATA_HOME` 设置为允许持久读写的绝对目录，并在之后的命令中沿用。发生错误时可查看 `stage` 和 `hint`，设置 `MINDMAP_DEBUG=1` 可查看调用栈。

如果安装时提示已有同名命令，可运行 `npm ls -g --depth=0`，检查早期测试包 `@mindmap-plugin/cli` 或 `@magic-inspiration/mindmap` 是否占用了 `mindmap-cli`。确认后用 `npm uninstall -g 旧包名` 仅卸载实际装过的旧包，再运行上面的安装命令。新电脑可跳过此步。

## 验证并试用

新开终端运行以下命令。Windows PowerShell 限制脚本执行时，可用 `npx.cmd` 和 `mindmap-cli.cmd`。

```sh
mindmap-cli --version
mindmap-cli doctor
mindmap-cli create "示例.html" "我的第一张图"
mindmap-cli open "示例.html"
```

保持终端运行，在浏览器中编辑并保存。需要跨电脑分享时，可从「文件」菜单导出独立 HTML。重启 Agent 后也可以让它使用 `mindmap-open` 创建并打开一张新的图。

安装命令 `init` 会启动本机文件服务并设置用户登录自启，使用 `--skip-service` 可跳过该步骤。Chrome 和 Edge 直接打开本机 CLI 创建的图或升级副本后可原地保存，不需要浏览器扩展。移动文件后可用 `mindmap-cli open` 打开。

1.0.7 支持在 Codex 内置 HTML 预览中直接查看独立导图。旧图可用 `mindmap-cli standalone "原图.html" "新版副本.html"` 升级副本。要原地写回并接收 Agent 的更新，请授权关联原文件或用 `mindmap-cli open` 启动绑定会话。

「仅存草稿」表示改动已备份，原图尚未更新。重新打开原图时可选择「恢复草稿」。Agent 修改文件后，页面仅在没有本地改动时自动刷新。有未保存编辑时，页面会保留输入并提示「保存冲突」。选择「检查合并」尝试合并双方改动，无法合并时可先「下载当前副本」。恢复或合并后请手动保存，确认显示「已保存」。

悬停在节点上，拖动边或角即可固定宽高。右键「锁定大小」防止误拖，「解锁大小」恢复调整。右键「锁定比例」可选自由拖拽、4:3、16:9、1:1、3:4、9:16 或自动适应内容。长文在卡片内换行和滚动。旧图没有调节柄时，运行 `mindmap-cli upgrade "原图.html" "新版.html"` 后打开新版副本。

## 卸载

先运行 `mindmap-cli service remove` 注销已安装的文件服务，再用 `mindmap-cli skills list` 查看已安装的技能。按需要用 `mindmap-cli skills remove --agent codex` 等命令移除对应副本，共享目录的更改会影响使用该副本的其他 Agent。最后执行 `npm uninstall -g {{PACKAGE}}`。已有文档和用户目录中的编辑器资源会保留。
