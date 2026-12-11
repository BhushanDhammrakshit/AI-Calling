import {
  BadRequestException,
  ConflictException,
  Injectable,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { CampaignStatus } from '@prisma/client';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { hasRecordedCallConsent } from '../customers/call-consent';
import { CreateCampaignDto } from './dto/create-campaign.dto';

interface CallJobData {
  callId: string;
  tenantId: string;
  customerId: string;
  customerName: string;
  mobileNumber: string;
  businessName: string;
  language: string;
  script: string;
  pendingAmount: string | null;
  dueDate: string | null;
  customerNotes: string | null;
  paymentStatus: string;
  preferredLanguage: string | null;
}

@Injectable()
export class CampaignsService implements OnModuleDestroy {
  private readonly connection: IORedis;
  private readonly queue: Queue<CallJobData>;

  constructor(private readonly prisma: PrismaService) {
    this.connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    });
    this.queue = new Queue<CallJobData>('campaign-processing', { connection: this.connection });
  }

  async onModuleDestroy() {
    await this.queue.close();
    await this.connection.quit();
  }

  findAll(tenantId: string) {
    return this.prisma.campaign.findMany({
      where: { tenantId },
      include: { _count: { select: { calls: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(tenantId: string, dto: CreateCampaignDto) {
    if (new Set(dto.customerIds).size !== dto.customerIds.length) {
      throw new BadRequestException('Customer IDs must be unique');
    }

    const customers = await this.prisma.customer.findMany({
      where: {
        tenantId,
        id: { in: dto.customerIds },
        archivedAt: null,
      },
    });
    if (customers.length !== dto.customerIds.length) {
      throw new BadRequestException('One or more customers were not found in this workspace');
    }
    if (customers.some((customer) => !hasRecordedCallConsent(customer))) {
      throw new BadRequestException('Every campaign customer must have recorded call consent and must not have opted out');
    }

    return this.prisma.$transaction(async (tx) => {
      const campaign = await tx.campaign.create({
        data: {
          tenantId,
          name: dto.name.trim(),
          script: dto.script.trim(),
          language: dto.language,
        },
      });
      await tx.call.createMany({
        data: customers.map((customer) => ({
          tenantId,
          customerId: customer.id,
          campaignId: campaign.id,
        })),
      });
      return { id: campaign.id, name: campaign.name, status: campaign.status, recipientCount: customers.length };
    });
  }

  async start(tenantId: string, campaignId: string) {
    this.assertCallingWindow();
    this.assertProviderConfiguration();

    const campaign = await this.prisma.campaign.findFirst({
      where: { id: campaignId, tenantId },
      include: { calls: { include: { customer: true } }, tenant: true },
    });
    if (!campaign) throw new BadRequestException('Campaign not found');
    if (campaign.status !== CampaignStatus.DRAFT) {
      throw new ConflictException('Only draft campaigns can be started');
    }
    if (!campaign.calls.length) throw new BadRequestException('Campaign has no recipients');
    if (campaign.calls.some((call) =>
      call.status !== 'QUEUED' || !hasRecordedCallConsent(call.customer)
    )) {
      throw new BadRequestException('A campaign recipient is no longer eligible to be called');
    }

    const updated = await this.prisma.campaign.updateMany({
      where: { id: campaignId, tenantId, status: CampaignStatus.DRAFT },
      data: { status: CampaignStatus.RUNNING },
    });
    if (updated.count !== 1) throw new ConflictException('Campaign has already been started');

    try {
      await this.queue.addBulk(campaign.calls.map((call) => ({
        name: 'place-call',
        data: {
          callId: call.id,
          tenantId,
          customerId: call.customerId,
          customerName: call.customer.customerName,
          mobileNumber: call.customer.mobileNumber,
          businessName: campaign.tenant.name,
          language: campaign.language,
          script: campaign.script,
          pendingAmount: call.customer.pendingAmount?.toString() ?? null,
          dueDate: call.customer.dueDate?.toISOString() ?? null,
          customerNotes: call.customer.customerNotes,
          paymentStatus: call.customer.paymentStatus,
          preferredLanguage: call.customer.preferredLanguage,
        },
        opts: {
          jobId: `call-${call.id}`,
          attempts: 1,
          removeOnComplete: false,
          removeOnFail: false,
        },
      })));
    } catch (error) {
      await this.prisma.campaign.updateMany({
        where: { id: campaignId, tenantId, status: CampaignStatus.RUNNING },
        data: { status: CampaignStatus.DRAFT },
      });
      throw new ServiceUnavailableException('Calls could not be queued. Check Redis and try again.');
    }

    return { id: campaign.id, status: CampaignStatus.RUNNING, queuedCalls: campaign.calls.length };
  }

  private assertCallingWindow() {
    const parts = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
      weekday: 'short',
    }).formatToParts(new Date());
    const hour = Number(parts.find((part) => part.type === 'hour')?.value);
    const weekday = parts.find((part) => part.type === 'weekday')?.value;
    if (weekday === 'Sun' || weekday === 'Sat' || hour < 9 || hour >= 18) {
      throw new BadRequestException('Campaign calls are only allowed Monday to Friday, 9:00 AM–6:00 PM India time');
    }
  }

  private assertProviderConfiguration() {
    const required = [
      'PLIVO_AUTH_ID',
      'PLIVO_AUTH_TOKEN',
      'PLIVO_CALLER_ID',
      'AGENTSTREAM_PUBLIC_URL',
      'AGENTSTREAM_SECRET',
      'SARVAM_API_KEY',
      'PLIVO_CALLBACK_SECRET',
      'API_PUBLIC_URL',
    ];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length) {
      throw new ServiceUnavailableException(`Calling is not configured. Missing environment variables: ${missing.join(', ')}`);
    }
    if (!process.env.AGENTSTREAM_PUBLIC_URL?.startsWith('wss://')) {
      throw new ServiceUnavailableException('AGENTSTREAM_PUBLIC_URL must be a public wss:// URL');
    }
    if ((process.env.AGENTSTREAM_SECRET?.length ?? 0) < 32) {
      throw new ServiceUnavailableException('AGENTSTREAM_SECRET must contain at least 32 characters');
    }
    if ((process.env.PLIVO_CALLBACK_SECRET?.length ?? 0) < 32) {
      throw new ServiceUnavailableException('PLIVO_CALLBACK_SECRET must contain at least 32 characters');
    }
    if (!process.env.API_PUBLIC_URL?.startsWith('https://')) {
      throw new ServiceUnavailableException('API_PUBLIC_URL must be a public https:// URL');
    }
  }
}
