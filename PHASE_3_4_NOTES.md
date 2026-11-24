# InsightAI – Phase 3 and 4

## What was added

**Phase 3 – Analysis retrieval** ("Saved Analyses" in the sidebar)
- List every saved analysis with search and a project filter. Each row shows its question, result and file counts, and whether it is used in a report.
- "View results" reopens an analysis from the database (no AI call): source datasets, calculated statistics tables, recorded findings and AI interpretations, each labelled Calculated / Recorded finding / AI-generated.
- Analyses saved before structured results existed still open and show their written answers.
- "Open chat" continues the conversation. "Use in a report" jumps to the builder with that analysis selected.

**Phase 4 – Report builder with templates** ("Reports" in the sidebar)
- Choose one or more saved analyses, then a template: Executive Summary, Technical Analysis, Geological Report, Data Analysis Report, Exploration Report, or Custom (pick your own sections).
- The report is assembled from the stored results into the template's sections and saved as `report_versions` version 1, with `report_sources` recording which analyses it came from.
- Reopening a report reads the saved version. Nothing is recalculated and the AI is not called.
- Narrative sections (executive summary, background, discussion, conclusions, recommendations) are marked "Narrative pending". That is phase 5.
- Light validation lists what is missing (analyses without stored results or files, no statistics, empty sections).

## Files

New
- `frontend/lib/reports.ts` – templates, section library, assembly logic, readers for stored result data
- `frontend/app/components/AnalysisLibrary.tsx` – Saved Analyses screen
- `frontend/app/components/ReportsView.tsx` – report list, builder and preview
- `frontend/app/components/ResultBlocks.tsx` – shared display for stats tables, findings, AI text
- `frontend/app/components/shared.tsx` – helpers moved out of WorkspaceViews.tsx so the new screens can share them

Changed
- `frontend/lib/db.ts` – added listAnalyses, getAnalysisDetail, listReports, getReport, createReport, deleteReport; deleting an analysis that a report uses now gives a clear message
- `frontend/app/components/WorkspaceViews.tsx` – imports the shared helpers, routes the two new screens
- `frontend/app/page.tsx` – "Saved Analyses" nav item, and both new pages are workspace views

Unchanged: `backend/main.py` and `supabase/schema.sql`. The tables, RLS policies and result records from phases 1-2 already cover everything here.

## Notes
- Like the rest of the app, the new screens read and write Supabase directly from the frontend, with RLS enforcing "own rows only". That is why there are no new FastAPI `/reports` endpoints yet. They become useful in phase 6, when PDF/DOCX/XLSX generation needs Python.
- "Key observations" are produced by fixed rules from the calculated statistics (values outside the IQR range, columns missing 5% or more, duplicate rows). They are labelled Calculated and are not AI-written.
- A report is placed in a project only when every selected analysis belongs to that same project.
- Charts and maps show "nothing stored" for now, since `analysis_assets` is not populated yet.
