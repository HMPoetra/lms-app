import crypto from "node:crypto";

/**
 * Dependency-free S3-compatible / MinIO object storage client signed with AWS Signature V4.
 * Falls back transparently when MINIO_ENDPOINT / MINIO_ACCESS_KEY / MINIO_SECRET_KEY are unset.
 */

export interface MinioConfig {
  configured: boolean;
  endpoint: string;
  bucket: string;
  region: string;
  accessKey: string;
  secretKey: string;
  publicUrl?: string;
}

export function getMinioConfig(): MinioConfig {
  const endpoint = (process.env.MINIO_ENDPOINT || "").trim().replace(/\/+$/, "");
  const bucket = (process.env.MINIO_BUCKET || "lms-uploads").trim();
  const region = (process.env.MINIO_REGION || "us-east-1").trim();
  const accessKey = (process.env.MINIO_ACCESS_KEY || "").trim();
  const secretKey = (process.env.MINIO_SECRET_KEY || "").trim();
  const publicUrl = (process.env.MINIO_PUBLIC_URL || "").trim().replace(/\/+$/, "") || undefined;

  return {
    configured: Boolean(endpoint && bucket && accessKey && secretKey),
    endpoint,
    bucket,
    region,
    accessKey,
    secretKey,
    publicUrl,
  };
}

function hmacSha256(key: Buffer | string, msg: string): Buffer {
  return crypto.createHmac("sha256", key).update(msg, "utf8").digest();
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function signS3Request(params: {
  method: "PUT" | "GET" | "DELETE";
  objectKey: string;
  payload: Buffer;
  contentType?: string;
  config: MinioConfig;
}): { url: string; headers: Record<string, string> } {
  const { method, objectKey, payload, contentType, config } = params;
  const cleanKey = objectKey.replace(/^\/+/, "");
  const targetUrl = new URL(`${config.endpoint}/${config.bucket}/${cleanKey}`);
  const host = targetUrl.host;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(payload);

  const canonicalHeadersList: Array<[string, string]> = [
    ["host", host],
    ["x-amz-content-sha256", payloadHash],
    ["x-amz-date", amzDate],
  ];
  if (contentType) {
    canonicalHeadersList.push(["content-type", contentType]);
  }
  canonicalHeadersList.sort((a, b) => a[0].localeCompare(b[0]));

  const canonicalHeaders = canonicalHeadersList
    .map(([k, v]) => `${k}:${v}\n`)
    .join("");
  const signedHeaders = canonicalHeadersList.map(([k]) => k).join(";");
  const canonicalRequest = [
    method,
    targetUrl.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${config.secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, config.region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign).toString("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    Authorization: authorization,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
  };
  if (contentType) {
    headers["Content-Type"] = contentType;
  }
  return { url: targetUrl.toString(), headers };
}

export async function uploadObjectToMinio(params: {
  objectKey: string;
  body: Buffer;
  contentType: string;
}): Promise<{ ok: boolean; objectKey: string; url?: string; error?: string }> {
  const cfg = getMinioConfig();
  if (!cfg.configured) {
    return { ok: false, objectKey: params.objectKey, error: "MinIO belum dikonfigurasi." };
  }
  const signed = signS3Request({
    method: "PUT",
    objectKey: params.objectKey,
    payload: params.body,
    contentType: params.contentType,
    config: cfg,
  });

  try {
    const res = await fetch(signed.url, {
      method: "PUT",
      headers: signed.headers,
      body: new Uint8Array(params.body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        objectKey: params.objectKey,
        error: `MinIO PUT HTTP ${res.status}`,
      };
    }
    const cleanKey = params.objectKey.replace(/^\/+/, "");
    return {
      ok: true,
      objectKey: cleanKey,
      url: cfg.publicUrl
        ? `${cfg.publicUrl}/${cfg.bucket}/${cleanKey}`
        : `${cfg.endpoint}/${cfg.bucket}/${cleanKey}`,
    };
  } catch (err) {
    return {
      ok: false,
      objectKey: params.objectKey,
      error: err instanceof Error ? err.message : "MinIO connection error",
    };
  }
}

export async function getObjectFromMinio(
  objectKey: string
): Promise<{ ok: boolean; buffer?: Buffer; contentType?: string }> {
  const cfg = getMinioConfig();
  if (!cfg.configured) return { ok: false };
  const signed = signS3Request({
    method: "GET",
    objectKey,
    payload: Buffer.alloc(0),
    config: cfg,
  });

  try {
    const res = await fetch(signed.url, {
      method: "GET",
      headers: signed.headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { ok: false };
    const buf = Buffer.from(await res.arrayBuffer());
    return {
      ok: true,
      buffer: buf,
      contentType: res.headers.get("content-type") || undefined,
    };
  } catch {
    return { ok: false };
  }
}
