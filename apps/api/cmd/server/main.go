// Command server runs the Ojo del Valle Phase 2 API.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"ojo-del-valle/api/internal/generation"
	"ojo-del-valle/api/internal/httpapi"
	"ojo-del-valle/api/internal/store"
)

func main() {
	ctx := context.Background()

	pool, err := pgxpool.New(ctx, envOr("DATABASE_URL", "postgres://ojo_del_valle:ojo_del_valle_local@127.0.0.1:5432/ojo_del_valle?sslmode=disable"))
	if err != nil {
		log.Fatal("Invalid database connection configuration.")
	}
	defer pool.Close()

	api := &httpapi.API{
		Store:     store.NewPostgres(pool),
		AssetsDir: envOr("ASSETS_DIR", "data/processed"),
		WebDir:    envOr("WEB_DIST", filepath.Join("apps", "web", "dist")),
	}

	// The process starts before data is loaded (docs/02 section 5.1): a missing or
	// invalid generation leaves the analysis routes at 503 without killing the API.
	gen, err := generation.Load(api.AssetsDir)
	if err != nil {
		log.Printf("WARNING: generation not loaded from %s: %v", api.AssetsDir, err)
	} else {
		api.Gen = gen
		log.Printf("Generation %s loaded (tier=%s analytical_ready=%v)", gen.DatasetID, gen.Tier, gen.AnalyticalReady)
		if dbID, err := api.Store.DatasetID(ctx); err != nil {
			log.Printf("WARNING: cannot verify the dataset identity in PostGIS: %v", err)
		} else if dbID != gen.DatasetID {
			log.Printf("WARNING: generation %s does not match the PostGIS identity %s", gen.DatasetID, dbID)
		} else {
			api.IdentityOK.Store(true)
			log.Printf("Dataset identity %s verified against PostGIS", gen.DatasetID)
		}
	}

	server := &http.Server{
		Addr:              envOr("API_ADDR", "127.0.0.1:8080"),
		Handler:           httpapi.NewRouter(api, envOr("WEB_ORIGIN", "http://localhost:5173")),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("API listening on %s", server.Addr)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

func envOr(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}
