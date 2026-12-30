import { API_URL } from "./config";
import { getSupabase } from "./supabase";

/**
 * Reports are assembled from analyses that are already saved (analysis_runs +
 * analysis_results). The AI is never called here: every figure comes from the
 * calculated statistics, and the AI's earlier written answers are included
 * as clearly labelled interpretation.
 */

// ------------------------------------------------------------------ templates

export type ReportType =
  | "executive_summary"
  | "technical"
  | "geological"
  | "data_analysis"
  | "exploration"
  | "custom";

export type SectionId =
  | "summary"
  | "background"
  | "data_sources"
  | "analytical_results"
  | "key_findings"
  | "data_quality"
  | "ai_interpretation"
  | "validation"
  | "appendix";

export const SECTION_LABELS: Record<SectionId, string> = {
  summary: "Summary",
  background: "Analyses and questions",
  data_sources: "Data sources and methodology",
  analytical_results: "Analytical results",
  key_findings: "Key statistical findings",
  data_quality: "Data quality",
  ai_interpretation: "AI interpretation",
  validation: "Validation",
  appendix: "Source references",
};

export const ALL_SECTIONS = Object.keys(SECTION_LABELS) as SectionId[];

export const REPORT_TEMPLATES: {
  id: ReportType;
  label: string;
  description: string;
  sections: SectionId[];
}[] = [
  {
    id: "executive_summary",
    label: "Executive summary",
    description: "Short overview for decision-makers: headline figures and an excerpt of the interpretation.",
    sections: ["summary", "key_findings", "ai_interpretation", "validation", "appendix"],
  },
  {
    id: "technical",
    label: "Technical analysis",
    description: "Detailed professional analysis with full statistics tables and complete interpretation.",
    sections: [
      "summary",
      "background",
      "data_sources",
      "analytical_results",
      "data_quality",
      "ai_interpretation",
      "validation",
      "appendix",
    ],
  },
  {
    id: "geological",
    label: "Geological report",
    description: "Geological interpretation supported by the calculated statistics and data sources.",
    sections: [
      "summary",
      "background",
      "data_sources",
      "analytical_results",
      "key_findings",
      "ai_interpretation",
      "data_quality",
      "validation",
      "appendix",
    ],
  },
  {
    id: "data_analysis",
    label: "Data analysis report",
    description: "Statistical and analytical findings only, without the AI narrative.",
    sections: ["summary", "data_sources", "analytical_results", "key_findings", "data_quality", "validation", "appendix"],
  },
  {
    id: "exploration",
    label: "Exploration report",
    description: "Exploration results: key findings, interpretation excerpt and data quality.",
    sections: ["summary", "background", "data_sources", "key_findings", "ai_interpretation", "data_quality", "validation", "appendix"],
  },
  {
    id: "custom",
    label: "Custom report",
    description: "Choose exactly which sections to include.",
    sections: ALL_SECTIONS,
  },
];

export function templateLabel(type: string) {
  return REPORT_TEMPLATES.find((item) => item.id === type)?.label ?? type;
}

// -------------------------------------------------------------- stored content

export type Origin = "calculated" | "recorded" | "ai_interpretation" | "template";

export type ReportBlock =
  | { kind: "paragraph"; text: string; origin?: Origin }
  | { kind: "bullets"; items: string[]; origin?: Origin }
  | { kind: "table"; columns: string[]; rows: string[][]; caption?: string; origin: Origin }
  | { kind: "narrative"; heading: string; text: string; model: string | null; excerpt: boolean }
  | {
      kind: "checks";
      items: { status: "pass" | "warn" | "info"; check: string; detail: string }[];
    };

export type ReportSection = {
  id: SectionId | `narrative_${string}`;
  heading: string;
  blocks: ReportBlock[];
};

export type SourceRef = {
  analysis_id: string;
  title: string;
  created_at: string;
  files: string[];
  models: string[];
  run_count: number;
};

export type ReportContent = {
  schema: 1;
  title: string;
  template: ReportType;
  template_label: string;
  generated_at: string;
  project: string | null;
  section_ids: SectionId[];
  sources: SourceRef[];
  sections: ReportSection[];
  /** Set when this version was made by restoring an earlier one. */
  restored_from?: number;
  /** Present once the AI has written the narrative sections for this version. */
  narrative?: {
    model: string | null;
    generated_at: string;
    numbers_checked: number;
    ungrounded: string[];
  };
};

// ---------------------------------------------------------------- list types

export type ReportSummary = {
  id: string;
  title: string;
  report_type: ReportType;
  status: "draft" | "generated";
  project_name: string | null;
  created_at: string;
  updated_at: string;
  analysis_count: number;
  version_count: number;
};

export type AnalysisOption = {
  id: string;
  title: string;
  created_at: string;
  project_id: string | null;
  project_name: string | null;
  run_count: number;
  statistical_count: number;
  file_names: string[];
};

export type ExportFormat = "pdf" | "docx" | "xlsx";

export const EXPORT_FORMATS: { id: ExportFormat; label: string; hint: string }[] = [
  { id: "pdf", label: "PDF", hint: "Final report" },
  { id: "docx", label: "Word", hint: "Editable report" },
  { id: "xlsx", label: "Excel", hint: "Supporting tables" },
];

/** A generated file kept in the private `reports` storage bucket. */
export type ExportRecord = {
  format: ExportFormat;
  storage_path: string;
  size_bytes: number;
  created_at: string;
};

export type ReportVersion = {
  id: string;
  version_number: number;
  created_at: string;
  content: ReportContent;
  exports: ExportRecord[];
};

export type ReportDetail = {
  id: string;
  title: string;
  report_type: ReportType;
  status: "draft" | "generated";
  project_name: string | null;
  created_at: string;
  updated_at: string;
  sources: { analysis_id: string; title: string; created_at: string }[];
  versions: ReportVersion[]; // newest first
};

// ------------------------------------------------------------------- helpers

function fail(error: { message: string }): never {
  const missingTable = /schema cache|does not exist|could not find the table/i.test(error.message);

  throw new Error(
    missingTable
      ? `${error.message} — run the updated supabase/schema.sql in the Supabase SQL Editor to add the reporting tables.`
      : error.message
  );
}

