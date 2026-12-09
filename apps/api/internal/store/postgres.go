package store

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Postgres is the pgx-backed Store.
type Postgres struct {
	Pool *pgxpool.Pool
}

// NewPostgres wraps an existing pool.
func NewPostgres(pool *pgxpool.Pool) *Postgres { return &Postgres{Pool: pool} }

// Ping checks database connectivity.
func (p *Postgres) Ping(ctx context.Context) error { return p.Pool.Ping(ctx) }

// DatasetID reads the published generation identity.
func (p *Postgres) DatasetID(ctx context.Context) (string, error) {
	var id string
	err := p.Pool.QueryRow(ctx, `SELECT dataset_id FROM dataset_state WHERE singleton`).Scan(&id)
	return id, err
}

const placeColumns = `p.id, p.name, p.category_id, c.slug, c.name, c.color_hex, c.icon_name,
	p.description, p.useful_data, p.lon, p.lat, ST_X(p.geom), ST_Y(p.geom), p.elev_msnm, p.updated_at`

func scanPlace(row pgx.Row) (Place, error) {
	var place Place
	err := row.Scan(
		&place.ID, &place.Name, &place.CategoryID, &place.CategorySlug, &place.CategoryName,
		&place.ColorHex, &place.IconName, &place.Description, &place.UsefulData,
		&place.Lon, &place.Lat, &place.UTMX, &place.UTMY, &place.ElevMsnm, &place.UpdatedAt,
	)
	return place, err
}

// Categories lists every category with its place count (zero included).
func (p *Postgres) Categories(ctx context.Context) ([]Category, error) {
	rows, err := p.Pool.Query(ctx, `
		SELECT c.id, c.slug, c.name, c.color_hex, c.icon_name, COUNT(p.id)::int
		FROM categories c LEFT JOIN places p ON p.category_id = c.id
		GROUP BY c.id ORDER BY c.id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Category, 0, 8)
	for rows.Next() {
		var category Category
		if err := rows.Scan(&category.ID, &category.Slug, &category.Name, &category.ColorHex, &category.IconName, &category.PlaceCount); err != nil {
			return nil, err
		}
		out = append(out, category)
	}
	return out, rows.Err()
}

// Places lists places filtered by optional category slug and free text.
func (p *Postgres) Places(ctx context.Context, categorySlug, query string) ([]Place, error) {
	rows, err := p.Pool.Query(ctx, `
		SELECT `+placeColumns+`
		FROM places p JOIN categories c ON c.id = p.category_id
		WHERE ($1 = '' OR c.slug = $1)
		  AND ($2 = '' OR p.name ILIKE '%' || $2 || '%' OR p.description ILIKE '%' || $2 || '%')
		ORDER BY p.id`, categorySlug, query)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Place, 0, 32)
	for rows.Next() {
		place, err := scanPlace(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, place)
	}
	return out, rows.Err()
}

// Place reads one place by id.
func (p *Postgres) Place(ctx context.Context, id int) (Place, bool, error) {
	place, err := scanPlace(p.Pool.QueryRow(ctx, `
		SELECT `+placeColumns+` FROM places p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Place{}, false, nil
	}
	if err != nil {
		return Place{}, false, err
	}
	return place, true, nil
}

