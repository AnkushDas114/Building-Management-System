import { useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty } from "@/components/common";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });

/** Bar chart with one y-axis, fixed series colours, tooltip, legend and a table view. */
export function BarCard({ title, data, x, series, format = (v) => compact.format(v), tickX = (v) => v, height = window.innerWidth < 640 ? 200 : 260 }) {
  const [table, setTable] = useState(false);
  const hasData = data.some((d) => series.some((s) => Number(d[s.key])));
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base">{title}</CardTitle>
        {hasData && <Button size="sm" variant="ghost" onClick={() => setTable(!table)}>{table ? "Show chart" : "Show data"}</Button>}
      </CardHeader>
      <CardContent className="px-3 sm:px-6">
        {!hasData ? <Empty text="No data for this period." /> : table ? (
          <div className="overflow-auto" style={{ maxHeight: height }}>
            <table className="w-full text-sm">
              <thead><tr className="text-muted-foreground"><th className="py-1 text-left font-medium" />{series.map((s) => <th key={s.key} className="py-1 text-right font-medium">{s.label}</th>)}</tr></thead>
              <tbody className="tabular-nums">
                {data.map((d) => <tr key={d[x]} className="border-t"><td className="py-1">{tickX(d[x])}</td>{series.map((s) => <td key={s.key} className="py-1 text-right">{format(Number(d[s.key]))}</td>)}</tr>)}
              </tbody>
            </table>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} barGap={2} margin={{ left: 0, right: 4, top: 4 }}>
              <CartesianGrid vertical={false} stroke="var(--border)" />
              <XAxis dataKey={x} tickFormatter={tickX} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} minTickGap={8} />
              <YAxis width={46} tickFormatter={(v) => compact.format(v)} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 12 }} />
              <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.6 }} formatter={(v) => format(Number(v))} labelFormatter={tickX}
                contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 13 }} labelStyle={{ color: "var(--foreground)" }} itemStyle={{ color: "var(--foreground)" }} />
              {series.length > 1 && <Legend iconType="square" iconSize={10} formatter={(v) => <span style={{ color: "var(--muted-foreground)", fontSize: 12 }}>{v}</span>} />}
              {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={`var(--series-${i + 1})`} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />)}
            </BarChart>
          </ResponsiveContainer>
        )}
      </CardContent>
    </Card>
  );
}
