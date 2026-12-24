/**
 * Exact NAD83 / New York Long Island (EPSG:2263, US survey feet) <-> WGS84
 * Lambert Conformal Conic projection + perpendicular curb offset helpers.
 */
(function (global) {
  'use strict';

  const A = 6378137.0;
  const F = 1.0 / 298.257222101;
  const E = Math.sqrt(2 * F - F * F);
  const LAT1 = (40 + 40 / 60.0) * (Math.PI / 180);
  const LAT2 = (41 + 2 / 60.0) * (Math.PI / 180);
  const LAT0 = (40 + 10 / 60.0) * (Math.PI / 180);
  const LON0 = -74.0 * (Math.PI / 180);
  const FT_US = 1200.0 / 3937.0;
  const E0 = 984250.0 * FT_US;
  const N0 = 0.0;

  function mVal(phi) {
    return Math.cos(phi) / Math.sqrt(1 - Math.pow(E * Math.sin(phi), 2));
  }

  function tVal(phi) {
    const s = E * Math.sin(phi);
    return Math.tan(Math.PI / 4 - phi / 2) / Math.pow((1 - s) / (1 + s), E / 2);
  }

  const M1 = mVal(LAT1);
  const M2 = mVal(LAT2);
  const T1 = tVal(LAT1);
  const T2 = tVal(LAT2);
  const T0 = tVal(LAT0);
  const N = (Math.log(M1) - Math.log(M2)) / (Math.log(T1) - Math.log(T2));
  const F_VAL = M1 / (N * Math.pow(T1, N));
  const RHO0 = A * F_VAL * Math.pow(T0, N);

  function epsg2263ToWgs84(xFt, yFt) {
    const easting = Number(xFt) * FT_US;
    const northing = Number(yFt) * FT_US;
    const dx = easting - E0;
    const dy = RHO0 - (northing - N0);
    const rho = Math.hypot(dx, dy) * (N >= 0 ? 1 : -1);
    const t = Math.pow(rho / (A * F_VAL), 1.0 / N);
    const theta = Math.atan2(dx, dy);
    const lon = LON0 + theta / N;
    let phi = Math.PI / 2 - 2 * Math.atan(t);
    for (let i = 0; i < 8; i++) {
      const s = E * Math.sin(phi);
      phi = Math.PI / 2 - 2 * Math.atan(t * Math.pow((1 - s) / (1 + s), E / 2));
    }
    return {
      lat: (phi * 180) / Math.PI,
      lon: (lon * 180) / Math.PI,
    };
  }

  function wgs84ToEpsg2263(latDeg, lonDeg) {
    const phi = (latDeg * Math.PI) / 180;
    const lam = (lonDeg * Math.PI) / 180;
    const t = tVal(phi);
    const rho = A * F_VAL * Math.pow(t, N);
    const theta = N * (lam - LON0);
    const easting = E0 + rho * Math.sin(theta);
    const northing = N0 + RHO0 - rho * Math.cos(theta);
    return {
      x: easting / FT_US,
      y: northing / FT_US,
    };
  }

  const M_PER_LAT = 111050;
  function mPerLon(lat) {
    return 111320 * Math.cos((lat * Math.PI) / 180);
  }

  function distMeters(lat1, lon1, lat2, lon2) {
    const dx = (lon2 - lon1) * mPerLon((lat1 + lat2) / 2);
    const dy = (lat2 - lat1) * M_PER_LAT;
    return Math.hypot(dx, dy);
  }

  /**
   * Offsets a point/polyline perpendicular to the street toward `side` ('N','S','E','W')
   * so opposing sides of the same street never draw directly on top of each other.
   */
  function sideOffsetLatLng(lat, lon, side, dirLat, dirLon, meters) {
    const cosL = Math.cos((lat * Math.PI) / 180);
    const mx = dirLon * 111320 * cosL;
    const my = dirLat * M_PER_LAT;
    const len = Math.hypot(mx, my);

    let nx = 0;
    let ny = 0;

    if (len > 0.0001) {
      // Two unit perpendiculars in local meters
      const p1x = -my / len;
      const p1y = mx / len;
      const p2x = -p1x;
      const p2y = -p1y;

      const target =
        side === 'N' ? [0, 1] :
        side === 'S' ? [0, -1] :
        side === 'E' ? [1, 0] :
        side === 'W' ? [-1, 0] : null;

      if (target) {
        const d1 = p1x * target[0] + p1y * target[1];
        const d2 = p2x * target[0] + p2y * target[1];
        if (d1 >= d2) {
          nx = p1x;
          ny = p1y;
        } else {
          nx = p2x;
          ny = p2y;
        }
      } else {
        nx = p1x;
        ny = p1y;
      }
    } else {
      if (side === 'N') ny = 1;
      else if (side === 'S') ny = -1;
      else if (side === 'E') nx = 1;
      else if (side === 'W') nx = -1;
    }

    return [
      lat + (ny * meters) / M_PER_LAT,
      lon + (nx * meters) / (111320 * cosL),
    ];
  }

  function formatBorough(code, lat) {
    if (!code) return 'NYC';
    if (code === 'Manhattan' || code === 'Brooklyn' || code === 'Bronx' || code === 'Queens' || code === 'Staten Island') {
      return code;
    }
    if (code === 'Ma') return 'Manhattan';
    if (code === 'Qu') return 'Queens';
    if (code === 'St') return 'Staten Island';
    if (code === 'Br') return lat && lat < 40.76 ? 'Brooklyn' : 'Bronx';
    return code;
  }

  global.ParkGeo = {
    epsg2263ToWgs84,
    wgs84ToEpsg2263,
    distMeters,
    sideOffsetLatLng,
    mPerLon,
    M_PER_LAT,
    formatBorough,
  };
})(window);
