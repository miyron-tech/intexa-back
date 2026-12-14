import { BadRequestException } from '@nestjs/common';

/**
 * Custom credits: the customer picks a number of credits and pays by the same discount steps as the packages.
 * Below the smallest package the base price applies; from each package size on, that package's price per credit.
 * 1,000 credits cost what Creator costs, 3,000 what Studio costs, and buying more never costs more per credit.
 */
export const CUSTOM_PACKAGE = {
  minCredits: 250,
  maxCredits: 25_000,
  stepCredits: 50,
  defaultCredits: 1_000,
  /** $0.020 per credit below the first package */
  baseCentsPerCredit: 2,
};

export type PackageTier = { id: string; name: string; credits: number; cents: number };

/** Paid packages as discount steps, smallest first */
export function tiersFrom(plans: { id: string; name: string; credits: number; monthly_cents: number }[]): PackageTier[] {
  return plans
    .filter(plan => plan.monthly_cents > 0 && plan.credits > 0)
    .map(plan => ({ id: plan.id, name: plan.name, credits: plan.credits, cents: plan.monthly_cents }))
    .sort((a, b) => a.credits - b.credits);
}

/** Price in cents, rounded to the cent: the same formula runs in the browser */
export function customPriceCents(credits: number, tiers: PackageTier[]): number {
  const tier = [...tiers].reverse().find(item => credits >= item.credits);
  return tier
    ? Math.round((credits * tier.cents) / tier.credits)
    : credits * CUSTOM_PACKAGE.baseCentsPerCredit;
}

export function quoteCustomPackage(credits: unknown, tiers: PackageTier[]) {
  if (typeof credits !== 'number' || !Number.isSafeInteger(credits)
    || credits < CUSTOM_PACKAGE.minCredits || credits > CUSTOM_PACKAGE.maxCredits
    || credits % CUSTOM_PACKAGE.stepCredits !== 0) {
    throw new BadRequestException(
      `Choose from ${CUSTOM_PACKAGE.minCredits.toLocaleString('en-US')} to ${CUSTOM_PACKAGE.maxCredits.toLocaleString('en-US')} credits in steps of ${CUSTOM_PACKAGE.stepCredits}.`,
    );
  }
  return { id: 'custom', name: 'Custom credits', monthly_cents: customPriceCents(credits, tiers), credits };
}
