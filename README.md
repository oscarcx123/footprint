# 旅行足迹

用 Leaflet + OSM 在 GitHub Pages 上展示旅行足迹

## 灵感来源

前阵子刷到了例如中国制霸（省级行政区），日本経県値（都道府県）等记录足迹的地图。但两者都是基于各国的一级行政区，个人总感觉颗粒度不够细。中国地级市的制霸地图其实已经有成熟的产品，主流几个地图app都提供地级市甚至街道层级的足迹功能。相比之下，基于日本二级行政区（市区町村）的足迹地图几乎不存在。更不用说同时支持多个国家地区的足迹地图。

## 使用说明

使用 Node 24 执行 npm run build，再用静态服务器托管 dist（例如 npm start）。双击 launcher.bat 展示，editor.bat 编辑。两者只需 Node.js 和 npm，无需安装依赖。地图依赖在线 Leaflet、TopoJSON 和 OpenStreetMap。

npm run editor 启动本地编辑器，访问 http://127.0.0.1:3000/editor.html 。编辑时始终显示市区町村。展示时第 7 级以下自动按都道府县汇总。多个日期用英文逗号分隔，清空日期和备注后保存即删除。保存保留最近三份备份。仅在一个窗口编辑。

展示和编辑共用 src/main.js。展示页按年份筛选日期，备注属于整条记录，无日期记录只在全部年份显示。手机点击查看详情。内置中国和日本边界，更新清单或边界后请重新构建。日本索引由构建生成。

本仓库只放示例。MAP_VISITS 和 MAP_DIST 可指定外部数据文件和输出目录的绝对路径。仅发布干净构建的 dist，静态站点的完整数据和备注可下载。编辑页和保存服务不随站点发布。


构建后运行 node test.cjs 验证两种模式。

## 新增国家/地区

把边界文件放入 `geojson/`，在 `geojson/manifest.json` 的数组末尾追加一个对象（前一项后加逗号）。以下为虚构的单层区域示例，仓库不附带该地图。

```json
{
  "id": "zz",
  "name": "示例国",
  "file": "example.geojson",
  "unit": "示范区",
  "idField": "district_id",
  "nameField": "district_name"
}
```

* 必填项为 `id`、`name` 和 `file`。国家/地区 ID 必须唯一，仅用英文字母、数字、下划线或短横线。保留 `all`、`pref`、`cn` 和 `jp` 的现有用途。文件路径相对于 `geojson/`，可使用子目录。可选的 `unit` 默认显示为「行政区」。
* 使用经纬度坐标（WGS 84），每个行政区提供一个 Polygon 或 MultiPolygon。支持 GeoJSON FeatureCollection、单个 Feature 和 TopoJSON。TopoJSON 默认读取第一个对象，多个对象时可用 `"object": "districts"` 指定对象名。
* `idField` 和 `nameField` 可指定 properties 中的编号和名称字段。示例中，编号为 `"007"` 的区域以 `zz:007` 保存。编号须在本国唯一且稳定，有前导零时使用字符串。已记录足迹后不要随意更改国家 ID 或区域编号。
* 省略字段配置时，编号依次读取 code、id、ID、CODE、CITYCODE、adcode、GID_1、Feature.id，最后使用名称。名称依次读取 fullname、name、NAME、NAME_1、NAME_EN、Name、label，缺少名称时显示编号。同名区域请指定唯一编号。原有中日记录仍使用原编号，无需转换。
* 重新运行 `npm run editor`，选择新增地区并点击区域保存。重新运行 `npm start` 预览，选择【全部】或单个地区时地图自动调整范围。新增地区按单层统计，只有日本按缩放级别切换两层。

## 参考规则

这里附上「経県値」的评分标准。说到底这只是参考值，自己想怎么记录就怎么记录。本人的标准是不计算「访问」以下的地区。日本的「道の駅」比较特殊，是本地自治体运营的公路驿站，本质是村镇延伸，对于微小自治体来说就是唯一像样的商业点，因此也算作「访问」。

| 分类 | 分值 | 简要说明                         |
|------|------|----------------------------------|
| 居住 | 5    | 实际居住过（3个月以上长期停留）  |
| 宿泊 | 4    | 住过一晚以上（不含夜晚路过）     |
| 访问 | 3    | 实地走过，但没住宿               |
| 接地 | 2    | 下车停留（换乘、高速服务区休息） |
| 通过 | 1    | 仅路过（不含飞机）               |
| 未踏 | 0    | 从未到达（连路过都没有）         |

## 数据格式示例

```json
{
  "13101": {
    "name": "東京23区",
    "dates": ["2010-01", "2011-05"],
    "note": "看演唱会"
  },
  "310101": {
    "name": "上海市",
    "dates": ["2012-03"],
    "note": "东方明珠"
  }
}
```

