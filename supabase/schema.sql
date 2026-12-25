ii-- GeoAnalysis database schema
-- Paste this whole file into Supabase -> SQL Editor -> Run. Safe to re-run.
--
-- Model:
--   projects        a folder of work
--   files           original uploaded data (the file itself lives in Storage bucket "datasets")
--   analyses        one analysis = one investigation
--   analysis_files  which original files an analysis used (files used by an analysis cannot be deleted)
--   analysis_runs   every prompt + result inside an analysis (many per analysis)

create table if not exists public.projects (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 120),
  description text,
  created_at  timestamptz not null default now()
);

create table if not exists public.files (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id   uuid references public.projects(id) on delete set null,
  name         text not null,
  file_type    text not null default '',
  size_bytes   bigint not null,
  storage_path text not null unique,
  created_at   timestamptz not null default now()
);

create table if not exists public.analyses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id  uuid references public.projects(id) on delete set null,
  title       text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()  -- last activity, orders the chat history
);

-- For databases created before updated_at existed (safe to re-run):
alter table public.analyses add column if not exists updated_at timestamptz not null default now();
create index if not exists analyses_user_updated_idx on public.analyses (user_id, updated_at desc);

create table if not exists public.analysis_files (
  analysis_id uuid not null references public.analyses(id) on delete cascade,
  file_id     uuid not null references public.files(id) on delete restrict,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (analysis_id, file_id)
);

create table if not exists public.analysis_runs (
  id          uuid primary key default gen_random_uuid(),
  analysis_id uuid not null references public.analyses(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  prompt      text not null,
  result      text not null,
  model       text,
  created_at  timestamptz not null default now()
);

create index if not exists files_user_created_idx    on public.files (user_id, created_at desc);
create index if not exists files_project_idx         on public.files (project_id);
create index if not exists analyses_user_created_idx on public.analyses (user_id, created_at desc);
create index if not exists analyses_project_idx      on public.analyses (project_id);
create index if not exists analysis_runs_analysis_idx on public.analysis_runs (analysis_id, created_at desc);
create index if not exists analysis_files_file_idx   on public.analysis_files (file_id);

-- Optional to-do items inside a project
create table if not exists public.tasks (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 300),
  done       boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists tasks_project_idx on public.tasks (project_id, created_at);

-- ---------- Row Level Security: every user sees only their own rows ----------

alter table public.projects       enable row level security;
alter table public.files          enable row level security;
alter table public.analyses       enable row level security;
alter table public.analysis_files enable row level security;
alter table public.analysis_runs  enable row level security;
alter table public.tasks          enable row level security;

drop policy if exists "own projects" on public.projects;
create policy "own projects" on public.projects for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "own files" on public.files;
create policy "own files" on public.files for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
  );

drop policy if exists "own analyses" on public.analyses;
create policy "own analyses" on public.analyses for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
  );

drop policy if exists "own analysis files" on public.analysis_files;
create policy "own analysis files" on public.analysis_files for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.analyses a where a.id = analysis_id and a.user_id = (select auth.uid()))
    and exists (select 1 from public.files f    where f.id = file_id     and f.user_id = (select auth.uid()))
  );

drop policy if exists "own analysis runs" on public.analysis_runs;
create policy "own analysis runs" on public.analysis_runs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.analyses a where a.id = analysis_id and a.user_id = (select auth.uid()))
  );

drop policy if exists "own tasks" on public.tasks;
create policy "own tasks" on public.tasks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );

-- ---------- Storage: private bucket, one folder per user ----------

insert into storage.buckets (id, name, public, file_size_limit)
values ('datasets', 'datasets', false, 20971520)  -- 20 MB, same as your API limit
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "datasets read own"   on storage.objects;
drop policy if exists "datasets insert own" on storage.objects;
drop policy if exists "datasets delete own" on storage.objects;

