import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AudioTestBatchesController } from './audio-test-batches.controller';
import { AudioTestBatchesService } from './audio-test-batches.service';
import { ProvidersController } from './providers.controller';

@Module({
  imports: [PrismaModule],
  controllers: [ProvidersController, AudioTestBatchesController],
  providers: [AudioTestBatchesService],
})
export class ProvidersModule {}
