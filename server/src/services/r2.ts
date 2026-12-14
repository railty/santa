import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import fs from "node:fs";
import { config } from "../config.js";

const r2Client: S3Client | null = config.r2.enabled
  ? new S3Client({
      region: "auto",
      endpoint: `https://${config.r2.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.r2.accessKeyId,
        secretAccessKey: config.r2.secretAccessKey,
      },
    })
  : null;

export async function uploadAssetToR2(params: {
  localFilePath: string;
  r2Key: string;
  contentType: string;
}): Promise<{ r2Key: string; url: string }> {
  if (!r2Client) {
    throw new Error("Cloudflare R2 is not configured (missing R2_* env vars)");
  }

  const body = fs.createReadStream(params.localFilePath);

  await r2Client.send(
    new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: params.r2Key,
      Body: body,
      ContentType: params.contentType,
      CacheControl: "public, max-age=604800",
    }),
  );

  const url = await resolveR2VideoUrl(params.r2Key);
  return { r2Key: params.r2Key, url };
}

export async function uploadVideoToR2(params: {
  localFilePath: string;
  r2Key: string;
}): Promise<{ r2Key: string; videoUrl: string }> {
  if (!r2Client) {
    throw new Error("Cloudflare R2 is not configured (missing R2_* env vars)");
  }

  const body = fs.createReadStream(params.localFilePath);

  await r2Client.send(
    new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: params.r2Key,
      Body: body,
      ContentType: "video/mp4",
      CacheControl: "public, max-age=31536000, immutable",
    }),
  );

  const videoUrl = await resolveR2VideoUrl(params.r2Key);
  return { r2Key: params.r2Key, videoUrl };
}

/**
 * Returns the public R2 URL if R2_PUBLIC_BASE_URL is set, otherwise generates a
 * fresh presigned GET URL (valid for 7 days).
 */
export async function resolveR2VideoUrl(r2Key: string): Promise<string> {
  if (config.r2.publicBaseUrl) {
    return `${config.r2.publicBaseUrl}/${r2Key.replace(/^\/+/, "")}`;
  }

  if (!r2Client) {
    throw new Error("Cloudflare R2 is not configured");
  }

  return getSignedUrl(
    r2Client,
    new GetObjectCommand({
      Bucket: config.r2.bucket,
      Key: r2Key,
    }),
    { expiresIn: 60 * 60 * 24 * 7 }, // 7 days
  );
}
