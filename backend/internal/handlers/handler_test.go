package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"ticketing-backend/internal/config"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func setupTestRouter() *gin.Engine {
	gin.SetMode(gin.TestMode)
	store := services.NewStore(nil, config.Config{
		AccountsEnabled: false,
		MidtransClientKey: "SB-Mid-client-test",
		MidtransServerKey: "SB-Mid-server-test",
	})
	h := NewHandler(store)
	r := gin.New()
	r.GET("/api/config", h.GetConfig)
	r.GET("/api/catalog", h.GetCatalog)
	r.POST("/api/orders", h.CreateOrder)
	return r
}

func TestConfigAndCatalogEndpoints(t *testing.T) {
	r := setupTestRouter()

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/config", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("GET /api/config status=%d", w.Code)
	}
	var cfg map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &cfg); err != nil {
		t.Fatal(err)
	}
	payments, _ := cfg["payments"].(map[string]any)
	if enabled, _ := payments["enabled"].(bool); !enabled {
		t.Fatalf("expected payments.enabled=true, got %+v", payments)
	}

	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, httptest.NewRequest(http.MethodGet, "/api/catalog", nil))
	if w2.Code != http.StatusOK {
		t.Fatalf("GET /api/catalog status=%d", w2.Code)
	}
	var cat map[string]any
	if err := json.Unmarshal(w2.Body.Bytes(), &cat); err != nil {
		t.Fatal(err)
	}
	tickets, _ := cat["tickets"].([]any)
	if len(tickets) == 0 {
		t.Fatal("expected non-empty tickets in /api/catalog")
	}
}

func TestCreateOrderValidation(t *testing.T) {
	r := setupTestRouter()

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/orders", bytes.NewBufferString(`{"items":[]}`))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for empty cart, got %d", w.Code)
	}
}
