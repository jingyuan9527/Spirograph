# 万花尺 · Spirograph

[![Release](https://github.com/jingyuan9527/Spirograph/actions/workflows/release.yml/badge.svg)](https://github.com/jingyuan9527/Spirograph/actions/workflows/release.yml)
[![GHCR](https://img.shields.io/badge/ghcr.io-spirograph-2496ed?logo=docker&logoColor=white)](https://github.com/jingyuan9527/Spirograph/pkgs/container/spirograph)

网页版万花尺：60 条内置齿轮预设、真实齿形滚动动画、笔孔实时调节，支持保存、分享、PNG/SVG 与竖屏节奏视频导出。前端 Vue 3 + TypeScript + Tailwind CSS v4，后端 Go 单二进制托管静态资源，并对外提供 MCP 工具，让外部 AI 客户端参与齿轮设计。

## 功能

- **标准繁花曲线**：内切（hypotrochoid）与外切（epitrochoid），按真实齿比闭合。
- **60 条预设**：经典玫瑰、星形尖角、雪花花边、几何对称、繁密细线、简约大孔，每组 10 条。
- **真实齿形动画**：固定齿环按模式显示内齿/外齿，滚动齿轮带齿、笔孔与笔尖同步运动；播放/暂停/重播/调速/清空轨迹。
- **调参工作台**：齿数、笔孔比例（1–6 个）、颜色、线宽、速度；参数非法时仍可预览并给出警告，保存/导入/分享会硬校验。
- **我的齿轮**：localStorage 持久化，刷新不丢；支持收藏、复制、删除。
- **导入导出**：单条齿轮 JSON 导入/导出；PNG 1x/2x/4x（透明/深色/纯白背景）与 SVG 导出，自动裁到曲线包围盒。
- **节奏视频**：浏览器端逐帧离线合成 9:16 竖屏短视频，支持 1080×1920 / 720×1280、6/9/12 秒、72–144 BPM、三种动效与合成节拍音轨；画面与落版按平台安全区构图（右侧与底部留给平台 UI），优先导出 H.264 + AAC MP4，不可用时自动回退 VP9 + Opus WebM。
- **分享链接**：`#g=<base64url(JSON)>`，打开即预览，手动保存后入库。
- **主题与布局**：深色默认、亮色可切；桌面三栏，移动端上画布下 Tab。
- **MCP**：`/mcp` Streamable HTTP，提供 schema、预设、校验、组装、分享链接与 SVG 自检工具。

## 技术栈

| 层 | 选型 |
| --- | --- |
| 前端 | Vue 3.5、TypeScript、Vite 8、Tailwind CSS v4、Pinia |
| 后端 | Go 1.23、`github.com/modelcontextprotocol/go-sdk` v1.2.0 |
| 测试 | Vitest（前端单元）、`go test`（后端与 MCP）、Playwright（桌面/移动冒烟与视频导出） |
| 部署 | 单 Docker 镜像（distroless static），静态资源与预设编译进二进制 |

## 目录

```
.
├── cmd/server/            # Go 入口
├── internal/gear/         # 齿轮 schema、校验、几何、SVG、预设加载
├── internal/mcp/          # MCP 工具、resource、prompt
├── internal/share/        # 分享链接编解码
├── internal/httpapi/      # health、静态托管、SPA 回退
├── shared/gears/*.json    # 60 条预设（前后端共用数据源）
├── shared/*-cases.json    # 前后端共享校验/几何夹具
├── web/                   # Vue 前端
├── scripts/gen-presets.mjs
└── docs/PLAN.md           # 完整方案与决策记录
```

## 本地开发

要求：Node.js ≥ 22、npm ≥ 10、Go 1.23。

```bash
# 前端（Vite 开发服务器，代理 /api 与 /mcp 到 :8080）
cd web
npm ci
npm run dev

# 后端（另一个终端）
go run ./cmd/server
```

- 前端开发地址：<http://localhost:5173>，页面由 Vite 提供，Go 提供 API 与 MCP。
- 后端地址：<http://localhost:8080>，`/api/health` 可检查服务状态。
- 生成/更新预设：`node scripts/gen-presets.mjs`。
- 国内网络拉取 Go 依赖可设置 `GOPROXY=https://goproxy.cn,direct`、`GOSUMDB=off`、`GOTOOLCHAIN=local`。

## 构建与部署

### 使用预构建镜像

每次推送 `v*.*.*` 标签，GitHub Actions 都会构建 `linux/amd64` 与 `linux/arm64` 双架构镜像并发布 Release：

```bash
docker run --rm -p 8080:8080 \
  -e APP_BASE_URL=http://localhost:8080 \
  ghcr.io/jingyuan9527/spirograph:0.0.1
```

- 镜像地址：`ghcr.io/jingyuan9527/spirograph`
- 标签：版本号（如 `0.0.1`）、`0.0`、`latest`
- Docker 会按宿主机架构自动选择 amd64 / arm64 镜像

### 本地构建

```bash
docker compose up --build
```

打开 <http://localhost:8080>。镜像分三阶段：Vite 构建前端 → Go 嵌入前端产物与预设 → distroless 运行。数据全部保存在浏览器 localStorage，后端无状态、无数据库。

### 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PORT` | `8080` | 容器内监听端口 |
| `APP_BASE_URL` | `http://localhost:8080` | 对外地址，用于生成分享链接，部署到域名后需修改 |
| `LOG_LEVEL` | `info` | `debug` / `info` / `warn` / `error`，JSON 结构化日志 |
| `GOPROXY` | `https://goproxy.cn,direct` | 仅构建参数，用于下载 Go 依赖 |

示例见 `.env.example`。

## 使用说明

- 左侧预设库搜索、收藏、切换；「我的齿轮」管理已保存条目。
- 右侧调参：切换内切/外切、齿数、笔孔、颜色线宽与速度。齿轮几何参数变化会自动重播。
- 画布底部：播放/暂停、重播、清空轨迹、进度与速度。
- 快捷键：空格播放/暂停，`R` 重播，`C` 清空轨迹（输入框内不触发）。
- 保存：当前条目已在「我的齿轮」中则原地更新，否则弹出命名后新建。
- 导出图片只包含完整曲线，不含齿轮与导轨。
- 「制作节奏视频」用于生成可直接发布的竖屏视频；导出过程逐帧合成，不录屏，不依赖实时播放速度。
- 视频导出需要支持 WebCodecs 的较新版本 Chrome / Edge；首选项为 MP4，浏览器缺少 H.264/AAC 时会切换为 WebM。

## 校验规则

前后端共享同一套口径（`shared/validation-cases.json`）：

- 齿数为整数：`baseTeeth` 12–240，`rollingTeeth` 4–240；内切必须 `rollingTeeth < baseTeeth`。
- 花瓣数：内切 `R/gcd`，外切 `(R+r)/gcd`，需落在 3–80。
- 笔孔：1–6 个，比例 0.08–0.96；`defaults.holeIndex` 必须指向有效孔。
- 近圆退化：内切 `(R-r)/r > 30` 拒绝。
- 样式：颜色 `#RRGGBB`，线宽 0.5–6，速度 0.25–8。
- 去重签名：模式 + 约分齿比 + 笔孔比例（两位小数），与预设重复给出警告。

## MCP

服务端在 `/mcp` 暴露 Streamable HTTP MCP：

- 工具：`get_schema`、`list_presets`、`validate_gear`、`build_gear`、`build_share_link`、`render_svg`
- 资源：`spirograph://schema`
- 提示词：`design_gear`

客户端配置示例（具体字段随客户端而异）：

```json
{
  "mcpServers": {
    "spirograph": {
      "type": "http",
      "url": "http://localhost:8080/mcp"
    }
  }
}
```

典型流程：`get_schema` 了解字段与约束 → 参考 `list_presets` → 自行设计参数 → `validate_gear` 自检 → `build_share_link` 得到可预览链接；`render_svg` 可用于 AI 自检图案。

## 测试

```bash
# 后端
go test ./...

# 前端单元
cd web && npm test

# 端到端（首次需 npx playwright install chromium）
cd web && npm run test:e2e
```

端到端测试覆盖桌面和 Pixel 7 视口下的工作台流程，并包含真实导出短视频与 Chromium 解码检查。若机器没有 Playwright Chromium，先运行 `npm run test:e2e:install`。

## 说明

- 界面为中文单语，无账号、无后端数据库、应用内不调用任何 LLM。
- 分享链接携带完整参数，打开为预览态，不会自动写入访客的齿轮库。

## 安全提示

服务不内置鉴权，页面与 `/mcp` 直接监听容器端口。仅用于本地或受信任内网；需要公网访问时，应在反向代理层增加认证、限流与 HTTPS。
