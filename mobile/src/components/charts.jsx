import { useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Button, Card, CardTitle, Row, T } from "@/components/ui";
import { Empty } from "@/components/common";
import { useTheme } from "@/lib/app";
import { compact } from "@/lib/format";

const HEIGHT = 140;

/** Bar chart with one y-axis, fixed series colours, legend, tap-to-read values and a table view. */
export function BarCard({ title, data, x, series, format = compact, tickX = (v) => v }) {
  const { colors } = useTheme();
  const [table, setTable] = useState(false);
  const [picked, setPicked] = useState(null);
  const [width, setWidth] = useState(0);
  const max = Math.max(0, ...data.flatMap((d) => series.map((s) => Number(d[s.key]) || 0)));
  const bar = series.length > 2 ? 8 : series.length > 1 ? 11 : 18;
  const group = Math.max(data.length ? width / data.length : 0, series.length * (bar + 2) + 16);
  const chosen = data[picked];
  const scroller = useRef(null);

  return (
    <Card>
      <CardTitle action={max > 0 && <Button size="sm" variant="ghost" title={table ? "Show chart" : "Show data"} onPress={() => setTable(!table)} />}>{title}</CardTitle>
      {!max ? <Empty text="No data for this period." /> : table ? (
        <View>
          <Row><T size={11} muted style={{ flex: 1.2 }} />{series.map((s) => <T key={s.key} size={11} muted semi style={{ flex: 1, textAlign: "right" }}>{s.label}</T>)}</Row>
          {data.map((d) => (
            <Row key={d[x]} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 4 }}>
              <T size={11} style={{ flex: 1.2 }}>{tickX(d[x])}</T>
              {series.map((s) => <T key={s.key} size={11} style={{ flex: 1, textAlign: "right" }}>{format(Number(d[s.key]))}</T>)}
            </Row>
          ))}
        </View>
      ) : (
        <>
          <Row gap={6} style={{ alignItems: "flex-start" }}>
            <View style={{ height: HEIGHT, justifyContent: "space-between", alignItems: "flex-end", width: 34 }}>
              {[max, max / 2, 0].map((v, i) => <T key={i} size={9.5} muted>{compact(v)}</T>)}
            </View>
            <View style={{ flex: 1 }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
              <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} onContentSizeChange={() => x === "month" && scroller.current?.scrollToEnd({ animated: false })}>
                {data.map((d, i) => (
                  <Pressable key={d[x]} accessibilityLabel={`${tickX(d[x])}: ${series.map((s) => `${s.label} ${format(Number(d[s.key]))}`).join(", ")}`} onPress={() => setPicked(picked === i ? null : i)}
                    style={{ width: group, alignItems: "center", backgroundColor: picked === i ? colors.muted : "transparent", borderRadius: 6 }}>
                    <Row gap={2} style={{ height: HEIGHT, alignItems: "flex-end", borderBottomWidth: 1, borderBottomColor: colors.border, alignSelf: "stretch", justifyContent: "center" }}>
                      {series.map((s, n) => <View key={s.key} style={{ width: bar, height: Math.max(0, (Number(d[s.key]) || 0) / max) * (HEIGHT - 6), backgroundColor: colors.series[n], borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />)}
                    </Row>
                    <T size={9.5} muted numberOfLines={1} style={{ paddingTop: 3, maxWidth: group - 2 }}>{tickX(d[x])}</T>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </Row>
          {series.length > 1 && (
            <Row wrap gap={10} style={{ justifyContent: "center" }}>
              {series.map((s, n) => <Row key={s.key} gap={4}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: colors.series[n] }} /><T size={10.5} muted>{s.label}</T></Row>)}
            </Row>
          )}
          <T size={11} muted style={{ textAlign: "center" }}>
            {chosen ? `${tickX(chosen[x])}: ${series.map((s) => `${series.length > 1 ? `${s.label} ` : ""}${format(Number(chosen[s.key]))}`).join(" · ")}` : "Tap a bar to read its value"}
          </T>
        </>
      )}
    </Card>
  );
}
