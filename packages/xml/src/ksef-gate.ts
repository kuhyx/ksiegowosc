// Talks to the KSeF 2.0 TEST environment only (docs/legal/ksef-test.md). Every URL passes assertKsefTestHost
// first: exactly api-test.ksef.mf.gov.pl over https. The pre-production and live hosts are refused, and a test
// fails if any other KSeF host shows up in our code. Steps follow ksef-docs uwierzytelnianie.md and
// sesja-interaktywna.md: challenge, XAdES login, status, token redeem, open session, send, close, UPO.
import { type MfCert, type SessionKey, encryptionInfo, invoicePayload, newSessionKey, pickCert } from "./ksef-crypto";
import type { InvoiceQueryFilters, MetadataPage } from "./ksef-costs";
import { type TestCert, signAuthRequest } from "./ksef-xades";

export const KSEF_TEST_HOST = "api-test.ksef.mf.gov.pl";
export const KSEF_TEST_API = `https://${KSEF_TEST_HOST}/v2/`;

export function assertKsefTestHost(url: string): URL {
  const u = new URL(url);
  if (u.protocol !== "https:" || u.port || u.hostname !== KSEF_TEST_HOST || u.username || u.password)
    throw new Error(`refused: ${u.origin} is not the KSeF TEST host (this code talks to ${KSEF_TEST_HOST} only)`);
  return u;
}

/** FA(3) form code (open-api.json, OpenOnlineSessionRequest example). */
export const FA3_FORM = { systemCode: "FA (3)", schemaVersion: "1-0E", value: "FA" } as const;

export interface Status { code: number; description: string; details?: string[] }
export interface InvoiceStatus {
  ordinalNumber: number; referenceNumber: string; invoiceHash: string; invoiceNumber?: string;
  ksefNumber?: string; status: Status;
}
export interface SessionStatus {
  status: Status; invoiceCount?: number; successfulInvoiceCount?: number; failedInvoiceCount?: number;
  upo?: { pages: { referenceNumber: string }[] };
}

export class KsefError extends Error {
  constructor(public step: string, public http: number, public body: string) {
    super(`${step}: HTTP ${http} ${body.slice(0, 800)}`);
  }
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
const REF = /^[0-9A-Za-z-]{10,60}$/;
const ref = (r: string) => {
  if (!REF.test(r)) throw new Error(`bad reference number: ${r}`);
  return r;
};

/** Passes a URL we may call, or throws. The live one is only in ksef-live.ts, behind the human switch. */
export type HostCheck = (url: string) => URL;

export class KsefTestClient {
  constructor(private fetchFn: Fetch = fetch, private base = KSEF_TEST_API, private check: HostCheck = assertKsefTestHost) {
    check(base);
  }

  /** True on the real KSeF: then a UPO must not say "testowe". */
  get live() { return new URL(this.base).hostname !== KSEF_TEST_HOST; }

  private async bytes(step: string, path: string, init: RequestInit & { token?: string }, want: number[]): Promise<Uint8Array> {
    const url = new URL(path, this.base).toString();
    this.check(url);
    const headers: Record<string, string> = { Accept: "application/json", ...(init.headers as Record<string, string>) };
    if (init.token) headers.Authorization = `Bearer ${init.token}`;
    const res = await this.fetchFn(url, { method: init.method ?? "GET", body: init.body, headers, redirect: "error" });
    const body = new Uint8Array(await res.arrayBuffer());
    if (!want.includes(res.status)) throw new KsefError(step, res.status, new TextDecoder().decode(body));
    return body;
  }

  private call = async (step: string, path: string, init: RequestInit & { token?: string }, want: number[]) =>
    new TextDecoder().decode(await this.bytes(step, path, init, want));

  protected json = async <T>(step: string, path: string, init: RequestInit & { token?: string }, want = [200]) =>
    JSON.parse(await this.call(step, path, init, want)) as T;

  challenge() {
    return this.json<{ challenge: string; timestamp: string }>("challenge", "auth/challenge", { method: "POST" });
  }

  /** Self-signed certs are a TEST-only thing, so the chain check is off. */
  xadesLogin(signedXml: string) {
    return this.json<{ referenceNumber: string; authenticationToken: { token: string } }>(
      "xades-signature", "auth/xades-signature?verifyCertificateChain=false",
      { method: "POST", headers: { "Content-Type": "application/xml" }, body: signedXml }, [202]);
  }

  authStatus(r: string, authToken: string) {
    return this.json<{ status: Status }>("auth status", `auth/rev2/${ref(r)}`, { token: authToken });
  }

  redeem(authToken: string) {
    return this.json<{ accessToken: { token: string } }>("token redeem", "auth/token/redeem", { method: "POST", token: authToken });
  }

  publicKeyCerts() {
    return this.json<MfCert[]>("public keys", "security/public-key-certificates", {});
  }

