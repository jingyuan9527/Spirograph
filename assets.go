// Package spirograph 只负责把构建产物与共享齿轮预设嵌入二进制。
// 放在模块根目录是因为 go:embed 不允许模式中出现 ..。
package spirograph

import "embed"

// DistFS 前端构建产物。web/dist 在开发期可能只有 .gitkeep，
// 此时静态服务会返回未构建提示，API 与 MCP 仍可用。
//
//go:embed all:web/dist
var DistFS embed.FS

// GearsFS 60 条预设齿轮，前后端共用同一份 JSON。
//
//go:embed shared/gears/*.json
var GearsFS embed.FS
