// Package share 实现齿轮分享链接的编码，必须与前端 web/src/lib/share.ts 完全一致。
package share

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"

	"spirograph/internal/gear"
)

// Encode 将配置压缩为 base64url（无填充）。
func Encode(cfg gear.Config) (string, error) {
	raw, err := json.Marshal(cfg)
	if err != nil {
		return "", fmt.Errorf("序列化齿轮失败: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(raw), nil
}

// Decode 兼容 base64url 有无填充与标准 base64。
func Decode(encoded string) (gear.Config, error) {
	var cfg gear.Config
	s := strings.TrimSpace(encoded)
	if s == "" {
		return cfg, fmt.Errorf("分享内容为空")
	}
	raw, err := base64.RawURLEncoding.DecodeString(s)
	if err != nil {
		if raw, err = base64.URLEncoding.DecodeString(s); err != nil {
			if raw, err = base64.StdEncoding.DecodeString(s); err != nil {
				return cfg, fmt.Errorf("分享链接编码非法: %w", err)
			}
		}
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return cfg, fmt.Errorf("分享内容不是合法齿轮 JSON: %w", err)
	}
	return cfg, nil
}

// BuildURL 生成带 #g= 的分享链接。
func BuildURL(baseURL string, encoded string) string {
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if base == "" {
		base = "http://localhost:8080"
	}
	return base + "/#g=" + encoded
}