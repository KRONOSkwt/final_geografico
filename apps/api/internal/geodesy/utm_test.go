package geodesy

import (
	"math"
	"testing"
)

func TestForwardMatchesPublishedOrigin(t *testing.T) {
	// Ground truth from data/processed/spatial_config.json (produced by pyproj):
	// lon -64.7343, lat -21.5339 -> origin_utm_x 320384.8353, origin_utm_y 7617764.3144.
	easting, northing := Forward(-64.7343, -21.5339)
	if math.Abs(easting-320384.8353) > 0.5 {
		t.Fatalf("easting = %v, want ~320384.8353", easting)
	}
	if math.Abs(northing-7617764.3144) > 0.5 {
		t.Fatalf("northing = %v, want ~7617764.3144", northing)
	}
}

func TestRoundTrip(t *testing.T) {
	points := [][2]float64{
		{-64.7343, -21.5339},
		{-64.782, -21.588},
		{-64.666, -21.48},
		{-64.70, -21.52},
	}
	for _, p := range points {
		e, n := Forward(p[0], p[1])
		lon, lat := Inverse(e, n)
		if math.Abs(lon-p[0]) > 1e-9 || math.Abs(lat-p[1]) > 1e-9 {
			t.Fatalf("round trip %v -> %v,%v", p, lon, lat)
		}
	}
}