/** Supabase returns a to-one embed as an object, but typings can make it an array. */
function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function countOf(value: { count: number }[] | null | undefined) {
  return value?.[0]?.count ?? 0;
}

function bytesLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function num(value: unknown): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

function plural(count: number, word: string) {
  if (count === 1) return `${count} ${word}`;
  return `${count} ${word.endsWith("is") ? `${word.slice(0, -2)}es` : `${word}s`}`;
}

/** Shortens long text at a sentence or word boundary. */
function excerptOf(text: string, limit = 1200) {
  if (text.length <= limit) return { text, cut: false };

  const slice = text.slice(0, limit);
  const sentence = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(".\n"));
  const end = sentence > limit * 0.5 ? sentence + 1 : slice.lastIndexOf(" ");

  return { text: `${slice.slice(0, end > 0 ? end : limit).trimEnd()} …`, cut: true };
}

// ---------------------------------------------------------- loading raw data

type StatColumn = {
  name: string;
  dtype: string;
  count: number;
  missing: number;
  mean?: number | null;
  std?: number | null;
  min?: number | null;
  q1?: number | null;
  median?: number | null;
  q3?: number | null;
  max?: number | null;
  outliers_iqr?: number;
  outlier_bounds?: (number | null)[];
  unique?: number;
  top_values?: { value: string; count: number }[];
};

type StatRecord = {
  source_file: string;
  rows: number;
  column_count: number;
  missing_cells: number;
  duplicate_rows: number;
  columns: StatColumn[];
};

type StoredStat = StatRecord & { analysisId: string };

type StoredNarrative = {
  analysisId: string;
  createdAt: string;
  model: string | null;
  question: string;
  text: string;
};

type AnalysisData = {
  id: string;
  title: string;
  created_at: string;
  files: { name: string; file_type: string; size_bytes: number }[];
  runCount: number;
  models: string[];
  stats: StoredStat[];
  narratives: StoredNarrative[];
};

type AnalysisRow = {
  id: string;
  title: string;
  created_at: string;
  analysis_files: { files: { name: string; file_type: string; size_bytes: number } | { name: string; file_type: string; size_bytes: number }[] | null }[] | null;
};

type RunRow = {
  id: string;
  analysis_id: string;
  prompt: string;
  result: string;
  model: string | null;
  created_at: string;
};

type ResultRow = {
  analysis_id: string;
  analysis_run_id: string;
  result_type: string;
  result_data: Record<string, unknown> | null;
  created_at: string;
};

function isStatRecord(value: unknown): value is StatRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return typeof record.source_file === "string" && Array.isArray(record.columns);
}

async function loadAnalysisData(analysisIds: string[]): Promise<AnalysisData[]> {
  const supabase = getSupabase();

  const [analyses, runs, results] = await Promise.all([
    supabase
      .from("analyses")
      .select("id,title,created_at,analysis_files(files(name,file_type,size_bytes))")
      .in("id", analysisIds),
    supabase
      .from("analysis_runs")
      .select("id,analysis_id,prompt,result,model,created_at")
      .in("analysis_id", analysisIds)
      .order("created_at", { ascending: true }),
    supabase
      .from("analysis_results")
      .select("analysis_id,analysis_run_id,result_type,result_data,created_at")
      .in("analysis_id", analysisIds)
      .order("created_at", { ascending: true }),
  ]);

  if (analyses.error) fail(analyses.error);
  if (runs.error) fail(runs.error);
  if (results.error) fail(results.error);

  const runRows = (runs.data ?? []) as RunRow[];
  const resultRows = (results.data ?? []) as ResultRow[];

  return ((analyses.data ?? []) as unknown as AnalysisRow[])
    .map((analysis) => {
      const files = (analysis.analysis_files ?? [])
        .map((link) => one(link.files))
        .filter((file): file is { name: string; file_type: string; size_bytes: number } => Boolean(file));

      const ownRuns = runRows.filter((run) => run.analysis_id === analysis.id);
      const ownResults = resultRows.filter((row) => row.analysis_id === analysis.id);

      // One statistics record per source file: the most recent calculation wins,
      // so a chat that re-sent the same file for every question is not repeated.
      const latestStats = new Map<string, StoredStat>();

      for (const row of ownResults) {
        if (row.result_type === "statistical" && isStatRecord(row.result_data)) {
          latestStats.set(row.result_data.source_file, { ...row.result_data, analysisId: analysis.id });
        }
      }

      const narratives: StoredNarrative[] = ownRuns.map((run) => {
        const stored = ownResults.find(
          (row) => row.analysis_run_id === run.id && row.result_type === "interpretation"
        );
        const narrative = stored?.result_data?.narrative;

        return {
          analysisId: analysis.id,
          createdAt: run.created_at,
          model: run.model,
          question: run.prompt,
          text: typeof narrative === "string" && narrative.trim() ? narrative : run.result,
        };
      });

      return {
        id: analysis.id,
        title: analysis.title,
        created_at: analysis.created_at,
        files,
        runCount: ownRuns.length,
        models: [...new Set(ownRuns.map((run) => run.model).filter((m): m is string => Boolean(m)))],
        stats: [...latestStats.values()],
        narratives,
      };
    })
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
}

// ------------------------------------------------------------------ assembly

function summarySection(data: AnalysisData[]): ReportSection {
  const files = new Set(data.flatMap((item) => item.files.map((file) => file.name)));
  const stats = data.flatMap((item) => item.stats);
  const narratives = data.flatMap((item) => item.narratives);
  const models = [...new Set(data.flatMap((item) => item.models))];

  const rows = stats.reduce((sum, item) => sum + item.rows, 0);
  const outlierColumns = stats.flatMap((item) => item.columns).filter((col) => (col.outliers_iqr ?? 0) > 0);

  const items = [
    `${plural(data.length, "analysis")} combined, covering ${plural(files.size, "data file")}.`,
  ];

  if (stats.length) {
    items.push(
      `Calculated statistics for ${plural(stats.length, "table")} (${rows.toLocaleString()} rows in total).`
    );
    items.push(
      outlierColumns.length
        ? `${plural(outlierColumns.length, "column")} ${outlierColumns.length === 1 ? "contains" : "contain"} values outside the 1.5 × IQR range.`
        : "No values outside the 1.5 × IQR range were found in the calculated columns."
    );
  } else {
    items.push("No calculated statistics are stored for these analyses.");
  }

  items.push(
    narratives.length
      ? `${plural(narratives.length, "AI interpretation")} included${models.length ? ` (model: ${models.join(", ")})` : ""}.`
      : "No AI interpretation is included."
  );

  return {
    id: "summary",
    heading: SECTION_LABELS.summary,
    blocks: [
      { kind: "bullets", items, origin: "recorded" },
      {
        kind: "paragraph",
        text: "Figures marked Calculated come from the uploaded files. Text marked AI interpretation was written by an AI model and should be reviewed by a qualified geologist.",
      },
    ],
  };
}