说明：
* `name`：仅用于可读性（显示在编辑器与 tooltip）并不会覆盖 GeoJSON 的官方名称
* `dates`：数组，记录多次访问；年份筛选会匹配 `YYYY` 前缀
* `note`：支持换行（`\n`），会在 tooltip 中换行显示

## 注意事项

GeoJSON / TopoJSON 数据来源：
* [topojson/s0010/designated_city](https://github.com/smartnews-smri/japan-topography/blob/main/data/municipality/topojson/s0010/N03-21_210101_designated_city.json)
* [GEOJSON 中国地图数据集 V1.6.3](https://geojson.cn/data/atlas/china)

仓库中包含对 [Japan Topography TopoJSON](https://github.com/smartnews-smri/japan-topography) 的定制修改：
* 把东京23区合并为一个整体（mapshaper -dissolve）
* 移除特定争议岛屿的数据
* 移除四个所属未定地
* 都道府県（mapshaper simplify = 20%）
* 市区町村（mapshaper simplify = 70%）

仓库中包含对 [GEOJSON 中国地图数据集 V1.6.3](https://geojson.cn/data/atlas/china) 的定制修改：
* 把直辖市和港澳地区分别从区级精度合并为市级（mapshaper -dissolve）
* 地级市（mapshaper simplify = 20%）

未经 mapshaper simplify 处理的 TopoJSON 文件存放在 topojson_source 文件夹下，如有需要可自取。

**这些修改仅用于优化加载性能，并提升足迹记录与可视化的便利性。本仓库不保证数据的完整性、精度或与上游项目的同步更新情况，也不对地图的正确性或现实适用性作出保证。**

**在公共展示、法律、行政、政策分析或其他敏感场景中使用前，请自行评估、核验并根据需要进行调整。**

## 更新记录

### 2026.12.20 V1.5.0

* 通过 geojson/manifest.json 扩展国家/地区
    * 新增单层地区可直接筛选、统计和编辑
    * 同名或同编号的跨国记录互不影响
* UI改进：已走过的数量与总数
* UI改进：Tooltip 日期与备注之间增加分割线
* 放大到第 13 级后仅保留红蓝边界
    * 方便查看车站和道路
    * 鼠标悬停时边界加粗
* 展示页和本地编辑器共用地图脚本
    * 统一使用 Node.js 和 npm 启动

注：由 Astra 6.3 Medium 接手开发并重构优化

### 2026.08.09 V1.4.0

* 左上角控制面板的图例中新增【已走过】与【待探索】的具体数量统计，例如：已走过 (50) 待探索 (300)
* 数量会跟随【年份】与【国家/地区】筛选条件动态更新：
    * 切换年份或国家/地区后，立即重新计算并刷新数量
* 日本的统计自动跟随当前缩放层级：
    * 缩小查看（zoom < 7，展示都道府県）时，按都道府県数量统计
    * 放大查看（zoom >= 7，展示市区町村）时，按市区町村数量统计
* 仅作用于展示页（main.js），不影响本地编辑器

### 2026.02.23 V1.3.0

* 优化加载速度（Promise.all 并行加载）
* 优化 TopoJSON 体积（mapshaper simplify）
* 折叠四个或以上的 Visited 
    * Visited: 2006-10, 2007-01, 2007-06, 2016-08
    * 会显示成 Visited: 2006-10, (2 more), 2016-08
* 修复 Chrome 在打开控制台时，快速移动鼠标在地图上划过多个区域，它们会显示蓝色和tooltip，且鼠标移走后不会消失的问题
    * Chrome 不开启控制台时没有问题
    * Firefox 无论是否开启控制台都没有问题

### 2026.02.06 V1.2.1

优化左上角控制面板的显示效果

### 2026.01.12 V1.2.0

* 优化地图打开时的默认视角，减少加载完成后的画面跳动
* 日本地区在不同缩放等级下自动切换显示层级：
    * 放大查看时以市区町村为单位展示足迹
    * 缩小查看时（zoom < 7）以都道府县为单位展示整体访问情况
* 修复部分交互与界面细节问题

### 2026.01.11 V1.1.0

* 支持中国的足迹记录
* 替换日本 GeoJSON 为 TopoJSON 版本，大幅减少体积
* 缩短地图右下角 Attribution 横幅

### 2026.01.10 V1.0.0

在 Copilot 的加持下，只用半天时间就从 0 完成开发、调试并上线

### Chrome 回归测试

安装 Chrome 后，在公版根目录使用 PowerShell 运行以下命令。测试使用真实边界和模拟访问记录，拦截外部底图请求。

```powershell
npm install --prefix .cache/browser playwright-core leaflet@1.9.4 topojson-client@3.1.0
$env:NODE_PATH="$PWD\.cache\browser\node_modules"
node build.js
node browser-test.cjs
```
展示和编辑地图放大到第 13 级起仅显示红蓝边界，悬停时边界加粗。区域内部仍可点击。缩回第 12 级及以下恢复填色。
