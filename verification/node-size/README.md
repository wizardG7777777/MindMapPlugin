# 1.0.4 节点大小与比例锁定

原先节点按每次输入后的预览文字重新测量。正文逐字撑宽卡片，反复触发相邻节点避让。自动尺寸现在在编辑期间保留原有外框，结束编辑后再按内容测量。拖动四边或四角可为当前视图保存手动宽高，超出区域的文字在卡片内部滚动。

右键「锁定大小」可禁止再拖动。「解锁大小」保留当前宽高和比例。右键「锁定比例」允许选择自由拖拽、4:3、16:9、1:1、3:4、9:16 或自动适应内容。拖动过程中仅预览尺寸，连线跟随外框，松手才处理冲突。Esc 取消拖动，Ctrl+Z 或 Cmd+Z 同时撤销尺寸和连带位移。

## 回归结果

- [尺寸计算](../../app/test/node-size.test.ts)覆盖五种比例、八个方向、固定对边或对角以及宽高边界。
- [文件读写](../../app/test/node-size-persistence.test.ts)覆盖三代文件格式、按视图保存、隐藏与复制、重新排版、撤销和无效输入。旧版编辑器不会显示手动尺寸，使用新版编辑器打开升级副本可验证。
- [浏览器交互](../../app/test/browser/node-resize.mjs)在 Windows 的 Chrome 和 Firefox 通过。画布缩放至 80% 后验证单轴拖动、等比缩放、非矩形实际轮廓、编辑长文、光标跟随、阅读浮窗、撤销、绑定保存和新会话重开。
- [滚动条回归](../../app/test/browser/node-scroll.mjs)验证短正文退出编辑后恢复可用宽度，长文可滚动。Chrome 使用可见原生滚动条执行测试。

## 复测

在仓库根目录执行以下命令。浏览器测试使用临时文件，需要本机 Chrome 和 Playwright 对应的 Firefox。

```sh
npm --prefix app ci
npm run check
npm test
npm run build
node app/test/browser/node-resize.mjs
node app/test/browser/node-resize.mjs --firefox
node app/test/browser/node-scroll.mjs
node app/test/browser/node-scroll.mjs --firefox
```
