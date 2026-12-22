package middleware

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/ismael/qr-restaurant/internal/shared/metrics"
	"github.com/ulule/limiter/v3"
	mgin "github.com/ulule/limiter/v3/drivers/middleware/gin"
	"github.com/ulule/limiter/v3/drivers/store/memory"
)

// RateLimiter returns a middleware that limits requests per minute per IP.
func RateLimiter(perMinute int) gin.HandlerFunc {
	return rateLimiterBy(perMinute, func(c *gin.Context) string {
		return c.ClientIP()
	})
}

// SessionRateLimiter limits each dining session separately, so tables that share
// one Wi-Fi address do not use up each other's allowance.
func SessionRateLimiter(perMinute int) gin.HandlerFunc {
	return rateLimiterBy(perMinute, func(c *gin.Context) string {
		return c.Param("sessionToken")
	})
}

func rateLimiterBy(perMinute int, key func(*gin.Context) string) gin.HandlerFunc {
	rate := limiter.Rate{
		Period: 1 * time.Minute,
		Limit:  int64(perMinute),
	}

	store := memory.NewStore()
	instance := limiter.New(store, rate)

	middleware := mgin.NewMiddleware(instance,
		mgin.WithKeyGetter(key),
		mgin.WithErrorHandler(func(c *gin.Context, err error) {
			metrics.Default.IncRateLimited()
			c.AbortWithStatusJSON(http.StatusTooManyRequests, gin.H{
				"success": false,
				"error": gin.H{
					"code":    "RATE_LIMITED",
					"message": "Too many requests. Please try again later.",
				},
			})
		}),
	)

	return middleware
}
