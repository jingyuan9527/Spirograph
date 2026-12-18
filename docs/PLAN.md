# 网页版万花尺（Spirograph）实施方案

> 依据 grill 结论整理（含“预设为主、AI 只走 MCP”的方向修正）。实现阶段以本文为准；变更先改文档再改代码。

## 1. 目标与范围

做一个前后端同源、可单容器部署的网页版万花尺：

- 2D Canvas 绘制标准繁花曲线，支持内切（hypotrochoid）/ 外切（epitrochoid）。
- **预设为主**：60 条精选齿轮预设，6 组分类，覆盖常见花形、星形、几何与疏密风格。
- 齿轮插件化：统一 JSON schema，预设/我的齿轮同构；支持导入、导出、分享。
- **AI 为辅**：应用内不接 LLM、不做 AI 输入框。外部 AI 通过独立 MCP 端点 `/mcp` 调用工具，生成/校验/预览齿轮，再用分享链接回到应用。
- 画布交互：实时预览、真实齿形齿轮动画、播放/暂停/调速、笔孔调节、颜色/线宽、清空、导出 PNG/SVG。
- 节奏视频：逐帧离线合成 9:16 短视频，支持定时长/BPM/动效、合成节拍音轨，优先 MP4（H.264+AAC），回退 WebM（VP9+Opus）。
- 本地持久化：用户齿轮与设置存 localStorage，刷新不丢。
- 技术栈：Vue 3 + TypeScript + Vite + Tailwind CSS v4 + Pinia；后端 Go 1.23 标准库 + 官方 MCP Go SDK；单 Docker 镜像。

明确不做：多齿轮同屏、图层/渐变/填充、3D、账号体系、后端数据库、应用内 LLM 代理、i18n 框架。

## 2. 关键决策速查

| 项 | 决策 |
|---|---|
| 预设 | 60 条 JSON，6 组×10：经典玫瑰 / 星形尖角 / 雪花花边 / 几何对称 / 繁密细线 / 简约大孔；内切为主、外切约 1/3 |
| 预设来源 | `shared/gears/*.json` 单一数据源，前端与 Go 共用；改/加预设只动 JSON |
| AI | 应用内无 AI 入口；`/mcp`（Streamable HTTP）供外部 AI 客户端调用 |
| MCP 工具 | get_schema / list_presets / validate_gear / build_gear / build_share_link / render_svg |
| 齿轮数值 | 只存整数齿数，半径 = 齿数 × 1（视图自动适配） |
| 齿轮视觉 | 固定齿环 + 滚动齿轮的真实简化齿形常显；导轨虚线可开关 |
| 内外切 | 内切 = 齿轮在齿环内侧滚动；外切 = 齿轮在基圆外侧滚动 |
| 笔孔 | 配置存孔组比例（相对滚动半径），UI 连续滑块 + 孔位 chips + 吸附 |
| 校验 | lobes 3–80、d 0.08–0.96、内切齿比差限制、签名去重、采样上限 8192 |
| 前端栈 | Vite + Vue 3.5 `<script setup>` + TS strict + Tailwind v4 + Pinia |
| 动画 | 参数变化自动重播；1x 总时长 6s，速度 0.25x–8x；闭合即停 |
| 布局 | 桌面三栏；移动端上画布（55svh）+ 下 Tab（预设/我的/参数） |
| 主题 | 深色默认 + 亮色可切，CSS 变量，选择存 localStorage |
| 持久化 | 纯 localStorage，后端无状态（仅静态托管 + health + MCP） |
| 分享 | `.json` 文件导入导出 + `#g=<base64url>` 链接；链接打开为预览态，手动保存 |
| 导出 | 完整曲线（非视口），SVG path / PNG 1x·2x·4x，背景透明/深色/纯白；另提供竖屏节奏视频离线导出 |
| 保存语义 | 调参只改工作副本，显式保存；切换齿轮有未保存改动时确认 |
| 部署 | 单 Dockerfile 三阶段，dist 嵌入 Go 二进制，distroless，端口 8080 |
| 测试 | Vitest + Go test + Playwright 冒烟（MCP 与分享链接） |
| 界面 | 中文单语，产品名“万花尺 / Spirograph” |

