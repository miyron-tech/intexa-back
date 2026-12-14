import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

const normalizeEmail = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export class RegisterDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(320)
  email: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(128, { message: 'Password must be no more than 128 characters' })
  @Matches(/[A-Za-zА-Яа-яЁё]/, { message: 'Password must include a letter' })
  @Matches(/\d/, { message: 'Password must include a number' })
  password: string;
}

export class LoginDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(320)
  email: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;
}

export class ForgotPasswordDto {
  @Transform(normalizeEmail) @IsEmail() @MaxLength(320) email: string;
}
export class ResetPasswordDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) token: string;
  @IsString() @MinLength(8) @MaxLength(128)
  @Matches(/[A-Za-zА-Яа-яЁё]/) @Matches(/\d/) password: string;
}
export class ChangePasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) currentPassword: string;

  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(128, { message: 'Password must be no more than 128 characters' })
  @Matches(/[A-Za-zА-Яа-яЁё]/, { message: 'Password must include a letter' })
  @Matches(/\d/, { message: 'Password must include a number' })
  newPassword: string;
}
export class EmailTokenDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{43}$/) token: string;
}
export class ChangeEmailDto {
  @Transform(normalizeEmail)
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(320)
  newEmail: string;

  @IsString() @MinLength(1) @MaxLength(128) password: string;
}
