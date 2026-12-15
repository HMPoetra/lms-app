"use client";

export interface SealedTransportEnvelope {
  alg: "ECDH-P256+AES-256-GCM";
  spk: string; // base64url raw uncompressed P-256 server public key (65 bytes)
  iv: string; // base64url 12-byte GCM IV
  ct: string; // base64url ciphertext + 16-byte GCM auth tag
}

const CONTEXT_LABEL = new TextEncoder().encode("mv-lms-aes-256-gcm-v1");

let cachedClientKeyPairPromise: Promise<{
  publicKeyB64: string;
  privateKey: CryptoKey;
} | null> | null = null;

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const buffer = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function canUseBrowserPayloadCipher(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext === true &&
    Boolean(window.crypto?.subtle)
  );
}

export async function getEphemeralClientTransportKey(): Promise<{
  publicKeyB64: string;
  privateKey: CryptoKey;
} | null> {
  if (!canUseBrowserPayloadCipher()) return null;
  if (cachedClientKeyPairPromise) return cachedClientKeyPairPromise;

  cachedClientKeyPairPromise = (async () => {
    try {
      const kp = await window.crypto.subtle.generateKey(
        { name: "ECDH", namedCurve: "P-256" },
        false,
        ["deriveBits"]
      );
      const rawPub = new Uint8Array(await window.crypto.subtle.exportKey("raw", kp.publicKey));
      return {
        publicKeyB64: bytesToBase64Url(rawPub),
        privateKey: kp.privateKey,
      };
    } catch {
      cachedClientKeyPairPromise = null;
      return null;
    }
  })();

  return cachedClientKeyPairPromise;
}

export async function openSealedTransportEnvelope<T = unknown>(
  envelope: SealedTransportEnvelope,
  privateKey: CryptoKey
): Promise<T | null> {
  if (!canUseBrowserPayloadCipher() || envelope.alg !== "ECDH-P256+AES-256-GCM") {
    return null;
  }
  try {
    const serverPubBytes = base64UrlToBytes(envelope.spk);
    const serverPubKey = await window.crypto.subtle.importKey(
      "raw",
      serverPubBytes,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    );

    const sharedBits = new Uint8Array(
      await window.crypto.subtle.deriveBits(
        { name: "ECDH", public: serverPubKey },
        privateKey,
        256
      )
    );

    const kdfBuffer = new ArrayBuffer(sharedBits.length + CONTEXT_LABEL.length);
    const kdfInput = new Uint8Array(kdfBuffer);
    kdfInput.set(sharedBits, 0);
    kdfInput.set(CONTEXT_LABEL, sharedBits.length);

    const aesKeyBytes = await window.crypto.subtle.digest("SHA-256", kdfInput);
    const aesKey = await window.crypto.subtle.importKey(
      "raw",
      aesKeyBytes,
      { name: "AES-GCM" },
      false,
      ["decrypt"]
    );

    const iv = base64UrlToBytes(envelope.iv);
    const ct = base64UrlToBytes(envelope.ct);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      aesKey,
      ct
    );

    const decoded = new TextDecoder().decode(plainBuf);
    return JSON.parse(decoded) as T;
  } catch {
    return null;
  }
}