## 3. 数学与渲染

### 3.1 参数与公式

设 `R = baseTeeth`、`r = rollingTeeth`、`g = gcd(R, r)`、`d = holeRatio × r`。

- 内切（hypotrochoid），要求 `r < R`：
  ```
  x(t) = (R−r)cos t + d cos((R−r)/r · t)
  y(t) = (R−r)sin t − d sin((R−r)/r · t)
  ```
- 外切（epitrochoid）：
  ```
  x(t) = (R+r)cos t − d cos((R+r)/r · t)
  y(t) = (R+r)sin t − d sin((R+r)/r · t)
  ```

- 花瓣数：内切 `lobes = R/g`；外切 `lobes = (R+r)/g`。
- 闭合参数区间：`t ∈ [0, 2π × r/g]`。

### 3.2 齿轮运动（真实齿形动画）

- 内切：滚动轮中心 `C(t) = (R−r)(cos t, sin t)`，自转角 `φ(t) = −(R−r)/r · t`；笔孔位于轮体角 0，笔尖世界角 = φ。
- 外切：中心 `C(t) = (R+r)(cos t, sin t)`，自转 `φ(t) = (R+r)/r · t`；笔孔位于轮体角 π。
- 齿相位：滚动轮接触点与固定环齿槽对齐（内切初始 gap 在体角 0，外切 gap 在体角 π），视觉啮合。齿形梯形近似，齿数/模数真实，轨迹精确。
- 固定环：内切画内齿，外切画外齿；滚动轮画外齿；孔组以一排径向小点显示。

### 3.3 采样与缓存

- `N = clamp(lobes × 72, 1024, 8192)`，沿 `t ∈ [0, 2πr/g]` 均匀取点，首尾闭合。
- 参数稳定值：点数组 + `Path2D` 缓存；仅齿轮/模式/孔位/画布尺寸变化时重算。
- 分层画布：`gearLayer`（固定环+滚动轮，静态层）、`curveLayer`（轨迹，增量绘制）、`guideLayer`（节圆/笔孔连线，可开关）。
- 动画每帧只追加新段；`DPR = min(devicePixelRatio, 2)`；暂停时停止 rAF。
- 缩放/平移用变换矩阵（0.5x–4x），自动适配包围盒，留 10% 边距，“适配视图”复位。

## 4. 齿轮 Schema

```ts
type GearMode = 'inner' | 'outer';
type GearCategory = 'rose' | 'star' | 'snowflake' | 'geometry' | 'dense' | 'minimal';

interface GearConfig {
  schemaVersion: 1;
  id: string;                    // 预设：builtin-xxx；我的/AI：uuid
  name: string;                  // 中文短名
  mode: GearMode;
  baseTeeth: number;             // 整数 12–240
  rollingTeeth: number;          // 整数 4–240
  penHoles: number[];            // 1–6 个，相对滚动半径的比例，0.08–0.96
  defaults?: {
    holeIndex?: number;
    color?: string;              // #RRGGBB
    lineWidth?: number;          // 0.5–6
    speed?: number;              // 0.25–8
  };
  meta?: {
    description?: string;
    tags?: string[];
    category?: GearCategory;     // 预设必填；导入可空
    source?: 'builtin' | 'user' | 'ai';
    createdAt?: string;          // ISO 8601
  };
}
```

规则：

- 必填：`schemaVersion/id/name/mode/baseTeeth/rollingTeeth/penHoles`。
- 导入时忽略未知字段（向前兼容），缺失 `defaults/meta` 用默认值填充；`schemaVersion` 不支持则拒绝。
- 半径不落库，渲染时 `radius = teeth`，视图自动适配。
- 预设 JSON 位于 `shared/gears/*.json`：前端用 Vite alias 直接 import，Go 侧 `//go:embed` 读取；新增预设只需丢文件。
- 预设只读，可“复制为我的”；我的齿轮支持重命名、删除（二次确认）、复制、收藏置顶、搜索。
- MCP 生成的齿轮 `meta.source="ai"`，经分享链接导入后在“我的”列表内展示来源标记。

## 5. 参数校验（前端与 Go 共用口径）

硬性规则（任意一条不满足即非法）：

