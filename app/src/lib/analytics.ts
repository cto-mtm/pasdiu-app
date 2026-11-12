// Vendor-agnostic product analytics. The ONLY place posthog-js and
// firebase/analytics are touched — call sites import track()/identify()/
// resetAnalytics() and never a vendor.
//
// Two independent backends, each dormant until configured:
//  - PostHog: VITE_POSTHOG_KEY (same stance as the Stripe billing layer).
//  - Google Analytics 4 via Firebase: VITE_FIREBASE_MEASUREMENT_ID, and only
//    in a production build running in the browser. Dev talks to the
//    emulators, and the native shells have no GA app stream registered yet,
//    so neither reports. GA4 already counts web page_views by itself
//    (enhanced measurement follows history changes), so the router's
//    page_view reaches GA as screen_view { screen_name } — the same shape
//    Lunanul's app sends.
// With neither configured nothing loads and nothing is sent — in DEV each
// event logs via console.debug so the funnel stays visible in the emulator
// workflow. Vendors are lazy-imported so they never weigh on the initial
// bundle; calls made while one loads are queued and flushed.
//
// PRIVACY (non-negotiable): event props must NEVER contain emails, display
// names, or any user-entered content — uids and org ids only. Identity
// resolution happens inside the analytics tool, not in the event stream.
import type { PostHog } from 'posthog-js'
import { Capacitor } from '@capacitor/core'
import { firebaseApp } from './firebase'

// Every event the app may emit, in funnel order (BUSINESS_MODEL §7).
// Adding an event = adding it here first, so call sites stay typo-proof.
export type AnalyticsEvent =
  | 'page_view'
  // Acquisition / auth
  | 'signup_completed'
  | 'login'
  | 'logout'
  // Activation
  | 'workspace_created'
  | 'invite_accepted'
  | 'invite_created'
  | 'org_switched'
  | 'onboarding_viewed'
  | 'onboarding_completed'
  | 'onboarding_skipped'
  | 'client_created'
  | 'task_created'
  | 'pipeline_updated'
  // Conversion funnel: gate → upsell → checkout
  | 'gate_hit'
  | 'upsell_viewed'
  | 'checkout_started'
  | 'checkout_completed'
  // Retention signals
  | 'workspace_left'
  // Refusing an invitation. Worth measuring on its own: a rising decline rate
  // says invitations are reaching the wrong people, which an accept count
  // alone cannot distinguish from invitations nobody opened.
  | 'invite_declined'

const KEY = import.meta.env.VITE_POSTHOG_KEY
const GA_ON = Boolean(
  import.meta.env.PROD && import.meta.env.VITE_FIREBASE_MEASUREMENT_ID && !Capacitor.isNativePlatform(),
)

// Set synchronously by initAnalytics() so events fired during the lazy
// imports are queued instead of dropped.
let enabled = false
let client: PostHog | null = null
let queue: Array<(c: PostHog) => void> = []

// ── GA4 (Firebase Analytics, web only) ──────────────────────────
type GaParams = Record<string, string | number | boolean>
interface Ga {
  event(name: string, params?: GaParams): void
  user(uid: string | null): void
}
// Resolves to null when the browser can't run GA (no IndexedDB, blocked).
let ga: Promise<Ga | null> | null = null

function startGa(): void {
  ga = import('firebase/analytics')
    .then(async ({ getAnalytics, isSupported, logEvent, setUserId }) => {
      if (!(await isSupported())) return null
      const instance = getAnalytics(firebaseApp)
      const backend: Ga = {
        event: (name, params) => logEvent(instance, name, params),
        user: (uid) => setUserId(instance, uid),
      }
      return backend
    })
    .catch((err: unknown) => {
      console.warn('[analytics] GA unavailable', err)
      return null
    })
}

function withGa(fn: (g: Ga) => void): void {
  void ga?.then((g) => g && fn(g))
}

// GA4 names: the router's page_view → screen_view (see header), signup →
// GA's recommended sign_up. Param keys go snake_case (GA convention), and
// anything not a string/number/boolean is dropped (GA rejects it).
const GA_EVENT: Partial<Record<AnalyticsEvent, string>> = {
  page_view: 'screen_view',
  signup_completed: 'sign_up',
}

function gaParams(event: AnalyticsEvent, props?: Record<string, unknown>): GaParams | undefined {
  if (!props) return undefined
  const out: GaParams = {}
  for (const [k, v] of Object.entries(props)) {
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') continue
    const key =
      event === 'page_view' && k === 'name' ? 'screen_name' : k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)
    out[key] = v
  }
  return out
}

/**
 * Call ONCE from main.ts, before the app mounts (and therefore before the
 * router's afterEach can fire the first page_view). Unconfigured → no-op.
 */
export function initAnalytics(): void {
  if (enabled) return
  if (GA_ON) {
    enabled = true
    startGa()
  }
  if (!KEY) return
  enabled = true
  void import('posthog-js').then(({ default: posthog }) => {
    posthog.init(KEY, {
      api_host: import.meta.env.VITE_POSTHOG_HOST ?? 'https://us.i.posthog.com',
      // SPA: automatic pageviews only see the first load — the router's
      // afterEach fires page_view on every settled navigation instead.
      capture_pageview: false,
    })
    client = posthog
    for (const fn of queue) fn(client)
    queue = []
  })
}

// Run now if PostHog is loaded, else buffer until init resolves. No-op when
// PostHog isn't configured (GA alone may be).
function withClient(fn: (c: PostHog) => void): void {
  if (!KEY) return
  if (client) fn(client)
  else if (enabled) queue.push(fn)
}

export function track(event: AnalyticsEvent, props?: Record<string, unknown>): void {
  if (!enabled) {
    if (import.meta.env.DEV) console.debug('[analytics]', event, props)
    return
  }
  withClient((c) => c.capture(event, props))
  withGa((g) => g.event(GA_EVENT[event] ?? event, gaParams(event, props)))
}

/** Tie subsequent events to an account. uid only — never email/name. */
export function identify(uid: string): void {
  if (!enabled) {
    if (import.meta.env.DEV) console.debug('[analytics] identify', uid)
    return
  }
  withClient((c) => c.identify(uid))
  withGa((g) => g.user(uid))
}

/** Drop the identity + device state on logout (shared-machine hygiene). */
export function resetAnalytics(): void {
  if (!enabled) {
    if (import.meta.env.DEV) console.debug('[analytics] reset')
    return
  }
  withClient((c) => c.reset())
  withGa((g) => g.user(null))
}
