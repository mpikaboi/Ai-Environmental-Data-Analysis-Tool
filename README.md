# GeoAnalysis — Environmental Data Analysis Platform

GeoAnalysis is an AI-assisted environmental and scientific data analysis application. It brings file management, Python-powered data exploration, statistical analysis, interactive visualisation, geospatial tools and report generation into one workspace.

The application is built around a clear separation of responsibilities: **Python reads and calculates from the uploaded data; AI helps interpret the evidence and answer questions.** The AI is not treated as the source of calculated figures.

> The repository still contains some legacy geological and geoscience utilities (including KML/KMZ analysis, coordinate conversion and a formula library). The current product direction is broader environmental and scientific data analysis; these utilities remain part of the codebase.

## Current capabilities

### AI-assisted analysis and document handling
- Chat-based analysis through the FastAPI backend and OpenRouter.
- Upload and analyse CSV, XLSX, XLS, PDF, DOCX, DOC, TXT, JSON, XML, KML and KMZ files through the main upload workflow.
- Follow-up questions with conversation context.
- Word document extraction that reads paragraphs and tables in document order.
- Large-file sectioning: Word headings/sections, PDF page groups, Excel sheets and row blocks, CSV row blocks, and text-like content can be split into selectable sections.
- Data-question planning: the AI can propose a limited query plan using known sheet and column names; Python executes the query against the table.
- Supabase-backed authentication, user files, projects, analyses, report versions and selected file sections.

### Data Explorer
The Data Explorer is backed by Python and pandas, not AI-generated table previews.

- Read CSV and Excel tables, including workbook sheets.
- Inspect per-sheet and per-column profiles, missing values, duplicates and descriptive statistics.
- Browse paginated table rows and export table data.
- Filter, group, aggregate and sort data.
- Apply saved transformations to a cleaned view without overwriting the original uploaded file.
- Add calculated columns, conversions, running totals and rolling means, flags and other data operations.
- Use Excel-style formulas with column names, Excel column letters, cell references and ranges.
- Detect coordinate columns, calculate distances and identify elevation-related columns.
- Calculate elevation values from suitable source columns.
- Create table, distance and selection attachments for use in analysis chat.

### Analytics and Chart Studio
The repository contains separate chart-building engines for conventional, 3D and time-based 4D visualisation.

- **Automatic chart generation:** Matplotlib and Seaborn charts from supported tabular uploads.
- **Interactive 2D charts:** Plotly histogram, scatter, line, bar, heatmap and box charts.
- **3D scientific charts:** 3D scatter, interpolated surface, triangulated mesh and 2D contour plots.
- **4D/time-based charts:** animated time steps with a timeline and play/pause controls.
- Select X, Y and Z fields, colour fields, filters, aggregations, colour scales and camera presets where supported by the chart type.
- **PyVista rendering:** optional off-screen scientific point-cloud and surface rendering to PNG.
- The chart builders use the same cleaned table view as the Data Explorer.

The 3D and 4D engines require suitable numeric coordinates/values and, for 4D charts, a usable time field. A chart type is only meaningful when the uploaded dataset contains the required fields and enough valid observations.

### Geospatial and calculation tools
- KML/KMZ parsing and GeoJSON geometry output for supported points, lines, polygons, multi-geometries and Google gx:Track features.
- Geodesic line-length and polygon-area calculations using the WGS84 ellipsoid.
- KML attribute summaries and previews.
- WGS 84 and Arc 1950 coordinate conversion, UTM zone information and DMS formatting.
- Place-name lookup using OpenStreetMap Nominatim.
- A safe formula calculator using simpleeval rather than Python eval.
- Excel-style formula evaluation for Data Explorer calculations.

### Reports and exports
- AI-generated report narrative based on supplied analysis context.
- Structured report content with sections, paragraphs, lists, tables and validation indicators.
- Export report versions to PDF, DOCX and XLSX.
- Exported calculated values are kept separate from AI interpretation in the report structure.

## Technology stack