1. 齿数为整数且在范围内；内切必须 `r < R`；外切 `r ≥ 4`。
2. 花瓣数 `lobes` 必须在 `3–80`。
3. `penHoles` 数量 1–6，每项 `0.08 ≤ ratio ≤ 0.96`，与 `defaults.holeIndex` 匹配。
4. 内切近圆检测：`(R−r)/r > 30` 视为退化（弯曲不足）。
5. 去重签名 = `mode + (R/g):(r/g) + round(dRatio×100)`；与当前库任意齿轮同签名即判重复（相似容差 2%）。
6. 样式字段范围：颜色 `#RRGGBB`、线宽 0.5–6、速度 0.25–8。
7. 采样点数自动钳制到 8192，不作为非法条件。

触发时机：

- 手动调参：能画就画，面板显示黄色警告（过密/近圆/重复提示）；滑杆对数学非法组合（内切 r≥R）动态钳制。
- 文件导入 / 保存新齿轮 / 分享链接导入 / MCP 校验：完整校验，非法直接拦截并返回具体原因。
- 错误码统一：`E_SCHEMA`、`E_TEETH_RANGE`、`E_MODE_RATIO`、`E_LOBES_RANGE`、`E_HOLE_RANGE`、`E_NEAR_CIRCLE`、`E_DUPLICATE`、`E_STYLE_RANGE`。

校验用例固化为 `shared/validation-cases.json`，Vitest 与 Go test 同时读取，防止两端漂移；关键几何输出（lobes/bbox/采样校验和）放 `shared/render-cases.json`，同样双端验证。

## 6. 目录结构

```
Spirograph/
├─ AGENTS.md
├─ README.md
├─ docs/PLAN.md
├─ go.mod / go.sum
├─ assets.go                     # //go:embed all:web/dist + shared/gears
├─ cmd/server/main.go
├─ internal/
│  ├─ httpapi/                   # 路由、中间件、静态回退、health
│  ├─ mcp/                       # /mcp 端点、工具注册、工具实现
│  ├─ gear/                      # schema 类型、校验、派生几何、SVG 渲染
│  ├─ share/                     # 编解码 + 链接构造（与前端同格式）
│  └─ logging/                   # slog、requestId、脱敏
├─ shared/
│  ├─ gears/*.json               # 60 条预设（单一数据源）
│  ├─ validation-cases.json
│  └─ render-cases.json
├─ scripts/gen-presets.mjs       # 开发期批量生成/筛预设（可选维护工具）
├─ web/
│  ├─ package.json / vite.config.ts / tsconfig.json
│  ├─ index.html
│  ├─ src/
│  │  ├─ main.ts / App.vue
│  │  ├─ stores/                 # Pinia：gears / workbench / settings
│  │  ├─ lib/                    # spirograph、validate、schema、share、export
│  │  ├─ composables/            # usePlayback、useRenderer、useGearGeometry
│  │  ├─ components/             # 布局、侧栏、画布、参数面板、弹窗
│  │  └─ styles/                 # Tailwind 入口 + CSS 变量主题
│  └─ e2e/
├─ Dockerfile
├─ docker-compose.yml
└─ .env.example
```

- Vite dev 将 `/api` 与 `/mcp` 代理到 `http://localhost:8080`；生产同源托管。
- Vite alias `@shared` 指向 `../shared`，并配置 `server.fs.allow`。

## 7. 前端设计

### 7.1 布局

- 桌面（≥1024px）三栏：左 280px（xl 320px）齿轮栏 / 中画布自适应 / 右 340px（xl 360px）参数栏。
- 移动端：画布在上（含紧凑工具条），下半 40dvh 为两个 Tab：预设库（内含预设/我的切换）、参数。
- 顶部窄栏：品牌、主题切换、MCP 状态徽标（连接提示，不发起调用）。
- 面板共用同一套 CSS 变量与组件样式。

### 7.2 齿轮栏（预设为主）

