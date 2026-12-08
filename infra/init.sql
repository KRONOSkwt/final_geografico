BEGIN;

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE buildings (
    id SERIAL PRIMARY KEY,
    external_id TEXT,
    name TEXT,
    height_m REAL NOT NULL CHECK (height_m > 0 AND height_m <= 120),
    levels INT,
    height_source TEXT NOT NULL,
    area_m2 REAL NOT NULL CHECK (area_m2 > 0),
    grid_row SMALLINT NOT NULL CHECK (grid_row BETWEEN 0 AND 959),
    grid_col SMALLINT NOT NULL CHECK (grid_col BETWEEN 0 AND 959),
    geom GEOMETRY(MultiPolygon, 32720) NOT NULL,
    centroid GEOMETRY(Point, 32720) NOT NULL
);

CREATE TABLE roads (
    id SERIAL PRIMARY KEY,
    name TEXT,
    road_class TEXT,
    geom GEOMETRY(MultiLineString, 32720) NOT NULL
);

CREATE TABLE hydrography (
    id SERIAL PRIMARY KEY,
    name TEXT,
    waterway_type TEXT,
    geom GEOMETRY(Geometry, 32720) NOT NULL
);

CREATE TABLE population_grid (
    id SERIAL PRIMARY KEY,
    cell_code TEXT,
    population REAL NOT NULL CHECK (population >= 0 AND population < 'Infinity'::REAL),
    area_m2 REAL NOT NULL CHECK (area_m2 > 0),
    source TEXT,
    geom GEOMETRY(MultiPolygon, 32720) NOT NULL
);

CREATE TABLE categories (
    id SERIAL PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    color_hex TEXT NOT NULL,
    icon_name TEXT NOT NULL
);

CREATE TABLE places (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    category_id INT NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
    description TEXT NOT NULL,
    useful_data TEXT NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    elev_msnm REAL NOT NULL DEFAULT 1850.0,
    geom GEOMETRY(Point, 32720) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE place_seed_registry (
    seed_key   TEXT PRIMARY KEY,
    place_id   INT UNIQUE REFERENCES places (id) ON DELETE SET NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE scenarios (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    earth_curvature BOOLEAN DEFAULT TRUE,
    metrics_summary JSONB,
    created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE scenario_towers (
    id UUID PRIMARY KEY,
    scenario_id UUID NOT NULL REFERENCES scenarios (id) ON DELETE CASCADE,
    name TEXT,
    height_mast_m REAL,
    radius_max_m REAL,
    height_rx_m REAL,
    active BOOLEAN,
    geom GEOMETRY(Point, 32720) NOT NULL
);

CREATE TABLE dataset_state (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
    dataset_id TEXT NOT NULL
);

CREATE INDEX buildings_geom_gist ON buildings USING GIST (geom);
CREATE INDEX buildings_centroid_gist ON buildings USING GIST (centroid);
CREATE INDEX roads_geom_gist ON roads USING GIST (geom);
CREATE INDEX hydrography_geom_gist ON hydrography USING GIST (geom);
CREATE INDEX population_grid_geom_gist ON population_grid USING GIST (geom);
CREATE INDEX idx_places_geom ON places USING GIST (geom);
CREATE INDEX idx_places_category ON places (category_id);
CREATE INDEX scenario_towers_geom_gist ON scenario_towers USING GIST (geom);
CREATE INDEX scenario_towers_scenario_id ON scenario_towers (scenario_id);

COMMIT;
