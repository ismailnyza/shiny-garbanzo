//go:build integration

package apptest

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	gorilla "github.com/gorilla/websocket"
)

func TestKitchenFeedTableCodeAndDailySales(t *testing.T) {
	s := newTestServer(t)
	token := s.registerAndLogin("owner-" + uuid.NewString() + "@example.test")
	restaurantID, _, qrToken, _, itemID := s.createTenant(token, "Pilot Cafe")
	sessionToken := s.scan(qrToken)

	server := httptest.NewServer(s.router)
	defer server.Close()
	wsURL := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws/restaurants/" + restaurantID
	header := http.Header{"Origin": []string{"https://app.example.test"}}

	stranger := s.registerAndLogin("other-" + uuid.NewString() + "@example.test")
	for _, protocols := range [][]string{nil, {"bearer", "nonsense"}, {"bearer", stranger}} {
		d := gorilla.Dialer{Subprotocols: protocols}
		if conn, _, err := d.Dial(wsURL, header); err == nil {
			_ = conn.Close()
			t.Fatalf("expected kitchen feed to reject %v", protocols)
		}
	}

	d := gorilla.Dialer{Subprotocols: []string{"bearer", token}}
	conn, _, err := d.Dial(wsURL, header)
	if err != nil {
		t.Fatalf("connect kitchen feed: %v", err)
	}
	defer conn.Close()

	s.request(http.MethodPost, "/api/v1/public/sessions/"+sessionToken+"/orders", "", map[string]any{
		"items": []map[string]any{{"menu_item_id": itemID, "quantity": 2}},
	}, http.StatusCreated, &map[string]any{})

	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	var event struct {
		Type string `json:"type"`
		Data struct {
			TableCode string `json:"table_code"`
		} `json:"data"`
	}
	if err := conn.ReadJSON(&event); err != nil {
		t.Fatalf("read kitchen event: %v", err)
	}
	if event.Type != "order_created" || event.Data.TableCode != "T1" {
		t.Fatalf("unexpected event: %+v", event)
	}

	var orders []struct {
		TableCode string `json:"table_code"`
	}
	s.request(http.MethodGet, "/api/v1/restaurants/"+restaurantID+"/orders", token, nil, http.StatusOK, &orders)
	if len(orders) != 1 || orders[0].TableCode != "T1" {
		t.Fatalf("expected table code in order list, got %+v", orders)
	}

	var today struct {
		Currency   string `json:"currency"`
		OrderCount int    `json:"order_count"`
		SalesCents int    `json:"sales_cents"`
	}
	s.request(http.MethodGet, "/api/v1/restaurants/"+restaurantID+"/stats/today", token, nil, http.StatusOK, &today)
	if today.Currency != "LKR" || today.OrderCount != 1 || today.SalesCents != 2400 {
		t.Fatalf("unexpected totals: %+v", today)
	}

	s.request(http.MethodGet, "/api/v1/restaurants/"+restaurantID+"/orders/not-a-uuid", token, nil, http.StatusNotFound, nil)
}
