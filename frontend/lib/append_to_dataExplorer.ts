// APPEND the code below to the END of frontend/lib/dataExplorer.ts.
// Nothing else in that file changes.

// ---------------------------------------------------------- borehole row

export type BoreholeRow = {
  sheet: string;
  number: number;
  total_rows: number;
  values: Record<string, string | number | null>;
  elevation: null | {
    collar: string;
    water: string;
    collar_value: number;
    water_value: number;
    groundwater_elevation: number;
  };
};

/** One borehole's row (by its row #), and the groundwater elevation for it when collar and water are given. */
export const getBorehole = (fileId: string, sheet: string, number: number, collar = "", water = "") => {
  const search = new URLSearchParams({ sheet, number: String(number) });
  if (collar) search.set("collar", collar);
  if (water) search.set("water", water);

  return call<BoreholeRow>(`/data/borehole/${fileId}?${search.toString()}`, "Could not load that borehole.");
};
