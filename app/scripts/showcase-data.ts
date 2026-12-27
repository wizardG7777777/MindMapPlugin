import {
  DOCUMENT_FORMAT,
  viewKinds,
  type DocumentModel,
  type Cell,
  type ChartView,
  type Dataset,
  type Field,
  type ViewKind,
} from '../src/document.ts';
import { RELEASE } from '../src/model.ts';
import { transact } from '../src/document-engine.ts';
import { isoDay, dayNumber } from '../src/planning-schedule.ts';

// Titles and prompts are navigation metadata. Only MindMap interprets the data or draws a chart.
export const descriptions: Record<string, [string, string, string]> = {
  'mind-map': ['思维导图', '现代网页', '用思维导图展示现代网页的结构和组成。'],
  models: ['气泡图', '开源大模型', '对比八款开源模型的输出单价和推理表现，用气泡面积表示总参数量。'],
  renovation: ['甘特图', '新房装修', '帮我给客户排一份新房装修周计划，从量房到客户验收。'],
  languages: ['桑基图', '第二语言意向', '把模拟问卷画成桑基图，左侧是母语，右侧是受访者想学的第二语言。'],
  budget: ['扇形图', '露营预算', '周末去露营，帮我画出每项开销占预算的比例。'],
  radar: ['雷达图', '球队能力', '比较红蓝两支球队在六个维度的表现。'],
  traffic: ['柱状图', '每周客流', '用柱状图看看这周哪天咖啡店最忙。'],
  stores: ['分组柱状图', '门店对比', '对比湖畔店和山景店四个季度的订单量。'],
  acquisition: ['堆叠柱状图', '获客渠道', '画一下每月新增用户中自然流量和广告各占多少。'],
  cashflow: ['差额图', '收支变化', '用差额柱状图对比每个月的收入和支出，看看结余。'],
  visits: ['折线图', '访问趋势', '画出两个站点最近七天的日访问量。'],
  training: ['散点图', '训练时长', '用散点图比较训练时间和测试成绩。'],
  waiting: ['直方图', '等待时间', '把顾客等待时间按每五分钟分组，看看分布。'],
  delivery: ['箱线图', '配送时长', '对比三个片区的配送时长和波动范围。'],
  players: ['热力图', '活跃时段', '按星期和时间段画出玩家上线人数的热力图。'],
  studio: ['组织架构图', '工作室', '把工作室的团队和各小组画成一张组织架构图。'],
  board: ['看板', '迭代任务', '按待办、进行中和已完成，整理这次迭代的任务。'],
  disk: ['树状矩形图', '磁盘空间', '按文件类型的占用空间画一张树状矩形图。'],
  network: ['关系网络', '语言学习方向', '用关系网络看同一份模拟问卷中各语种之间的学习意向。'],
};
const field = (
  id: string,
  name: string,
  type: Field['type'] = 'text',
  extra: Partial<Field> = {}
): Field => ({ id, name, type, ...extra });
const amount = (id: string, name: string, unit?: string, extra: Partial<Field> = {}) =>
  field(id, name, 'number', { min: 0, ...(unit ? { unit } : {}), ...extra });
const label = field('label', '名称'),
  value = amount('value', '数值'),
  series = field('series', '系列');
