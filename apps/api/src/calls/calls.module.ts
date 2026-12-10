import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { CallsController } from './calls.controller';

@Module({
  imports: [PrismaModule],
  controllers: [CallsController],
})
export class CallsModule {}
