# 跨 Agent 安装验证

安装命令和选项目录见[仓库说明](../../README.zh-CN.md#一条命令安装-cli-和-agent-技能)。构建时固定 `skills@1.12.1`。

## 版本 1.0.2

在 Windows 独立用户目录中，用 Node 26.13.1 和 npm 12.2.3 执行旧包的 `init --agent codex`，复现 `object is not iterable` 和退出码 2。npm 12 的 `pack --json` 使用包名作为键，npm 11 返回数组。安装器、公开包构建和测试使用[同一个解析器](../../app/scripts/npm-pack.ts)，对照预期包名、版本和文件名。

- Windows 的 Node 24.18.0 / npm 11.16.0、Node 26.13.1 / npm 12.2.3 以及 WSL Linux 的 Node 22.18.0 / npm 11.6.0 运行离线[安装回归](../../app/test/install.mjs)和[安装包回归](../../app/test/npm-package.mjs)。用本地模拟 npm 仓库将 `latest` 指向新包，验证 npx 首次下载、全局命令、七套主题和单独注册 Codex。原生 macOS 未实测。
- 限制 Node 的文件权限，仅开放指定安装目录与共享技能目录。无关 PATH 项不可读时给出警告，指定 Codex 预览成功。所选目录无权访问时中止并提供提示。资源目录被拒绝时验证 `MINDMAP_DATA_HOME` 的恢复路径，独立导出和检查仍能工作。
- 首次联网发生在 npx 启动 CLI 之前。对无响应的本地服务，安装指南中的参数让 npm 11 和 12 在约 12 秒后报告超时。10 秒限制针对单次网络请求，不能代表整次安装耗时。
- 在 912×996 视口重建 26 个节点的自由布局。[初始画面](viewport-fit-1.0.1.png)有 14 个节点超出画面，2 个与工具重叠。[适屏后](viewport-fit-1.0.2.png)全部可见。另把卡片拖到工具条后方，[原版](graph-pan-1.0.1.png)可见透字，[新版](graph-pan-1.0.2.png)留白不透字。用[浏览器测试](../../app/test/browser/graph-viewport.mjs)核对间距、缩放偏好保存、手动缩放、视图切换、窗口变化与 ResizeObserver 错误。

## DeepSeek Harness

以下为 CLI `1.0.0-alpha.74` 和编辑器 `1.0.0-alpha.71` 的历史验证。

MindMap 在 Skills 的目标表中补充了 `deepseek-harness`，接受简写 `dsh`。本机 DeepSeek Harness 源码版本为 `0.3.0-rc.4`（`9e7a095561`）。[标准预设](https://github.com/deepseek-ai/deepseek-harness/blob/9e7a095561/packages/bundle/web-app/presets/standard.patch.yml)包含文件系统技能提供方与技能工具。未挂载这些组件的预设需要单独确认。

自动安装默认与 Codex 共用 `~/.agents/skills/mindmap-open`。用 `DSH_AGENTS_HOME` 可改变 DSH 读取的共享根，`DSH_HOME` 控制专用根。项目目录、提供方自定义目录和用户专用目录中的同名技能可以遮蔽共享副本。详见[扫描顺序和配置项](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/skill/skill-filesystem/README.zh.md)。

在 Windows 上使用 Node.js 24.22.3 执行[可选集成检查](../../app/test/dsh-skills.mjs)。设置 `MINDMAP_TEST_DSH` 为可信、已安装依赖并已构建的 DeepSeek Harness 源码仓库路径，再运行下方的安装回归。未设置时跳过此项。测试在临时用户目录中调用该仓库的 Cordis、`dsh-skill` 和 `dsh-skill-filesystem`，无需登录或调用模型。

1. 从离线包自动安装后，注册表只列出一条 `mindmap-open`，来源为 `user-agents`。模型及用户调用标记均为允许。正文包含绑定打开命令，相对资源目录可读到接口文档。
2. 通过 `--skills-dir` 增加一份同名专用技能，新的注册表只列出 `user-dsh` 版本，正文和接口文档可读。移除专用技能后，原共享文件仍在。
3. Windows 和 WSL Ubuntu 的 `alpha.74` 安装回归覆盖 79 个目标中的 76 个用户级目标。默认路径仍合并为 25 个目录。Linux 回归只检查目录行为，未加载 DSH 客户端。

## Lark 与 Skills 的分工

[Lark CLI 安装向导](https://github.com/larksuite/cli/blob/main/scripts/install-wizard.js)先确认全局 CLI，再查询用户技能并调用 `skills add`。本次检查的 `@larksuite/cli@1.0.101` 传入 `-y -g`，先尝试飞书提供的源，失败后使用 GitHub 仓库。

[Skills CLI](https://github.com/vercel-labs/skills/blob/main/docs/commands.md#skills-add) 能从本地目录、Git 仓库等来源选出技能。其[目标表](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)给出各客户端的 ID、项目目录与用户目录。识别规则会检查配置路径、环境变量及项目特征。非交互安装还会考虑当前宿主和默认目标。完全没有识别线索时，`-y` 也可能选中未安装的客户端。

在 Windows 的独立临时用户目录中，以打包后的 `mindmap-open` 为本地源实测了上游 CLI。禁用了遥测，未使用真实用户的技能目录。

| 场景 | 结果 |
| --- | --- |
| 模拟 Codex、Cursor、Claude Code、Trae 和 CodeBuddy，执行 `add -g -y` | 写入一个共享副本和三个专用目录链接 |
| 未创建任何 Agent 配置，执行 `add -g -y` | 出现 24 个技能目录，包含链接 |
| 显式选中 Claude Code 并用 `--copy`，目标中预置自定义文件 | 新技能可用，旧目录内的测试文件消失 |

这些结果与具体版本、宿主和配置有关。不能把 `-y` 当作只会写入检测结果的保证。

## MindMap 采用的方式

[目录适配代码](../../app/scripts/agent-catalog.ts)调用 Skills 的[公开 API](https://github.com/vercel-labs/skills/blob/main/docs/api.md)。`getSupportedAgents()` 返回目录规则，`detectAgents()` 返回当前环境中识别到的目标。构建时将所需代码和许可声明随包提供，安装时无需再联网下载 Skills。目标由 MindMap 的参数决定，不读取 Skills CLI 的 YAML 选项，也不写入其安装锁文件。

- 默认写入共享目录和检测到的专用目录。相同物理目录合并。空白环境只使用共享目录，显式选择特定客户端时只处理指定位置。
- `--select` 可输入编号或 ID。输入 `auto,trae-cn` 在自动结果上增加一个目标。未收录的客户端或项目级目录用 `--skills-dir` 指定技能父目录。
- [本地写入逻辑](../../app/scripts/agent-skills.ts)预检同名冲突、校验摘要、保留更新备份并复用已有副本。用 `mindmap-cli init` 更新，用 `mindmap-cli skills remove` 移除。共享副本会被多个客户端共同读取。
- `--agent all` 会包含未安装的客户端，可能为它们创建配置目录并影响以后基于目录的检测。日常使用推荐省略该参数。仅支持项目目录的目标不参与用户级安装。

## 复测

在仓库根目录使用 Node.js 22.20.0 以上版本安装开发依赖后运行以下命令。

```sh
npm run test:install
npm run pack:public
npm run test:install -- dist/public/magic_mindmap-cli-1.0.2.tgz
npm run test:package -- dist/public/magic_mindmap-cli-1.0.2.tgz
node app/test/browser/graph-viewport.mjs
node app/test/browser/graph-viewport.mjs --firefox
node dist/html/mindmap.mjs init --select --dry-run
```

[安装回归](../../app/test/install.mjs)使用临时用户目录、独立 npm 前缀及缓存。默认从源码运行时还会用上游 `skills ls -g --json` 确认可以发现 `mindmap-open`。提供预构建包时只需要 Node.js 和 npm。

`alpha.73` 在 Windows x64（Node 24.18.0）与 WSL Ubuntu 22.04（Node 22.18.0）使用同一个 tgz 通过自动检测、目录合并、手动补选、自定义路径、空白环境、移除、重复安装和冲突保护测试。上游目标表包含 78 个 ID，75 个支持用户级安装，51 个共用 `~/.agents/skills`。全量测试逐一核对 25 个目标目录中的文件并验证移除。Eve、Replit、PromptScript 三个项目级目标需显式指定项目路径。

以上覆盖目录写入与发现，不代表逐款启动了 75 个客户端。原生 macOS 尚待实机验证。
