#!/usr/bin/env python3
"""
Fetches NYC Street Centerline (CSCL, dataset inkn-q76z) roadbed polylines
for all 10 preloaded neighborhoods + fetches NULL-coordinate DOT parking
signs (sign_x_coord IS NULL) for the streets in those neighborhoods so
ParkClear NYC snaps every curb directly to real curved streets from
first load with zero diagonal chords crossing buildings.
"""

import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

from fetch_snapshot import ZONES, IGNORE_SUBSTRINGS, is_relevant_sign

CSCL_API = "https://data.cityofnewyork.us/resource/inkn-q76z.json"
DOT_API = "https://data.cityofnewyork.us/resource/nfid-uabd.json"

BORO_NAME = {
    "1": "Manhattan",
    "2": "Bronx",
    "3": "Brooklyn",
    "4": "Queens",
    "5": "Staten Island",
}


def expand_dot_name(name):
    """Expands abbreviated CSCL street names (e.g. 'VAN CORTLANDT PARK S') to DOT style."""
    if not name:
        return []
    u = " ".join(name.upper().split())
    out = {u}
    repl = [
        (r"\bST$", "STREET"),
        (r"\bAVE$", "AVENUE"),
        (r"\bBLVD$", "BOULEVARD"),
        (r"\bPL$", "PLACE"),
        (r"\bRD$", "ROAD"),
        (r"\bDR$", "DRIVE"),
        (r"\bPKWY$", "PARKWAY"),
        (r"\bSQ$", "SQUARE"),
        (r"\bCT$", "COURT"),
        (r"\bLN$", "LANE"),
        (r"\bTER$", "TERRACE"),
        (r"\bS$", "SOUTH"),
        (r"\bN$", "NORTH"),
        (r"\bE$", "EAST"),
        (r"\bW$", "WEST"),
    ]
    exp = u
    for pat, sub in repl:
        exp = re.sub(pat, sub, exp)
    out.add(exp)
    # Also expand leading directional E/W/N/S
    exp2 = re.sub(r"^E\s+", "EAST ", exp)
    exp2 = re.sub(r"^W\s+", "WEST ", exp2)
    exp2 = re.sub(r"^N\s+", "NORTH ", exp2)
    exp2 = re.sub(r"^S\s+", "SOUTH ", exp2)
    out.add(exp2)
    # Also un-abbreviated prefix only
    exp3 = re.sub(r"^E\s+", "EAST ", u)
    exp3 = re.sub(r"^W\s+", "WEST ", u)
    exp3 = re.sub(r"^N\s+", "NORTH ", u)
    exp3 = re.sub(r"^S\s+", "SOUTH ", u)
    out.add(exp3)
    # Handle 6 AVE / AVENUE OF THE AMERICAS
    if re.search(r"\b6\s+(AVE|AVENUE)\b", u):
        out.add("AVENUE OF THE AMERICAS")
    return sorted(out)


