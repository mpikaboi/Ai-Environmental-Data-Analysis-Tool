# Ai-Environmental-Data-Analysis-Tool
A tool to help analyze raw environmental data files like KML,CSV, Excel, Word, make calculations on them and plot results into a report, all with the help of a personalized Ai model.
# InsightAI (GeoAnalysis)

Ai-Environmental-Data-Analysis-Tool or InsightAI, branded **GeoAnalysis** in the app, is a web app for analysing geological and exploration data. Upload datasets and documents, ask questions in plain language, and get AI-assisted analysis, charts, maps, calculations and reports.

## Features

- **AI Geologist chat**: upload CSV, Excel, PDF, DOCX, TXT, JSON, XML and KML/KMZ files, ask questions, and ask follow-ups that use the conversation history.
- **Saved chats, projects and My Files**: conversations and uploaded files are stored per user in Supabase.
- **Analytics dashboard**: generates charts (distributions, box plots, correlation heatmaps, trends, comparisons) from CSV, Excel and JSON datasets.
- **Geological Maps**: a 3D globe (CesiumJS with Esri World Imagery) and a KML/KMZ map (Leaflet), with place search and point plotting.
- **KML/KMZ analysis**: geodesic lengths and areas (WGS 84), attribute statistics and `gx:Track` support.
- **Calculator**: 20 engineering and geoscience formulas (pipe flow, open channel, groundwater, resource estimation, unit conversions).
- **Coordinate tools**: WGS 84 / Arc 1950 conversion, UTM and DMS, with a built-in Zambian town list and an online place search fallback.
- **Reports**: AI-written narrative sections checked against calculated figures, exportable as PDF, Word or Excel.
- **Authentication**: Supabase sign-in and sign-up, with row-level security on all tables.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16 (App Router), React 19, TypeScript |
| Backend | FastAPI (Python) |
| Database, auth, storage | Supabase (PostgreSQL with row-level security) |
| AI | OpenRouter (default model `openrouter/free`) |
| Maps | CesiumJS, Leaflet |

## Project structure

```
backend/
  main.py                    API entry point: upload, analyze, reports
  auth.py                    Supabase token verification
  visualization_routes.py    /visualize (chart generation and storage)
  visualization_engine.py    Chart rendering
  geo_tools_routes.py        /calc, /kml and /geo endpoints
  calculator.py              Formula engine
  kml_engine.py              KML/KMZ parsing and measurements
  geo_coords.py              Datum, UTM, DMS and place search
  report_export.py           PDF / Word / Excel export
frontend/
  app/page.tsx               Main workspace
  app/components/            UI components (dashboard, maps, calculator, auth)
  lib/                       API helpers, Supabase client, database helpers
supabase/
  schema.sql                 Tables and row-level security policies
```

## Getting started

### Prerequisites

- Python 3.10 or newer
- Node.js 20 or newer
- A Supabase project
- An OpenRouter API key

### 1. Database

In the Supabase SQL Editor, run `supabase/schema.sql`. Create a private Storage bucket named `reports` (used for saved chart images).

### 2. Backend

```powershell
cd backend
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
pip install -r requirements-geo-tools.txt
```

Create `backend/.env`:

```
OPENROUTER_API_KEY=your-openrouter-key
OPENROUTER_MODEL=openrouter/free
SUPABASE_URL=your-supabase-project-url
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
```

Use the exact variable names that `auth.py` and `supabase_client.py` read. Then start the API:

```powershell
uvicorn main:app --reload
```

The API runs at `http://127.0.0.1:8000`. Interactive docs are at `http://127.0.0.1:8000/docs`.

### 3. Frontend

```powershell
cd frontend
npm install
```

Create `frontend/.env.local`:

```
NEXT_PUBLIC_API_URL=http://127.0.0.1:8000
NEXT_PUBLIC_SUPABASE_URL=your-supabase-project-url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Use the exact variable names that `lib/supabase.ts` reads. Then run:

```powershell
npm run dev
```

Open `http://localhost:3000`.

## API overview

All endpoints except `/` and `/health` need a signed-in user (`Authorization: Bearer <Supabase access token>`).

| Endpoint | Purpose |
| --- | --- |
| `GET /`, `GET /health` | Status (public) |
| `POST /upload` | Inspect uploaded files |
| `POST /analyze` | AI analysis of files with an optional conversation history |
| `POST /visualize` | Generate charts; pass `analysis_id` to save them to Supabase |
| `POST /reports/narrative` | AI-written report sections from calculated facts |
| `POST /reports/export` | Export a report version as PDF, DOCX or XLSX |
| `GET /calc/formulas`, `POST /calc/evaluate` | Calculator |
| `POST /kml/analyze` | KML/KMZ parsing and measurements |
| `POST /geo/convert`, `GET /geo/geocode` | Coordinate conversion and place search |

## Useful checks

```powershell
# Backend imports cleanly (from backend\ with the venv active)
python -c "import main; print('imports ok')"

# Which process is using port 8000
netstat -ano | findstr :8000

# Production build of the frontend (from frontend\)
npm run build
```

## Known limitations

- Datum transformation uses the standard EPSG transformation, which can differ from a survey transformation by several metres. For survey work, use the national transformation from the mapping agency.
- The built-in Zambian town list is approximate (town centres within a few kilometres).
- Globe points, KML files and calculator results are held in the browser only and are not yet saved to Supabase.
- Interpretations produced by the AI are based on the supplied files. Verify important conclusions against the original records and with appropriate professional review.

## Before deploying

- Never commit `.env` or `.env.local`. Rotate the OpenRouter and Supabase keys if they were ever shared or committed.
- Replace the CORS origin (`http://localhost:3000`) in `backend/main.py` with your real domain.
- Put a real contact email in `USER_AGENT` in `backend/geo_coords.py` (required by the Nominatim place search).

## Roadmap

- Save KML files and globe points to Supabase.
- Ore-grade kriging with `pykrige`.
- Tenement overlays with `geopandas` and `shapely`.
