/**
 * ParkClear NYC — Simple Color-Coded New York City Parking Map
 * Vector Map Engine: MapLibre GL JS + OpenFreeMap (Apple/Google Maps style, zero API key)
 * Data: Official NYC DOT Parking Regulation Locations and Signs (nfid-uabd)
 *       & Official 2026–2027 NYC DOT ASP Suspension Calendar.
 */
(function () {
  'use strict';

  const API_URL = 'https://data.cityofnewyork.us/resource/nfid-uabd.json';
  const GEOSEARCH_URL = 'https://geosearch.planninglabs.nyc/v2/autocomplete';
  const STYLE_URLS = {
    bright: 'https://tiles.openfreemap.org/styles/bright',
    minimal: 'https://tiles.openfreemap.org/styles/positron',
  };

  // [lon, lat] for MapLibre GL
  const DEFAULT_CENTER = [-73.9968, 40.7274]; // SoHo / Greenwich Village / Bleecker St
  const DEFAULT_ZOOM = 16.0;
  const MIN_CURB_ZOOM = 13.5;
  const LIVE_FETCH_ZOOM = 14.5;

  const COLOR_THEMES = {
    emerald: {
      name: 'Emerald Green',
      free: '#10B981',
      freeSoft: '#ECFDF5',
      freeDark: '#047857',
      meter: '#F59E0B',
      meterSoft: '#FFFBEB',
      meterDark: '#B45309',
      banned: '#EF4444',
      bannedSoft: '#FEF2F2',
      bannedDark: '#B91C1C',
    },
    blue: {
      name: 'Sky Blue',
      free: '#0284C7',
      freeSoft: '#F0F9FF',
      freeDark: '#0369A1',
      meter: '#EA580C',
      meterSoft: '#FFF7ED',
      meterDark: '#C2410C',
      banned: '#DC2626',
      bannedSoft: '#FEF2F2',
      bannedDark: '#991B1B',
    },
    teal: {
      name: 'Ocean Teal',
      free: '#0D9488',
      freeSoft: '#F0FDFA',
      freeDark: '#0F766E',
      meter: '#F59E0B',
      meterSoft: '#FFFBEB',
      meterDark: '#B45309',
      banned: '#EF4444',
      bannedSoft: '#FEF2F2',
      bannedDark: '#B91C1C',
    },
    indigo: {
      name: 'Royal Indigo',
      free: '#4F46E5',
      freeSoft: '#EEF2FF',
      freeDark: '#3730A3',
      meter: '#F59E0B',
      meterSoft: '#FFFBEB',
      meterDark: '#B45309',
      banned: '#EF4444',
      bannedSoft: '#FEF2F2',
      bannedDark: '#B91C1C',
    },
    magenta: {
      name: 'Bright Pink',
      free: '#DB2777',
      freeSoft: '#FDF2F8',
      freeDark: '#9D174D',
      meter: '#F59E0B',
      meterSoft: '#FFFBEB',
      meterDark: '#B45309',
      banned: '#B91C1B',
      bannedSoft: '#FEF2F2',
      bannedDark: '#7F1D1D',
    },
  };

  const QUICK_PLACES = [
    { label: 'SoHo & Greenwich Village', sub: 'Manhattan', lat: 40.7274, lon: -73.9968, zoom: 16.0 },
    { label: 'Midtown / Flatiron', sub: 'Manhattan', lat: 40.7485, lon: -73.9845, zoom: 16.0 },
    { label: 'Upper West Side (W 79th)', sub: 'Manhattan', lat: 40.7825, lon: -73.9775, zoom: 16.0 },
    { label: 'Upper East Side (E 82nd)', sub: 'Manhattan', lat: 40.7765, lon: -73.9565, zoom: 16.0 },
    { label: 'Williamsburg', sub: 'Brooklyn', lat: 40.7145, lon: -73.9570, zoom: 16.0 },
    { label: 'Park Slope', sub: 'Brooklyn', lat: 40.6735, lon: -73.9800, zoom: 16.0 },
    { label: 'Downtown Brooklyn / DUMBO', sub: 'Brooklyn', lat: 40.6950, lon: -73.9885, zoom: 16.0 },
    { label: 'Astoria', sub: 'Queens', lat: 40.7645, lon: -73.9235, zoom: 16.0 },
    { label: 'Fordham', sub: 'Bronx', lat: 40.8615, lon: -73.8965, zoom: 16.0 },
    { label: 'St. George', sub: 'Staten Island', lat: 40.6430, lon: -74.0770, zoom: 16.0 },
  ];

  // App state
  const state = {
    theme: loadPref('parkclear_theme', 'emerald'),
    mapStyle: loadPref('parkclear_map_style', 'bright'),
    useNow: true,
    customDate: ParkCalendar.getNowInNYC(),
    vehicle: 'passenger',
    emergencySuspended: false,
    visible: { free: true, meter: true, banned: true },
    freeOnly: false,
    selectedSegmentId: null,
    selectedSegmentKey: null,
    hintDismissed: false,
    rawSignKeys: new Set(),
    streetDirs: new Map(),
    blockPairDirs: new Map(),
    segments: [],
    segmentById: new Map(),
    fetchedCells: new Set(),
    preloadedBounds: [
      [40.7175, -74.0095, 40.7375, -73.9845],
      [40.7420, -73.9960, 40.7590, -73.9720],
      [40.7755, -73.9860, 40.7895, -73.9685],
      [40.7695, -73.9655, 40.7825, -73.9480],
      [40.7065, -73.9675, 40.7225, -73.9465],
      [40.6675, -73.9875, 40.6805, -73.9715],
      [40.6880, -73.9970, 40.7050, -73.9790],
      [40.7575, -73.9330, 40.7715, -73.9135],
      [40.8555, -73.9035, 40.8675, -73.8885],
      [40.6375, -74.0845, 40.6485, -74.0705],
    ],
    fetchingCount: 0,
    styleReady: false,
  };

  function loadPref(k, fallback) {
    try {
      return localStorage.getItem(k) || fallback;
    } catch {
      return fallback;
    }
  }

  function savePref(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  }

  function getActiveDate() {
    return state.useNow ? ParkCalendar.getNowInNYC() : state.customDate;
  }

  function getEvalOpts() {
    return {
      vehicle: state.vehicle,
      emergencySuspended: state.emergencySuspended,
    };
  }

  function getTheme() {
    return COLOR_THEMES[state.theme] || COLOR_THEMES.emerald;
  }

  function normStreet(str) {
    if (!str) return '';
    return str
      .toUpperCase()
      .replace(/AVENUE OF THE AMERICAS/g, '6 AVENUE')
      .replace(/LAGUARDIA/g, 'LA GUARDIA')
      .replace(/MACDOUGAL/g, 'MAC DOUGAL')
      .replace(/[^A-Z0-9]/g, '');
  }

  function titleCase(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\b([a-z])/g, (m) => m.toUpperCase())
      .replace(/\b(N|S|E|W|Nw|Ne|Sw|Se)\b/g, (m) => m.toUpperCase())
      .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (_, n, suf) => n + suf.toLowerCase());
  }

  function sideLabel(side) {
    const map = { N: 'North side', S: 'South side', E: 'East side', W: 'West side' };
    return map[side] || '';
  }

  function statusColor(status) {
    const t = getTheme();
    if (status === 'free') return t.free;
    if (status === 'meter') return t.meter;
    if (status === 'banned') return t.banned;
    return '#94a3b8';
  }

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * Canonicalizes a 2-point LineString [[lon1,lat1], [lon2,lat2]] so that in MapLibre GL JS
   * a POSITIVE `line-offset` ALWAYS shifts the line toward `side` ('N','S','E','W').
   * In MapLibre, positive line-offset shifts to the RIGHT of the travel direction (p1 -> p2).
   * Right-hand perpendicular of (dx, dy) in East-North coords is (dy, -dx).
   */
  function canonicalizeForRightOffset(lat1, lon1, lat2, lon2, side) {
    const cosL = Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
    const dx = (lon2 - lon1) * 111320 * cosL;
    const dy = (lat2 - lat1) * ParkGeo.M_PER_LAT;
    const rx = dy;
    const ry = -dx;

    const target =
      side === 'N' ? [0, 1] :
      side === 'S' ? [0, -1] :
      side === 'E' ? [1, 0] :
      side === 'W' ? [-1, 0] : null;

    if (target) {
      const dot = rx * target[0] + ry * target[1];
      if (dot < 0) {
        return [
          [lon2, lat2],
          [lon1, lat1],
        ];
      }
    }
    return [
      [lon1, lat1],
      [lon2, lat2],
    ];
  }

  // =========================================================
  // Data Ingestion & Curb Segment Builder (Dual-Side Aware)
  // =========================================================
  const blockMap = new Map();
  let segmentSeq = 1;

  function addSignRecord(lat, lon, borough, onStreet, fromStreet, toStreet, side, dist, arrow, desc) {
    const parsed = ParkParser.parseSign(desc);
    if (parsed.ignored) return;
    if (parsed.kind === 'info' && !parsed.clean) return;

    const key = `${lat.toFixed(5)}|${lon.toFixed(5)}|${side}|${dist}|${parsed.raw}`;
    if (state.rawSignKeys.has(key)) return;
    state.rawSignKeys.add(key);

    const blkKey = `${borough}|${onStreet}|${fromStreet}|${toStreet}|${side}`;
    let blk = blockMap.get(blkKey);
    if (!blk) {
      blk = {
        key: blkKey,
        borough,
        onStreet,
        fromStreet,
        toStreet,
        normOn: normStreet(onStreet),
        pairKey: [normStreet(fromStreet), normStreet(toStreet)].sort().join('|'),
        side,
        signs: [],
      };
      blockMap.set(blkKey, blk);
    }
    blk.signs.push({
      lat,
      lon,
      dist: dist || 0,
      arrow: arrow || '',
      isDoubleArrow: /<[-]+>/.test(desc),
      parsed,
    });
  }

  function loadSnapshot() {
    const snap = window.NYC_SNAPSHOT;
    if (!snap || !snap.signs) return;
    const streets = snap.streets || [];
    const descs = snap.descs || [];
    for (let i = 0; i < snap.signs.length; i++) {
      const s = snap.signs[i];
      const lat = s[0];
      const lon = s[1];
      const borough = ParkGeo.formatBorough(s[2], lat);
      addSignRecord(
        lat,
        lon,
        borough,
        streets[s[3]] || '',
        streets[s[4]] || '',
        streets[s[5]] || '',
        s[6] || '',
        s[7] || 0,
        s[8] || '',
        descs[s[9]] || ''
      );
    }
    rebuildSegments();
  }

  function computeDirections() {
    state.streetDirs.clear();
    state.blockPairDirs.clear();
    const streetAcc = new Map();

    for (const blk of blockMap.values()) {
      if (blk.signs.length < 2) continue;
      const sorted = [...blk.signs].sort((a, b) => a.dist - b.dist);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const d = ParkGeo.distMeters(first.lat, first.lon, last.lat, last.lon);
      if (d < 6) continue;
      let dLat = (last.lat - first.lat) / d;
      let dLon = (last.lon - first.lon) / d;
      if (dLon < 0 || (Math.abs(dLon) < 1e-6 && dLat < 0)) {
        dLat = -dLat;
        dLon = -dLon;
      }

      // Store normalized block-pair direction so opposite sides borrow exact angle & span!
      const pairId = `${blk.borough}|${blk.normOn}|${blk.pairKey}`;
      if (!state.blockPairDirs.has(pairId) || d > state.blockPairDirs.get(pairId).len) {
        state.blockPairDirs.set(pairId, { dLat, dLon, len: d });
      }

      const sk = `${blk.borough}|${blk.normOn}`;
      const cur = streetAcc.get(sk) || { dLat: 0, dLon: 0, n: 0 };
      cur.dLat += dLat;
      cur.dLon += dLon;
      cur.n += 1;
      streetAcc.set(sk, cur);
    }

    for (const [k, v] of streetAcc.entries()) {
      const len = Math.hypot(v.dLat, v.dLon) || 1;
      state.streetDirs.set(k, [v.dLat / len, v.dLon / len]);
    }
  }

  function rebuildSegments() {
    computeDirections();
    const nextSegments = [];
    const nextById = new Map();
    const oldSelectedKey = state.selectedSegmentKey || null;
    state.selectedSegmentId = null;

    for (const blk of blockMap.values()) {
      const sorted = [...blk.signs].sort((a, b) => a.dist - b.dist);
      if (sorted.length === 0) continue;

      // Determine true street direction: 1) this blockside, 2) opposite side of same block, 3) same street avg, 4) side guess
      let dirLat = 0;
      let dirLon = 0;
      if (sorted.length >= 2) {
        const first = sorted[0];
        const last = sorted[sorted.length - 1];
        const d = ParkGeo.distMeters(first.lat, first.lon, last.lat, last.lon);
        if (d > 5) {
          dirLat = last.lat - first.lat;
          dirLon = last.lon - first.lon;
        }
      }
      const pairInfo = state.blockPairDirs.get(`${blk.borough}|${blk.normOn}|${blk.pairKey}`);
      if (dirLat === 0 && dirLon === 0 && pairInfo) {
        dirLat = pairInfo.dLat;
        dirLon = pairInfo.dLon;
      }
      if (dirLat === 0 && dirLon === 0) {
        const avg = state.streetDirs.get(`${blk.borough}|${blk.normOn}`);
        if (avg) {
          dirLat = avg[0];
          dirLon = avg[1];
        } else if (blk.side === 'N' || blk.side === 'S') {
          dirLat = 0;
          dirLon = 1;
        } else {
          dirLat = 1;
          dirLon = 0;
        }
      }

      // Cluster signs within ~10m on the same blockside (same pole)
      const poles = [];
      for (const s of sorted) {
        const lastPole = poles[poles.length - 1];
        if (lastPole && ParkGeo.distMeters(lastPole.lat, lastPole.lon, s.lat, s.lon) < 10) {
          lastPole.rules.push(s.parsed);
          if (s.isDoubleArrow) lastPole.isDoubleArrow = true;
          const n = lastPole.count + 1;
          lastPole.lat = (lastPole.lat * lastPole.count + s.lat) / n;
          lastPole.lon = (lastPole.lon * lastPole.count + s.lon) / n;
          lastPole.count = n;
        } else {
          poles.push({
            lat: s.lat,
            lon: s.lon,
            dist: s.dist,
            count: 1,
            isDoubleArrow: s.isDoubleArrow,
            rules: [s.parsed],
          });
        }
      }

      // Deduplicate identical rules within each pole
      for (const p of poles) {
        const seenR = new Set();
        p.rules = p.rules.filter((r) => {
          const rk = r.raw;
          if (seenR.has(rk)) return false;
          seenR.add(rk);
          return true;
        });
      }

      for (let i = 0; i < poles.length; i++) {
        const pole = poles[i];
        const hasUsefulRule = pole.rules.some((r) => r.category !== 'info' || !r.ignored);
        if (!hasUsefulRule) continue;

        const cosL = Math.cos((pole.lat * Math.PI) / 180);
        const dirLenM = Math.hypot(dirLon * 111320 * cosL, dirLat * ParkGeo.M_PER_LAT) || 1;
        const ux = (dirLon * 111320 * cosL) / dirLenM;
        const uy = (dirLat * ParkGeo.M_PER_LAT) / dirLenM;

        let pStartLat = pole.lat;
        let pStartLon = pole.lon;
        let pEndLat = pole.lat;
        let pEndLon = pole.lon;

        if (poles.length === 1) {
          // Smarter block-presence span for single-pole blocks (especially <-> ASP/meter signs!)
          const isBlockWide = pole.isDoubleArrow || pole.rules.some((r) => r.kind === 'asp' || r.kind === 'meter');
          const half = isBlockWide ? Math.min(26, pairInfo ? Math.max(16, pairInfo.len * 0.35) : 24) : 11;
          pStartLat = pole.lat - (uy * half) / ParkGeo.M_PER_LAT;
          pStartLon = pole.lon - (ux * half) / (111320 * cosL);
          pEndLat = pole.lat + (uy * half) / ParkGeo.M_PER_LAT;
          pEndLon = pole.lon + (ux * half) / (111320 * cosL);
        } else {
          if (i > 0) {
            const prev = poles[i - 1];
            const dPrev = ParkGeo.distMeters(prev.lat, prev.lon, pole.lat, pole.lon);
            if (dPrev <= 220) {
              pStartLat = (prev.lat + pole.lat) / 2;
              pStartLon = (prev.lon + pole.lon) / 2;
            } else {
              const frac = 20 / dPrev;
              pStartLat = pole.lat - (pole.lat - prev.lat) * frac;
              pStartLon = pole.lon - (pole.lon - prev.lon) * frac;
            }
          } else {
            const next = poles[i + 1];
            const dNext = ParkGeo.distMeters(pole.lat, pole.lon, next.lat, next.lon);
            if (dNext > 3) {
              const ext = Math.min(12, dNext * 0.35) / dNext;
              pStartLat = pole.lat - (next.lat - pole.lat) * ext;
              pStartLon = pole.lon - (next.lon - pole.lon) * ext;
            }
          }

          if (i < poles.length - 1) {
            const next = poles[i + 1];
            const dNext = ParkGeo.distMeters(pole.lat, pole.lon, next.lat, next.lon);
            if (dNext <= 220) {
              pEndLat = (pole.lat + next.lat) / 2;
              pEndLon = (pole.lon + next.lon) / 2;
            } else {
              const frac = 20 / dNext;
              pEndLat = pole.lat + (next.lat - pole.lat) * frac;
              pEndLon = pole.lon + (next.lon - pole.lon) * frac;
            }
          } else {
            const prev = poles[i - 1];
            const dPrev = ParkGeo.distMeters(prev.lat, prev.lon, pole.lat, pole.lon);
            if (dPrev > 3) {
              const ext = Math.min(12, dPrev * 0.35) / dPrev;
              pEndLat = pole.lat + (pole.lat - prev.lat) * ext;
              pEndLon = pole.lon + (pole.lon - prev.lon) * ext;
            }
          }

          // Minimum visible length
          const segLen = ParkGeo.distMeters(pStartLat, pStartLon, pEndLat, pEndLon);
          if (segLen < 12) {
            pStartLat = pole.lat - (uy * 6.5) / ParkGeo.M_PER_LAT;
            pStartLon = pole.lon - (ux * 6.5) / (111320 * cosL);
            pEndLat = pole.lat + (uy * 6.5) / ParkGeo.M_PER_LAT;
            pEndLon = pole.lon + (ux * 6.5) / (111320 * cosL);
          }
        }

        // Pull both ends slightly inward (2.2m) from intersection midpoints for cleaner corners
        const fullLen = ParkGeo.distMeters(pStartLat, pStartLon, pEndLat, pEndLon);
        if (fullLen > 14) {
          const trim = 1.6 / fullLen;
          const dLa = pEndLat - pStartLat;
          const dLo = pEndLon - pStartLon;
          pStartLat += dLa * trim;
          pStartLon += dLo * trim;
          pEndLat -= dLa * trim;
          pEndLon -= dLo * trim;
        }

        const coords = canonicalizeForRightOffset(pStartLat, pStartLon, pEndLat, pEndLon, blk.side);
        const segKey = `${blk.key}|${pole.dist}|${pole.lat.toFixed(4)}|${pole.lon.toFixed(4)}`;
        const seg = {
          id: segmentSeq++,
          key: segKey,
          borough: blk.borough,
          onStreet: blk.onStreet,
          fromStreet: blk.fromStreet,
          toStreet: blk.toStreet,
          side: blk.side,
          lat: (pStartLat + pEndLat) / 2,
          lon: (pStartLon + pEndLon) / 2,
          minLat: Math.min(pStartLat, pEndLat),
          maxLat: Math.max(pStartLat, pEndLat),
          minLon: Math.min(pStartLon, pEndLon),
          maxLon: Math.max(pStartLon, pEndLon),
          coords, // [[lon, lat], [lon, lat]] oriented for positive right-side line-offset!
          rules: pole.rules,
          status: 'free',
          reason: '',
        };
        nextSegments.push(seg);
        nextById.set(seg.id, seg);
        if (oldSelectedKey && segKey === oldSelectedKey) {
          state.selectedSegmentId = seg.id;
        }
      }
    }

    state.segments = nextSegments;
    state.segmentById = nextById;
  }

  // =========================================================
  // MapLibre GL JS Vector Map Setup (Apple / Google Maps look)
  // =========================================================
  const map = new maplibregl.Map({
    container: 'map',
    style: STYLE_URLS[state.mapStyle] || STYLE_URLS.bright,
    center: DEFAULT_CENTER,
    zoom: DEFAULT_ZOOM,
    minZoom: 11,
    maxZoom: 19.5,
    attributionControl: false,
    pitchWithRotate: false,
    dragRotate: false,
    touchPitch: false,
  });

  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution: 'Parking Data: NYC DOT',
    }),
    'bottom-right'
  );

  // User search pin marker
  let pinMarker = null;
  // Crisp desktop hover popup
  const hoverPopup = new maplibregl.Popup({
    closeButton: false,
    closeOnClick: false,
    className: 'curb-popup',
    offset: 12,
  });

  // Pixel-space dual-side offset keeps BOTH sides of every street cleanly separated at ALL zooms!
  const LINE_OFFSET_EXPR = [
    'interpolate', ['linear'], ['zoom'],
    13.5, 2.0,
    14.5, 3.0,
    15.5, 4.4,
    16.0, 5.6,
    17.0, 8.0,
    18.0, 11.2,
    19.0, 14.5,
  ];

  const LINE_WIDTH_EXPR = [
    'interpolate', ['linear'], ['zoom'],
    13.5, 1.8,
    15.0, 2.8,
    16.0, 3.8,
    17.0, 5.0,
    18.0, 6.4,
    19.0, 8.0,
  ];

  const CASING_WIDTH_EXPR = [
    'interpolate', ['linear'], ['zoom'],
    13.5, 3.0,
    15.0, 4.6,
    16.0, 5.8,
    17.0, 7.2,
    18.0, 8.8,
    19.0, 10.6,
  ];

  function colorMatchExpr() {
    const t = getTheme();
    return [
      'match', ['get', 'status'],
      'free', t.free,
      'meter', t.meter,
      'banned', t.banned,
      '#94a3b8',
    ];
  }

  function polishBaseStyle() {
    const layers = map.getStyle().layers || [];
    const isBright = state.mapStyle === 'bright';

    // Hide cluttered commercial POI icons (churches, shops, etc.) for calm Apple/Google Maps clarity
    for (const layer of layers) {
      const id = layer.id;
      if (id === 'poi_r20' || id === 'poi_r7' || id === 'poi_r1' || id === 'road_oneway' || id === 'road_oneway_opposite') {
        try {
          map.setLayoutProperty(id, 'visibility', 'none');
        } catch {}
      }
      if (isBright) {
        // Gentle Apple Maps daylight tuning
        if (id === 'background') {
          try { map.setPaintProperty(id, 'background-color', '#f4f3ef'); } catch {}
        }
        if (id === 'park' || id === 'landcover-grass-park' || id === 'landuse_park') {
          try { map.setPaintProperty(id, 'fill-color', '#d6ead0'); } catch {}
        }
        if (id === 'water') {
          try { map.setPaintProperty(id, 'fill-color', '#b5dcf5'); } catch {}
        }
        if (id === 'building' || id === 'building-top') {
          try { map.setPaintProperty(id, 'fill-color', '#eae8e1'); } catch {}
        }
      }
    }
  }

  function findLabelInsertAnchor() {
    const layers = map.getStyle().layers || [];
    // Insert curbs right BELOW road names & place labels so street names always float crisply ON TOP!
    for (const preferred of ['highway-name-minor', 'highway-name-major', 'road_label', 'transportation_name_minor']) {
      if (layers.some((l) => l.id === preferred)) return preferred;
    }
    const firstSymbol = layers.find((l) => l.type === 'symbol');
    return firstSymbol ? firstSymbol.id : undefined;
  }

  function installCurbLayers() {
    polishBaseStyle();
    const beforeId = findLabelInsertAnchor();

    if (!map.getSource('curbs')) {
      map.addSource('curbs', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }

    // Subtle white halo behind curbs so colors stay crisp against gray roads & parks
    map.addLayer(
      {
        id: 'curbs-casing',
        type: 'line',
        source: 'curbs',
        minzoom: MIN_CURB_ZOOM,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(255, 255, 255, 0.92)',
          'line-width': CASING_WIDTH_EXPR,
          'line-offset': LINE_OFFSET_EXPR,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0.35, 15, 0.85],
        },
      },
      beforeId
    );

    // Selected curb strong dark outer highlight ring
    map.addLayer(
      {
        id: 'curbs-selected',
        type: 'line',
        source: 'curbs',
        minzoom: MIN_CURB_ZOOM,
        filter: ['==', ['get', 'id'], -1],
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#0f172a',
          'line-width': [
            'interpolate', ['linear'], ['zoom'],
            14, 7.5,
            16, 10.5,
            18, 14.5,
          ],
          'line-offset': LINE_OFFSET_EXPR,
          'line-opacity': 0.9,
        },
      },
      beforeId
    );

    // Main color-coded curb lines (drawn below street name labels!)
    map.addLayer(
      {
        id: 'curbs-main',
        type: 'line',
        source: 'curbs',
        minzoom: MIN_CURB_ZOOM,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
          'line-sort-key': [
            'match', ['get', 'status'],
            'free', 3,
            'meter', 2,
            'banned', 1,
            0,
          ],
        },
        paint: {
          'line-color': colorMatchExpr(),
          'line-width': LINE_WIDTH_EXPR,
          'line-offset': LINE_OFFSET_EXPR,
          'line-opacity': ['interpolate', ['linear'], ['zoom'], 13.5, 0.5, 14.8, 0.94],
        },
      },
      beforeId
    );

    // Invisible wide hit-target layer for effortless phone tapping
    map.addLayer(
      {
        id: 'curbs-hit',
        type: 'line',
        source: 'curbs',
        minzoom: MIN_CURB_ZOOM,
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': 'rgba(0,0,0,0)',
          'line-width': 15,
          'line-offset': LINE_OFFSET_EXPR,
        },
      }
    );

    wireMapLayerEvents();
    state.styleReady = true;
    renderCurbs();
  }

  let layerEventsWired = false;
  function wireMapLayerEvents() {
    if (layerEventsWired) return;
    layerEventsWired = true;

    map.on('mouseenter', 'curbs-hit', () => {
      map.getCanvas().style.cursor = 'pointer';
    });

    map.on('mousemove', 'curbs-hit', (e) => {
      const feat = e.features && e.features[0];
      if (!feat) return;
      const seg = state.segmentById.get(Number(feat.properties.id));
      if (!seg) return;
      const color = statusColor(seg.status);
      const label = seg.status === 'free' ? 'Park Free' : seg.status === 'meter' ? 'Metered' : 'No Parking';
      hoverPopup
        .setLngLat(e.lngLat)
        .setHTML(
          `<div class="tt-row"><span class="tt-dot" style="background:${color}"></span><strong>${label}</strong> &middot; ${escapeHtml(titleCase(seg.onStreet))}</div><div class="tt-sub">${escapeHtml(sideLabel(seg.side) ? sideLabel(seg.side) + ' &bull; ' : '')}${escapeHtml(seg.reason)}</div>`
        )
        .addTo(map);
    });

    map.on('mouseleave', 'curbs-hit', () => {
      map.getCanvas().style.cursor = '';
      hoverPopup.remove();
    });

    map.on('click', 'curbs-hit', (e) => {
      const feat = e.features && e.features[0];
      if (!feat) return;
      const seg = state.segmentById.get(Number(feat.properties.id));
      if (!seg) return;
      hoverPopup.remove();
      selectSegment(seg);
    });

    map.on('click', (e) => {
      const hits = map.queryRenderedFeatures(e.point, { layers: map.getLayer('curbs-hit') ? ['curbs-hit'] : [] });
      if (hits.length > 0) return;
      closePopovers();
      if (state.selectedSegmentId) closeDetailSheet();
    });
  }

  map.on('load', installCurbLayers);

  function renderCurbs() {
    const zoom = map.getZoom();
    const zoomToast = document.getElementById('zoom-toast');

    if (zoom < MIN_CURB_ZOOM) {
      zoomToast.classList.remove('hidden');
      updateCounts(0, 0, 0);
      if (state.styleReady && map.getSource('curbs')) {
        map.getSource('curbs').setData({ type: 'FeatureCollection', features: [] });
      }
      return;
    }
    zoomToast.classList.add('hidden');

    const b = map.getBounds();
    const padLat = (b.getNorth() - b.getSouth()) * 0.25;
    const padLon = (b.getEast() - b.getWest()) * 0.25;
    const minLat = b.getSouth() - padLat;
    const maxLat = b.getNorth() + padLat;
    const minLon = b.getWest() - padLon;
    const maxLon = b.getEast() + padLon;

    const vMinLat = b.getSouth();
    const vMaxLat = b.getNorth();
    const vMinLon = b.getWest();
    const vMaxLon = b.getEast();

    const activeDate = getActiveDate();
    const opts = getEvalOpts();

    let countFree = 0;
    let countMeter = 0;
    let countBanned = 0;
    const features = [];

    for (let i = 0; i < state.segments.length; i++) {
      const seg = state.segments[i];
      if (seg.maxLat < minLat || seg.minLat > maxLat || seg.maxLon < minLon || seg.minLon > maxLon) {
        continue;
      }

      const ev = ParkParser.evaluateRules(seg.rules, activeDate, opts);
      seg.status = ev.status;
      seg.reason = ev.reason;
      seg._lastEval = ev;

      if (ev.status === 'info') continue;

      const inStrictView = seg.maxLat >= vMinLat && seg.minLat <= vMaxLat && seg.maxLon >= vMinLon && seg.minLon <= vMaxLon;
      if (inStrictView) {
        if (ev.status === 'free') countFree++;
        else if (ev.status === 'meter') countMeter++;
        else if (ev.status === 'banned') countBanned++;
      }

      if (state.freeOnly && ev.status !== 'free') continue;
      if (!state.visible[ev.status]) continue;

      features.push({
        type: 'Feature',
        properties: {
          id: seg.id,
          status: ev.status,
        },
        geometry: {
          type: 'LineString',
          coordinates: seg.coords,
        },
      });
    }

    if (state.styleReady && map.getSource('curbs')) {
      map.getSource('curbs').setData({
        type: 'FeatureCollection',
        features,
      });
      if (map.getLayer('curbs-selected')) {
        map.setFilter('curbs-selected', ['==', ['get', 'id'], state.selectedSegmentId || -1]);
      }
    }

    updateCounts(countFree, countMeter, countBanned);
  }

  function updateCounts(free, meter, banned) {
    document.getElementById('count-free').textContent = free.toLocaleString();
    document.getElementById('count-meter').textContent = meter.toLocaleString();
    document.getElementById('count-banned').textContent = banned.toLocaleString();
  }

  function applyTheme(name) {
    if (!COLOR_THEMES[name]) name = 'emerald';
    state.theme = name;
    savePref('parkclear_theme', name);
    const t = COLOR_THEMES[name];
    const root = document.documentElement.style;
    root.setProperty('--color-free', t.free);
    root.setProperty('--color-free-soft', t.freeSoft);
    root.setProperty('--color-free-dark', t.freeDark);
    root.setProperty('--color-meter', t.meter);
    root.setProperty('--color-meter-soft', t.meterSoft);
    root.setProperty('--color-meter-dark', t.meterDark);
    root.setProperty('--color-banned', t.banned);
    root.setProperty('--color-banned-soft', t.bannedSoft);
    root.setProperty('--color-banned-dark', t.bannedDark);

    document.querySelectorAll('.swatch').forEach((el) => {
      el.classList.toggle('active', el.dataset.color === name);
    });

    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) themeMeta.setAttribute('content', t.free);

    if (state.styleReady && map.getLayer('curbs-main')) {
      map.setPaintProperty('curbs-main', 'line-color', colorMatchExpr());
    }
    refreshSelectedDetail();
  }

  function toggleMapStyle() {
    state.mapStyle = state.mapStyle === 'bright' ? 'minimal' : 'bright';
    savePref('parkclear_map_style', state.mapStyle);
    const btn = document.getElementById('btn-map-style');
    btn.classList.toggle('is-minimal', state.mapStyle === 'minimal');
    btn.title = state.mapStyle === 'minimal' ? 'Switch to Color Map' : 'Switch to Minimal Map';

    state.styleReady = false;
    map.setStyle(STYLE_URLS[state.mapStyle]);
    map.once('styledata', () => {
      // Wait for full style readiness before re-attaching curb layers
      const check = () => {
        if (map.isStyleLoaded()) {
          installCurbLayers();
        } else {
          setTimeout(check, 60);
        }
      };
      check();
    });
  }

  // =========================================================
  // Live NYC Open Data Fetching for Outside-Snapshot Areas
  // =========================================================
  function isCoveredBySnapshot(lat, lon) {
    for (const [la1, lo1, la2, lo2] of state.preloadedBounds) {
      if (lat >= la1 && lat <= la2 && lon >= lo1 && lon <= lo2) return true;
    }
    return false;
  }

  function setDataStatus(label, loading) {
    const el = document.getElementById('data-status');
    const txt = document.getElementById('data-status-label');
    txt.textContent = label;
    el.classList.toggle('loading', !!loading);
  }

  async function maybeFetchLiveViewport() {
    if (map.getZoom() < LIVE_FETCH_ZOOM) return;
    const b = map.getBounds();
    const step = 0.008;
    const lat0 = Math.floor(b.getSouth() / step) * step;
    const lat1 = Math.floor(b.getNorth() / step) * step;
    const lon0 = Math.floor(b.getWest() / step) * step;
    const lon1 = Math.floor(b.getEast() / step) * step;

    const toFetch = [];
    for (let la = lat0; la <= lat1; la += step) {
      for (let lo = lon0; lo <= lon1; lo += step) {
        const midLat = la + step / 2;
        const midLon = lo + step / 2;
        if (isCoveredBySnapshot(midLat, midLon)) continue;
        const ck = `${la.toFixed(3)}|${lo.toFixed(3)}`;
        if (state.fetchedCells.has(ck)) continue;
        state.fetchedCells.add(ck);
        toFetch.push([la, lo, la + step, lo + step, ck]);
      }
    }

    if (toFetch.length === 0) return;

    const qMinLat = Math.min(...toFetch.map((x) => x[0]));
    const qMinLon = Math.min(...toFetch.map((x) => x[1]));
    const qMaxLat = Math.max(...toFetch.map((x) => x[2]));
    const qMaxLon = Math.max(...toFetch.map((x) => x[3]));

    const p1 = ParkGeo.wgs84ToEpsg2263(qMinLat, qMinLon);
    const p2 = ParkGeo.wgs84ToEpsg2263(qMaxLat, qMaxLon);
    const xmin = Math.floor(Math.min(p1.x, p2.x));
    const xmax = Math.ceil(Math.max(p1.x, p2.x));
    const ymin = Math.floor(Math.min(p1.y, p2.y));
    const ymax = Math.ceil(Math.max(p1.y, p2.y));

    const where = `record_type='Current' AND sign_x_coord>=${xmin} AND sign_x_coord<=${xmax} AND sign_y_coord>=${ymin} AND sign_y_coord<=${ymax} AND sign_description IS NOT NULL`;
    const select = 'borough,on_street,from_street,to_street,side_of_street,distance_from_intersection,arrow_direction,sign_x_coord,sign_y_coord,sign_description';
    const url = `${API_URL}?$select=${encodeURIComponent(select)}&$where=${encodeURIComponent(where)}&$limit=8000`;

    state.fetchingCount++;
    setDataStatus('Loading NYC DOT…', true);

    try {
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('API error');
      const rows = await resp.json();
      let added = 0;
      for (const r of rows) {
        const desc = (r.sign_description || '').trim();
        if (!desc || /PAY-BY-CELL|DESTINATION PANEL|ROUTE PANEL|BOTTOM LOCATION PANEL|SHARED E-SCOOTER|DESCRIPTION NOT AVAILABLE/i.test(desc)) {
          continue;
        }
        if (!r.sign_x_coord || !r.sign_y_coord) continue;
        const ll = ParkGeo.epsg2263ToWgs84(r.sign_x_coord, r.sign_y_coord);
        if (ll.lat < 40.48 || ll.lat > 40.93 || ll.lon < -74.27 || ll.lon > -73.68) continue;
        const onSt = (r.on_street || '').replace(/\s+/g, ' ').trim();
        const fromSt = (r.from_street || '').replace(/\s+/g, ' ').trim();
        const toSt = (r.to_street || '').replace(/\s+/g, ' ').trim();
        const side = (r.side_of_street || '').trim().slice(0, 1).toUpperCase();
        const dist = parseInt(r.distance_from_intersection || '0', 10) || 0;
        const arrow = (r.arrow_direction || '').trim().slice(0, 1).toUpperCase();
        const cleanDesc = desc.split('(SUPERSEDES')[0].split('(SUPERSEDED')[0].trim();
        addSignRecord(ll.lat, ll.lon, ParkGeo.formatBorough(r.borough, ll.lat), onSt, fromSt, toSt, side, dist, arrow, cleanDesc);
        added++;
      }
      if (added > 0) {
        rebuildSegments();
        renderCurbs();
      }
      setDataStatus('NYC DOT Live', false);
    } catch {
      for (const t of toFetch) state.fetchedCells.delete(t[4]);
      setDataStatus('Snapshot Mode', false);
    } finally {
      state.fetchingCount = Math.max(0, state.fetchingCount - 1);
      if (state.fetchingCount === 0 && document.getElementById('data-status-label').textContent.includes('Loading')) {
        setDataStatus('NYC DOT Live', false);
      }
    }
  }

  // =========================================================
  // Selected Curb Detail Sheet
  // =========================================================
  function selectSegment(seg) {
    state.selectedSegmentId = seg.id;
    state.selectedSegmentKey = seg.key;
    if (!state.hintDismissed) {
      state.hintDismissed = true;
      document.getElementById('onboarding-hint').classList.add('dismissed');
    }
    closePopovers();
    if (state.styleReady && map.getLayer('curbs-selected')) {
      map.setFilter('curbs-selected', ['==', ['get', 'id'], seg.id]);
    }
    renderDetailSheet(seg);
  }

  function refreshSelectedDetail() {
    if (!state.selectedSegmentId) return;
    const seg = state.segmentById.get(state.selectedSegmentId);
    if (seg) renderDetailSheet(seg);
  }

  function signGlyph(rule) {
    if (rule.kind === 'asp') return '🧹';
    if (rule.kind === 'bus') return '🚌';
    if (rule.kind === 'meter' || rule.kind === 'commercial') return '🅿';
    if (rule.kind === 'school') return '🏫';
    if (rule.kind === 'loading') return '🚚';
    if (rule.kind === 'angle') return '↩';
    if (rule.kind === 'no_stopping' || rule.kind === 'no_standing') return '⊘';
    if (rule.kind === 'authorized') return '★';
    return 'P';
  }

  function renderDetailSheet(seg) {
    const sheet = document.getElementById('detail-sheet');
    const activeDate = getActiveDate();
    const opts = getEvalOpts();
    const ev = ParkParser.evaluateRules(seg.rules, activeDate, opts);
    const next = ParkParser.computeNextChange(seg.rules, activeDate, ev.status, opts);
    const week = ParkParser.getWeekSummary(seg.rules, opts, activeDate);

    const verdict = document.getElementById('detail-verdict');
    verdict.className = `detail-verdict verdict-${ev.status}`;

    const whenLabel = state.useNow
      ? 'RIGHT NOW'
      : activeDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase() +
        ' • ' +
        activeDate.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    document.getElementById('verdict-kicker').textContent = whenLabel;

    let mainText = 'Check sign';
    if (ev.status === 'free') mainText = 'Yes, park here';
    else if (ev.status === 'meter') mainText = 'Yes, metered';
    else if (ev.status === 'banned') mainText = "No, don't park";
    document.getElementById('verdict-main').textContent = mainText;
    document.getElementById('verdict-sub').textContent = ev.reason;

    document.getElementById('detail-street').textContent = titleCase(seg.onStreet) || 'NYC Street';
    const parts = [];
    if (seg.fromStreet && seg.toStreet) {
      parts.push(`${titleCase(seg.fromStreet)} to ${titleCase(seg.toStreet)}`);
    } else if (seg.fromStreet) {
      parts.push(`Near ${titleCase(seg.fromStreet)}`);
    }
    const sl = sideLabel(seg.side);
    if (sl) parts.push(sl);
    if (seg.borough) parts.push(seg.borough);
    document.getElementById('detail-cross').textContent = parts.join(' • ');

    const safeLabel = document.getElementById('safe-box-label');
    const safeValue = document.getElementById('safe-box-value');
    if (ev.status === 'free') {
      safeLabel.textContent = 'Safe until';
      safeValue.textContent = next ? (next.alwaysOpen ? 'Open all week' : next.label) : 'Check sign';
    } else if (ev.status === 'meter') {
      safeLabel.textContent = next && next.nextStatus === 'free' ? 'Free starting' : 'Changes';
      safeValue.textContent = next ? next.label : 'Check meter';
    } else {
      safeLabel.textContent = next && next.never ? 'Restriction' : 'Opens up';
      safeValue.textContent = next ? next.label : 'Check sign';
    }

    const weekEl = document.getElementById('week-dots');
    const todayIdx = activeDate.getDay();
    weekEl.innerHTML = week
      .map(
        (d) =>
          `<div class="day-pill ${d.dayIndex === todayIdx ? 'is-today' : ''}" title="${escapeHtml(d.short)} (${escapeHtml(d.dateLabel)}): ${escapeHtml(d.label)}">
            <span>${d.letter}</span>
            <span class="day-dot ${d.level}"></span>
          </div>`
      )
      .join('');

    const cardsEl = document.getElementById('sign-cards');
    const cardsHtml = ev.states
      .filter((s) => s.rule.category !== 'info')
      .map(({ rule, state: st }) => {
        let tagHtml = '';
        if (st === 'banned') tagHtml = '<span class="state-tag active-ban">Active now</span>';
        else if (st === 'meter') tagHtml = '<span class="state-tag active-meter">Pay now</span>';
        else if (st === 'suspended') tagHtml = '<span class="state-tag suspended">Suspended</span>';
        else if (rule.kind !== 'meter_exempt' && rule.kind !== 'angle') tagHtml = '<span class="state-tag inactive">Not active</span>';

        return `<div class="sign-card">
          <div class="mini-sign style-${rule.signStyle}">
            <div class="mini-sign-glyph" aria-hidden="true">${signGlyph(rule)}</div>
            <div class="mini-sign-head">${escapeHtml(rule.signHeader)}</div>
          </div>
          <div class="sign-info">
            <div class="sign-title">${escapeHtml(rule.title)} ${tagHtml}</div>
            <div class="sign-schedule">${escapeHtml(ParkParser.formatRuleSchedule(rule))}</div>
          </div>
        </div>`;
      })
      .join('');
    cardsEl.innerHTML = cardsHtml || '<div class="sign-schedule">See official sign text below.</div>';

    const rawEl = document.getElementById('raw-sign-list');
    rawEl.innerHTML = seg.rules.map((r) => `<li>${escapeHtml(r.raw)}</li>`).join('');

    sheet.classList.remove('hidden');
  }

  function closeDetailSheet() {
    state.selectedSegmentId = null;
    state.selectedSegmentKey = null;
    document.getElementById('detail-sheet').classList.add('hidden');
    if (state.styleReady && map.getLayer('curbs-selected')) {
      map.setFilter('curbs-selected', ['==', ['get', 'id'], -1]);
    }
  }

  // =========================================================
  // Time, Holiday & ASP Status UI
  // =========================================================
  function syncTimeUI() {
    const dt = getActiveDate();
    const asp = ParkCalendar.getAspStatus(dt, state.emergencySuspended);

    const timePill = document.getElementById('time-pill');
    const timeLabel = document.getElementById('time-pill-label');
    if (state.useNow) {
      timeLabel.textContent = 'Now';
      timePill.classList.remove('custom-time');
    } else {
      const dayPart = dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const timePart = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      timeLabel.textContent = `${dayPart}, ${timePart}`;
      timePill.classList.add('custom-time');
    }

    const aspPill = document.getElementById('asp-pill');
    const aspLabel = document.getElementById('asp-pill-label');
    if (asp.suspended) {
      aspPill.classList.add('is-suspended');
      aspLabel.textContent = asp.reason && asp.reason !== 'Sunday' ? `ASP Off • ${asp.reason.split('&')[0].trim()}` : 'ASP Off';
    } else {
      aspPill.classList.remove('is-suspended');
      aspLabel.textContent = 'ASP Active';
    }
    aspPill.title = asp.detail;

    document.getElementById('date-input').value = ParkCalendar.dateKey(dt);
    const totalMin = dt.getHours() * 60 + dt.getMinutes();
    const step = Math.min(95, Math.round(totalMin / 15));
    document.getElementById('time-slider').value = String(step);
    document.getElementById('time-slider-value').textContent = dt.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });

    document.getElementById('time-popover-subtitle').textContent = asp.detail;

    const hBanner = document.getElementById('holiday-banner');
    const hText = document.getElementById('holiday-banner-text');
    const hol = ParkCalendar.getHolidayInfo(dt);
    if (hol) {
      hBanner.classList.remove('hidden');
      hText.textContent = hol.major
        ? `${hol.name}: ASP, meters & non-7-day rules suspended!`
        : `${hol.name}: Street cleaning (ASP) suspended. Meters still apply.`;
    } else if (state.emergencySuspended) {
      hBanner.classList.remove('hidden');
      hText.textContent = 'Emergency / snow ASP suspension enabled. Meters still apply.';
    } else {
      hBanner.classList.add('hidden');
    }

    document.getElementById('veh-passenger').classList.toggle('active', state.vehicle === 'passenger');
    document.getElementById('veh-commercial').classList.toggle('active', state.vehicle === 'commercial');
    document.getElementById('emergency-asp-toggle').checked = state.emergencySuspended;
  }

  function applyCustomDate(newDt, presetName) {
    state.useNow = presetName === 'now';
    state.customDate = newDt;
    document.querySelectorAll('.quick-times .chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.preset === presetName);
    });
    syncTimeUI();
    renderCurbs();
    refreshSelectedDetail();
  }

  function closePopovers() {
    document.getElementById('time-popover').classList.add('hidden');
    document.getElementById('time-pill').setAttribute('aria-expanded', 'false');
    document.getElementById('color-popover').classList.add('hidden');
    document.getElementById('color-trigger').setAttribute('aria-expanded', 'false');
    document.getElementById('search-dropdown').classList.add('hidden');
  }

  // =========================================================
  // Search (NYC Planning GeoSearch + Instant Quick Places)
  // =========================================================
  let searchTimer = null;

  function showQuickPlaces() {
    const dd = document.getElementById('search-dropdown');
    let html = '<div class="dropdown-section-label">Jump to a neighborhood</div>';
    html += QUICK_PLACES.map(
      (p, i) =>
        `<button class="dropdown-item" type="button" data-quick="${i}">
          <span class="di-main">${escapeHtml(p.label)}</span>
          <span class="di-sub">${escapeHtml(p.sub)}</span>
        </button>`
    ).join('');
    dd.innerHTML = html;
    dd.classList.remove('hidden');

    dd.querySelectorAll('[data-quick]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = QUICK_PLACES[Number(btn.dataset.quick)];
        jumpTo(p.lat, p.lon, p.zoom, p.label);
      });
    });
  }

  function jumpTo(lat, lon, zoom, label) {
    document.getElementById('search-dropdown').classList.add('hidden');
    document.getElementById('search-input').value = label || '';
    document.getElementById('search-clear').classList.toggle('hidden', !label);
    map.flyTo({ center: [lon, lat], zoom: zoom || 16.2, speed: 1.4 });
    if (pinMarker) {
      pinMarker.remove();
      pinMarker = null;
    }
    if (label && zoom >= 16) {
      const el = document.createElement('div');
      el.style.cssText =
        'width:14px;height:14px;border-radius:50%;background:#0f172a;border:3px solid #fff;box-shadow:0 2px 10px rgba(15,23,42,0.35);';
      pinMarker = new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(map);
    }
  }

  async function runGeoSearch(query) {
    const dd = document.getElementById('search-dropdown');
    const q = query.trim();
    if (q.length < 2) {
      showQuickPlaces();
      return;
    }

    const localHits = QUICK_PLACES.filter(
      (p) => p.label.toLowerCase().includes(q.toLowerCase()) || p.sub.toLowerCase().includes(q.toLowerCase())
    );

    try {
      const resp = await fetch(`${GEOSEARCH_URL}?text=${encodeURIComponent(q)}`);
      if (!resp.ok) throw new Error('search failed');
      const data = await resp.json();
      const features = (data.features || []).slice(0, 6);

      if (features.length === 0 && localHits.length === 0) {
        dd.innerHTML = '<div class="dropdown-section-label">No matching NYC location</div>';
        dd.classList.remove('hidden');
        return;
      }

      let html = '';
      if (localHits.length > 0) {
        html += '<div class="dropdown-section-label">Neighborhoods</div>';
        html += localHits
          .map(
            (p, i) =>
              `<button class="dropdown-item" type="button" data-local="${i}">
                <span class="di-main">${escapeHtml(p.label)}</span>
                <span class="di-sub">${escapeHtml(p.sub)}</span>
              </button>`
          )
          .join('');
      }
      if (features.length > 0) {
        html += '<div class="dropdown-section-label">NYC Streets &amp; Places</div>';
        html += features
          .map((f, i) => {
            const name = f.properties.name || f.properties.label;
            const sub = f.properties.borough || f.properties.neighbourhood || 'NYC';
            return `<button class="dropdown-item" type="button" data-geo="${i}">
              <span class="di-main">${escapeHtml(name)}</span>
              <span class="di-sub">${escapeHtml(sub)}</span>
            </button>`;
          })
          .join('');
      }

      dd.innerHTML = html;
      dd.classList.remove('hidden');

      dd.querySelectorAll('[data-local]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = localHits[Number(btn.dataset.local)];
          jumpTo(p.lat, p.lon, p.zoom, p.label);
        });
      });
      dd.querySelectorAll('[data-geo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const f = features[Number(btn.dataset.geo)];
          const [lon, lat] = f.geometry.coordinates;
          jumpTo(lat, lon, 16.8, f.properties.name || f.properties.label);
        });
      });
    } catch {
      if (localHits.length > 0) {
        dd.innerHTML =
          '<div class="dropdown-section-label">Neighborhoods</div>' +
          localHits
            .map(
              (p, i) =>
                `<button class="dropdown-item" type="button" data-local="${i}">
                  <span class="di-main">${escapeHtml(p.label)}</span>
                  <span class="di-sub">${escapeHtml(p.sub)}</span>
                </button>`
            )
            .join('');
        dd.classList.remove('hidden');
        dd.querySelectorAll('[data-local]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const p = localHits[Number(btn.dataset.local)];
            jumpTo(p.lat, p.lon, p.zoom, p.label);
          });
        });
      }
    }
  }

  // =========================================================
  // Wire All UI Events
  // =========================================================
  function wireUI() {
    document.getElementById('brand-btn').addEventListener('click', () => {
      closeDetailSheet();
      closePopovers();
      map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, speed: 1.4 });
    });

    const searchInput = document.getElementById('search-input');
    const searchClear = document.getElementById('search-clear');
    searchInput.addEventListener('focus', () => {
      document.getElementById('time-popover').classList.add('hidden');
      document.getElementById('color-popover').classList.add('hidden');
      if (searchInput.value.trim().length < 2) showQuickPlaces();
      else runGeoSearch(searchInput.value);
    });
    searchInput.addEventListener('input', () => {
      const v = searchInput.value;
      searchClear.classList.toggle('hidden', !v);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => runGeoSearch(v), 200);
    });
    searchClear.addEventListener('click', () => {
      searchInput.value = '';
      searchClear.classList.add('hidden');
      if (pinMarker) {
        pinMarker.remove();
        pinMarker = null;
      }
      showQuickPlaces();
      searchInput.focus();
    });

    function toggleTimePopover() {
      const pop = document.getElementById('time-popover');
      const willOpen = pop.classList.contains('hidden');
      closePopovers();
      if (willOpen) {
        pop.classList.remove('hidden');
        document.getElementById('time-pill').setAttribute('aria-expanded', 'true');
      }
    }
    document.getElementById('time-pill').addEventListener('click', toggleTimePopover);
    document.getElementById('asp-pill').addEventListener('click', toggleTimePopover);
    document.getElementById('time-popover-close').addEventListener('click', closePopovers);

    document.querySelectorAll('.quick-times .chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const now = ParkCalendar.getNowInNYC();
        const preset = btn.dataset.preset;
        if (preset === 'now') {
          applyCustomDate(now, 'now');
        } else if (preset === 'plus2h') {
          applyCustomDate(new Date(now.getTime() + 2 * 3600000), 'plus2h');
        } else if (preset === 'tonight') {
          const d = new Date(now);
          d.setHours(20, 0, 0, 0);
          applyCustomDate(d, 'tonight');
        } else if (preset === 'tomorrow') {
          const d = new Date(now);
          d.setDate(d.getDate() + 1);
          d.setHours(9, 0, 0, 0);
          applyCustomDate(d, 'tomorrow');
        } else if (preset === 'sunday') {
          const d = new Date(now);
          const diff = (7 - d.getDay()) % 7 || 7;
          d.setDate(d.getDate() + diff);
          d.setHours(11, 0, 0, 0);
          applyCustomDate(d, 'sunday');
        }
      });
    });

    document.getElementById('date-input').addEventListener('change', (e) => {
      if (!e.target.value) return;
      const [y, m, d] = e.target.value.split('-').map(Number);
      const cur = getActiveDate();
      applyCustomDate(new Date(y, m - 1, d, cur.getHours(), cur.getMinutes(), 0, 0), 'custom');
    });

    document.getElementById('time-slider').addEventListener('input', (e) => {
      const step = Number(e.target.value);
      const hr = Math.floor((step * 15) / 60);
      const min = (step * 15) % 60;
      const cur = getActiveDate();
      applyCustomDate(new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), hr, min, 0, 0), 'custom');
    });

    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.vehicle = btn.dataset.vehicle;
        syncTimeUI();
        renderCurbs();
        refreshSelectedDetail();
      });
    });

    document.getElementById('emergency-asp-toggle').addEventListener('change', (e) => {
      state.emergencySuspended = e.target.checked;
      syncTimeUI();
      renderCurbs();
      refreshSelectedDetail();
    });

    document.querySelectorAll('.legend-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const layer = btn.dataset.layer;
        if (state.freeOnly) {
          state.freeOnly = false;
          document.getElementById('free-only-btn').classList.remove('active');
          document.getElementById('free-only-btn').setAttribute('aria-pressed', 'false');
          state.visible = { free: true, meter: true, banned: true };
          state.visible[layer] = true;
        } else {
          state.visible[layer] = !state.visible[layer];
        }
        document.querySelectorAll('.legend-item').forEach((el) => {
          el.classList.toggle('active', state.visible[el.dataset.layer]);
        });
        renderCurbs();
      });
    });

    document.getElementById('free-only-btn').addEventListener('click', (e) => {
      state.freeOnly = !state.freeOnly;
      e.currentTarget.classList.toggle('active', state.freeOnly);
      e.currentTarget.setAttribute('aria-pressed', String(state.freeOnly));
      if (state.freeOnly) {
        document.getElementById('legend-free').classList.add('active');
        document.getElementById('legend-meter').classList.remove('active');
        document.getElementById('legend-banned').classList.remove('active');
      } else {
        document.querySelectorAll('.legend-item').forEach((el) => {
          el.classList.toggle('active', state.visible[el.dataset.layer]);
        });
      }
      renderCurbs();
    });

    document.getElementById('color-trigger').addEventListener('click', (e) => {
      e.stopPropagation();
      const pop = document.getElementById('color-popover');
      const willOpen = pop.classList.contains('hidden');
      closePopovers();
      if (willOpen) {
        pop.classList.remove('hidden');
        e.currentTarget.setAttribute('aria-expanded', 'true');
      }
    });

    document.querySelectorAll('.swatch').forEach((btn) => {
      btn.addEventListener('click', () => {
        applyTheme(btn.dataset.color);
        document.getElementById('color-popover').classList.add('hidden');
        document.getElementById('color-trigger').setAttribute('aria-expanded', 'false');
      });
    });

    document.getElementById('detail-close').addEventListener('click', closeDetailSheet);

    // Map controls
    const styleBtn = document.getElementById('btn-map-style');
    styleBtn.classList.toggle('is-minimal', state.mapStyle === 'minimal');
    styleBtn.addEventListener('click', toggleMapStyle);
    document.getElementById('btn-zoom-in').addEventListener('click', () => map.zoomIn());
    document.getElementById('btn-zoom-out').addEventListener('click', () => map.zoomOut());
    document.getElementById('btn-locate').addEventListener('click', () => {
      if (!navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const { latitude, longitude } = pos.coords;
          if (latitude >= 40.4 && latitude <= 41.0 && longitude >= -74.4 && longitude <= -73.6) {
            jumpTo(latitude, longitude, 16.8, 'Your location');
          } else {
            map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, speed: 1.4 });
          }
        },
        () => {
          map.flyTo({ center: DEFAULT_CENTER, zoom: DEFAULT_ZOOM, speed: 1.4 });
        }
      );
    });

    let moveTimer = null;
    map.on('moveend', () => {
      renderCurbs();
      clearTimeout(moveTimer);
      moveTimer = setTimeout(maybeFetchLiveViewport, 280);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closePopovers();
        closeDetailSheet();
      }
    });

    document.addEventListener('click', (e) => {
      const top = document.querySelector('.top-bar');
      const cp = document.getElementById('color-popover');
      const ct = document.getElementById('color-trigger');
      if (!top.contains(e.target)) {
        document.getElementById('time-popover').classList.add('hidden');
        document.getElementById('time-pill').setAttribute('aria-expanded', 'false');
        document.getElementById('search-dropdown').classList.add('hidden');
      }
      if (!cp.contains(e.target) && !ct.contains(e.target)) {
        cp.classList.add('hidden');
        ct.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // Boot!
  loadSnapshot();
  applyTheme(state.theme);
  syncTimeUI();
  wireUI();

  setInterval(() => {
    if (state.useNow) {
      syncTimeUI();
      renderCurbs();
      refreshSelectedDetail();
    }
  }, 60000);
})();
