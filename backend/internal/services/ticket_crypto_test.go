package services

import "testing"

func TestSignAndVerifyToken(t *testing.T) {
	secret := "test-secret-key"
	step := int64(12345)
	payload := map[string]any{
		"tid":  "ticket-uuid-1",
		"code": "TMII-2026-0001",
		"date": "2026-12-26",
		"a":    2,
		"c":    1,
		"step": step,
	}
	tok, err := SignPayload(secret, payload)
	if err != nil {
		t.Fatalf("SignPayload failed: %v", err)
	}
	got, ok := VerifyToken(secret, tok)
	if !ok {
		t.Fatalf("expected VerifyToken to succeed")
	}
	if Str(got["tid"]) != "ticket-uuid-1" || Str(got["code"]) != "TMII-2026-0001" {
		t.Fatalf("unexpected payload: %+v", got)
	}
	if _, ok := VerifyToken(secret, tok+"x"); ok {
		t.Fatalf("expected tampered token to fail verification")
	}
}
