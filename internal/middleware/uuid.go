package middleware

import (
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	resp "github.com/ismael/qr-restaurant/internal/shared/response"
)

// ValidUUIDs returns 404 for a malformed ID instead of letting a handler panic.
func ValidUUIDs() gin.HandlerFunc {
	return func(c *gin.Context) {
		for _, p := range c.Params {
			if _, err := uuid.Parse(p.Value); err != nil {
				resp.NotFound(c, "Resource not found")
				c.Abort()
				return
			}
		}
		if q := c.Query("category_id"); q != "" {
			if _, err := uuid.Parse(q); err != nil {
				resp.ValidationError(c, "Invalid category_id", nil)
				c.Abort()
				return
			}
		}
		c.Next()
	}
}