func (p *Postgres) categoryExists(ctx context.Context, tx pgx.Tx, categoryID int) error {
	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM categories WHERE id = $1)`, categoryID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrCategoryNotFound
	}
	return nil
}

// CreatePlace inserts a place and returns the full contract row.
func (p *Postgres) CreatePlace(ctx context.Context, in PlaceCreate) (Place, error) {
	tx, err := p.Pool.Begin(ctx)
	if err != nil {
		return Place{}, err
	}
	defer tx.Rollback(ctx)
	if err := p.categoryExists(ctx, tx, in.CategoryID); err != nil {
		return Place{}, err
	}
	var id int
	err = tx.QueryRow(ctx, `
		INSERT INTO places (name, category_id, description, useful_data, lon, lat, elev_msnm, geom)
		VALUES ($1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_MakePoint($8, $9), 32720))
		RETURNING id`,
		in.Name, in.CategoryID, in.Description, in.UsefulData,
		in.Position.Lon, in.Position.Lat, in.Position.ElevMsnm, in.Position.UTMX, in.Position.UTMY,
	).Scan(&id)
	if err != nil {
		return Place{}, err
	}
	place, err := scanPlace(tx.QueryRow(ctx, `
		SELECT `+placeColumns+` FROM places p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, id))
	if err != nil {
		return Place{}, err
	}
	return place, tx.Commit(ctx)
}

// UpdatePlace edits a place atomically (SELECT ... FOR UPDATE). A nil Position keeps
// geometry and elevation untouched.
func (p *Postgres) UpdatePlace(ctx context.Context, id int, in PlaceUpdate) (Place, bool, error) {
	tx, err := p.Pool.Begin(ctx)
	if err != nil {
		return Place{}, false, err
	}
	defer tx.Rollback(ctx)

	var current int
	if err := tx.QueryRow(ctx, `SELECT id FROM places WHERE id = $1 FOR UPDATE`, id).Scan(&current); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return Place{}, false, nil
		}
		return Place{}, false, err
	}
	if err := p.categoryExists(ctx, tx, in.CategoryID); err != nil {
		return Place{}, false, err
	}

	if in.Position != nil {
		_, err = tx.Exec(ctx, `
			UPDATE places SET name = $2, category_id = $3, description = $4, useful_data = $5,
				lon = $6, lat = $7, elev_msnm = $8,
				geom = ST_SetSRID(ST_MakePoint($9, $10), 32720), updated_at = NOW()
			WHERE id = $1`,
			id, in.Name, in.CategoryID, in.Description, in.UsefulData,
			in.Position.Lon, in.Position.Lat, in.Position.ElevMsnm, in.Position.UTMX, in.Position.UTMY)
	} else {
		_, err = tx.Exec(ctx, `
			UPDATE places SET name = $2, category_id = $3, description = $4, useful_data = $5,
				updated_at = NOW()
			WHERE id = $1`,
			id, in.Name, in.CategoryID, in.Description, in.UsefulData)
	}
	if err != nil {
		return Place{}, false, err
	}
	place, err := scanPlace(tx.QueryRow(ctx, `
		SELECT `+placeColumns+` FROM places p JOIN categories c ON c.id = p.category_id WHERE p.id = $1`, id))
	if err != nil {
		return Place{}, false, err
	}
	return place, true, tx.Commit(ctx)
}