  openSession(token: string, encryption: ReturnType<typeof encryptionInfo>) {
    return this.json<{ referenceNumber: string; validUntil: string }>("open session", "sessions/online", {
      method: "POST", token, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formCode: FA3_FORM, encryption }),
    }, [201]);
  }

  sendInvoice(token: string, session: string, payload: ReturnType<typeof invoicePayload>) {
    return this.json<{ referenceNumber: string }>("send invoice", `sessions/online/${ref(session)}/invoices`, {
      method: "POST", token, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    }, [202]);
  }

  async close(token: string, session: string): Promise<void> {
    await this.call("close session", `sessions/online/${ref(session)}/close`, { method: "POST", token }, [204]);
  }

  sessionStatus(token: string, session: string) {
    return this.json<SessionStatus>("session status", `sessions/${ref(session)}`, { token });
  }

  invoiceStatus(token: string, session: string, invoice: string) {
    return this.json<InvoiceStatus>("invoice status", `sessions/${ref(session)}/invoices/${ref(invoice)}`, { token });
  }

  invoiceUpo(token: string, session: string, invoice: string) {
    return this.call("invoice UPO", `sessions/${ref(session)}/invoices/${ref(invoice)}/upo`,
      { token, headers: { Accept: "application/xml" } }, [200]);
  }

  sessionUpo(token: string, session: string, upoRef: string) {
    return this.call("session UPO", `sessions/${ref(session)}/upo/${ref(upoRef)}`,
      { token, headers: { Accept: "application/xml" } }, [200]);
  }

  /** One page of metadata of the invoices that match (POST /invoices/query/metadata, oldest first). */
  queryMetadata(token: string, filters: InvoiceQueryFilters, pageOffset = 0, pageSize = 250) {
    return this.json<MetadataPage>("query metadata",
      `invoices/query/metadata?sortOrder=Asc&pageOffset=${pageOffset}&pageSize=${pageSize}`,
      { method: "POST", token, headers: { "Content-Type": "application/json" }, body: JSON.stringify(filters) });
  }

  /** One invoice's XML as KSeF stores it (GET /invoices/ksef/{ksefNumber}); bytes, for the hash check. */
  getInvoice(token: string, ksefNumber: string) {
    return this.bytes("get invoice", `invoices/ksef/${ref(ksefNumber)}`, { token, headers: { Accept: "application/xml" } }, [200]);
  }
}

export interface PollOpts { tries?: number; everyMs?: number; log?: (m: string) => void }

/** Polls until the code leaves the "working" range (100-199). */
export async function poll<T extends { status: Status }>(what: string, get: () => Promise<T>, o: PollOpts = {}): Promise<T> {
  const { tries = 60, everyMs = 2000, log = () => {} } = o;
  for (let i = 0; ; i++) {
    const s = await get();
    log(`${what}: ${s.status.code} ${s.status.description}${s.status.details?.length ? ` (${s.status.details.join("; ")})` : ""}`);
    if (s.status.code >= 200 || i + 1 >= tries) return s;
    await Bun.sleep(everyMs);
  }
}

/** Login with a XAdES-signed AuthTokenRequest; returns the access token. */
export async function login(c: KsefTestClient, nip: string, cert: TestCert, o: PollOpts = {}): Promise<string> {
  const ch = await c.challenge();
  const init = await c.xadesLogin(signAuthRequest(ch.challenge, nip, cert));
  const auth = init.authenticationToken.token;
  const s = await poll("login", () => c.authStatus(init.referenceNumber, auth), o);
  if (s.status.code !== 200) throw new Error(`login failed: ${s.status.code} ${s.status.description} ${s.status.details ?? ""}`);
  return (await c.redeem(auth)).accessToken.token;
}

export interface KsefUpo {
  receiver: string; session: string; contextNip: string; form: string; sellerNip: string;
  ksefNumber: string; invoiceNumber: string; hash: string;
}

/** Reads a KSeF UPO v4-3 (faktury/upo/schemy/upo-v4-3.xsd). The MF's XAdES seal is not checked here. */
export function readKsefUpo(xml: string): KsefUpo {
  const f = (tag: string) => new RegExp(`<(?:\\w+:)?${tag}>\\s*([^<]*?)\\s*</`).exec(xml)?.[1] ?? "";
  const ctx = /<(?:\w+:)?IdKontekstu>([\s\S]*?)<\/(?:\w+:)?IdKontekstu>/.exec(xml)?.[1] ?? "";
  return {
    receiver: f("NazwaPodmiotuPrzyjmujacego"), session: f("NumerReferencyjnySesji"),
    contextNip: /<(?:\w+:)?Nip>\s*(\d+)/.exec(ctx)?.[1] ?? "", form: f("KodFormularza"), sellerNip: f("NipSprzedawcy"),
    ksefNumber: f("NumerKSeFDokumentu"), invoiceNumber: f("NumerFaktury"), hash: f("SkrotDokumentu"),
  };
}

