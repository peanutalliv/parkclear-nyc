/**
 * ParkSnap — Snaps NYC DOT parking signs onto official NYC Street Centerline
 * (CSCL, dataset inkn-q76z) roadbed polylines.
 *
 * Solves 3 real-world problems:
 *  1. Geocodes the ~37,000 current DOT signs with sign_x_coord = NULL
 *     (e.g., the North/Thursday side of Van Cortlandt Park South) using
 *     real intersection nodes + distance_from_intersection along the CSCL curve.
 *  2. Eliminates diagonal chords cutting across buildings/hospitals by tracing
 *     actual roadbed vertices and dropping corrupt outlier coordinates.
 *  3. Extends curb regulations cleanly along each blockface instead of leaving
 *     short disconnected stubs.
 */
(function (global) {
  'use strict';

  const BORO_BY_CODE = {
    '1': 'Manhattan',
    '2': 'Bronx',
    '3': 'Brooklyn',
    '4': 'Queens',
    '5': 'Staten Island',
  };

  const SUFFIX_MAP = {
    STREET: 'ST',
    STR: 'ST',
    AVENUE: 'AVE',
    AV: 'AVE',
    BOULEVARD: 'BLVD',
    BLV: 'BLVD',
    PLACE: 'PL',
    ROAD: 'RD',
    DRIVE: 'DR',
    COURT: 'CT',
    LANE: 'LN',
    PARKWAY: 'PKWY',
    PKY: 'PKWY',
    EXPRESSWAY: 'EXPY',
    SQUARE: 'SQ',
    TERRACE: 'TER',
    TERR: 'TER',
    CIRCLE: 'CIR',
    HIGHWAY: 'HWY',
    PLAZA: 'PLZ',
    ALLEY: 'ALY',
    NORTH: 'N',
    SOUTH: 'S',
    EAST: 'E',
    WEST: 'W',
    FORT: 'FT',
    SAINT: 'ST',
    MOUNT: 'MT',
    PARK: 'PARK',
    TURNPIKE: 'TPKE',
    CONCOURSE: 'CONCOURSE',
  };

  const DIR_PREFIXES = new Set(['N', 'S', 'E', 'W']);

  function normalizeStreet(raw) {
    if (!raw) return '';
    let s = String(raw).toUpperCase().trim();
    // Common NYC DOT <-> CSCL aliases
    s = s.replace(/\bAVENUE\s+OF\s+THE\s+AMERICAS\b/g, '6 AVE');
    s = s.replace(/\bSIXTH\s+AVE(NUE)?\b/g, '6 AVE');
    s = s.replace(/\bFIFTH\s+AVE(NUE)?\b/g, '5 AVE');
    s = s.replace(/\bFOURTH\s+AVE(NUE)?\b/g, '4 AVE');
    s = s.replace(/\bTHIRD\s+AVE(NUE)?\b/g, '3 AVE');
    s = s.replace(/\bSECOND\s+AVE(NUE)?\b/g, '2 AVE');
    s = s.replace(/\bFIRST\s+AVE(NUE)?\b/g, '1 AVE');
    s = s.replace(/\bSEVENTH\s+AVE(NUE)?\b/g, '7 AVE');
    s = s.replace(/\bEIGHTH\s+AVE(NUE)?\b/g, '8 AVE');
    s = s.replace(/\bNINTH\s+AVE(NUE)?\b/g, '9 AVE');
    s = s.replace(/\bTENTH\s+AVE(NUE)?\b/g, '10 AVE');
    s = s.replace(/\bELEVENTH\s+AVE(NUE)?\b/g, '11 AVE');
    s = s.replace(/\bTWELFTH\s+AVE(NUE)?\b/g, '12 AVE');
    s = s.replace(/\bLAGUARDIA\b/g, 'LA GUARDIA');
    s = s.replace(/\bMACDOUGAL\b/g, 'MAC DOUGAL');
    s = s.replace(/\bSEDGEWICK\b/g, 'SEDGWICK');
    s = s.replace(/\bST\.?\s+/g, 'SAINT ');
    s = s.replace(/\bFT\.?\s+/g, 'FORT ');
    s = s.replace(/\bMT\.?\s+/g, 'MOUNT ');
    s = s.replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1');
    s = s.replace(/[^A-Z0-9\s]/g, ' ');

    const tokens = s.split(/\s+/).filter(Boolean).map((tok) => SUFFIX_MAP[tok] || tok);
    return tokens.join('');
  }

  function looseStreetKey(raw) {
    // Same as normalizeStreet, also ignoring trailing ST/AVE/PL/RD/BLVD/DR/PKWY for fuzzy cross-street matches
    const n = normalizeStreet(raw);
    return n.replace(/(ST|AVE|BLVD|PL|RD|DR|CT|LN|PKWY|EXPY|SQ|TER|CIR|HWY|PLZ|ALY)$/, '');
  }

  function distM(lat1, lon1, lat2, lon2) {
    const cosL = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
    const dx = (lon2 - lon1) * 111320 * cosL;
    const dy = (lat2 - lat1) * 111050;
    return Math.hypot(dx, dy);
  }

  function computeCumDist(coords) {
    // coords: [[lon, lat], ...]
    const cum = [0];
    let total = 0;
    for (let i = 1; i < coords.length; i++) {
      total += distM(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
      cum.push(total);
    }
    return { cum, total };
  }

  function nodeKey(lon, lat) {
    // ~5.5m quantization to reliably join CSCL endpoints at intersections
    return `${Math.round(lat * 20000)},${Math.round(lon * 20000)}`;
  }

  function pointAtDist(coords, cum, targetDist) {
    if (coords.length === 0) return null;
    if (coords.length === 1 || targetDist <= 0) return coords[0];
    const total = cum[cum.length - 1];
    if (targetDist >= total) return coords[coords.length - 1];
    for (let i = 1; i < coords.length; i++) {
      if (targetDist <= cum[i]) {
        const segLen = cum[i] - cum[i - 1];
        const frac = segLen > 0 ? (targetDist - cum[i - 1]) / segLen : 0;
        return [
          coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * frac,
          coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * frac,
        ];
      }
    }
    return coords[coords.length - 1];
  }

  function slicePolyline(coords, cum, tStart, tEnd) {
    const total = cum[cum.length - 1];
    const a = Math.max(0, Math.min(total, tStart));
    const b = Math.max(0, Math.min(total, tEnd));
    if (b - a < 0.5) return null;

    const out = [pointAtDist(coords, cum, a)];
    for (let i = 1; i < coords.length - 1; i++) {
      if (cum[i] > a + 0.1 && cum[i] < b - 0.1) {
        out.push(coords[i]);
      }
    }
    out.push(pointAtDist(coords, cum, b));
    return out;
  }

  /**
   * Projects (lat, lon) onto polyline coords [[lon, lat], ...].
   * Returns { dist: perpendicular meters, t: distance along polyline meters, lon, lat }.
   */
  function projectOntoPolyline(lat, lon, coords, cum) {
    const cosL = Math.cos(lat * (Math.PI / 180));
    const mxPerLon = 111320 * cosL;
    const mxPerLat = 111050;

    let bestDist = Infinity;
    let bestT = 0;
    let bestPt = coords[0];

    for (let i = 1; i < coords.length; i++) {
      const x1 = (coords[i - 1][0] - lon) * mxPerLon;
      const y1 = (coords[i - 1][1] - lat) * mxPerLat;
      const x2 = (coords[i][0] - lon) * mxPerLon;
      const y2 = (coords[i][1] - lat) * mxPerLat;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const lenSq = dx * dx + dy * dy;
      let u = 0;
      if (lenSq > 0.0001) {
        u = Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / lenSq));
      }
      const px = x1 + u * dx;
      const py = y1 + u * dy;
      const d = Math.hypot(px, py);
      if (d < bestDist) {
        bestDist = d;
        const segLen = cum[i] - cum[i - 1];
        bestT = cum[i - 1] + u * segLen;
        bestPt = [
          coords[i - 1][0] + u * (coords[i][0] - coords[i - 1][0]),
          coords[i - 1][1] + u * (coords[i][1] - coords[i - 1][1]),
        ];
      }
    }

    return { dist: bestDist, t: bestT, lon: bestPt[0], lat: bestPt[1] };
  }

  /**
   * Builds a spatial + name + intersection graph index from CSCL road objects:
   * Each road: { id, boro, name, coords: [[lon,lat], ...] }
   */
  class RoadIndex {
    constructor() {
      this.roads = [];
      this.roadById = new Map();
      this.seenIds = new Set();
      // (boro|canon) -> Road[]
      this.byBoroCanon = new Map();
      // (boro|loose) -> Road[]
      this.byBoroLoose = new Map();
      // grid cell "la,lo" -> Road[]
      this.grid = new Map();
      // nodeKey -> Set<Road>
      this.nodeRoads = new Map();
      // nodeKey -> Set<canon>
      this.nodeNames = new Map();
      this.cellSize = 0.002; // ~200m cells
    }

    addRoad(id, boroCode, name, coords, trafdir) {
      if (!coords || coords.length < 2) return false;
      const key = `${id}`;
      if (this.seenIds.has(key)) return false;
      this.seenIds.add(key);

      const boro = BORO_BY_CODE[String(boroCode)] || String(boroCode || '');
      const canon = normalizeStreet(name);
      const loose = looseStreetKey(name);
      const { cum, total } = computeCumDist(coords);
      if (total < 4) return false;

      let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
      for (const [lo, la] of coords) {
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (lo < minLon) minLon = lo;
        if (lo > maxLon) maxLon = lo;
      }

      const road = {
        id: key,
        boro,
        name: name || '',
        canon,
        loose,
        trafdir: trafdir || '',
        coords,
        cum,
        total,
        minLat,
        maxLat,
        minLon,
        maxLon,
        nStart: nodeKey(coords[0][0], coords[0][1]),
        nEnd: nodeKey(coords[coords.length - 1][0], coords[coords.length - 1][1]),
      };

      this.roads.push(road);
      this.roadById.set(key, road);

      if (canon) {
        const bk = `${boro}|${canon}`;
        let list = this.byBoroCanon.get(bk);
        if (!list) { list = []; this.byBoroCanon.set(bk, list); }
        list.push(road);
      }
      if (loose) {
        const lk = `${boro}|${loose}`;
        let list = this.byBoroLoose.get(lk);
        if (!list) { list = []; this.byBoroLoose.set(lk, list); }
        list.push(road);
      }

      // Register in spatial grid
      const cs = this.cellSize;
      const r0 = Math.floor(minLat / cs);
      const r1 = Math.floor(maxLat / cs);
      const c0 = Math.floor(minLon / cs);
      const c1 = Math.floor(maxLon / cs);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const gk = `${r},${c}`;
          let arr = this.grid.get(gk);
          if (!arr) { arr = []; this.grid.set(gk, arr); }
          arr.push(road);
        }
      }

      // Register endpoints in intersection graph (also check 1-cell neighbors when querying)
      for (const nk of [road.nStart, road.nEnd]) {
        let rs = this.nodeRoads.get(nk);
        if (!rs) { rs = new Set(); this.nodeRoads.set(nk, rs); }
        rs.add(road);
        if (canon) {
          let ns = this.nodeNames.get(nk);
          if (!ns) { ns = new Set(); this.nodeNames.set(nk, ns); }
          ns.add(canon);
        }
      }
      return true;
    }

    getNearbyRoads(lat, lon, padCells) {
      const cs = this.cellSize;
      const r = Math.floor(lat / cs);
      const c = Math.floor(lon / cs);
      const pad = padCells || 1;
      const out = new Set();
      for (let rr = r - pad; rr <= r + pad; rr++) {
        for (let cc = c - pad; cc <= c + pad; cc++) {
          const arr = this.grid.get(`${rr},${cc}`);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) out.add(arr[i]);
        }
      }
      return out;
    }

    /**
     * Checks if a node touches a cross-street matching `crossName` (checks exact node + immediate neighbors for slight offsets).
     */
    nodeMatchesStreet(nk, targetCanon, targetLoose) {
      const [ri, ci] = nk.split(',').map(Number);
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const ns = this.nodeNames.get(`${ri + dr},${ci + dc}`);
          if (!ns) continue;
          for (const nm of ns) {
            if (nm === targetCanon) return true;
            if (targetLoose && looseStreetKey(nm) === targetLoose) return true;
            if (targetLoose.length >= 5 && (nm.includes(targetLoose) || looseStreetKey(nm).includes(targetLoose))) return true;
          }
        }
      }
      return false;
    }

    getRoadsForStreet(boro, rawName) {
      const canon = normalizeStreet(rawName);
      const loose = looseStreetKey(rawName);
      let list = this.byBoroCanon.get(`${boro}|${canon}`);
      if (list && list.length > 0) return list;
      list = this.byBoroLoose.get(`${boro}|${loose}`);
      return list || [];
    }

    /**
     * Snaps a coordinate-bearing sign onto its true CSCL roadbed polyline.
     * Returns { road, t, dist, lon, lat } or null if outlier (> maxDist).
     */
    snapPoint(lat, lon, boro, onStreet) {
      const canon = normalizeStreet(onStreet);
      const loose = looseStreetKey(onStreet);
      const nearby = this.getNearbyRoads(lat, lon, 1);
      if (nearby.size === 0) return null;

      let bestNamed = null;
      let bestLoose = null;
      let bestAny = null;

      for (const road of nearby) {
        if (boro && road.boro && road.boro !== boro) continue;
        // Fast bounding box reject (~70m pad)
        if (lat < road.minLat - 0.0007 || lat > road.maxLat + 0.0007 || lon < road.minLon - 0.0009 || lon > road.maxLon + 0.0009) {
          continue;
        }
        const p = projectOntoPolyline(lat, lon, road.coords, road.cum);
        if (p.dist > 60) continue;

        if (road.canon === canon) {
          if (!bestNamed || p.dist < bestNamed.dist) {
            bestNamed = { road, ...p };
          }
        } else if (loose && (road.loose === loose || (loose.length >= 6 && (road.loose.includes(loose) || loose.includes(road.loose))))) {
          if (!bestLoose || p.dist < bestLoose.dist) {
            bestLoose = { road, ...p };
          }
        }
        if (p.dist < 18 && (!bestAny || p.dist < bestAny.dist)) {
          bestAny = { road, ...p };
        }
      }

      if (bestNamed && bestNamed.dist <= 55) return bestNamed;
      if (bestLoose && bestLoose.dist <= 50) return bestLoose;
      if (bestAny && bestAny.dist <= 16) return bestAny;
      return null;
    }

    /**
     * Resolves a NULL-coordinate sign (e.g., Van Cortlandt Park South North side)
     * by tracing the real CSCL street polyline from `fromStreet` toward `toStreet`
     * by `distFt` feet!
     * Returns { road, t, lon, lat, path } or null.
     */
    locateNullSign(boro, onStreet, fromStreet, toStreet, distFt) {
      const candidates = this.getRoadsForStreet(boro, onStreet);
      if (candidates.length === 0) return null;

      const fCanon = normalizeStreet(fromStreet);
      const fLoose = looseStreetKey(fromStreet);
      const tCanon = normalizeStreet(toStreet);
      const tLoose = looseStreetKey(toStreet);

      // Find all road endpoints touching fromStreet and toStreet
      const startEntries = []; // { road, atStart: bool, node: nk }
      const endNodes = new Set();

      for (const r of candidates) {
        if (this.nodeMatchesStreet(r.nStart, fCanon, fLoose)) {
          startEntries.push({ road: r, atStart: true, node: r.nStart });
        }
        if (this.nodeMatchesStreet(r.nEnd, fCanon, fLoose)) {
          startEntries.push({ road: r, atStart: false, node: r.nEnd });
        }
        if (tCanon && this.nodeMatchesStreet(r.nStart, tCanon, tLoose)) {
          endNodes.add(r.nStart);
        }
        if (tCanon && this.nodeMatchesStreet(r.nEnd, tCanon, tLoose)) {
          endNodes.add(r.nEnd);
        }
      }

      if (startEntries.length === 0) {
        // Fallback when fromStreet is an unmapped highway ramp (e.g. Major Deegan Exit) or DEAD END:
        // try placing relative to toStreet if it exists in the street graph.
        if (tCanon && !(fCanon === tCanon)) {
          const revStarts = [];
          for (const r of candidates) {
            if (this.nodeMatchesStreet(r.nStart, tCanon, tLoose)) {
              revStarts.push({ road: r, atStart: true, node: r.nStart });
            }
            if (this.nodeMatchesStreet(r.nEnd, tCanon, tLoose)) {
              revStarts.push({ road: r, atStart: false, node: r.nEnd });
            }
          }
          if (revStarts.length > 0) {
            const best = revStarts.sort((a, b) => b.road.total - a.road.total)[0];
            const distM = Math.max(0, Number(distFt) || 0) * 0.3048;
            if (distM <= best.road.total * 1.15) {
              const clamped = Math.max(0, Math.min(best.road.total, best.road.total - distM));
              const t = best.atStart ? clamped : best.road.total - clamped;
              const pt = pointAtDist(best.road.coords, best.road.cum, t);
              return { road: best.road, t, lon: pt[0], lat: pt[1], dist: 0, chain: [{ road: best.road, forward: best.atStart }] };
            }
          }
        }
        return null;
      }

      // Helper: find neighboring segments on the same street connected at node `nk` (within 1 quantized cell)
      const candSet = new Set(candidates);
      const nextEdges = (nk, visitedRoadIds) => {
        const [ri, ci] = nk.split(',').map(Number);
        const edges = [];
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            const rs = this.nodeRoads.get(`${ri + dr},${ci + dc}`);
            if (!rs) continue;
            for (const nr of rs) {
              if (!candSet.has(nr) || visitedRoadIds.has(nr.id)) continue;
              const distStart = this.nodeDist(nk, nr.nStart);
              const distEnd = this.nodeDist(nk, nr.nEnd);
              if (distStart <= 1) edges.push({ road: nr, forward: true, outNode: nr.nEnd });
              else if (distEnd <= 1) edges.push({ road: nr, forward: false, outNode: nr.nStart });
            }
          }
        }
        return edges;
      };

      const isEndNode = (nk) => {
        if (endNodes.size === 0) return false;
        for (const en of endNodes) {
          if (this.nodeDist(nk, en) <= 1) return true;
        }
        return false;
      };

      // BFS along `onStreet` segments from startEntries to endNodes (up to 10 blocks)
      const targetMeters = Math.max(0, Number(distFt) || 0) * 0.3048;
      let chosenChain = null;

      if (endNodes.size > 0 && !(fCanon === tCanon)) {
        const queue = [];
        for (const se of startEntries) {
          const outNode = se.atStart ? se.road.nEnd : se.road.nStart;
          const step = { road: se.road, forward: se.atStart };
          if (isEndNode(outNode)) {
            chosenChain = [step];
            break;
          }
          queue.push({ chain: [step], node: outNode, visited: new Set([se.road.id]), len: se.road.total });
        }

        while (!chosenChain && queue.length > 0) {
          queue.sort((a, b) => a.len - b.len);
          const cur = queue.shift();
          if (cur.chain.length >= 12) continue;
          const edges = nextEdges(cur.node, cur.visited);
          for (const e of edges) {
            const nextChain = [...cur.chain, { road: e.road, forward: e.forward }];
            if (isEndNode(e.outNode)) {
              chosenChain = nextChain;
              break;
            }
            const nextVisited = new Set(cur.visited);
            nextVisited.add(e.road.id);
            queue.push({ chain: nextChain, node: e.outNode, visited: nextVisited, len: cur.len + e.road.total });
          }
        }
      }

      if (!chosenChain) {
        // Fallback: pick the single longest segment touching fromStreet
        const best = startEntries.sort((a, b) => b.road.total - a.road.total)[0];
        chosenChain = [{ road: best.road, forward: best.atStart }];
      }

      // Walk `targetMeters` along chosenChain to find exact (road, t)
      let remaining = targetMeters;
      for (const step of chosenChain) {
        if (remaining <= step.road.total || step === chosenChain[chosenChain.length - 1]) {
          const clamped = Math.max(0, Math.min(step.road.total, remaining));
          const t = step.forward ? clamped : step.road.total - clamped;
          const pt = pointAtDist(step.road.coords, step.road.cum, t);
          return { road: step.road, t, lon: pt[0], lat: pt[1], dist: 0, chain: chosenChain };
        }
        remaining -= step.road.total;
      }
      return null;
    }

    nodeDist(a, b) {
      const [ar, ac] = a.split(',').map(Number);
      const [br, bc] = b.split(',').map(Number);
      return Math.max(Math.abs(ar - br), Math.abs(ac - bc));
    }
  }

  /**
   * Canonicalizes a multi-vertex polyline [[lon, lat], ...] so that a POSITIVE
   * MapLibre `line-offset` ALWAYS shifts the entire line toward `side` ('N','S','E','W').
   */
  function canonicalizePolylineForRightOffset(coords, side) {
    if (!coords || coords.length < 2) return coords;
    const p1 = coords[0];
    const p2 = coords[coords.length - 1];
    const cosL = Math.cos(((p1[1] + p2[1]) / 2) * (Math.PI / 180));
    const dx = (p2[0] - p1[0]) * 111320 * cosL;
    const dy = (p2[1] - p1[1]) * 111050;
    const rx = dy;
    const ry = -dx;

    const target =
      side === 'N' ? [0, 1] :
      side === 'S' ? [0, -1] :
      side === 'E' ? [1, 0] :
      side === 'W' ? [-1, 0] : null;

    if (target && rx * target[0] + ry * target[1] < 0) {
      return [...coords].reverse();
    }
    return coords;
  }

  global.ParkSnap = {
    RoadIndex,
    normalizeStreet,
    looseStreetKey,
    computeCumDist,
    pointAtDist,
    slicePolyline,
    projectOntoPolyline,
    canonicalizePolylineForRightOffset,
    distM,
    BORO_BY_CODE,
  };
})(window);
