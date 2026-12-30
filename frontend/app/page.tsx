"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent,
  FormEvent,
} from "react";

import { AddToProject } from "./components/AddToProject";
import { AuthScreen } from "./components/AuthScreen";
import { renderMarkdownBlocks } from "./components/Markdown";
import { ThemeToggle } from "./components/ThemeToggle";
import { SliderTheme } from "./components/ThemedRange";
import { ScrollbarTheme } from "./components/ThemedScrollbar";
import { WorkspaceView } from "./components/WorkspaceViews";
import { AnalyticsDashboard } from "./components/AnalyticsDashboard";
import { GeoMapView } from "./components/GeoMapView";
import { ModeToggle, type AssistantMode } from "./components/ModeToggle";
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
import { ChartStudio } from "./components/ChartStudio";
import { LoadedDatasetBar } from "./components/LoadedDatasetBar";
import { TypingText } from "./components/TypingText";
import { setActiveDataset, type ActiveDataset } from "../lib/datasetStore";
import { isTableFile } from "../lib/dataExplorer";
import { isSectionFile } from "../lib/sections";
import { takeExplorerAttachment, type ExplorerItem } from "../lib/explorerHandoff";
import { listenForChartsForChat, type ChatHandoff } from "../lib/chartForChat";
import type { VisualizationDataset } from "../lib/visualizations";

type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  model?: string | null;
};

