import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GetApp } from "@/components/getapp";
import { api } from "@/lib/api";

function Shell({ title, description, children, below }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-white lg:flex">
        <div className="flex items-center gap-2.5 font-semibold"><img src="/icon.svg" alt="" className="size-9" /> Building Management</div>
        <div className="max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">Your buildings, tenants and bills in one place.</h2>
          <ul className="mt-6 space-y-3 text-sm text-sidebar-muted">
            {["Rent and electricity invoices", "Maintenance requests and scheduled work", "Payments, dues and reports"].map((t) => (
              <li key={t} className="flex items-center gap-3"><Check className="size-4 text-white" /> {t}</li>
            ))}
          </ul>
        </div>
        <div className="text-xs text-sidebar-muted">Access is by invitation from your building's administrator.</div>
      </div>
      <div className="flex items-center justify-center p-4">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold lg:hidden">
            <img src="/icon.svg" alt="" className="size-9" /> Building Management
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent>{children}</CardContent>
          </Card>
          {below}
        </div>
      </div>
    </div>
  );
}

function AuthForm({ fields, submit, label, onSubmit, footer }) {
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(values);
    } catch (err) {
      setError(Object.values(err.fields || {})[0] || err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={send} className="space-y-4">
      {fields.map((f) => (
        <div key={f.name} className="space-y-1.5">
          <Label htmlFor={f.name}>{f.label}</Label>
          <Input id={f.name} type={f.type} autoComplete={f.auto} required value={values[f.name] || ""} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
        </div>
      ))}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}{label || submit}</Button>
      {footer}
    </form>
  );
}

const linkClass = "block text-center text-sm text-muted-foreground hover:text-foreground";

export function Login() {
  const client = useQueryClient();
  const navigate = useNavigate();
  return (
    <Shell title="Sign in" description="Use the email address your account was created with." below={<GetApp className="mt-4" />}>
      <AuthForm
        label="Sign in"
        fields={[{ name: "email", label: "Email", type: "email", auto: "username" }, { name: "password", label: "Password", type: "password", auto: "current-password" }]}
        onSubmit={async (values) => {
          const user = await api("/auth/login", { method: "POST", body: values });
          client.clear();
          client.setQueryData(["me"], user);
          navigate("/");
        }}
        footer={<Link to="/forgot" className={linkClass}>Forgot your password?</Link>}
      />
    </Shell>
  );
}

export function Forgot() {
  const [sent, setSent] = useState(false);
  return (
    <Shell title="Reset password" description={sent ? "If an account exists for that address, a reset link is on its way." : "We will email you a link that is valid for one hour."}>
      {sent ? <Link to="/login" className={linkClass}>Back to sign in</Link> : (
        <AuthForm label="Send link" fields={[{ name: "email", label: "Email", type: "email", auto: "username" }]}
          onSubmit={async (values) => { await api("/auth/forgot", { method: "POST", body: values }); setSent(true); }}
          footer={<Link to="/login" className={linkClass}>Back to sign in</Link>} />
      )}
    </Shell>
  );
}

export function SetPassword() {
  const [token] = useState(() => new URLSearchParams(window.location.search).get("token") || "");
  const [done, setDone] = useState(false);
  return (
    <Shell title="Choose your password" description={done ? "Your password is set. You can sign in now." : "At least 10 characters."}>
      {done ? <Button className="w-full" onClick={() => window.location.assign("/login")}>Go to sign in</Button> : (
        <AuthForm label="Set password" fields={[{ name: "password", label: "New password", type: "password", auto: "new-password" }, { name: "repeat", label: "Repeat password", type: "password", auto: "new-password" }]}
          onSubmit={async ({ password, repeat }) => {
            if (password !== repeat) throw new Error("The passwords do not match.");
            await api("/auth/set-password", { method: "POST", body: { token, password } });
            await api("/auth/logout", { method: "POST" });
            setDone(true);
          }} />
      )}
    </Shell>
  );
}
