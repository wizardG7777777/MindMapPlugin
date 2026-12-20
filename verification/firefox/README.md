# Firefox 文件操作和图表交互

## 1.0.0-alpha.64

| 使用方式 | Firefox | Chrome 和 Edge |
| --- | --- | --- |
| 双击 HTML 后点击保存或按 Ctrl+S | 每次下载包含当前编辑的 HTML，页面保留草稿和撤销历史 | 首次选择目标，之后向已授权文件写入 |
| 在编辑器中打开其他图 | 读取所选文件，后续使用下载保存 | 取得所选文件句柄，保存时申请写权限 |
| 通过 `mindmap open` 打开 | 连续写回原文件、外部修改刷新、重试和冲突保护 | 同左 |
| 绑定中断后主动保留草稿 | 下载副本 | 保存副本时选择位置 |

Firefox 缺少网页用来[选择写入目标的接口](https://caniuse.com/mdn-api_window_showsavefilepicker)。浏览器管理下载的位置、同名文件和取消操作。页面无法确认下载是否完成，请查看下载列表。浏览器也[不会提供文件选择框所选文件的真实目录](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input/file)。因此从“打开其他图”载入并且没有图片基址的文档可能缺失相对路径图片。

下载的 HTML 引用当前编辑器的本机脚本和样式。保留 runtime 目录和图片文件即可在这台电脑上跨目录重开。副本可能包含本机资源路径。绑定地址和会话凭据不会写入副本。

旧文件双击时仍运行自己的版本。用 `npm run --silent mindmap -- upgrade "原图.html" "新版副本.html"` 保留原图并创建使用新版编辑器的多视图副本。也可以直接用 `npm run --silent mindmap -- open "原图.html"` 在默认浏览器中原地编辑，写回保留原格式和运行资源引用。

## 验证范围

- 本机 Firefox 162.0.1 使用独立配置和临时目录，通过原生下载管理器写入 HTML，跨目录重新打开。绑定后连续编辑保存两次，独立读回磁盘，再由外部进程接口更新数据并核对自动刷新。
- Playwright Firefox 153 的[文件回归](../../app/test/browser/firefox-files.mjs)检查组织架构下新增子项及直属关系、撤销、编辑框内 Ctrl+S、选图取消、无效输入、旧版卡片、切换绑定文件、断线副本和离线重开。取消选图用 cancel 事件模拟，下载使用浏览器实际生成的文件。
- [原地编辑](../../app/test/browser/file-interface.mjs)和[断线测试](../../app/test/browser/binding.mjs)检查旧图、重新绑定、过期、冲突和断线重试。[工作区](../../app/test/browser/workspace.mjs)覆盖 17 种图、24 个视图，包括窄屏、框选重合点和扇区、缩放、拖动、连线、阅读模式、撤销、跨图保存和外部修改刷新。Chrome 和 Edge 也通过了工作区、文件接口与保存测试。Chrome 和 Edge 的原生选址对话框由测试替身提供。

## 复测

仓库根目录运行以下命令。首次安装测试用 Firefox 时需要联网。

```sh
npm --prefix app ci
node app/node_modules/playwright-core/cli.js install firefox
npm run check
npm test
npm run test:firefox
node app/test/browser/workspace.mjs
node app/test/browser/workspace.mjs --edge
```

手动复测使用 `npm run prepare:verification` 输出的独立测试目录。在 Firefox 双击打开 `maps/org.html`，选中“内容组”，在“插入”菜单添加子项，点击“下载保存”。在下载目录打开新文件，确认子项仍在“内容组”下。原文件应保持不变。
