import { useEffect, useState } from "react";
import { DeviceEventEmitter, useColorScheme, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { AppContext, ThemeContext, useData } from "@/lib/app";
import { reset, useRoute } from "@/lib/router";
import { dark as darkColors, light } from "@/lib/theme";
import Layout, { navFor } from "@/components/Layout";
import { ErrorBox, Loading } from "@/components/common";
import { Button } from "@/components/ui";
import { Forgot, Login } from "@/pages/Auth";
import Dashboard from "@/pages/Dashboard";
import { BuildingDetail, Buildings } from "@/pages/Buildings";
import { TenantDetail, Tenants, Users } from "@/pages/People";
import { LeaseDetail, Leases } from "@/pages/Leases";
import { InvoiceDetail, Invoices, Payments } from "@/pages/Billing";
import Electricity from "@/pages/Electricity";
import { Maintenance, Preventive, RequestDetail } from "@/pages/Maintenance";
import { Announcements, Audit, Expenses, Notifications, Profile, Settings } from "@/pages/Office";
import Analytics from "@/pages/Analytics";

// The same pages as the web app: [list, detail].
const PAGES = {
  "": [Dashboard], buildings: [Buildings, BuildingDetail], tenants: [Tenants, TenantDetail], leases: [Leases, LeaseDetail],
  invoices: [Invoices, InvoiceDetail], payments: [Payments], electricity: [Electricity], maintenance: [Maintenance, RequestDetail],
  preventive: [Preventive], expenses: [Expenses], analytics: [Analytics], announcements: [Announcements], notifications: [Notifications],
  users: [Users], settings: [Settings], audit: [Audit], profile: [Profile],
};
const OPEN = ["", "maintenance", "announcements", "notifications", "profile"];

const Centered = ({ children }) => <View style={{ flex: 1, justifyContent: "center", padding: 24, gap: 12 }}>{children}</View>;

function Screen({ user }) {
  const { path } = useRoute();
  const [, section, id] = path.split("/");
  // The server enforces permissions; this only avoids showing pages a role cannot use.
  const allowed = OPEN.includes(section) || navFor(user).some((n) => n.to === `/${section}`);
  const Page = (allowed && PAGES[section]?.[id ? 1 : 0]) || Dashboard;
  return <Page key={path} />;
}

function Signed({ user }) {
  const client = useQueryClient();
  const buildingsQuery = useData("/buildings");
  const buildings = buildingsQuery.data || [];
  const [chosen, setChosen] = useState("all");

  useEffect(() => {
    reset();
    AsyncStorage.getItem("building").then((v) => v && setChosen(v));
  }, []);

  const mixed = new Set(buildings.map((b) => b.currency)).size > 1;
  const valid = buildings.some((b) => String(b.id) === chosen);
  const buildingId = valid ? chosen : mixed ? String(buildings[0].id) : "all";
  const building = buildings.find((b) => String(b.id) === buildingId);

  const value = {
    user, buildings, buildingId, building,
    currency: building?.currency || (mixed ? null : buildings[0]?.currency),
    isAdmin: user.role === "super_admin",
    canManage: ["super_admin", "manager", "owner"].includes(user.role),
    canControl: ["super_admin", "owner"].includes(user.role), // building details, staff, electricity prices, reversing payments
    isTenant: user.role.startsWith("tenant"),
    setBuildingId: (id) => { setChosen(String(id)); AsyncStorage.setItem("building", String(id)); },
    logout: async () => {
      await api("/auth/logout", { method: "POST" }).catch(() => {});
      client.setQueryData(["me"], null);
      client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" }); // clear() would drop the watcher of "me"
    },
  };

  if (buildingsQuery.isPending) return <Centered><Loading /></Centered>;
  if (buildingsQuery.isError) return <Centered><ErrorBox error={buildingsQuery.error} /><Button title="Try again" onPress={() => buildingsQuery.refetch()} /></Centered>;

  return (
    <AppContext.Provider value={value}>
      <Layout><Screen user={user} /></Layout>
    </AppContext.Provider>
  );
}

function Root() {
  const client = useQueryClient();
  const [forgot, setForgot] = useState(false);
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api("/auth/me").catch((e) => { if (e.status === 401) return null; throw e; }),
  });

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener("signed-out", () => client.setQueryData(["me"], null));
    return () => sub.remove();
  }, [client]);

  if (me.isPending) return <Centered><Loading /></Centered>;
  if (me.isError) return <Centered><ErrorBox error={me.error} /><Button title="Try again" onPress={() => me.refetch()} /></Centered>;
  if (!me.data) return forgot ? <Forgot onBack={() => setForgot(false)} /> : <Login onForgot={() => setForgot(true)} />;
  return <Signed key={me.data.id} user={me.data} />;
}

export default function App() {
  const system = useColorScheme();
  const [mode, setMode] = useState(null);
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 15000 } } }));
  useEffect(() => { AsyncStorage.getItem("theme").then((v) => v && setMode(v)); }, []);
  const dark = (mode || system) === "dark";
  const theme = {
    dark,
    colors: dark ? darkColors : light,
    toggleDark: () => {
      const next = dark ? "light" : "dark";
      setMode(next);
      AsyncStorage.setItem("theme", next);
    },
  };
  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={theme}>
        <QueryClientProvider client={client}>
          <StatusBar style={dark ? "light" : "dark"} />
          <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
            <Root />
          </View>
        </QueryClientProvider>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}
