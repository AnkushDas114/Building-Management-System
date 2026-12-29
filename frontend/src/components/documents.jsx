import { useRef } from "react";
import { Download, FileText, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Confirm, Empty, Query } from "@/components/common";
import { API_URL } from "@/lib/api";
import { useAction, useApp, useData } from "@/lib/app";
import { date, number } from "@/lib/format";

/** link: { lease_id } | { tenant_id } | { request_id } */
export function Documents({ link, title = "Documents", canUpload }) {
  const { canControl } = useApp();
  const [[key, id]] = Object.entries(link);
  const query = useData(`/documents?${key}=${id}`);
  const upload = useAction("File uploaded");
  const input = useRef(null);
  const pick = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    body.append(key, id);
    upload.mutate({ path: "/documents", body });
    e.target.value = "";
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">{title}</CardTitle>
        {canUpload && (
          <>
            <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="hidden" onChange={pick} />
            <Button size="sm" variant="outline" disabled={upload.isPending} onClick={() => input.current.click()}><Upload /> Upload</Button>
          </>
        )}
      </CardHeader>
      <CardContent>
        <Query query={query}>
          {(rows) => !rows.length ? <Empty text="No files. PDF, JPG, PNG or WebP up to 10 MB." /> : (
            <ul className="divide-y">
              {rows.map((d) => (
                <li key={d.id} className="flex items-center gap-3 py-2">
                  <FileText className="size-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{d.name}</div>
                    <div className="text-xs text-muted-foreground">{number(d.size / 1024, 0)} KB · {date(d.created_at)} · {d.uploaded_by_name}</div>
                  </div>
                  <Button asChild size="icon" variant="ghost" aria-label={`Download ${d.name}`}><a href={`${API_URL}/api/documents/${d.id}/download`}><Download /></a></Button>
                  {canControl && <Confirm title="Delete this file?" description={`${d.name} will be removed permanently.`} confirmLabel="Delete" method="DELETE" path={`/documents/${d.id}`}
                    trigger={<Button size="icon" variant="ghost" aria-label={`Delete ${d.name}`}><Trash2 /></Button>} />}
                </li>
              ))}
            </ul>
          )}
        </Query>
      </CardContent>
    </Card>
  );
}
