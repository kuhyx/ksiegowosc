import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import tls from "node:tls";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Line, gmailSend, mime, smtpSend, tlsLine } from "./smtp";

const ACC = { address: "jan@example.com", password: "app pass" };

/** A Line that answers from a script and keeps what was sent. */
function fake(replies: string[]): Line & { sent: string[]; ended: boolean } {
  const l = { sent: [] as string[], ended: false, send: (s: string) => void l.sent.push(s),
    reply: async () => replies.shift()!, end: () => { l.ended = true; } };
  return l;
}

test("mime: the text in UTF-8, the subject encoded when not ASCII, the PDF attached", () => {
  expect(mime({ from: "a@x", to: "b@y", subject: "Hi", text: "ok" }))
    .toBe("From: a@x\r\nTo: b@y\r\nSubject: Hi\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\nb2s=");
  const m = mime({ from: "a@x", to: "b@y", subject: "Spis źle", text: "x".repeat(100), attach: { name: "s.pdf", data: Buffer.from("%PDF") } }, "B");
  expect(m).toContain(`Subject: =?UTF-8?B?${Buffer.from("Spis źle").toString("base64")}?=\r\n`);
  expect(m).toContain('Content-Type: multipart/mixed; boundary="B"\r\n\r\n--B\r\nContent-Type: text/plain');
  expect(m.split("\r\n").every((l) => l.length <= 76 || l.startsWith("Subject"))).toBe(true);
  expect(m).toEndWith('--B\r\nContent-Type: application/pdf; name="s.pdf"\r\nContent-Disposition: attachment; filename="s.pdf"\r\n'
    + "Content-Transfer-Encoding: base64\r\n\r\nJVBERg==\r\n--B--");
});

test("smtpSend: the whole talk; a refusal stops it with the server's words; the line is closed either way", async () => {
  const ok = fake(["220 hi\r\n", "250-a\r\n250 b\r\n", "235 ok\r\n", "250 ok\r\n", "250 ok\r\n", "354 go\r\n", "250 queued\r\n", "221 bye\r\n"]);
  await smtpSend(ok, ACC, { to: "k@example.com", subject: "S", text: ".dot" });
  expect(ok.sent.slice(0, 5)).toEqual(["EHLO ksiegowosc\r\n", `AUTH PLAIN ${Buffer.from("\0jan@example.com\0app pass").toString("base64")}\r\n`,
    "MAIL FROM:<jan@example.com>\r\n", "RCPT TO:<k@example.com>\r\n", "DATA\r\n"]);
  expect(ok.sent[5]).toEndWith("\r\n.\r\n");
  expect([ok.sent[6], ok.ended]).toEqual(["QUIT\r\n", true]);
  const no = fake(["220 hi\r\n", "250 ok\r\n", "535-5.7.8 a\r\n535 5.7.8 Username and Password not accepted\r\n"]);
  expect(smtpSend(no, ACC, { to: "k@x", subject: "S", text: "t" })).rejects.toThrow("Gmail nie przyjął (logowanie): 535 5.7.8 Username and Password not accepted");
  await Bun.sleep(1);
  expect(no.ended).toBe(true);
  expect(smtpSend(fake(["421 busy\r\n"]), ACC, { to: "k@x", subject: "S", text: "t" })).rejects.toThrow("(połączenie): 421 busy");
});

test("gmailSend over TLS to a local server: the account from its file; a dropped line answers 599; no server rejects", async () => {
  const dir = mkdtempSync(join(tmpdir(), "smtp-"));
  Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=localhost", "-days", "1",
    "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem")]);
  const got: string[] = [];
  let drop = false;
  const srv = tls.createServer({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, (s) => {
    s.setEncoding("utf8");
    s.write("220 fake\r\n");
    s.on("data", (d: string) => {
      got.push(d);
      if (drop) return void s.destroy();
      s.write(d.startsWith("AUTH") ? "235 ok\r\n" : d.startsWith("DATA") ? "354 go\r\n" : d.startsWith("QUIT") ? "221 bye\r\n" : "250 ok\r\n");
    });
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  writeFileSync(join(dir, "account.json"), JSON.stringify(ACC));
  await gmailSend({ to: "k@example.com", subject: "S", text: "t" }, join(dir, "account.json"), "localhost", port, { rejectUnauthorized: false });
  expect(got[0]).toBe("EHLO ksiegowosc\r\n");
  expect(got.at(-1)).toBe("QUIT\r\n");
  drop = true;
  const l = await tlsLine("localhost", port, { rejectUnauthorized: false });
  await l.reply();
  l.send("EHLO x\r\n");
  expect(await l.reply()).toStartWith("599 ");
  l.end();
  // A server that says nothing: the line gives up after its time (1 s: on a slow machine the handshake alone can take over 50 ms).
  const mute = tls.createServer({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, () => {});
  await new Promise<void>((r) => mute.listen(0, "127.0.0.1", r));
  const quiet = await tlsLine("localhost", (mute.address() as { port: number }).port, { rejectUnauthorized: false }, 1000);
  expect(await quiet.reply()).toStartWith("599 ");
  mute.close();
  srv.close();
  expect(tlsLine("localhost", 1, { rejectUnauthorized: false })).rejects.toThrow();
});
