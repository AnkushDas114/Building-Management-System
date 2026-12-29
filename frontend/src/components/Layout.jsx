import { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BarChart3, Bell, Building2, CalendarCheck, FileSignature, ChevronLeft, Grip, Home, LayoutDashboard, LogOut, Megaphone, Moon, Receipt, ScrollText, Settings, Sun, User, Users, UserSquare2, Wallet, Wrench, Zap, Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Choice } from "@/components/common";
import { useApp, useData } from "@/lib/app";
import { ROLES } from "@/lib/format";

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

// Sidebar groups, so a long menu reads at a glance.
const GROUPS = [["", ["/"]], ["Property", ["/buildings", "/tenants", "/leases"]], ["Money", ["/invoices", "/payments", "/electricity", "/expenses"]],
  ["Operations", ["/maintenance", "/preventive", "/announcements"]], ["Insights", ["/analytics"]], ["Admin", ["/users", "/settings", "/audit"]]];

function Nav({ items }) {
  return (
    <nav className="no-scrollbar flex-1 overflow-y-auto px-3 pb-4">
      {GROUPS.map(([group, paths]) => {
        const list = paths.map((p) => items.find((n) => n.to === p)).filter(Boolean);
        if (!list.length) return null;
        return (
          <div key={group} className="mt-3">
            {group && <div className="px-3 pb-1 text-[11px] font-semibold tracking-wider text-sidebar-muted/70 uppercase">{group}</div>}
            {list.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} end={to === "/"}
                className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-1.75 text-[13px] font-medium transition-colors ${isActive ? "bg-sidebar-active text-white" : "text-sidebar-muted hover:bg-white/5 hover:text-white"}`}>
                <Icon className="size-4" /> {label}
              </NavLink>
            ))}
          </div>
        );
      })}
    </nav>
  );
}

const Brand = () => (
  <div className="flex h-14 shrink-0 items-center gap-2.5 px-5 text-sm font-semibold whitespace-nowrap text-white">
    <img src="/icon.svg" alt="" className="size-7" /> Building Management
  </div>
);

const SHORT = { "/": "Home", "/maintenance": "Requests", "/buildings": "Buildings", "/invoices": "Bills", "/electricity": "Power", "/announcements": "Notices" };

/** The four most used screens per role; everything else sits under More. */
function tabsFor(user, items) {
  const wanted = user.role.startsWith("tenant") ? ["/", "/invoices", "/electricity", "/maintenance", "/announcements"]
    : user.role === "technician" ? ["/", "/maintenance", "/announcements"]
      : ["/", "/buildings", "/invoices", "/maintenance"];
  return wanted.map((to) => items.find((n) => n.to === to)).filter(Boolean).slice(0, 4);
}

export default function Layout() {
  const { user, buildings, buildingId, setBuildingId, logout, dark, toggleDark } = useApp();
  const [more, setMore] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const items = navFor(user);
  const unread = useData("/notifications", { refetchInterval: 30000 }).data?.unread || 0;
  const bottom = tabsFor(user, items);
  const rest = items.filter((n) => !bottom.includes(n));
  const oneCurrency = new Set(buildings.map((b) => b.currency)).size <= 1;
  const tenant = user.role.startsWith("tenant");
  const [, section, id] = location.pathname.split("/");
  const initials = user.name.split(" ").map((w) => w[0]).slice(0, 2).join("");
  const moreActive = rest.some((n) => n.to !== "/" && location.pathname.startsWith(n.to));

  return (
    <div className="min-h-dvh lg:pl-60 print:pl-0">
      <aside className="no-print fixed inset-y-0 left-0 hidden w-60 flex-col bg-sidebar lg:flex">
        <Brand />
        <Nav items={items} />
        <NavLink to="/profile" className="m-3 flex items-center gap-2.5 rounded-xl bg-white/5 p-2.5 text-white hover:bg-white/10">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{initials}</span>
          <span className="min-w-0 leading-tight">
            <span className="block truncate text-[13px] font-medium">{user.name}</span>
            <span className="block truncate text-[11px] text-sidebar-muted">{ROLES[user.role]}</span>
          </span>
        </NavLink>
      </aside>

      <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-1 border-b bg-card/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur max-sm:h-13 sm:gap-2 sm:px-6">
        {id && <Button variant="ghost" size="icon" className="-ml-1.5 lg:hidden" aria-label="Back" onClick={() => navigate(`/${section}`)}><ChevronLeft className="size-6" /></Button>}
        <div className="min-w-0 flex-1">
          {tenant ? (
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-semibold">{user.tenant_name}</div>
              <div className="truncate text-xs text-muted-foreground">{buildings[0]?.name}</div>
            </div>
          ) : buildings.length > 0 && (
            <Choice aria-label="Building" className="w-full max-w-60 bg-card max-sm:!h-9 max-sm:w-auto max-sm:border-0 max-sm:px-1 max-sm:font-semibold max-sm:shadow-none" value={buildingId} onChange={(v) => setBuildingId(v || "all")}
              options={[...(oneCurrency ? [{ value: "all", label: "All buildings" }] : []), ...buildings.map((b) => ({ value: String(b.id), label: b.name }))]} />
          )}
        </div>
        <Button variant="ghost" size="icon" className="max-lg:hidden" aria-label="Toggle dark mode" onClick={toggleDark}>{dark ? <Sun /> : <Moon />}</Button>
        <Button asChild variant="ghost" size="icon" className="relative rounded-full" aria-label={`Notifications, ${unread} unread`}>
          <NavLink to="/notifications">
            <Bell />
            {unread > 0 && <span className="absolute top-0.5 right-0.5 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
          </NavLink>
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" className="rounded-full font-semibold" aria-label="Account">{initials}</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel>
              {user.name}
              <div className="text-xs font-normal text-muted-foreground">{ROLES[user.role]}</div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><NavLink to="/profile"><User /> Profile and password</NavLink></DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleDark}>{dark ? <Sun /> : <Moon />} {dark ? "Light mode" : "Dark mode"}</DropdownMenuItem>
            <DropdownMenuItem onSelect={logout}><LogOut /> Sign out</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <main className="mx-auto max-w-7xl p-4 pb-36 sm:p-6 sm:pb-24 lg:pb-8">
        <Outlet key={`${location.pathname}:${buildingId}`} />
      </main>

      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Main">
        {bottom.map(({ to, label, icon }) => {
          const Icon = to === "/" ? Home : icon;
          return (
            <NavLink key={to} to={to} end={to === "/"} className="flex flex-1 flex-col items-center gap-1 pt-2 pb-1.5 text-[11px] font-medium">
              {({ isActive }) => (
                <>
                  <span className={`rounded-full px-4 py-1 transition-colors ${isActive ? "bg-primary/12 text-primary" : "text-muted-foreground"}`}><Icon className="size-5" /></span>
                  <span className={isActive ? "text-primary" : "text-muted-foreground"}>{tenant && to === "/maintenance" ? "Requests" : SHORT[to] || label}</span>
                </>
              )}
            </NavLink>
          );
        })}
        <button onClick={() => setMore(true)} className={`flex flex-1 flex-col items-center gap-1 pt-2 pb-1.5 text-[11px] font-medium ${moreActive ? "text-primary" : "text-muted-foreground"}`}>
          <span className={`rounded-full px-4 py-1 ${moreActive ? "bg-primary/12" : ""}`}><Grip className="size-5" /></span> More
        </button>
      </nav>

      <Sheet open={more} onOpenChange={setMore}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-3xl pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <SheetHeader><SheetTitle>More</SheetTitle><SheetDescription className="sr-only">All other screens</SheetDescription></SheetHeader>
          <div className="grid grid-cols-4 gap-y-4 px-3 pb-2">
            {rest.map(({ to, label, icon: Icon }) => (
              <NavLink key={to} to={to} onClick={() => setMore(false)} className="flex flex-col items-center gap-1.5 text-center text-[11px] leading-tight active:opacity-60">
                <span className="rounded-2xl bg-accent p-3 text-accent-foreground"><Icon className="size-5" /></span>
                {label}
              </NavLink>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