| Area | Technologies in this repository |
| --- | --- |
| Frontend | Next.js 16, React 19, TypeScript |
| UI styling | Tailwind CSS 4 and application CSS |
| Backend API | FastAPI, Python |
| Data processing | pandas, NumPy |
| Statistical/scientific analysis | SciPy, statsmodels |
| 2D charting | Matplotlib, Seaborn, Plotly |
| Interactive chart display | Plotly.js, react-plotly.js |
| Optional scientific rendering | PyVista |
| Spreadsheet support | openpyxl, xlrd, SheetJS (xlsx) |
| Documents and reports | python-docx, pypdf, ReportLab, openpyxl, Mammoth |
| Geospatial utilities | pyproj, defusedxml, Leaflet |
| Authentication, database and storage | Supabase (PostgreSQL, Auth and Storage) |
| AI provider gateway | OpenRouter |

## Repository structure

The following tree reflects the tracked application files on the `InsightAI-Stabilizer` branch. Generated build output, installed dependencies, local environment files and Git internals are not included.

```text
.
├── INTEGRATION.md
├── LICENSE
├── PHASE_3_4_NOTES.md
├── README-INTEGRATION.txt
├── README.md
├── backend/
│   ├── .gitignore
│   ├── apply_chart_studio.py
│   ├── apply_phase2_backend.py
│   ├── auth.py
│   ├── borehole_by_column.py
│   ├── calculator.py
│   ├── chart_builder.py
│   ├── chart_builder3d.py
│   ├── chart_builder4d.py
│   ├── data_engine.py
│   ├── data_operations.py
│   ├── data_routes.py
│   ├── docx_reader.py
│   ├── fix_sorting.py
│   ├── formula_engine.py
│   ├── geo_coords.py
│   ├── geo_tools_routes.py
│   ├── kml_engine.py
│   ├── main.py
│   ├── page_table_replacement.py
│   ├── pyvista_render.py
│   ├── query_planner.py
│   ├── quick_calc.py
│   ├── replace_borehole_block.py
│   ├── report_export.py
│   ├── requirements-geo-tools.txt
│   ├── requirements-visualization.txt
│   ├── section_routes.py
│   ├── sectioner.py
│   ├── supabase_client.py
│   ├── visualization_engine.py
│   └── visualization_routes.py
├── frontend/
│   ├── .gitignore
│   ├── AGENTS.md
│   ├── README.md
│   ├── app/
│   │   ├── components/
│   │   │   ├── AddToProject.tsx
│   │   │   ├── AnalysisLibrary.tsx
│   │   │   ├── AnalyticsDashboard.tsx
│   │   │   ├── AuthScreen.tsx
│   │   │   ├── CalculatorPanel.tsx
│   │   │   ├── ChartStudio.tsx
│   │   │   ├── ColumnChecklist.tsx
│   │   │   ├── ContextMenu.tsx
│   │   │   ├── DataExplorer.tsx
│   │   │   ├── DistanceTables.tsx
│   │   │   ├── EarthGlobe.tsx
│   │   │   ├── FileActionsMenu.tsx
│   │   │   ├── FileViewer.tsx
│   │   │   ├── FormulasRibbon.tsx
│   │   │   ├── GeoMapView.tsx
│   │   │   ├── Markdown.tsx
│   │   │   ├── ModeToggle.tsx
│   │   │   ├── OperationsDialog.tsx
│   │   │   ├── OrganizationBilling.tsx
│   │   │   ├── PeriodReports.tsx
│   │   │   ├── RapidAnswerDisplay.tsx
│   │   │   ├── ReportHierarchy.tsx
│   │   │   ├── ReportsView.tsx
│   │   │   ├── ResultBlocks.tsx
│   │   │   ├── SectionPicker.tsx
│   │   │   ├── SectionsPage.tsx
│   │   │   ├── SelectableTable.tsx
│   │   │   ├── ThemeToggle.tsx
│   │   │   ├── ThemedRange.tsx
│   │   │   ├── ThemedScrollbar.tsx
│   │   │   ├── WelcomeScreen.tsx
│   │   │   ├── WorkspaceViews.tsx
│   │   │   ├── shared.tsx
│   │   │   └── viewKit.tsx
│   │   ├── favicon.ico
│   │   ├── global.css
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── lib/
│   │   ├── attachment_append.ts
│   │   ├── authFetch.ts
│   │   ├── charts.ts
│   │   ├── columnActions.ts
│   │   ├── config.ts
│   │   ├── dataExplorer.ts
│   │   ├── db.ts
│   │   ├── explorerHandoff.ts
│   │   ├── fileActions.ts
│   │   ├── formula.ts
│   │   ├── geoApi.ts
│   │   ├── operations.ts
│   │   ├── quickCalc.ts
│   │   ├── reports.ts
│   │   ├── rollups.ts
│   │   ├── sections.ts
│   │   ├── supabase.ts
│   │   └── visualizations.ts
│   ├── next.config.ts
│   ├── package-lock.json
│   ├── package.json
│   ├── public/
│   │   ├── file.svg
│   │   ├── globe.svg
│   │   ├── next.svg
│   │   ├── vercel.svg
│   │   ├── welcome/
│   │   │   └── welcome-network-teal.jpg
│   │   └── window.svg
│   ├── eslint.config.mjs
│   └── tsconfig.json
└── supabase/
    └── schema.sql
```