function backgroundSection(data: AnalysisData[]): ReportSection {
  const items = data.flatMap((analysis) =>
    analysis.narratives.map((item) => {
      const question = item.question.replace(/\s+/g, " ").trim();
      return `${analysis.title} (${dateLabel(item.createdAt)}): ${question.length > 220 ? `${question.slice(0, 220)}…` : question}`;
    })
  );

  return {
    id: "background",
    heading: SECTION_LABELS.background,
    blocks: [
      { kind: "paragraph", text: "Questions put to the AI Geologist in the selected analyses:" },
      { kind: "bullets", items: items.length ? items : ["No questions were recorded."], origin: "recorded" },
    ],
  };
}

function dataSourcesSection(data: AnalysisData[], template: ReportType): ReportSection {
  const byFile = new Map<string, { type: string; size: number; analyses: Set<string> }>();

  for (const analysis of data) {
    for (const file of analysis.files) {
      const entry = byFile.get(file.name) ?? { type: file.file_type, size: file.size_bytes, analyses: new Set<string>() };
      entry.analyses.add(analysis.title);
      byFile.set(file.name, entry);
    }
  }

  const models = [...new Set(data.flatMap((item) => item.models))];

  return {
    id: "data_sources",
    heading: template === "technical" || template === "geological" ? SECTION_LABELS.data_sources : "Data sources",
    blocks: [
      {
        kind: "table",
        origin: "recorded",
        columns: ["File", "Type", "Size", "Used in"],
        rows: [...byFile.entries()].map(([name, entry]) => [
          name,
          entry.type.replace(".", "").toUpperCase() || "—",
          bytesLabel(entry.size),
          [...entry.analyses].join("; "),
        ]),
      },
      {
        kind: "paragraph",
        text: `Statistics were calculated with pandas directly from the uploaded CSV and Excel files. Outliers use the 1.5 × IQR rule. Interpretation text was generated by ${models.length ? models.join(", ") : "an AI model"} and is not a calculated result.`,
      },
    ],
  };
}

function analyticalResultsSection(data: AnalysisData[]): ReportSection {
  const blocks: ReportBlock[] = [];

  for (const analysis of data) {
    for (const stat of analysis.stats) {
      const numeric = stat.columns.filter((col) => col.mean !== undefined);
      const other = stat.columns.filter((col) => col.mean === undefined);
      const caption = `${stat.source_file} — ${analysis.title}`;

      blocks.push({
        kind: "paragraph",
        origin: "calculated",
        text: `${stat.source_file}: ${stat.rows.toLocaleString()} rows, ${stat.column_count} columns, ${stat.missing_cells.toLocaleString()} missing cells, ${stat.duplicate_rows.toLocaleString()} duplicate rows.`,
      });

      if (numeric.length) {
        blocks.push({
          kind: "table",
          origin: "calculated",
          caption: `Numeric columns — ${caption}`,
          columns: ["Column", "Count", "Missing", "Mean", "Std dev", "Min", "Median", "Max", "Outliers (IQR)"],
          rows: numeric.map((col) => [
            col.name,
            num(col.count),
            num(col.missing),
            num(col.mean),
            num(col.std),
            num(col.min),
            num(col.median),
            num(col.max),
            col.outliers_iqr === undefined ? "—" : num(col.outliers_iqr),
          ]),
        });
      }

      if (other.length) {
        blocks.push({
          kind: "table",
          origin: "calculated",
          caption: `Other columns — ${caption}`,
          columns: ["Column", "Type", "Count", "Missing", "Unique", "Most common"],
          rows: other.map((col) => [
            col.name,
            col.dtype,
            num(col.count),
            num(col.missing),
            num(col.unique),
            (col.top_values ?? [])
              .slice(0, 3)
              .map((item) => `${item.value} (${item.count})`)
              .join(", ") || "—",
          ]),
        });
      }
    }
  }

  if (!blocks.length) {
    blocks.push({
      kind: "paragraph",
      text: "No calculated statistics are stored for the selected analyses. Statistics are saved for CSV and Excel files analysed after the reporting update; ask the question again to record them.",
    });
  }

  return { id: "analytical_results", heading: SECTION_LABELS.analytical_results, blocks };
}

function keyFindingsSection(data: AnalysisData[]): ReportSection {
  const stats = data.flatMap((analysis) => analysis.stats);
  const outliers = stats
    .flatMap((stat) => stat.columns.map((col) => ({ stat, col })))
    .filter(({ col }) => (col.outliers_iqr ?? 0) > 0)
    .sort((a, b) => (b.col.outliers_iqr ?? 0) - (a.col.outliers_iqr ?? 0))
    .slice(0, 10);

  const gaps = stats
    .flatMap((stat) => stat.columns.map((col) => ({ stat, col })))
    .filter(({ col }) => col.missing > 0)
    .sort((a, b) => b.col.missing - a.col.missing)
    .slice(0, 10);

  const blocks: ReportBlock[] = [];

  if (outliers.length) {
    blocks.push({ kind: "paragraph", text: "Columns with the most values outside the 1.5 × IQR range:" });
    blocks.push({
      kind: "bullets",
      origin: "calculated",
      items: outliers.map(({ stat, col }) => {
        const [low, high] = col.outlier_bounds ?? [];
        return `${col.name} (${stat.source_file}): ${plural(col.outliers_iqr ?? 0, "value")} outside ${num(low)} to ${num(high)}; median ${num(col.median)}, maximum ${num(col.max)}.`;
      }),
    });
  } else {
    blocks.push({
      kind: "paragraph",
      origin: "calculated",
      text: stats.length
        ? "No values outside the 1.5 × IQR range were found in the calculated columns."
        : "No calculated statistics are available to review.",
    });
  }

  if (gaps.length) {
    blocks.push({ kind: "paragraph", text: "Columns with the most missing values:" });
    blocks.push({
      kind: "bullets",
      origin: "calculated",
      items: gaps.map(({ stat, col }) => {
        const total = col.count + col.missing;
        const share = total ? ` (${((col.missing / total) * 100).toFixed(1)}%)` : "";
        return `${col.name} (${stat.source_file}): ${col.missing.toLocaleString()} of ${total.toLocaleString()} values missing${share}.`;
      }),
    });
  }

  return { id: "key_findings", heading: SECTION_LABELS.key_findings, blocks };
}

