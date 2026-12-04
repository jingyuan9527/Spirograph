package share

import (
	"testing"

	"spirograph/internal/gear"
)

func sample() gear.Config {
	return gear.Normalize(gear.Config{
		SchemaVersion: 1,
		ID:            "share-test",
		Name:          "分享测试",
		Mode:          gear.ModeInner,
		BaseTeeth:     96,
		RollingTeeth:  36,
		PenHoles:      []float64{0.3, 0.5, 0.7},
	})
}

func TestRoundTrip(t *testing.T) {
	enc, err := Encode(sample())
	if err != nil {
		t.Fatalf("编码失败: %v", err)
	}
	got, err := Decode(enc)
	if err != nil {
		t.Fatalf("解码失败: %v", err)
	}
	if got.ID != "share-test" || got.BaseTeeth != 96 || len(got.PenHoles) != 3 {
		t.Fatalf("往返数据不一致: %+v", got)
	}
	if URL := BuildURL("http://localhost:8080/", enc); URL != "http://localhost:8080/#g="+enc {
		t.Fatalf("链接格式错误: %s", URL)
	}
}

func TestDecodeInvalid(t *testing.T) {
	if _, err := Decode("!!!not-base64!!!"); err == nil {
		t.Fatal("非法编码应当报错")
	}
	if _, err := Decode("YWJj"); err == nil {
		t.Fatal("非 JSON 内容应当报错")
	}
}