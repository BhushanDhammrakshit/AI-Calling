import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { AudioTestBatchesController } from './audio-test-batches.controller';
import { AudioTestBatchesService } from './audio-test-batches.service';
import { ApiKeyGuard } from './api-key.guard';
import { ApiPlatformService } from './api-platform.service';
import { CustomerCallingApiController, DeveloperApiController } from './api-platform.controller';
import { ProvidersController } from './providers.controller';
import { R2StorageService } from './r2-storage.service';

@Module({
  imports: [PrismaModule],
  controllers: [ProvidersController, AudioTestBatchesController, DeveloperApiController, CustomerCallingApiController],
  providers: [AudioTestBatchesService, ApiPlatformService, ApiKeyGuard, R2StorageService],
})
export class ProvidersModule {}
