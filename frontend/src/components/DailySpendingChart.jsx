import { useRef } from "react";
import { useReducedMotion } from "framer-motion";
import { axisWidth, shortMoney, tickLabels } from "@/lib/fit";
import { useTextScale } from "@/hooks/useTextScale";
import {
  ComposedChart,
  Bar,
  Line,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

import { formatMoney } from "@/lib/utils";
import { formatDay } from "@/lib/period";

/**
 * Custom X tick. Ticks are placed by position within whatever slice of the
 * period is on screen — first, every 5th, and today — and labelled with the
 * day of the month, since a period can span more than one calendar month.
 */
function DayTick({ x, y, payload, days, today, axis, primary, scale = 1 }) {
  const i = days.findIndex((d) => d.ymd === payload.value);
  if (i === -1) return null;
  const todayIndex = days.findIndex((d) => d.ymd === today);
  const day = days[i].day;
  // Bigger text gets fewer labels, so neighbours don't run together.
  const every = 5 * Math.ceil(scale);
  if (!(i === 0 || i % every === 0 || i === todayIndex)) return null;
  const isToday = i === todayIndex;
  // Today's label wins when a regular label would collide with it.
  if (!isToday && todayIndex >= 0 && Math.abs(i - todayIndex) <= 1) return null;
  return (
    <text
      x={x}
      // Further below the baseline the bigger the text, so a label doesn't
      // sit on the value axis's $0.
      y={y + 10 * scale}
      // The first label starts at the plot's edge once the text is big, rather
      // than reaching back over the value axis.
      textAnchor={i === 0 && scale > 1 ? "start" : "middle"}
      fontSize={12}
      fontWeight={isToday ? 600 : 400}
      fill={isToday ? primary : axis}
    >
      {day}
    </text>
  );
}

/**
 * The daily bar+line chart, split out of DailySpendingCard and loaded with
 * React.lazy. recharts (~113KB gzipped) lives in this chunk, so it only
 * downloads when someone actually switches to the Chart view — the
 * calendar-and-donuts default of the Tracker never pays for it.
 */
export default function DailySpendingChart({
  days,
  colors,
  todayYmd,
  budgetsAvailable,
  onSelectDay,
}) {
  const reduced = useReducedMotion();
  // As on the Stats bars: the value axis is as wide as its longest label at the
  // size the text is drawn.
  const ref = useRef(null);
  const scale = useTextScale(ref);
  const top = Math.max(0, ...days.flatMap((d) => [d.amount ?? 0, d.budget ?? 0]));
  const yWidth = axisWidth(tickLabels(top), scale);
  return (
    <div ref={ref} className="h-full w-full text-[16px]">
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={days} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
        {/* No gridlines — a single baseline instead, per the chart rules. The
            Y labels carry the scale. */}
        <XAxis
          dataKey="ymd"
          interval={0}
          height={Math.round(30 * scale)}
          tickLine={false}
          axisLine={{ stroke: colors.grid }}
          tick={
            <DayTick
              days={days}
              today={todayYmd}
              axis={colors.axis}
              primary={colors.primary}
              scale={scale}
            />
          }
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
          cursor={{ fill: colors.cursor }}
          formatter={(v, name) => [formatMoney(v), name]}
          labelFormatter={(key) => formatDay(key)}
          contentStyle={{
            borderRadius: 12,
            border: `1px solid ${colors.tooltipBorder}`,
            background: colors.tooltipBg,
            color: colors.tooltipText,
          }}
          itemStyle={{ color: colors.tooltipText }}
          labelStyle={{ color: colors.tooltipText }}
        />
        <Bar
          dataKey="amount"
          name="Spent"
          radius={[4, 4, 0, 0]}
          isAnimationActive={!reduced}
          animationDuration={800}
          onClick={(_, index) => onSelectDay(days[index])}
          cursor="pointer"
        >
          {days.map((d) => (
            <Cell
              key={d.ymd}
              fill={
                d.amount === 0
                  ? "transparent"
                  : // A restored day is a normal bar. It still stands above the
                    // budget line, which shows the overspend; red here means a
                    // day that broke the streak, and this one didn't.
                    d.over && !d.restored
                    ? colors.over
                    : colors.spent
              }
              // Today is outlined; red when over its own budget.
              stroke={d.isToday ? (d.over ? colors.over : colors.primary) : "none"}
              strokeWidth={d.isToday ? 1.5 : 0}
            />
          ))}
        </Bar>
        {budgetsAvailable && (
          <Line
            type="stepAfter"
            dataKey="budget"
            name="Budget"
            stroke={colors.primary}
            strokeWidth={1.5}
            strokeDasharray="4 4"
            dot={false}
            activeDot={false}
            connectNulls={false}
            isAnimationActive={!reduced}
          />
        )}
      </ComposedChart>
    </ResponsiveContainer>
    </div>
  );
}
