/* eslint-disable @typescript-eslint/no-explicit-any */

export const CESIUM_VERSION = "1.124.0";
// Served from frontend/public/cesium, so no internet connection is needed for the library.
const CESIUM_BASE = "/cesium/";
export const ION_TOKEN = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN ?? "";

let pending: Promise<any> | null = null;

/** Loads Cesium once from your own files and shares it between components. */
export function loadCesium(): Promise<any> {
  const scope = window as any;

  if (scope.Cesium) return Promise.resolve(scope.Cesium);
  if (pending) return pending;

  scope.CESIUM_BASE_URL = CESIUM_BASE;

  if (!document.querySelector("link[data-cesium]")) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = `${CESIUM_BASE}Widgets/widgets.css`;
    link.dataset.cesium = "true";
    document.head.appendChild(link);
  }

  pending = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `${CESIUM_BASE}Cesium.js`;
    script.async = true;
    script.onload = () => {
      if (ION_TOKEN) scope.Cesium.Ion.defaultAccessToken = ION_TOKEN;
      resolve(scope.Cesium);
    };
    script.onerror = () => {
      pending = null;
      reject(new Error("Cesium files were not found in public/cesium. Repeat Step 3 of the Cesium setup."));
    };
    document.head.appendChild(script);
  });

  return pending;
}