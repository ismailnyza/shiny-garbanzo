package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func get(r http.Handler, path, auth string) int {
	req := httptest.NewRequest(http.MethodGet, path, nil)
	if auth != "" {
		req.Header.Set("Authorization", auth)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec.Code
}

func ok(c *gin.Context) { c.Status(http.StatusOK) }

func TestMetricsAuth(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/open", MetricsAuth("", "development"), ok)
	r.GET("/hidden", MetricsAuth("", "production"), ok)
	r.GET("/locked", MetricsAuth("secret", "production"), ok)

	for _, tc := range []struct {
		path, auth string
		want       int
	}{
		{"/open", "", 200},
		{"/hidden", "", 404},
		{"/locked", "", 401},
		{"/locked", "Bearer wrong", 401},
		{"/locked", "Bearer secret", 200},
	} {
		if got := get(r, tc.path, tc.auth); got != tc.want {
			t.Errorf("%s %q: got %d, want %d", tc.path, tc.auth, got, tc.want)
		}
	}
}

func TestSessionRateLimiterCountsEachSessionSeparately(t *testing.T) {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.GET("/s/:sessionToken", SessionRateLimiter(1), ok)

	if get(r, "/s/a", "") != 200 || get(r, "/s/b", "") != 200 {
		t.Fatal("expected each session to have its own allowance")
	}
	if got := get(r, "/s/a", ""); got != 429 {
		t.Fatalf("expected 429 for a session over its limit, got %d", got)
	}
}
