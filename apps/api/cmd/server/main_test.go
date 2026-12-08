package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestServiceStatus(t *testing.T) {
	tests := []struct {
		name       string
		path       string
		probeError error
		statusCode int
		want       map[string]any
	}{
		{"empty database with PostGIS", "/api/health", nil, http.StatusOK, map[string]any{"status": "ok", "db_connected": true, "dsm_loaded": false}},
		{"unavailable PostGIS", "/api/health", errors.New("connection failed"), http.StatusOK, map[string]any{"status": "degraded", "db_connected": false, "dsm_loaded": false}},
		{"no analytical data", "/api/ready", nil, http.StatusServiceUnavailable, map[string]any{"error": map[string]any{"code": "dataset_unavailable", "message": "No analytical dataset is available."}}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			router := newRouter(func(context.Context) error { return test.probeError }, "http://localhost:5173")
			recorder := httptest.NewRecorder()
			router.ServeHTTP(recorder, httptest.NewRequest(http.MethodGet, test.path, nil))
			if recorder.Code != test.statusCode {
				t.Fatalf("status = %d; want %d", recorder.Code, test.statusCode)
			}
			if got := recorder.Header().Get("Content-Type"); got != "application/json" {
				t.Errorf("Content-Type = %q; want application/json", got)
			}
			var got any
			if err := json.Unmarshal(recorder.Body.Bytes(), &got); err != nil {
				t.Fatal(err)
			}
			gotJSON, _ := json.Marshal(got)
			wantJSON, _ := json.Marshal(test.want)
			if string(gotJSON) != string(wantJSON) {
				t.Errorf("body = %s; want %s", gotJSON, wantJSON)
			}
		})
	}
}
