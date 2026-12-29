import { View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { Download, FileText, Trash2, Upload } from "lucide-react-native";
import { Button, Card, CardTitle, Row, T } from "@/components/ui";
import { Confirm, Empty, Query } from "@/components/common";
import { useAction, useApp, useData, useTheme } from "@/lib/app";
import { download } from "@/lib/download";
import { date, number } from "@/lib/format";

/** link: { lease_id } | { tenant_id } | { request_id } */
export function Documents({ link, title = "Documents", canUpload }) {
  const { canControl } = useApp();
  const { colors } = useTheme();
  const [[key, id]] = Object.entries(link);
  const query = useData(`/documents?${key}=${id}`);
  const upload = useAction("File uploaded");
  const pick = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
    if (result.canceled) return;
    const body = new FormData();
    body.append("file", new File(result.assets[0].uri));
    body.append(key, String(id));
    upload.mutate({ path: "/documents", body });
  };

  return (
    <Card>
      <CardTitle action={canUpload && <Button size="sm" variant="outline" icon={Upload} title="Upload" busy={upload.isPending} onPress={pick} />}>{title}</CardTitle>
      <Query query={query}>
        {(rows) => !rows.length ? <Empty text="No files. PDF, JPG, PNG or WebP up to 10 MB." /> : rows.map((d) => (
          <Row key={d.id} style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 }}>
            <FileText size={15} color={colors.mutedText} />
            <View style={{ flex: 1 }}>
              <T size={12} semi numberOfLines={1}>{d.name}</T>
              <T size={11} muted>{number(d.size / 1024, 0)} KB · {date(d.created_at)} · {d.uploaded_by_name}</T>
            </View>
            <Button size="icon" variant="ghost" icon={Download} label={`Download ${d.name}`} onPress={() => download(`/documents/${d.id}/download`, d.name)} />
            {canControl && <Confirm title="Delete this file?" description={`${d.name} will be removed permanently.`} confirmLabel="Delete" method="DELETE" path={`/documents/${d.id}`}
              trigger={<Button size="icon" variant="ghost" icon={Trash2} label={`Delete ${d.name}`} />} />}
          </Row>
        ))}
      </Query>
    </Card>
  );
}
