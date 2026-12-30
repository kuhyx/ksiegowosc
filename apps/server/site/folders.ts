// "Dokumenty firmy" in the browser: the folders of main.ts firmFolders that the sample fills, served as files (no printing).
import { join } from "node:path";
import type { FileFolders } from "../src/files-route";

export function folders(share: string): FileFolders {
  const arch = join(share, "provider-archive");
  return {
    shown: {
      firma: { label: "Firma", dir: join(share, "documents") },
      faktury: { label: "Sprzedaż", dir: arch, newest: "pdf", deep: true, only: [".pdf"] },
      koszty: { label: "Koszty", dir: arch, newest: "costs", deep: true, only: [".pdf"] },
      ksef: { label: "KSeF", dir: arch, newest: "ksef", deep: true, only: [".xml"] },
      kpir: { label: "KPiR", dir: arch, newest: "kpir", only: [".pdf"] },
      zus: { label: "Kopie", dir: join(share, "provider-manual"), deep: true },
      bank: { label: "Bank", dir: join(share, "bank") },
      dra: { label: "DRA", dir: join(share, "dra"), only: [".xml", ".pdf"] },
    },
  };
}
