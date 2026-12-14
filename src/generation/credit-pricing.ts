import { LONG_VIDEO_DURATIONS } from './video-plan.js';
import { BadRequestException } from '@nestjs/common';
import type { CreateJobDto } from './dto/create-job.dto.js';
import type { ServiceDefinition, VideoPriceRule } from './services.catalog.js';

export const PRICING_VERSION = 'credits-2026-12-v1';
export const IMAGE_CREDITS = 10;
export const CONTENT_CREDITS = 5;

/**
 * One video price rule, shown on the home page, next to the length slider and charged here:
 * credits = max(minimum, credits per second × length rounded up to the step).
 */
export const VIDEO_PRICING: Record<string, VideoPriceRule> = {
  standard: { creditsPerSecond: 12, stepSeconds: 2, minCredits: 50 },
  premium: { creditsPerSecond: 25, stepSeconds: 2, minCredits: 100 },
};

/** Credits per second by quality, kept for older clients of /generation/pricing */
export const VIDEO_CREDITS: Record<string, number> = Object.fromEntries(
  Object.entries(VIDEO_PRICING).map(([id, rule]) => [id, rule.creditsPerSecond]),
);

export function billedSeconds(duration: number, rule: VideoPriceRule): number {
  return Math.ceil(duration / rule.stepSeconds) * rule.stepSeconds;
}

export function videoCredits(qualityId: string, duration: number): number {
  const rule = VIDEO_PRICING[qualityId];
  if (!rule) throw new BadRequestException('Unknown quality option');
  if (!Number.isInteger(duration) || duration < 2 || duration > 60)
    throw new BadRequestException('Choose a video length between 2 and 60 seconds');
  return Math.max(rule.minCredits, rule.creditsPerSecond * billedSeconds(duration, rule));
}

export function quoteCredits(
  service: ServiceDefinition,
  dto: CreateJobDto,
): number {
  if (dto.outputWidth !== undefined || dto.outputHeight !== undefined) {
    if (service.kind !== 'image' || ![dto.outputWidth, dto.outputHeight].every(n => Number.isInteger(n) && n! >= 256 && n! <= 2048))
      throw new BadRequestException('Choose both image dimensions between 256 and 2048 pixels');
  }
  if (service.kind === 'text') {
    if ((dto.count ?? 1) !== 1 || dto.aspectRatio || dto.videoModel || dto.duration || dto.marketplace)
      throw new BadRequestException('Unsupported content settings');
    return CONTENT_CREDITS;
  }
  if (
    dto.aspectRatio &&
    !service.aspectRatios?.some((r) => r.id === dto.aspectRatio)
  )
    throw new BadRequestException('Unsupported aspect ratio');
  if (dto.marketplace && !service.marketplaces?.some((m) => m.id === dto.marketplace))
    throw new BadRequestException('Unsupported marketplace format');
  if (service.kind === 'video') {
    const option = service.videoModels?.find(
      (m) => m.id === (dto.videoModel ?? service.videoModels?.[0]?.id),
    );
    if (!option) throw new BadRequestException('Unknown quality option');
    return videoCredits(option.id, dto.duration ?? option.durations[0]);
  }
  const count = dto.count ?? service.minOutputs ?? 1;
  if (!Number.isInteger(count) || count < (service.minOutputs ?? 1) || count > service.maxOutputs)
    throw new BadRequestException('Invalid number of variants');
  return IMAGE_CREDITS * count;
}

export function publicService(service: ServiceDefinition) {
  const {
    imageModel: _imageModel,
    presets,
    videoModels,
    ...publicFields
  } = service;
  return {
    ...publicFields,
    creditsPerImage: service.kind === 'text' ? CONTENT_CREDITS : IMAGE_CREDITS,
    pricingVersion: PRICING_VERSION,
    presets: presets.map(({ prompt: _prompt, ...preset }) => preset),
    videoModels: videoModels?.map(
      ({ model: _model, usdPerSecond: _usd, ...option }) => ({
        ...option,
        ...VIDEO_PRICING[option.id],
        totalDurations: LONG_VIDEO_DURATIONS,
        durationPrices: Object.fromEntries(LONG_VIDEO_DURATIONS.map(duration => [duration, videoCredits(option.id, duration)])),
      }),
    ),
  };
}

/** Public price list for the home page: the same numbers the workspace charges */
export function publicPricing(service: ServiceDefinition | undefined) {
  return {
    imageCredits: IMAGE_CREDITS,
    videoCreditsPerSecond: VIDEO_CREDITS,
    video: (service?.videoModels ?? []).map(option => ({
      id: option.id,
      title: option.title,
      resolution: option.resolution,
      ...VIDEO_PRICING[option.id],
    })),
  };
}