def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "ParkClearNYC/1.0"})
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def main():
    out_dir = Path(__file__).parent
    roads = []
    seen_ids = set()
    names = []
    name_idx = {}
    boro_streets = {}  # boro -> set of DOT street names

    def intern(s):
        idx = name_idx.get(s)
        if idx is None:
            idx = len(names)
            name_idx[s] = idx
            names.append(s)
        return idx

    for zone_name, lat_min, lon_min, lat_max, lon_max, _ in ZONES:
        # Pad bbox slightly so block intersections at zone edges resolve cleanly
        pad = 0.0025
        where = (
            f"within_box(the_geom,{lat_max + pad:.5f},{lon_min - pad:.5f},"
            f"{lat_min - pad:.5f},{lon_max + pad:.5f}) AND rw_type IN ('1','3')"
        )
        params = urllib.parse.urlencode({
            "$select": "physicalid,boroughcode,full_street_name,stname_label,trafdir,the_geom",
            "$where": where,
            "$limit": "6000",
        })
        rows = fetch_json(f"{CSCL_API}?{params}")
        print(f"  CSCL {zone_name}: {len(rows)} road segments")
        for r in rows:
            geom = r.get("the_geom") or {}
            parts = geom.get("coordinates") or []
            pid = str(r.get("physicalid") or "")
            bcode = str(r.get("boroughcode") or "")
            sname = " ".join((r.get("full_street_name") or r.get("stname_label") or "").split())
            if not pid or not sname:
                continue
            bname = BORO_NAME.get(bcode, "")
            if bname:
                boro_streets.setdefault(bname, set())
                for alt in expand_dot_name(sname):
                    boro_streets[bname].add(alt)
            ni = intern(sname)
            for pi, part in enumerate(parts):
                rid = f"{pid}_{pi}"
                if rid in seen_ids or len(part) < 2:
                    continue
                seen_ids.add(rid)
                # Flatten [lon, lat, lon, lat, ...] rounded to 5 decimals (~1.1m) for tiny payload
                flat = []
                for lon, lat in part:
                    flat.append(round(lon, 5))
                    flat.append(round(lat, 5))
                roads.append([rid, bcode, ni, r.get("trafdir") or "", flat])

    payload = {
        "updated": "2026-12-24",
        "source": "NYC CSCL inkn-q76z",
        "names": names,
        "roads": roads,
    }
    js_path = out_dir.parent / "js" / "cscl-data.js"
    with open(js_path, "w", encoding="utf-8") as f:
        f.write("window.NYC_CSCL = ")
        json.dump(payload, f, separators=(",", ":"))
        f.write(";\n")
    print(f"Wrote {js_path} ({js_path.stat().st_size / (1024*1024):.2f} MB) | {len(roads)} polylines | {len(names)} names")

    # Fetch NULL-coordinate signs for all streets in our 10 preloaded neighborhoods
    null_signs = []
    seen_null = set()
    n_streets = []
    n_sidx = {}
    n_descs = []
    n_didx = {}

    def s_in(s):
        idx = n_sidx.get(s)
        if idx is None:
            idx = len(n_streets)
            n_sidx[s] = idx
            n_streets.append(s)
        return idx

    def d_in(s):
        idx = n_didx.get(s)
        if idx is None:
            idx = len(n_descs)
            n_didx[s] = idx
            n_descs.append(s)
        return idx

    for bname, sset in sorted(boro_streets.items()):
        slist = sorted(sset)
        # Batch 50 street names per request
        for i in range(0, len(slist), 50):
            batch = slist[i : i + 50]
            quoted = ",".join("'" + s.replace("'", "''") + "'" for s in batch)
            where = (
                f"record_type='Current' AND sign_x_coord IS NULL AND "
                f"borough='{bname}' AND on_street IN ({quoted}) AND sign_description IS NOT NULL"
            )
            params = urllib.parse.urlencode({
                "$select": "borough,on_street,from_street,to_street,side_of_street,distance_from_intersection,arrow_direction,sign_description",
                "$where": where,
                "$limit": "5000",
            })
            rows = fetch_json(f"{DOT_API}?{params}")
            for r in rows:
                desc = (r.get("sign_description") or "").strip()
                if not is_relevant_sign(desc):
                    continue
                on_st = " ".join((r.get("on_street") or "").split())
                fr_st = " ".join((r.get("from_street") or "").split())
                to_st = " ".join((r.get("to_street") or "").split())
                side = (r.get("side_of_street") or "").strip()[:1].upper()
                try:
                    dist = int(float(r.get("distance_from_intersection") or 0))
                except ValueError:
                    dist = 0
                arrow = (r.get("arrow_direction") or "").strip()[:1].upper()
                clean = desc.split("(SUPERSEDES")[0].split("(SUPERSEDED")[0].strip()
                key = (bname, on_st, fr_st, to_st, side, dist, clean)
                if key in seen_null:
                    continue
                seen_null.add(key)
                null_signs.append([
                    bname, s_in(on_st), s_in(fr_st), s_in(to_st),
                    side, dist, arrow, d_in(clean),
                ])
        print(f"  Null-coord signs in {bname}: running total {len(null_signs)}")

    null_js = out_dir.parent / "js" / "null-signs-data.js"
    with open(null_js, "w", encoding="utf-8") as f:
        f.write("window.NYC_NULL_SIGNS = ")
        json.dump({"streets": n_streets, "descs": n_descs, "signs": null_signs}, f, separators=(",", ":"))
        f.write(";\n")
    print(f"Wrote {null_js} ({null_js.stat().st_size / 1024:.1f} KB) | {len(null_signs)} recovered null-coord signs")


if __name__ == "__main__":
    main()
