package websocket

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/ismael/qr-restaurant/internal/shared/models"
	"github.com/ismael/qr-restaurant/pkg/jwt"
)

const staffSubprotocol = "bearer"

// RestaurantChannel is the hub key for a restaurant's kitchen feed. The prefix
// keeps it apart from diner channels, which are keyed by bare session tokens.
func RestaurantChannel(restaurantID uuid.UUID) string {
	return "restaurant:" + restaurantID.String()
}

// ServeStaffWS streams new and updated orders to a restaurant's owner and staff.
//
// Browsers cannot set an Authorization header on a WebSocket, so the JWT is sent
// as a subprotocol, which keeps it out of URLs and access logs:
//
//	new WebSocket(url, ["bearer", accessToken])
func (h *Handler) ServeStaffWS(jwtSecret string) gin.HandlerFunc {
	return func(c *gin.Context) {
		protocols := websocket.Subprotocols(c.Request)
		if len(protocols) != 2 || !strings.EqualFold(protocols[0], staffSubprotocol) {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Authentication required"})
			return
		}
		claims, err := jwt.Validate(jwtSecret, protocols[1])
		if err != nil || claims.ExpiresAt == nil {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid or expired token"})
			return
		}
		restaurantID, err := uuid.Parse(c.Param("restaurantId"))
		if err != nil {
			c.JSON(http.StatusNotFound, gin.H{"error": "Restaurant not found"})
			return
		}
		userID, err := uuid.Parse(claims.UserID)
		if err != nil || !h.canAccess(restaurantID, userID, claims.Role) {
			c.JSON(http.StatusForbidden, gin.H{"error": "You do not have access to this restaurant"})
			return
		}

		upgrader := websocket.Upgrader{
			ReadBufferSize:  1024,
			WriteBufferSize: 1024,
			CheckOrigin:     h.checkOrigin,
			Subprotocols:    []string{staffSubprotocol},
		}
		conn, err := upgrader.Upgrade(c.Writer, c.Request, nil)
		if err != nil {
			return
		}
		h.attach(conn, RestaurantChannel(restaurantID))
		// Drop the connection when the token expires so the client must log in again.
		time.AfterFunc(time.Until(claims.ExpiresAt.Time), func() { _ = conn.Close() })
	}
}

func (h *Handler) canAccess(restaurantID, userID uuid.UUID, role string) bool {
	var restaurant models.Restaurant
	if err := h.db.First(&restaurant, "id = ?", restaurantID).Error; err != nil {
		return false
	}
	switch role {
	case "OWNER":
		return restaurant.OwnerID == userID
	case "STAFF":
		var count int64
		err := h.db.Model(&models.RestaurantStaff{}).
			Where("restaurant_id = ? AND user_id = ?", restaurantID, userID).
			Count(&count).Error
		return err == nil && count > 0
	}
	return false
}
