// Package geodesy implements the WGS84 <-> UTM zone 20S (EPSG:32720) conversions
// with no external dependencies, using the standard Transverse Mercator formulas.
package geodesy

import "math"

const (
	// WGS84 ellipsoid.
	semiMajorAxis = 6378137.0
	flattening    = 1.0 / 298.257223563

	// UTM zone 20S parameters.
	centralMeridianDeg = -63.0
	scaleFactor        = 0.9996
	falseEasting       = 500000.0
	falseNorthing      = 10000000.0
)

// Forward projects WGS84 longitude/latitude (degrees) to UTM 20S easting/northing.
func Forward(lonDeg, latDeg float64) (easting, northing float64) {
	e2 := flattening * (2.0 - flattening)
	ep2 := e2 / (1.0 - e2)

	lon := lonDeg * math.Pi / 180.0
	lat := latDeg * math.Pi / 180.0
	lon0 := centralMeridianDeg * math.Pi / 180.0

	n := semiMajorAxis / math.Sqrt(1.0-e2*math.Sin(lat)*math.Sin(lat))
	tt := math.Tan(lat) * math.Tan(lat)
	c := ep2 * math.Cos(lat) * math.Cos(lat)
	a := (lon - lon0) * math.Cos(lat)

	m := semiMajorAxis * ((1.0-e2/4.0-3.0*e2*e2/64.0-5.0*e2*e2*e2/256.0)*lat -
		(3.0*e2/8.0+3.0*e2*e2/32.0+45.0*e2*e2*e2/1024.0)*math.Sin(2.0*lat) +
		(15.0*e2*e2/256.0+45.0*e2*e2*e2/1024.0)*math.Sin(4.0*lat) -
		(35.0*e2*e2*e2/3072.0)*math.Sin(6.0*lat))

	easting = scaleFactor*n*(a+(1.0-tt+c)*math.Pow(a, 3)/6.0+
		(5.0-18.0*tt+tt*tt+72.0*c-58.0*ep2)*math.Pow(a, 5)/120.0) + falseEasting
	northing = scaleFactor * (m + n*math.Tan(lat)*(a*a/2.0+
		(5.0-tt+9.0*c+4.0*c*c)*math.Pow(a, 4)/24.0+
		(61.0-58.0*tt+tt*tt+600.0*c-330.0*ep2)*math.Pow(a, 6)/720.0))
	if lat < 0 {
		northing += falseNorthing
	}
	return easting, northing
}

// Inverse projects UTM 20S easting/northing back to WGS84 longitude/latitude.
func Inverse(easting, northing float64) (lonDeg, latDeg float64) {
	e2 := flattening * (2.0 - flattening)
	ep2 := e2 / (1.0 - e2)
	e1 := (1.0 - math.Sqrt(1.0-e2)) / (1.0 + math.Sqrt(1.0-e2))

	x := easting - falseEasting
	// EPSG:32720 is a fixed southern-hemisphere zone: the false northing is always applied.
	y := northing - falseNorthing

	m := y / scaleFactor
	mu := m / (semiMajorAxis * (1.0 - e2/4.0 - 3.0*e2*e2/64.0 - 5.0*e2*e2*e2/256.0))

	phi1 := mu + (3.0*e1/2.0-27.0*math.Pow(e1, 3)/32.0)*math.Sin(2.0*mu) +
		(21.0*e1*e1/16.0-55.0*math.Pow(e1, 4)/32.0)*math.Sin(4.0*mu) +
		(151.0*math.Pow(e1, 3)/96.0)*math.Sin(6.0*mu) +
		(1097.0*math.Pow(e1, 4)/512.0)*math.Sin(8.0*mu)

	c1 := ep2 * math.Cos(phi1) * math.Cos(phi1)
	t1 := math.Tan(phi1) * math.Tan(phi1)
	n1 := semiMajorAxis / math.Sqrt(1.0-e2*math.Sin(phi1)*math.Sin(phi1))
	r1 := semiMajorAxis * (1.0 - e2) / math.Pow(1.0-e2*math.Sin(phi1)*math.Sin(phi1), 1.5)
	d := x / (n1 * scaleFactor)

	lat := phi1 - (n1*math.Tan(phi1)/r1)*(d*d/2.0-
		(5.0+3.0*t1+10.0*c1-4.0*c1*c1-9.0*ep2)*math.Pow(d, 4)/24.0+
		(61.0+90.0*t1+298.0*c1+45.0*t1*t1-252.0*ep2-3.0*c1*c1)*math.Pow(d, 6)/720.0)
	lon := (d-(1.0+2.0*t1+c1)*math.Pow(d, 3)/6.0+
		(5.0-2.0*c1+28.0*t1-3.0*c1*c1+8.0*ep2+24.0*t1*t1)*math.Pow(d, 5)/120.0) / math.Cos(phi1)

	return (centralMeridianDeg*math.Pi/180.0 + lon) * 180.0 / math.Pi, lat * 180.0 / math.Pi
}
