/**
 * Spaces the chart so the toolbar, legend and colour bar never overlap.
 * The toolbar sits in the top margin, the legend below the plot, and the colour bar in its own column on the right.
 */
export function tidyLayout(layout: Record<string, unknown>, showLegend: boolean): Record<string, unknown> {
  return {
    ...layout,
    autosize: true,
    showlegend: showLegend,
    margin: { l: 70, r: 140, t: 56, b: 110 },
    legend: {
      orientation: "h",
      x: 0,
      xanchor: "left",
      y: -0.18,
      yanchor: "top",
      bgcolor: "rgba(0,0,0,0)",
    },
    modebar: { bgcolor: "rgba(0,0,0,0)" },
  };
}