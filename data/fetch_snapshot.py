#!/usr/bin/env python3
"""
Fetches real current NYC DOT Parking Regulation Locations and Signs
from NYC Open Data (dataset nfid-uabd), converts EPSG:2263 -> WGS84,
filters non-regulatory informational panels, and outputs a compact
snapshot for instant app startup across all 5 boroughs.
"""

import json
import math
import urllib.parse
import urllib.request
from pathlib import Path

API_BASE = "https://data.cityofnewyork.us/resource/nfid-uabd.json"

# EPSG:2263 (NAD83 / New York Long Island, US survey feet) constants
A = 6378137.0
F = 1.0 / 298.257222101
E = math.sqrt(2 * F - F * F)
LAT1 = math.radians(40 + 40 / 60.0)
LAT2 = math.radians(41 + 2 / 60.0)
LAT0 = math.radians(40 + 10 / 60.0)
LON0 = math.radians(-74.0)
FT_US = 1200.0 / 3937.0
E0 = 984250.0 * FT_US
N0 = 0.0


def _m(phi):
    return math.cos(phi) / math.sqrt(1 - (E * math.sin(phi)) ** 2)


def _t(phi):
    s = E * math.sin(phi)
    return math.tan(math.pi / 4 - phi / 2) / (((1 - s) / (1 + s)) ** (E / 2))


_M1, _M2 = _m(LAT1), _m(LAT2)
_T1, _T2, _T0 = _t(LAT1), _t(LAT2), _t(LAT0)
_N = (math.log(_M1) - math.log(_M2)) / (math.log(_T1) - math.log(_T2))
_F_VAL = _M1 / (_N * (_T1 ** _N))
_RHO0 = A * _F_VAL * (_T0 ** _N)


def epsg2263_to_wgs84(x_ft, y_ft):
    easting = float(x_ft) * FT_US
    northing = float(y_ft) * FT_US
    dx = easting - E0
    dy = _RHO0 - (northing - N0)
    rho = math.copysign(math.hypot(dx, dy), _N)
    t = (rho / (A * _F_VAL)) ** (1.0 / _N)
    theta = math.atan2(dx, dy)
    lon = LON0 + theta / _N
    phi = math.pi / 2 - 2 * math.atan(t)
    for _ in range(8):
        s = E * math.sin(phi)
        phi = math.pi / 2 - 2 * math.atan(t * (((1 - s) / (1 + s)) ** (E / 2)))
    return round(math.degrees(phi), 6), round(math.degrees(lon), 6)


def wgs84_to_epsg2263(lat_deg, lon_deg):
    phi = math.radians(lat_deg)
    lam = math.radians(lon_deg)
    t = _t(phi)
    rho = A * _F_VAL * (t ** _N)
    theta = _N * (lam - LON0)
    easting = E0 + rho * math.sin(theta)
    northing = N0 + _RHO0 - rho * math.cos(theta)
    return easting / FT_US, northing / FT_US


# Representative NYC neighborhoods across all 5 boroughs: (name, lat_min, lon_min, lat_max, lon_max, limit)
ZONES = [
    # SoHo / West Village / Greenwich Village / NoHo / Nolita / LES (100% complete)
    ("Lower Manhattan / SoHo & Village", 40.7175, -74.0095, 40.7375, -73.9845, 12000),
    # Midtown (Chelsea / Herald Sq / Bryant Park / Flatiron / Murray Hill)
    ("Midtown", 40.7420, -73.9960, 40.7590, -73.9720, 12000),
    # Upper West Side (W 72 - W 86)
    ("Upper West Side", 40.7755, -73.9860, 40.7895, -73.9685, 5000),
    # Upper East Side (E 74 - E 88)
    ("Upper East Side", 40.7695, -73.9655, 40.7825, -73.9480, 5000),
    # Williamsburg / Greenpoint border
    ("Williamsburg", 40.7065, -73.9675, 40.7225, -73.9465, 6000),
    # Park Slope
    ("Park Slope", 40.6675, -73.9875, 40.6805, -73.9715, 4000),
    # Downtown Brooklyn / Cobble Hill / DUMBO
    ("Downtown Brooklyn", 40.6880, -73.9970, 40.7050, -73.9790, 6000),
    # Astoria, Queens
    ("Astoria", 40.7575, -73.9330, 40.7715, -73.9135, 5000),
    # Fordham, Bronx
    ("Bronx - Fordham", 40.8555, -73.9035, 40.8675, -73.8885, 4000),
    # St. George, Staten Island
    ("St. George", 40.6375, -74.0845, 40.6485, -74.0705, 2500),
]

IGNORE_SUBSTRINGS = (
    "PAY-BY-CELL",
    "DESTINATION PANEL",
    "ROUTE PANEL",
    "BOTTOM LOCATION PANEL",
    "USE AS EXAMPLE",
    "SHARED E-SCOOTER",
    "DESCRIPTION NOT AVAILABLE",
    "BIKE LANE",
    "BIKE ROUTE",
    "ONE WAY",
    "DO NOT ENTER",
    "SPEED LIMIT",
    "PEDESTRIAN",
    "CROSSWALK",
)