## Supabase data model

The tracked SQL schema is `supabase/schema.sql`. It defines these application tables:

- `projects`
- `files`
- `analyses`
- `analysis_files`
- `analysis_runs`
- `tasks`
- `analysis_results`
- `reports`
- `report_sources`
- `report_versions`
- `rollup_reports`
- `file_sections`
- `chat_sections`
- `file_profiles`
- `file_sheet_state`

The schema includes Row Level Security policies. The backend uses the Supabase service-role key for trusted server-side operations and verifies the signed-in user's access in protected routes. Storage bucket names referenced by the backend/schema include `datasets` and `reports`.

**Important:** the SQL file describes the schema tracked in this repository. It does not prove that a separately hosted Supabase project has already been migrated to exactly the same state. Apply and verify migrations in the intended Supabase project before deployment.

## API overview

The FastAPI application is defined in `backend/main.py`. The routers below are included by the application.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/` | API information/status |
| GET | `/health` | Health check |
| POST | `/upload` | Upload and inspect files |
| POST | `/analyze` | AI-assisted file analysis |
| POST | `/reports/narrative` | Generate report narrative |
| POST | `/reports/export` | Export a report |
| POST | `/visualize` | Automatic chart generation |
| GET | `/files/{file_id}/sections` | List stored file sections |
| POST | `/files/{file_id}/sections` | Build/rebuild sections from a stored file |
| GET | `/sections/{section_id}` | Read a selected section |
| GET | `/sheets/{file_id}` | List workbook sheets |
| GET | `/profile/{file_id}` | Dataset profile |
| GET | `/table/{file_id}` | Read a table page/query |
| GET | `/state/{file_id}` | Read Explorer sheet state |
| GET | `/export/{file_id}` | Export a dataset |
| POST | `/query` | Run a table query |
| GET/POST | `/transforms/...` | Read and manage saved transformations |
| GET/POST | `/elevation/...` | Detect columns and calculate elevation |
| GET/POST | `/coordinates/...`, `/distances` | Coordinate detection and distance tools |
| POST | `/attachment` | Build a table attachment |
| POST | `/selection-stats` | Calculate selected-cell statistics |
| POST | `/quick-calc` | Quick calculation |
| POST | `/formula` | Evaluate an Explorer formula |
| GET | `/borehole/{file_id}` | Borehole-related table lookup |
| GET | `/viz/schema` | Detect chartable fields |
| POST | `/viz/chart` | Build an interactive chart |
| POST | `/viz/render3d` | Render a scientific 3D view |
| GET/POST | `/calc/...` | List and evaluate calculator formulas |
| POST | `/kml/analyze` | Analyse a KML/KMZ upload |
| POST | `/geo/convert` | Convert coordinates |
| GET | `/geo/geocode` | Search for a place |

Protected endpoints require a valid Supabase access token in the request's Bearer authorization header. See the route implementations for exact request fields, response shapes and per-endpoint limits.

When running locally, FastAPI's interactive API documentation is available at `http://127.0.0.1:8000/docs`.

## Local development

### Prerequisites

- Python 3.10 or newer (use a version supported by the installed scientific Python packages).
- Node.js compatible with the Next.js version in `frontend/package.json`.
- npm.
- A Supabase project.
- An OpenRouter API key for AI analysis.

### 1. Configure Supabase

1. Open the SQL Editor in the Supabase project you intend to use.
2. Review and apply `supabase/schema.sql`.
3. Confirm that the `datasets` and `reports` Storage buckets exist with the intended privacy and access policies.
4. Confirm that Row Level Security is enabled and policies match your deployment requirements.

Do not expose the Supabase service-role key in frontend code.

### 2. Set up the backend

