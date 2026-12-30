import { downloadStoredFile, listFiles, storeFiles, type StoredFile } from "./db";

/** The only file types that can be drawn on the globe. */
export const GLOBE_EXTENSIONS = [".kml", ".kmz", ".geojson", ".csv"];
export const GLOBE_ACCEPT = GLOBE_EXTENSIONS.join(",");
const MAX_BYTES = 50 * 1024 * 1024;

const LAT_COLUMN = /^(lat|latitude)$/i;
const LON_COLUMN = /^(lon|lng|long|longitude)$/i;
const NAME_COLUMN = /^(name|id|label|hole_id|station)$/i;
const GEOJSON_TYPES = [
  "FeatureCollection",
  "Feature",
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
];

export function extensionOf(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? "" : name.slice(dot).toLowerCase();
}

export function isGlobeName(name: string) {
  return GLOBE_EXTENSIONS.includes(extensionOf(name));
}

/** A stored file is listed in the Files panel only if it is a globe file. */
export function isGlobeStored(file: StoredFile) {
  return GLOBE_EXTENSIONS.includes(file.file_type.toLowerCase());
}

/**
 * Returns null when the file can be drawn on the globe, or the reason it cannot.
 * Checks the file type, the size and the content, so a file with no geometry is refused.
 */
export async function checkGlobeFile(file: File): Promise<string | null> {
  if (!isGlobeName(file.name)) {
    return "Only KML, KMZ, GeoJSON and CSV files with coordinates can be shown on the globe.";
  }
  if (file.size === 0) return "The file is empty.";
  if (file.size > MAX_BYTES) return "The file is larger than 50 MB.";

  const extension = extensionOf(file.name);

  if (extension === ".kmz") {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    const isZip = head[0] === 0x50 && head[1] === 0x4b; // "PK", the zip signature
    return isZip ? null : "This KMZ file is not a valid zip archive.";
  }

  const text = await file.text();

  if (extension === ".kml") {
    const hasGeometry = /<(Placemark|Point|LineString|Polygon|MultiGeometry|GroundOverlay)\b/i.test(text);
    const hasCoordinates = /<coordinates>/i.test(text);
    return hasGeometry && hasCoordinates ? null : "This KML file has no mapped geometry (points, lines or areas).";
  }

  if (extension === ".geojson") {
    try {
      const data = JSON.parse(text);
      return GEOJSON_TYPES.includes(data?.type) ? null : "This GeoJSON file has no geometry.";
    } catch {
      return "This GeoJSON file is not valid JSON.";
    }
  }

  // CSV: at least one row with a valid latitude and longitude.
  try {
    parseCsvPoints(text);
    return null;
  } catch (failure) {
    return failure instanceof Error ? failure.message : "This CSV has no usable coordinates.";
  }
}

type CsvPoint = { lat: number; lon: number; label: string };

function parseCsvPoints(text: string): CsvPoint[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) throw new Error("The CSV needs a header row and at least one data row.");

  const clean = (value: string) => value.trim().replace(/^"|"$/g, "");
  const headers = lines[0].split(",").map(clean);
  const latCol = headers.findIndex((h) => LAT_COLUMN.test(h));
  const lonCol = headers.findIndex((h) => LON_COLUMN.test(h));
  if (latCol < 0 || lonCol < 0) throw new Error("The CSV needs latitude and longitude columns (lat and lon).");

  const nameCol = headers.findIndex((h) => NAME_COLUMN.test(h));
  const points: CsvPoint[] = [];

  lines.slice(1).forEach((line, index) => {
    const cells = line.split(",").map(clean);
    const lat = Number(cells[latCol]);
    const lon = Number(cells[lonCol]);

    if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
      points.push({ lat, lon, label: nameCol >= 0 && cells[nameCol] ? cells[nameCol] : `Row ${index + 1}` });
    }
  });

  if (points.length === 0) throw new Error("No rows have a valid latitude and longitude.");
  return points;
}

/**
 * Reads a globe file into a Cesium data source. The caller adds it to the viewer.
 * Only call this after checkGlobeFile has passed.
 */
export async function loadGlobeSource(Cesium: any, viewer: any, file: File): Promise<any> {
  const extension = extensionOf(file.name);

  if (extension === ".geojson") {
    const json = JSON.parse(await file.text());
    return Cesium.GeoJsonDataSource.load(json, { clampToGround: true });
  }

  if (extension === ".csv") {
    const points = parseCsvPoints(await file.text());
    const source = new Cesium.CustomDataSource(file.name);
    const colour = Cesium.Color.fromCssColorString("#00f0c0");

    for (const p of points) {
      source.entities.add({
        name: p.label,
        position: Cesium.Cartesian3.fromDegrees(p.lon, p.lat, 0),
        point: {
          pixelSize: 8,
          color: colour,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 1,
          heightReference: Cesium.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        description: p.label,
      });
    }
    return source;
  }

  // KML and KMZ
  return Cesium.KmlDataSource.load(file, {
    camera: viewer.scene.camera,
    canvas: viewer.scene.canvas,
    clampToGround: true,
  });
}

/** Saves a checked file to your files, so it can be loaded later from any globe. */
export async function saveGlobeFileToLibrary(file: File) {
  await storeFiles([file], null, () => {});
}

/** Your saved files that can be drawn on the globe. */
export async function listGlobeFiles(): Promise<StoredFile[]> {
  return (await listFiles()).filter(isGlobeStored);
}

/** Downloads a saved file as a File, ready to check and load. */
export async function fileFromLibrary(stored: StoredFile): Promise<File> {
  const blob = await downloadStoredFile(stored);
  return new File([blob], stored.name, { type: "application/octet-stream" });
}