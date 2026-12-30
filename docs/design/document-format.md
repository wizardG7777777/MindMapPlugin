# mindmap/3 多视图文档格式

适用于 MindMap 1.0.0-alpha.71。文档仍以一个 UTF-8 HTML 文件保存，编辑器资源按运行版本共用。生成文件请使用 [document-codec.ts](../../app/src/document-codec.ts)，字段定义见 [document.ts](../../app/src/document.ts)。普通卡片图继续支持 `mindmap/1` 和 `mindmap/2`。

## 从一组住宅观测生成两张图

下面的脚本用两条示例记录生成并排显示的散点图和气泡图。修改单价后，两个视图共享新值，总价重新计算。文件保存距离、单价、面积和总价公式，计算出的总价仅在运行时读取。

在仓库根目录使用 Node.js 22.18.0 或更高版本。首次使用先执行 `npm --prefix app ci` 和 `npm run build`。将代码保存为根目录的 `housing.ts`，运行 `node housing.ts housing.html`。参数是根目录中的新文件名，已有文件会被拒绝覆盖。省略参数可只运行内存检查。

```ts
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { DOCUMENT_FORMAT, type DocumentModel } from './app/src/document.ts';
import { RELEASE } from './app/src/model.ts';
import { parseDocument, serializeDocument } from './app/src/document-codec.ts';
import { applyRows, materialize, transact } from './app/src/document-engine.ts';

const runtime = './dist/html/runtime/' + RELEASE;
const doc: DocumentModel = {
  format: DOCUMENT_FORMAT, lang: 'zh-CN', title: '住宅成交样例',
  classes: ['map', 'default'],
  resources: { css: [runtime + '/app.css'], scripts: [runtime + '/app.js'] },
  datasets: [{
    id: 'sales', name: '住宅成交',
    fields: [
      { id: 'distance', name: '距广场', type: 'number', unit: 'km', min: 0 },
      { id: 'price', name: '单价', type: 'number', unit: '元/㎡', min: 0 },
      { id: 'area', name: '面积', type: 'number', unit: '㎡', min: 0 },
      { id: 'total', name: '总价', type: 'number', unit: '元' }
    ],
    rows: [
      { id: 'A', values: { distance: 1.2, price: 35000, area: 120 } },
      { id: 'B', values: { distance: 2.5, price: 29000, area: 85 } }
    ]
  }],
  relations: [],
  calculations: [
    { dataset: 'sales', field: 'total', left: 'price', op: '*', right: 'area' }
  ],
  views: [
    { id: 'points', dataset: 'sales', name: '距离与单价', kind: 'scatter',
      encoding: { x: 'distance', y: 'price' }, editable: true, compare: 'sizes' },
    { id: 'sizes', dataset: 'sales', name: '住宅面积', kind: 'bubble',
      encoding: { x: 'distance', y: 'price', size: 'area' }, editable: true }
  ],
  active: 'points'
};

const next = transact(doc, draft => {
  applyRows(draft, 'sales', [{ id: 'A', values: { price: 34000 } }]);
});
const html = serializeDocument(next);
const reopened = parseDocument(html);
assert.deepEqual(reopened, next);
assert.equal(materialize(reopened, 'sales').rows[0].values.total, 4080000);
assert.ok(!Object.hasOwn(reopened.datasets[0].rows[0].values, 'total'));
if (process.argv[2]) await writeFile(process.argv[2], html, { flag: 'wx' });
```

执行 `node app/scripts/validate.ts housing.html` 可静态检查文件。这个示例应得到 `valid: true`、`datasets: 1`、`records: 2`、`views: 2`、`nodes: 0` 和 `relations: 0`。这里的 `nodes` 只统计节点关系图所用数据集的记录，每个数据集只计一次。统计图无需额外创建卡片。

## HTML 与 JSON 的分工

