import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { readFile } from 'fs/promises';
import { basename } from 'path';
import { AudioTestBatchesService } from './audio-test-batches.service';
import { verifyAudioAssetSignature } from './audio-signature';
import { PrismaService } from '../prisma/prisma.service';
import { CallStatus } from '../prisma-enums';
import { R2StorageService } from './r2-storage.service';

const MAX_AUDIO_BYTES = 25 * 1024 * 1024;
const R2_STORAGE_PREFIX = 'r2:';
const UNSUCCESSFUL_STATUSES: CallStatus[] = [
  CallStatus.FAILED,
  CallStatus.BUSY,
  CallStatus.NO_ANSWER,
  CallStatus.CANCELLED,
];

export interface ApiKeyPrincipal {
  id: string;
  tenantId: string;
}

export interface UploadedAudio {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

@Injectable()
export class ApiPlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly batches: AudioTestBatchesService,
    private readonly storage: R2StorageService,
  ) {}

  async createKey(tenantId: string, name: string) {
    const secret = `pl_live_${randomBytes(32).toString('base64url')}`;
    const keyPrefix = secret.slice(0, 20);
    const key = await this.prisma.apiKey.create({
      data: {
        tenantId,
        name: name.trim(),
        keyPrefix,
        keyHash: this.hash(secret),
      },
      select: { id: true, name: true, keyPrefix: true, createdAt: true },
    });
    return { ...key, key: secret };
  }

  listKeys(tenantId: string) {
    return this.prisma.apiKey.findMany({
      where: { tenantId },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        createdAt: true,
        lastUsedAt: true,
        revokedAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeKey(tenantId: string, keyId: string) {
    const updated = await this.prisma.apiKey.updateMany({
      where: { id: keyId, tenantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (updated.count === 0) {
      const key = await this.prisma.apiKey.findFirst({
        where: { id: keyId, tenantId },
        select: { id: true },
      });
      if (!key) throw new NotFoundException('API key not found');
    }
    return { revoked: true };
  }

  async authenticateKey(secret: string): Promise<ApiKeyPrincipal> {
    const prefix = secret.slice(0, 20);
    const key = await this.prisma.apiKey.findUnique({
      where: { keyPrefix: prefix },
      select: { id: true, tenantId: true, keyHash: true, revokedAt: true },
    });
    const candidateHash = this.hash(secret);
    const validHash = key && Buffer.byteLength(key.keyHash) === Buffer.byteLength(candidateHash)
      && timingSafeEqual(Buffer.from(key.keyHash), Buffer.from(candidateHash));
    if (!key || key.revokedAt || !validHash) {
      throw new UnauthorizedException('Invalid or revoked API key');
    }
    await this.prisma.apiKey.update({
      where: { id: key.id },
      data: { lastUsedAt: new Date() },
    });
    return { id: key.id, tenantId: key.tenantId };
  }

  async uploadAudio(tenantId: string, file: UploadedAudio) {
    const extension = this.validateAudio(file);
    const id = randomBytes(18).toString('hex');
    const objectKey = `audio/${tenantId}/${id}.${extension}`;
    const storagePath = `${R2_STORAGE_PREFIX}${objectKey}`;
    const mimeType = extension === 'mp3' ? 'audio/mpeg' : 'audio/wav';
    const fileName = basename(file.originalname)
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .slice(-120) || `recording.${extension}`;

    await this.storage.putObject(objectKey, file.buffer, mimeType);
    try {
      const asset = await this.prisma.apiAudioAsset.create({
        data: {
          id,
          tenantId,
          fileName,
          mimeType,
          sizeBytes: file.size,
          storagePath,
        },
        select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
      });
      return asset;
    } catch (metadataError) {
      try {
        await this.storage.deleteObject(objectKey);
      } catch (cleanupError) {
        throw new AggregateError(
          [metadataError, cleanupError],
          'Audio metadata creation failed and the uploaded R2 object could not be removed',
        );
      }
      throw metadataError;
    }
  }

  listAudio(tenantId: string) {
    return this.prisma.apiAudioAsset.findMany({
      where: { tenantId },
      select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getPublicAudio(assetId: string, expiresAt: string, signature: string) {
    if (!verifyAudioAssetSignature(assetId, expiresAt, signature)) {
      throw new UnauthorizedException('Invalid audio access signature');
    }
    const asset = await this.prisma.apiAudioAsset.findUnique({
      where: { id: assetId },
      select: { storagePath: true, mimeType: true },
    });
    if (!asset) throw new NotFoundException('Audio file not found');
    const buffer = asset.storagePath.startsWith(R2_STORAGE_PREFIX)
      ? await this.storage.getObject(asset.storagePath.slice(R2_STORAGE_PREFIX.length))
      : await readFile(asset.storagePath);
    return { buffer, mimeType: asset.mimeType };
  }

  async getUsage(tenantId: string) {
    const callWhere = {
      tenantId,
      batch: { apiKeyId: { not: null } },
    };
    const [totalCalls, completedCalls, unsuccessfulCalls, duration, batchCount, keys] = await Promise.all([
      this.prisma.audioTestCall.count({ where: callWhere }),
      this.prisma.audioTestCall.count({ where: { ...callWhere, status: 'COMPLETED' } }),
      this.prisma.audioTestCall.count({ where: { ...callWhere, status: { in: UNSUCCESSFUL_STATUSES } } }),
      this.prisma.audioTestCall.aggregate({
        where: callWhere,
        _sum: { durationSeconds: true },
      }),
      this.prisma.audioTestBatch.count({ where: { tenantId, apiKeyId: { not: null } } }),
      this.prisma.apiKey.findMany({
        where: { tenantId },
        select: {
          id: true,
          name: true,
          keyPrefix: true,
          createdAt: true,
          lastUsedAt: true,
          revokedAt: true,
          _count: { select: { batches: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    return {
      calls: totalCalls,
      completedCalls,
      unsuccessfulCalls,
      callMinutes: Math.round(((duration._sum.durationSeconds ?? 0) / 60) * 10) / 10,
      batches: batchCount,
      keys: keys.map(({ _count, ...key }) => ({ ...key, batches: _count.batches })),
    };
  }

  async createApiBatch(
    apiKey: ApiKeyPrincipal,
    audioId: string,
    phoneNumbers: string[],
    consentConfirmed: boolean,
  ) {
    const asset = await this.prisma.apiAudioAsset.findFirst({
      where: { id: audioId, tenantId: apiKey.tenantId },
      select: { id: true },
    });
    if (!asset) throw new NotFoundException('Audio file not found in this workspace');

    const batch = await this.batches.createBatch(
      apiKey.tenantId,
      apiKey.id,
      phoneNumbers,
      consentConfirmed,
      { apiKeyId: apiKey.id, audioAssetId: asset.id },
    );
    const started = await this.batches.startNext(apiKey.tenantId, batch.id);
    return {
      batchId: started.id,
      status: started.status,
      totalCalls: started.totalCalls,
      createdAt: started.createdAt,
      statusUrl: `/api/v1/call-batches/${started.id}`,
    };
  }

  async getApiBatch(apiKey: ApiKeyPrincipal, batchId: string) {
    const batch = await this.prisma.audioTestBatch.findFirst({
      where: { id: batchId, tenantId: apiKey.tenantId, apiKeyId: apiKey.id },
      include: {
        calls: {
          orderBy: { position: 'asc' },
          include: { events: { orderBy: { createdAt: 'asc' } } },
        },
      },
    });
    if (!batch) throw new NotFoundException('Call batch not found');
    return {
      batchId: batch.id,
      status: batch.status,
      totalCalls: batch.totalCalls,
      createdAt: batch.createdAt,
      startedAt: batch.startedAt,
      completedAt: batch.completedAt,
      calls: batch.calls.map((call) => ({
        phoneNumber: call.phoneNumber,
        status: call.status,
        durationSeconds: call.durationSeconds,
        initiatedAt: call.initiatedAt,
        answeredAt: call.answeredAt,
        endedAt: call.endedAt,
        events: call.events.map((event) => ({
          status: event.eventType,
          detail: event.detail,
          timestamp: event.createdAt,
        })),
      })),
    };
  }

  private validateAudio(file: UploadedAudio): 'mp3' | 'wav' {
    if (!file || !Buffer.isBuffer(file.buffer) || file.size !== file.buffer.length || file.size === 0) {
      throw new BadRequestException('Select a non-empty MP3 or WAV audio file');
    }
    if (file.size > MAX_AUDIO_BYTES) {
      throw new BadRequestException('Audio file must be 25 MB or smaller');
    }
    const isMp3Mime = ['audio/mpeg', 'audio/mp3'].includes(file.mimetype);
    const isWavMime = ['audio/wav', 'audio/x-wav', 'audio/wave', 'audio/vnd.wave'].includes(file.mimetype);
    const isMp3 = isMp3Mime && (
      file.buffer.subarray(0, 3).toString() === 'ID3'
      || (file.buffer[0] === 0xff && (file.buffer[1] & 0xe0) === 0xe0)
    );
    const isWav = isWavMime
      && file.buffer.subarray(0, 4).toString() === 'RIFF'
      && file.buffer.subarray(8, 12).toString() === 'WAVE';
    if (isMp3) return 'mp3';
    if (isWav) return 'wav';
    throw new BadRequestException('Audio content must be a valid MP3 or WAV file');
  }

  private hash(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }
}
