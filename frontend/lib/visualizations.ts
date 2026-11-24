
import { getSupabase } from "@/lib/supabase";

const API_URL =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

// --------------------------------------------------
// Response types
// --------------------------------------------------

export interface GeneratedChart {
  title: string;
  type: string;
  description: string;
  image: string;
  asset_id: string;
  storage_bucket: string;
  storage_path: string;
}

export interface VisualizationDataset {
  dataset: string;
  rows: number;
  columns: number;
  numeric_columns: string[];
  missing_values: number;
  charts: GeneratedChart[];
}

export interface VisualizationError {
  filename: string;
  error: string;
}

export interface SavedAsset {
  id: string;
  title: string;
  type: string;
  storage_path: string;
}

export interface VisualizationResponse {
  success: boolean;
  analysis_id: string;
  datasets: VisualizationDataset[];
  errors: VisualizationError[];
  chart_count: number;
  saved_assets: SavedAsset[];
}

// --------------------------------------------------
// Generate visualizations
// --------------------------------------------------

export async function generateCharts(
  analysisId: string,
  selectedFiles: File[]
): Promise<VisualizationResponse> {

  // Validate analysis selection.
  if (!analysisId) {
    throw new Error("Please select an analysis first.");
  }

  // Validate selected files.
  if (!selectedFiles || selectedFiles.length === 0) {
    throw new Error("Please select at least one dataset.");
  }

  // Get the existing Supabase client.
  const supabase = getSupabase();

  // Retrieve the currently authenticated user session.
  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  if (sessionError) {
    throw new Error(
      sessionError.message || "Could not retrieve your session."
    );
  }

  if (!session) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  // Create multipart form data.
  const formData = new FormData();

  // This must match the FastAPI parameter name.
  formData.append("analysis_id", analysisId);

  // Attach every selected file under the same field name.
  selectedFiles.forEach((file) => {
    formData.append("files", file, file.name);
  });

  // Send the request to FastAPI.
  const response = await fetch(`${API_URL}/visualize`, {
    method: "POST",

    headers: {
      Authorization: `Bearer ${session.access_token}`,
    },

    // Do not manually set Content-Type.
    // The browser generates the multipart boundary.
    body: formData,
  });

  // Parse the API response.
  let result: VisualizationResponse | { detail?: string };

  try {
    result = await response.json();
  } catch {
    throw new Error("The visualization server returned an invalid response.");
  }

  // Handle backend errors.
  if (!response.ok) {
    const message =
      "detail" in result && result.detail
        ? result.detail
        : `Chart generation failed (${response.status}).`;

    throw new Error(message);
  }

  const visualizationResult = result as VisualizationResponse;

  if (!visualizationResult.success) {
    throw new Error("The server could not generate the visualizations.");
  }

  return visualizationResult;
}
