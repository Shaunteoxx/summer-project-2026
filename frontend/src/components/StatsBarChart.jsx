import { useRef } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

import { formatMoney } from "@/lib/utils";
import { axisWidth, shortMoney, tickLabels } from "@/lib/fit";
import { useTextScale } from "@/hooks/useTextScale";

/**
 * Saved-vs-Spent monthly bars for the History view. Split out of StatsPage and
 * loaded with React.lazy so recharts (~113KB gzipped) sits in this chunk rather
 * than the eager page chunk — the History view pulls it in on mount, and no
 * other screen pays for it.
 */
export default function StatsBarChart({ data, colors }) {
  // Axis labels are drawn at whatever size the text is, so the axis is as wide
  // as its longest label at that size, and the month labels get the height.
  const ref = useRef(null);
  const scale = useTextScale(ref);
  const top = Math.max(0, ...data.flatMap((d) => [d.Saved ?? 0, d.Spent ?? 0]));
  const yWidth = axisWidth(tickLabels(top), scale);
  return (
    <div ref={ref} className="h-full w-full text-[16px]">
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} barGap={4} margin={{ top: 8, right: 12 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={colors.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          fontSize={12}
          height={Math.round(30 * scale)}
          stroke={colors.axis}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          fontSize={12}
          width={yWidth}
          stroke={colors.axis}
          tickFormatter={shortMoney}
        />
        <Tooltip
          formatter={(v) => formatMoney(v)}
          cursor={{ fill: colors.cursor }}
          contentStyle={{
            borderRadius: 12,
            border: `1px solid ${colors.tooltipBorder}`,
            background: colors.tooltipBg,
            color: colors.tooltipText,
          }}
          itemStyle={{ color: colors.tooltipText }}
          labelStyle={{ color: colors.tooltipText }}
        />
        {/* The swatch carries the series colour; the word stays readable, where
            "Spent" in its own bar's neutral was under 2:1. */}
        <Legend
          wrapperStyle={{ fontSize: 13 }}
          formatter={(name) => <span className="text-ink-2">{name}</span>}
        />
        <Bar
          dataKey="Saved"
          fill={colors.saved}
          radius={[6, 6, 0, 0]}
          isAnimationActive
          animationBegin={150}
          animationDuration={800}
        />
        <Bar
          dataKey="Spent"
          fill={colors.spent}
          radius={[6, 6, 0, 0]}
          isAnimationActive
          animationBegin={350}
          animationDuration={800}
        />
      </BarChart>
    </ResponsiveContainer>
    </div>
  );
}
