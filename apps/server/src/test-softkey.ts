// Tests only: a software passkey (P-256, "none" attestation) that answers WebAuthn the way a phone does.
import { createHash, createSign, generateKeyPairSync } from "node:crypto";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

const b64 = (b: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(b));
const sha256 = (b: Uint8Array | string) => new Uint8Array(createHash("sha256").update(b).digest());
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
const u32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

export function softKey(opts: { uv?: boolean } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const id = crypto.getRandomValues(new Uint8Array(16));
  const flags = 0x01 | (opts.uv === false ? 0 : 0x04);
  let counter = 0;
  const clientData = (type: string, challenge: string, origin: string) =>
    new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));

  return {
    id: b64(id),
    create(options: { challenge: string; rp: { id?: string } }, origin: string) {
      const cose = new Map<number, number | Uint8Array>([
        [1, 2], [3, -7], [-1, 1], [-2, isoBase64URL.toBuffer(jwk.x!)], [-3, isoBase64URL.toBuffer(jwk.y!)],
      ]);
      const authData = cat(sha256(options.rp.id!), new Uint8Array([flags | 0x40]), u32(counter),
        new Uint8Array(16), new Uint8Array([0, id.length]), id, isoCBOR.encode(cose));
      const att = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never);
      return {
        id: b64(id), rawId: b64(id), type: "public-key" as const, clientExtensionResults: {},
        response: { clientDataJSON: b64(clientData("webauthn.create", options.challenge, origin)), attestationObject: b64(att), transports: ["internal" as const] },
      };
    },
    get(options: { challenge: string; rpId?: string }, origin: string) {
      counter++;
      const authData = cat(sha256(options.rpId!), new Uint8Array([flags]), u32(counter));
      const cd = clientData("webauthn.get", options.challenge, origin);
      const sig = createSign("SHA256").update(cat(authData, sha256(cd))).sign(privateKey); // DER, as WebAuthn wants
      return {
        id: b64(id), rawId: b64(id), type: "public-key" as const, clientExtensionResults: {},
        response: { clientDataJSON: b64(cd), authenticatorData: b64(authData), signature: b64(new Uint8Array(sig)) },
      };
    },
  };
}
