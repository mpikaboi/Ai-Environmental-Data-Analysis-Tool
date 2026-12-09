"use client";

import { useEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent,
  FormEvent,
} from "react";

import { AddToProject } from "./components/AddToProject";
import { AuthScreen } from "./components/AuthScreen";
import { renderMarkdownBlocks } from "./components/Markdown";
import { ThemeToggle } from "./components/ThemeToggle";
import { WorkspaceView } from "./components/WorkspaceViews";
import { AnalyticsDashboard } from "./components/AnalyticsDashboard";
import { GeoMapView } from "./components/GeoMapView";
import { ModeToggle, type AssistantMode } from "./components/ModeToggle";
import { CalculatorPanel } from "./components/CalculatorPanel";
import { EarthGlobe } from "./components/EarthGlobe";
import { WelcomeScreen } from "./components/WelcomeScreen";
import { OrganizationBilling } from "./components/OrganizationBilling";
import { API_URL } from "../lib/config";
import { authFetch, formatApiError } from "../lib/authFetch";

import {
  SUPABASE_SETUP_MESSAGE,
  getSupabase,
  isSupabaseConfigured,
} from "../lib/supabase";

import {
  addTurn,
  assignConversationToProject,
  createProject,
  deleteConversation,
  downloadStoredFile,
  fileKey,
  listConversations,
  listProjects,
  loadConversation,
  saveAnalysis,
  storeFiles,
  type AnalysisResultInput,
  type ConversationSummary,
  type Project,
  type StoredFile,
} from "../lib/db";

import {
  activeSections,
  loadChatSections,
  saveChatSections,
  sectionIds,
  type PickedSection,
  type SectionPick,
} from "../lib/sections";
import { SectionsPage } from "./components/SectionsPage";
import { DataExplorer } from "./components/DataExplorer";
import { isTableFile } from "../lib/dataExplorer";
import { isSectionFile } from "../lib/sections";
import { takeExplorerAttachment, type ExplorerItem } from "../lib/explorerHandoff";


import {
  generateCharts,
  type VisualizationDataset,
} from "../lib/visualizations";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
};

const navigation = [
  { name: "Overview", icon: "⌂", group: "WORKSPACE" },
  { name: "Projects", icon: "▦", group: "WORKSPACE" },
  { name: "My Files", icon: "▤", group: "WORKSPACE" },
  { name: "AI Geologist", icon: "✳", group: "INTELLIGENCE" },
  { name: "Analytics", icon: "⌁", group: "INTELLIGENCE" },
  { name: "File Sections", icon: "☰", group: "INTELLIGENCE" },
  { name: "Data Explorer", icon: "▥", group: "INTELLIGENCE" },
  { name: "Geological Maps", icon: "◎", group: "INTELLIGENCE" },
  { name: "Reports", icon: "▧", group: "OUTPUTS" },
];

const suggestions = [
  "Identify anomalous copper concentrations in my dataset.",
  "Summarise the key geological patterns and data quality issues.",
  "Compare the highest and lowest assay results.",
];

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024)
    return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function AnalysisReport({ content }: { content: string }) {
  const blocks = renderMarkdownBlocks(content);

  return (
    <div className="analysis-report">
      <div className="report-intro">
        <span className="report-check">✓</span>
        <div>
          <strong>Analysis generated</strong>
          <small>
            Review the findings and supporting evidence below.
          </small>
        </div>
      </div>

      <div className="report-body">
        {blocks.length ? blocks : <p>{content}</p>}
      </div>

      <div className="report-disclaimer">
        Interpretations are based on the supplied files. Verify
        important conclusions against original geological records
        and appropriate professional review.
      </div>
    </div>
  );
}

/**
 * Displays charts returned by the FastAPI /visualize endpoint.
 *
 * The backend currently returns chart images as base64 strings.
 * If a chart has no inline image, the saved asset information is
 * displayed instead of causing the page to crash.
 */
