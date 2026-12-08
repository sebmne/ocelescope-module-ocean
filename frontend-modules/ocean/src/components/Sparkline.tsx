import { ThemedPlot } from "@r4pm/components/charts";

interface SparklineProps {
  /** Where each value is, as ISO times. */
  x: readonly string[];
  traces: readonly { name: string; values: readonly number[]; color: string }[];
  /** Held to these ranges, so that several share one scale and one timeline. */
  xRange: readonly [string, string];
  yRange: readonly [number, number];
  /** The time axis, for the last of several. */
  showAxis?: boolean;
  height: number;
  format: (value: number) => string;
  onSelect?: (x: string) => void;
}

// A small area chart without axes, for one of several that share a scale: the
// core AreaChart fits its scale to its own values. The same look as it, and the
// same side margins as the core charts, so that their timelines line up.
export default function Sparkline({
  x,
  traces,
  xRange,
  yRange,
  showAxis = false,
  height,
  format,
  onSelect,
}: SparklineProps) {
  return (
    <div style={{ height, width: "100%" }}>
      <ThemedPlot
        data={traces.map(({ name, values, color }) => ({
          type: "scatter",
          mode: "lines",
          name,
          x: [...x],
          y: [...values],
          fill: "tozeroy",
          line: { width: 1.5, shape: "spline", smoothing: 0.35, color },
          fillcolor: `${color}99`,
          text: values.map(format),
          hovertemplate: "%{x}<br>%{text}<extra></extra>",
        }))}
        layout={{
          autosize: true,
          margin: { t: 2, r: 16, b: showAxis ? 40 : 2, l: 56, pad: 0 },
          showlegend: false,
          hovermode: "x",
          xaxis: {
            range: [...xRange],
            visible: showAxis,
            showgrid: false,
            zeroline: false,
            tickfont: { size: 10 },
          },
          yaxis: { range: [...yRange], visible: false, fixedrange: true },
        }}
        config={{ displaylogo: false, displayModeBar: false, responsive: true }}
        style={{ width: "100%", height: "100%" }}
        useResizeHandler
        onClick={({ points }) => {
          const [point] = points;
          if (point) onSelect?.(String(point.x));
        }}
      />
    </div>
  );
}
