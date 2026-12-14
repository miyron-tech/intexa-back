import { Body, Controller, Get, Headers, HttpCode, Post, Put, Req, type RawBodyRequest } from '@nestjs/common';
import { Equals, IsBoolean, IsDivisibleBy, IsEmail, IsIn, IsInt, IsNotIn, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Public } from '../auth/decorators/public.decorator.js';
import type { AccessTokenPayload } from '../auth/auth.types.js';
import { PaymentsService } from './payments.service.js';
import { CUSTOM_PACKAGE } from './custom-package.js';
import { BLOCKED_COUNTRIES, BLOCKED_COUNTRY_MESSAGE } from './blocked-countries.js';
class BillingDetailsDto {
  @IsOptional() @IsEmail() @Length(3,254) email?: string;
  @IsString() @Length(1,100) firstName: string;
  @IsString() @Length(1,100) lastName: string;
  @IsString() @Length(1,200) addressLine1: string;
  @IsString() @Length(1,100) city: string;
  @Matches(/^[A-Z]{2}$/) @IsNotIn(BLOCKED_COUNTRIES, { message: BLOCKED_COUNTRY_MESSAGE }) countryCode: string;
  @IsString() @Length(1,20) postalCode: string;
}
class CheckoutDto {
  @IsIn(['creator', 'studio', 'custom']) planId: string;
  @ValidateIf((dto: CheckoutDto) => dto.planId === 'custom' || dto.customCredits !== undefined)
  @IsInt() @Min(CUSTOM_PACKAGE.minCredits) @Max(CUSTOM_PACKAGE.maxCredits)
  @IsDivisibleBy(CUSTOM_PACKAGE.stepCredits)
  customCredits?: number;
  /** Second checkbox at the pay button: credits added right away, withdrawal lost for credits used */
  @IsBoolean() @Equals(true, { message: 'Confirm that the credits are added right away and that you lose the right of withdrawal for the credits you use.' })
  waiveWithdrawal: boolean;
  @IsOptional() @IsEmail() @Length(3,254) email?: string;
  @IsString() @Length(1,100) firstName: string;
  @IsString() @Length(1,100) lastName: string;
  @IsString() @Length(1,200) addressLine1: string;
  @IsString() @Length(1,100) city: string;
  @Matches(/^[A-Z]{2}$/) @IsNotIn(BLOCKED_COUNTRIES, { message: BLOCKED_COUNTRY_MESSAGE }) countryCode: string;
  @IsString() @Length(1,20) postalCode: string;
}
@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Post('checkout')
  checkout(@CurrentUser() user: AccessTokenPayload, @Body() dto: CheckoutDto) { return this.payments.checkout(user.sub, dto.planId, dto); }
  @Get()
  list(@CurrentUser() user: AccessTokenPayload) { return this.payments.list(user.sub); }
  @Get('custom-package')
  customPackage() { return this.payments.customPackage(); }
  @Get('billing-profile')
  async profile(@CurrentUser() user: AccessTokenPayload) { return { details: await this.payments.profile(user.sub) }; }
  @Put('billing-profile')
  saveProfile(@CurrentUser() user: AccessTokenPayload, @Body() dto: BillingDetailsDto) { return this.payments.saveProfile(user.sub, dto); }
  @Public() @SkipThrottle() @Post('wemopay/webhook') @HttpCode(200)
  webhook(@Req() req: RawBodyRequest<Request>, @Headers('signature') signature?: string) { return this.payments.webhook(req.rawBody, signature); }
}
