# 官网 1.0.4 验证记录

2026-12-30，官网从 1.0.2 更新到 1.0.4。编辑器和 CLI 来自 [v1.0.4](https://github.com/wizardG7777777/MindMapPlugin/tree/v1.0.4)。本次官网更新补齐了 17 种语言的节点菜单、八个方向的拖动提示、配色恢复提示和固定色节点计数，并将节点交互测试纳入 `npm run test:site`。

## 验证范围

| 场景 | 结果 |
| --- | --- |
| [本地官网](smoke.mjs) | 19 个示例均能编辑和撤销。验证内嵌脚本和样式与构建产物一致，并在 320 至 1366 像素的六种视口宽度下检查布局。 |
| [多语言](languages.mjs) | 17 种语言均通过菜单、尺寸手柄、固定颜色清除提示、页面切换、导出与安装命令检查。 |
| [线上节点交互](node-features.mjs) | Windows 的 Chrome 和 Firefox 均通过。切换七套主题时，五个节点按主题色编号 0–4 渲染。手动紫色在切换主题后保留，恢复主题配色后重新跟随主题。 |
| 节点尺寸 | 横向拖动只改变宽度。锁定后隐藏手柄，解锁后恢复八个手柄。逐一选用 4:3、16:9、1:1、3:4、9:16，拖动前后均满足所选比例。 |
| 文件回读 | 锁定大小后输入长文，正文在节点内滚动。导出的独立 HTML 保留正文、16:9 比例和锁定状态。在线交互期间未向服务器写入数据。 |

另在英文版用浏览器脚本测量圆形、菱形、平行四边形的实际轮廓，确认比例锁定和恢复自动尺寸生效。对照生产部署清单，本次工作区重建后的 31 个站点文件全部匹配。官网下载的 `magic_mindmap-cli-1.0.4.tgz` 与 npm 正式包的 SHA-512 一致。

## 复测方法

在仓库根目录使用 Node.js 22.20.0 或更新版本，准备本机 Chrome。以下命令会构建官网并通过本地回环服务运行三组测试。

```sh
npm --prefix app ci
npm run check
npm run test:site
```

在与线上版本相符的源码中，可单独复测[官网思维导图示例](https://mindmap-plugin.vercel.app/?lang=zh-CN#mind-map)。第二条命令需要 Playwright 对应的 Firefox。

```sh
node verification/showcase/node-features.mjs --url=https://mindmap-plugin.vercel.app/
node verification/showcase/node-features.mjs --url=https://mindmap-plugin.vercel.app/ --firefox
```

追加 `--screenshots` 可将主题和比例菜单截图保存到 `test-results/`。示例 HTML、目录数据和安装包由构建生成，截图与这些产物均不纳入提交。
