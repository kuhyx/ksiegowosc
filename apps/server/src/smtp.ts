// Sending a mail from your own Gmail: smtp.gmail.com:465 (TLS) with the Google app password that gmail_mcp.py
// already keeps for reading (~/.config/gmail-mcp/account.json: {address, password}). Used for the signed spis z
// natury going to the accountant (remanent-send.ts) with no tap in a mail app. Plain text plus one PDF.
import { readFileSync } from "node:fs";
import tls from "node:tls";

export interface Mail { to: string; subject: string; text: string; attach?: { name: string; data: Buffer } }
export interface Account { address: string; password: string }
/** One SMTP connection: send a command, wait for its whole reply (the last line "NNN text"). */
export interface Line { send(s: string): void; reply(): Promise<string>; end(): void }

const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const wrap = (s: string) => s.replace(/.{1,76}/g, "$&\r\n").trimEnd();
const word = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;

/** The mail as MIME: the text in UTF-8, the attachment (if any) after it. */
export function mime(m: Mail & { from: string }, boundary = "=_ksiegowosc_spis"): string {
  const head = [`From: ${m.from}`, `To: ${m.to}`, `Subject: ${word(m.subject)}`, "MIME-Version: 1.0"];
  const text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", wrap(b64(m.text))];
  if (!m.attach) return [...head, ...text].join("\r\n");
  const n = m.attach.name;
  return [...head, `Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, ...text, `--${boundary}`,
    `Content-Type: application/pdf; name="${n}"`, `Content-Disposition: attachment; filename="${n}"`,
    "Content-Transfer-Encoding: base64", "", wrap(b64(m.attach.data)), `--${boundary}--`].join("\r\n");
}

/** The SMTP talk itself; throws with the server's words at the first refusal. Always closes the line. */
export async function smtpSend(line: Line, acc: Account, m: Mail): Promise<void> {
  const step = async (cmd: string | null, ok: string, name = cmd) => {
    if (cmd !== null) line.send(`${cmd}\r\n`);
    const r = await line.reply();
    if (!r.startsWith(ok)) throw new Error(`Gmail nie przyjął (${name ?? "połączenie"}): ${r.trim().split("\r\n").at(-1)}`);
  };
  try {
    await step(null, "220");
    await step("EHLO ksiegowosc", "250");
    await step(`AUTH PLAIN ${b64(`\0${acc.address}\0${acc.password}`)}`, "235", "logowanie");
    await step(`MAIL FROM:<${acc.address}>`, "250");
    await step(`RCPT TO:<${m.to}>`, "250");
    await step("DATA", "354");
    await step(`${mime({ ...m, from: acc.address }).replace(/^\./gm, "..")}\r\n.`, "250", "treść");
    await step("QUIT", "221");
  } finally {
    line.end();
  }
}

/** A TLS connection as a Line. A dropped or silent (30 s) connection answers "599 …", so the talk stops there. */
export function tlsLine(host: string, port: number, opts: tls.ConnectionOptions = {}, ms = 30_000): Promise<Line> {
  return new Promise((resolve, reject) => {
    let buf = "", wait: ((s: string) => void) | null = null, open = false;
    const flush = () => {
      if (!wait || !/(^|\r\n)\d{3} [^\r\n]*\r\n$/.test(buf)) return;
      const w = wait, r = buf;
      wait = null; buf = ""; w(r);
    };
    const fail = (why: string) => { buf = `599 ${why}\r\n`; flush(); };
    const sock = tls.connect({ host, port, servername: host, ...opts }, () => {
      open = true;
      resolve({ send: (s) => void sock.write(s), reply: () => new Promise((r) => { wait = r; flush(); }), end: () => void sock.end() });
    });
    sock.setEncoding("utf8");
    sock.setTimeout(ms, () => sock.destroy(new Error("brak odpowiedzi")));
    sock.on("data", (d: string) => { buf += d; flush(); });
    sock.on("error", (e) => open ? fail(e.message) : reject(e));
    sock.on("close", () => fail("połączenie zamknięte"));
  });
}

/** Sends `m` from the Gmail in `accountFile`. */
export async function gmailSend(m: Mail, accountFile: string, host = "smtp.gmail.com", port = 465, opts: tls.ConnectionOptions = {}): Promise<void> {
  const acc = JSON.parse(readFileSync(accountFile, "utf8")) as Account;
  await smtpSend(await tlsLine(host, port, opts), acc, m);
}
