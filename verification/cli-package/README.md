# MindMap CLI 安装回归

1.0.0-alpha.66 · Node.js 22.18.0 · 本地安装包

## 复测

在各系统的独立工作目录里先执行 `npm --prefix app ci`。esbuild 依赖对应平台的原生程序，切换 Windows 和 WSL 时使用各自的依赖目录。安装编译好的 tgz 不需要这些开发依赖。

```sh
npm run check
npm test
npm run test:package
npm run test:package -- --browser
```

[安装测试](../../app/test/npm-package.mjs)会构建并打包，在临时目录分别做项目内安装和带独立前缀的全局安装。两种安装都使用离线模式并禁用安装脚本。测试直接执行生成的命令入口，核对内容白名单、资源摘要、中文和空格路径、创建、读写、校验、直接打开、绑定服务、冲突保护和关闭。`--browser` 通过安装包内的入口执行[浏览器读写测试](../../app/test/browser/file-interface.mjs)，可加 `--firefox`。

已有安装包时可用 `npm run test:package -- ./dist/mindmap-1.0.0-alpha.66.tgz` 复测同一文件。浏览器用例另需先生成仓库的示例文件。手动[三平台工作流](../../.github/workflows/cli-package.yml)覆盖 Windows、macOS 和 Ubuntu，只有读取仓库的权限，没有发布步骤。

## 本次结果

| 环境 | 核验内容 |
|---|---|
| Windows x64，Node.js 22.18.0 | 类型检查和 257 项单元测试通过。真实 npm 安装和命令入口通过。安装后的 Chrome、Firefox 均通过直接打开、原地保存、重开与外部刷新。Chrome 工作区回归覆盖 24 个视图 |
| WSL2 Ubuntu 22.04.5 x64，Node.js 22.18.0 | 使用相同的 Windows 打包产物，项目内安装、全局安装、CLI 文件操作和 HTTP 写回通过。另在独立 Linux 目录执行依赖安装、类型检查、257 项单元测试、构建及本机打包测试，均通过 |
| macOS | 在 Linux 临时进程中模拟 Darwin 分支，验证调用 `open` 时完整传递中文和空格路径。未在原生 macOS 主机实测 |
| Windows，Node.js 22.16.0 | 命令入口提示需要 Node.js 22.18.0 及以上，退出码 2 |

本次未发布 npm 包。测试安装均放在独立目录，没有修改用户的全局 npm 安装。
