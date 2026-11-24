# GeoAnalysis upgrade: calculator, KML analysis, Earth view

## 1. Backend

Copy into the backend folder next to main.py:
- calculator.py
- kml_engine.py
- geo_tools_routes.py

Install (inside backend/.venv):
    pip install -r requirements-geo-tools.txt

In main.py, next to the visualization router:
    from geo_tools_routes import router as geo_tools_router
    app.include_router(geo_tools_router)

Test at http://127.0.0.1:8000/docs. You should see GET /calc/formulas,
POST /calc/evaluate and POST /kml/analyze under "Geo tools". All three need a
signed-in token, as the other routes that are protected should.

## 2. Frontend

Install:
    npm install leaflet
    npm install -D @types/leaflet

Copy:
- lib/geoApi.ts                  -> frontend/lib/
- app/components/ModeToggle.tsx  -> frontend/app/components/
- app/components/CalculatorPanel.tsx
- app/components/GeoMapView.tsx

## 3. Wire into app/page.tsx

a) Imports and state
    import { ModeToggle, type AssistantMode } from "./components/ModeToggle";
    import { CalculatorPanel } from "./components/CalculatorPanel";
    import { GeoMapView } from "./components/GeoMapView";
    const [assistantMode, setAssistantMode] = useState<AssistantMode>("chat");

b) Chat / Calculator toggle on the AI Geologist page. Put the toggle in the
   AI GEOLOGIST header bar (around line 1800). Show the existing chat layout
   only when assistantMode === "chat", and <CalculatorPanel /> otherwise. Keep
   the chat state untouched, so switching back restores the conversation.

c) Geological Maps page. The nav item already exists but has no view. Make
   the content area render this when activePage === "Geological Maps":
    <GeoMapView onSendToChat={(file) => /* same function the chat dropzone uses */ } />
   Add "Geological Maps" to the list of pages that bypass the chat layout
   (the same way "Analytics" is handled).

## 4. KML files in the AI chat

The KML can be viewed on the map and also sent to the chat. In backend/main.py:
- Add ".kml" and ".kmz" to ALLOWED_EXTENSIONS.
- In prepare_file_for_ai, add a branch before the generic fallback:
      if extension in {".kml", ".kmz"}:
          text = kml_engine.summarize_for_ai(content, filename)
          # return it in the same shape as the existing plain-text branch
- Add "import kml_engine" to main.py.

In page.tsx (around line 1429), extend the file input:
    accept=".csv,.xlsx,.xls,.pdf,.docx,.doc,.txt,.json,.xml,.kml,.kmz"

The AI gets the placemark count, lengths, areas, bounding box and attribute
statistics, plus the first 30 attribute rows.

## 5. Design notes

- Calculator formulas are stored as expression strings and run through
  simpleeval. Python's eval() is never used, so user input can't run code.
  Add a formula by appending one Formula(...) entry to FORMULAS in
  calculator.py. It appears in the UI automatically.
- KML lengths and areas use the WGS84 ellipsoid (pyproj). Areas exclude
  holes. Altitude is ignored.
- KML descriptions are HTML-escaped before they reach the map popups.
- Google Earth: Google Earth Web cannot be embedded in an iframe, so the app
  links out and offers the KML download. For an embedded 3D globe, the route
  is CesiumJS with Google Photorealistic 3D Tiles (needs a Google Cloud
  project with billing). That's a separate project.
- Satellite imagery uses Esri World Imagery (attribution is shown on the map).

## 6. Known limits

- Upload files are read fully into memory. Fine up to the 20 MB cap.
- Uploaded KML is not stored to Supabase yet. Saving KML as an analysis needs
  a row in analyses plus a file in the datasets bucket, following the pattern
  used by the existing upload flow.
- Backend code has not been executed in this environment (no network to
  install packages). Run the /docs check first and report any traceback.

## 7. 3D Earth globe (no upload needed)

New file: frontend/app/components/EarthGlobe.tsx. It uses CesiumJS loaded
from a pinned jsDelivr version (1.124.0), so no npm install is needed. It
needs internet access to load the library and imagery.

In app/page.tsx:

a) Add to the imports:
    import { EarthGlobe } from "./components/EarthGlobe";

b) Replace the Geological Maps branch with:
    ) : activePage === "Geological Maps" ? (
      <div
        style={{
          gridColumn: "1 / -1",
          gridRow: 1,
          minWidth: 0,
          display: "grid",
          gap: 24,
        }}
      >
        <EarthGlobe />
        <GeoMapView />
      </div>

Points can be plotted by typing coordinates, clicking the globe, or by
running a calculator formula at a location (the result becomes the label).
Points are held in the browser only and are cleared on reload.
Imagery is Esri World Imagery, not Google Earth.

## 8. Place search and WGS 84 / Arc 1950 coordinates

Backend:
- backend/geo_coords.py (new): datum conversion, UTM, DMS, place lookup.
- backend/geo_tools_routes.py (updated): adds POST /geo/convert and GET /geo/geocode.
- Edit USER_AGENT in geo_coords.py and put a real contact email in it.
  OpenStreetMap's Nominatim policy asks for one.
- pyproj is already in requirements-geo-tools.txt. No main.py change is needed.

Frontend:
- app/components/EarthGlobe.tsx (updated). No page.tsx change is needed.

Usage:
- Type a place name and click "Go to place". The globe flies to it, and the
  panel shows its WGS 84 and Arc 1950 coordinates in decimal, DMS and UTM.
- Pick a datum next to the coordinate boxes if you typed Arc 1950 values.
  They are converted to WGS 84 before they are placed on the globe.
- Clicking the globe fills in the coordinates in WGS 84.
- Plotted points keep both datums in their popups.

Notes:
- "Arc95" was read as Arc 1950 and "wgs98" as WGS 84. Arc 1960 is a separate
  datum and would need its own EPSG code.
- Arc 1950 UTM is only given for southern-hemisphere locations. Zambia is
  covered by zones 35 and 36.
- Datum conversion uses pyproj's standard transformation. The result can
  differ from a survey transformation by several metres.
