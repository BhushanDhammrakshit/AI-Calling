import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UpdateProfileDto } from './dto/update-profile.dto';

@Injectable()
export class ProfileService {
  constructor(private readonly prisma: PrismaService) {}

  async find(tenantId: string, userId: string) {
    const [tenant, user] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId } }),
      this.prisma.user.findFirst({
        where: { id: userId, tenantId, deletedAt: null },
      }),
    ]);
    if (!tenant || !user) throw new NotFoundException('Business profile not found');

    return {
      businessName: tenant.name,
      businessType: tenant.businessType,
      country: tenant.country,
      preferredLanguage: tenant.preferredLanguage,
      sttLanguageCode: tenant.sttLanguageCode,
      ownerName: user.name,
      ownerEmail: user.email,
      ownerMobile: user.mobileNumber ?? '',
    };
  }

  async update(tenantId: string, userId: string, dto: UpdateProfileDto) {
    const normalizedEmail = dto.ownerEmail.trim().toLowerCase();
    const conflictingUser = await this.prisma.user.findFirst({
      where: {
        tenantId,
        email: normalizedEmail,
        id: { not: userId },
        deletedAt: null,
      },
      select: { id: true },
    });
    if (conflictingUser) throw new ConflictException('A team member already uses this email');

    await this.prisma.$transaction([
      this.prisma.tenant.update({
        where: { id: tenantId },
        data: {
          name: dto.businessName.trim(),
          businessType: dto.businessType.trim(),
          country: dto.country.trim(),
          preferredLanguage: dto.preferredLanguage,
          sttLanguageCode: dto.sttLanguageCode,
        },
      }),
      this.prisma.user.update({
        where: { id: userId },
        data: {
          name: dto.ownerName.trim(),
          email: normalizedEmail,
          mobileNumber: dto.ownerMobile.trim(),
        },
      }),
    ]);

    return this.find(tenantId, userId);
  }
}
