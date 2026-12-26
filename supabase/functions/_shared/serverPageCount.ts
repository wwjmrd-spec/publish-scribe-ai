// Counts the pages of a stored manuscript on the server. Used where the count
// decides money, because the other page-count columns are author-writable.
import JSZip from "npm:jszip@3.10.1";
import { resolveDocxPageCount } from "./docxPageCount.ts";

export async function countServerPages(sb: any, documentUrl: string | null | undefined): Promise<number | null> {
  if (!documentUrl || !/\.docx$/i.test(documentUrl)) return null;
  try {
    const { data, error } = await sb.storage.from("documents").download(documentUrl);
    if (error || !data) return null;
    const zip = await JSZip.loadAsync(await data.arrayBuffer());
    const appXml = await zip.file("docProps/app.xml")?.async("string");
    const docXml = await zip.file("word/document.xml")?.async("string");
    return resolveDocxPageCount(appXml, docXml).pageCount;
  } catch (e) {
    console.error("server page count failed", (e as Error)?.message);
    return null;
  }
}