function dataQualitySection(data: AnalysisData[]): ReportSection {
  const stats = data.flatMap((analysis) => analysis.stats);
  const withoutStats = data.filter((analysis) => analysis.stats.length === 0);
  const blocks: ReportBlock[] = [];

  if (stats.length) {
    blocks.push({
      kind: "table",
      origin: "calculated",
      columns: ["File", "Rows", "Columns", "Missing cells", "Missing %", "Duplicate rows"],
      rows: stats.map((stat) => {
        const cells = stat.rows * stat.column_count;
        return [
          stat.source_file,
          num(stat.rows),
          num(stat.column_count),
          num(stat.missing_cells),
          cells ? `${((stat.missing_cells / cells) * 100).toFixed(1)}%` : "—",
          num(stat.duplicate_rows),
        ];
      }),
    });
  }

  if (withoutStats.length) {
    blocks.push({
      kind: "paragraph",
      text: `Limitation: no calculated statistics are stored for ${withoutStats.map((item) => `"${item.title}"`).join(", ")}. Only the AI's written answer is available for these analyses.`,
    });
  }

  if (!blocks.length) {
    blocks.push({ kind: "paragraph", text: "No data quality information is available." });
  }

  return { id: "data_quality", heading: SECTION_LABELS.data_quality, blocks };
}

function interpretationSection(data: AnalysisData[], template: ReportType): ReportSection {
  const excerpt = template === "executive_summary" || template === "exploration";
  const blocks: ReportBlock[] = [];

  for (const analysis of data) {
    for (const item of analysis.narratives) {
      const shown = excerpt ? excerptOf(item.text) : { text: item.text, cut: false };

      blocks.push({
        kind: "narrative",
        heading: `${analysis.title} — ${dateLabel(item.createdAt)}`,
        text: shown.text,
        model: item.model,
        excerpt: shown.cut,
      });
    }
  }

  if (!blocks.length) {
    blocks.push({ kind: "paragraph", text: "No AI interpretation is stored for the selected analyses." });
  }

  return {
    id: "ai_interpretation",
    heading: template === "geological" ? "Geological interpretation" : SECTION_LABELS.ai_interpretation,
    blocks,
  };
}

function validationSection(data: AnalysisData[]): ReportSection {
  const stats = data.flatMap((analysis) => analysis.stats);
  const fileNames = new Set(data.flatMap((analysis) => analysis.files.map((file) => file.name)));
  const untraceable = stats.filter((stat) => !fileNames.has(stat.source_file));
  const withoutStats = data.filter((analysis) => analysis.stats.length === 0);
  const narratives = data.flatMap((analysis) => analysis.narratives);

  const items: { status: "pass" | "warn" | "info"; check: string; detail: string }[] = [
    untraceable.length
      ? {
          status: "warn",
          check: "Every figure traces to a source file",
          detail: `${plural(untraceable.length, "statistics table")} refer to a file that is no longer linked to its analysis: ${untraceable.map((s) => s.source_file).join(", ")}.`,
        }
      : {
          status: "pass",
          check: "Every figure traces to a source file",
          detail: stats.length
            ? "All calculated statistics name a file linked to their analysis."
            : "No calculated statistics to trace.",
        },
    withoutStats.length
      ? {
          status: "warn",
          check: "Calculated statistics for every analysis",
          detail: `Missing for: ${withoutStats.map((item) => item.title).join(", ")}.`,
        }
      : { status: "pass", check: "Calculated statistics for every analysis", detail: "Every selected analysis has stored statistics." },
    narratives.length
      ? { status: "pass", check: "Source analyses and models recorded", detail: "Analyses, files and models are listed under Source references." }
      : { status: "warn", check: "Source analyses and models recorded", detail: "No AI interpretation is stored." },
    {
      status: "info",
      check: "Units and measurements",
      detail: "Units are not checked automatically. Confirm them against the original files.",
    },
    {
      status: "info",
      check: "Interpretation versus calculated results",
      detail: "The AI interpretation is not cross-checked against the statistics. Review it before use.",
    },
  ];

  return { id: "validation", heading: SECTION_LABELS.validation, blocks: [{ kind: "checks", items }] };
}

function appendixSection(data: AnalysisData[]): ReportSection {
  return {
    id: "appendix",
    heading: SECTION_LABELS.appendix,
    blocks: [
      {
        kind: "table",
        origin: "recorded",
        columns: ["Analysis", "Created", "Runs", "Models", "Data files"],
        rows: data.map((analysis) => [
          analysis.title,
          dateLabel(analysis.created_at),
          String(analysis.runCount),
          analysis.models.join(", ") || "—",
          analysis.files.map((file) => file.name).join(", ") || "—",
        ]),
      },
      {
        kind: "paragraph",
        text: "Each finding in this report comes from the analyses listed above and their source files.",
      },
    ],
  };
}

