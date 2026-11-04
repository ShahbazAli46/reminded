import crypto from 'crypto';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config/env.js';

const PRESIGNED_URL_TTL_SECONDS = 10 * 60;

function requireR2Config(): void {
  const missing = [
    ['R2_ENDPOINT', config.r2.endpoint],
    ['R2_BUCKET', config.r2.bucket],
    ['R2_ACCESS_KEY_ID', config.r2.accessKeyId],
    ['R2_SECRET_ACCESS_KEY', config.r2.secretAccessKey],
  ].filter(([, value]) => !value).map(([name]) => name);

  if (missing.length > 0) {
    throw Object.assign(new Error(`R2 storage is not configured: ${missing.join(', ')}`), { statusCode: 503 });
  }
}

function getClient(): S3Client {
  requireR2Config();
  return new S3Client({
    region: config.r2.region,
    endpoint: config.r2.endpoint,
    credentials: {
      accessKeyId: config.r2.accessKeyId,
      secretAccessKey: config.r2.secretAccessKey,
    },
  });
}

export interface PresignedUpload {
  objectId: string;
  objectKey: string;
  uploadUrl: string;
  expiresIn: number;
  headers: { 'Content-Type': string };
}

export class R2Service {
  static async createPresignedUpload(contentType: string): Promise<PresignedUpload> {
    const objectId = crypto.randomUUID();
    const objectKey = `media/${objectId}`;
    const command = new PutObjectCommand({
      Bucket: config.r2.bucket,
      Key: objectKey,
      ContentType: contentType,
    });

    const uploadUrl = await getSignedUrl(getClient(), command, { expiresIn: PRESIGNED_URL_TTL_SECONDS });
    return {
      objectId,
      objectKey,
      uploadUrl,
      expiresIn: PRESIGNED_URL_TTL_SECONDS,
      headers: { 'Content-Type': contentType },
    };
  }

  static async createPresignedDownload(objectId: string): Promise<{ objectKey: string; downloadUrl: string; expiresIn: number }> {
    const objectKey = `media/${objectId}`;
    const command = new GetObjectCommand({ Bucket: config.r2.bucket, Key: objectKey });
    const downloadUrl = await getSignedUrl(getClient(), command, { expiresIn: PRESIGNED_URL_TTL_SECONDS });
    return { objectKey, downloadUrl, expiresIn: PRESIGNED_URL_TTL_SECONDS };
  }

  static async delete(objectId: string): Promise<void> {
    await getClient().send(new DeleteObjectCommand({
      Bucket: config.r2.bucket,
      Key: `media/${objectId}`,
    }));
  }
}
