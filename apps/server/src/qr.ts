// The bank QR code (ZBP "standard 2D") of a ZUS transfer, as rows of modules for the app to draw on the PC's
// screen, where the phone's bank app can scan it. Tax transfers get none: the code has no field for the form
// symbol and the period, which the mikrorachunek needs (tools/provider-export month.ts transferQr).
import type { Transfer } from "@ksiegowosc/domain";
import { transferQr } from "@ksiegowosc/provider-export/month";

/** Runs qrencode; null when it is missing or fails. */
export type Encode = (text: string) => string | null;

/** `qrencode -t ASCII -m 0`: two characters a module, "##" dark. */
export const qrencode: Encode = (text) => {
  if (!Bun.which("qrencode")) return null;
  const p = Bun.spawnSync(["qrencode", "-t", "ASCII", "-m", "0", text]);
  return p.exitCode === 0 ? p.stdout.toString() : null;
};

/** The code as rows of "1" (dark) and "0", or null when the transfer gets no code. */
export function qrRows(t: Transfer, encode: Encode = qrencode): string[] | null {
  const text = transferQr(t);
  const out = text === undefined ? null : encode(text);
  if (!out) return null;
  return out.split("\n").filter((l) => l).map((l) => l.replace(/##/g, "1").replace(/ {2}/g, "0"));
}

/** The transfer with its code ("qr": null when none). */
export const withQr = <T extends Transfer>(t: T, encode: Encode = qrencode) => ({ ...t, qr: qrRows(t, encode) });