function GeneratedVisualizations({
  datasets,
}: {
  datasets: VisualizationDataset[];
}) {
  if (!datasets.length) return null;

  return (
    <section
      style={{
        display: "grid",
        gap: 24,
        marginTop: 24,
        width: "100%",
        minWidth: 0,
      }}
    >
      <div>
        <span className="section-kicker">DATA VISUALIZATION</span>
        <h2 style={{ margin: "5px 0" }}>Generated charts</h2>
        <p
          style={{
            color: "var(--muted)",
            fontSize: 12,
            margin: 0,
            lineHeight: 1.6,
          }}
        >
          Visual insights generated from your selected datasets.
        </p>
      </div>

      {datasets.map((dataset, datasetIndex) => (
        <div
          key={`${dataset.dataset}-${datasetIndex}`}
          style={{
            display: "grid",
            gap: 14,
            minWidth: 0,
          }}
        >
          <div>
            <h3 style={{ margin: "0 0 5px" }}>
              {dataset.dataset}
            </h3>

            <small
              style={{
                color: "var(--muted)",
                lineHeight: 1.7,
              }}
            >
              {dataset.rows.toLocaleString()} rows ·{" "}
              {dataset.columns} columns ·{" "}
              {dataset.numeric_columns.length} numeric columns ·{" "}
              {dataset.missing_values} missing values
            </small>
          </div>

          {dataset.charts.length === 0 ? (
            <div
              style={{
                padding: 16,
                border: "1px solid var(--border)",
                borderRadius: 10,
                color: "var(--muted)",
                fontSize: 12,
              }}
            >
              No charts were generated for this dataset.
            </div>
          ) : (
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 320px), 1fr))",
                gap: 18,
                minWidth: 0,
              }}
            >
              {dataset.charts.map((chart, chartIndex) => {
                const rawImage =
                  typeof chart.image === "string"
                    ? chart.image.trim()
                    : "";

                const imageSrc = rawImage
                  ? rawImage.startsWith("data:")
                    ? rawImage
                    : `data:image/png;base64,${rawImage}`
                  : "";

                const downloadChart = () => {
                  if (!imageSrc) return;

                  const link = document.createElement("a");
                  link.href = imageSrc;
                  link.download = `${
                    chart.title.replace(/[^a-z0-9]/gi, "_") ||
                    "geological_chart"
                  }.png`;

                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                };

                return (
                  <article
                    key={chart.asset_id || `${chart.title}-${chartIndex}`}
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      border: "1px solid var(--border)",
                      borderRadius: 12,
                      background: "var(--field-bg)",
                    }}
                  >
                    <div style={{ padding: 15 }}>
                      <h4 style={{ margin: "0 0 6px" }}>
                        {chart.title}
                      </h4>

                      <p
                        style={{
                          color: "var(--muted)",
                          fontSize: 12,
                          lineHeight: 1.6,
                          margin: 0,
                        }}
                      >
                        {chart.description}
                      </p>
                    </div>

                    {imageSrc ? (
                      <div
                        style={{
                          padding: 12,
                          background: "#ffffff",
                          borderTop: "1px solid var(--border)",
                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <img
                          src={imageSrc}
                          alt={chart.title}
                          loading="lazy"
                          style={{
                            display: "block",
                            width: "100%",
                            height: "auto",
                            objectFit: "contain",
                          }}
                        />
                      </div>
                    ) : (
                      <div
                        style={{
                          padding: 18,
                          borderTop: "1px solid var(--border)",
                          borderBottom: "1px solid var(--border)",
                          color: "var(--muted)",
                          fontSize: 12,
                          lineHeight: 1.6,
                        }}
                      >
                        The chart was generated, but no inline image
                        was returned. Its saved asset reference is
                        {chart.storage_path
                          ? ` ${chart.storage_path}.`
                          : " not available in this response."}
                      </div>
                    )}

                    <div
                      style={{
                        padding: "10px 15px",
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <small style={{ color: "var(--muted)" }}>
                        {chart.type}
                      </small>

                      <button
                        type="button"
                        className="secondary-button"
                        onClick={downloadChart}
                        disabled={!imageSrc}
                        title={
                          imageSrc
                            ? "Download chart as PNG"
                            : "No inline chart image is available to download"
                        }
                      >
                        ↓ Download
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

export default function Home() {
  const [activePage, setActivePage] = useState("Overview");

  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [uploadError, setUploadError] = useState("");

  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [filesLoading, setFilesLoading] = useState(false);

  const openToken = useRef(0);
  const localId = useRef(0);

  const [projectPopoverOpen, setProjectPopoverOpen] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState("");

  // Chart generation state
  const [isGeneratingCharts, setIsGeneratingCharts] = useState(false);
  const [visualizationResults, setVisualizationResults] = useState<
    VisualizationDataset[]
  >([]);
  const [visualizationError, setVisualizationError] = useState("");
  const [visualizationMessage, setVisualizationMessage] = useState("");

  const [analysisCount, setAnalysisCount] = useState(0);
  const [lastModel, setLastModel] = useState("");

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [dataPanelOpen, setDataPanelOpen] = useState(false);

  // Chat / Calculator toggle on the AI Geologist page
  const [assistantMode, setAssistantMode] = useState<AssistantMode>("chat");

  // Welcome page shown before the login / sign-up screen
  const [entryView, setEntryView] = useState<"welcome" | "auth" | "organization">("welcome");
  const [authStart, setAuthStart] = useState<"signin" | "signup">("signin");

  const supabaseMissing = !isSupabaseConfigured();

  const [authState, setAuthState] = useState<
    "loading" | "signedOut" | "signedIn" | "recovery"
  >("loading");

  const [userEmail, setUserEmail] = useState("");
  const [isGuest, setIsGuest] = useState(false);

  const recoveryRef = useRef(false);
  const sessionReady = authState === "signedIn";

  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [dataVersion, setDataVersion] = useState(0);
  const [saveWarning, setSaveWarning] = useState("");

  const savedFileIds = useRef<Map<string, string>>(new Map());

  // Saved file sections the chat uses (by file), and the file whose section picker is open
  const [sectionPick, setSectionPick] = useState<SectionPick>({});
  const [sectionsFor, setSectionsFor] = useState<{ id: string; name: string } | null>(null);
  const [explorerFileId, setExplorerFileId] = useState<string | null>(null);
  const [explorerItems, setExplorerItems] = useState<ExplorerItem[]>([]);
  const hasExplorerData = explorerItems.some((item) => item.on);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dataPanelOpen) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setDataPanelOpen(false);
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dataPanelOpen]);

  useEffect(() => {
    const container = threadRef.current;
    if (!container) return;

    if (isAnalyzing || isGeneratingCharts) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
      return;
    }

    const lastAnswer = [...messages]
      .reverse()
      .find((message) => message.role === "assistant");

    if (lastAnswer) {
      document
        .getElementById(`msg-${lastAnswer.id}`)
        ?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
    }
  }, [messages, isAnalyzing, isGeneratingCharts]);

  useEffect(() => {
    if (!sessionReady) return;

    listConversations()
      .then(setConversations)
      .catch(() => {
        /* the history list simply stays empty */
      });
  }, [sessionReady, dataVersion]);

  useEffect(() => {
    if (supabaseMissing) return;

    const {
      data: { subscription },
    } = getSupabase().auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") {
        recoveryRef.current = true;
        setAuthState("recovery");
        return;
      }

      if (recoveryRef.current && session) return;

      if (session) {
        setUserEmail(session.user.email ?? "");
        setIsGuest(Boolean(session.user.is_anonymous));
        setAuthState("signedIn");
      } else {
        setUserEmail("");
        setIsGuest(false);
        setAuthState("signedOut");
      }
    });

    return () => subscription.unsubscribe();
  }, [supabaseMissing]);

  useEffect(() => {
    if (!sessionReady) return;

    listProjects()
      .then(setProjects)
      .catch(() => {
        /* the project pickers simply stay empty */
      });
  }, [sessionReady, dataVersion]);

  async function signOut() {
    await getSupabase().auth.signOut();
    window.location.reload();
  }

  function openFilePicker() {
    fileInputRef.current?.click();
  }

  function addFiles(newFiles: File[]) {
    if (!newFiles.length) return;

    setFiles((previous) => {
      const next = [...previous];

      newFiles.forEach((candidate) => {
        const duplicate = next.some(
          (file) =>
            file.name === candidate.name &&
            file.size === candidate.size &&
            file.lastModified === candidate.lastModified
        );

        if (!duplicate) next.push(candidate);
      });

      return next;
    });

    setUploadMessage("");
    setUploadError("");
    setAnalysisError("");
    setVisualizationError("");
    setVisualizationMessage("");
  }

  function handleFiles(event: ChangeEvent<HTMLInputElement>) {
    if (event.currentTarget.files) {
      addFiles(Array.from(event.currentTarget.files));
    }

    event.currentTarget.value = "";
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setIsDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  }

  function removeFile(index: number) {
    setFiles((previous) =>
      previous.filter((_, i) => i !== index)
    );

    setUploadMessage("");
    setVisualizationResults([]);
    setVisualizationMessage("");
    setVisualizationError("");
  }

  async function readResponse(response: Response) {
    const raw = await response.text();

    try {
      return raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(
        `The server returned an unreadable response (HTTP ${response.status}).`
      );
    }
  }

  async function uploadFiles() {
    if (!files.length || isUploading) return;

    setIsUploading(true);
    setUploadMessage("");
    setUploadError("");

    try {
      if (supabaseMissing) {
        throw new Error(SUPABASE_SETUP_MESSAGE);
      }

      if (!sessionReady) {
        throw new Error("Please sign in to save files.");
      }

      const pending = files.filter(
        (file) => !savedFileIds.current.has(fileKey(file))
      );

      await storeFiles(
        pending,
        selectedProjectId || null,
        (key, id) => savedFileIds.current.set(key, id)
      );

      setDataVersion((version) => version + 1);

      setUploadMessage(
        pending.length
          ? `Saved ${pending.length} file${pending.length === 1 ? "" : "s"} to your library.`
          : "These files are already saved in your library."
      );
    } catch (error) {
      setUploadError(
        error instanceof Error
          ? error.message
          : "Something went wrong during upload."
      );
    } finally {
      setIsUploading(false);
    }
  }

  // Each Back to chat from the Data Explorer adds its prepared data to this chat.
  useEffect(() => {
    if (activePage !== "AI Geologist") return;

    const handed = takeExplorerAttachment();

    if (!handed) return;

    const added = handed.parts.map((part, index) => ({
      ...part,
      id: `${handed.createdAt}-${index}`,
      source: `${handed.fileName} · ${handed.sheet}`,
      on: true,
    }));

    setExplorerItems((previous) => [...previous, ...added]);
  }, [activePage]);

  /** The switched-on Data Explorer tables, sent to the backend as a JSON list. */
  function explorerContextJson(): string {
    const on = explorerItems
      .filter((item) => item.on)
      .map((item) => ({ source: item.source, title: item.title, text: item.text }));

    return JSON.stringify(on);
  }

  async function analyzeFiles(event?: FormEvent) {
    event?.preventDefault();

    if (
      isAnalyzing ||
      isGeneratingCharts ||
      chatLoading ||
      filesLoading
    ) {
      return;
    }

    const prompt = question.trim();

    if (!files.length && !hasExplorerData) {
      setAnalysisError(
        "Attach at least one dataset with + Add Dataset before asking a question."
      );
      return;
    }

    if (!prompt) {
      setAnalysisError("Enter a question for the AI Geologist.");
      return;
    }

    // Documents and spreadsheets are never sent as raw uploads. Each one must be saved first
    // (so it has a file_id) and is then read from storage, either as the sections chosen on
    // the File Sections page, or, with none chosen, as the whole file via the same engine the
    // Data Explorer uses. Only other kinds of file (images, map layers) are still uploaded raw.
    const idsByFile = new Map<File, string>();

    for (const file of files) {
      if (!isSectionFile(file.name)) continue;

      let fileId = savedFileIds.current.get(fileKey(file));

      if (!fileId) {
        try {
          await storeFiles([file], selectedProjectId || null, (key, id) => savedFileIds.current.set(key, id));
          fileId = savedFileIds.current.get(fileKey(file));
        } catch (error) {
          setAnalysisError(
            `Could not save ${file.name} (${error instanceof Error ? error.message : "unknown error"}). ` +
              "It has to be saved before it can be analysed."
          );
          return;
        }
      }

      if (!fileId) {
        setAnalysisError(`${file.name} could not be saved, so it cannot be analysed.`);
        return;
      }

      idsByFile.set(file, fileId);
    }

    // Chosen sections of attached files are read from the database; those files are not re-uploaded.
    const usedSections = activeSections(
      sectionPick,
      files
        .map((file) => savedFileIds.current.get(fileKey(file)))
        .filter((id): id is string => Boolean(id))
    );

    const history = messages.map((message) => ({
      role: message.role,
      content: message.content,
    }));

    const userMessage: ChatMessage = {
      id: `local-${++localId.current}-q`,
      role: "user",
      content: prompt,
    };

    setIsAnalyzing(true);
    setAnalysisError("");
    setSaveWarning("");
    setVisualizationError("");
    setVisualizationMessage("");

    setMessages((previous) => [...previous, userMessage]);
    setQuestion("");

    const formData = new FormData();

    formData.append("question", prompt);
    formData.append("explorer_context", explorerContextJson());
    formData.append("history", JSON.stringify(history));

    const wholeFileIds: string[] = [];

    files.forEach((file) => {
      const fileId = idsByFile.get(file);

      if (fileId) {
        // A document or spreadsheet: read from storage by id, whole file or chosen sections, never raw bytes.
        if (!usedSections[fileId]?.length) wholeFileIds.push(fileId);
        return;
      }

      // Not a document or spreadsheet (an image or map layer): uploaded as before.
      formData.append("files", file);
    });

    if (wholeFileIds.length) {
      formData.append("file_ids", JSON.stringify(wholeFileIds));
    }

    if (sectionIds(usedSections).length) {
      formData.append("section_ids", JSON.stringify(sectionIds(usedSections)));
    }

    try {
      const response = await authFetch(`${API_URL}/analyze`, {
        method: "POST",
        body: formData,
      });

      const result = await readResponse(response);

      if (!response.ok) {
        throw new Error(
          formatApiError(result.detail ?? result.message, "Analysis failed.")
        );
      }

      const analysis =
        result.analysis ?? result.answer ?? result.result;

      if (
        analysis === undefined ||
        analysis === null ||
        analysis === ""
      ) {
        throw new Error(
          "The server responded, but did not return readable analysis. Check the FastAPI terminal for details."
        );
      }

      const answerText =
        typeof analysis === "string"
          ? analysis
          : JSON.stringify(analysis, null, 2);

      setMessages((previous) => [
        ...previous,
        {
          id: `local-${++localId.current}-a`,
          role: "assistant",
          content: answerText,
          model: result.model || null,
        },
      ]);

      setLastModel(result.model || "");
      setAnalysisCount((count) => count + 1);

      // A new analysis turn changes the source data context.
      setVisualizationResults([]);

      if (sessionReady) {
        try {
          const chatProjectId =
            conversations.find(
              (item) => item.id === conversationId
            )?.project_id ?? null;

          const pending = files.filter(
            (file) => !savedFileIds.current.has(fileKey(file))
          );

          await storeFiles(
            pending,
            chatProjectId ?? (selectedProjectId || null),
            (key, id) => savedFileIds.current.set(key, id)
          );

          const fileIds = files
            .map((file) => savedFileIds.current.get(fileKey(file)))
            .filter((id): id is string => Boolean(id));

          const structuredResults: AnalysisResultInput[] =
            Array.isArray(result.results) ? result.results : [];

          let resultsWarning: string | null = null;
          let chatId = conversationId;

          if (conversationId) {
            const saved = await addTurn({
              analysisId: conversationId,
              fileIds,
              prompt,
              result: answerText,
              model: result.model || null,
              results: structuredResults,
            });

            resultsWarning = saved.resultsWarning;
          } else {
            const saved = await saveAnalysis({
              title: prompt.slice(0, 80),
              projectId: selectedProjectId || null,
              fileIds,
              prompt,
              result: answerText,
              model: result.model || null,
              results: structuredResults,
            });

            setConversationId(saved.analysisId);
            chatId = saved.analysisId;
            resultsWarning = saved.resultsWarning;
          }

          if (chatId) await saveChatSections(chatId, usedSections);

          if (resultsWarning) {
            setSaveWarning(
              `The answer was saved, but its structured results were not (${resultsWarning}). Run the updated supabase/schema.sql in the Supabase SQL Editor.`
            );
          }

          setDataVersion((version) => version + 1);
        } catch (saveError) {
          setSaveWarning(
            `The answer was not saved to your history: ${
              saveError instanceof Error
                ? saveError.message
                : "unknown error"
            }`
          );
        }
      }
    } catch (error) {
      setMessages((previous) =>
        previous.filter(
          (message) => message.id !== userMessage.id
        )
      );

      setQuestion(prompt);

      setAnalysisError(
        error instanceof Error
          ? error.message
          : "Something went wrong during analysis."
      );
    } finally {
      setIsAnalyzing(false);
    }
  }

  /**
   * Generate charts from the current files and saved analysis.
   *
   * The analysis UUID is sent as analysis_id by generateCharts().
   * The analysis must already exist in Supabase.
   */
  /** The current chat's id. If there is no chat yet, an empty one is created first. */
  async function ensureChat(): Promise<string> {
    if (conversationId) return conversationId;

    const saved = await saveAnalysis({
      title: "New chat",
      projectId: selectedProjectId || null,
      fileIds: [],
      prompt: "New chat",
      result: "",
      model: null,
      results: [],
    });

    setConversationId(saved.analysisId);
    setDataVersion((version) => version + 1);
    return saved.analysisId;
  }

  async function handleGenerateCharts() {
    if (
      isGeneratingCharts ||
      isAnalyzing ||
      chatLoading ||
      filesLoading
    ) {
      return;
    }

    if (!sessionReady) {
      setVisualizationError(
        "Please sign in before generating visualizations."
      );
      return;
    }

    if (!files.length) {
      setVisualizationError(
        "Please attach at least one dataset before generating charts."
      );
      return;
    }

    setIsGeneratingCharts(true);
    setVisualizationError("");
    setVisualizationMessage("");
    setVisualizationResults([]);

    try {
      const chatId = await ensureChat();
      const result = await generateCharts(chatId, files);

      if (!result || result.success !== true) {
        throw new Error(
          "The visualization service did not report a successful result."
        );
      }

      const datasets = Array.isArray(result.datasets)
        ? result.datasets
        : [];

      setVisualizationResults(datasets);

      const chartCount = Number(result.chart_count ?? 0);

      if (chartCount > 0) {
        setVisualizationMessage(
          `Successfully generated ${chartCount} chart${
            chartCount === 1 ? "" : "s"
          }.`
        );
      } else {
        setVisualizationMessage(
          "The visualization request completed, but no charts were generated."
        );
      }

      if (Array.isArray(result.errors) && result.errors.length > 0) {
        setVisualizationError(
          result.errors
            .map(
              (item) =>
                `${item.filename || "Dataset"}: ${item.error || "Unknown error"}`
            )
            .join("\n")
        );
      }

      console.log("Visualization results:", result);
      console.log("Saved chart assets:", result.saved_assets);
    } catch (error) {
      console.error("Chart generation failed:", error);

      setVisualizationError(
        error instanceof Error
          ? error.message
          : "An unexpected chart generation error occurred."
      );
    } finally {
      setIsGeneratingCharts(false);
    }
  }

  async function assignChat(projectId: string | null) {
    if (!conversationId) return;

    await assignConversationToProject(conversationId, projectId);

    setDataVersion((version) => version + 1);
    setProjectPopoverOpen(false);
  }

  async function createProjectForChat(input: {
    name: string;
    description: string | null;
    tasks: string[];
  }) {
    if (!conversationId) return;

    const projectId = await createProject(
      input.name,
      input.description,
      input.tasks
    );

    await assignConversationToProject(conversationId, projectId);

    setDataVersion((version) => version + 1);
    setProjectPopoverOpen(false);
  }

  function startNewChat() {
    if (isAnalyzing || isGeneratingCharts) return;

    setProjectPopoverOpen(false);

    openToken.current += 1;

    setConversationId(null);
    setExplorerItems([]);
    setSectionPick({});
    setSectionsFor(null);
    setMessages([]);
    setFiles([]);
    setQuestion("");
    setAnalysisError("");
    setSaveWarning("");
    setUploadMessage("");
    setUploadError("");

    setVisualizationResults([]);
    setVisualizationError("");
    setVisualizationMessage("");

    setChatLoading(false);
    setFilesLoading(false);
    setActivePage("AI Geologist");
    setMobileMenuOpen(false);
  }

  async function openConversation(id: string) {
    if (isAnalyzing || isGeneratingCharts) return;

    setActivePage("AI Geologist");
    setMobileMenuOpen(false);

    if (id === conversationId) return;

    const token = ++openToken.current;

    setProjectPopoverOpen(false);
    setChatLoading(true);
    setAnalysisError("");
    setSaveWarning("");
    setQuestion("");
    setFiles([]);
    setMessages([]);
    setSectionPick({});
    setSectionsFor(null);

    setVisualizationResults([]);
    setVisualizationError("");
    setVisualizationMessage("");

    try {
      const { turns, files: stored } = await loadConversation(id);
      const restoredSections = await loadChatSections(id).catch(() => ({}) as SectionPick);

      if (token !== openToken.current) return;

      setConversationId(id);
      setSectionPick(restoredSections);

      setMessages(
        turns.flatMap((turn) => [
          {
            id: `${turn.id}-q`,
            role: "user" as const,
            content: turn.prompt,
          },
          {
            id: `${turn.id}-a`,
            role: "assistant" as const,
            content: turn.result,
            model: turn.model,
          },
        ])
      );

      setChatLoading(false);

      if (stored.length) {
        setFilesLoading(true);

        try {
          const restored: File[] = [];

          for (const item of stored) {
            const file = await downloadStoredFile(item);

            if (token !== openToken.current) return;

            savedFileIds.current.set(fileKey(file), item.id);
            restored.push(file);
          }

          setFiles(restored);
        } catch (downloadError) {
          if (token === openToken.current) {
            setAnalysisError(
              `This chat's datasets could not be loaded, so follow-up questions are unavailable: ${
                downloadError instanceof Error
                  ? downloadError.message
                  : "unknown error"
              }`
            );
          }
        }
      }
    } catch (error) {
      if (token === openToken.current) {
        setAnalysisError(
          error instanceof Error
            ? error.message
            : "Could not open this chat."
        );
      }
    } finally {
      if (token === openToken.current) {
        setChatLoading(false);
        setFilesLoading(false);
      }
    }
  }

  async function removeConversation(item: ConversationSummary) {
    if (
      !window.confirm(
        `Delete the chat "${item.title}"? Your uploaded files stay in My Files.`
      )
    ) {
      return;
    }

    try {
      await deleteConversation(item.id);

      if (item.id === conversationId) startNewChat();

      setDataVersion((version) => version + 1);
    } catch (error) {
      setAnalysisError(
        error instanceof Error
          ? error.message
          : "Could not delete the chat."
      );
    }
  }

  function chooseSuggestion(value: string) {
    setQuestion(value);
    setActivePage("AI Geologist");
    setAnalysisError("");
  }

  /** Attached files that are saved, so their sections can be listed. */
  const attachedSavedFiles = files.flatMap((file) => {
    const id = savedFileIds.current.get(fileKey(file));
    return id ? [{ id, name: file.name }] : [];
  });
  const loadedSections = attachedSavedFiles.flatMap((file) =>
    (sectionPick[file.id] ?? []).map((section) => ({ ...section, fileId: file.id, file: file.name }))
  );

  /** Opens the Data Explorer for a file. A file not yet saved to My Files is saved first. */
  async function openExplorer(file: File) {
    setDataPanelOpen(false);

    try {
      let fileId = savedFileIds.current.get(fileKey(file));

      if (!fileId) {
        await storeFiles([file], selectedProjectId || null, (key, id) => savedFileIds.current.set(key, id));
        fileId = savedFileIds.current.get(fileKey(file));
      }

      if (!fileId) throw new Error("The file could not be saved.");

      setExplorerFileId(fileId);
      setActivePage("Data Explorer");
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : "Could not open the Data Explorer.");
    }
  }

  /** Opens the section picker for a file. A file not yet saved to My Files is saved first. */
  async function openSections(file: File) {
    setDataPanelOpen(false);

    try {
      let fileId = savedFileIds.current.get(fileKey(file));

      if (!fileId) {
        await storeFiles(
          [file],
          selectedProjectId || null,
          (key, id) => savedFileIds.current.set(key, id)
        );

        fileId = savedFileIds.current.get(fileKey(file));
      }

      if (!fileId) throw new Error("The file could not be saved.");

      setSectionsFor({ id: fileId, name: file.name });
      setActivePage("File Sections");
    } catch (error) {
      setUploadError(
        error instanceof Error ? error.message : "Could not open the sections."
      );
    }
  }

  /** Swaps the sections used from one file. Saved with the chat straight away when it already exists. */
  function changeSections(fileId: string, picked: PickedSection[]) {
    const next = { ...sectionPick, [fileId]: picked };

    setSectionPick(next);

    if (conversationId) {
      saveChatSections(conversationId, next).catch((error) =>
        setSaveWarning(
          `The sections were not saved with this chat: ${
            error instanceof Error ? error.message : "unknown error"
          }`
        )
      );
    }
  }

  async function attachStoredFileToChat(item: StoredFile) {
    setActivePage("AI Geologist");
    setMobileMenuOpen(false);

    try {
      const file = await downloadStoredFile(item);
      savedFileIds.current.set(fileKey(file), item.id);
      addFiles([file]);
    } catch (error) {
      setAnalysisError(
        error instanceof Error ? error.message : "Could not add the file to the chat."
      );
    }
  }

  if (supabaseMissing) {
    return <AuthScreen setupError={SUPABASE_SETUP_MESSAGE} />;
  }

  if (authState === "loading") return <AuthScreen loading />;

  if (authState === "recovery") {
    return (
      <AuthScreen
        recovery
        onRecoveryDone={() =>
          window.location.replace(window.location.pathname)
        }
      />
    );
  }

  if (authState === "signedOut") {
    if (entryView === "organization") {
      return <OrganizationBilling onBack={() => setEntryView("welcome")} />;
    }

    return entryView === "welcome" ? (
      <WelcomeScreen
        onStart={(mode) => {
          setAuthStart(mode);
          setEntryView("auth");
        }}
        onOrganization={() => setEntryView("organization")}
      />
    ) : (
      <AuthScreen
        initialTab={authStart}
        onBack={() => setEntryView("welcome")}
      />
    );
  }

  const currentChat = conversations.find(
    (item) => item.id === conversationId
  );

  const currentProject = projects.find(
    (item) => item.id === currentChat?.project_id
  );

  const isWorkspaceView = [
    "Overview",
    "Projects",
    "My Files",
    "Reports",
  ].includes(activePage);

  const groupedNavigation = [
    "WORKSPACE",
    "INTELLIGENCE",
    "OUTPUTS",
  ];

  return (
    <main className="geo-shell">
      {/* SIDEBAR */}

      <aside
        className={`geo-sidebar ${
          mobileMenuOpen ? "mobile-open" : ""
        }`}
        style={{
          maxHeight: "100dvh",
          overflowY: "auto",
        }}
      >
        <div className="geo-brand">
          <div className="geo-brand-mark">
            <span>G</span>
            <i />
          </div>

          <div className="geo-brand-copy">
            <strong>GeoAnalysis</strong>
            <small>GEOLOGICAL INTELLIGENCE</small>
          </div>

          <button
            className="mobile-close"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close menu"
          >
            ×
          </button>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">EX</div>

          <div>
            <span>ACTIVE WORKSPACE</span>
            <strong>Exploration workspace</strong>
          </div>

          <span className="switch-chevron">⌄</span>
        </div>

        <nav className="geo-nav" aria-label="Main navigation">
          {groupedNavigation.map((group) => (
            <div className="nav-group" key={group}>
              <p className="nav-group-label">{group}</p>

              {navigation
                .filter((item) => item.group === group)
                .map((item) => (
                  <button
                    key={item.name}
                    className={`geo-nav-item ${
                      activePage === item.name ? "active" : ""
                    }`}
                    onClick={() => {
                      setActivePage(item.name);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <span className="nav-glyph">{item.icon}</span>
                    <span>{item.name}</span>

                    {item.name === "AI Geologist" && (
                      <i className="nav-live-dot" />
                    )}
                  </button>
                ))}
            </div>
          ))}
        </nav>

        {/* CHAT HISTORY */}

        <div
          className="nav-group"
          style={{
            marginTop: 20,
            flex: "1 1 0",
            minHeight: 110,
            alignContent: "start",
            overflowY: "auto",
          }}
        >
          <p className="nav-group-label">RECENT CHATS</p>

          {conversations.length === 0 ? (
            <p
              style={{
                margin: "2px 12px",
                fontSize: 11,
                color: "#627d8b",
              }}
            >
              Your conversations will appear here.
            </p>
          ) : (
            conversations.map((item) => (
              <div
                key={item.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                }}
              >
                <button
                  className={`geo-nav-item ${
                    activePage === "AI Geologist" &&
                    conversationId === item.id
                      ? "active"
                      : ""
                  }`}
                  style={{
                    minHeight: 36,
                    flex: 1,
                    minWidth: 0,
                  }}
                  onClick={() => openConversation(item.id)}
                  title={item.title}
                  disabled={isAnalyzing || isGeneratingCharts}
                >
                  <span
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {item.title}
                  </span>
                </button>

                <button
                  aria-label={`Delete chat ${item.title}`}
                  title="Delete chat"
                  onClick={() => removeConversation(item)}
                  style={{
                    background: "none",
                    border: 0,
                    color: "#627d8b",
                    cursor: "pointer",
                    padding: "0 8px",
                    fontSize: 15,
                  }}
                >
                  ×
                </button>
              </div>
            ))
          )}
        </div>

        <div className="sidebar-bottom">
          <div className="sidebar-help">
            <div className="help-orbit">✧</div>

            <strong>Need a hand?</strong>

            <p>Explore your data with the AI Geologist.</p>

            <button
              onClick={() => setActivePage("AI Geologist")}
            >
              Open AI assistant <span>↗</span>
            </button>
          </div>

          <div className="sidebar-user">
            <div className="user-avatar">
              {(userEmail[0] ?? "G").toUpperCase()}
            </div>

            <div style={{ minWidth: 0 }}>
              <strong>My Workspace</strong>

              <small
                style={{
                  display: "block",
                  maxWidth: 120,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {isGuest ? "Guest session" : userEmail}
              </small>
            </div>

            <button
              className="user-menu secondary-button"
              onClick={signOut}
              title="Sign out"
            >
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <button
          className="mobile-backdrop"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
        />
      )}

      {/* MAIN WORKSPACE */}

      <section className="geo-main">
        {/* TOP BAR */}

        <header className="geo-topbar">
          <div className="topbar-left">
            <button
              className="mobile-menu-button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
            >
              ☰
            </button>

            <div className="breadcrumbs">
              <span>Workspace</span>
              <b>/</b>
              <strong>{activePage}</strong>
            </div>
          </div>

          <div className="topbar-actions">
            <div className="system-status">
              <i /> Systems operational
            </div>

            <ThemeToggle />

            <button
              className="icon-action"
              aria-label="Notifications"
            >
              ♧<i />
            </button>

            <div className="topbar-avatar">
              {(userEmail[0] ?? "G").toUpperCase()}
            </div>
          </div>
        </header>

        <div
          className="geo-content"
          style={{
            position: "relative",
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr) 300px",
            gridTemplateRows: "auto auto auto",
            columnGap: "24px",
            rowGap: "24px",
            alignContent: "start",
            maxWidth: "none",
            width: "100%",
            marginLeft: 0,
            marginRight: 0,
            overflowY:
              activePage === "Analytics" || activePage === "Geological Maps" || activePage === "File Sections" || activePage === "Data Explorer"
                ? "auto"
                : "hidden",
            overflowX: "hidden",
            overscrollBehaviorY: "contain",
            paddingBottom:
              activePage === "Analytics" || activePage === "Geological Maps" || activePage === "File Sections" || activePage === "Data Explorer"
                ? 32
                : 20,
          }}
        >
          {/* ADD DATASET MODAL */}

          {dataPanelOpen && (
            <div
              className="data-modal-backdrop"
              style={{
                justifyContent: "flex-end",
                alignItems: "flex-start",
                padding: "88px 28px 24px",
              }}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setDataPanelOpen(false);
                }
              }}
            >
              <section
                className="surface data-surface data-modal data-popover"
                style={{
                  margin: 0,
                  width: "min(520px, 100%)",
                  height: "auto",
                  minHeight: 0,
                  maxHeight: "calc(100dvh - 112px)",
                  padding: 22,
                  borderRadius: 16,
                  animation: "none",
                  boxShadow: "var(--modal-shadow)",
                }}
                role="dialog"
                aria-modal="true"
                aria-labelledby="data-panel-title"
              >
                <div className="section-heading">
                  <div>
                    <div className="section-kicker">
                      DATA WORKSPACE
                    </div>

                    <h2 id="data-panel-title">
                      Bring your data into focus
                    </h2>

                    <p>
                      Upload assay tables, reports and geological datasets.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="section-symbol data-panel-close"
                    onClick={() => setDataPanelOpen(false)}
                    aria-label="Close add data panel"
                  >
                    ×
                  </button>
                </div>

                <input
                  ref={fileInputRef}
                  className="hidden-file-input"
                  type="file"
                  multiple
                  accept=".csv,.xlsx,.xls,.pdf,.docx,.doc,.txt,.json,.xml"
                  onChange={handleFiles}
                />

                <div
                  className={`geo-dropzone ${
                    isDragging ? "dragging" : ""
                  }`}
                  onClick={openFilePicker}
                  onKeyDown={(event) => {
                    if (
                      event.key === "Enter" ||
                      event.key === " "
                    ) {
                      event.preventDefault();
                      openFilePicker();
                    }
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node
                      )
                    ) {
                      setIsDragging(false);
                    }
                  }}
                  onDrop={handleDrop}
                  role="button"
                  tabIndex={0}
                  aria-label="Choose or drop geological data files"
                >
                  <div className="drop-art">
                    <div className="drop-ring ring-a" />
                    <div className="drop-ring ring-b" />
                    <div className="drop-file">↥</div>
                  </div>

                  <h3>
                    {isDragging
                      ? "Release to add your files"
                      : "Drop geological data here"}
                  </h3>

                  <p>
                    Drag files into this space, or{" "}
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        openFilePicker();
                      }}
                    >
                      browse your device
                    </button>
                  </p>

                  <div className="supported-formats">
                    <span>CSV</span>
                    <span>XLSX</span>
                    <span>PDF</span>
                    <span>DOCX</span>
                    <span>JSON</span>
                    <span>XML</span>
                  </div>
                </div>

                {files.length > 0 && (
                  <div className="file-list">
                    <div className="file-list-heading">
                      <strong>
                        Selected datasets <em>{files.length}</em>
                      </strong>

                      <button
                        onClick={() => {
                          setFiles([]);
                          setVisualizationResults([]);
                          setVisualizationError("");
                          setVisualizationMessage("");
                        }}
                        disabled={
                          isUploading ||
                          isAnalyzing ||
                          isGeneratingCharts
                        }
                      >
                        Clear all
                      </button>
                    </div>

                    {files.map((file, index) => (
                      <div
                        className="dataset-row"
                        key={`${file.name}-${file.lastModified}-${index}`}
                      >
                        <div className="file-type-icon">
                          {file.name
                            .split(".")
                            .pop()
                            ?.slice(0, 4)
                            .toUpperCase() || "FILE"}
                        </div>

                        <div className="dataset-info">
                          <strong>{file.name}</strong>
                          <small>
                            {formatBytes(file.size)} · Ready for analysis
                          </small>
                        </div>

                        <span className="file-ready">
                          <i /> Ready
                        </span>

                        {isTableFile(file.name) && (
                          <button
                            className="secondary-button"
                            style={{ padding: "5px 10px", fontSize: 11 }}
                            onClick={() => openExplorer(file)}
                            disabled={isUploading || isAnalyzing || isGeneratingCharts}
                          >
                            Explore data
                          </button>
                        )}

                        <button
                          className="secondary-button"
                          style={{ padding: "5px 10px", fontSize: 11 }}
                          onClick={() => openSections(file)}
                          disabled={isUploading || isAnalyzing || isGeneratingCharts}
                        >
                          {(() => {
                            const count =
                              sectionPick[savedFileIds.current.get(fileKey(file)) ?? ""]?.length ?? 0;
                            return count ? `Sections (${count})` : "Sections";
                          })()}
                        </button>

                        <button
                          className="remove-file"
                          onClick={() => removeFile(index)}
                          disabled={
                            isUploading ||
                            isAnalyzing ||
                            isGeneratingCharts
                          }
                          aria-label={`Remove ${file.name}`}
                        >
                          ×
                        </button>
                      </div>
                    ))}

                    <label
                      style={{
                        display: "grid",
                        gap: 6,
                        margin: "14px 0 4px",
                        fontSize: 10,
                        letterSpacing: 1,
                        color: "var(--muted)",
                      }}
                    >
                      SAVE TO PROJECT

                      <select
                        value={selectedProjectId}
                        onChange={(event) =>
                          setSelectedProjectId(event.target.value)
                        }
                        style={{
                          background: "var(--field-bg)",
                          border: "1px solid var(--border)",
                          borderRadius: 8,
                          color: "var(--foreground)",
                          padding: "9px 10px",
                          fontSize: 12,
                        }}
                      >
                        <option value="">No project</option>

                        {projects.map((project) => (
                          <option
                            key={project.id}
                            value={project.id}
                          >
                            {project.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="upload-actions">
                      <span>
                        Files are saved privately to your library.
                      </span>

                      <button
                        className="secondary-button"
                        onClick={uploadFiles}
                        disabled={
                          isUploading ||
                          isAnalyzing ||
                          isGeneratingCharts
                        }
                      >
                        {isUploading
                          ? "Uploading…"
                          : "Upload files ↗"}
                      </button>
                    </div>
                  </div>
                )}

                {uploadMessage && (
                  <div className="inline-success">
                    ✓ {uploadMessage}
                  </div>
                )}

                {uploadError && (
                  <div className="inline-error" role="alert">
                    {uploadError}
                  </div>
                )}

                <div className="privacy-note">
                  <span>◇</span>
                  Files are stored privately in your Supabase project.
                  Analysis runs on your GeoAnalysis API.
                </div>
              </section>
            </div>
          )}

          {/* OVERVIEW / PROJECTS / MY FILES */}

          {isWorkspaceView && (
            <div
              style={{
                gridColumn: "1 / -1",
                gridRow: 1,
                minWidth: 0,
              }}
            >
              <WorkspaceView
                page={activePage}
                ready={sessionReady}
                error=""
                dataVersion={dataVersion}
                conversations={conversations}
                onAddFiles={() => setDataPanelOpen(true)}
                onNavigate={setActivePage}
                onOpenChat={openConversation}
                onAttachToChat={attachStoredFileToChat}
                onOpenSections={(file) => {
                  setSectionsFor({ id: file.id, name: file.name });
                  setActivePage("File Sections");
                }}
                onOpenExplorer={(file) => {
                  setExplorerFileId(file.id);
                  setActivePage("Data Explorer");
                }}
                onChanged={() =>
                  setDataVersion((version) => version + 1)
                }
              />
            </div>
          )}

          {!isWorkspaceView && (
            <>
              {activePage === "Data Explorer" ? (
                <div style={{ gridColumn: "1 / -1", gridRow: 1, minWidth: 0 }}>
                  <DataExplorer
                    startFileId={explorerFileId}
                    onBack={() => setActivePage("AI Geologist")}
                  />
                </div>
              ) : activePage === "File Sections" ? (
                <div style={{ gridColumn: "1 / -1", gridRow: 1, minWidth: 0 }}>
                  <SectionsPage
                    startFileId={sectionsFor?.id ?? null}
                    pick={sectionPick}
                    onChange={changeSections}
                    onBack={() => setActivePage("AI Geologist")}
                  />
                </div>
              ) : activePage === "Analytics" ? (
                <AnalyticsDashboard
                  files={files}
                  apiUrl={API_URL}
                  onAddFiles={() => setDataPanelOpen(true)}
                />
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
              ) : (
                <>
                  {/* RIGHT: METRIC CARDS */}

                  <aside
                    className="metric-grid"
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "18px",
                      gridColumn: 2,
                      gridRow: 1,
                      alignSelf: "start",
                      position: "relative",
                      zIndex: 1,
                      width: "100%",
                      minWidth: 0,
                      boxSizing: "border-box",
                      margin: 0,
                      padding: 0,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        flex: "0 0 auto",
                        justifyContent: "flex-end",
                      }}
                    >
                      <button
                        className="primary-button"
                        onClick={() => setDataPanelOpen(true)}
                        aria-expanded={dataPanelOpen}
                        aria-controls="data-panel-title"
                      >
                        ＋ Add Dataset
                      </button>
                    </div>

                    <div
                      className="metric-card"
                      style={{
                        position: "relative",
                        flex: "0 0 auto",
                        width: "100%",
                        height: "auto",
                        minHeight: 190,
                        margin: 0,
                        boxSizing: "border-box",
                        overflow: "hidden",
                      }}
                    >
                      <div className="metric-top">
                        <span>SELECTED DATASETS</span>
                        <i className="metric-icon cyan">▤</i>
                      </div>

                      <strong>
                        {String(files.length).padStart(2, "0")}
                      </strong>

                      <small>
                        <b className="metric-neutral">
                          Current session
                        </b>{" "}
                        · ready to explore
                      </small>

                      <div className="metric-spark spark-one">
                        <i /><i /><i /><i /><i /><i /><i />
                      </div>
                    </div>

                    <div
                      className="metric-card"
                      style={{
                        position: "relative",
                        flex: "0 0 auto",
                        width: "100%",
                        height: "auto",
                        minHeight: 190,
                        margin: 0,
                        boxSizing: "border-box",
                        overflow: "hidden",
                      }}
                    >
                      <div className="metric-top">
                        <span>ANALYSES COMPLETED</span>
                        <i className="metric-icon violet">✳</i>
                      </div>

                      <strong>
                        {String(analysisCount).padStart(2, "0")}
                      </strong>

                      <small>
                        <b className="metric-positive">
                          This session
                        </b>{" "}
                        · AI investigations
                      </small>

                      <div className="metric-spark spark-two">
                        <i /><i /><i /><i /><i /><i /><i />
                      </div>
                    </div>

                    <div
                      className="metric-card"
                      style={{
                        position: "relative",
                        flex: "0 0 auto",
                        width: "100%",
                        height: "auto",
                        minHeight: 190,
                        margin: 0,
                        boxSizing: "border-box",
                        overflow: "hidden",
                      }}
                    >
                      <div className="metric-top">
                        <span>AI GEOLOGIST</span>
                        <i className="metric-icon amber">⌁</i>
                      </div>

                      <strong className="metric-word">
                        Ready to assist
                      </strong>

                      <small>
                        <b className="metric-positive">
                          Connected UI
                        </b>{" "}
                        · API response depends on backend
                      </small>

                      <div className="metric-pulse">
                        <i /><i /><i />
                      </div>
                    </div>
                  </aside>

                  {/* MAIN AI GEOLOGIST LAYOUT */}

                  <div
                    className="geo-layout"
                    style={{
                      gridColumn: 1,
                      gridRow: 1,
                      minWidth: 0,
                      display: "flex",
                      alignItems: "stretch",
                      gap: "24px",
                      width: "100%",
                      maxWidth: "none",
                      height: "calc(100dvh - 128px)",
                      maxHeight: "calc(100dvh - 128px)",
                      minHeight: 0,
                      overflowY: "hidden",
                      overflowX: "hidden",
                      boxSizing: "border-box",
                      paddingRight: 0,
                    }}
                  >
                    <section
                      className="surface assistant-surface assistant-main-surface"
                      style={{
                        flex: "1 1 0",
                        width: "auto",
                        maxWidth: "none",
                        minWidth: 0,
                        height: "100%",
                        minHeight: 0,
                        maxHeight: "none",
                        overflow: "hidden",
                        alignSelf: "stretch",
                        display: "flex",
                        flexDirection: "column",
                        border: "none",
                        background: "transparent",
                        boxShadow: "none",
                      }}
                    >
                      <div
                        className="assistant-topline"
                        style={{ flex: "0 0 auto" }}
                      >
                        <div className="assistant-status">
                          <i /> AI ASSISTANT
                        </div>

                        <ModeToggle
                          mode={assistantMode}
                          onChange={setAssistantMode}
                        />

                        <div
                          style={{
                            display: "flex",
                            gap: 8,
                            position: "relative",
                            flexWrap: "wrap",
                            justifyContent: "flex-end",
                          }}
                        >
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={async () => {
                              try {
                                await ensureChat();
                                setProjectPopoverOpen((open) => !open);
                              } catch (error) {
                                setAnalysisError(
                                  error instanceof Error ? error.message : "Could not start a chat."
                                );
                              }
                            }}
                            disabled={
                              messages.length === 0 ||
                              isAnalyzing ||
                              isGeneratingCharts
                            }
                            title={
                              messages.length
                                ? "Add this chat to a project"
                                : "Ask a question first, then you can add the chat to a project"
                            }
                            style={{
                              maxWidth: 190,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            ▦{" "}
                            {currentProject
                              ? currentProject.name
                              : "Add to project"}
                          </button>

                          {/* GENERATE CHARTS BUTTON */}

                          <button
                            type="button"
                            className="secondary-button"
                            onClick={handleGenerateCharts}
                            disabled={
                              isGeneratingCharts ||
                              isAnalyzing ||
                              chatLoading ||
                              filesLoading ||
                              !files.length ||
                              !sessionReady
                            }
                            title={
                              !conversationId
                                ? "A new chat will be created for these charts"
                                : !files.length
                                  ? "Attach a dataset first"
                                  : "Generate charts from your saved analysis"
                            }
                          >
                            {isGeneratingCharts
                              ? "Generating charts…"
                              : "▥ Generate charts"}
                          </button>

                          <button
                            type="button"
                            className="secondary-button"
                            onClick={startNewChat}
                            disabled={
                              isAnalyzing || isGeneratingCharts
                            }
                          >
                            ＋ New chat
                          </button>

                          {projectPopoverOpen && conversationId && (
                            <AddToProject
                              projects={projects}
                              currentProjectId={
                                currentChat?.project_id ?? null
                              }
                              onAssign={assignChat}
                              onCreate={createProjectForChat}
                              onClose={() =>
                                setProjectPopoverOpen(false)
                              }
                            />
                          )}
                        </div>
                      </div>

                      {assistantMode === "calculator" ? (
                        <div
                          style={{
                            flex: "1 1 0",
                            minHeight: 0,
                            overflowY: "auto",
                            padding: "10px 6px 14px 0",
                          }}
                        >
                          <CalculatorPanel />
                        </div>
                      ) : (
                        <>
                      {/* CONVERSATION THREAD */}

                      <div
                        ref={threadRef}
                        aria-live="polite"
                        style={{
                          flex: "1 1 0",
                          minHeight: 0,
                          overflowY: "auto",
                          overscrollBehavior: "contain",
                          scrollbarWidth: "thin",
                          padding: "10px 6px 14px 0",
                        }}
                      >
                        <div
                          style={{
                            width: "min(100%, 860px)",
                            margin: "0 auto",
                            display: "grid",
                            gap: 18,
                          }}
                        >
                          {chatLoading && (
                            <p
                              style={{
                                margin: 0,
                                color: "var(--muted)",
                                fontSize: 12,
                              }}
                            >
                              Loading conversation…
                            </p>
                          )}

                          {!chatLoading &&
                            messages.length === 0 &&
                            !isAnalyzing && (
                              <>
                                <div
                                  className="assistant-visual"
                                  style={{
                                    flexBasis: 130,
                                    height: 130,
                                    marginTop: 4,
                                    marginBottom: 14,
                                  }}
                                >
                                  <div className="assistant-halo halo-one" />
                                  <div className="assistant-halo halo-two" />

                                  <div
                                    className="assistant-core"
                                    style={{ transform: "scale(1.1)" }}
                                  >
                                    G<span>✧</span>
                                  </div>

                                  <i className="orbit-dot dot-one" />
                                  <i className="orbit-dot dot-two" />
                                  <i className="orbit-dot dot-three" />
                                </div>

                                <div
                                  className="assistant-copy"
                                  style={{ marginBottom: 6 }}
                                >
                                  <h2
                                    style={{
                                      fontSize:
                                        "clamp(26px, 2.6vw, 36px)",
                                      letterSpacing: "-0.04em",
                                    }}
                                  >
                                    Environmental Data Analysis chatbot
                                  </h2>

                                  <p
                                    style={{
                                      maxWidth: 820,
                                      fontSize: 15,
                                      lineHeight: 1.75,
                                    }}
                                  >
                                    To get started, press the [+ Add
                                    Dataset] button to upload your
                                    geological datasets and ask a
                                    question about the data. The AI
                                    Geologist will examine your files
                                    and provide an analysis report with
                                    findings, patterns, and interpretations.
                                  </p>
                                </div>

                                <div
                                  className="suggestion-area"
                                  style={{ width: "100%" }}
                                >
                                  <span>TRY ASKING</span>

                                  {suggestions.map((item) => (
                                    <button
                                      key={item}
                                      onClick={() =>
                                        chooseSuggestion(item)
                                      }
                                    >
                                      {item}
                                      <b>↗</b>
                                    </button>
                                  ))}
                                </div>
                              </>
                            )}

                          {messages.map((message) =>
                            message.role === "user" ? (
                              <div
                                key={message.id}
                                id={`msg-${message.id}`}
                                style={{
                                  justifySelf: "end",
                                  maxWidth: "80%",
                                  padding: "11px 15px",
                                  borderRadius: "14px 14px 4px 14px",
                                  background: "var(--bubble-bg)",
                                  border: "1px solid var(--bubble-border)",
                                  color: "var(--foreground)",
                                  fontSize: 13,
                                  lineHeight: 1.6,
                                  whiteSpace: "pre-wrap",
                                  overflowWrap: "anywhere",
                                }}
                              >
                                {message.content}
                              </div>
                            ) : (
                              <div
                                key={message.id}
                                id={`msg-${message.id}`}
                                className="analysis-output"
                                style={{ marginTop: 0 }}
                              >
                                <div className="analysis-output-head">
                                  <strong>AI Geologist</strong>

                                  {message.model && (
                                    <small>{message.model}</small>
                                  )}
                                </div>

                                <AnalysisReport
                                  content={message.content}
                                />
                              </div>
                            )
                          )}

                          {/* CHART GENERATION STATUS */}

                          {isGeneratingCharts && (
                            <div className="analysis-progress">
                              <span />

                              <div>
                                <strong>
                                  Generating geological visualizations
                                </strong>
                                <small>
                                  Processing your datasets and preparing charts…
                                </small>
                              </div>
                            </div>
                          )}

                          {visualizationMessage && (
                            <div
                              className="inline-success"
                              role="status"
                              style={{ marginTop: 12 }}
                            >
                              ✓ {visualizationMessage}
                            </div>
                          )}

                          {visualizationError && (
                            <div
                              className="inline-error"
                              role="alert"
                              style={{
                                marginTop: 12,
                                whiteSpace: "pre-wrap",
                              }}
                            >
                              {visualizationError}
                            </div>
                          )}

                          {/* GENERATED CHARTS */}

                          {visualizationResults.length > 0 && (
                            <GeneratedVisualizations
                              datasets={visualizationResults}
                            />
                          )}

                          {isAnalyzing && (
                            <div className="analysis-progress">
                              <span />

                              <div>
                                <strong>Examining your data</strong>
                                <small>
                                  Waiting for the analysis service to respond…
                                </small>
                              </div>
                            </div>
                          )}

                          {analysisError && (
                            <div
                              className="inline-error analysis-error"
                              role="alert"
                            >
                              {analysisError}
                            </div>
                          )}

                          {saveWarning && (
                            <div
                              className="inline-error"
                              role="alert"
                            >
                              {saveWarning}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* SECTIONS LOADED INTO THIS CHAT */}

                      {loadedSections.length > 0 && (
                        <div
                          style={{
                            width: "min(100%, 860px)",
                            margin: "10px auto 0",
                            padding: "8px 12px",
                            borderRadius: 10,
                            border: "1px solid var(--border)",
                            display: "flex",
                            gap: 8,
                            alignItems: "center",
                            flexWrap: "wrap",
                            fontSize: 11,
                          }}
                        >
                          <strong>Sections loaded ({loadedSections.length}) — only these are sent, not the whole file:</strong>
                          {loadedSections.map((section) => (
                            <span key={section.id} style={{ padding: "2px 8px", borderRadius: 12, border: "1px solid var(--border)" }}>
                              {(() => {
                                const label = section.title || "Section";
                                return label.length > 40 ? `${label.slice(0, 40)}…` : label;
                              })()}
                            </span>
                          ))}
                          <button
                            type="button"
                            className="secondary-button"
                            style={{ padding: "4px 10px", fontSize: 11, marginLeft: "auto" }}
                            onClick={() => {
                              setDataPanelOpen(false);
                              setSectionsFor({ id: loadedSections[0].fileId, name: loadedSections[0].file });
                              setActivePage("File Sections");
                            }}
                          >
                            Swap sections
                          </button>
                        </div>
                      )}

                      {explorerItems.length > 0 && (
                        <div
                          style={{
                            width: "min(100%, 860px)",
                            margin: "0 auto 8px",
                            padding: "10px 12px",
                            border: "1px solid var(--border)",
                            borderRadius: 10,
                            display: "grid",
                            gap: 8,
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                            <strong>
                              Data Explorer data in this chat ({explorerItems.filter((item) => item.on).length} of{" "}
                              {explorerItems.length} on)
                            </strong>

                            <button
                              type="button"
                              className="secondary-button"
                              style={{ marginLeft: "auto", padding: "3px 9px", fontSize: 11 }}
                              onClick={() => setExplorerItems([])}
                            >
                              Clear all
                            </button>
                          </div>

                          {explorerItems.map((item) => (
                            <div key={item.id} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
                              <input
                                type="checkbox"
                                checked={item.on}
                                onChange={(event) =>
                                  setExplorerItems((previous) =>
                                    previous.map((other) =>
                                      other.id === item.id ? { ...other, on: event.target.checked } : other
                                    )
                                  )
                                }
                                style={{ marginTop: 2 }}
                              />
                              <span style={{ flex: 1 }}>
                                {item.source}: {item.title}
                                <small style={{ display: "block", color: "var(--muted)" }}>
                                  {item.rows_included.toLocaleString()} of {item.rows_total.toLocaleString()} rows
                                  {item.truncated ? " · shortened to fit the AI's limit" : ""}
                                </small>
                              </span>
                              <button
                                type="button"
                                aria-label="Remove"
                                onClick={() => setExplorerItems((previous) => previous.filter((other) => other.id !== item.id))}
                                style={{ background: "none", border: "none", color: "inherit", cursor: "pointer" }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* QUESTION INPUT */}

                      <form
                        onSubmit={analyzeFiles}
                        className="question-form"
                        style={{
                          flex: "0 0 auto",
                          width: "min(100%, 860px)",
                          margin: "10px auto 0",
                        }}
                      >
                        <textarea
                          id="geo-question"
                          aria-label="Your question"
                          value={question}
                          onChange={(event) => {
                            setQuestion(event.target.value);
                            setAnalysisError("");
                          }}
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" &&
                              !event.shiftKey &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault();
                              void analyzeFiles();
                            }
                          }}
                          placeholder={
                            messages.length
                              ? "Ask a follow-up about your data…"
                              : "e.g. Find anomalous copper values and explain their significance…"
                          }
                          rows={2}
                          disabled={
                            isAnalyzing ||
                            isGeneratingCharts ||
                            chatLoading
                          }
                          style={{
                            resize: "none",
                            minHeight: 52,
                            maxHeight: 160,
                          }}
                        />

                        <div className="question-form-footer">
                          <span
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                            }}
                          >
                            {filesLoading
                              ? "Loading your datasets…"
                              : `${files.length} dataset${
                                  files.length === 1 ? "" : "s"
                                } attached`}

                            {!files.length && !filesLoading && (
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() =>
                                  setDataPanelOpen(true)
                                }
                              >
                                ＋ Add dataset
                              </button>
                            )}
                          </span>

                          <button
                            className="analyse-button"
                            type="submit"
                            disabled={
                              isAnalyzing ||
                              isGeneratingCharts ||
                              chatLoading ||
                              filesLoading ||
                              (!files.length && !hasExplorerData) ||
                              !question.trim()
                            }
                          >
                            {isAnalyzing ? (
                              <>
                                <i className="button-spinner" />
                                Analysing
                              </>
                            ) : (
                              <>
                                {messages.length
                                  ? "Send"
                                  : "Analyse data"}{" "}
                                <span>↗</span>
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                        </>
                      )}
                    </section>
                  </div>

                  {/* LOWER WORKSPACE */}

                  <section
                    className="lower-grid"
                    style={{
                      gridColumn: "1 / -1",
                      gridRow: 2,
                    }}
                  >
                    <div className="surface activity-surface">
                      <div className="lower-heading">
                        <div>
                          <span className="section-kicker">
                            WORKSPACE
                          </span>
                          <h2>Recent activity</h2>
                        </div>

                        <span className="quiet-label">
                          This session
                        </span>
                      </div>

                      {analysisCount > 0 ? (
                        <div className="activity-item">
                          <div className="activity-icon">✳</div>

                          <div>
                            <strong>
                              Geological analysis completed
                            </strong>

                            <small>
                              {files.length} dataset(s) ·{" "}
                              {lastModel || "AI model"}
                            </small>
                          </div>

                          <span className="activity-time">
                            Just now
                          </span>
                        </div>
                      ) : (
                        <div className="empty-activity">
                          <span>◷</span>

                          <div>
                            <strong>
                              Your activity will appear here
                            </strong>

                            <small>
                              Upload a dataset and run your first
                              analysis to get started.
                            </small>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="surface guidance-surface">
                      <div className="guidance-icon">⌖</div>

                      <div>
                        <span className="section-kicker">
                          A NOTE ON INTERPRETATION
                        </span>

                        <h2>
                          Evidence first. Interpretation second.
                        </h2>

                        <p>
                          GeoAnalysis should distinguish measured
                          data from calculated results and geological
                          interpretations. Always verify critical
                          conclusions against source data.
                        </p>
                      </div>
                    </div>
                  </section>
                </>
              )}
            </>
          )}

          {/* FOOTER */}

          <footer
            className="geo-footer"
            style={{
              gridColumn: "1 / -1",
              gridRow: 3,
            }}
          >
            <span>
              © 2026 GeoAnalysis
              <i /> Geological intelligence workspace
            </span>

            <span>
              Built for exploration, understanding and discovery.
            </span>
          </footer>
        </div>
      </section>
    </main>
  );
}