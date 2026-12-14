import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Transform } from 'class-transformer';
import { Equals, IsBoolean, IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { Public } from '../auth/decorators/public.decorator.js';
import { CONTACT_TOPICS } from '../mail/templates.js';
import { ContactService } from './contact.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ContactDto {
  @Transform(trim) @IsString() @MinLength(1, { message: 'Enter your name' }) @MaxLength(100) name: string;
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Enter a valid email address' }) @MaxLength(320) email: string;
  @IsIn(Object.keys(CONTACT_TOPICS), { message: 'Choose a topic' }) topic: string;
  @Transform(trim) @IsString() @MinLength(20, { message: 'Write at least 20 characters' }) @MaxLength(5000) message: string;
  @IsBoolean() @Equals(true, { message: 'Agree to the Privacy Policy to send your message' }) acceptPrivacy: boolean;
}

@Controller('contact')
export class ContactController {
  constructor(private readonly contact: ContactService) {}

  /** Open to guests; a strict limit per address keeps the form from being used to send mail in bulk */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 10 * 60_000 } })
  @Post()
  @HttpCode(HttpStatus.OK)
  send(@Body() dto: ContactDto) {
    return this.contact.send(dto);
  }
}