export function assembleReport(input: {
  title: string;
  type: ReportType;
  projectName: string | null;
  sectionIds: SectionId[];
  data: AnalysisData[];
}): ReportContent {
  const { data, type } = input;

  const builders: Record<SectionId, () => ReportSection> = {
    summary: () => summarySection(data),
    background: () => backgroundSection(data),
    data_sources: () => dataSourcesSection(data, type),
    analytical_results: () => analyticalResultsSection(data),
    key_findings: () => keyFindingsSection(data),
    data_quality: () => dataQualitySection(data),
    ai_interpretation: () => interpretationSection(data, type),
    validation: () => validationSection(data),
    appendix: () => appendixSection(data),
  };

  // Keep the canonical section order, whatever order the ids arrive in.
  const sectionIds = ALL_SECTIONS.filter((id) => input.sectionIds.includes(id));

  return {
    schema: 1,
    title: input.title,
    template: type,
    template_label: templateLabel(type),
    generated_at: new Date().toISOString(),
    project: input.projectName,
    section_ids: sectionIds,
    sources: data.map((analysis) => ({
      analysis_id: analysis.id,
      title: analysis.title,
      created_at: analysis.created_at,
      files: analysis.files.map((file) => file.name),
      models: analysis.models,
      run_count: analysis.runCount,
    })),
    sections: sectionIds.map((id) => builders[id]()),
  };
}

// ----------------------------------------------------------- database access

type ReportRow = {
  id: string;
  title: string;
  report_type: ReportType;
  status: "draft" | "generated";
  created_at: string;
  updated_at: string;
  projects: { name: string } | { name: string }[] | null;
  report_sources?: { count: number }[] | null;
  report_versions?: { count: number }[] | null;
};

export async function listAnalysisOptions(): Promise<AnalysisOption[]> {
  const { data, error } = await getSupabase()
    .from("analyses")
    .select(
      "id,title,created_at,project_id,projects(name),analysis_runs(count),analysis_results(count),analysis_files(files(name))"
    )
    .order("updated_at", { ascending: false });

  if (error) fail(error);

  type Row = {
    id: string;
    title: string;
    created_at: string;
    project_id: string | null;
    projects: { name: string } | { name: string }[] | null;
    analysis_runs: { count: number }[] | null;
    analysis_results: { count: number }[] | null;
    analysis_files: { files: { name: string } | { name: string }[] | null }[] | null;
  };

  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    title: row.title,
    created_at: row.created_at,
    project_id: row.project_id,
    project_name: one(row.projects)?.name ?? null,
    run_count: countOf(row.analysis_runs),
    statistical_count: countOf(row.analysis_results),
    file_names: (row.analysis_files ?? [])
      .map((link) => one(link.files)?.name)
      .filter((name): name is string => Boolean(name)),
  }));
}

export async function listReports(): Promise<ReportSummary[]> {
  const { data, error } = await getSupabase()
    .from("reports")
    .select("id,title,report_type,status,created_at,updated_at,projects(name),report_sources(count),report_versions(count)")
    .order("updated_at", { ascending: false });

  if (error) fail(error);

  return ((data ?? []) as unknown as ReportRow[]).map((row) => ({
    id: row.id,
    title: row.title,
    report_type: row.report_type,
    status: row.status,
    project_name: one(row.projects)?.name ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    analysis_count: countOf(row.report_sources),
    version_count: countOf(row.report_versions),
  }));
}

export async function getReportDetail(reportId: string): Promise<ReportDetail> {
  const supabase = getSupabase();

  const [report, sources, versions] = await Promise.all([
    supabase
      .from("reports")
      .select("id,title,report_type,status,created_at,updated_at,projects(name)")
      .eq("id", reportId)
      .single(),
    supabase.from("report_sources").select("analysis_id,analyses(id,title,created_at)").eq("report_id", reportId),
    supabase
      .from("report_versions")
      .select("id,version_number,created_at,content,exports")
      .eq("report_id", reportId)
      .order("version_number", { ascending: false }),
  ]);

  if (report.error || !report.data) fail(report.error ?? { message: "Report not found." });
  if (sources.error) fail(sources.error);
  if (versions.error) fail(versions.error);

  const row = report.data as unknown as ReportRow;

  type SourceRow = {
    analysis_id: string;
    analyses: { id: string; title: string; created_at: string } | { id: string; title: string; created_at: string }[] | null;
  };

  return {
    id: row.id,
    title: row.title,
    report_type: row.report_type,
    status: row.status,
    project_name: one(row.projects)?.name ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    sources: ((sources.data ?? []) as unknown as SourceRow[]).map((item) => ({
      analysis_id: item.analysis_id,
      title: one(item.analyses)?.title ?? "Analysis",
      created_at: one(item.analyses)?.created_at ?? "",
    })),
    versions: (versions.data ?? []) as unknown as ReportVersion[],
  };
}

/**
 * Builds a new version from the analyses currently stored. Earlier versions are
 * never changed, so a revision keeps the full history.
 */
