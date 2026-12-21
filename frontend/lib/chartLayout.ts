/**
 * Evenly spaces the chart: a clear band for the toolbar at the top, the plot in the middle,
 * the legend underneath and the colour bar in its own column on the right.
 * Any fixed width from a saved chart is removed, so the chart always fills its space.
 * The toolbar colours follow the theme so the icons show on both light and dark backgrounds.
 */
export function tidyLayout(layout: Record<string, unknown>, showLegend: boolean, dark: boolean): Record<string, unknown> {
  const { width, ...rest } = layout as Record<string, unknown> & { width?: unknown };

  return {
    ...rest,
    autosize: true,
    showlegend: showLegend,
    margin: { l: 80, r: 150, t: 72, b: 120 },
    legend: {
      orientation: "h",
      x: 0,
      xanchor: "left",
      y: -0.2,
      yanchor: "top",
      bgcolor: "rgba(0,0,0,0)",
    },
    modebar: {
      orientation: "h",
      bgcolor: dark ? "rgba(15, 29, 36, 0.85)" : "rgba(255, 255, 255, 0.85)",
      color: dark ? "#c9d6db" : "#3d4f57",
      activecolor: "#39b9b2",
    },
  };
}