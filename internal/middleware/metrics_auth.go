package middleware

import (
	"crypto/subtle"

	"github.com/gin-gonic/gin"
	resp "github.com/ismael/qr-restaurant/internal/shared/response"
)

// MetricsAuth protects /metrics. With a token set, callers must send it as a
// bearer token. Without one, the endpoint is hidden in production.
func MetricsAuth(token, appEnv string) gin.HandlerFunc {
	return func(c *gin.Context) {
		if token == "" {
			if appEnv == "production" {
				resp.NotFound(c, "Not found")
				c.Abort()
				return
			}
			c.Next()
			return
		}
		got := []byte(c.GetHeader("Authorization"))
		if subtle.ConstantTimeCompare(got, []byte("Bearer "+token)) != 1 {
			resp.Unauthorized(c, "Authentication required")
			c.Abort()
			return
		}
		c.Next()
	}
}
