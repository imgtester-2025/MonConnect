// Builds a signed Apple Wallet .pkpass (a zip of pass.json, images, manifest.json and a
// detached PKCS#7 signature of the manifest made with the pass certificate and Apple's WWDR certificate).
import forge from "npm:node-forge@1";
import { zipSync } from "npm:fflate@0.8";
import { appleManifest, applePassJson, base64ToBytes, type WalletPass } from "./wallet.ts";
import { walletImages } from "./wallet-images.ts";

export interface AppleKeys {
  passTypeId: string;
  teamId: string;
  certPem: string;
  keyPem: string;
  keyPassword?: string;
  wwdrPem: string;
}

export function signManifest(manifest: Uint8Array, keys: AppleKeys): Uint8Array {
  const cert = forge.pki.certificateFromPem(keys.certPem);
  const wwdr = forge.pki.certificateFromPem(keys.wwdrPem);
  const key = keys.keyPassword ? forge.pki.decryptRsaPrivateKey(keys.keyPem, keys.keyPassword) : forge.pki.privateKeyFromPem(keys.keyPem);
  if (!key) throw new Error("The Apple pass key could not be read");
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(forge.util.binary.raw.encode(manifest));
  p7.addCertificate(cert);
  p7.addCertificate(wwdr);
  p7.addSigner({
    key,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      // node-forge accepts a Date here although its types say string.
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  return forge.util.binary.raw.decode(forge.asn1.toDer(p7.toAsn1()).getBytes());
}

export async function buildPkpass(pass: WalletPass, keys: AppleKeys, siteUrl: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    "pass.json": enc.encode(JSON.stringify(applePassJson(pass, { passTypeId: keys.passTypeId, teamId: keys.teamId, siteUrl }))),
  };
  for (const [name, b64] of Object.entries(walletImages)) files[name] = base64ToBytes(b64);
  const manifest = enc.encode(JSON.stringify(await appleManifest(files)));
  return zipSync({ ...files, "manifest.json": manifest, signature: signManifest(manifest, keys) });
}
