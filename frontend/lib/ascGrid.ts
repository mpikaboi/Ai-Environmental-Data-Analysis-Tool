export type AscGrid = {
  name: string;
  ncols: number;
  nrows: number;
  originX: number;       // longitude of the centre of the west column
  originY: number;       // latitude of the centre of the south row
  cell: number;          // cell size in degrees
  values: Float64Array;  // row-major, row 0 = north; NaN = no data
};

const KEYS = ["ncols", "nrows", "xllcorner", "xllcenter", "yllcorner", "yllcenter", "cellsize", "nodata_value"];

/** Reads an ESRI ASCII grid (.asc). Coordinates must be WGS 84 degrees. */
export function parseAsc(text: string, name: string): AscGrid {
  const lines = text.split(/\r?\n/);
  const header: Record<string, number> = {};
  let i = 0;

  while (i < lines.length) {
    const parts = lines[i].trim().split(/\s+/);
    const key = parts[0]?.toLowerCase();
    if (parts.length !== 2 || !KEYS.includes(key)) break;
    header[key] = Number(parts[1]);
    i++;
  }

  const { ncols, nrows, cellsize } = header;
  if (!ncols || !nrows || !cellsize) {
    throw new Error("This is not a valid ESRI ASCII grid. ncols, nrows and cellsize are needed.");
  }

  const cornerX = header.xllcenter ?? header.xllcorner + cellsize / 2;
  const cornerY = header.yllcenter ?? header.yllcorner + cellsize / 2;

  if (Math.abs(cornerX) > 180 || Math.abs(cornerY) > 90) {
    throw new Error("This grid uses projected coordinates. Reproject it to WGS 84 degrees (EPSG:4326) first.");
  }

  const tokens = lines.slice(i).join(" ").trim().split(/\s+/);
  const count = ncols * nrows;
  if (tokens.length < count) {
    throw new Error(`The grid has ${tokens.length} values, but ${ncols} × ${nrows} = ${count} are needed.`);
  }

  const nodata = header.nodata_value ?? null;
  const values = new Float64Array(count);

  for (let k = 0; k < count; k++) {
    const v = Number(tokens[k]);
    values[k] = !Number.isFinite(v) || v === nodata ? NaN : v;
  }

  return { name, ncols, nrows, originX: cornerX, originY: cornerY, cell: cellsize, values };
}

/** Bilinear height at a longitude and latitude. Returns null outside the grid or on no-data. */
export function sampleAsc(grid: AscGrid, lon: number, lat: number): number | null {
  const fx = (lon - grid.originX) / grid.cell;
  const fy = (lat - grid.originY) / grid.cell;
  const maxX = grid.ncols - 1;
  const maxY = grid.nrows - 1;

  if (fx < 0 || fy < 0 || fx > maxX || fy > maxY) return null;

  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy); // counted from the south
  const c1 = Math.min(c0 + 1, maxX);
  const r1 = Math.min(r0 + 1, maxY);
  const tx = fx - c0;
  const ty = fy - r0;

  const at = (c: number, rSouth: number) => grid.values[(grid.nrows - 1 - rSouth) * grid.ncols + c];
  const v00 = at(c0, r0);
  const v10 = at(c1, r0);
  const v01 = at(c0, r1);
  const v11 = at(c1, r1);

  if (Number.isNaN(v00) || Number.isNaN(v10) || Number.isNaN(v01) || Number.isNaN(v11)) return null;

  const south = v00 * (1 - tx) + v10 * tx;
  const north = v01 * (1 - tx) + v11 * tx;
  return south * (1 - ty) + north * ty;
}