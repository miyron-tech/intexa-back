import { Module } from '@nestjs/common';
import { GenerationModule } from '../generation/generation.module.js';
import { AccountClosureService } from './account-closure.service.js';
import { AccountController } from './account.controller.js';

@Module({
  imports: [GenerationModule],
  controllers: [AccountController],
  providers: [AccountClosureService],
  exports: [AccountClosureService],
})
export class AccountModule {}