const numeric = { label: 'label', x: 'label', y: 'value' };
const seriesAxes = { ...numeric, series: 'series' };
const days = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function showcaseDocument(): DocumentModel {
  const doc: DocumentModel = {
    format: DOCUMENT_FORMAT,
    title: 'MindMap · 可编辑示例',
    lang: 'zh-CN',
    classes: ['map', 'default'],
    resources: { css: ['runtime/' + RELEASE + '/app.css'], scripts: ['runtime/' + RELEASE + '/app.js'] },
    active: 'mind-map',
    datasets: [],
    relations: [],
    views: [],
  };
  function data(id: string, fields: Field[], values: Cell[][]): Dataset {
    const rows = values.map((cells, i) => {
      if (cells.length !== fields.length) throw Error(id + ' 数据列数不一致');
      return {
        id: id + '-' + (i + 1),
        values: Object.fromEntries(fields.map((f, j) => [f.id, cells[j]])),
      };
    });
    const set = { id, name: descriptions[id][1], fields, rows };
    doc.datasets.push(set);
    return set;
  }
  function view(
    id: string,
    kind: ViewKind,
    encoding: ChartView['encoding'],
    extra: Partial<ChartView> = {}
  ) {
    doc.views.push({
      id,
      kind,
      encoding,
      dataset: id,
      name: descriptions[id][0],
      editable: true,
      ...extra,
    });
  }
  function relation(set: Dataset, from: number, to: number, semantic: string) {
    doc.relations.push({
      id: 'link-' + set.id + '-' + from + '-' + to,
      dataset: set.id,
      source: set.rows[from].id,
      target: set.rows[to].id,
      direction: 'directed',
      semantic,
      label: '',
    });
  }
  const web = data(
    'mind-map',
    [field('title', '标题', 'text', { required: true }), field('card', '正文'), field('notes', '笔记')],
    [
      ['现代网页', '结构 · 样式 · 交互 · 通信', '打开任意卡片，修改这张导图。'],
      ['HTML · 内容结构', '页眉与导航、正文与页脚', '用语义元素标明文档的结构和内容层级。'],
      ['CSS · 视觉样式', '排版、色彩和响应式布局', '用媒体查询和容器查询适配不同宽度。'],
      ['JavaScript · 用户交互', '事件、状态与表单校验', '让按钮、输入框和数据视图响应操作。'],
      ['HTTP · 数据通信', '接口请求、响应与缓存', '浏览器与服务器通过请求和响应交换数据。'],
    ]
  );
  const positions = [
    [0, 0],
    [-335, -124],
    [-335, 124],
    [335, -124],
    [335, 124],
  ];
  for (let i = 1; i < web.rows.length; i++) relation(web, 0, i, 'parent');
  view(
    web.id,
    'nodeGraph',
    { label: 'title' },
    {
      layout: {
        mode: 'free',
        cards: Object.fromEntries(
          web.rows.map(({ id }, i) => [
            id,
            {
              x: positions[i][0],
              y: positions[i][1],
              shape: 'round-rect',
              classes: ['basic'],
            },
          ])
        ),
        lines: {},
      },
    }
  );

  // GPQA Diamond, total parameters in billions. Prices exclude input and use
  // the first output tier. V4 uses the original preview versions, not later releases.
  const models = data(
    'models',
    [
      field('label', '模型'),
      amount('cost', '每百万输出 Token 成本', '元', { min: 0.01, step: 0.01 }),
      amount('score', 'GPQA Diamond 正确率', '%', { max: 100, step: 0.1 }),
      amount('params', '总参数量', 'B', { step: 1 }),
    ],
    [
      ['Qwen3.5-35B-A3B', 3.2, 84.2, 35],
      ['DeepSeek-V4-Flash-Preview', 2, 88.1, 284],
      ['Qwen3.5-27B', 4.8, 85.5, 27],
      ['Qwen3.5-122B-A10B', 6.4, 86.6, 122],
      ['Qwen3.5-397B-A17B', 7.2, 88.4, 397],
      ['DeepSeek-V4-Pro-Preview', 6, 90.1, 1600],
      ['GLM-5', 18, 86, 744],
      ['Kimi-K3', 100, 93.5, 2800],
    ]
  );
  view(
    models.id,
    'bubble',
    { label: 'label', x: 'cost', y: 'score', size: 'params' },
    { xScale: 'log', bubbleLabels: 'adaptive' }
  );

  const stages: [string, number, number][] = [
    ['量房与定稿', 1, 2],
    ['现场拆改', 3, 3],
    ['水电改造', 4, 5],
    ['防水与铺贴', 6, 7],
    ['木作与吊顶', 7, 8],
    ['墙面涂装', 9, 10],
    ['厨卫安装', 11, 11],
    ['保洁与自检', 11, 11],
    ['客户验收', 12, 12],
  ];
  const schedule = data(
    'renovation',
    [
      field('label', '工序'),
      field('start', '开始日期', 'date', { required: true }),
      field('duration', '工期', 'duration', { unit: '天', min: 1, step: 1, required: true }),
    ],
    stages.map(([task, start, end]) => [
      task,
      isoDay(dayNumber('2026-08-03') + 7 * (start - 1)),
      (end - start + 1) * 7,
    ])
  );
  for (const [a, b] of [
    [0, 1],
    [1, 2],
    [2, 3],
    [2, 4],
    [3, 5],
    [4, 5],
    [5, 6],
    [6, 8],
    [7, 8],
  ])
    relation(schedule, a, b, 'dependency');
  view(
    schedule.id,
    'gantt',
    { label: 'label', start: 'start', duration: 'duration' },
    { schedule: 'manual', semantic: 'dependency', timeUnit: 'week' }
  );

  const languages = ['中文', '日语', '法语', '英语'],
    targets = ['英语', '日语', '中文', '西班牙语'];
  const counts = [
    [26, 12, 0, 8],
    [14, 0, 8, 2],
    [10, 2, 3, 3],
    [0, 10, 14, 8],
  ];
  const survey = data(
    'languages',
    [
      field('source', '受访者母语'),
      field('target', '想学的第二语言'),
      amount('count', '人数', '人', { step: 1 }),
    ],
    counts.flatMap((row, i) => row.flatMap((n, j) => (n ? [[languages[i], targets[j], n]] : [])))
  );
  survey.name = '第二语言意向 · 模拟问卷';
  const flow = { source: 'source', target: 'target', value: 'count' };
  view(survey.id, 'sankey', flow);
  data(
    'budget',
    [label, amount('value', '预算', '元')],
    [
      ['装备', 400],
      ['餐饮', 300],
      ['交通', 200],
      ['营地', 100],
    ]
  );
  view('budget', 'pie', { ...numeric, value: 'value' }, { editPolicy: 'adjacent' });
  const metrics = ['进攻', '组织', '速度', '体能', '防守', '配合'].map((name, i) =>
    amount('m' + i, name, '分', { max: 100 })
  );
  data(
    'radar',
    [label, ...metrics],
    [
      ['红队', 95, 49, 82, 60, 94, 52],
      ['蓝队', 52, 92, 57, 98, 59, 76],
    ]
  );
  view('radar', 'radar', { label: 'label' }, { metrics: metrics.map((m) => m.id) });
  data(
    'traffic',
    [label, amount('value', '客流', '人', { step: 1 })],
    days.map((day, i) => [day, [70, 124, 96, 150, 102, 166, 184][i]])
  );
  view('traffic', 'bar', numeric);
  function pairs(id: string, labels: string[], names: string[], pairs: number[][], unit: string) {
    data(
      id,
      [label, series, amount('value', unit)],
      pairs.flatMap((pair, i) => pair.map((n, j) => [labels[i], names[j], n]))
    );
  }
  pairs(
    'stores',
    ['一季度', '二季度', '三季度', '四季度'],
    ['湖畔店', '山景店'],
    [
      [350, 460],
      [620, 320],
      [480, 640],
      [750, 550],
    ],
    '订单量'
  );
  view('stores', 'bar', seriesAxes);
  const months = ['一月', '二月', '三月', '四月', '五月'];
  pairs(
    'acquisition',
    months,
    ['自然', '广告'],
    [
      [230, 310],
      [405, 210],
      [312, 429],
      [488, 369],
      [332, 402],
    ],
    '新增用户'
  );
  view('acquisition', 'stacked', seriesAxes);
  pairs(
    'cashflow',
    months,
    ['收入', '支出'],
    [
      [8300, 4000],
      [6200, 7200],
      [7600, 6900],
      [9300, 8100],
      [8200, 8800],
    ],
    '金额'
  );
  view('cashflow', 'balance', seriesAxes, { positive: '收入', negative: '支出', editPolicy: 'positive' });
  pairs(
    'visits',
    days,
    ['站点 A', '站点 B'],
    [
      [350, 460],
      [620, 320],
      [480, 640],
      [750, 550],
      [510, 600],
      [830, 480],
      [920, 700],
    ],
    '访问量'
  );
  view('visits', 'line', seriesAxes);
  data(
    'training',
    [label, amount('x', '训练时长', '小时'), amount('y', '测试成绩', '分', { max: 100 })],
    Array.from({ length: 16 }, (_, i) => [
      '学员' + (i + 1),
      i + 1,
      51 + i * 2 + Math.round(Math.sin(i * 2) * 8),
    ])
  );
  view('training', 'scatter', { label: 'label', x: 'x', y: 'y' });
  data(
    'waiting',
    [amount('minutes', '等候时长', '分钟')],
    [
      0, 2, 3, 5, 6, 7, 8, 8, 9, 10, 10, 11, 11, 12, 12, 13, 14, 14, 15, 16, 16, 17, 19, 20, 22, 23, 26,
      30,
    ].map((n) => [n])
  );
  view('waiting', 'histogram', { x: 'minutes' }, { bins: 6 });
  data(
    'delivery',
    [label, amount('value', '配送时长', '分钟')],
    [
      [11, 17, 21, 29, 31, 36, 42],
      [13, 21, 28, 33, 42, 49, 57],
      [5, 11, 13, 16, 19, 25, 36],
    ].flatMap((samples, i) => samples.map((n) => [['东区', '西区', '北区'][i], n]))
  );
  view('delivery', 'box', numeric);
  data(
    'players',
    [field('day', '星期'), field('hour', '时段'), amount('value', '在线人数', '人', { step: 1 })],
    days.flatMap((d, i) =>
      [7, 10, 13, 16, 19, 22].map((hour, j) => [
        d,
        hour + '时',
        Math.round(180 + 17 * j * j + 76 * Math.sin(i * 4 + j * 9) + (i > 4 ? 105 : 0)),
      ])
    )
  );
  view('players', 'heatmap', { x: 'day', y: 'hour', value: 'value' });
  const team = data(
    'studio',
    [label, amount('value', '人数', '人', { step: 1 })],
    [
      ['工作室', 52],
      ['研发', 24],
      ['美术', 17],
      ['运营', 11],
      ['前端', 10],
      ['后端', 14],
      ['原画', 8],
      ['建模', 9],
      ['社群', 6],
      ['活动', 5],
    ]
  );
  for (let i = 1; i < team.rows.length; i++)
    relation(team, i < 4 ? 0 : 1 + Math.floor((i - 4) / 2), i, 'parent');
  view('studio', 'hierarchy', { label: 'label', value: 'value' }, { semantic: 'parent' });
  const status = ['待办', '进行中', '已完成'];
  data(
    'board',
    [label, field('status', '进展', 'category', { options: status })],
    [
      ['设计关卡', '编写文案'],
      ['角色动画', '关卡测试', '修复问题'],
      ['登录界面', '场景搭建'],
    ].flatMap((tasks, i) => tasks.map((t) => [t, status[i]]))
  );
  view('board', 'kanban', { label: 'label', status: 'status' });
  data(
    'disk',
    [label, amount('value', '占用空间', 'GB')],
    [
      ['视频', 400],
      ['照片', 250],
      ['游戏', 150],
      ['文档', 100],
      ['其他', 100],
    ]
  );
  view('disk', 'treemap', { label: 'label', value: 'value' });
  view('network', 'network', flow, { dataset: survey.id });
  if (
    viewKinds.some((kind) => !doc.views.some((v) => v.kind === kind)) ||
    doc.views.some((v) => !v.editable)
  )
    throw Error('缺少可编辑的视图');
  return transact(doc, () => {});
}
