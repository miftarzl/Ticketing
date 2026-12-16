package handlers

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPostPartnerRequestSignsExactBodyAndSetsRequiredHeaders(t *testing.T) {
	const (
		apiKey         = "partner-api-key"
		secret         = "partner-hmac-secret"
		idempotencyKey = "8f929d10-09d2-48dd-a843-dcf52945493a"
	)
	payload := voucherPartnerRequest{
		PartnerTxID:   "TMII-8f929d1009d248dda843dcf52945493a",
		CustomerEmail: "customer@example.com",
		Amount:        50000,
	}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		rawBody, err := io.ReadAll(r.Body)
		if err != nil {
			t.Errorf("read request body: %v", err)
			return
		}
		var got voucherPartnerRequest
		if err := json.Unmarshal(rawBody, &got); err != nil || got != payload {
			t.Errorf("request body = %s, expected %+v (err %v)", rawBody, payload, err)
		}
		var rawFields map[string]any
		if err := json.Unmarshal(rawBody, &rawFields); err != nil {
			t.Errorf("decode request fields: %v", err)
		} else if _, exists := rawFields["expires_in_hours"]; exists {
			t.Errorf("request must omit expires_in_hours so the partner's 10-minute default applies")
		}
		timestamp := r.Header.Get("x-timestamp")
		if timestamp == "" {
			t.Error("x-timestamp header is empty")
		}
		if got := r.Header.Get("x-api-key"); got != apiKey {
			t.Errorf("x-api-key = %q", got)
		}
		if got := r.Header.Get("idempotency-key"); got != idempotencyKey {
			t.Errorf("idempotency-key = %q", got)
		}
		if got, want := r.Header.Get("x-signature"), partnerSignature(secret, timestamp, rawBody); got != want {
			t.Errorf("x-signature = %q, want %q", got, want)
		}
		_, _ = io.WriteString(w, `{"data":{"voucher_code":"VOUCHER-123"}}`)
	}))
	defer server.Close()

	body, status, err := postPartnerRequest(context.Background(), server.Client(), server.URL, apiKey, secret, idempotencyKey, payload)
	if err != nil {
		t.Fatalf("postPartnerRequest returned error: %v", err)
	}
	if status != http.StatusOK {
		t.Fatalf("status = %d, want %d", status, http.StatusOK)
	}
	var response any
	if err := json.Unmarshal(body, &response); err != nil {
		t.Fatalf("decode response: %v", err)
	}
	if got := extractVoucherCode(response); got != "VOUCHER-123" {
		t.Fatalf("voucher code = %q", got)
	}
}

func TestValidatePartnerURLRequiresHTTPS(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("PARTNER_ALLOW_INSECURE_HTTP", "false")

	for _, invalid := range []string{
		"http://partner.example/v1",
		"https://user:pass@partner.example/v1",
		"https://partner.example/v1#fragment",
		"not-a-url",
	} {
		if err := validatePartnerURL(invalid); err == nil {
			t.Errorf("validatePartnerURL(%q) unexpectedly succeeded", invalid)
		}
	}
	if err := validatePartnerURL("https://partner.example/api/v1/partner/vouchersGenerate"); err != nil {
		t.Fatalf("valid HTTPS URL rejected: %v", err)
	}
}

func TestValidatePartnerURLAllowsHTTPOnlyWithDevelopmentOptIn(t *testing.T) {
	const target = "http://dev.partner.example/api/v1/partner/vouchers"

	t.Setenv("APP_ENV", "production")
	t.Setenv("PARTNER_ALLOW_INSECURE_HTTP", "true")
	if err := validatePartnerURL(target); err == nil {
		t.Fatal("HTTP URL accepted in production")
	}

	t.Setenv("APP_ENV", "development")
	t.Setenv("PARTNER_ALLOW_INSECURE_HTTP", "false")
	if err := validatePartnerURL(target); err == nil {
		t.Fatal("HTTP URL accepted without explicit opt-in")
	}

	t.Setenv("PARTNER_ALLOW_INSECURE_HTTP", "true")
	if err := validatePartnerURL(target); err != nil {
		t.Fatalf("HTTP URL rejected with development opt-in: %v", err)
	}
}

