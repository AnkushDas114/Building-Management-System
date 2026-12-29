import { useEffect, useState } from "react";
import { KeyboardAvoidingView, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import { Building2 } from "lucide-react-native";
import { Button, Card, Input, Row, T } from "@/components/ui";
import { Field } from "@/components/common";
import { useTheme } from "@/lib/app";
import { api, serverReady, serverUrl, setServerUrl } from "@/lib/api";

function Shell({ title, description, children }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20, paddingTop: insets.top + 20, gap: 18 }}>
        <Row style={{ justifyContent: "center" }}>
          <View style={{ backgroundColor: colors.primary, borderRadius: 10, padding: 8 }}><Building2 size={20} color={colors.onPrimary} /></View>
          <T size={16} bold>Building Management</T>
        </Row>
        <Card style={{ gap: 12, padding: 16 }}>
          <View>
            <T size={16} bold>{title}</T>
            <T size={11.5} muted>{description}</T>
          </View>
          {children}
        </Card>
        <T size={11} muted style={{ textAlign: "center" }}>Access is by invitation from your building's administrator.</T>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AuthForm({ fields, label, onSubmit, footer }) {
  const { colors } = useTheme();
  const [values, setValues] = useState({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async () => {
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
    <>
      {fields.map((f) => (
        <Field key={f.name} label={f.label}>
          <Input accessibilityLabel={f.label} value={values[f.name] || ""} secureTextEntry={f.type === "password"} keyboardType={f.type === "email" ? "email-address" : "default"}
            autoCapitalize="none" autoComplete={f.auto} onSubmitEditing={send} onChangeText={(v) => setValues({ ...values, [f.name]: v })} />
        </Field>
      ))}
      {!!error && <T size={12} color={colors.destructive} accessibilityRole="alert">{error}</T>}
      <Button title={label} busy={busy} onPress={send} />
      {footer}
    </>
  );
}

/** Where the backend runs. Only needed when it is not the default, e.g. on a real phone. */
function Server() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  useEffect(() => { serverReady.then(() => setValue(serverUrl())); }, []);
  if (!open) return <Button variant="ghost" size="sm" title="Server settings" onPress={() => setOpen(true)} />;
  return (
    <Field label="Server address" hint="The address you open the web app on, e.g. https://building.example.com">
      <Input accessibilityLabel="Server address" value={value} autoCapitalize="none" keyboardType="url" onChangeText={setValue} onEndEditing={() => setValue(setServerUrl(value))} />
    </Field>
  );
}

export function Login({ onForgot }) {
  const client = useQueryClient();
  return (
    <Shell title="Sign in" description="Use the email address your account was created with.">
      <AuthForm label="Sign in"
        fields={[{ name: "email", label: "Email", type: "email", auto: "email" }, { name: "password", label: "Password", type: "password", auto: "password" }]}
        onSubmit={async (values) => {
          const user = await api("/auth/login", { method: "POST", body: { ...values, email: (values.email || "").trim() } });
          client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" }); // clear() would drop the watcher of "me"
          client.setQueryData(["me"], user);
        }}
        footer={<><Button variant="ghost" title="Forgot your password?" onPress={onForgot} /><Server /></>} />
    </Shell>
  );
}

/** The emailed link opens the web app, where the new password is chosen. */
export function Forgot({ onBack }) {
  const [sent, setSent] = useState(false);
  const back = <Button variant="ghost" title="Back to sign in" onPress={onBack} />;
  return (
    <Shell title="Reset password" description={sent ? "If an account exists for that address, a reset link is on its way." : "We will email you a link that is valid for one hour."}>
      {sent ? back : (
        <AuthForm label="Send link" fields={[{ name: "email", label: "Email", type: "email", auto: "email" }]}
          onSubmit={async (values) => { await api("/auth/forgot", { method: "POST", body: values }); setSent(true); }}
          footer={back} />
      )}
    </Shell>
  );
}
