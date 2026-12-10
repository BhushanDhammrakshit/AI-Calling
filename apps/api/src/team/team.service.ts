import { ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInvitationDto } from './dto/create-invitation.dto';

@Injectable()
export class TeamService {
  constructor(private readonly prisma: PrismaService) {}

  findMembers(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId, deletedAt: null },
      select: {
        id: true,
        name: true,
        email: true,
        mobileNumber: true,
        status: true,
        createdAt: true,
        role: { select: { name: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async createInvitation(tenantId: string, dto: CreateInvitationDto) {
    const email = dto.email.trim().toLowerCase();
    const existingUser = await this.prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true },
    });
    if (existingUser) throw new ConflictException('An account with this email already exists');

    const role = await this.prisma.role.findUnique({ where: { name: dto.role } });
    if (!role) throw new ServiceUnavailableException('Team roles are not initialized; run the API seed script');

    const now = new Date();
    const existingInvitation = await this.prisma.teamInvitation.findUnique({
      where: { tenantId_email: { tenantId, email } },
    });
    if (existingInvitation?.acceptedAt) {
      throw new ConflictException('This invitation has already been accepted');
    }
    if (existingInvitation && existingInvitation.expiresAt > now) {
      throw new ConflictException('A valid invitation already exists for this email');
    }

    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const invitation = existingInvitation
      ? await this.prisma.teamInvitation.update({
          where: { id: existingInvitation.id },
          data: {
            roleId: role.id,
            name: dto.name.trim(),
            mobileNumber: dto.mobileNumber,
            tokenHash,
            expiresAt,
            acceptedAt: null,
          },
        })
      : await this.prisma.teamInvitation.create({
          data: {
            tenantId,
            roleId: role.id,
            name: dto.name.trim(),
            email,
            mobileNumber: dto.mobileNumber,
            tokenHash,
            expiresAt,
          },
        });

    const inviteUrl = new URL('/accept-invite', process.env.WEB_PUBLIC_URL ?? 'http://localhost:5173');
    inviteUrl.searchParams.set('token', token);
    return { id: invitation.id, email: invitation.email, role: dto.role, expiresAt, inviteUrl: inviteUrl.toString() };
  }
}
