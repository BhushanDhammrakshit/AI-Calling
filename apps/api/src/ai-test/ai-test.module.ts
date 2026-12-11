import { Module } from '@nestjs/common';
import { AiTestController } from './ai-test.controller';
import { AiTestService } from './ai-test.service';

@Module({
  controllers: [AiTestController],
  providers: [AiTestService],
})
export class AiTestModule {}
