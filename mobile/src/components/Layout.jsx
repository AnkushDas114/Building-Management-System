import { useEffect, useState } from "react";
import { BackHandler, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, Banknote, Bell, Building2, CalendarCheck, ChevronLeft, FileSignature, Grip, Home, LayoutDashboard, LogOut, Megaphone, Moon, Receipt, ScrollText, Settings, Sun, User, Users, UserSquare2, Wallet, Wrench, Zap } from "lucide-react-native";
import { Button, Card, Row, Sheet, T } from "@/components/ui";
import { Choice } from "@/components/common";
import { useApp, useData, useTheme } from "@/lib/app";
import { goBack, navigate, useRoute } from "@/lib/router";
import { ROLES } from "@/lib/format";
import { soft } from "@/lib/theme";

export function navFor(user) {
  const r = user.role;
  const admin = r === "super_admin";
  const staff = admin || r === "owner" || r === "manager";
  const tenant = r === "tenant_admin" || r === "tenant_user";
  const money = staff || r === "tenant_admin" || (r === "tenant_user" && !!user.can_view_bills);
  return [
    { to: "/", label: "Dashboard", icon: LayoutDashboard, show: true },
    { to: "/buildings", label: "Buildings", icon: Building2, show: staff },
    { to: "/tenants", label: "Tenants", icon: UserSquare2, show: staff },
    { to: "/leases", label: tenant ? "My lease" : "Leases", icon: FileSignature, show: money },
    { to: "/invoices", label: tenant ? "Bills" : "Invoices", icon: Receipt, show: money },
    { to: "/payments", label: "Payments", icon: Wallet, show: money },
    { to: "/electricity", label: "Electricity", icon: Zap, show: money },
    { to: "/maintenance", label: tenant ? "Requests" : "Maintenance", icon: Wrench, show: true },
    { to: "/preventive", label: "Scheduled work", icon: CalendarCheck, show: staff },
    { to: "/expenses", label: "Expenses", icon: Banknote, show: staff },
    { to: "/analytics", label: "Analytics", icon: BarChart3, show: staff },
    { to: "/announcements", label: "Announcements", icon: Megaphone, show: true },
    { to: "/users", label: tenant ? "My team" : "Users", icon: Users, show: staff || r === "tenant_admin" },
    { to: "/settings", label: "Settings", icon: Settings, show: admin },
    { to: "/audit", label: "Audit log", icon: ScrollText, show: admin },
  ].filter((n) => n.show);
}

const SHORT = { "/": "Home", "/maintenance": "Requests", "/buildings": "Buildings", "/invoices": "Bills", "/electricity": "Power", "/announcements": "Notices" };

/** The four most used screens per role; everything else sits under More. */
function tabsFor(user, items) {
  const wanted = user.role.startsWith("tenant") ? ["/", "/invoices", "/electricity", "/maintenance", "/announcements"]
    : user.role === "technician" ? ["/", "/maintenance", "/announcements"]
      : ["/", "/buildings", "/invoices", "/maintenance"];
  return wanted.map((to) => items.find((n) => n.to === to)).filter(Boolean).slice(0, 4);
}

function Tab({ label, icon: Icon, active, onPress }) {
  const { colors } = useTheme();
  return (
    <Pressable accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }} onPress={onPress} style={{ flex: 1, alignItems: "center", gap: 2, paddingTop: 6, paddingBottom: 4 }}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 3, borderRadius: 999, backgroundColor: active ? soft(colors.primary) : "transparent" }}>
        <Icon size={18} color={active ? colors.primary : colors.mutedText} />
      </View>
      <T size={10} semi color={active ? colors.primary : colors.mutedText}>{label}</T>
    </Pressable>
  );
}

