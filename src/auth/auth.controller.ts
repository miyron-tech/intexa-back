import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { toUserResponse } from '../users/user.response.js';
import { UsersService } from '../users/users.service.js';
import { PasswordResetService } from './password-reset.service.js';
import { ChangeEmailDto, ChangePasswordDto, EmailTokenDto, ForgotPasswordDto, ResetPasswordDto } from './dto/credentials.dto.js';
import { EmailChangeService } from './email-change.service.js';
import { EmailVerificationService } from './email-verification.service.js';
import { AuthService } from './auth.service.js';
import type { AccessTokenPayload } from './auth.types.js';
import { CurrentUser } from './decorators/current-user.decorator.js';
import { Public } from './decorators/public.decorator.js';
import { LoginDto, RegisterDto } from './dto/credentials.dto.js';
import { RefreshDto } from './dto/refresh.dto.js';

// Строже глобального лимита: защита от перебора паролей
const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly passwordReset: PasswordResetService,
    private readonly emailVerification: EmailVerificationService,
    private readonly emailChange: EmailChangeService,
    private readonly users: UsersService,
  ) {}

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  forgotPassword(@Body() dto: ForgotPasswordDto) { return this.passwordReset.request(dto.email); }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(@Body() dto: ResetPasswordDto) { return this.passwordReset.reset(dto.token, dto.password); }

  /** Token alone is enough: the link may be opened on a device where the user is not signed in. */
  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  verifyEmail(@Body() dto: EmailTokenDto) { return this.emailVerification.verify(dto.token); }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  resendVerification(@CurrentUser() current: AccessTokenPayload) { return this.emailVerification.resend(current.sub); }

  @Throttle(AUTH_THROTTLE)
  @Post('change-email')
  @HttpCode(HttpStatus.OK)
  changeEmail(@CurrentUser() current: AccessTokenPayload, @Body() dto: ChangeEmailDto) {
    return this.emailChange.request(current.sub, dto.newEmail, dto.password);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() current: AccessTokenPayload,
    @Body() dto: ChangePasswordDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return { tokens: await this.auth.changePassword(current.sub, dto.currentPassword, dto.newPassword, { userAgent }) };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('confirm-email-change')
  @HttpCode(HttpStatus.OK)
  confirmEmailChange(@Body() dto: EmailTokenDto) { return this.emailChange.confirm(dto.token); }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    const { user, tokens } = await this.auth.register(dto.email, dto.password, {
      userAgent,
    });
    return { user: toUserResponse(user), tokens };
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    const { user, tokens } = await this.auth.login(dto.email, dto.password, {
      userAgent,
    });
    return { user: toUserResponse(user), tokens };
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() dto: RefreshDto,
    @Headers('user-agent') userAgent?: string,
  ) {
    return { tokens: await this.auth.refresh(dto.refreshToken, { userAgent }) };
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@CurrentUser() current: AccessTokenPayload) {
    await this.auth.logout(current.sid);
  }

  @Post('logout-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logoutAll(@CurrentUser() current: AccessTokenPayload) {
    await this.auth.revokeAllSessions(current.sub);
  }

  @Get('me')
  async me(@CurrentUser() current: AccessTokenPayload) {
    const user = await this.users.findById(current.sub);
    if (!user) throw new NotFoundException('User not found');
    return toUserResponse(user);
  }
}