| 文档模型 | HTML 中的位置 |
|---|---|
| `format` | 唯一的 `<meta name="format" content="mindmap/3">` |
| `lang`、`title` | `html[lang]` 和 `head > title` |
| `classes` | `body > section` 的类名列表，必须含 `map` |
| `themes` | 可选，经过校验的主题清单快照，按 id 和版本去重 |
| `datasetThemes` | 可选，键为数据集 ID，值为内置或随文档保存的主题 `id@版本`，例如 `{"cards":"forest@1.0.0"}` |
| `images` | 可选，Markdown 图片原始 URL 到离线图片 data URL 的映射。导出时打包，不扩写节点正文 |
| `resources.css`、`resources.scripts` | 头部各一个样式表引用和一个带 `defer` 的外部脚本引用 |
| 其他文档内容 | 该 section 内唯一的 `<script type="application/json" id="mindmap-data">` 数据块 |

数据块必须包含 `datasets`、`relations`、`views` 三个数组和 `active` 视图 ID。至少有一个视图，`active` 必须存在。可以省略 `calculations`、`assetBase`、`themes`、`datasetThemes`、`images`。`format`、`lang`、`title`、`classes`、`resources` 不得在 JSON 中再次声明。只使用规定的标签和属性，避免混入旧版节点、额外脚本或界面元素。

JSON 使用双引号，禁止重复键。序列化时 `<`、`>`、`&` 分别转义为 `\u003c`、`\u003e`、`\u0026`，使正文中的 `</script>` 等文字安全留在数据块内。只打开来源可信的 HTML 和运行资源。

运行资源路径分别以 `runtime/1.0.0-alpha.71/app.css` 和 `runtime/1.0.0-alpha.71/app.js` 结尾。CLI 新文档使用用户数据目录下的绝对 `file:` 地址，示例包仍使用相对路径。独立文档的两个地址分别为 `data:text/css;base64,…#/runtime/<版本>/app.css` 和 `data:text/javascript;base64,…#/runtime/<版本>/app.js`，两者必须成对并指向相同版本。版本与资源地址一起记录，CLI 版本单独维护。`assetBase` 可为 `file:`、`http:` 或 `https:` 的绝对 URL，供内容中的相对素材使用。运行包路径单独解析。

## 标识、数据集与字段

- 数据集、视图、关系的 ID 分别在各自的文档级集合内唯一。字段 ID 和记录 ID 分别在所属数据集内唯一。关系 ID 还须避开该数据集的记录 ID。
- ID 使用不含空白和空字符的非空字符串。避开 `__proto__`、`prototype`、`constructor` 和其他 `Object.prototype` 自有属性名。这些名称也禁止用作 JSON 键。重命名显示文字时保留原 ID。排序、筛选和切换视图不应改变 ID。
- 每个数据集有 `id`、`name`、`fields`、`rows`。每行由 `id` 和 `values` 组成，`values` 的键必须是已声明的字段 ID。值只能是字符串、有限数值、布尔值或 `null`。可选字段允许省略。缺失的数值与零有不同含义。
- 每个字段有 `id`、`name` 和 `type`。可选 `unit` 用于标注单位，程序不会自动换算。`required` 拒绝缺失值和 `null`，文本还拒绝空串。`readonly` 阻止通过编辑命令改值。

| `type` | 取值和约束 |
|---|---|
| `text` | 字符串，卡片字段的长度要求见下文 |
| `number`、`duration` | 有限数值，`min`、`max` 均为包含边界。可选 `step` 必须是正数，合法值为从 0 起的整数倍，允许浮点舍入误差。甘特图的工期使用正整数天 |
| `date` | 实际存在的日历日期，格式为 `YYYY-MM-DD` |
| `category` | 字符串。若给出非空 `options` 字符串数组，值必须属于该数组 |
| `boolean` | JSON 的 `true` 或 `false` |
| `reference` | `ref` 指定被引用的数据集，单元格保存该集合中存在的记录 ID。删除记录前需处理仍在引用它的其他记录 |
| `resource` | 字符串形式的资源引用。格式检查不验证目标文件是否存在 |

