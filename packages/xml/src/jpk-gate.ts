// Talks to the MF JPK gate's TEST servers (docs/legal/jpk-bramka.md): every URL passes assertTestHost first (the test
// gate's own host, or the Azure test storage it hands out). Read-only always: no code here talks to the live gate;
// the yearly JPK is only simulated (tools/provider-export/src/jpk-year-simulate.ts) and the provider sends it.
import type { Packed } from "./jpk-pack";

export const TEST_GATE = "https://test-e-dokumenty.mf.gov.pl/api/Storage/";
const TEST_HOSTS = [/^test-e-dokumenty\.mf\.gov\.pl$/, /^taxdocumentstorage\d{2}tst\.blob\.core\.windows\.net$/];

export function assertTestHost(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.port || !TEST_HOSTS.some((re) => re.test(u.hostname)))
    throw new Error(`refused: ${u.origin} is not the MF test gate (this code never talks to the live one)`);
  return u;
}

export interface UploadRequest {
  BlobName: string;
  FileName: string;
  Url: string;
  Method: string;
  HeaderList: { Key: string; Value: string }[];
}
export interface InitAnswer { ReferenceNumber: string; TimeoutInSec: number; RequestToUploadFileList: UploadRequest[] }
export interface StatusAnswer { Code: number; Description: string; Details?: string; Upo?: string; Timestamp?: string }

export class GateError extends Error {
  constructor(public step: string, public http: number, public body: string) {
    super(`${step}: HTTP ${http} ${body.slice(0, 500)}`);
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export class TestGate {
  constructor(private fetchFn: Fetch = fetch, private base = TEST_GATE) {
    this.assertHost(base);
  }

  protected assertHost(url: string): URL {
    return assertTestHost(url);
  }

  private async call(step: string, url: string, init: RequestInit, want: number[]): Promise<string> {
    this.assertHost(url);
    const res = await this.fetchFn(url, { ...init, redirect: "error" });
    const body = await res.text();
    if (!want.includes(res.status)) throw new GateError(step, res.status, body);
    return body;
  }

  async initUpload(initUploadXml: string): Promise<InitAnswer> {
    const body = await this.call("InitUploadSigned", this.base + "InitUploadSigned", {
      method: "POST", headers: { "Content-Type": "application/xml; charset=utf-8", Accept: "application/json" },
      body: initUploadXml,
    }, [200]);
    const a = JSON.parse(body) as InitAnswer;
    a.ReferenceNumber = a.ReferenceNumber.trim(); // the spec's samples carry a leading space
    return a;
  }

  async putBlob(req: UploadRequest, bytes: Uint8Array): Promise<void> {
    if (req.Method.toUpperCase() !== "PUT") throw new Error(`unexpected upload method ${req.Method}`);
    const headers = Object.fromEntries(req.HeaderList.map((h) => [h.Key, h.Value]));
    await this.call("PutBlob", req.Url, { method: "PUT", headers, body: new Uint8Array(bytes) }, [201]);
  }

  async finish(ref: string, blobs: string[]): Promise<void> {
    await this.call("FinishUpload", this.base + "FinishUpload", {
      method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ReferenceNumber: ref, AzureBlobNameList: blobs }),
    }, [200]);
  }

  async status(ref: string): Promise<StatusAnswer> {
    if (!/^[0-9a-f]{32}$/i.test(ref)) throw new Error(`bad reference number: ${ref}`);
    const body = await this.call("Status", this.base + "Status/" + ref, { headers: { Accept: "application/json" } }, [200]);
    const s = JSON.parse(body) as StatusAnswer;
    s.Code = Number(s.Code);
    return s;
  }
}

/** InitUploadSigned, PUT of the one part, FinishUpload. Returns the reference number. */
export async function sendPacked(gate: TestGate, p: Packed, log: (m: string) => void = () => {}): Promise<string> {
  const init = await gate.initUpload(p.initUpload);
  log(`session ${init.ReferenceNumber} (${init.TimeoutInSec} s)`);
  const reqs = init.RequestToUploadFileList;
  if (reqs.length !== 1 || reqs[0]!.FileName !== p.part.fileName)
    throw new Error(`the gate asked for ${reqs.map((r) => r.FileName).join(", ")}, we have ${p.part.fileName}`);
  const md5 = reqs[0]!.HeaderList.find((h) => h.Key.toLowerCase() === "content-md5")?.Value;
  if (md5 && md5 !== p.part.md5) throw new Error(`the gate expects MD5 ${md5}, ours is ${p.part.md5}`);
  await gate.putBlob(reqs[0]!, p.part.bytes);
  log(`uploaded ${p.part.fileName} (${p.part.bytes.length} B)`);
  await gate.finish(init.ReferenceNumber, reqs.map((r) => r.BlobName));
  log("finished");
  return init.ReferenceNumber;
}

/** Final when the gate is done: 200 (UPO) or any 3xx/4xx fault. 1xx and 120 mean "still working". */
export const isFinal = (code: number) => code >= 200 && code !== 301 && code !== 302 && code !== 303;

export async function waitForStatus(
  gate: TestGate, ref: string, opts: { tries?: number; everyMs?: number; log?: (m: string) => void } = {},
): Promise<StatusAnswer> {
  const { tries = 40, everyMs = 15_000, log = () => {} } = opts;
  let s: StatusAnswer | undefined;
  for (let i = 0; i < tries; i++) {
    s = await gate.status(ref);
    log(`status ${s.Code}: ${s.Description}`);
    if (isFinal(s.Code)) return s;
    await Bun.sleep(everyMs);
  }
  return s!;
}

export interface UpoFacts { ref: string; sha256: string; received: string; accepted: boolean; form: string; nip: string }

/** Reads the UPO's Potwierdzenie (fields as in a UPO of schema 7.0). The XAdES seal of the MF is not checked here. */
export function readUpo(upo: string): UpoFacts {
  const f = (tag: string) => new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</`).exec(upo)?.[1]?.trim() ?? "";
  return {
    ref: f("NumerReferencyjny"), sha256: f("SkrotDokumentu").replace(/^\[|\]$/g, ""), received: f("DataWplyniecia"),
    accepted: f("Przyjeto") === "true", form: f("KodFormularza"), nip: f("NIP1"),
  };
}

/** Throws unless the UPO confirms this very send: same reference, same SHA-256 of the JPK, accepted. */
export function checkUpo(upo: string, ref: string, sha256: string): UpoFacts {
  const u = readUpo(upo);
  if (u.ref !== ref) throw new Error(`UPO is for ${u.ref}, not ${ref}`);
  if (u.sha256 !== sha256) throw new Error(`UPO hash ${u.sha256} is not ours (${sha256})`);
  if (!u.accepted) throw new Error("UPO says the JPK was not accepted (Przyjeto is not true)");
  return u;
}
