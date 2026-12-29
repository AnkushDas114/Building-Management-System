import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { serverUrl } from "./api";
import { toast } from "./toast";

/** Fetch a file with the signed-in session and hand it to the phone's "open / share" sheet. */
export async function download(path, name) {
  try {
    const res = await fetch(`${serverUrl()}/api${path}`, { credentials: "include", headers: { "X-Requested-With": "fetch" } });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "The file could not be downloaded.");
    const file = new File(Paths.cache, name.replace(/[^\w.\- ]+/g, "_"));
    file.create({ overwrite: true });
    file.write(new Uint8Array(await res.arrayBuffer()));
    await Sharing.shareAsync(file.uri);
  } catch (e) {
    toast.error(e.message);
  }
}