## 关系与计算

`relations` 可以为空。每条显式关系有独立的 `id`、`dataset`、`source`、`target`、`direction` 和 `label`。两个端点都要引用同一数据集中的记录。`direction` 只能为 `directed` 或 `undirected`，无向关系只存一次。反向的两条有向关系分别保存。普通关系允许自环、平行边和回路。可选 `semantic` 声明业务语义，`values` 保存额外的标量属性。

```json
{
  "id": "handoff",
  "dataset": "teams",
  "source": "dev",
  "target": "qa",
  "direction": "directed",
  "label": "送测",
  "semantic": "handover",
  "values": { "weight": 15 }
}
```

上例适用于已声明 `teams` 数据集以及 `dev`、`qa` 两条记录的文档。默认组织层级采用 `parent`，任务前置依赖采用 `dependency`，普通交接箭头不会自动变成上下级或前置任务。折线的相邻线段和由贸易记录推导的货物流向可在绘制时生成，无需重复保存关系。

`calculations` 每项指定 `dataset`、结果字段 `field`、`left`、`op`、`right`。结果字段须在同一数据集中声明为 `number` 或 `duration`，并且只有一个定义。**源记录的 values 必须省略计算结果，连 null 占位也应省略。** 计算时按依赖顺序求值，循环引用会被拒绝。

- `+`、`-`、`*`、`/` 的左右操作数都是本行的数值字段 ID。缺失输入或非有限结果产生 `null`，必填结果缺失会导致事务失败。
- `degree` 统计本数据集的关联关系。`left` 是语义筛选值，空串表示全部。`right` 可取 `in`、`out`、`both`。无向关系在两端均可计入，自环在同一条记录上只计一次。统计先于视图筛选执行。

## 视图的字段映射

每个视图声明 `id`、`name`、`kind`、`dataset` 和 `encoding`。映射值用所属数据集的字段 ID，形如 `{"x":"distance","y":"price"}`。重命名字段的显示名称不会改变映射。

| `kind` | 常用映射和附加规则 |
|---|---|
| `nodeGraph` | 节点关系图采用下节的卡片约定，可写 `encoding: {label: 'title'}`。每条关系独立记录方向，排版方式由本视图的 `layout.mode` 指定 |
| `scatter`、`bubble` | 数值 `x` 和 `y` 决定位置。气泡的 `size` 决定面积。可选 `label`、`color` 和视图属性 `overlay: true` 用于显示名称、分类和叠加关系。观测位置允许重合。仅气泡图可保存正数 `sizeReference`，代表手动缩放时采用的面积参考值，单位和 `size` 一致。缺省时使用可见最大值。最大值超过参考值两倍时，所有气泡等比例缩小以适应图幅 |
| `bar`、`stacked`、`line`、`balance` | 类别 `x`、数值 `y`、可选 `series`。差额图还须指定 `series`，并在视图中设置两个不同的分类名 `positive` 和 `negative`。缺一项的类别不按零计算。三类柱状图可在当前视图的 `barBounds` 中按来源 ID 保存左右边界 `[left, right]`，相对每根柱可用宽度取值，满足 `0 ≤ left < right ≤ 1`。堆叠柱和汇总柱对所有来源写入相同比例。省略时使用默认宽度 |
| `pie`、`box` | 类别 `x`、数值 `y`。扇区占比要求分组值非负且合计大于零。箱线图按组计算分布 |
| `histogram`、`heatmap` | 直方图以 `x` 为样本字段，视图的 `bins` 为 1 至 512 的整数。热力图用 `x`、`y` 分类，用 `value` 着色 |
| `radar` | 可用 `label` 区分记录。视图的 `metrics` 列出至少三个数值字段 ID |
| `gantt`、`kanban` | 甘特图用 `start` 和 `duration`，看板用 `status`。可加 `label`、`resource`、`progress`。甘特图的 `timeUnit` 可选 `day` 或 `week`，周刻度从最早任务开始，每周 7 天。工期值与拖动精度继续按日计算 |
| `hierarchy`、`treemap` | 通过 `parent` 字段中的父记录 ID 或明确的直属关系建树。矩形树图用叶记录的 `value` 决定面积 |
| `network`、`sankey` | 可用显式关系及其 `values.weight`。若从观测记录派生，成对指定 `source`、`target`，可加 `value` 和 `series`。系列值匹配视图的 `negative` 时反转方向。桑基图按来源、目标分两列，统计有向流量 |

