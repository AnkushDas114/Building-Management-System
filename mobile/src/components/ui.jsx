import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { CalendarDays, Check, X } from "lucide-react-native";
import { useTheme } from "@/lib/app";
import { date, isoDate } from "@/lib/format";
import { soft } from "@/lib/theme";

/** Text with the app's colours. size: the font size; muted, bold, tone. */
export function T({ size = 13, muted, bold, semi, color, style, children, ...props }) {
  const { colors } = useTheme();
  return (
    <Text style={[{ fontSize: size, color: color || (muted ? colors.mutedText : colors.foreground), fontWeight: bold ? "700" : semi ? "600" : "400" }, style]} {...props}>
      {children}
    </Text>
  );
}

/** Puts plain strings inside Text and leaves elements alone. */
export const node = (value, props) => (typeof value === "string" || typeof value === "number" ? <T {...props}>{value}</T> : value);

export const Row = ({ gap = 8, wrap, style, children, ...props }) => (
  <View style={[{ flexDirection: "row", alignItems: "center", gap, flexWrap: wrap ? "wrap" : "nowrap" }, style]} {...props}>{children}</View>
);
export const Stack = ({ gap = 10, style, children }) => <View style={[{ gap }, style]}>{children}</View>;

export function Card({ style, children, onPress }) {
  const { colors } = useTheme();
  const look = [{ backgroundColor: colors.card, borderColor: colors.border, borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 }, style];
  return onPress
    ? <Pressable onPress={onPress} style={({ pressed }) => [look, pressed && { opacity: 0.7 }]}>{children}</Pressable>
    : <View style={look}>{children}</View>;
}

export const CardTitle = ({ children, action }) => (
  <Row style={{ justifyContent: "space-between" }}>
    <T size={14} semi style={{ flexShrink: 1 }}>{children}</T>
    {action}
  </Row>
);

/** variant: default | outline | ghost | destructive. size "icon" for a square button. */
export function Button({ title, icon: Icon, variant = "default", size, onPress, disabled, busy, style, color, label }) {
  const { colors } = useTheme();
  const filled = variant === "default" || variant === "destructive";
  const ink = color || (filled ? (variant === "destructive" ? "#ffffff" : colors.onPrimary) : colors.foreground);
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label || title} disabled={disabled || busy} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [{
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: 999,
        minHeight: size === "sm" ? 30 : 36, minWidth: size === "icon" ? 34 : undefined, paddingHorizontal: size === "icon" ? 0 : size === "sm" ? 12 : 16,
        backgroundColor: variant === "default" ? colors.primary : variant === "destructive" ? colors.destructive : variant === "outline" ? colors.card : "transparent",
        borderWidth: variant === "outline" ? 1 : 0, borderColor: colors.input,
        opacity: disabled || busy ? 0.45 : pressed ? 0.7 : 1,
      }, style]}>
      {busy ? <ActivityIndicator size="small" color={ink} /> : Icon && <Icon size={size === "icon" ? 17 : 14} color={ink} />}
      {!!title && <Text style={{ color: ink, fontSize: size === "sm" ? 12 : 13, fontWeight: "600" }}>{title}</Text>}
    </Pressable>
  );
}

export function Input({ value, onChangeText, style, invalid, multiline, editable = true, ...props }) {
  const { colors } = useTheme();
  return (
    <TextInput
      value={value == null ? "" : String(value)} onChangeText={onChangeText} multiline={multiline} editable={editable}
      placeholderTextColor={colors.mutedText} autoCorrect={false}
      style={[{
        borderWidth: 1, borderColor: invalid ? colors.destructive : colors.input, borderRadius: 10, backgroundColor: colors.card, color: colors.foreground,
        fontSize: 13, paddingHorizontal: 10, paddingVertical: 7, minHeight: multiline ? 80 : 38, textAlignVertical: multiline ? "top" : "center", opacity: editable ? 1 : 0.55,
      }, style]}
      {...props}
    />
  );
}