def is_relevant_sign(desc):
    if not desc:
        return False
    u = desc.upper().strip()
    if len(u) < 4:
        return False
    for bad in IGNORE_SUBSTRINGS:
        if bad in u:
            return False
    return True


def fetch_zone(name, lat_min, lon_min, lat_max, lon_max, limit):
    x1, y1 = wgs84_to_epsg2263(lat_min, lon_min)
    x2, y2 = wgs84_to_epsg2263(lat_max, lon_max)
    xmin, xmax = min(x1, x2), max(x1, x2)
    ymin, ymax = min(y1, y2), max(y1, y2)

    where = (
        f"record_type='Current' AND "
        f"sign_x_coord >= {xmin:.0f} AND sign_x_coord <= {xmax:.0f} AND "
        f"sign_y_coord >= {ymin:.0f} AND sign_y_coord <= {ymax:.0f} AND "
        f"sign_description IS NOT NULL"
    )
    select = (
        "borough,on_street,from_street,to_street,side_of_street,"
        "distance_from_intersection,arrow_direction,sign_x_coord,sign_y_coord,"
        "sign_description"
    )
    params = urllib.parse.urlencode({
        "$select": select,
        "$where": where,
        "$limit": str(limit),
    })
    url = f"{API_BASE}?{params}"
    req = urllib.request.Request(url, headers={"User-Agent": "ParkClearNYC/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        rows = json.loads(resp.read().decode("utf-8"))
    print(f"  {name}: fetched {len(rows)} raw rows")
    return rows


def main():
    out_dir = Path(__file__).parent
    out_dir.mkdir(parents=True, exist_ok=True)

    seen = set()
    streets = []
    street_idx = {}
    descs = []
    desc_idx = {}
    compact = []

    def intern_street(s):
        idx = street_idx.get(s)
        if idx is None:
            idx = len(streets)
            street_idx[s] = idx
            streets.append(s)
        return idx

    def intern_desc(d):
        idx = desc_idx.get(d)
        if idx is None:
            idx = len(descs)
            desc_idx[d] = idx
            descs.append(d)
        return idx

    for zone in ZONES:
        rows = fetch_zone(*zone)
        for r in rows:
            desc = (r.get("sign_description") or "").strip()
            if not is_relevant_sign(desc):
                continue
            x = r.get("sign_x_coord")
            y = r.get("sign_y_coord")
            if not x or not y:
                continue
            try:
                lat, lon = epsg2263_to_wgs84(x, y)
            except Exception:
                continue
            if not (40.48 <= lat <= 40.93 and -74.27 <= lon <= -73.68):
                continue

            borough = (r.get("borough") or "").strip()
            on_st = " ".join((r.get("on_street") or "").split())
            from_st = " ".join((r.get("from_street") or "").split())
            to_st = " ".join((r.get("to_street") or "").split())
            side = (r.get("side_of_street") or "").strip()[:1].upper()
            try:
                dist = int(float(r.get("distance_from_intersection") or 0))
            except ValueError:
                dist = 0
            arrow = (r.get("arrow_direction") or "").strip()[:1].upper()

            clean_desc = desc.split("(SUPERSEDES")[0].split("(SUPERSEDED")[0].strip()
            # Keep 5 decimal places (~1.1m precision) for compactness
            rlat = round(lat, 5)
            rlon = round(lon, 5)

            key = (borough, on_st, from_st, to_st, side, dist, rlat, rlon, clean_desc)
            if key in seen:
                continue
            seen.add(key)

            b_code = borough[:2] if borough else ""
            # Compact tuple: [lat, lon, b_code, on_i, from_i, to_i, side, dist, arrow, desc_i]
            compact.append([
                rlat, rlon, b_code,
                intern_street(on_st), intern_street(from_st), intern_street(to_st),
                side, dist, arrow, intern_desc(clean_desc)
            ])

    payload = {
        "updated": "2026-12-23",
        "source": "NYC DOT nfid-uabd",
        "streets": streets,
        "descs": descs,
        "signs": compact,
    }
    print(f"Total unique signs: {len(compact)} | unique streets: {len(streets)} | unique descs: {len(descs)}")
    json_path = out_dir / "nyc_snapshot.json"
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(payload, f, separators=(",", ":"))

    js_path = out_dir.parent / "js" / "snapshot-data.js"
    js_path.parent.mkdir(parents=True, exist_ok=True)
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.NYC_SNAPSHOT = ")
        json.dump(payload, f, separators=(",", ":"))
        f.write(";\n")

    size_mb = js_path.stat().st_size / (1024 * 1024)
    print(f"Wrote {js_path} ({size_mb:.2f} MB)")


if __name__ == "__main__":
    main()