- Tab：预设库（60 条分组）/ 我的齿轮（导入、分享保存、AI 生成）在同一面板内切换；移动端该面板与参数面板并列。
- 预设分 6 组折叠：经典玫瑰 / 星形尖角 / 雪花花边 / 几何对称 / 繁密细线 / 简约大孔；组内 10 条。
- 列表项：缩略轨迹预览（按花瓣数自适应采样 180–1400 点、单色描边）+ 名称 + 齿比标签 + 收藏。
- 搜索框跨组过滤；收藏在组内与「我的」列表前置；「我的」对 AI 来源显示标记。
- 导入 JSON、新建（从空白齿轮开始）。
- 移动端与桌面同逻辑。
- 导入 JSON、新建（从当前参数另存）。
- 移动端与桌面同逻辑。

### 7.3 参数面板

- 模式分段按钮：内切 / 外切。
- 基准齿数、滚动齿数：滑杆 + 数字输入（内切动态上限 `base−1`）。
- 笔孔：连续滑块（0.08–0.96，孔位吸附）+ 孔位 chips。
- 颜色：10 色预设 + 原生取色器；线宽 0.5–6。
- 导轨开关；保存 / 另存为 / 分享 / 导出。
- 未保存标记与切换确认；警告条显示校验问题。

### 7.4 画布工具条

播放/暂停、重播、进度百分比、速度（0.25x–8x）、清空；导轨开关在顶栏（虚线节圆）。
清空 = 停止并清轨迹、保留齿轮与参数、回到 t=0；按钮变“重播”。
Space 暂停/播放，R 重播，C 清空（输入框聚焦时忽略）。视图固定按模型范围对称适配，不提供缩放平移。

### 7.5 状态管理（Pinia）

- `useGearStore`：预设（来自 `@shared/gears`）、我的、CRUD、导入、签名检查、localStorage 同步。
- `useWorkbenchStore`：当前工作副本（mode/teeth/penHoles/defaults）、选中 id、dirty、分享预览、播放状态与重播/清空信号、localStorage 同步。
- `useSettingsStore`：主题、导轨开关、收藏、上次选中、记忆状态。
- `useUiStore`：Toast、确认框、命名输入框等全局浮层。
- 持久化键：`spiro:gears:v1`、`spiro:workbench:v1`、`spiro:settings:v1`；带 `schemaVersion` 迁移。

### 7.6 分享

- 导出单条齿轮 `.json`。
- 分享链接：`#g=<base64url(compact json)>`，约 300–400 字符，不经过服务器（MCP 的路由回 http://host:8080）。
- 打开链接：解码 + 校验 → 临时工作副本选中并重播，提示“来自分享”，提供“保存到我的齿轮”；不自动入库。
- 非法链接提示后忽略。

### 7.7 导出

- 面板：格式 PNG/SVG、背景（透明/主题深色/纯白）、PNG 倍数 1x/2x/4x。
- 完整曲线包围盒 + 2% 边距，不含齿轮/导轨。
- SVG：`<path d>` + `stroke-linecap/linejoin=round`，背景可选 `<rect>`。
- PNG：离屏 Canvas 按 1024 长边基准 × 倍数重绘，透明背景用 alpha。
- 文件名：`齿轮名.ext`，PNG 追加 `@1x/@2x/@4x`（同名校验后写入）。

### 7.8 节奏视频导出

- 输出规格：9:16 竖屏，30 fps；1080p（1080×1920）与 720p（720×1280）两档，时长 6/9/12 秒（另提供 3:4 的 1080×1440 / 720×960）。
- 平台安全区：右侧约 14.5% 为平台互动按钮留白，底部约 19.5% 为标题/音乐/按钮区留白；舞台、落版与节拍条均落在安全区内，主体曲线按完整齿轮范围取景且不裁切（全部 60 条预设 × 全部笔孔由单测覆盖）。
- 节奏：BPM 72/96/120/144；逐帧时间线由纯函数计算，导出结果与机器实时帧率无关。
- 动效：流体、脉冲、电影；统一使用石墨背景、冷青主曲线、信号红节拍重音，可关闭参数署名。
- 音轨：浏览器用 Web Audio 数据合成底鼓、重音与点击瞬态，不依赖外部音频文件。
- 编码：优先 MP4（H.264 + AAC），通过 WebCodecs 逐帧编码；不支持时回退 WebM（VP9 + Opus）。能力不足时明确报错，不伪装成视频导出。
- 导出前显示画布实时预览、尺寸、帧数、BPM 能力与进度；导出完成后自动下载，并支持再次下载。
- 实现边界：视频合成与编码代码位于 `web/src/lib/video/`，不修改实时工作台画布状态。

