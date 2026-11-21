import { z } from 'zod'

// Wire shapes of the partner API (docs/partner-api.md). A COPY of
// mtmcya-partners-app/shared/src/product-api.ts — the MTM partner hub owns the
// contract (its docs/partner-api-contract.md §5); change these only together
// with it. Money is integer cents plus `currency: 'USD'`.

export const PARTNER_PRODUCT_ID = 'pasdiu'

export const PartnerAttributionSource = z.enum(['rep', 'link', 'house_lead', 'admin'])

/** `event` exists on the wire for one-off purchases; Pasdiu only sells month and year. */
export const PartnerInterval = z.enum(['month', 'year', 'event'])

const Cents = z.number().int().nonnegative()

/** Who an account is attributed to, stamped at creation and frozen. */
export const ProductAttribution = z.object({
  source: PartnerAttributionSource,
  /** Set for a partner-opened account. */
  partnerId: z.string().nullable(),
  /** The partner's manager at attribution time. */
  managerId: z.string().nullable(),
  /** Set for a link signup (`?src=p-<code>`): the hub maps it to a partner. */
  partnerCode: z.string().nullable(),
  campaign: z.string().nullable(),
  attributedAt: z.string(),
})

/** One attributed workspace as reported to the hub: ids, business name and billing only. */
export const ProductAccount = z.object({
  product: z.literal(PARTNER_PRODUCT_ID),
  accountId: z.string(),
  businessName: z.string(),
  /** sha256 hex of the trimmed, lowercased owner email. */
  ownerEmailHash: z.string(),
  plan: z.string(),
  interval: PartnerInterval.nullable(),
  createdAt: z.string(),
  ownerAcceptedAt: z.string().nullable(),
  activatedAt: z.string().nullable(),
  firstPaidAt: z.string().nullable(),
  /** End of the paid period; null before the first payment. */
  periodEnd: z.string().nullable(),
  canceledAt: z.string().nullable(),
  attribution: ProductAttribution,
  updatedAt: z.string(),
})
export type ProductAccount = z.infer<typeof ProductAccount>

export const ProductRefund = z.object({
  id: z.string(),
  amountCents: Cents,
  at: z.string(),
  reason: z.enum(['refund', 'dispute']),
})

/** Money collected on an attributed workspace. An unpaid invoice never appears. */
export const ProductPayment = z.object({
  product: z.literal(PARTNER_PRODUCT_ID),
  paymentId: z.string(),
  accountId: z.string(),
  plan: z.string(),
  interval: PartnerInterval,
  amountCents: Cents,
  /** Store fee; always 0 here (Pasdiu collects by card only). */
  feeCents: Cents,
  currency: z.literal('USD'),
  rail: z.enum(['card', 'store', 'manual']),
  paidAt: z.string(),
  refunds: z.array(ProductRefund),
  updatedAt: z.string(),
})
export type ProductPayment = z.infer<typeof ProductPayment>

/** Body of `POST /partner/accounts`. The hub does not send `product` (the URL names it). */
export const CreateAccountRequest = z.object({
  plan: z.string().min(1),
  // Same bound POST /orgs and firestore.rules put on a workspace name.
  businessName: z.string().trim().min(1).max(60),
  ownerName: z.string(),
  ownerEmail: z.string().trim().toLowerCase().email(),
  whatsapp: z.string().nullable().optional(),
  partnerId: z.string().min(1),
  managerId: z.string().min(1).nullable(),
  source: PartnerAttributionSource,
})
export type CreateAccountRequest = z.infer<typeof CreateAccountRequest>

/** Body of `POST /partner/accounts/:id/checkout`. */
export const PartnerCheckoutRequest = z.object({
  plan: z.string().min(1),
  interval: z.string().min(1),
})
