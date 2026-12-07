package middleware

import (
	"net/http"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

// RateLimitMiddleware limits requests per client IP within a sliding window.
func RateLimitMiddleware(maxReq int, window time.Duration) gin.HandlerFunc {
	var mu sync.Mutex
	hits := make(map[string][]time.Time)

	return func(c *gin.Context) {
		ip := c.ClientIP()
		now := time.Now()

		mu.Lock()
		recent := make([]time.Time, 0, len(hits[ip]))
		for _, t := range hits[ip] {
			if now.Sub(t) < window {
				recent = append(recent, t)
			}
		}
		if len(recent) >= maxReq {
			hits[ip] = recent
			mu.Unlock()
			c.Header("Retry-After", "60")
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"error": "Terlalu banyak permintaan. Coba lagi sebentar.",
			})
			return
		}
		hits[ip] = append(recent, now)
		mu.Unlock()

		c.Next()
	}
}
