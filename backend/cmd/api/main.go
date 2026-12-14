package main

import (
	"context"
	"log"
	"net/http"
	"time"

	"ticketing-backend/internal/config"
	"ticketing-backend/internal/firestore"
	"ticketing-backend/internal/handlers"
	"ticketing-backend/internal/middleware"
	"ticketing-backend/internal/services"

	"github.com/gin-gonic/gin"
)

func main() {
	cfg := config.Load()

	fsClient, err := firestore.NewClient(cfg.FirebaseProjectID, cfg.FirebaseAPIKey, cfg.FirebaseCredentialsFile)
	if err != nil {
		log.Fatalf("❌ Gagal inisialisasi Firestore client: %v", err)
	}

	store := services.NewStore(fsClient, cfg)
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	if err := store.InitAndSeed(ctx); err != nil {
		log.Printf("⚠️ Firestore belum siap/terbuka saat startup: %v", err)
		log.Println("💡 Pastikan Firestore rules mengizinkan akses atau pasang serviceAccountKey.json di backend/.env (FIREBASE_CREDENTIALS_FILE).")
	} else {
		log.Printf("✅ Terhubung ke Firestore project %s", cfg.FirebaseProjectID)
	}
	cancel()

	h := handlers.NewHandler(store)

	r := gin.Default()
	r.Use(middleware.CORSMiddleware())
	r.Use(middleware.RateLimitMiddleware(120, time.Minute))

	api := r.Group("/api")
	{
		api.GET("/health", func(c *gin.Context) {
			pingErr := fsClient.Ping(c.Request.Context())
			dbStatus := "connected"
			if pingErr != nil {
				dbStatus = "error: " + pingErr.Error()
			}
			c.JSON(http.StatusOK, gin.H{
				"status":            "ok",
				"database":          "firestore (" + cfg.FirebaseProjectID + ")",
				"databaseStatus":    dbStatus,
				"hasServiceAccount": fsClient.HasServiceAccount(),
				"service":           "TMII Ticketing Go Backend",
			})
		})

		api.GET("/config", h.GetConfig)
		api.GET("/catalog", h.GetCatalog)
		api.GET("/rentals/availability", h.GetRentalAvailability)
		api.GET("/loyalty/rewards", h.ListLoyaltyRewards)
		api.GET("/loyalty/redemptions", h.ListMyRedemptions)
		api.POST("/loyalty/redeem", h.RedeemLoyaltyReward)
		api.GET("/loyalty/partner", h.GetPartnerLoyaltyAvailability)
		api.POST("/loyalty/partner/vouchers", h.RedeemPartnerVoucher)
		api.POST("/loyalty/partner/transfers", h.RedeemPartnerTransfer)

		api.GET("/captcha", h.GetCaptcha)
		api.POST("/register", h.Register)
		api.POST("/register/verify-otp", h.VerifyRegisterOTP)
		api.POST("/login", h.Login)
		api.POST("/logout", h.Logout)
		api.GET("/me", h.Me)
		api.POST("/password/forgot", h.ForgotPassword)
		api.POST("/password/reset", h.ResetPassword)
		api.POST("/password/change", h.ChangePassword)

		api.GET("/orders", h.ListMyOrders)
		api.GET("/orders/lookup", h.LookupOrders)
		api.POST("/orders/lookup/request-otp", h.RequestLookupOTP)
		api.POST("/orders/lookup/verify-otp", h.VerifyLookupOTP)
		api.POST("/orders", h.CreateOrder)
		api.GET("/orders/:code", h.GetOrder)
		api.POST("/orders/:code/pay", h.PayOrder)
		api.POST("/orders/:code/payment-token", h.PaymentToken)
		api.POST("/orders/:code/cancel", h.CancelOrder)
		api.POST("/orders/:code/resend-email", h.ResendEmail)
		api.GET("/orders/:code/qr", h.OrderQR)
		api.POST("/payments/notification", h.MidtransNotification)

		api.POST("/tickets/validate", h.ValidateTicket)
		api.GET("/tickets/zone-summary", h.ScannerZoneSummary)
		api.GET("/tickets/offline-manifest", h.OfflineTicketManifest)
		api.POST("/tickets/offline-sync", h.SyncOfflineScans)

		admin := api.Group("/admin")
		{
			admin.GET("/scan-logs", h.ListScanLogs)
			admin.GET("/stats", h.AdminStats)
			admin.GET("/overview", h.AdminOverview)
			admin.GET("/visitors", h.AdminVisitors)
			admin.GET("/revenue", h.AdminRevenue)

			admin.GET("/users", h.AdminListUsers)
			admin.POST("/users", h.AdminCreateUser)
			admin.PUT("/users/:id", h.AdminUpdateUser)
			admin.PUT("/users/:id/password", h.AdminResetUserPassword)
			admin.DELETE("/users/:id", h.AdminDeleteUser)

			admin.GET("/orders", h.AdminListOrders)
			admin.PUT("/orders/:code", h.AdminUpdateOrder)
			admin.DELETE("/orders/:code", h.AdminDeleteOrder)

			admin.GET("/roles", h.AdminListRoles)
			admin.POST("/roles", h.AdminCreateRole)
			admin.PUT("/roles/:name", h.AdminUpdateRole)
			admin.DELETE("/roles/:name", h.AdminDeleteRole)

			admin.GET("/stocks", h.AdminGetStocks)
			admin.PUT("/stocks", h.AdminUpdateStocks)

			admin.POST("/loyalty/rewards", h.AdminCreateReward)
			admin.PUT("/loyalty/rewards/:id", h.AdminUpdateReward)
			admin.DELETE("/loyalty/rewards/:id", h.AdminDeleteReward)
			admin.GET("/loyalty/partner", h.AdminGetPartnerLoyaltySettings)
			admin.PUT("/loyalty/partner", h.AdminUpdatePartnerLoyaltySettings)
			admin.POST("/loyalty/partner/test", h.AdminTestPartnerLoyaltySettings)

			admin.GET("/attractions", h.AdminListAttractions)
			admin.POST("/attractions", h.AdminCreateAttraction)
			admin.PUT("/attractions/:id", h.AdminUpdateAttraction)
			admin.DELETE("/attractions/:id", h.AdminDeleteAttraction)
		}
	}

	log.Printf("🚀 Server Go + Firestore berjalan di http://localhost:%s", cfg.Port)
	if err := r.Run(":" + cfg.Port); err != nil {
		log.Fatalf("Server gagal dijalankan: %v", err)
	}
}
