# 升级与卸载后的 HTML 编辑回归

运行资源及安装包 1.0.0-alpha.68，文档格式 mindmap/3，Node.js 22.18.0。实现和迁移步骤见[统一文件接口](../../docs/design/file-interface.md)。

## 复测方式

从仓库根目录运行，首次使用先执行 `npm --prefix app ci`。回归使用临时的 npm 安装前缀、用户数据目录和浏览器配置，不改已有全局安装。浏览器测试需要本机安装对应浏览器。

```sh
npm run check
npm test
npm run test:package -- --browser
npm run test:lifecycle
npm run test:lifecycle -- --firefox
npm run test:lifecycle -- --edge
npm run test:lifecycle -- --cli-only
```

[生命周期测试](../../app/test/runtime-lifecycle.mjs)可以指定已经打好的安装包。提供旧安装包时额外验证旧资源丢失的诊断、保留版本迁移、原路径迁移和逐字节备份。没有旧包时仍会编译下一版测试包并执行实际升级。测试包只用于临时目录，不发布。

```sh
npm run test:lifecycle -- --package=dist/mindmap-1.0.0-alpha.68.tgz --previous=dist/mindmap-1.0.0-alpha.67.tgz
```

## 验证范围

1. 用旧包创建 HTML，备份旧运行目录，安装新版后核实旧引用已经失效。用备份迁移原版本，先写副本，再在测试原路径执行 `--in-place`，核对备份和数据，重复操作不再写入。
2. 安装扩展主题，创建共享文档后移出该版本。损坏测试环境的脚本，要求诊断失败，执行修复并比对原始字节。
3. 在独立目录从源码构建模拟后续版本。CLI 和运行资源使用不同测试版本号。实际执行 npm 安装，核对老文件、新文件和多版本资源，关闭浏览器。
4. 在隔离前缀执行 npm 卸载，确认包目录和 CLI 消失。用新浏览器上下文从磁盘打开、切换自定义主题、修改节点、保存和再次打开。浏览器处于离线状态。
5. 把全部公共资源移出原路径后，分别打开 CLI 和浏览器导出的独立文件。核对内嵌图片、配色和保存后重开。
6. 用 [专项单元测试](../../app/test/persistent-runtime.test.ts) 检查各平台目录选择、无效主题、版本冲突、撤销、图片引用及备份防覆盖。

## 本地结果

- Windows 和 WSL2 Ubuntu 上类型检查、264 项单元测试、离线项目内及全局前缀安装通过。WSL 用同一 Windows 安装包完成 CLI 升级、卸载、迁移及离线依赖核验，未在 Linux 运行图形浏览器。
- Windows Chrome、Edge 和 Firefox 完成上述安装包测试。Edge 在一次并发运行时浏览器意外关闭，使用同一包单独复测通过。Chrome、Edge 的下载副本和 Firefox 的 Ctrl+S 通过浏览器下载管理器实际落盘，均在新上下文重开。Chrome 和 Edge 的原地保存另用真实读取句柄、模拟授权和测试写入器验证 Ctrl+S、磁盘内容及重开。没有自动批准操作系统对话框。安装期间的 HTTP 绑定写回使用真实文件服务。
- Chrome 完成 24 个视图的窄屏和桌面回归。Chrome 和 Edge 的原文件关联测试覆盖真实读取句柄、授权失败、刷新和重载。用 alpha.50 旧图的隔离副本验证同版迁移和升级，保留 5 个数据集、24 个视图和 21 条关系。
- macOS 仅纳入[手动工作流](../../.github/workflows/cli-package.yml)，本地未在原生 macOS 验证。

## 人工权限检查

在独立测试文件上，卸载测试前缀内的插件后，双击 HTML，点击“关联原文件”，选择该 HTML。修改标题，按 Ctrl+S 并在系统对话框里授权。关闭标签页，重新双击并核对标题。对独立文件重复一次。拒绝授权时原件应保持不变，草稿仍然可用。
