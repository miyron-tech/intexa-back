// Email markup approved in the "Intexa Email Templates" design review.
// Table layout + inline styles so it renders in Gmail, Outlook and Apple Mail.

export const company = {
  name: 'Intexa Group UAB',
  code: '307638275',
  address:
    'Vištyčio g. 43A, Kybartai, LT-70428, Vilkaviškio r. sav., Lithuania',
  email: 'support@intexa-ai.com',
  phone: '+371 2671 6912',
};

/** Version of Terms / Refund Policy attached to order confirmations. Bump together with the PDFs in ./legal. */
export const LEGAL_VERSION = '2026-12-11';
const LEGAL_VERSION_LABEL = '11 December 2026';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface WelcomeData {
  site: string;
  email: string;
  creditBalance: number;
}

export interface OrderData {
  site: string;
  email: string;
  orderId: string;
  date: string;
  withdrawUntil: string;
  plan: string;
  credits: number;
  price: string;
  balance: number;
  method: string;
  /** The customer ticked at checkout: add the credits right away, withdrawal lost for credits used */
  waived: boolean;
}

const C = {
  paper: '#f5f3ee',
  card: '#fbfaf6',
  ink: '#20211f',
  muted: '#75766d',
  line: '#ddddd4',
  lime: '#eaff82',
  limeInk: '#242820',
  dark: '#292e24',
  darkMuted: '#b3baa7',
  darkLine: '#444c3b',
  domain: '#858f74',
};
const F = `'Geist',Helvetica,Arial,sans-serif`;
const M = `'Geist Mono',Menlo,Consolas,monospace`;

const esc = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const num = (value: number) => value.toLocaleString('en-US');