func TestPartnerEndpointCheckUsesSignedValidationProbeWithoutCreatingTransactions(t *testing.T) {
	const (
		apiKey = "partner-api-key"
		secret = "partner-hmac-secret"
	)
	server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("method = %q, want POST", r.Method)
		}
		rawBody, err := io.ReadAll(r.Body)
		if err != nil {
			t.Errorf("read probe body: %v", err)
		}
		if string(rawBody) != "{}" {
			t.Errorf("probe body = %q, want {}", rawBody)
		}
		if got := r.Header.Get("x-api-key"); got != apiKey {
			t.Errorf("x-api-key = %q, want %q", got, apiKey)
		}
		timestamp := r.Header.Get("x-timestamp")
		if got, want := r.Header.Get("x-signature"), partnerSignature(secret, timestamp, rawBody); got != want {
			t.Errorf("x-signature = %q, want %q", got, want)
		}
		if got := r.Header.Get("idempotency-key"); !validUUID(got) {
			t.Errorf("idempotency-key = %q, want UUID", got)
		}
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"error":"Validation failed"}`)
	}))
	defer server.Close()

	result := testPartnerEndpoint(context.Background(), server.Client(), server.URL, apiKey, secret)
	if result.Status != "connected" || result.HTTPStatus != http.StatusBadRequest {
		t.Fatalf("result = %+v, want authenticated with HTTP %d", result, http.StatusBadRequest)
	}
}

func TestPartnerEndpointCheckDistinguishesAuthenticationFailures(t *testing.T) {
	for _, test := range []struct {
		name        string
		response    string
		wantMessage string
	}{
		{
			name:        "unknown or inactive API key",
			response:    `{"error":"Invalid or inactive partner"}`,
			wantMessage: "API Key tidak ditemukan",
		},
		{
			name:        "invalid HMAC signature",
			response:    `{"error":"Invalid HMAC signature"}`,
			wantMessage: "signature HMAC ditolak",
		},
	} {
		t.Run(test.name, func(t *testing.T) {
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(http.StatusUnauthorized)
				_, _ = io.WriteString(w, test.response)
			}))
			defer server.Close()

			result := testPartnerEndpoint(context.Background(), server.Client(), server.URL, "key", "secret")
			if result.Status != "auth_failed" || result.HTTPStatus != http.StatusUnauthorized {
				t.Fatalf("result = %+v, want auth_failed with HTTP %d", result, http.StatusUnauthorized)
			}
			if !strings.Contains(result.Message, test.wantMessage) {
				t.Fatalf("message = %q, want substring %q", result.Message, test.wantMessage)
			}
		})
	}
}

func TestValidUUID(t *testing.T) {
	if !validUUID("8f929d10-09d2-48dd-a843-dcf52945493a") {
		t.Fatal("expected a canonical UUID to be accepted")
	}
	if validUUID(strings.Repeat("x", 36)) {
		t.Fatal("expected malformed UUID to be rejected")
	}
}

func TestPartnerVoucherRequiresMinimumPoints(t *testing.T) {
	for _, test := range []struct {
		redemptionType string
		points         int
		valid          bool
	}{
		{redemptionType: "voucher", points: 49, valid: false},
		{redemptionType: "voucher", points: 50, valid: true},
		{redemptionType: "transfer", points: 1, valid: true},
		{redemptionType: "transfer", points: 0, valid: false},
	} {
		if got := validPartnerRedemptionPoints(test.redemptionType, test.points); got != test.valid {
			t.Errorf("validPartnerRedemptionPoints(%q, %d) = %t, want %t", test.redemptionType, test.points, got, test.valid)
		}
	}
}
