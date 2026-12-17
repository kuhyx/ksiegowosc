// The gate client talks to the MF test hosts only; the flow runs against a fake fetch.
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { generateKeyPairSync } from "node:crypto";
import { GateError, TEST_GATE, TestGate, assertTestHost, checkUpo, isFinal, sendPacked, waitForStatus } from "./jpk-gate";
import { packJpk } from "./jpk-pack";

// The live hosts are derived, so that no file in the repo spells them out.
const LIVE = TEST_GATE.replace("test-", "");
const liveBlob = (path: string) => BLOB.replace("tst.", ".").replace(/\/ref.*/, path);
const STATUS_ONLY = `"${LIVE}Status/"`;
const BLOB = "https://taxdocumentstorage02tst.blob.core.windows.net/ref/blob?sv=2015&sig=x";

describe("host guard", () => {
  test("lets the test gate and its test storage through", () => {
    expect(assertTestHost(TEST_GATE + "InitUploadSigned").hostname).toBe("test-e-dokumenty.mf.gov.pl");
    expect(() => assertTestHost(BLOB)).not.toThrow();
  });

  test("refuses the live gate, live storage, http, other ports and look-alikes", () => {
    for (const u of [LIVE + "InitUploadSigned", liveBlob("/a/b"),
      "http://test-e-dokumenty.mf.gov.pl/api/Storage/Status/x", "https://test-e-dokumenty.mf.gov.pl:8443/api",
      "https://test-e-dokumenty.mf.gov.pl.evil.example/api", "https://evil.example/?test-e-dokumenty.mf.gov.pl"])
      expect(() => assertTestHost(u)).toThrow(/refused/);
    expect(() => new TestGate(fetch, LIVE)).toThrow(/refused/);
  });

  test("no source file holds the live gate's host (read-only always)", () => {
    const root = join(import.meta.dir, "../../..");
    // The XML namespace "http://e-dokumenty.mf.gov.pl" (no path) is a name, not a link, so it may stay.
    const live = /(?<![\w-])e-dokumenty\.mf\.gov\.pl\/|taxdocumentstorage\d\d\.blob/;
    const dirs = ["packages", "tools"].flatMap((top) => readdirSync(join(root, top)).map((d) => `${top}/${d}/src`)).concat("apps/server/src");
    for (const dir of dirs) {
      let files: string[] = [];
      try { files = readdirSync(join(root, dir)); } catch { continue; }
      for (const f of files.filter((f) => f.endsWith(".ts"))) {
        let text = readFileSync(join(root, dir, f), "utf8");
        // One read-only exception: the JPK state check (Klient JPK_WEB's own GET) may name the Status path, nothing else.
        if (`${dir}/${f}` === "apps/server/src/official-route.ts") text = text.replace(STATUS_ONLY, "");
        expect(`${dir}/${f}: ${live.test(text)}`).toBe(`${dir}/${f}: false`);
      }
    }
  });

  test("the one file that reads the live gate only GETs its Status path, and never uploads", () => {
    const text = readFileSync(join(import.meta.dir, "../../../apps/server/src/official-route.ts"), "utf8");
    expect(text.split(STATUS_ONLY).length).toBe(2);
    expect(/POST|Upload|InitUpload|FinishUpload|body:/i.test(text)).toBe(false);
  });

});