export async function generateReportVersion(
  reportId: string,
  options: { sectionIds?: SectionId[] } = {}
): Promise<number> {
  const supabase = getSupabase();

  const [report, sources, latest] = await Promise.all([
    supabase.from("reports").select("title,report_type,projects(name)").eq("id", reportId).single(),
    supabase.from("report_sources").select("analysis_id").eq("report_id", reportId),
    supabase
      .from("report_versions")
      .select("version_number,content")
      .eq("report_id", reportId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (report.error || !report.data) fail(report.error ?? { message: "Report not found." });
  if (sources.error) fail(sources.error);
  if (latest.error) fail(latest.error);

  const row = report.data as unknown as {
    title: string;
    report_type: ReportType;
    projects: { name: string } | { name: string }[] | null;
  };

  const analysisIds = (sources.data ?? []).map((item) => item.analysis_id as string);

  if (!analysisIds.length) throw new Error("This report has no source analyses.");

  const previous = latest.data as { version_number: number; content: ReportContent } | null;

  const template = REPORT_TEMPLATES.find((item) => item.id === row.report_type);

  // A custom report keeps the sections it was created with.
  const sectionIds =
    options.sectionIds ??
    (row.report_type === "custom" ? previous?.content?.section_ids : undefined) ??
    template?.sections ??
    ALL_SECTIONS;

  const data = await loadAnalysisData(analysisIds);

  const content = assembleReport({
    title: row.title,
    type: row.report_type,
    projectName: one(row.projects)?.name ?? null,
    sectionIds,
    data,
  });

  return saveVersion(reportId, content, previous?.version_number ?? 0);
}

/** Stores content as the next version and marks the report generated. */
async function saveVersion(reportId: string, content: ReportContent, latestNumber: number): Promise<number> {
  const supabase = getSupabase();
  let versionNumber = latestNumber + 1;

  for (let attempt = 0; attempt < 2; attempt++) {
    const inserted = await supabase
      .from("report_versions")
      .insert({ report_id: reportId, version_number: versionNumber, content })
      .select("version_number")
      .single();

    if (!inserted.error) {
      const touched = await supabase
        .from("reports")
        .update({ status: "generated", updated_at: new Date().toISOString() })
        .eq("id", reportId);

      if (touched.error) fail(touched.error);

      return versionNumber;
    }

    // Two tabs generating at once can pick the same number: take the next one.
    if (inserted.error.code === "23505") {
      versionNumber += 1;
      continue;
    }

    fail(inserted.error);
  }

  throw new Error("Could not save the new report version. Please try again.");
}

export async function createReport(input: {
  title: string;
  reportType: ReportType;
  projectId: string | null;
  analysisIds: string[];
  sectionIds?: SectionId[];
}): Promise<string> {
  const supabase = getSupabase();

  const created = await supabase
    .from("reports")
    .insert({
      title: input.title.trim().slice(0, 200),
      report_type: input.reportType,
      project_id: input.projectId,
    })
    .select("id")
    .single();

  if (created.error || !created.data) fail(created.error ?? { message: "Could not create the report." });

  const reportId = created.data.id as string;

  try {
    const linked = await supabase
      .from("report_sources")
      .insert(input.analysisIds.map((analysis_id) => ({ report_id: reportId, analysis_id })));

    if (linked.error) fail(linked.error);

    await generateReportVersion(reportId, { sectionIds: input.sectionIds });
  } catch (error) {
    // Don't leave an empty report behind.
    await supabase.from("reports").delete().eq("id", reportId);
    throw error;
  }

  return reportId;
}

export async function renameReport(reportId: string, title: string) {
  const { error } = await getSupabase()
    .from("reports")
    .update({ title: title.trim().slice(0, 200), updated_at: new Date().toISOString() })
    .eq("id", reportId);

  if (error) fail(error);
}

export async function deleteReport(reportId: string) {
  // Versions and source links are removed with the report; analyses and files stay.
  const { error } = await getSupabase().from("reports").delete().eq("id", reportId);

  if (error) fail(error);
}

// ------------------------------------------------------------- AI narrative

/** Sections the AI writes for each template. */
export const NARRATIVE_HEADINGS: Record<ReportType, string[]> = {
  executive_summary: ["Executive summary"],
  technical: ["Executive summary", "Discussion", "Conclusions"],
  geological: ["Executive summary", "Geological discussion", "Conclusions", "Recommendations"],
  data_analysis: ["Discussion", "Conclusions"],
  exploration: ["Executive summary", "Discussion of results", "Conclusions", "Recommendations"],
  custom: ["Discussion", "Conclusions"],
};

function blockToText(block: ReportBlock): string {
  switch (block.kind) {
    case "paragraph":
      return block.text;
    case "bullets":
      return block.items.map((item) => `- ${item}`).join("\n");
    case "table": {
      const rows = block.rows.slice(0, 40).map((row) => row.join(" | "));
      return `${block.caption ? `${block.caption}\n` : ""}${block.columns.join(" | ")}\n${rows.join("\n")}`;
    }
    default:
      return "";
  }
}

/**
 * Splits a report version into what was calculated or recorded (the facts the AI may
 * rely on) and the earlier AI interpretation, which is passed on separately as unverified.
 */
export function buildNarrativeFacts(content: ReportContent) {
  const facts: string[] = [`Report: ${content.title}`];
  const interpretation: string[] = [];

  if (content.project) facts.push(`Project: ${content.project}`);

  for (const section of content.sections) {
    if (section.id === "validation" || section.id.startsWith("narrative_")) continue;

    if (section.id === "ai_interpretation") {
      for (const block of section.blocks) {
        if (block.kind === "narrative") {
          interpretation.push(`${block.heading}${block.model ? ` (model ${block.model})` : ""}\n${excerptOf(block.text, 1500).text}`);
        }
      }
      continue;
    }

    const text = section.blocks.map(blockToText).filter(Boolean).join("\n");

    if (text) facts.push(`### ${section.heading}\n${text}`);
  }

  return {
    facts: facts.join("\n\n").slice(0, 38000),
    interpretation: interpretation.join("\n\n").slice(0, 19000),
  };
}

export type NarrativeOutcome = {
  versionNumber: number;
  model: string | null;
  numbersChecked: number;
  ungrounded: string[];
  missingHeadings: string[];
};

const GROUNDING_CHECK = "AI narrative matches the calculated figures";

/**
 * Asks the AI to write the narrative sections from the latest version's facts and saves
 * the result as a NEW version. The numbers in the text are checked against the facts.
 */
export async function generateReportNarrative(reportId: string): Promise<NarrativeOutcome> {
  const latest = await getSupabase()
    .from("report_versions")
    .select("version_number,content")
    .eq("report_id", reportId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (latest.error) fail(latest.error);
  if (!latest.data) throw new Error("Generate the report first, then add the AI narrative.");

  const content = latest.data.content as ReportContent;
  const headings = NARRATIVE_HEADINGS[content.template] ?? NARRATIVE_HEADINGS.custom;
  const { facts, interpretation } = buildNarrativeFacts(content);

  let response: Response;

  try {
    response = await fetch(`${API_URL}/reports/narrative`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: content.title,
        template: content.template_label,
        headings,
        facts,
        interpretation,
      }),
    });
  } catch {
    throw new Error("Could not reach the analysis backend. Check that it is running.");
  }

  const body = (await response.json().catch(() => null)) as {
    detail?: unknown;
    sections?: { heading: string; text: string }[];
    missing_headings?: string[];
    grounding?: { numbers_checked: number; ungrounded: string[] };
    model?: string;
  } | null;

  if (!response.ok || !body?.sections) {
    throw new Error(
      typeof body?.detail === "string" ? body.detail : "The narrative could not be written. Please try again."
    );
  }

  const model = body.model ?? null;
  const ungrounded = body.grounding?.ungrounded ?? [];
  const numbersChecked = body.grounding?.numbers_checked ?? 0;

  const written: ReportSection[] = body.sections.map((item) => ({
    id: `narrative_${item.heading.toLowerCase().replace(/[^a-z0-9]+/g, "_")}` as const,
    heading: item.heading,
    blocks: [{ kind: "narrative", heading: "", text: item.text, model, excerpt: false }],
  }));

  // Start from the version's own data sections, dropping any earlier narrative.
  const base = content.sections.filter((section) => !section.id.startsWith("narrative_"));
  const opening = written.filter((section) => /executive summary/i.test(section.heading));
  const closing = written.filter((section) => !/executive summary/i.test(section.heading));

  const validationAt = base.findIndex((section) => section.id === "validation");
  const appendixAt = base.findIndex((section) => section.id === "appendix");
  const at = validationAt >= 0 ? validationAt : appendixAt >= 0 ? appendixAt : base.length;

  const sections = [...opening, ...base.slice(0, at), ...closing, ...base.slice(at)].map((section) => {
    if (section.id !== "validation") return section;

    return {
      ...section,
      blocks: section.blocks.map((block) =>
        block.kind === "checks"
          ? {
              ...block,
              items: [
                ...block.items.filter((item) => item.check !== GROUNDING_CHECK),
                ungrounded.length
                  ? {
                      status: "warn" as const,
                      check: GROUNDING_CHECK,
                      detail: `These numbers in the AI text were not found in the calculated figures: ${ungrounded.join(", ")}. Check them before use.`,
                    }
                  : {
                      status: "pass" as const,
                      check: GROUNDING_CHECK,
                      detail: `All ${numbersChecked} figures quoted in the AI text appear in the calculated statistics.`,
                    },
              ],
            }
          : block
      ),
    };
  });

  const next: ReportContent = {
    ...content,
    generated_at: new Date().toISOString(),
    sections,
    narrative: {
      model,
      generated_at: new Date().toISOString(),
      numbers_checked: numbersChecked,
      ungrounded,
    },
  };

  const versionNumber = await saveVersion(reportId, next, latest.data.version_number as number);

  return {
    versionNumber,
    model,
    numbersChecked,
    ungrounded,
    missingHeadings: body.missing_headings ?? [],
  };
}

// ------------------------------------------------------------------ exports

function fileSlug(text: string) {
  return text.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._]+|[._]+$/g, "").slice(0, 80) || "report";
}

