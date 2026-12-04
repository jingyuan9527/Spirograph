package gear

import (
	"encoding/json"
	"fmt"
	"io/fs"
)

// LoadPresets 从 FS 读取并校验全部预设。
// 任一预设非法或签名重复都视为启动错误，避免把坏数据带到线上。
func LoadPresets(fsys fs.FS, pattern string) ([]Config, error) {
	files, err := fs.Glob(fsys, pattern)
	if err != nil {
		return nil, fmt.Errorf("扫描预设失败: %w", err)
	}
	if len(files) == 0 {
		return nil, fmt.Errorf("未找到预设文件：%s", pattern)
	}

	seen := make(map[string]string, len(files))
	presets := make([]Config, 0, len(files))
	for _, name := range files {
		raw, err := fs.ReadFile(fsys, name)
		if err != nil {
			return nil, fmt.Errorf("读取预设 %s 失败: %w", name, err)
		}
		var cfg Config
		if err := json.Unmarshal(raw, &cfg); err != nil {
			return nil, fmt.Errorf("解析预设 %s 失败: %w", name, err)
		}
		cfg = Normalize(cfg)
		if issues := Validate(cfg); len(issues) > 0 {
			return nil, fmt.Errorf("预设 %s 校验失败: %s (%s)", name, issues[0].Message, issues[0].Code)
		}
		if cfg.Meta == nil || cfg.Meta.Category == "" {
			return nil, fmt.Errorf("预设 %s 缺少 meta.category", name)
		}
		idx := 0
		if cfg.Defaults != nil && cfg.Defaults.HoleIndex != nil {
			idx = *cfg.Defaults.HoleIndex
		}
		sig := Signature(cfg, idx)
		if prev, ok := seen[sig]; ok {
			return nil, fmt.Errorf("预设 %s 与 %s 签名重复: %s", name, prev, sig)
		}
		seen[sig] = name
		presets = append(presets, cfg)
	}
	return presets, nil
}