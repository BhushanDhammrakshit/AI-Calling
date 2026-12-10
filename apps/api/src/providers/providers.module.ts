import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ProvidersController } from './providers.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ProvidersController],
})
export class ProvidersModule {}
