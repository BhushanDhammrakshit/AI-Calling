import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

@Injectable()
export class R2StorageService {
  private readonly client: S3Client | null;
  private readonly bucket: string | null;

  constructor() {
    const config = {
      accountId: process.env.R2_ACCOUNT_ID?.trim(),
      bucket: process.env.R2_BUCKET_NAME?.trim(),
      accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim(),
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim(),
    };
    const configuredValues = Object.values(config).filter(Boolean).length;

    if (configuredValues === 0) {
      this.client = null;
      this.bucket = null;
      return;
    }

    const { accountId, bucket, accessKeyId, secretAccessKey } = config;
    if (!accountId || !bucket || !accessKeyId || !secretAccessKey) {
      const missingValues = Object.entries(config)
        .filter(([, value]) => !value)
        .map(([name]) => name);
      throw new Error(`R2 configuration is incomplete. Missing: ${missingValues.join(', ')}`);
    }

    this.bucket = bucket;
    this.client = new S3Client({
      region: 'auto',
      endpoint: process.env.R2_ENDPOINT?.trim()
        || `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    });
  }

  async putObject(key: string, body: Buffer, contentType: string): Promise<void> {
    const { client, bucket } = this.requireConfiguration();
    await client.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentLength: body.length,
      ContentType: contentType,
    }));
  }

  async getObject(key: string): Promise<Buffer> {
    const { client, bucket } = this.requireConfiguration();
    let response;
    try {
      response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    } catch (error) {
      if (error instanceof Error && ['NoSuchKey', 'NotFound'].includes(error.name)) {
        throw new NotFoundException('Audio file not found in cloud storage');
      }
      throw error;
    }
    if (!response.Body) throw new NotFoundException('Audio file not found in cloud storage');
    return Buffer.from(await response.Body.transformToByteArray());
  }

  async deleteObject(key: string): Promise<void> {
    const { client, bucket } = this.requireConfiguration();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
  }

  private requireConfiguration(): { client: S3Client; bucket: string } {
    if (!this.client || !this.bucket) {
      throw new ServiceUnavailableException(
        'Cloudflare R2 is not configured. Set R2_ACCOUNT_ID, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY.',
      );
    }
    return { client: this.client, bucket: this.bucket };
  }
}
