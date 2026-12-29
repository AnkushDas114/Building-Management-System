import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { AppContext, useData } from "@/lib/app";
import Layout, { navFor } from "@/components/Layout";
import { ErrorBox, Loading } from "@/components/common";
import { Forgot, Login, SetPassword } from "@/pages/Auth";
import Dashboard from "@/pages/Dashboard";
import { BuildingDetail, Buildings } from "@/pages/Buildings";
import { TenantDetail, Tenants, Users } from "@/pages/People";
import { LeaseDetail, Leases } from "@/pages/Leases";
import { InvoiceDetail, Invoices, Payments } from "@/pages/Billing";
import Electricity from "@/pages/Electricity";
import { Maintenance, Preventive, RequestDetail } from "@/pages/Maintenance";
import { Announcements, Audit, Expenses, Notifications, Profile, Settings } from "@/pages/Office";
import Analytics from "@/pages/Analytics";

function Signed({ user }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const buildingsQuery = useData("/buildings");
  const buildings = buildingsQuery.data || [];
  const [chosen, setChosen] = useState(() => localStorage.getItem("building") || "all");
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));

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
    setBuildingId: (id) => { setChosen(id); localStorage.setItem("building", id); },
    dark,
    toggleDark: () => {
      document.documentElement.classList.toggle("dark", !dark);
      localStorage.setItem("theme", dark ? "light" : "dark");
      setDark(!dark);
    },
    logout: async () => {
      await api("/auth/logout", { method: "POST" });
      client.clear();
      client.setQueryData(["me"], null);
      navigate("/login");
    },
  };

  if (buildingsQuery.isPending) return <div className="p-6"><Loading /></div>;
  if (buildingsQuery.isError) return <div className="p-6"><ErrorBox error={buildingsQuery.error} /></div>;

  // The server enforces permissions; this only avoids showing pages a role cannot use.
  const allowed = new Set(navFor(user).map((n) => n.to));
  const guard = (base, element) => (allowed.has(base) ? element : <Navigate to="/" replace />);

  return (
    <AppContext.Provider value={value}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="buildings" element={guard("/buildings", <Buildings />)} />
          <Route path="buildings/:id" element={guard("/buildings", <BuildingDetail />)} />
          <Route path="tenants" element={guard("/tenants", <Tenants />)} />
          <Route path="tenants/:id" element={guard("/tenants", <TenantDetail />)} />
          <Route path="leases" element={guard("/leases", <Leases />)} />
          <Route path="leases/:id" element={guard("/leases", <LeaseDetail />)} />
          <Route path="invoices" element={guard("/invoices", <Invoices />)} />
          <Route path="invoices/:id" element={guard("/invoices", <InvoiceDetail />)} />
          <Route path="payments" element={guard("/payments", <Payments />)} />
          <Route path="electricity" element={guard("/electricity", <Electricity />)} />
          <Route path="maintenance" element={<Maintenance />} />
          <Route path="maintenance/:id" element={<RequestDetail />} />
          <Route path="preventive" element={guard("/preventive", <Preventive />)} />
          <Route path="expenses" element={guard("/expenses", <Expenses />)} />
          <Route path="analytics" element={guard("/analytics", <Analytics />)} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="users" element={guard("/users", <Users />)} />
          <Route path="settings" element={guard("/settings", <Settings />)} />
          <Route path="audit" element={guard("/audit", <Audit />)} />
          <Route path="profile" element={<Profile />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </AppContext.Provider>
  );
}

export default function App() {
  const location = useLocation();
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api("/auth/me").catch((e) => { if (e.status === 401) return null; throw e; }),
  });

  useEffect(() => {
    const out = () => client.setQueryData(["me"], null);
    window.addEventListener("signed-out", out);
    return () => window.removeEventListener("signed-out", out);
  }, [client]);

  if (location.pathname === "/invite") return <SetPassword />;
  if (me.isPending) return <div className="p-6"><Loading /></div>;
  if (me.isError) return <div className="p-6"><ErrorBox error={me.error} /></div>;
  if (!me.data) return location.pathname === "/forgot" ? <Forgot /> : <Login />;
  if (location.pathname === "/login" || location.pathname === "/forgot") return <Navigate to="/" replace />;
  return <Signed key={me.data.id} user={me.data} />;
}