describe("send flow", () => {
  const pub = generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "pem" }).toString();
  const p = packJpk({ xml: "<a/>", fileName: "jpk01.xml", systemCode: "JPK_V7M (3)", schemaVersion: "1-0E", gateKeyPem: pub });
  const REF = "d4fd41850323d2f6000000b013016327";

  function fakeFetch(blobUrl = BLOB, md5 = p.part.md5) {
    const calls: { url: string; init?: RequestInit }[] = [];
    const f = async (url: string, init?: RequestInit) => {
      calls.push({ url, init });
      if (url.endsWith("InitUploadSigned")) return Response.json({ ReferenceNumber: ` ${REF}`, TimeoutInSec: 900,
        RequestToUploadFileList: [{ BlobName: "b1", FileName: p.part.fileName, Url: blobUrl, Method: "PUT",
          HeaderList: [{ Key: "Content-MD5", Value: md5 }, { Key: "x-ms-blob-type", Value: "BlockBlob" }] }] });
      if (init?.method === "PUT") return new Response(null, { status: 201 });
      if (url.endsWith("FinishUpload")) return new Response(null, { status: 200 });
      if (url.includes("/Status/")) return Response.json({ Code: "200", Description: "UPO", Upo: "<UPO/>" });
      return new Response("?", { status: 404 });
    };
    return { calls, f };
  }

  test("posts the metadata, puts the part with the given headers, finishes with the blob names", async () => {
    const { calls, f } = fakeFetch();
    const gate = new TestGate(f);
    expect(await sendPacked(gate, p)).toBe(REF);
    expect(calls.map((c) => c.init?.method)).toEqual(["POST", "PUT", "POST"]);
    expect(calls[0]!.init!.body).toBe(p.initUpload);
    expect((calls[1]!.init!.headers as Record<string, string>)["x-ms-blob-type"]).toBe("BlockBlob");
    expect(Buffer.from(calls[1]!.init!.body as Uint8Array)).toEqual(Buffer.from(p.part.bytes));
    expect(JSON.parse(calls[2]!.init!.body as string)).toEqual({ ReferenceNumber: REF, AzureBlobNameList: ["b1"] });
    const s = await gate.status(REF);
    expect(s.Code).toBe(200);
    expect(isFinal(s.Code)).toBe(true);
  });

  test("stops if the gate hands out a live storage link or a wrong MD5", async () => {
    const live = fakeFetch(liveBlob("/r/b"));
    await expect(sendPacked(new TestGate(live.f), p)).rejects.toThrow(/refused/);
    expect(live.calls.some((c) => c.init?.method === "PUT")).toBe(false);
    await expect(sendPacked(new TestGate(fakeFetch(BLOB, "AAAA").f), p)).rejects.toThrow(/MD5/);
  });

  test("stops if the gate asks for other files, a non-PUT upload, or answers with an error", async () => {
    const two = async () => Response.json({ ReferenceNumber: REF, TimeoutInSec: 900, RequestToUploadFileList: [
      { BlobName: "b1", FileName: "x.zip.aes", Url: BLOB, Method: "PUT", HeaderList: [] },
      { BlobName: "b2", FileName: "y.zip.aes", Url: BLOB, Method: "PUT", HeaderList: [] }] });
    await expect(sendPacked(new TestGate(two), p)).rejects.toThrow(/asked for x.zip.aes, y.zip.aes, we have/);
    const gate = new TestGate(fakeFetch().f);
    await expect(gate.putBlob({ BlobName: "b", FileName: "f", Url: BLOB, Method: "POST", HeaderList: [] }, new Uint8Array()))
      .rejects.toThrow(/unexpected upload method POST/);
    await expect(gate.status("not-a-ref")).rejects.toThrow(/bad reference number/);
    const err = await new TestGate(async () => new Response("busy", { status: 503 })).finish(REF, ["b1"]).catch((e) => e);
    expect(err).toBeInstanceOf(GateError);
    expect([err.step, err.http, err.body, err.message]).toEqual(["FinishUpload", 503, "busy", "FinishUpload: HTTP 503 busy"]);
  });

  test("a send with no MD5 header still goes through, and logs each step", async () => {
    const plain = async (url: string, init?: RequestInit) => url.endsWith("InitUploadSigned")
      ? Response.json({ ReferenceNumber: REF, TimeoutInSec: 9, RequestToUploadFileList: [
        { BlobName: "b1", FileName: p.part.fileName, Url: BLOB, Method: "put", HeaderList: [] }] })
      : new Response(null, { status: init?.method === "PUT" ? 201 : 200 });
    const log: string[] = [];
    expect(await sendPacked(new TestGate(plain), p, (m) => log.push(m))).toBe(REF);
    expect(log).toEqual([`session ${REF} (9 s)`, `uploaded ${p.part.fileName} (${p.part.bytes.length} B)`, "finished"]);
  });

  test("waitForStatus polls until a final code, or gives up after the tries", async () => {
    const codes = [300, 120, 200];
    let n = 0;
    const f = async () => Response.json({ Code: String(codes[Math.min(n++, 2)]), Description: "d" });
    const log: string[] = [];
    n = 1;
    expect((await waitForStatus(new TestGate(f), REF, { everyMs: 0, log: (m) => log.push(m) })).Code).toBe(200);
    expect(log).toEqual(["status 120: d", "status 200: d"]);
    n = 1;
    expect((await waitForStatus(new TestGate(f), REF, { tries: 1, everyMs: 0 })).Code).toBe(120);
    n = 0;
    expect((await waitForStatus(new TestGate(f), REF)).Code).toBe(300);
  });

  test("status codes: 1xx, 120 and 301-303 still run; 200 and faults end", () => {
    expect([100, 101, 120, 301, 302, 303].map(isFinal)).toEqual([false, false, false, false, false, false]);
    expect([200, 300, 401, 419, 433].map(isFinal)).toEqual([true, true, true, true, true]);
  });
});

describe("UPO", () => {
  // The Potwierdzenie part of a real UPO from the test gate (fake firm, 2026-12-07).
  const UPO = `<Potwierdzenie wersjaSchemy="7.0"><NazwaPodmiotuPrzyjmujacego>TEST MF TE</NazwaPodmiotuPrzyjmujacego>` +
    `<NumerReferencyjny>521eb0df028dc03c000000b94a635077</NumerReferencyjny>` +
    `<SkrotDokumentu>[pYxcoV7mvYTDJH2upVDc6RPwbUUfFb3MfcsRs5s5JqU=]</SkrotDokumentu>` +
    `<DataWplyniecia>2026-12-07T21:07:52.7593382+01:00</DataWplyniecia><NIP1>2222222222</NIP1><KodUrzedu>1471</KodUrzedu>` +
    `<KodFormularza>JPK_V7M (3)</KodFormularza><Przyjeto>true</Przyjeto></Potwierdzenie>`;
  const REF = "521eb0df028dc03c000000b94a635077", SHA = "pYxcoV7mvYTDJH2upVDc6RPwbUUfFb3MfcsRs5s5JqU=";

  test("confirms our reference and hash", () => {
    expect(checkUpo(UPO, REF, SHA)).toEqual({ ref: REF, sha256: SHA, received: "2026-12-07T21:07:52.7593382+01:00",
      accepted: true, form: "JPK_V7M (3)", nip: "2222222222" });
  });

  test("stops on another send, another file, or a refusal", () => {
    expect(() => checkUpo(UPO, REF.replace("5", "6"), SHA)).toThrow(/is for/);
    expect(() => checkUpo(UPO, REF, "x" + SHA.slice(1))).toThrow(/not ours/);
    expect(() => checkUpo(UPO.replace(">true<", ">false<"), REF, SHA)).toThrow(/not accepted/);
  });
});