const navigation = [
  { name: "Overview", icon: "⌂", group: "WORKSPACE" },
  { name: "Projects", icon: "▦", group: "WORKSPACE" },
  { name: "AI Geologist", label: "AI Analyst", icon: "✳", group: "INTELLIGENCE" },
  { name: "Examine uploaded data", label: "Examine your uploaded Data", icon: "☰", group: "INTELLIGENCE", examine: true },
  { name: "Reports", icon: "▧", group: "OUTPUTS" },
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

    // True when the Data Explorer page was opened by maximizing it from the Analytics panel.
  const [explorerFromAnalytics, setExplorerFromAnalytics] = useState(false);
  const [explorerStartSheet, setExplorerStartSheet] = useState<string | null>(null);
  const hasExplorerData = explorerItems.some((item) => item.on);

    // The Data Explorer page remembers that it came from Analytics only while the user stays on it.
  useEffect(() => {
    if (activePage !== "Data Explorer") setExplorerFromAnalytics(false);
  }, [activePage]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The side menu opened by "Examine your uploaded Data" in the sidebar.
  const [examinePos, setExaminePos] = useState<{ top: number; left: number } | null>(null);
  const examineRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!examinePos) return;

    const onDown = (event: MouseEvent) => {
      if (!examineRef.current?.contains(event.target as Node)) setExaminePos(null);
    };

    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [examinePos]);

  /** Opens the side menu beside the sidebar, level with the Examine item. */
  function openExamineMenu(button: HTMLElement) {
    const rect = button.getBoundingClientRect();
    const sidebar = button.closest("aside");
    const edge = sidebar ? sidebar.getBoundingClientRect().right : rect.right;

    setExaminePos({
      top: Math.max(12, Math.min(rect.top, window.innerHeight - 140)),
      left: edge + 10,
    });
  }

  // The upload panel floats next to the Add dataset button; the menu closes when you click away.
  const [dataPanelAnchor, setDataPanelAnchor] = useState<{ left: number; bottom: number } | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const addDatasetWrapRef = useRef<HTMLDivElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const filesPanelRef = useRef<HTMLElement>(null);
  const [filesPanelOpen, setFilesPanelOpen] = useState(false);
  const [uploadPos, setUploadPos] = useState<{ left: number; top: number; base: number } | null>(null);
  const [uploadDropdown, setUploadDropdown] = useState(false);
  const [filesPos, setFilesPos] = useState<{ left: number; bottom: number; maxHeight: number } | null>(null);
  const uploadCloseTimer = useRef<number | null>(null);
  const uploadPanelRef = useRef<HTMLElement>(null);

  // Upload from device: its base sits on the menu's base and grows upward (never above the top of the window).
  useLayoutEffect(() => {
    const panel = uploadPanelRef.current;
    if (!uploadDropdown || !panel || !uploadPos) return;

    const fitted = Math.max(12, uploadPos.base - panel.offsetHeight);
    if (fitted !== uploadPos.top) setUploadPos({ ...uploadPos, top: fitted });
  }, [uploadDropdown, uploadPos]);


  useEffect(() => {
    if (!filesPanelOpen) return;

    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      const inside = [filesPanelRef.current, addMenuRef.current, addDatasetWrapRef.current].some((element) =>
        element?.contains(target),
      );

      if (!inside) setFilesPanelOpen(false);
    };

    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [filesPanelOpen]);

  useEffect(() => {
    if (!addMenuOpen) return;

    const onDown = (event: MouseEvent) => {
      if (!addDatasetWrapRef.current?.contains(event.target as Node)) setAddMenuOpen(false);
    };

    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [addMenuOpen]);

  /** Opens the upload panel as a dropdown. Its base sits on the menu's base, and it grows upward. */
  function openUploadDropdown(item: HTMLElement) {
    cancelUploadClose();

    const menu = addMenuRef.current;
    const itemRect = item.getBoundingClientRect();
    const menuRect = menu ? menu.getBoundingClientRect() : itemRect;

    setUploadPos({
      left: Math.max(12, Math.min(menuRect.right + 8, window.innerWidth - 540)),
      top: menuRect.bottom,
      base: menuRect.bottom,
    });
    setFilesPanelOpen(false);
    setUploadDropdown(true);
    setDataPanelOpen(true);
  }

  /** Opens My Files. Its bottom sits level with the Upload from device option, and it grows upward only. */
  function openFilesDropdown(item: HTMLElement) {
    cancelUploadClose();

    const menu = addMenuRef.current;
    const itemRect = item.getBoundingClientRect();
    const menuRect = menu ? menu.getBoundingClientRect() : itemRect;
    const uploadItem = menu?.querySelectorAll<HTMLElement>(".add-menu-item")[1];
    const baseLine = uploadItem ? uploadItem.getBoundingClientRect().bottom : menuRect.bottom;

    setFilesPos({
      left: Math.max(12, Math.min(menuRect.right + 8, window.innerWidth - 880)),
      bottom: window.innerHeight - baseLine,
      maxHeight: Math.max(120, baseLine - 24),
    });
    setUploadDropdown(false);
    setDataPanelOpen(false);
    setFilesPanelOpen(true);
  }

  /** Closes the dropdown shortly after the pointer leaves, so it can be reached. */
  function scheduleUploadClose() {
    cancelUploadClose();

    uploadCloseTimer.current = window.setTimeout(() => {
      setUploadDropdown(false);
      setDataPanelOpen(false);
      setFilesPanelOpen(false);
    }, 180);
  }

  function cancelUploadClose() {
    if (uploadCloseTimer.current !== null) {
      window.clearTimeout(uploadCloseTimer.current);
      uploadCloseTimer.current = null;
    }
  }

  /** Opens the side panel for one Add dataset option, beside the menu. */
  function openSidePanel(kind: "upload" | "files") {
    const menu = addMenuRef.current;
    const button = addDatasetWrapRef.current;

    if (menu && button) {
      const menuRect = menu.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();

      setDataPanelAnchor({
        left: Math.max(12, Math.min(menuRect.right + 12, window.innerWidth - 580)),
        bottom: window.innerHeight - buttonRect.top + 10,
      });
    } else {
      setDataPanelAnchor(null);
    }

    setAddMenuOpen(false);

    if (kind === "upload") setDataPanelOpen(true);
    else setFilesPanelOpen(true);
  }

  /** Opens the upload panel just above the given element, or at the top right when none is given. */
  function openDataPanelFrom(anchor: HTMLElement | null) {
    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      setDataPanelAnchor({
        left: Math.max(12, Math.min(rect.left, window.innerWidth - 532)),
        bottom: window.innerHeight - rect.top + 10,
      });
    } else {
      setDataPanelAnchor(null);
    }

    setDataPanelOpen(true);
  }
  const threadRef = useRef<HTMLDivElement>(null);

  // The welcome heading is aligned with the sidebar's "Reports" item, measured in the browser.
  const welcomeHeadingRef = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    function alignWithReports() {
      const heading = welcomeHeadingRef.current;
      const sidebar = document.querySelector("aside");
      const reports = Array.from(sidebar?.querySelectorAll<HTMLElement>(".geo-nav-item") ?? []).find((item) =>
        item.textContent?.includes("Reports"),
      );

      if (!heading || !reports) return;

      // Measure without any shift, then move the heading so both centres sit on one line.
      heading.style.transform = "none";

      const headingRect = heading.getBoundingClientRect();
      const reportsRect = reports.getBoundingClientRect();
      const shift =
        reportsRect.top + reportsRect.height / 2 - (headingRect.top + headingRect.height / 2);

      heading.style.transform = `translateY(${Math.round(shift)}px)`;

      // The logo's visible tile is centred over the heading's visible text.
      const logo = document.getElementById("welcome-logo");
      if (logo) {
        logo.style.transform = "none";

        const range = document.createRange();
        range.selectNodeContents(heading);
        const textRect = range.getBoundingClientRect();

        const core = logo.querySelector<HTMLElement>(".assistant-core") ?? logo;
        const coreRect = core.getBoundingClientRect();

        const dx = textRect.left + textRect.width / 2 - (coreRect.left + coreRect.width / 2);

        logo.style.transform = `translate(${Math.round(dx)}px, ${Math.round(shift)}px)`;
      }
    }

    alignWithReports();
    window.addEventListener("resize", alignWithReports);

    return () => window.removeEventListener("resize", alignWithReports);
  }, [activePage, assistantMode, messages.length, chatLoading, isAnalyzing]);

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
  // A chart sent from Analytics is attached to the chat as soon as it is sent, whichever page is open.
  const addFilesRef = useRef<(newFiles: File[]) => void>(() => {});
  addFilesRef.current = addFiles;

  useEffect(() => {
    return listenForChartsForChat((handoff: ChatHandoff) => {
      addFilesRef.current([handoff.file]);
      setQuestion(handoff.prompt);
      setAssistantMode("chat");
      setActivePage("AI Geologist");
    });
  }, []);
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
    }, [activePage, assistantMode]);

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

  /** Saves any chat files not yet stored, then returns the ids of all the chat's saved files. */
  async function savedIdsForChat(): Promise<string[]> {
    const pending = files.filter((file) => !savedFileIds.current.has(fileKey(file)));

    if (pending.length) {
      await storeFiles(pending, selectedProjectId || null, (key, id) => savedFileIds.current.set(key, id));
    }

    return files
      .map((file) => savedFileIds.current.get(fileKey(file)))
      .filter((id): id is string => Boolean(id));
  }

  /** Attached files that are saved, so their sections can be listed. */
  const attachedSavedFiles = files.flatMap((file) => {
    const id = savedFileIds.current.get(fileKey(file));
    return id ? [{ id, name: file.name }] : [];
  });
  const loadedSections = attachedSavedFiles.flatMap((file) =>
    (sectionPick[file.id] ?? []).map((section) => ({ ...section, fileId: file.id, file: file.name }))
  );

  /** Opens the file and sheet shown in the Loaded banner, in the Data Explorer, from Analytics. */
  function openLoadedDataset(dataset: ActiveDataset) {
    setExplorerFileId(dataset.fileId);
    setExplorerStartSheet(dataset.sheet || null);
    setExplorerFromAnalytics(true);
    setAssistantMode("analytics");
    setActivePage("Data Explorer");
  }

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
      <style>{popoverCss}</style>
            <LoadedDatasetBar onOpen={openLoadedDataset} />
      <SliderTheme />
      <ScrollbarTheme />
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
                    onClick={(event) => {
                      if (item.examine) {
                        openExamineMenu(event.currentTarget);
                        return;
                      }
                      setActivePage(item.name);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <span className="nav-glyph">{item.icon}</span>
                    <span>{"label" in item ? item.label : item.name}</span>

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

      {examinePos && (
        <div
          ref={examineRef}
          role="menu"
          className="add-menu"
          style={{
            position: "fixed",
            top: examinePos.top,
            left: examinePos.left,
            zIndex: 1200,
            width: 260,
            display: "grid",
            gap: 4,
            padding: 6,
            borderRadius: 12,
            border: "1px solid var(--border)",
            boxShadow: "var(--modal-shadow)",
          }}
        >
          <button
            type="button"
            role="menuitem"
            className="add-menu-item"
            onClick={() => {
              setExaminePos(null);
              setActivePage("My Files");
            }}
          >
            <strong>My Files</strong>
            <small>Open your saved datasets</small>
          </button>

          <button
            type="button"
            role="menuitem"
            className="add-menu-item"
            onClick={() => {
              setExaminePos(null);
              setActivePage("Geological Maps");
            }}
          >
            <strong>View Globe</strong>
            <small>Open the geological maps</small>
          </button>
        </div>
      )}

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
              <strong>{activePage === "AI Geologist" ? "AI Analyst" : activePage}</strong>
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
            gridTemplateColumns: "minmax(0, 1fr)",
            gridTemplateRows: "auto auto auto",
            columnGap: "24px",
            rowGap: "24px",
            alignContent: "start",
            maxWidth: "none",
            width: "100%",
            marginLeft: 0,
            marginRight: 0,
            overflowY:
              isWorkspaceView || activePage === "Analytics" || activePage === "Geological Maps" || activePage === "File Sections" || activePage === "Data Explorer"
                ? "auto"
                : "hidden",
            overflowX: "hidden",
            overscrollBehaviorY: "contain",
            paddingBottom:
              isWorkspaceView || activePage === "Analytics" || activePage === "Geological Maps" || activePage === "File Sections" || activePage === "Data Explorer"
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
                backdropFilter: "none",
                WebkitBackdropFilter: "none",
                ...(uploadDropdown ? { background: "transparent", pointerEvents: "none" as const } : {}),
              }}
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) {
                  setDataPanelOpen(false);
                }
              }}
            >
              <section
                className="surface data-surface data-modal data-popover solid-panel"
                ref={uploadPanelRef}
                onMouseEnter={cancelUploadClose}
                onMouseLeave={() => {
                  if (uploadDropdown) scheduleUploadClose();
                }}
                style={{
                  margin: 0,
                  width: "min(520px, 100%)",
                  height: "auto",
                  minHeight: 0,
                  maxHeight: "none",
                  overflow: "visible",
                  padding: 22,
                  borderRadius: 16,
                  animation: "none",
                  boxShadow: "var(--modal-shadow)",
                  ...(uploadDropdown && uploadPos
                    ? {
                        position: "fixed" as const,
                        left: uploadPos.left,
                        top: uploadPos.top,
                        bottom: "auto",
                        right: "auto",
                        width: "min(520px, calc(100vw - 40px))",
                        pointerEvents: "auto" as const,
                      }
                    : {}),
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
                                    accept=".csv,.xlsx,.xls,.pdf,.docx,.doc,.txt,.json,.xml,.grd,.asc,.dat,.png,.svg"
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

          {/* MY FILES SIDE PANEL (opened from Add dataset > Load from files) */}

          {filesPanelOpen && (
            <section
              ref={filesPanelRef}
              onMouseEnter={cancelUploadClose}
              onMouseLeave={scheduleUploadClose}
              className="solid-panel"
              role="dialog"
              aria-label="My Files"
              style={{
                position: "fixed",
                left: filesPos?.left ?? 12,
                top: "auto",
                bottom: filesPos?.bottom ?? 12,
                zIndex: 1100,
                width: "min(860px, calc(100vw - 40px))",
                maxHeight: filesPos?.maxHeight ?? "calc(100dvh - 24px)",
                overflowY: "auto",
                padding: 18,
                borderRadius: 16,
                border: "1px solid var(--border)",
                boxShadow: "var(--modal-shadow)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
                <button
                  type="button"
                  className="section-symbol"
                  aria-label="Close files"
                  onClick={() => setFilesPanelOpen(false)}
                >
                  ×
                </button>
              </div>

              <WorkspaceView
                page="My Files"
                ready={sessionReady}
                error=""
                dataVersion={dataVersion}
                conversations={conversations}
                onAddFiles={() => openDataPanelFrom(null)}
                onNavigate={(page: string) => {
                  setFilesPanelOpen(false);
                  setActivePage(page);
                }}
                onOpenChat={(id: string) => {
                  setFilesPanelOpen(false);
                  openConversation(id);
                }}
                onAttachToChat={(item: StoredFile) => {
                  setFilesPanelOpen(false);
                  attachStoredFileToChat(item);
                }}
                onOpenSections={(file) => {
                  setFilesPanelOpen(false);
                  setSectionsFor({ id: file.id, name: file.name });
                  setActivePage("File Sections");
                }}
                onOpenExplorer={(file) => {
                  setFilesPanelOpen(false);
                  setExplorerFileId(file.id);
                  setActivePage("Data Explorer");
                }}
                onChanged={() => setDataVersion((version) => version + 1)}
              />
            </section>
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
                onAddFiles={() => openDataPanelFrom(null)}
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
                    startSheet={explorerStartSheet ?? undefined}
                    mode={explorerFromAnalytics ? "analytics" : "chat"}
                    onLoadIntoAnalytics={(target) => setActiveDataset(target)}
                    onBack={() => {
                      if (explorerFromAnalytics) setAssistantMode("analytics");
                      setActivePage("AI Geologist");
                    }}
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
                  onAddFiles={() => openDataPanelFrom(null)}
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
                  <GeoMapView />
                </div>
              ) : (
                <>
                  {/* MAIN AI GEOLOGIST LAYOUT */}

                  <div
                    className="geo-layout"
                    style={{
                      gridColumn:  "1 / -1",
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
                            marginLeft: "auto",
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

                      {assistantMode === "analytics" ? (
                        <div
                          style={{
                            flex: "1 1 0",
                            minHeight: 0,
                            overflowY: "auto",
                            padding: "10px 6px 14px 0",
                          }}
                        >
                          <ChartStudio
                              onMaximize={(fileId) => {
                              setExplorerFileId(fileId);
                              setExplorerFromAnalytics(true);
                              setActivePage("Data Explorer");
                            }}
                           onSendToChat={() => {
                              setAssistantMode("chat");
                              setActivePage("AI Geologist");
                            }}
                            chatFileIds={files
                              .map((file) => savedFileIds.current.get(fileKey(file)))
                              .filter((id): id is string => Boolean(id))}
                            loadChatFiles={savedIdsForChat}
                            onAttachToChat={attachStoredFileToChat}
                          />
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
                            height: "100%",
                            alignContent: messages.length === 0 ? "end" : "start",
                            paddingBottom: 12,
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
                                  id="welcome-logo"
                                  className="assistant-visual"
                                  style={{
                                    flexBasis: 130,
                                    height: 130,
                                    marginTop: 0,
                                    marginBottom: 14,
                                  }}
                                >
                                  <img
                                    className="geo-bot-image"
                                    src="/geo-bot.png"
                                    alt="GeoAnalysis chatbot"
                                    style={{
                                      height: 150,
                                      width: "auto",
                                      display: "block",
                                      margin: "0 auto",
                                      background: "none",
                                      border: "none",
                                      borderRadius: 0,
                                      boxShadow: "none",
                                      padding: 0,
                                    }}
                                  />

                                </div>

                                <div
                                  className="assistant-copy"
                                  style={{ marginBottom: 6 }}
                                >
                                  <h2
                                    ref={welcomeHeadingRef}
                                    style={{
                                      fontSize:
                                        "clamp(26px, 2.6vw, 36px)",
                                      letterSpacing: "-0.04em",
                                    }}
                                  >
                                    <TypingText phrases={["Add Dataset", "Clean & Analyse", "Ask me questions"]} />
                                  </h2>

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

                            <div ref={addDatasetWrapRef} style={{ position: "relative" }}>
                              <button
                                type="button"
                                className="secondary-button"
                                onClick={() => setAddMenuOpen((open) => !open)}
                                aria-haspopup="menu"
                                aria-expanded={addMenuOpen}
                              >
                                ＋ Add dataset
                              </button>

                              {addMenuOpen && (
                                <div
                                  ref={addMenuRef}
                                  role="menu"
                                  className="add-menu"
                                  style={addMenuStyle}
                                  onMouseLeave={scheduleUploadClose}
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="add-menu-item"
                                    onMouseEnter={(event) => openFilesDropdown(event.currentTarget)}
                                    onMouseLeave={scheduleUploadClose}
                                    onClick={(event) => openFilesDropdown(event.currentTarget)}
                                  >
                                    <strong>Load from files</strong>
                                    <small>Choose from your saved library</small>
                                  </button>

                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="add-menu-item"
                                    onMouseEnter={(event) => openUploadDropdown(event.currentTarget)}
                                    onMouseLeave={scheduleUploadClose}
                                    onClick={(event) => openUploadDropdown(event.currentTarget)}
                                  >
                                    <strong>Upload from device</strong>
                                    <small>Add new files from this computer</small>
                                  </button>
                                </div>
                              )}
                            </div>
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

const addMenuStyle = {
  position: "absolute" as const,
  bottom: "calc(100% + 8px)",
  left: 0,
  zIndex: 30,
  minWidth: 240,
  display: "grid",
  gap: 4,
  padding: 6,
  borderRadius: 12,
  border: "1px solid var(--border)",
  background: "var(--field-bg)",
  boxShadow: "var(--modal-shadow)",
};

const addMenuItemStyle = {
  display: "grid",
  gap: 2,
  textAlign: "left" as const,
  padding: "9px 11px",
  borderRadius: 8,
  border: "none",
  background: "none",
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
  fontSize: 13,
};

const popoverCss = `
  .solid-panel, .add-menu {
    background: #0f1d24 !important;
    color: #eef6f8;
    opacity: 1 !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
  }
  @media (prefers-color-scheme: light) {
    .solid-panel, .add-menu { background: #ffffff !important; color: #0f1d24; }
  }
  :root[data-theme="light"] .solid-panel, :root[data-theme="light"] .add-menu { background: #ffffff !important; color: #0f1d24; }
  :root[data-theme="dark"] .solid-panel, :root[data-theme="dark"] .add-menu { background: #0f1d24 !important; color: #eef6f8; }

  .add-menu-item {
    display: grid;
    gap: 2px;
    text-align: left;
    padding: 9px 11px;
    border: none;
    border-radius: 8px;
    background: #0f1d24;
    color: #eef6f8;
    cursor: pointer;
    font: inherit;
    font-size: 13px;
  }
  .add-menu-item small { color: #8aa; }
  .add-menu-item:hover { background: #17323d; }
  @media (prefers-color-scheme: light) {
    .add-menu-item { background: #ffffff; color: #0f1d24; }
    .add-menu-item:hover { background: #e6f7f5; }
  }
  :root[data-theme="light"] .add-menu-item { background: #ffffff; color: #0f1d24; }
  :root[data-theme="light"] .add-menu-item:hover { background: #e6f7f5; }
  :root[data-theme="dark"] .add-menu-item { background: #0f1d24; color: #eef6f8; }
  :root[data-theme="dark"] .add-menu-item:hover { background: #17323d; }
`;
