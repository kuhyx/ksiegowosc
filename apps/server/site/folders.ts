// "Dokumenty firmy" in the browser: the folders of main.ts firmFolders that the sample fills, served as files (no printing).
import { join } from "node:path";
import type { FileFolders } from "../src/files-route";

export function folders(share: string): FileFolders {
  const arch = join(share, "provider-archive");
  return {
    shown: {
      firma: { label: "Dokumenty firmy", dir: join(share, "documents") },
      faktury: { label: "Faktury sprzedaży", dir: arch, newest: "pdf", deep: true, only: [".pdf"] },
      koszty: { label: "Faktury kosztowe", dir: arch, newest: "costs", deep: true, only: [".pdf"] },
      ksef: { label: "E-faktury z KSeF (XML)", dir: arch, newest: "ksef", deep: true, only: [".xml"] },
      kpir: { label: "Księga (KPiR) z biura", dir: arch, newest: "kpir", only: [".pdf"] },
      zus: { label: "Kopie z biura i ZUS, UPO", dir: join(share, "provider-manual"), deep: true },
      bank: { label: "Bank: operacje i wyciągi", dir: join(share, "bank") },
      dra: { label: "DRA przygotowane tutaj (nie wysłane)", dir: join(share, "dra"), only: [".xml", ".pdf"] },
    },
  };
}
