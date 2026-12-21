// Package stats serves simple sales totals for a restaurant.
package stats

import (
	"time"

	"github.com/gin-gonic/gin"
	"github.com/ismael/qr-restaurant/internal/shared/models"
	resp "github.com/ismael/qr-restaurant/internal/shared/response"
	"gorm.io/gorm"
)

type TodayResponse struct {
	Date           string `json:"date"`
	Timezone       string `json:"timezone"`
	Currency       string `json:"currency"`
	OrderCount     int64  `json:"order_count"`
	CancelledCount int64  `json:"cancelled_count"`
	SalesCents     int64  `json:"sales_cents"`
}

// Today totals the orders placed since local midnight. Sales are the value of
// all orders that were not cancelled, whether or not the bill is paid yet.
// It expects middleware.RestaurantAccess to have run.
func Today(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		restaurant, ok := c.MustGet("restaurant").(*models.Restaurant)
		if !ok {
			resp.InternalError(c)
			return
		}
		loc, err := time.LoadLocation(restaurant.Timezone)
		if err != nil {
			loc = time.UTC
		}
		now := time.Now().In(loc)
		start := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, loc)

		out := TodayResponse{
			Date:     start.Format("2006-01-02"),
			Timezone: loc.String(),
			Currency: restaurant.Currency,
		}
		// Scan resets its destination, so keep the totals apart from out.
		var totals struct {
			OrderCount     int64
			CancelledCount int64
			SalesCents     int64
		}
		err = db.Model(&models.Order{}).
			Select(`COUNT(*) FILTER (WHERE status <> 'CANCELLED') AS order_count,
				COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_count,
				COALESCE(SUM(total_cents) FILTER (WHERE status <> 'CANCELLED'), 0) AS sales_cents`).
			Where("restaurant_id = ? AND created_at >= ? AND created_at < ?", restaurant.ID, start, start.AddDate(0, 0, 1)).
			Scan(&totals).Error
		if err != nil {
			resp.InternalError(c)
			return
		}
		out.OrderCount = totals.OrderCount
		out.CancelledCount = totals.CancelledCount
		out.SalesCents = totals.SalesCents
		resp.Success(c, 200, out)
	}
}