create policy "datasets read own" on storage.objects for select to authenticated
  using (bucket_id = 'datasets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "datasets insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'datasets' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "datasets delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'datasets' and (storage.foldername(name))[1] = (select auth.uid())::text);


-- =====================================================================
-- REPORTING — structured analysis results + reports
-- Safe to re-run. Reports are built from saved analysis_results, never
-- from re-running the AI, and every report keeps a link to its sources.
--
--   analysis_results  structured output of one analysis run
--                     (statistical = calculated by pandas, finding, interpretation = AI text)
--   reports           one report (title, template type, status)
--   report_sources    which analyses a report was built from (data lineage;
--                     an analysis used by a report cannot be deleted)
--   report_versions   every generated version of a report (a revision adds a
--                     new version, it never overwrites an old one)
-- =====================================================================

create table if not exists public.analysis_results (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid() references auth.users(id) on delete cascade,
  analysis_id     uuid not null references public.analyses(id) on delete cascade,
  analysis_run_id uuid not null references public.analysis_runs(id) on delete cascade,
  result_type     text not null check (result_type in ('statistical', 'finding', 'interpretation')),
  result_data     jsonb not null,
  confidence      numeric check (confidence is null or (confidence >= 0 and confidence <= 1)),
  created_at      timestamptz not null default now()
);

create table if not exists public.reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id  uuid references public.projects(id) on delete set null,
  title       text not null check (char_length(title) between 1 and 200),
  report_type text not null default 'technical'
              check (report_type in ('executive_summary', 'technical', 'geological', 'data_analysis', 'exploration', 'custom')),
  status      text not null default 'draft' check (status in ('draft', 'generated')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.report_sources (
  report_id   uuid not null references public.reports(id) on delete cascade,
  analysis_id uuid not null references public.analyses(id) on delete restrict,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (report_id, analysis_id)
);

create table if not exists public.report_versions (
  id             uuid primary key default gen_random_uuid(),
  report_id      uuid not null references public.reports(id) on delete cascade,
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  version_number integer not null check (version_number >= 1),
  content        jsonb not null default '{}'::jsonb,   -- the assembled report (sections, findings used)
  exports        jsonb not null default '[]'::jsonb,   -- e.g. [{"format":"pdf","storage_path":"..."}]
  created_at     timestamptz not null default now(),
  unique (report_id, version_number)
);

create index if not exists analysis_results_analysis_idx on public.analysis_results (analysis_id, created_at);
create index if not exists analysis_results_run_idx      on public.analysis_results (analysis_run_id);
create index if not exists reports_user_updated_idx      on public.reports (user_id, updated_at desc);
create index if not exists reports_project_idx           on public.reports (project_id);
create index if not exists report_sources_analysis_idx   on public.report_sources (analysis_id);
create index if not exists report_versions_report_idx    on public.report_versions (report_id, version_number desc);

alter table public.analysis_results enable row level security;
alter table public.reports          enable row level security;
alter table public.report_sources   enable row level security;
alter table public.report_versions  enable row level security;

drop policy if exists "own analysis results" on public.analysis_results;
create policy "own analysis results" on public.analysis_results for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.analysis_runs r
      where r.id = analysis_run_id and r.analysis_id = analysis_results.analysis_id
        and r.user_id = (select auth.uid()))
  );

drop policy if exists "own reports" on public.reports;
create policy "own reports" on public.reports for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and (project_id is null or exists (
      select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid())))
  );

drop policy if exists "own report sources" on public.report_sources;
create policy "own report sources" on public.report_sources for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.reports r  where r.id = report_id   and r.user_id = (select auth.uid()))
    and exists (select 1 from public.analyses a where a.id = analysis_id and a.user_id = (select auth.uid()))
  );

drop policy if exists "own report versions" on public.report_versions;
create policy "own report versions" on public.report_versions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.reports r where r.id = report_id and r.user_id = (select auth.uid()))
  );

-- Storage: private bucket for generated report files (PDF / Word / Excel), one folder per user
insert into storage.buckets (id, name, public, file_size_limit)
values ('reports', 'reports', false, 52428800)  -- 50 MB
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "reports read own"   on storage.objects;
drop policy if exists "reports insert own" on storage.objects;
drop policy if exists "reports delete own" on storage.objects;

create policy "reports read own" on storage.objects for select to authenticated
  using (bucket_id = 'reports' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reports insert own" on storage.objects for insert to authenticated
  with check (bucket_id = 'reports' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "reports delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'reports' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- =====================================================================
-- Report hierarchy: chat summary -> task sub report -> project report
-- (applied to the live project as migration "add_report_hierarchy")
-- =====================================================================

-- Chat -> task link, plus the chat summary the user reviews
alter table public.analyses
  add column if not exists task_id uuid references public.tasks(id) on delete set null,
  add column if not exists summary text,
  add column if not exists summary_updated_at timestamptz,
  add column if not exists summary_approved_at timestamptz;

create index if not exists analyses_task_idx on public.analyses (task_id);

-- When the user cleared (ticked) the task
alter table public.tasks
  add column if not exists done_at timestamptz;

-- Task sub reports and project reports. One row per generation; the newest row is current.
-- source_ids: chat ids for a task report, task report ids for a project report.
create table if not exists public.rollup_reports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  project_id  uuid not null references public.projects(id) on delete cascade,
  task_id     uuid references public.tasks(id) on delete cascade,
  level       text not null check (level in ('task', 'project')),
  title       text not null check (char_length(title) between 1 and 200),
  body        text not null,
  model       text,
  source_ids  uuid[] not null default '{}',
  created_at  timestamptz not null default now(),
  check ((level = 'task') = (task_id is not null))
);

create index if not exists rollup_reports_project_idx on public.rollup_reports (project_id, level, created_at desc);
create index if not exists rollup_reports_task_idx    on public.rollup_reports (task_id, created_at desc);
create index if not exists rollup_reports_user_idx    on public.rollup_reports (user_id);

alter table public.rollup_reports enable row level security;

drop policy if exists "own rollup reports" on public.rollup_reports;
create policy "own rollup reports" on public.rollup_reports for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.projects p where p.id = project_id and p.user_id = (select auth.uid()))
  );