## 8. 后端设计

### 8.1 接口

```
GET /api/health
  → 200 { status:"ok", version, presets: 60, mcp:{ path:"/mcp" } }

POST /mcp
  Streamable HTTP，MCP 协议；工具见第 9 节
```

- 不提供内置齿轮业务接口（前端打包 `shared/gears`，Go 同源读取用于 MCP）。
- 无鉴权，README 明确“仅本地/内网使用，勿直接暴露公网”。
- 中间件：requestId、结构化访问日志、panic 恢复、请求体限制；MCP 会话日志记录工具名、耗时、结果状态与错误码，不记录完整生成参数（避免敏感内容外泄）。
- SPA 回退：静态未命中且无扩展名时返回 `index.html`。

### 8.2 MCP 接入

- 使用官方 Go SDK `github.com/modelcontextprotocol/go-sdk` 注册 Streamable HTTP，挂载 `/mcp`。
- 同一进程复用 `internal/gear` 校验与几何、`internal/share` 链接编码、`shared/gears` 预设。
- 提供 MCP resource `spirograph://schema`（schema + 约束 + 公式）与 prompt `design_gear`（引导外部 AI 按约束产出 JSON）。
- 环境变量：

```
PORT=8080
APP_BASE_URL=http://localhost:8080   # 分享链接的宿主前缀
LOG_LEVEL=info
```

### 8.3 日志

- `slog` JSON 输出；requestId、路径、状态码、耗时。
- MCP 工具调用记录 tool、attempts、validation result、error code、share link 生成结果（不含完整 prompt/参数）。
- 异常带堆栈与必要入参摘要。

## 9. MCP 工具契约

| 工具 | 输入 | 输出 | 说明 |
|---|---|---|---|
| `get_schema` | 无 | schema、约束、公式、分类枚举、示例 | 外部 AI 设计前必读 |
| `list_presets` | mode? / category? / minLobes? / maxLobes? / tag? / limit? | GearConfig[] | 60 条预设，供参考与灵感 |
| `validate_gear` | gear | valid、errors[]、warnings[]、normalized、derived(lobes/sampleCount/tEnd/bbox)、signature、duplicateOf? | 完整校验 + 派生量 |
| `build_gear` | mode、baseTeeth、rollingTeeth、penHoles?、defaults?、name?、description?、tags? | 归一化 GearConfig（id/uuid、source ai、默认值） | 校验通过才返回；失败给错误码 |
| `build_share_link` | gear | gear、url、encoded | 先校验，再按 `APP_BASE_URL` 拼 `#g=` 链接 |
| `render_svg` | gear、color?、lineWidth?、background? | svg、width、height | 返回完整曲线 SVG，供 AI 自检；不含齿轮 |

约定：

- 所有工具出错返回结构化 `errors[{code,field,message}]`，错误码与第 5 节一致。
- `build_gear` 不猜风格，只负责补全与校验；创意由外部 AI 负责。
- `render_svg` 与前端导出共用同一套数学口径（`shared/render-cases.json` 双端校验）。

## 10. 预设齿轮（60 条）

- 6 组×10：经典玫瑰 / 星形尖角 / 雪花花边 / 几何对称 / 繁密细线 / 简约大孔。
- 内切为主，外切约 1/3；覆盖 3/5/7/9/12/16/24 瓣等常见花形。
- 每条含：中文名、描述、category、tags、孔组（2–5 个）、默认颜色/线宽/速度。
- 齿比与签名全局唯一，lobes 3–80、无近圆退化，全部通过共享校验。
- 生成方式：`scripts/gen-presets.mjs` 按目标花瓣数/风格枚举候选齿比 → 过滤 → 人工命名与配色 → 写 `shared/gears/*.json`；脚本仅开发期使用，运行时不依赖。

## 11. 测试