const shell = (preheader: string, inner: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400&display=swap" rel="stylesheet">
<style>body{margin:0;padding:0;background:${C.paper}}a{color:${C.ink}}@media (max-width:620px){.px{padding-left:22px!important;padding-right:22px!important}.h1{font-size:38px!important;line-height:1.08!important}.stack{display:block!important;width:100%!important}.stack-gap{padding-top:10px!important}.big{font-size:40px!important}.fact-k,.fact-v{display:block!important;width:auto!important;text-align:left!important}.fact-k{padding-bottom:0!important}.fact-v{padding-top:2px!important;border-top:0!important}}</style></head>
<body style="margin:0;padding:0;background:${C.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${preheader}&#8199;&#65279;&#847;&#8199;&#65279;&#847;&#8199;&#65279;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};"><tr><td align="center" style="padding:28px 12px 40px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;font-family:${F};color:${C.ink};">
${inner}
</table></td></tr></table></body></html>`;

const topBar = (site: string, label: string) => `<tr><td class="px" style="padding:0 36px 26px;border-bottom:1px solid ${C.line};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${F};font-size:24px;font-weight:650;letter-spacing:-1.3px;color:${C.ink};"><a href="${site}" style="color:${C.ink};text-decoration:none;">intexa-ai<span style="color:${C.domain};font-size:17px;letter-spacing:-.5px;">.com</span></a></td>
<td align="right" style="font-family:${M};font-size:10px;letter-spacing:.9px;color:${C.muted};text-transform:uppercase;"><span style="display:inline-block;width:6px;height:6px;border-radius:6px;background:#c8d86a;vertical-align:middle;margin-right:7px;"></span>${label}</td>
</tr></table></td></tr>`;

const kicker = (t: string) =>
  `<div style="font-family:${M};font-size:10px;letter-spacing:.9px;color:${C.muted};text-transform:uppercase;margin:0 0 18px;">${t}</div>`;
const button = (href: string, text: string) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:50px;background:${C.lime};"><a href="${href}" style="display:inline-block;padding:16px 26px;font-family:${F};font-size:14px;font-weight:600;color:${C.limeInk};text-decoration:none;border-radius:50px;">${text}&nbsp;&nbsp;&nbsp;↗</a></td></tr></table>`;
const p = (t: string) =>
  `<p style="margin:0 0 16px;font-family:${F};font-size:15px;line-height:1.7;color:${C.ink};">${t}</p>`;
const muted = (t: string) =>
  `<p style="margin:0 0 12px;font-family:${F};font-size:13px;line-height:1.7;color:${C.muted};">${t}</p>`;
const h2 = (t: string) =>
  `<h2 style="margin:0 0 12px;font-family:${F};font-size:20px;font-weight:550;letter-spacing:-.5px;color:${C.ink};">${t}</h2>`;
const mailLink = (color = C.ink) =>
  `<a href="mailto:${company.email}" style="color:${color};">${company.email}</a>`;

const footer = (site: string, reason: string) => `<tr><td class="px" style="padding:30px 36px 0;border-top:1px solid ${C.line};">
<p style="margin:0 0 14px;font-family:${F};font-size:12px;line-height:1.8;">
${[
  ['Terms', '/legal/terms'],
  ['Privacy', '/legal/privacy'],
  ['Refunds & withdrawal', '/legal/refunds'],
  ['Acceptable use', '/legal/acceptable-use'],
]
  .map(
    ([t, h]) =>
      `<a href="${site}${h}" style="color:${C.muted};text-decoration:underline;margin-right:14px;">${t}</a>`,
  )
  .join('')}</p>
<p style="margin:0 0 6px;font-family:${F};font-size:12px;line-height:1.7;color:${C.muted};">${company.name} · Company code ${company.code}<br>${company.address}<br><a href="tel:${company.phone.replace(/[^\d+]/g, '')}" style="color:${C.muted};">${company.phone}</a> · ${mailLink(C.muted)}</p>
<p style="margin:14px 0 0;font-family:${M};font-size:9px;letter-spacing:.8px;color:#9a9e90;text-transform:uppercase;">${reason}</p>
</td></tr>`;

const textFooter = (site: string) => `--
${company.name} · Company code ${company.code}
${company.address}
${company.phone} · ${company.email}
Terms: ${site}/legal/terms · Privacy: ${site}/legal/privacy · Refunds: ${site}/legal/refunds`;

export function welcomeEmail(d: WelcomeData): RenderedEmail {
  const step = (n: string, title: string, text: string) =>
    `<tr><td valign="top" style="padding:14px 0;border-top:1px solid ${C.line};width:44px;font-family:${M};font-size:11px;color:#8b907c;">${n}</td><td style="padding:14px 0;border-top:1px solid ${C.line};"><div style="font-family:${F};font-size:15px;font-weight:600;letter-spacing:-.3px;margin-bottom:3px;">${title}</div><div style="font-family:${F};font-size:13px;line-height:1.6;color:${C.muted};">${text}</div></td></tr>`;
  const html = shell(
    'Your account is ready. Describe an idea and meet your first image or video.',
    `
${topBar(d.site, 'Account created')}
<tr><td class="px" style="padding:44px 36px 8px;">
${kicker('Welcome to the studio')}
<h1 class="h1" style="margin:0 0 22px;font-family:${F};font-size:48px;line-height:1.04;font-weight:500;letter-spacing:-2.6px;color:${C.ink};">Imagine it.<br>Make it <span style="background:${C.lime};padding:0 6px;border-radius:6px;">real.</span></h1>
${p(`Your intexa-ai.com account for <b style="font-weight:600;">${esc(d.email)}</b> is ready. Describe what you want to see, choose a format, and bring the idea in your head into the world.`)}
<div style="height:10px"></div>${button(`${d.site}/dashboard`, 'Open your workspace')}
</td></tr>
<tr><td class="px" style="padding:40px 36px 10px;">
${kicker('Three simple steps')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${step('01', 'Start with a spark', 'Describe what you want to see. A few words or a detailed vision.')}
${step('02', 'Make it your own', 'Choose image or video, a style and an aspect ratio.')}
${step('03', 'Meet your creation', 'Find your favorite and build on the idea in your next project.')}
</table></td></tr>
<tr><td class="px" style="padding:26px 36px 36px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eceee5;border-radius:12px;"><tr><td style="padding:22px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td class="stack" valign="top"><div style="font-family:${M};font-size:10px;letter-spacing:.9px;color:${C.muted};text-transform:uppercase;margin-bottom:8px;">Your credit balance</div><div style="font-family:${F};font-size:34px;font-weight:450;letter-spacing:-1.6px;">${num(d.creditBalance)} <span style="font-size:16px;letter-spacing:0;">credits</span></div></td>
<td class="stack stack-gap" valign="top" style="width:55%;font-family:${F};font-size:13px;line-height:1.65;color:${C.muted};">Credits power every generation: 10 credits per image, video from 10 credits per second. You always see the price before you start. To top up, reply to this email.</td>
</tr></table></td></tr></table>
</td></tr>
<tr><td class="px" style="padding:0 36px 30px;">
${muted(`Didn’t create this account? Write to ${mailLink()} and we’ll close it.`)}
</td></tr>
${footer(d.site, 'You receive this service email because an account was created with this address.')}
`,
  );
  const text = `Imagine it. Make it real.

Your intexa-ai.com account for ${d.email} is ready. Describe what you want to see, choose a format, and bring the idea in your head into the world.

Open your workspace: ${d.site}/dashboard

Three simple steps
01 Start with a spark: describe what you want to see.
02 Make it your own: choose image or video, a style and an aspect ratio.
03 Meet your creation: find your favorite and build on the idea.

Your credit balance: ${num(d.creditBalance)} credits
Credits power every generation: 10 credits per image, video from 10 credits per second. You always see the price before you start. To top up, reply to this email.

Didn’t create this account? Write to ${company.email} and we’ll close it.

${textFooter(d.site)}`;
  return { subject: 'Welcome to intexa-ai.com', html, text };
}

/** Confirms on a durable medium the consent given at checkout (Directive 2011/83/EU, Article 16(m)) */
function withdrawalNote(waived: boolean): string {
  return waived
    ? 'At checkout you asked us to add the credits right away and confirmed that you lose the right of withdrawal for the credits you use. If you withdraw, we refund the credits you have not used.'
    : 'If you withdraw, we refund the credits you have not used. Credits you have used are not refunded under the right of withdrawal.';
}

export function orderEmail(d: OrderData): RenderedEmail {
  const credits = num(d.credits);
  const row = (k: string, v: string, strong = false) =>
    `<tr><td style="padding:9px 0;border-top:1px solid ${C.darkLine};font-family:${F};font-size:13px;color:${C.darkMuted};">${k}</td><td align="right" style="padding:9px 0;border-top:1px solid ${C.darkLine};font-family:${F};font-size:13px;color:#f4f6ec;${strong ? 'font-weight:600;' : ''}">${v}</td></tr>`;
  const good = [
    ['Credits don’t expire', 'Purchased credits stay on your balance until you use them.'],
    ['Failed generations are free', 'If a generation fails, its credits return to your balance automatically.'],
    ['Your contract terms', `The Terms of Service and Refund & Withdrawal Policy (version of ${LEGAL_VERSION_LABEL}) are attached to this email.`],
  ];
  const html = shell(
    `${credits} credits added to your balance. Order ${d.orderId}.`,
    `
${topBar(d.site, 'Order confirmation')}
<tr><td class="px" style="padding:44px 36px 6px;">
${kicker(`Order ${d.orderId}`)}
<h1 class="h1" style="margin:0 0 20px;font-family:${F};font-size:48px;line-height:1.04;font-weight:500;letter-spacing:-2.6px;">${credits} credits<br><span style="color:#84877a;">are ready.</span></h1>
${p('Thank you for your purchase. This email confirms your order and is your record of the contract. Please keep it.')}
</td></tr>
<tr><td class="px" style="padding:14px 36px 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.dark};border-radius:14px;"><tr><td style="padding:26px 26px 18px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${F};font-size:22px;font-weight:500;letter-spacing:-.8px;color:#f4f6ec;">${esc(d.plan)}</td>
<td align="right"><span style="font-family:${M};font-size:9px;letter-spacing:.6px;color:${C.lime};border:1px solid #eaff8240;background:#eaff821a;border-radius:20px;padding:5px 9px;">PAID</span></td>
</tr></table>
<div class="big" style="font-family:${F};font-size:48px;font-weight:450;letter-spacing:-2.4px;color:#f4f6ec;margin:18px 0 2px;">${d.price}</div>
<div style="font-family:${F};font-size:12px;color:${C.darkMuted};margin-bottom:18px;">One-time credit package · no subscription</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${row('Credits', credits)}
${row('Order date', d.date)}
${row('Payment method', esc(d.method))}
${row('Price', d.price)}
${row('VAT', 'Not charged¹')}
${row('Total paid', d.price, true)}
</table>
<div style="font-family:${F};font-size:11px;line-height:1.6;color:${C.darkMuted};margin-top:12px;">¹ ${company.name} is not registered for VAT.</div>
</td></tr>
<tr><td style="padding:16px 26px;border-top:1px solid ${C.darkLine};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td style="font-family:${M};font-size:10px;letter-spacing:.9px;color:${C.darkMuted};text-transform:uppercase;">New balance</td>
<td align="right" style="font-family:${F};font-size:15px;color:${C.lime};font-weight:600;">✧ ${num(d.balance)} credits</td>
</tr></table></td></tr></table>
</td></tr>
<tr><td class="px" style="padding:26px 36px 8px;">${button(`${d.site}/dashboard`, 'Start creating')}</td></tr>

<tr><td class="px" style="padding:34px 36px 6px;">
${h2('Your 14-day right of withdrawal')}
${p(`You can withdraw from this purchase until <b style="font-weight:600;">${d.withdrawUntil}</b> without giving a reason.`)}
${p(withdrawalNote(d.waived))}
${p(`To withdraw, email ${mailLink()} with your order number, or use the model withdrawal form below. We refund within 14 days, to the payment method you used.`)}
</td></tr>

<tr><td class="px" style="padding:10px 36px 6px;">
${h2('Good to know')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${good.map(([t, text]) => `<tr><td valign="top" style="padding:10px 12px 10px 0;width:16px;color:#7b8a61;font-family:${F};font-size:14px;">✓</td><td style="padding:10px 0;font-family:${F};font-size:13px;line-height:1.6;color:${C.muted};"><b style="color:${C.ink};font-weight:600;">${t}.</b> ${text}</td></tr>`).join('')}
</table></td></tr>

<tr><td class="px" style="padding:22px 36px 34px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px dashed #c9cbbd;border-radius:12px;"><tr><td style="padding:20px 22px;font-family:${F};font-size:12px;line-height:1.75;color:${C.muted};">
<div style="font-family:${M};font-size:10px;letter-spacing:.9px;text-transform:uppercase;margin-bottom:10px;">Model withdrawal form</div>
(Complete and return this form only if you wish to withdraw from the contract.)<br><br>
To: ${company.name}, ${company.address}, ${company.email}<br>
I hereby give notice that I withdraw from my contract for the provision of the following service: credit package ${esc(d.plan)}, order ${d.orderId}<br>
Ordered on: ${d.date.split(',')[0]}<br>
Name of consumer: ______________________<br>
Address of consumer: ______________________<br>
Signature (only if this form is sent on paper): ____________<br>
Date: ____________
</td></tr></table>
</td></tr>
${footer(d.site, 'This email confirms your purchase on a durable medium, as required by EU consumer law.')}
`,
  );
  const text = `Order ${d.orderId}: ${credits} credits are ready.

Thank you for your purchase. This email confirms your order and is your record of the contract. Please keep it.

Package: ${d.plan} (one-time credit package, no subscription)
Credits: ${credits}
Order date: ${d.date}
Payment method: ${d.method}
Price: ${d.price}
VAT: not charged (${company.name} is not registered for VAT)
Total paid: ${d.price}
New balance: ${num(d.balance)} credits

Start creating: ${d.site}/dashboard

YOUR 14-DAY RIGHT OF WITHDRAWAL
You can withdraw from this purchase until ${d.withdrawUntil} without giving a reason.
${withdrawalNote(d.waived)}
To withdraw, email ${company.email} with your order number, or use the model withdrawal form below. We refund within 14 days, to the payment method you used.

GOOD TO KNOW
- ${good.map(([t, text]) => `${t}. ${text}`).join('\n- ')}

MODEL WITHDRAWAL FORM
(Complete and return this form only if you wish to withdraw from the contract.)
To: ${company.name}, ${company.address}, ${company.email}
I hereby give notice that I withdraw from my contract for the provision of the following service: credit package ${d.plan}, order ${d.orderId}
Ordered on: ${d.date.split(',')[0]}
Name of consumer:
Address of consumer:
Signature (only if this form is sent on paper):
Date:

${textFooter(d.site)}`;
  return {
    subject: `Order ${d.orderId} confirmed: ${credits} credits`,
    html,
    text,
  };
}

// ── Account and billing notices ───────────────────────────────────────────────
// One layout for every account, security and billing notice: headline, action, a facts card
// (expiry, time of change…), an optional "wasn't you?" box, then the shared footer.

const hl = (t: string) =>
  `<span style="background:${C.lime};padding:0 6px;border-radius:6px;">${t}</span>`;

const factsCard = (rows: [string, string][]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eceee5;border-radius:12px;"><tr><td style="padding:10px 24px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${rows
  .map(
    ([k, v], i) =>
      `<tr><td class="fact-k" valign="top" style="padding:12px 12px 12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${M};font-size:10px;letter-spacing:.9px;line-height:1.9;color:${C.muted};text-transform:uppercase;white-space:nowrap;">${k}</td><td class="fact-v" align="right" style="padding:12px 0;${i ? `border-top:1px solid ${C.line};` : ''}font-family:${F};font-size:14px;font-weight:600;line-height:1.5;color:${C.ink};word-break:break-word;">${v}</td></tr>`,
  )
  .join('')}
</table></td></tr></table>`;

const alertBox = (title: string, text: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px dashed #c9cbbd;border-radius:12px;"><tr><td style="padding:20px 22px;">
<div style="font-family:${F};font-size:15px;font-weight:600;letter-spacing:-.3px;color:${C.ink};margin-bottom:6px;">${title}</div>
<div style="font-family:${F};font-size:13px;line-height:1.7;color:${C.muted};">${text}</div>
</td></tr></table>`;

/** HTML fragment → plain text for the text/plain part */
const plain = (html: string) =>
  html
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, (_, href: string, label: string) =>
      href.startsWith('mailto:') || href === label ? label : `${label} (${href})`,
    )
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');

interface AccountEmailParts {
  site: string;
  subject: string;
  preheader: string;
  label: string;
  kicker: string;
  /** HTML; may contain <br> and hl() */
  title: string;
  /** HTML paragraphs; interpolated values must be escaped */
  intro: string[];
  action?: { href: string; text: string };
  facts: [string, string][];
  alert?: { title: string; text: string };
  notes?: string[];
  reason: string;
}

function accountEmail(d: AccountEmailParts): RenderedEmail {
  const site = esc(d.site);
  const href = d.action && esc(d.action.href);
  const html = shell(
    esc(d.preheader),
    `
${topBar(site, d.label)}
<tr><td class="px" style="padding:44px 36px 8px;">
${kicker(d.kicker)}
<h1 class="h1" style="margin:0 0 22px;font-family:${F};font-size:48px;line-height:1.04;font-weight:500;letter-spacing:-2.6px;color:${C.ink};">${d.title}</h1>
${d.intro.map(p).join('')}
${d.action ? `<div style="height:10px"></div>${button(href!, d.action.text)}` : ''}
</td></tr>
<tr><td class="px" style="padding:30px 36px 0;">${factsCard(d.facts)}</td></tr>
${d.alert ? `<tr><td class="px" style="padding:16px 36px 0;">${alertBox(d.alert.title, d.alert.text)}</td></tr>` : ''}
<tr><td class="px" style="padding:28px 36px 30px;">
${(d.notes ?? []).map(muted).join('')}
${d.action ? muted(`If the button does not work, open this link:<br><a href="${href}" style="word-break:break-all;color:${C.muted};">${href}</a>`) : ''}
</td></tr>
${footer(site, d.reason)}
`,
  );
  const text = [
    plain(d.title).replace(/\n/g, ' '),
    ...d.intro.map(plain),
    d.action && `${d.action.text}: ${d.action.href}`,
    d.facts.map(([k, v]) => `${k}: ${plain(v)}`).join('\n'),
    d.alert && `${d.alert.title}\n${plain(d.alert.text)}`,
    ...(d.notes ?? []).map(plain),
    textFooter(d.site),
  ]
    .filter(Boolean)
    .join('\n\n');
  return { subject: d.subject, html, text };
}

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
const b = (t: string) => `<b style="font-weight:600;">${esc(t)}</b>`;

export interface LinkData {
  site: string;
  email: string;
  url: string;
  /** Formatted date and time the link stops working, e.g. "11 December 2026, 14:05 EET" */
  expiresAt: string;
}

export function verificationEmail(d: LinkData & { ttlHours: number }): RenderedEmail {
  return accountEmail({
    site: d.site,
    subject: 'Confirm your email for intexa-ai.com',
    preheader: `Confirm your email address. The link is valid for ${plural(d.ttlHours, 'hour')}.`,
    label: 'Confirm your email',
    kicker: 'One last step',
    title: `Confirm your<br>${hl('email.')}`,
    intro: [
      `Thanks for creating an intexa-ai.com account. Please confirm that ${b(d.email)} is your address, so we can keep your account secure and send you order receipts.`,
    ],
    action: { href: d.url, text: 'Confirm my email' },
    facts: [
      ['Link valid for', `${plural(d.ttlHours, 'hour')} · one use`],
      ['Expires', esc(d.expiresAt)],
    ],
    notes: [
      `Link expired? Sign in and request a new one on your <a href="${esc(d.site)}/dashboard/account" style="color:${C.muted};">account page</a>.`,
      `Didn’t create this account? Ignore this email and the address won’t be confirmed, or write to ${mailLink(C.muted)}.`,
    ],
    reason: 'You receive this email because an account was created with this address.',
  });
}

export function passwordResetEmail(d: LinkData & { ttlMinutes: number }): RenderedEmail {
  return accountEmail({
    site: d.site,
    subject: 'Reset your intexa-ai.com password',
    preheader: `Set a new password. The link is valid for ${plural(d.ttlMinutes, 'minute')}.`,
    label: 'Account security',
    kicker: 'Password reset',
    title: `Reset your<br>${hl('password.')}`,
    intro: [
      `We received a request to reset the password for ${b(d.email)}. Use the button below to set a new password.`,
    ],
    action: { href: d.url, text: 'Set a new password' },
    facts: [
      ['Link valid for', `${plural(d.ttlMinutes, 'minute')} · one use`],
      ['Expires', esc(d.expiresAt)],
    ],
    notes: [
      `Link expired? Request a new one at <a href="${esc(d.site)}/forgot-password" style="color:${C.muted};">${esc(d.site)}/forgot-password</a>.`,
      'Didn’t request this? Ignore this email. Your password stays unchanged.',
    ],
    reason: 'A security notification for your intexa-ai.com account.',
  });
}

export function passwordChangedEmail(d: { site: string; email: string; changedAt: string }): RenderedEmail {
  const site = esc(d.site);
  return accountEmail({
    site: d.site,
    subject: 'Your password was changed',
    preheader: `Your password was changed on ${d.changedAt}.`,
    label: 'Account security',
    kicker: 'Security notice',
    title: 'Password<br>updated.',
    intro: [
      `The password for ${b(d.email)} was changed. For your safety, other signed-in devices were signed out. Use your new password next time you sign in.`,
    ],
    action: { href: `${d.site}/login`, text: 'Sign in' },
    facts: [
      ['Account', esc(d.email)],
      ['Changed at', esc(d.changedAt)],
    ],
    alert: {
      title: 'Didn’t change your password?',
      text: `Someone else may have access to your account. Reset your password right away at <a href="${site}/forgot-password" style="color:${C.ink};">${site}/forgot-password</a> and contact our support team at ${mailLink()}.`,
    },
    reason: 'A security notification for your intexa-ai.com account.',
  });
}

export function emailChangeConfirmEmail(
  d: LinkData & { oldEmail: string; ttlHours: number },
): RenderedEmail {
  return accountEmail({
    site: d.site,
    subject: 'Confirm your new email for intexa-ai.com',
    preheader: `Confirm this address to finish the change. The link is valid for ${plural(d.ttlHours, 'hour')}.`,
    label: 'Email change',
    kicker: 'Confirm new address',
    title: `Confirm your<br>${hl('new email.')}`,
    intro: [
      `You asked to change the email of your intexa-ai.com account from ${b(d.oldEmail)} to ${b(d.email)}. Confirm this address to finish the change.`,
    ],
    action: { href: d.url, text: 'Confirm new email' },
    facts: [
      ['New email', esc(d.email)],
      ['Link valid for', `${plural(d.ttlHours, 'hour')} · one use`],
      ['Expires', esc(d.expiresAt)],
    ],
    notes: [
      'Until you confirm, you keep signing in with your current email.',
      `Didn’t request this? Ignore this email: the account email stays unchanged. Questions? Write to ${mailLink(C.muted)}.`,
    ],
    reason: 'You receive this email because this address was entered as the new email of an intexa-ai.com account.',
  });
}

export function emailChangeNoticeEmail(d: {
  site: string;
  oldEmail: string;
  newEmail: string;
  requestedAt: string;
}): RenderedEmail {
  const site = esc(d.site);
  return accountEmail({
    site: d.site,
    subject: 'Email change requested for your intexa-ai.com account',
    preheader: `A request to change your account email to ${d.newEmail}.`,
    label: 'Account security',
    kicker: 'Security notice',
    title: 'Email change<br>requested.',
    intro: [
      `We received a request to change the email of your intexa-ai.com account from ${b(d.oldEmail)} to ${b(d.newEmail)}. We sent a confirmation link to the new address. The change takes effect only after it is confirmed.`,
    ],
    action: { href: `${d.site}/dashboard/account`, text: 'Review your account' },
    facts: [
      ['Current email', esc(d.oldEmail)],
      ['New email', esc(d.newEmail)],
      ['Requested at', esc(d.requestedAt)],
    ],
    alert: {
      title: 'Wasn’t you?',
      text: `Contact our support team right away at ${mailLink()} so we can protect your account. We also recommend that you <a href="${site}/forgot-password" style="color:${C.ink};">reset your password</a>.`,
    },
    reason: 'A security notification for your intexa-ai.com account.',
  });
}

export function emailChangedEmail(d: { site: string; oldEmail: string; newEmail: string; changedAt: string }): RenderedEmail {
  const site = esc(d.site);
  return accountEmail({
    site: d.site,
    subject: 'Your email was changed',
    preheader: `Your intexa-ai.com account email is now ${d.newEmail}.`,
    label: 'Account security',
    kicker: 'Security notice',
    title: 'Your email<br>was changed.',
    intro: [
      `The email of your intexa-ai.com account was changed from ${b(d.oldEmail)} to ${b(d.newEmail)}. From now on, sign in with the new address. We will no longer send account emails to ${b(d.oldEmail)}.`,
    ],
    facts: [
      ['Previous email', esc(d.oldEmail)],
      ['New email', esc(d.newEmail)],
      ['Changed at', esc(d.changedAt)],
    ],
    alert: {
      title: 'Wasn’t you?',
      text: `Contact our support team right away at ${mailLink()} so we can protect your account. You can also <a href="${site}/forgot-password" style="color:${C.ink};">reset your password</a>.`,
    },
    reason: 'A security notification for your intexa-ai.com account.',
  });
}

/** Topics of the contact form: the same list as on /contact */
export const CONTACT_TOPICS: Record<string, string> = {
  payments: 'Payments and credits',
  refund: 'Refund or withdrawal',
  account: 'Account and sign-in',
  generation: 'Generation result',
  report: 'Report content',
  other: 'Other',
};

export interface ContactData {
  site: string;
  reference: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  receivedAt: string;
}

const messageHtml = (text: string) => esc(text).replace(/\r?\n/g, '<br>');

/** Copy of the message for the customer, so they have a record of what they sent and when */
export function contactCopyEmail(d: ContactData): RenderedEmail {
  return accountEmail({
    site: d.site,
    subject: `We received your message · ${d.reference}`,
    preheader: 'Thank you. We will reply within 2 business days.',
    label: 'Support',
    kicker: `Message ${d.reference}`,
    title: 'We received<br>your message.',
    intro: [
      `Thank you, ${esc(d.name)}. We have received your message and will reply within 2 business days to ${b(d.email)}.`,
      'A copy of your message is below.',
    ],
    facts: [
      ['Topic', esc(CONTACT_TOPICS[d.topic] ?? d.topic)],
      ['Received at', esc(d.receivedAt)],
      ['Reference', esc(d.reference)],
    ],
    alert: { title: 'Your message', text: messageHtml(d.message) },
    notes: [`To add details, reply to this email or write to ${mailLink(C.muted)} and mention ${esc(d.reference)}.`],
    reason: 'You receive this email because you sent a message through the contact form on intexa-ai.com.',
  });
}

/** The same message for the support mailbox */
export function contactReceivedEmail(d: ContactData): RenderedEmail {
  return accountEmail({
    site: d.site,
    subject: `Contact form: ${CONTACT_TOPICS[d.topic] ?? d.topic} · ${d.reference}`,
    preheader: `${d.name} <${d.email}>`,
    label: 'Support',
    kicker: `Message ${d.reference}`,
    title: 'New message<br>from the site.',
    intro: [`${b(d.name)} wrote through the contact form. Reply to ${b(d.email)} within 2 business days.`],
    facts: [
      ['From', `${esc(d.name)} · ${esc(d.email)}`],
      ['Topic', esc(CONTACT_TOPICS[d.topic] ?? d.topic)],
      ['Received at', esc(d.receivedAt)],
    ],
    alert: { title: 'Message', text: messageHtml(d.message) },
    reason: 'Sent to the intexa-ai.com support mailbox by the contact form.',
  });
}

export interface PaymentFailedData {
  site: string;
  reference: string;
  plan: string;
  credits: number;
  amount: string;
  date: string;
  /** Provider reason, or null for the generic one */
  reason: string | null;
  status: 'failed' | 'cancelled';
  retryUrl: string;
}

export function paymentFailedEmail(d: PaymentFailedData): RenderedEmail {
  const reason =
    d.reason ??
    (d.status === 'cancelled'
      ? 'The payment was cancelled before it was completed.'
      : 'The payment was declined by your bank or card issuer.');
  return accountEmail({
    site: d.site,
    subject: `Payment not completed: ${d.plan}, ${d.amount}`,
    preheader: `Your payment of ${d.amount} for ${d.plan} did not go through. You can try again in a minute.`,
    label: 'Payment not completed',
    kicker: `Payment ${d.reference}`,
    title: `Payment didn’t<br>${hl('go through.')}`,
    intro: [
      `We couldn’t complete your payment for ${b(d.plan)}. You were not charged for this order and no credits were added. Your balance stays as it was.`,
    ],
    action: { href: d.retryUrl, text: 'Try the payment again' },
    facts: [
      ['Package', esc(d.plan)],
      ['Credits', num(d.credits)],
      ['Amount', esc(d.amount)],
      ['Reason', esc(reason)],
      ['Date', esc(d.date)],
    ],
    notes: [
      'If it happens again, check the card details, try another card or ask your bank to allow the payment.',
      `Need help? Write to ${mailLink(C.muted)} and mention payment ${esc(d.reference)}.`,
    ],
    reason: 'A billing notification for your intexa-ai.com account.',
  });
}

export interface CreditsRefundedData {
  site: string;
  credits: number;
  balance: number;
  /** What was being generated, e.g. "Product photography · Studio" */
  generation: string;
  reference: string;
  startedAt: string;
  jobUrl: string;
}

export function creditsRefundedEmail(d: CreditsRefundedData): RenderedEmail {
  const credits = num(d.credits);
  return accountEmail({
    site: d.site,
    subject: `${credits} credits returned to your balance`,
    preheader: `Your ${d.generation} generation failed, so we returned ${credits} credits.`,
    label: 'Credits returned',
    kicker: `Generation ${d.reference}`,
    title: `${credits} credits<br>${hl('returned.')}`,
    intro: [
      `Your generation ${b(d.generation)} could not be completed, so we returned all ${credits} credits reserved for it to your balance. Failed generations are always free.`,
    ],
    action: { href: d.jobUrl, text: 'View the generation' },
    facts: [
      ['Generation', esc(d.generation)],
      ['Started', esc(d.startedAt)],
      ['Credits returned', `+${credits}`],
      ['New balance', `${num(d.balance)} credits`],
    ],
    notes: [
      'You can start the same generation again whenever you’re ready. If it keeps failing, try a different description or settings.',
      `Questions? Write to ${mailLink(C.muted)} and mention generation ${esc(d.reference)}.`,
    ],
    reason: 'A billing notification for your intexa-ai.com account.',
  });
}

export interface AccountClosedData {
  site: string;
  email: string;
  reference: string;
  closedAt: string;
  closedBy: 'customer' | 'admin';
  reason: string | null;
  unusedCredits: number;
  /** Formatted amount, or null when nothing is due */
  refund: string | null;
  refundDays: { min: number; max: number };
  refundBy: string;
}

export function accountClosedEmail(d: AccountClosedData): RenderedEmail {
  const byAdmin = d.closedBy === 'admin';
  const refundFacts: [string, string][] = d.refund
    ? [
        ['Refund', esc(d.refund)],
        ['Refunded to', 'The card you paid with'],
        ['On your card', `Within ${d.refundDays.max} days, by ${esc(d.refundBy)}`],
      ]
    : [['Refund', 'None due']];
  return accountEmail({
    site: d.site,
    subject: d.refund
      ? `Your intexa-ai.com account is closed: ${d.refund} refund`
      : 'Your intexa-ai.com account is closed',
    preheader: d.refund
      ? `We are refunding ${d.refund} for your unused credits. It reaches your card within ${d.refundDays.max} days.`
      : 'Your account is closed and your personal data has been deleted.',
    label: 'Account closed',
    kicker: `Closure ${d.reference}`,
    title: 'Your account<br>is closed.',
    intro: [
      byAdmin
        ? `We closed the intexa-ai.com account ${b(d.email)}. The reason is below.`
        : `As you asked, we closed the intexa-ai.com account ${b(d.email)}.`,
      'Your personal data, billing details, descriptions and creations have been deleted. You can no longer sign in to this account.',
      d.refund
        ? `We are refunding ${b(d.refund)} for your ${num(d.unusedCredits)} unused credits. The money reaches the card you paid with within ${d.refundDays.max} days, by ${b(d.refundBy)} at the latest. You don’t need to do anything.`
        : 'No refund is due: your balance had no paid credits left.',
    ],
    facts: [
      ['Closed on', esc(d.closedAt)],
      ['Unused credits', num(d.unusedCredits)],
      ...refundFacts,
    ],
    alert: byAdmin && d.reason
      ? {
          title: 'Reason for closure',
          text: `${esc(d.reason)}<br><br>If you think this is a mistake, write to ${mailLink()} and mention closure ${esc(d.reference)}.`,
        }
      : undefined,
    notes: [
      d.refund
        ? `The refund hasn’t arrived by ${esc(d.refundBy)}? Write to ${mailLink(C.muted)} and mention closure ${esc(d.reference)}.`
        : `Questions? Write to ${mailLink(C.muted)} and mention closure ${esc(d.reference)}.`,
      'We keep only the order and payment records that the law requires us to retain for accounting, without your name or email.',
      ...(byAdmin ? [] : ['You are welcome back any time: you can create a new account with this email.']),
    ],
    reason: 'You receive this email because your intexa-ai.com account was closed.',
  });
}