-- Chat-level period reports (applied as migration "allow_chat_level_rollup_reports")
-- NOTE: the period columns (period, period_start, period_end) and their checks were added by the
-- separate migration "periodic_reports_on_rollup"; add that SQL to this file too.
alter table public.rollup_reports drop constraint if exists rollup_reports_level_check;
alter table public.rollup_reports
  add constraint rollup_reports_level_check check (level in ('chat', 'task', 'project'));

alter table public.rollup_reports drop constraint if exists rollup_chat_needs_period_check;
alter table public.rollup_reports
  add constraint rollup_chat_needs_period_check check (level <> 'chat' or period <> 'on_completion');

-- =====================================================================
-- File sections: a stored file split into sections, and the sections each chat uses
-- (applied to the live project as migration "add_file_sections")
-- =====================================================================
create table if not exists public.file_sections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  file_id     uuid not null references public.files(id) on delete cascade,
  position    integer not null check (position >= 1),
  title       text not null,
  kind        text not null default 'text',
  preview     text not null default '',
  text        text not null,
  char_count  integer not null check (char_count >= 0),
  created_at  timestamptz not null default now(),
  unique (file_id, position)
);

create table if not exists public.chat_sections (
  analysis_id uuid not null references public.analyses(id) on delete cascade,
  section_id  uuid not null references public.file_sections(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (analysis_id, section_id)
);

create index if not exists file_sections_user_idx    on public.file_sections (user_id);
create index if not exists chat_sections_section_idx on public.chat_sections (section_id);
create index if not exists chat_sections_user_idx    on public.chat_sections (user_id);

alter table public.file_sections enable row level security;
alter table public.chat_sections enable row level security;

drop policy if exists "own file sections" on public.file_sections;
create policy "own file sections" on public.file_sections for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.files f where f.id = file_id and f.user_id = (select auth.uid()))
  );

drop policy if exists "own chat sections" on public.chat_sections;
create policy "own chat sections" on public.chat_sections for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.analyses a where a.id = analysis_id and a.user_id = (select auth.uid()))
    and exists (select 1 from public.file_sections s where s.id = section_id and s.user_id = (select auth.uid()))
  );


-- =====================================================================
-- File profiles: the Python statistics of a CSV/Excel file, saved so they are not recalculated
-- (applied to the live project as migration "add_file_profiles")
-- =====================================================================
create table if not exists public.file_profiles (
  file_id     uuid primary key references public.files(id) on delete cascade,
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  profile     jsonb not null,
  created_at  timestamptz not null default now()
);

create index if not exists file_profiles_user_idx on public.file_profiles (user_id);

alter table public.file_profiles enable row level security;

drop policy if exists "own file profiles" on public.file_profiles;
create policy "own file profiles" on public.file_profiles for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.files f where f.id = file_id and f.user_id = (select auth.uid()))
  );


-- =====================================================================
-- Data Explorer state: cleaning/shaping steps and the current view, saved per file and
-- sheet so the user's work is there whether or not they are signed in right now
-- (applied to the live project as migration "add_data_explorer_state")
-- =====================================================================
create table if not exists public.file_sheet_state (
  file_id      uuid not null references public.files(id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  sheet        text not null default '',
  transforms   jsonb not null default '[]'::jsonb,
  view         jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now(),
  primary key (file_id, sheet)
);

create index if not exists file_sheet_state_user_idx on public.file_sheet_state (user_id);

alter table public.file_sheet_state enable row level security;

drop policy if exists "own file sheet state" on public.file_sheet_state;
create policy "own file sheet state" on public.file_sheet_state for all to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.files f where f.id = file_id and f.user_id = (select auth.uid()))
  );
