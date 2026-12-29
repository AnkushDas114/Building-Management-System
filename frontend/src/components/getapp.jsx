import { useQuery } from "@tanstack/react-query";
import { Download, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "cn";

// Built and published by .github/workflows/android.yml
const REPO = "AnkushDas114/Building-Management-System";
const APK = `https://github.com/${REPO}/releases/latest/download/building-management.apk`;

/** Direct download of the newest Android app. Hidden while no app has been published. */
export function GetApp({ className }) {
  const apk = useQuery({
    queryKey: ["apk"], staleTime: Infinity, retry: false,
    queryFn: async () => {
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
      if (r.status === 404) return { found: false };
      if (!r.ok) return { found: true };   // GitHub limits these questions per hour; the download itself still works
      const file = (await r.json()).assets.find((x) => x.name === "building-management.apk");
      return { found: Boolean(file), mb: file && Math.round(file.size / 1048576) };
    },
  });
  if (!apk.data?.found) return null;
  return (
    <Card className={cn("gap-0 py-3", className)}>
      <CardContent className="flex flex-wrap items-center gap-3 px-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground"><Smartphone className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">Mobile app for Android</div>
          <div className="text-xs text-muted-foreground">APK{apk.data.mb > 0 && ` · ${apk.data.mb} MB`}</div>
        </div>
        <Button asChild size="sm"><a href={APK}><Download /> Download app</a></Button>
      </CardContent>
    </Card>
  );
}