From the repository root, create and activate a virtual environment:

```powershell
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
```

Install the backend runtime and the tracked feature dependency groups:

```powershell
python -m pip install --upgrade pip
python -m pip install fastapi uvicorn httpx pandas python-dotenv supabase python-multipart python-docx pypdf reportlab openpyxl
python -m pip install -r requirements-visualization.txt
python -m pip install -r requirements-geo-tools.txt
```

The repository currently tracks the two feature requirement files shown above; it does **not** contain a general `backend/requirements.txt`. The commands therefore install the main runtime packages explicitly and then install the tracked visualization and geospatial requirements.

PyVista is an optional dependency for the off-screen renderer:

```powershell
python -m pip install pyvista
```

Create `backend/.env` locally (do not commit it):

```dotenv
OPENROUTER_API_KEY=your-openrouter-api-key
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-supabase-service-role-key

# Optional backend limits; defaults are defined in backend/main.py
MAX_UPLOAD_MB=50
MAX_AI_CONTEXT_CHARS=your_context_limit
MAX_DOC_TEXT_CHARS=your_document_text_limit
OPENROUTER_MAX_TOKENS=your_output_token_limit
MAX_EXPLORER_CONTEXT_CHARS=your_explorer_context_limit
```

The optional limit values above are placeholders: set them to numeric values appropriate for your deployment, or omit them to use the code defaults. The backend's Supabase client reads `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.

Start the API:

```powershell
uvicorn main:app --reload
```

The API should be available at `http://127.0.0.1:8000`.

### 3. Set up the frontend

In a second terminal:

```powershell
cd frontend
npm install
```

The frontend Supabase client reads these variables. Create `frontend/.env.local` locally:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
```

The API base URL is currently defined in `frontend/lib/config.ts` as `http://127.0.0.1:8000`; update that source file if your backend is hosted elsewhere.

Start Next.js:

```powershell
npm run dev
```

Open `http://localhost:3000`.

### 4. Useful development checks

Run from the relevant folder:

```powershell
# Backend: from backend/ with the virtual environment active
python -c "import main; print('FastAPI imports OK')"

# Backend API
# Open http://127.0.0.1:8000/docs

# Frontend: from frontend/
npm run lint
npm run build
```

## Data integrity and interpretation

- Uploaded source files are not overwritten by Data Explorer transformations; transformations are applied to a derived/cleaned view.
- Table profiling, filtering, grouping, aggregation, calculations and chart preparation are performed in Python.
- AI-generated query plans are constrained to supplied sheet and column names; Python executes the resulting query.
- 3D surfaces and contours are interpolated from the available X/Y/Z observations. They are derived visualisations, not additional measured data.
- 4D charts represent change across a time field and require suitable temporal data.
- AI-generated narrative is interpretation, not a substitute for checking the source data, methods, assumptions and calculated evidence.
- Coordinate datum conversion uses the standard EPSG transformation. The code documentation warns that this may differ from a national survey transformation by several metres; use the authoritative transformation for survey-grade work.
- Place-name search uses OpenStreetMap Nominatim and must follow its usage policy.

## Security and deployment notes

- Never commit `.env`, `.env.local`, API keys, service-role keys or other credentials.
- If a secret has ever been committed or exposed, rotate it.
- The current FastAPI CORS configuration in `backend/main.py` is configured for local development origins. Set the allowed origins appropriately before production deployment.
- Keep Supabase service-role credentials on the server only.
- Review Storage bucket policies and RLS policies against the actual Supabase project before deploying.
- Apply request size, rate, authentication and resource limits suitable for your hosting environment. Scientific rendering and large-file processing can be resource intensive.

## Current repository notes

- The active development branch for this README update is `InsightAI-Stabilizer`.
- The frontend package manifest is `frontend/package.json`; use it as the source of truth for frontend dependencies and scripts.
- The tracked backend dependency manifests are `backend/requirements-visualization.txt` and `backend/requirements-geo-tools.txt`.
- The repository includes helper/patch scripts such as `apply_chart_studio.py`, `apply_phase2_backend.py`, `fix_sorting.py` and `replace_borehole_block.py`. These are tracked development utilities, not application entry points. Review a script before running it.
- Some component and module names retain earlier product terminology. The feature descriptions above focus on the capabilities implemented in the current source files, not on every legacy label in the code.

## License

See [LICENSE](LICENSE).
