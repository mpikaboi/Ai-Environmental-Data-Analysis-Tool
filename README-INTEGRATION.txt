GEOANALYSIS - AUTOMATIC DATA VISUALISATION
==========================================

This package adds an Analytics page that creates data-driven charts with
Pandas, NumPy, Matplotlib and Seaborn. It does NOT change your design system
or rewrite global.css.

FILES
-----
app/page.tsx
    Updated from your supplied page.tsx. Adds an Analytics page branch and
    connects it to the visualisation component.

app/components/AnalyticsDashboard.tsx
    New UI component. Uses inline styles and your existing CSS variables and
    button classes. No global.css edits are required.

global.css
    Your existing global.css is intentionally not included or modified.
    The new component reuses its existing CSS variables and button classes.

backend/visualization_engine.py
    Reads CSV, XLSX, XLS and JSON files and creates Matplotlib/Seaborn charts.

backend/visualization_routes.py
    FastAPI POST /visualize endpoint. Returns chart PNGs as base64 data URIs.

backend/requirements-visualization.txt
    Python dependencies for this feature.

INSTALL THE FRONTEND FILES
--------------------------
1. Replace your existing app/page.tsx with this package's app/page.tsx.
2. Copy app/components/AnalyticsDashboard.tsx into your existing
   app/components/ folder. Do not delete your other components.
3. Leave your existing app/global.css exactly as it is. No CSS changes are
   required for this feature.

INSTALL THE BACKEND FILES
-------------------------
1. Copy backend/visualization_engine.py into the same backend folder as main.py.
2. Copy backend/visualization_routes.py into that same backend folder.
3. In your existing backend environment, install the feature dependencies:

   pip install -r requirements-visualization.txt

   Or, if you prefer not to replace/maintain a separate requirements file,
   install the missing packages individually:

   pip install matplotlib seaborn openpyxl xlrd scipy statsmodels

4. In main.py, add this import with your other imports:

   from visualization_routes import router as visualization_router

5. Immediately after the existing `app = FastAPI(...)` declaration, add:

   app.include_router(visualization_router)

   Keep your existing app, routes, CORS middleware, authentication and
   Supabase code. Do not create a second FastAPI app.

6. Restart FastAPI. Open http://127.0.0.1:8000/docs and confirm that
   POST /visualize appears under Visualisations.

HOW TO USE
----------
1. Start the Next.js frontend and FastAPI backend as usual.
2. Open GeoAnalysis > Analytics.
3. Click Add dataset and select CSV, XLSX, XLS or JSON files.
4. Click Generate visuals.
5. Charts appear on the Analytics page and each PNG can be downloaded.

CHARTS GENERATED AUTOMATICALLY
------------------------------
- Histogram: distribution of a numeric variable.
- Box plot: median, quartiles, spread and potential outliers.
- Correlation heatmap: relationships between numeric variables.
- Time-series line graph: daily mean where a recognisable date/time column
  and numeric measurement are available.
- Category comparison: mean numeric measurement by category.
- Scatter plot: relationship between two numeric variables with a fitted
  visual trend line.

NOTES
-----
- The endpoint accepts CSV, XLSX, XLS and JSON for chart generation.
  Your existing AI analysis upload formats are not changed.
- Each uploaded file is limited to 20 MB by this endpoint.
- Excel visualisation reads the first worksheet. Multi-sheet selection can
  be added as a follow-up feature.
- Charts are generated from the uploaded values. A box-plot point is a
  potential outlier, not proof of an error. Correlation is not causation.
- PNGs are returned as data URIs, so no StaticFiles mount or chart folder
  is needed for this first implementation.
- If your backend uses a package layout instead of running `uvicorn main:app`
  from the backend directory, the router import may need to be changed to a
  relative package import (for example, `from .visualization_routes ...`).

ROLLBACK
--------
If you need to temporarily disable the feature, remove the import and
`app.include_router(visualization_router)` from main.py, and restore your
previous page.tsx. Your original global.css remains unchanged.
