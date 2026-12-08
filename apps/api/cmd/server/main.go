package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/cors"
	"github.com/jackc/pgx/v5/pgxpool"
)

func main() {
	pool, err := pgxpool.New(context.Background(), envOr("DATABASE_URL", "postgres://ojo_del_valle:ojo_del_valle_local@127.0.0.1:5432/ojo_del_valle?sslmode=disable"))
	if err != nil {
		log.Fatal("Invalid database connection configuration.")
	}
	defer pool.Close()

	server := &http.Server{
		Addr:              envOr("API_ADDR", "127.0.0.1:8080"),
		Handler:           newRouter(postGISProbe(pool), envOr("WEB_ORIGIN", "http://localhost:5173")),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("API listening on %s", server.Addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

func postGISProbe(pool *pgxpool.Pool) func(context.Context) error {
	return func(ctx context.Context) error {
		var available bool
		err := pool.QueryRow(ctx, `SELECT postgis_lib_version() <> ''
			AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis')
			AND EXISTS (SELECT 1 FROM spatial_ref_sys WHERE srid = 32720)`).Scan(&available)
		if err != nil {
			return err
		}
		if !available {
			return errors.New("PostGIS or EPSG:32720 is unavailable")
		}
		return nil
	}
}

func newRouter(probe func(context.Context) error, origin string) http.Handler {
	router := chi.NewRouter()
	router.Use(cors.Handler(cors.Options{
		AllowedOrigins: []string{origin},
		AllowedMethods: []string{http.MethodGet},
	}))

	router.Get("/api/health", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		connected := probe(ctx) == nil
		status := "ok"
		if !connected {
			status = "degraded"
		}
		writeJSON(w, http.StatusOK, healthResponse{
			Status:      status,
			DBConnected: connected,
		})
	})

	router.Get("/api/ready", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusServiceUnavailable, map[string]map[string]string{
			"error": {
				"code":    "dataset_unavailable",
				"message": "No analytical dataset is available.",
			},
		})
	})
	return router
}

type healthResponse struct {
	Status      string `json:"status"`
	DBConnected bool   `json:"db_connected"`
	DSMLoaded   bool   `json:"dsm_loaded"`
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
