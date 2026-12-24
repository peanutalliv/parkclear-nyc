# ParkClear NYC

A simple, color-coded New York City parking map designed for zero learning curve. Built with vanilla HTML, CSS, JavaScript, Leaflet, and official **NYC Open Data** (`nfid-uabd` — Parking Regulation Locations and Signs) plus the official **2026 & 2027 NYC DOT Alternate Side Parking Suspension Calendar**.

## Features
- **Instant Color-Coded Street Curbs**: Each side of the street is offset and drawn cleanly in color:
  - **Park Free** (customizable color: Emerald Green, Sky Blue for colorblind clarity, Ocean Teal, Royal Indigo, or Bright Pink)
  - **Metered / Time Limit** (Amber, or Deep Orange with Sky Blue theme)
  - **No Parking / Restricted** (Red — active ASP, No Standing/Stopping, Bus Stop, Loading, School Zone, Authorized Vehicles Only)
- **Zero-Friction UI**:
  - Single floating search bar powered by **NYC Planning GeoSearch** plus instant neighborhood quick-jumps across all 5 boroughs.
  - **"Free Only"** 1-tap toggle and clickable legend counts.
  - **Time & Holiday Scrubber**: Check rules for right now or slide to any day/time in 2026–2027. Automatically detects regular religious/ASP holidays and Major Legal Holidays (which also suspend meters and non-7-day rules).
  - **Emergency / Snow ASP Override** toggle & **Car / Commercial** vehicle toggle tucked cleanly inside the time popover.
- **Plain-English Curb Details**: Click any colored curb to see a clear verdict banner (`Yes, park here` / `Yes, metered` / `No, don't park`), **Safe until** countdown, holiday-aware **Week at a glance** dots, mini NYC street sign cards, and expandable raw DOT sign text.
- **Fast Startup + Live Coverage**: Pre-loaded with **32,542 current parking signs** across 10 neighborhoods in all 5 boroughs (Lower Manhattan / SoHo & Village, Midtown, Upper West Side, Upper East Side, Williamsburg, Park Slope, Downtown Brooklyn, Astoria, Fordham, and St. George). Panning or zooming anywhere else in NYC automatically fetches live data from `data.cityofnewyork.us`.

## Running Locally
Open `index.html` directly in any modern browser, or serve the folder locally:
```bash
python3 -m http.server 8000
```

## Refreshing the NYC Snapshot
```bash
python3 data/fetch_snapshot.py
```

## Disclaimer
Always verify posted street signs, fire hydrants (15 ft), crosswalks, driveways, and temporary construction signs before parking.