视图上的以下属性与 `encoding` 平级。

- 从 alpha.75 开始，散点和气泡图可使用 `xScale: "log"`。横轴存在非正值或只有一个值时使用线性刻度。缺省值是 `linear`，拖动和编辑始终修改原始值。
- 气泡图的 `bubbleLabels` 默认是 `outside`，可通过「格式」切至 `adaptive`。有足够空间时，面积值写在圆内，其他情况下与横轴值和名称一起放在外侧。面积字段单位为 `B` 时，1000B 显示为 1T，原值和输入仍以 B 为单位。猫狗主题保留外置标注，避免挡住表情。
- `filter: {field, equals}` 按一个字段的值筛选。`exclude` 列出在本视图隐藏的记录 ID。节点关系图也支持隐藏，会保留隐藏节点的位置和关联线。字段筛选仅用于统计图和规划图。`semantic` 可限定关系语义。`compare` 可对照同一数据集中的另一张图。节点关系图不参与对照。
- `aggregate` 可选 `sum`、`mean`、`count`、`min`、`max`。在支持聚合的视图中默认求和。
- 18 种视图共用七套主题。内置主题有 `sky`（晴空）、`ocean`（碧湖）、`forest`（林间）、`warm`（暖阳）、`miami-day`（迈阿密 · 白天）、`miami-night`（迈阿密 · 黑夜）、`pets`（猫狗小窝）。未配置时使用碧湖。顶栏、节点关系图、统计图、排期图和并排对照视图都按所属数据集解析主题。通过“主题”选择或导入一次即可应用到该数据集的全部视图，保留单独指定的对象颜色。
- 从 alpha.69 开始，`datasetThemes` 优先。旧文档升级时按视图存储顺序选取同一数据集首个显式 `theme` 或 `palette`，将其写到数据集主题映射，并移除旧视图级主题设置。对于 alpha.64 及更早的节点关系图，先将原本表示晴空的 `ocean` 还原为 `sky`。普通读写旧文件时保留原字段。
- `colors` 以本数据集的记录 ID 映射到 `#rrggbb` 颜色，`lineKinds` 以显式关系 ID 映射到 `bezier`、`orthogonal` 或 `straight`。两者均为当前视图的可选配置。节点关系图的线型继续写入 `layout.lines`。删除对象时同步清理无效引用。
- `themeSlots` 仅用于 `nodeGraph`，以本数据集记录 ID 映射到主题色数组下标 0–7。固定色 `colors[id]` 优先，其次为显式 `themeSlots[id]`，其余节点按[分支规则](file-interface.md#agent-创建思维导图)自动配色或使用主题默认样式。显式编号 0 有效。自动分配不回写。复制记录时保留两项设置，隐藏不清除，删除记录同步移除。切换主题保留两项设置，恢复整张视图的主题配色只清除此视图的固定色。
- 折线视图的可选 `lineEdges` 数组为每条比较线或带笔记的原有线段保存 `id`、`kind`、`source`、`target`、`direction` 和 `label`。每端使用构成该点的完整来源行 ID 数组。相同类型下，同一对端点只保存一条。笔记为不超过 1024 个 Unicode 码点的多行纯文本。
- `kind: "segment"` 对应同系列相邻点，方向固定为 `undirected`。清空笔记会移除该条配置。 `kind: "comparison"` 对应同列不同系列，允许 `directed` 或 `undirected`，空笔记仍保留连线。隐藏、筛选或重新分组后，只有仍符合端点条件的笔记才显示。删除来源行会清理引用。这些视图标注不参与其他视图的关系计算。
- 需要在统计或规划视图中拖动修改数据时显式开启 `editable: true`。可编辑性还取决于来源字段和 `editPolicy`。`readonly` 禁用反向修改，`direct` 调整可唯一定位的值，差额图的 `positive` 和 `negative` 分别限定修改正项或负项。扇形图与堆叠图的 `adjacent` 和 `proportional` 支持在条件满足时保持总量，分别由相邻项或其余项按比例分摊。无法确定唯一来源的聚合值可查看明细。
- 甘特图的 `schedule` 可选 `manual`、`check`、`auto`。自动排程会处理该数据集中的全部任务，包括当前隐藏的任务，并可更改源记录中的开始日期。排程处理前置依赖与同一资源的占用冲突，不保证全局最短工期。

## 节点关系图的卡片与端口

`nodeGraph` 需要在数据集中声明 `title`、`card`、`notes` 三个文本字段。每条记录的标题必须包含非空白文字。标题、正文、笔记分别最多 1024、1024、32768 个 Unicode 码点。关系说明 `label` 最多 1024 个码点。长度计算前将 CRLF 与 CR 统一为 LF。

可选 `layout` 同时包含两个字典 `cards` 和 `lines`。每个视图独立保存布局。字典中只写本数据集已存在的对象，缺少布局的记录使用候选位置，缺少线型的关系默认使用贝塞尔曲线。

| 位置 | 允许值 |
|---|---|
| `cards[记录ID]` | 有限数值 `x`、`y`，样式名数组 `classes`，形状 `shape` 为 `round-rect`、`rect`、`diamond`、`parallelogram` 或 `circle` |
| `cards[记录ID].size` | 仅节点关系图可选。宽 `width` 取 128–4096，高 `height` 取 80–4096，使用未缩放的图坐标，支持小数。可选 `ratio` 为 `4:3`、`16:9`、`1:1`、`3:4`、`9:16`，宽高必须与之相符。可选 `locked: true` 禁止手动缩放。省略整个 `size` 时自动适应内容 |
| `lines[关系ID]` | `kind` 为 `bezier`、`orthogonal` 或 `straight`。可选 `start`、`end` 均由两个 0 至 1 的局部坐标组成。固定时写 `fixedStart: true` 或 `fixedEnd: true` 并提供对应坐标，自动端点省略固定标记 |
| `layout.mode` | `free` 表示自由布局，也是省略时的默认值。`grid` 表示网格布局，`network` 表示力导向布局，`hierarchy` 表示按直属关系分层。重新打开时沿用保存的位置 |
| `layout.zoom`、`layout.defaultDirection` | 可选缩放值大于 0 且不超过 4。节点图首次打开时以保存值为上限，必要时缩小并居中以避开工具栏。自动适屏不改写保存值，手动缩放后保存新比例。默认方向可选 `directed` 或 `undirected` |

切换视图时，手动位置保留在节点关系图中。统计图的像素位置、聚合图形、生成路径和撤销栈无需写入文件。关系反向时，固定端口随对应端点交换。

五种形状的尺寸均指收起后的外接矩形。展开阅读沿用临时浮窗。重新排版、隐藏和切换主题保留手动宽高，复制节点继承宽高、比例和锁定状态。

旧版 `mindmap/3` 运行包严格检查卡片键。为保持旧文件可读，写回绑定旧运行包的文件时，编码器将手动尺寸放在视图的 `nodeSizes` 字典中。新版解析后统一还原为卡片的 `size`，CLI 调用方只操作 `size`。经典 `mindmap/1` 和 `mindmap/2` 使用节点的 `data-width`、`data-height`、可选 `data-ratio` 和 `data-size-locked="true"`。旧编辑器不会显示和维护手动尺寸，需要用新版编辑器或升级副本。

## 读写接口与旧图迁移

| 接口 | 行为 |
|---|---|
| `isDocumentSource(source)` | 识别 HTML 中的 v3 标记，只用于选择解析器 |
| `validateDocument(doc)` | 检查内存结构、数据类型、约束、引用和计算依赖。错误时抛出异常 |
| `parseDocument(source)`、`serializeDocument(doc)` | 读取或生成完整 v3 HTML，检查结构和运行资源版本。出错时抛出异常，调用方应保留原文档 |
| [引擎](../../app/src/document-engine.ts)的 `transact(doc, action)` | 在副本中执行修改、校验和排程，成功后返回新文档。用 `applyRows` 写原始字段，用 `materialize` 读计算结果，用 `viewData` 获取视图可见记录和关系 |
| `fromGraph(graph)`、`toGraph(doc, viewId, legacy)` | 在旧图和节点关系图间转换。前者沿用原资源引用。后者默认取活动节点关系图，生成 v2 图，`legacy=true` 用于恢复 v1。单个节点关系图无法带回其他视图、额外字段或计算规则 |
| `syncNodeGraph(doc, viewId, graph, copies?)` | 在事务草稿中合并节点关系图编辑。可传入从副本 ID 到原 ID 的 Map，保留复制记录的扩展字段与关系属性 |

静态格式校验不会运行所有布局算法，也不检查文件在浏览器中的实际表现。渲染前还需满足具体视图的数据要求。例如有效的普通关系图仍可能包含任务排程不允许的依赖回路。查看完整组合示例可参考 [review-data.ts](../../app/scripts/review-data.ts)。

alpha.54 将节点关系图的 `kind` 统一为 `nodeGraph`。旧文件中的 `kind: "free"` 由解析器适配，旧运行包保存时继续使用原标识。升级副本时更新原有默认名称，保留自定义标题、视图 ID、已有坐标及连线方向。`id` 仅用于引用，不能用来判断图表类型或排版方式。

旧版普通保存维持原格式。v1 的边按有向解释，v2 每条边显式保存方向。需要在旧图上使用多视图时，运行[升级副本命令](../../app/scripts/upgrade-copy.ts)。

```sh
npm run upgrade:copy -- --v3 "原图.html" "多视图副本.html"
```

该命令接受无解析诊断的 v1 或 v2 文件，也能为 alpha.49 至 alpha.55 的 v3 文件生成新版副本，拒绝覆盖已有目标。副本引用本仓库构建的新版资源。跨目录生成时，若原图没有素材基址，则沿用原图所在目录作为基址。省略 `--v3` 时维持原来的 v1 到 v2 升级流程。只改 HTML 的版本标记会造成结构与解析器不匹配。

## 打开与保存

- 交付可编辑文件时使用 [mindmap-open](../../skills/mindmap-open/SKILL.md) 打开绑定标签页，保留会话服务。手动审查用 `npm run prepare:verification` 生成独立副本，避免下次构建刷新 `dist/html/maps` 中的模板。
- 文件直接打开且未恢复绑定时按临时图处理。支持原生文件选择器时首次保存选择目标，Firefox 使用“下载保存”。正常绑定时点击保存或按 Ctrl+S 写回当前文件。会话凭据不可写入文档或复制给其他人。
- 若打开请求带绑定信息但服务不可达，页面持续提示未连接。重试时核对原始内容或版本。草稿和撤销历史保留在当前页，文件冲突时禁止自动写回。只有用户明确点击“保存副本…”或“下载副本”才会另存草稿。详见[断线验证](../../verification/file-binding/README.md)。
- [绑定服务](../../app/scripts/bind-file.ts)只替换指定文件。写回内容须保持原格式及运行资源引用，并与序列化器的规范输出一致。格式或引用不符会拒写，磁盘内容已变化时也会拒绝覆盖。外部修改或保存后的刷新会清空撤销历史。
