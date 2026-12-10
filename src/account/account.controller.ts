import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Equals, IsBoolean, IsString, MaxLength, MinLength } from 'class-validator';
import type { AccessTokenPayload } from '../auth/auth.types.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { AccountClosureService } from './account-closure.service.js';

class CloseAccountDto {
  @IsString() @MinLength(1) @MaxLength(128) password: string;
  /** The customer ticked "I understand this cannot be undone" */
  @IsBoolean() @Equals(true) confirm: boolean;
}

@Controller('account')
export class AccountController {
  constructor(private readonly closure: AccountClosureService) {}

  @Get('closure-quote')
  quote(@CurrentUser() current: AccessTokenPayload) {
    return this.closure.quote(current.sub);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('close')
  @HttpCode(HttpStatus.OK)
  close(@CurrentUser() current: AccessTokenPayload, @Body() dto: CloseAccountDto) {
    return this.closure.close(current.sub, { by: 'customer', password: dto.password });
  }
}