- Vitest（4 个文件、25 个用例）：gcd/lobes/闭合区间/采样、校验与去重（共享夹具）、分享编解码、SVG/导出布局（`render-cases`）。
- Go test：schema 解析/校验（同一夹具）、几何派生、SVG 输出、60 条预设完整性（数量/分组/签名唯一）、share 链接与前端口径一致、MCP 工具调用与错误码、handler 与 SPA 回退。
  - Playwright 冒烟（Vite dev，桌面 1440×900 + Pixel 7 双项目）：
  1. 首屏默认预设绘制到画布；
  2. 切换预设、内切/外切与主题；
  3. 分享链接在新页面打开为预览态；
  4. 保存齿轮后刷新仍在「我的齿轮」；
  5. 移动端无横向滚动、底部 Tab 可切换。
  6. 节奏视频弹窗可打开、竖屏预览有画面、移动端不横向溢出。
  7. 桌面端真实导出短视频，检查文件大小、容器解码与抽帧画面。
- 不引入视觉快照，避免跨平台抖动。

## 12. 部署

- Dockerfile 三阶段：
  1. `node:24-alpine`：`npm ci && npm run build` 产出 `web/dist`。
  2. `golang:1.23-alpine`：复制源码、shared 与 dist，`CGO_ENABLED=0 go build -trimpath -ldflags "-s -w" -o /out/server ./cmd/server`。
  3. `gcr.io/distroless/static-debian12:nonroot`：仅二进制，`EXPOSE 8080`，非 root。
- `docker-compose.yml`：读 `.env`，映射 `8080:8080`；distroless 镜像无 shell/curl，健康状态用外部请求 `/api/health` 检查。
- `.env.example`：`PORT`、`APP_BASE_URL`、`LOG_LEVEL`；无任何 Key。
- `assets.go` 使用 `//go:embed all:web/dist` 与 `//go:embed shared/gears/*.json`；本地未构建前端时保留 `web/dist/.gitkeep` 保证 `go build` 通过。
- README：本地开发（双进程）、构建、Docker、MCP 客户端配置示例、分享/导出、安全提示。

MCP 客户端配置示例：

```json
{
  "mcpServers": {
    "spirograph": { "url": "http://localhost:8080/mcp" }
  }
}
```

## 13. 任务拆分

1. **脚手架**：根 Go module、`web` Vite+TS+Tailwind v4+Pinia、主题变量、dev 代理、health、静态回退。
2. **数学与校验**：公式、gcd/lobes/闭合、采样、齿形路径、校验、共享夹具 + Vitest/Go 测试。
3. **渲染与动画**：三层画布、按模型范围对称适配（固定居中，不缩放平移）、增量动画、6s 时长、速度、清空、导轨。
4. **预设库**：生成并筛选 60 条 JSON、6 组侧栏、缩略图、搜索/收藏、参数面板、警告条、保存语义、localStorage。
5. **分享与导出**：JSON 导入导出、分享链接、PNG/SVG 面板。
6. **MCP**：SDK 接入 `/mcp`、6 个工具、resource/prompt、Go 测试、分享链接打通。
7. **收尾**：Playwright 冒烟、Dockerfile/compose、README、日志与错误文案统一、全量构建验证。

## 14. 验收清单

- [x] 内切/外切曲线与标准公式一致，闭合、无断点；花瓣数计算正确。
- [x] 60 条预设全部加载、分 6 组、签名唯一、缩略图正常；搜索/收藏可用。
- [x] 真实齿形齿轮动画 1x 6s 完成，播放/暂停/调速/重播/清空行为符合决策。
- [x] 齿轮可保存、导出、导入、分享链接预览并可入库；刷新不丢。
- [x] MCP `/mcp` 可被客户端连接，6 个工具可用：schema/预设/校验/补全/分享链接/SVG。
- [x] MCP 返回的非法参数被明确拒绝；合法齿轮链接在应用中可预览保存。
- [x] 校验规则前后端一致（共享夹具全通过）；去重/近圆/过密提示可见。
- [x] PNG（透明/深色/白底，1x/2x/4x）与 SVG 导出为完整曲线、包围盒正确。
- [x] 移动端布局可用、无遮挡、手势不冲突；深浅主题一致。
- [ ] 单容器部署成功，`/api/health` 正常；日志含 requestId 与耗时，无敏感信息泄露（待 Docker daemon 可用时验证镜像构建）。
- [x] Vitest、Go test、Playwright 全部通过。