/** Throws unless the UPO is from the right place (TEST, or live with no test mark) and confirms this very invoice. */
export function checkKsefUpo(xml: string, want: { session: string; nip: string; hash: string; number: string; live?: boolean }): KsefUpo {
  const u = readKsefUpo(xml);
  if (want.live) {
    if (/testow|demo|przedprod/i.test(u.receiver)) throw new Error(`UPO is not from the live KSeF: "${u.receiver}"`);
  } else if (!/środowisko testowe/i.test(u.receiver)) throw new Error(`UPO is not from the TEST environment: "${u.receiver}"`);
  if (u.session !== want.session) throw new Error(`UPO is for session ${u.session}, not ${want.session}`);
  if (u.contextNip !== want.nip || u.sellerNip !== want.nip) throw new Error(`UPO NIP ${u.contextNip}/${u.sellerNip} is not ${want.nip}`);
  if (u.hash !== want.hash) throw new Error(`UPO hash ${u.hash} is not ours (${want.hash})`);
  if (u.invoiceNumber !== want.number) throw new Error(`UPO invoice number ${u.invoiceNumber} is not ${want.number}`);
  if (u.form !== FA3_FORM.systemCode) throw new Error(`UPO form ${u.form} is not ${FA3_FORM.systemCode}`);
  if (!u.ksefNumber.startsWith(`${want.nip}-`)) throw new Error(`KSeF number ${u.ksefNumber} does not start with our NIP`);
  return u;
}

export interface SentInvoice { number: string; invoiceRef: string; status: InvoiceStatus; upo: string; upoFacts: KsefUpo }
export interface SessionResult { session: string; invoices: SentInvoice[]; sessionStatus: SessionStatus; sessionUpo?: string }
export interface SendResult extends SentInvoice { session: string; sessionStatus: SessionStatus; sessionUpo?: string }

/** Login, open one session, send each FA(3) invoice, wait for each, close, fetch and check each UPO.
 *  Throws after the close if KSeF refused any invoice, and lists all the refusals. */
export async function sendInvoices(
  c: KsefTestClient, nip: string, cert: TestCert | ((c: KsefTestClient) => Promise<string>), invoices: { xml: string; number: string }[],
  o: PollOpts & { key?: SessionKey; now?: Date } = {},
): Promise<SessionResult> {
  if (!invoices.length) throw new Error("no invoices to send");
  const log = o.log ?? (() => {});
  const token = typeof cert === "function" ? await cert(c) : await login(c, nip, cert, o);
  log("logged in");
  const key = o.key ?? newSessionKey();
  const mf = pickCert(await c.publicKeyCerts(), "SymmetricKeyEncryption", o.now);
  const s = await c.openSession(token, encryptionInfo(key, mf));
  log(`session ${s.referenceNumber} open until ${s.validUntil}`);
  const sent: { number: string; ref: string; hash: string }[] = [];
  for (const inv of invoices) {
    const payload = invoicePayload(Buffer.from(inv.xml, "utf8"), key);
    const r = await c.sendInvoice(token, s.referenceNumber, payload);
    log(`invoice ${inv.number}: ${r.referenceNumber} sent (${payload.invoiceSize} B, SHA-256 ${payload.invoiceHash})`);
    sent.push({ number: inv.number, ref: r.referenceNumber, hash: payload.invoiceHash });
  }
  const states: InvoiceStatus[] = [];
  for (const x of sent) states.push(await poll(`invoice ${x.number}`, () => c.invoiceStatus(token, s.referenceNumber, x.ref), o));
  await c.close(token, s.referenceNumber);
  log("session closed");
  const bad = states.map((st, i) => st.status.code === 200 ? "" :
    `${sent[i]!.number}: ${st.status.code} ${st.status.description} ${st.status.details?.join("; ") ?? ""}`).filter(Boolean);
  if (bad.length) throw new Error(`invoice refused: ${bad.join(" | ")}`);
  const out: SentInvoice[] = [];
  for (const [i, x] of sent.entries()) {
    const st = states[i]!;
    const upo = await c.invoiceUpo(token, s.referenceNumber, x.ref);
    const upoFacts = checkKsefUpo(upo, { session: s.referenceNumber, nip, hash: x.hash, number: x.number, live: c.live });
    if (st.ksefNumber && st.ksefNumber !== upoFacts.ksefNumber) throw new Error(`status says ${st.ksefNumber}, UPO says ${upoFacts.ksefNumber}`);
    out.push({ number: x.number, invoiceRef: x.ref, status: st, upo, upoFacts });
  }
  const ss = await poll("session", () => c.sessionStatus(token, s.referenceNumber), o);
  const page = ss.upo?.pages[0]?.referenceNumber;
  const sessionUpo = page ? await c.sessionUpo(token, s.referenceNumber, page) : undefined;
  return { session: s.referenceNumber, invoices: out, sessionStatus: ss, sessionUpo };
}

/** The same for a single invoice. */
export async function sendOneInvoice(
  c: KsefTestClient, nip: string, cert: TestCert | ((c: KsefTestClient) => Promise<string>), invoiceXml: string, number: string,
  o: PollOpts & { key?: SessionKey; now?: Date } = {},
): Promise<SendResult> {
  const r = await sendInvoices(c, nip, cert, [{ xml: invoiceXml, number }], o);
  return { ...r.invoices[0]!, session: r.session, sessionStatus: r.sessionStatus, sessionUpo: r.sessionUpo };
}