/** A tappable field showing a date (yyyy-mm-dd) that opens the system date picker. */
export function DateInput({ value, onChange, max, invalid, placeholder = "Select date", label, style }) {
  const { colors, dark } = useTheme();
  const [ios, setIos] = useState(false);
  const current = () => (value ? new Date(`${value}T12:00:00`) : new Date());
  const pick = (_, chosen) => onChange(isoDate(chosen));
  const open = () => (Platform.OS === "android"
    ? DateTimePickerAndroid.open({ value: current(), mode: "date", maximumDate: max ? new Date(`${max}T23:59:00`) : undefined, onValueChange: pick })
    : setIos(!ios));
  return (
    <View style={style}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={open}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, borderWidth: 1, borderColor: invalid ? colors.destructive : colors.input, borderRadius: 10, backgroundColor: colors.card, minHeight: 38, paddingHorizontal: 10 }}>
        <T muted={!value}>{value ? date(value) : placeholder}</T>
        {value ? <Pressable accessibilityLabel={`Clear ${label || "date"}`} hitSlop={10} onPress={() => onChange("")}><X size={14} color={colors.mutedText} /></Pressable> : <CalendarDays size={14} color={colors.mutedText} />}
      </Pressable>
      {ios && <DateTimePicker value={current()} mode="date" display="inline" themeVariant={dark ? "dark" : "light"} maximumDate={max ? new Date(`${max}T23:59:00`) : undefined} onValueChange={pick} />}
    </View>
  );
}

export function Checkbox({ checked, onChange, disabled, label, children }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked, disabled }} accessibilityLabel={label} disabled={disabled} onPress={() => onChange(!checked)} hitSlop={6}
      style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: checked ? colors.primary : colors.input, backgroundColor: checked ? colors.primary : colors.card, alignItems: "center", justifyContent: "center" }}>
        {checked && <Check size={13} color={colors.onPrimary} />}
      </View>
      {node(children, { style: { flex: 1 } })}
    </Pressable>
  );
}

export function Badge({ label, color, icon: Icon }) {
  return (
    <Row gap={3} style={{ backgroundColor: soft(color), borderColor: soft(color, "4d"), borderWidth: 1, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1.5, alignSelf: "flex-start" }}>
      {Icon && <Icon size={10} color={color} />}
      <Text style={{ color, fontSize: 10.5, fontWeight: "600" }}>{label}</Text>
    </Row>
  );
}

/** A panel that slides up from the bottom: the phone's version of a dialog. */
export function Sheet({ open, onClose, title, description, footer, children }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(9,12,22,0.55)" }}>
        <Pressable accessibilityLabel="Close" style={{ flex: 1, minHeight: insets.top + 24 }} onPress={onClose} />
        <View style={{ maxHeight: "88%", backgroundColor: colors.background, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingBottom: insets.bottom }}>
          <Row style={{ justifyContent: "space-between", paddingHorizontal: 16, paddingTop: 12, paddingBottom: 6 }}>
            <View style={{ flex: 1 }}>
              <T size={15} bold>{title}</T>
              {!!description && <T size={11.5} muted>{description}</T>}
            </View>
            <Button variant="ghost" size="icon" icon={X} label="Close dialog" onPress={onClose} />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 16, gap: 12 }}>{children}</ScrollView>
          {footer && <Row style={{ justifyContent: "flex-end", paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border }}>{footer}</Row>}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Tabs({ tabs, value, onChange }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: colors.muted, borderRadius: 999, padding: 3 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 2, flexGrow: 1 }}>
        {tabs.map(([key, label]) => (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: value === key }} onPress={() => onChange(key)}
            style={{ flexGrow: 1, alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: value === key ? colors.card : "transparent" }}>
            <T size={12} semi muted={value !== key}>{label}</T>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

/** Cards side by side, two to a row. */
export const Grid = ({ children }) => (
  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
    {[children].flat(Infinity).filter(Boolean).map((child, i) => <View key={child.key ?? i} style={{ flexBasis: "47%", flexGrow: 1 }}>{child}</View>)}
  </View>
);

/** Label / value pairs, one per line. */
export function Pairs({ rows }) {
  const { colors } = useTheme();
  return rows.map(([k, v], i) => (
    <Row key={k} gap={12} style={{ justifyContent: "space-between", alignItems: "flex-start", paddingVertical: 5, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
      <T size={12} muted>{k}</T>
      <T size={12} semi style={{ flexShrink: 1, textAlign: "right" }}>{v}</T>
    </Row>
  ));
}