export default function Layout({ children }) {
  const { user, buildings, buildingId, setBuildingId, logout } = useApp();
  const { colors, dark, toggleDark } = useTheme();
  const insets = useSafeAreaInsets();
  const client = useQueryClient();
  const route = useRoute();
  const [more, setMore] = useState(false);
  const [account, setAccount] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const items = navFor(user);
  const unread = useData("/notifications", { refetchInterval: 30000 }).data?.unread || 0;
  const bottom = tabsFor(user, items);
  const rest = items.filter((n) => !bottom.includes(n));
  const oneCurrency = new Set(buildings.map((b) => b.currency)).size <= 1;
  const tenant = user.role.startsWith("tenant");
  const [, section, id] = route.path.split("/");
  const initials = user.name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  const active = `/${section}`;

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", goBack);
    return () => sub.remove();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await client.invalidateQueries();
    setRefreshing(false);
  };
  const go = (to) => { setMore(false); setAccount(false); navigate(to); };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Row gap={4} style={{ paddingTop: insets.top, paddingHorizontal: 10, backgroundColor: colors.card, borderBottomWidth: 1, borderBottomColor: colors.border, minHeight: insets.top + 48 }}>
        {!!id && <Button variant="ghost" size="icon" icon={ChevronLeft} label="Back" onPress={goBack} />}
        <View style={{ flex: 1, alignItems: "flex-start" }}>
          {tenant ? (
            <View>
              <T semi numberOfLines={1}>{user.tenant_name}</T>
              <T size={11} muted numberOfLines={1}>{buildings[0]?.name}</T>
            </View>
          ) : buildings.length > 0 && (
            <Choice bare label="Building" value={buildingId} onChange={(v) => setBuildingId(v || "all")}
              options={[...(oneCurrency ? [{ value: "all", label: "All buildings" }] : []), ...buildings.map((b) => ({ value: String(b.id), label: b.name }))]} />
          )}
        </View>
        <Button variant="ghost" size="icon" icon={dark ? Sun : Moon} label="Toggle dark mode" onPress={toggleDark} />
        <View>
          <Button variant="ghost" size="icon" icon={Bell} label={`Notifications, ${unread} unread`} onPress={() => navigate("/notifications")} />
          {unread > 0 && (
            <View pointerEvents="none" style={{ position: "absolute", top: 1, right: 0, minWidth: 15, borderRadius: 8, backgroundColor: colors.destructive, alignItems: "center", paddingHorizontal: 3 }}>
              <T size={9} bold color="#fff">{unread > 99 ? "99+" : unread}</T>
            </View>
          )}
        </View>
        <Button variant="outline" size="icon" title={initials} label="Account" onPress={() => setAccount(true)} />
      </Row>

      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView key={`${route.path}:${buildingId}`} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, paddingBottom: 28, gap: 12 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} colors={[colors.primary]} tintColor={colors.primary} />}>
          {children}
        </ScrollView>
      </KeyboardAvoidingView>

      <Row gap={0} style={{ backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border, paddingBottom: insets.bottom }}>
        {bottom.map(({ to, label, icon }) => (
          <Tab key={to} active={to === "/" ? route.path === "/" : active === to} icon={to === "/" ? Home : icon}
            label={tenant && to === "/maintenance" ? "Requests" : SHORT[to] || label} onPress={() => navigate(to)} />
        ))}
        <Tab label="More" icon={Grip} active={rest.some((n) => n.to === active)} onPress={() => setMore(true)} />
      </Row>

      <Sheet open={more} onClose={() => setMore(false)} title="More">
        <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 14 }}>
          {rest.map(({ to, label, icon: Icon }) => (
            <Pressable key={to} accessibilityRole="button" accessibilityLabel={label} onPress={() => go(to)} style={({ pressed }) => ({ width: "25%", alignItems: "center", gap: 5, opacity: pressed ? 0.6 : 1 })}>
              <View style={{ backgroundColor: colors.accent, borderRadius: 14, padding: 11 }}><Icon size={18} color={colors.accentText} /></View>
              <T size={10.5} style={{ textAlign: "center" }}>{label}</T>
            </Pressable>
          ))}
        </View>
      </Sheet>

      <Sheet open={account} onClose={() => setAccount(false)} title={user.name} description={ROLES[user.role]}>
        <Card style={{ gap: 4 }}>
          <Button variant="ghost" icon={User} title="Profile and password" onPress={() => go("/profile")} />
          <Button variant="ghost" icon={dark ? Sun : Moon} title={dark ? "Light mode" : "Dark mode"} onPress={toggleDark} />
          <Button variant="ghost" icon={LogOut} title="Sign out" color={colors.destructive} onPress={() => { setAccount(false); logout(); }} />
        </Card>
      </Sheet>
    </View>
  );
}