/**
 * Returns a PDF, Word or Excel file for one report version. A file made before is read
 * back from storage; otherwise the backend lays it out and the result is kept with the
 * version, so every later download is the identical file. Saving is best effort: if it
 * fails the file is still returned, with a warning.
 */
export async function exportReportVersion(input: {
  reportId: string;
  title: string;
  version: ReportVersion;
  format: ExportFormat;
}): Promise<{ blob: Blob; filename: string; saveWarning: string | null }> {
  const supabase = getSupabase();
  const { reportId, version, format } = input;
  const filename = `${fileSlug(input.title)}_v${version.version_number}.${format}`;

  const existing = (version.exports ?? []).find((item) => item.format === format);

  if (existing) {
    const stored = await supabase.storage.from("reports").download(existing.storage_path);

    if (!stored.error && stored.data) {
      return { blob: stored.data, filename, saveWarning: null };
    }
    // Missing or unreadable: fall through and create it again.
  }

  let response: Response;

  try {
    response = await fetch(`${API_URL}/reports/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        format,
        version_number: version.version_number,
        content: version.content,
      }),
    });
  } catch {
    throw new Error("Could not reach the analysis backend. Check that it is running.");
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;

    throw new Error(
      typeof body?.detail === "string" ? body.detail : `Could not create the ${format.toUpperCase()} file.`
    );
  }

  const blob = await response.blob();

  let saveWarning: string | null = null;

  try {
    const session = await supabase.auth.getSession();
    const userId = session.data.session?.user.id;

    if (!userId) throw new Error("you are not signed in");

    const path = `${userId}/${reportId}/v${version.version_number}.${format}`;
    const uploaded = await supabase.storage.from("reports").upload(path, blob, {
      contentType: blob.type || undefined,
    });

    if (uploaded.error && !/exists|duplicate/i.test(uploaded.error.message)) {
      throw new Error(uploaded.error.message);
    }

    const record: ExportRecord = {
      format,
      storage_path: path,
      size_bytes: blob.size,
      created_at: new Date().toISOString(),
    };

    const saved = await supabase
      .from("report_versions")
      .update({ exports: [...(version.exports ?? []).filter((item) => item.format !== format), record] })
      .eq("id", version.id);

    if (saved.error) throw new Error(saved.error.message);
  } catch (error) {
    saveWarning = error instanceof Error ? error.message : "unknown error";
  }

  return { blob, filename, saveWarning };
}

// -------------------------------------------------- version history and compare

/** Makes an earlier version the newest one. History is kept: this adds a version, nothing is removed. */
export async function restoreReportVersion(reportId: string, versionNumber: number): Promise<number> {
  const { data, error } = await getSupabase()
    .from("report_versions")
    .select("version_number,content")
    .eq("report_id", reportId)
    .order("version_number", { ascending: false });

  if (error) fail(error);

  const rows = (data ?? []) as { version_number: number; content: ReportContent }[];
  const target = rows.find((row) => row.version_number === versionNumber);

  if (!target || !rows.length) throw new Error("That version no longer exists.");

  return saveVersion(
    reportId,
    { ...target.content, restored_from: versionNumber },
    rows[0].version_number
  );
}

export type SectionDiff = {
  id: string;
  heading: string;
  status: "added" | "removed" | "changed" | "unchanged";
  added: string[];
  removed: string[];
};

export type VersionDiff = {
  from: number;
  to: number;
  sections: SectionDiff[];
  sourcesAdded: string[];
  sourcesRemoved: string[];
  addedLines: number;
  removedLines: number;
  changedSections: number;
};

/** A section as comparable lines of text. */
function sectionLines(section: ReportSection): string[] {
  const lines: string[] = [];

  for (const block of section.blocks) {
    switch (block.kind) {
      case "paragraph":
        lines.push(block.text);
        break;
      case "bullets":
        lines.push(...block.items.map((item) => `• ${item}`));
        break;
      case "table":
        if (block.caption) lines.push(block.caption);
        lines.push(block.columns.join(" | "), ...block.rows.map((row) => row.join(" | ")));
        break;
      case "narrative":
        if (block.heading) lines.push(block.heading);
        lines.push(...block.text.split("\n").map((line) => line.trim()).filter(Boolean));
        break;
      case "checks":
        lines.push(...block.items.map((item) => `${item.status}: ${item.check} — ${item.detail}`));
        break;
    }
  }

  return lines.filter((line) => line.trim() !== "");
}

/** Lines only in `a` (removed) and only in `b` (added), keeping their order. */
function diffLines(a: string[], b: string[]): { added: string[]; removed: string[] } {
  if (a.length * b.length > 4_000_000) {
    // Very large sections: compare as sets rather than building the full table.
    const before = new Set(a);
    const after = new Set(b);
    return { removed: a.filter((line) => !after.has(line)), added: b.filter((line) => !before.has(line)) };
  }

  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);

  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j]
          ? table[(i + 1) * width + j + 1] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
  }

  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
      removed.push(a[i++]);
    } else {
      added.push(b[j++]);
    }
  }

  while (i < a.length) removed.push(a[i++]);
  while (j < b.length) added.push(b[j++]);

  return { added, removed };
}

/** What changed between two versions of a report, section by section. */
export function compareVersions(
  fromContent: ReportContent,
  toContent: ReportContent,
  fromNumber: number,
  toNumber: number
): VersionDiff {
  const before = new Map(fromContent.sections.map((section) => [section.id, section]));
  const seen = new Set<string>();
  const sections: SectionDiff[] = [];

  for (const section of toContent.sections) {
    seen.add(section.id);
    const old = before.get(section.id);
    const lines = sectionLines(section);

    if (!old) {
      sections.push({ id: section.id, heading: section.heading, status: "added", added: lines, removed: [] });
      continue;
    }

    const { added, removed } = diffLines(sectionLines(old), lines);

    sections.push({
      id: section.id,
      heading: section.heading,
      status: added.length || removed.length ? "changed" : "unchanged",
      added,
      removed,
    });
  }

  for (const section of fromContent.sections) {
    if (!seen.has(section.id)) {
      sections.push({
        id: section.id,
        heading: section.heading,
        status: "removed",
        added: [],
        removed: sectionLines(section),
      });
    }
  }

  const fromSources = new Map(fromContent.sources.map((source) => [source.analysis_id, source.title]));
  const toSources = new Map(toContent.sources.map((source) => [source.analysis_id, source.title]));

  return {
    from: fromNumber,
    to: toNumber,
    sections,
    sourcesAdded: [...toSources].filter(([id]) => !fromSources.has(id)).map(([, title]) => title),
    sourcesRemoved: [...fromSources].filter(([id]) => !toSources.has(id)).map(([, title]) => title),
    addedLines: sections.reduce((sum, section) => sum + section.added.length, 0),
    removedLines: sections.reduce((sum, section) => sum + section.removed.length, 0),
    changedSections: sections.filter((section) => section.status !== "unchanged").length,
  };
}
// ------------------------------------------------- readers for saved results

export type StatisticsColumn = {
  name: string;
  dtype: string;
  numeric: boolean;
  count: number;
  missing: number;
  mean: number | null;
  std: number | null;
  min: number | null;
  median: number | null;
  max: number | null;
  outliers: number | null;
  unique: number;
  top_values: { value: string; count: number }[];
};

export type StatisticsData = {
  source_file: string;
  rows: number;
  column_count: number;
  missing_cells: number;
  duplicate_rows: number;
  columns: StatisticsColumn[];
};

export type FindingData = {
  finding: string;
  metric: string | null;
  value: number | string | null;
  unit: string | null;
  interpretation: string | null;
  evidence: {
    source_file: string | null;
    source_column: string | null;
    sample_count: number | null;
  };
};

export type InterpretationData = {
  narrative: string;
  model: string | null;
  question: string | null;
};

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Formats a number for display. Missing values show as a dash. */
export function formatNumber(value: number | string | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

/** Reads a stored calculated-statistics record. Returns null if the stored data is not in that shape. */
export function readStatistics(data: unknown): StatisticsData | null {
  if (!isStatRecord(data)) return null;

  return {
    source_file: data.source_file,
    rows: numberOrNull(data.rows) ?? 0,
    column_count: numberOrNull(data.column_count) ?? data.columns.length,
    missing_cells: numberOrNull(data.missing_cells) ?? 0,
    duplicate_rows: numberOrNull(data.duplicate_rows) ?? 0,
    columns: data.columns.map((column) => ({
      name: String(column.name),
      dtype: String(column.dtype ?? ""),
      numeric: typeof column.mean !== "undefined",
      count: numberOrNull(column.count) ?? 0,
      missing: numberOrNull(column.missing) ?? 0,
      mean: numberOrNull(column.mean),
      std: numberOrNull(column.std),
      min: numberOrNull(column.min),
      median: numberOrNull(column.median),
      max: numberOrNull(column.max),
      outliers: numberOrNull(column.outliers_iqr),
      unique: numberOrNull(column.unique) ?? 0,
      top_values: Array.isArray(column.top_values) ? column.top_values : [],
    })),
  };
}

/** Reads a stored finding. Returns null if the stored data is not in that shape. */
export function readFinding(data: unknown): FindingData | null {
  if (!data || typeof data !== "object") return null;

  const record = data as Record<string, unknown>;
  const finding = textOrNull(record.finding);

  if (!finding) return null;

  const value = record.value;
  const evidence = (record.evidence ?? {}) as Record<string, unknown>;

  return {
    finding,
    metric: textOrNull(record.metric),
    value: typeof value === "number" || typeof value === "string" ? value : null,
    unit: textOrNull(record.unit),
    interpretation: textOrNull(record.interpretation),
    evidence: {
      source_file: textOrNull(evidence.source_file),
      source_column: textOrNull(evidence.source_column),
      sample_count: numberOrNull(evidence.sample_count),
    },
  };
}

/** Reads a stored AI interpretation. Returns null if there is no narrative text. */
export function readInterpretation(data: unknown): InterpretationData | null {
  if (!data || typeof data !== "object") return null;

  const record = data as Record<string, unknown>;
  const narrative = textOrNull(record.narrative);

  if (!narrative) return null;

  return {
    narrative,
    model: textOrNull(record.model),
    question: textOrNull(record.question),
  };
}