// DeletePlace removes a place.
func (p *Postgres) DeletePlace(ctx context.Context, id int) (bool, error) {
	tag, err := p.Pool.Exec(ctx, `DELETE FROM places WHERE id = $1`, id)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

// Scenarios lists saved scenarios with their towers.
func (p *Postgres) Scenarios(ctx context.Context) ([]Scenario, error) {
	rows, err := p.Pool.Query(ctx, `
		SELECT id::text, name, description, COALESCE(earth_curvature, TRUE), metrics_summary, COALESCE(created_at, NOW())
		FROM scenarios ORDER BY created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := make([]Scenario, 0, 8)
	byID := map[string]int{}
	for rows.Next() {
		var scenario Scenario
		if err := rows.Scan(&scenario.ID, &scenario.Name, &scenario.Description, &scenario.EarthCurvature, &scenario.MetricsSummary, &scenario.CreatedAt); err != nil {
			return nil, err
		}
		scenario.Towers = []ScenarioTower{}
		byID[scenario.ID] = len(out)
		out = append(out, scenario)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	towerRows, err := p.Pool.Query(ctx, `
		SELECT id::text, scenario_id::text, COALESCE(name, ''), COALESCE(height_mast_m, 0),
			COALESCE(radius_max_m, 0), COALESCE(height_rx_m, 0), COALESCE(active, FALSE),
			ST_X(geom), ST_Y(geom)
		FROM scenario_towers`)
	if err != nil {
		return nil, err
	}
	defer towerRows.Close()
	for towerRows.Next() {
		var tower ScenarioTower
		var scenarioID string
		if err := towerRows.Scan(&tower.ID, &scenarioID, &tower.Name, &tower.HeightMastM, &tower.RadiusMaxM,
			&tower.HeightRxM, &tower.Active, &tower.UTMX, &tower.UTMY); err != nil {
			return nil, err
		}
		if position, ok := byID[scenarioID]; ok {
			out[position].Towers = append(out[position].Towers, tower)
		}
	}
	return out, towerRows.Err()
}

// CreateScenario inserts a scenario and its towers.
func (p *Postgres) CreateScenario(ctx context.Context, in ScenarioCreate) (Scenario, error) {
	tx, err := p.Pool.Begin(ctx)
	if err != nil {
		return Scenario{}, err
	}
	defer tx.Rollback(ctx)

	id := NewUUID()
	summary := in.MetricsSummary
	if len(summary) == 0 {
		summary = []byte("null")
	}
	if !json.Valid(summary) {
		return Scenario{}, fmt.Errorf("metrics summary is not valid JSON")
	}
	var description *string
	if in.Description != "" {
		description = &in.Description
	}
	var createdAt time.Time
	if err := tx.QueryRow(ctx, `
		INSERT INTO scenarios (id, name, description, earth_curvature, metrics_summary)
		VALUES ($1, $2, $3, $4, $5) RETURNING created_at`,
		id, in.Name, description, in.EarthCurvature, summary).Scan(&createdAt); err != nil {
		return Scenario{}, err
	}
	for i := range in.Towers {
		in.Towers[i].ID = NewUUID()
		if _, err := tx.Exec(ctx, `
			INSERT INTO scenario_towers (id, scenario_id, name, height_mast_m, radius_max_m, height_rx_m, active, geom)
			VALUES ($1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_MakePoint($8, $9), 32720))`,
			in.Towers[i].ID, id, in.Towers[i].Name, in.Towers[i].HeightMastM, in.Towers[i].RadiusMaxM,
			in.Towers[i].HeightRxM, in.Towers[i].Active, in.Towers[i].UTMX, in.Towers[i].UTMY); err != nil {
			return Scenario{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Scenario{}, err
	}
	return Scenario{
		ID: id, Name: in.Name, Description: description, EarthCurvature: in.EarthCurvature,
		MetricsSummary: json.RawMessage(summary), CreatedAt: createdAt, Towers: in.Towers,
	}, nil
}

// DeleteScenario removes a scenario by UUID.
func (p *Postgres) DeleteScenario(ctx context.Context, id string) (bool, error) {
	tag, err := p.Pool.Exec(ctx, `DELETE FROM scenarios WHERE id = $1::uuid`, id)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() > 0, nil
}

// Building reads one building row.
func (p *Postgres) Building(ctx context.Context, id int) (Building, bool, error) {
	var building Building
	var levels *int32
	err := p.Pool.QueryRow(ctx, `
		SELECT id, name, height_m, levels, height_source, area_m2, ST_X(centroid), ST_Y(centroid)
		FROM buildings WHERE id = $1`, id).Scan(
		&building.ID, &building.Name, &building.HeightM, &levels, &building.HeightSource,
		&building.AreaM2, &building.CentroidX, &building.CentroidY)
	if errors.Is(err, pgx.ErrNoRows) {
		return Building{}, false, nil
	}
	if err != nil {
		return Building{}, false, err
	}
	if levels != nil {
		value := int(*levels)
		building.Levels = &value
	}
	return building, true, nil
}

// NewUUID returns a random RFC 4122 version 4 UUID.
func NewUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
