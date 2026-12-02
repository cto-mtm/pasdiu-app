# Pasdiu's ideal user: the studio owner who is also the producer

This is who we build for, sell to, and pitch to. **It is built from the product docs, the site copy and published sources. It is not yet built from customer interviews.** The repo records exactly one beta session with one media-agency owner (summarised, not transcribed, in `docs/deliverables/README.md`), and the XPRIZE form says the product is pre-revenue with $0 collected. Nothing below should be read as customer evidence unless it says so. Every line marked *(to validate)* is our best guess. Confirm or correct it in conversations (see "Questions that test this persona").

The character is a **composite**. She does not exist as one person.

---

## In one line

**The person at a small media studio or agency who sells the work, holds the client relationships and also keeps the pipeline moving: part owner, part producer, part project manager, and the one who ends up chasing approvals.**

They are not short of craft. They are short of hours between the shoot, the edit and the client.

## Who pays, who uses, who just looks

The product has three kinds of people. Only one of them pays (`BUSINESS_MODEL.md` section 1).

| Role | Who they usually are | Pays? | Notes |
|---|---|---|---|
| **Payer: admin / PM** | The owner, or the producer or post supervisor the owner delegates to | **Yes**, one flat price per workspace | At 4 to 10 people the owner and the PM are often the same person *(to validate)*. The Avaza guide says that in a 20-person agency, two or three delivery roles sit on one person (vendor source, below) |
| **Daily user: contractor** | Editors, colorists, camera operators, freelancers | No. The studio's plan covers them | They see a "Slate" of their assigned tasks. A seat is an org membership, so a freelancer working for three studios takes a seat in each |
| **Free viewer: client reviewer** | The brand contact, the couple, the show host | No. Free and unlimited on every tier | They review and approve in a portal. They do not count as seats |

**Size band.** The dashboard and `MARKET_SIZING.md` say 4 to 20 people, but the XPRIZE form describes the buyer as 3 to 20 people (twice), and the Free tier already covers 3 seats. So the paid band effectively starts at the **fourth seat**, and seats include freelancers. A two-person studio with two regular freelancers is already a Studio customer. A 12-employee post house with a bench of ten freelancers is over 20 seats and lands on Agency. **Seats are not employees.** Evidence that small agencies are the majority: 49% of respondents in one 2026 agency survey had under 11 staff (secondhand, via a vendor). Evidence that 4 to 20 specifically is a countable segment: none found.

## Meet "Dani" (a composite)

Dani, 30s to 40s, co-owns a small content studio. Six people on the payroll plus a rotating bench of freelance editors and shooters, in Madrid, Mexico City or a US city *(to validate; the three regions are the dashboard's assumption, not a finding)*. The studio sells monthly packages to a handful of brands: "30 short videos a month", "4 long-form and 12 shorts" (these are the package examples from the beta session in `docs/deliverables/phase-3-packages-quotas.md`).

**Background (the pattern in the docs, not a known individual):**
- Came up as a creator or editor, then became the person who talks to clients because they were the one who could.
- Has no dedicated producer or coordinator, so the founder fills the gap. The XPRIZE form says this directly about the smallest agencies; it is the founder's account, not a measurement.
- Already tried stitching tools together: the beta agency used Google Drive, spreadsheets, Airtable and WhatsApp, and crew could not find client SOPs or reference material (`XPRIZE Submission Form.md`, "Inspiration").

**Where this comes from.** The only first-hand input in the repo is the single agency owner described above. The deliverable/package/batch design was built for that kind of shop: a content agency selling quantity-per-month. The website addresses a broader audience (post-production studios, motion designers, audio engineers, editor collectives). See the gap list: these may be two different buyers.

**What the business looks like:**

| | Typical *(to validate)* |
|---|---|
| Format | Video or social content agency, post-production studio, wedding or event film studio, podcast network. These are the four archetypes seeded in `docs/demo-profiles.md`; none is backed by a customer |
| Team | 4 to 20 seats including freelancers. Core staff smaller than the seat count |
| Revenue shape | Retainers and packages ("30 a month"), or project fees. Per-goal work exists too |
| Clients | 3 to 30 at a time. Free tier stops at 3 active clients; Studio is unlimited |
| Delivery | Shoots booked per day and per set, then edits, review rounds, approval |
| Where the files live | The customer's own storage (Drive, Dropbox, Frame.io). Pasdiu stores links, not media |
| Billing | Out of Pasdiu's scope today. The Ledger exports completed work to CSV; I found no invoicing or time tracking in the docs or routes I read |

## A day in Dani's life (composite)

Illustrative only. The hours are invented to show the shape; the activities come from the beta-session notes and the sources below. **Treat every row as *(to validate)*.**

| Time | What Dani is doing | Where Pasdiu could fit |
|---|---|---|
| Morning | Messages from clients and crew on WhatsApp: "did you see my note", "which cut is final" | Notes and approvals live on the deliverable, not in the chat |
| Mid-morning | On a shoot or a client call | Nothing. **Do not approach Dani on a shoot day** |
| Midday | Checks who is on what, who is late, which edit is waiting on a client | The board, the deliverable stage summary, the Slate for crew |
| Afternoon | Uploads a cut to Drive or Frame.io, pastes the link, asks the client to look | The version carries that link; the client gets one place to approve or request changes |
| Early evening | Nudges clients again on WhatsApp ("check Pasdiu and approve the vids"). This is the beta agency's described flow | The portal is the record of what was approved, by whom, when |
| Month start | Lays out the month: 30 videos, each with record, edit, review, approval steps | The batch wizard creates them in one pass instead of dozens of manual tasks |
| Month end | Works out what was delivered, who did what, what to invoice | Ledger CSV of completed work with contractor and timestamps |

**When to approach them:** between delivery pushes, not on a shoot or the day a client review lands.

Reported by others (all vendor surveys, so treat the magnitude with caution):
- In a StreamWork-commissioned survey of 500 US marketing and advertising professionals, over 60% said they spend up to a full day a week chasing approvals. The phrasing is "up to", the sample is US marketing and advertising rather than small video studios, and the sponsor sells proofing software.
- Pasdiu's own claim of 3 to 5 PM hours a week lost to chasing approvals (`MARKET_SIZING.md` section 3) is labelled an assumption there. I found no independent source for that exact range.

## What Dani cares about (in Dani's words, not ours)

These are paraphrased from the beta-session notes where marked, otherwise inferred *(to validate)*.

1. **"Which cut did the client approve?"** Disputes over versions and revisions. The beta agency's pain was lost notes between recorder and editor.
2. **"Get the client to answer."** The beta agency nudges over WhatsApp because it beats sending each video by message.
3. **"Plan my month without making 150 tasks."** Directly from the beta session.
4. **"What did I promise and what have I delivered?"** Package quotas ("24 of 30 delivered").
5. **"Don't make my freelancers a cost decision."** The reason pricing went from per-seat to flat. This is a Pasdiu design reasoning (`BUSINESS_MODEL.md` section 2), not a customer statement.
6. **"I need to see it is not another thing to learn."** Inferred. Nothing in the repo tests this.

## What Dani already uses

- **WhatsApp** to chase clients and crew (beta account).
- **Google Drive, Dropbox, spreadsheets, Airtable** for files and tracking (beta account).
- **Frame.io** for frame-accurate review, where the studio is already on it. Frame.io charges per member: Pro is $15 and Team is $25 per member per month on its public pricing page, with Free capped at 2 members and 2 projects (page opened for this doc). Pasdiu does not replace it; the version link can point at it.
- **A general task tool** (Trello, Asana, Monday, Notion) *(to validate; none of these are named in the repo, so the specific list is my assumption)*.
- **Not** enterprise creative-ops or PSA suites. Avaza's own guide says connected platforms suit 20 to 300+ people and that a small agency can run well on a task tool plus a time tracker (vendor, but a candid statement against its own interest).

## What Pasdiu takes off Dani's plate

Every feature below was checked in the code or the docs. Where something is not built, it is marked roadmap.

| Dani today | With Pasdiu | Feature (status) |
|---|---|---|
| Creates 30 or 150 tasks by hand each month | One wizard run with a schedule preview and a capacity warning | Batch create wizard and `/deliverables/batch` endpoint (**built**). Capacity arithmetic in `app/src/lib/capacity.ts` (**built**, warns and never blocks) |
| "Which take did the recorder mean?" | Notes live on the deliverable and survive stage handoffs | Deliverable model, Iteration Room with versions and threaded, resolvable notes (**built**) |
| Chasing the client in WhatsApp | Client reviews in a portal, approves or requests changes | Client Portal; approve and request-changes in `routes/approval.ts` (**built**) |
| Client approved in person | Manager approves on the client's behalf, note required | Proxy approval in `routes/approval.ts` (**built**) |
| Selling "30 a month" with no count | Quota bars per package line | Packages and `PackageQuota` widget (**built**) |
| Shoot days in a chat thread | Recording sessions and a calendar, with an outward ICS feed | `CalendarPage`, `SchedulePage`, `routes/calendar.ts` (**built**; feed is read-only outward) |
| Every agency's steps differ | Editable pipeline per workspace with optional and client-facing stages | Workflow editor (**built**) |
| Crew asks "what is mine today" | A focused list of assigned tasks | Slate page (**built**) |
| Month-end "what did we deliver" | CSV of completed work with contractor and timestamps | Ledger, paid tiers only (**built**) |
| Team and clients in two languages | English and Spanish with compile-time key parity | i18n (**built**) |
| Media stored with the studio | Hosted upload and preview | **Roadmap**; media is link-based today |
| Describe the month in a sentence and get a plan | Conversational planning assistant | **Roadmap**. The XPRIZE form says AI is "planned but not yet live" in the product |
| SSO | Agency tier | Listed on the pricing page; **I found no SSO code**, so treat as **roadmap** |
| Invoices | Ledger tied to billing | CSV only. No invoice generation found |

**What Pasdiu must NOT ask of Dani:** a setup project, moving files into Pasdiu, a per-crew-member purchase decision, or a client who has to learn a tool.

## How to talk to Dani

**Lead with:** the monthly pile of videos, then the client who will not answer, then the price.

**Use Dani's words:**

| Say | Don't say |
|---|---|
| "plan the whole month in one go" | "bulk-create tasks", "batch endpoint" |
| "the client approves in one click" | "audit trail", "sign-off workflow" |
| "which cut did they approve" | "version control" as a headline |
| "your freelancers are included" | "seat allowance", "SaaS tier" |
| "free for your clients, always" | "unlimited reviewer seats" |
| "client work, without the chaos" (the site's own line) | "frame-accurate review", "annotation pins", "waveform comments" (**not built**) |

**The 30-second version:**

> "I'm building something for studios that sell a monthly package of videos. You plan the month once, your editors see only their own list, and your clients approve in one place instead of WhatsApp. Your clients are free, your freelancers are included, and it's $49 a month flat when you want more than the free plan. Can I show you with your own list of videos?"

**The respect signal:** Dani knows their pipeline. Ask what their stages are before showing yours. The workflow is editable per workspace, so adapt to theirs.

**What not to promise:** the website's agent-facing text (`www/public/llms-full.txt`) lists frame-accurate playback, annotations pinned to timecodes, multi-track waveform comments, wipe comparison, passworded review links with no client account, and file-hash audit trails. I searched the app, shared and functions source and found none of these. The `Note` type has no timecode, a `Version` is a label, a note and a media link, and clients are invited accounts with verified email. The promo video also shows pins and an annotation circle. Do not pitch these until they exist.

## What could make Dani say no

| Objection | Answer |
|---|---|
| "We already review in Frame.io." | Keep it. The version holds a link to it. Pasdiu runs the business around the review: clients, packages, stages, approvals, the ledger. |
| "My clients won't make an account." | Honest answer today: they are invited and must verify email (`README.md`). The site's "no account" claim is not what the app does. **Test this with one real client before pitching it.** |
| "WhatsApp works fine." | It does for chatting. It does not tell you which cut was approved, by whom. Show the approval record. |
| "I already pay per seat somewhere." | Not here. One flat price per workspace; crew and clients do not change it. |
| "I need time tracking or invoices." | Not built. The Ledger gives completed work to CSV. Do not stretch it. |
| "My clients are in Mexico / Spain; can I pay locally?" | Pricing is USD and card via Stripe. Regional pricing and local payment methods (OXXO, PIX, Boleto) are deferred in `BUSINESS_MODEL.md` section 2. |
| "My files are big." | Media stays in your storage. A client who cannot open your Drive link is a support ticket we cannot fix (`BUSINESS_MODEL.md` section 4.4). |
| "I'm two people." | The Free plan covers 3 seats and 3 clients. The CSV ledger is paid. |

## Gaps this persona exposes (backlog and positioning candidates)

None are promises. Check them in conversations before building.
1. **The site overclaims relative to the app.** See "What not to promise". Fix the copy or build the features; either way this affects trust in the first call.
2. **Two buyers under one brand.** The product design came from a package-selling content agency. The site, the promo and the TAM proxies address post-production studios and editor collectives. These may need different pitches and different first screens.
3. **Seats are not employees.** Counting freelancers as seats pushes contractor-heavy shops past 20 sooner. That could raise the Agency share above what an employee-based band suggests, or push them away.
4. **The money moment is paywalled.** The Ledger is paid, yet it is the "ready to invoice" promise in the promo. A Free studio cannot see it.
5. **No hours, no invoices.** The ROI claim is about PM time, but nothing in the product measures time saved yet. `docs/deliverables/README.md` defines three success metrics (setup time, handoff quality, approval latency) that are not measured with customers yet.
6. **Client friction.** A client invited as an account with verified email is a heavier ask than a link. Test it.
7. **Agency tier differentiation.** `BUSINESS_MODEL.md` itself says Agency needs features beyond higher limits; SSO is listed but not found in code.
8. **LatAm payment and pricing.** Deferred, and flagged by the model as the likely real blocker.

## Questions that test this persona

Ask these in a real conversation. Write answers down verbatim.
1. How many people work with you in a normal month, counting freelancers? How many on payroll?
2. Who chases clients for approvals? Is that the owner, a producer, someone else?
3. Walk me through the last time a client approved something. Where did it happen?
4. Do you sell a monthly package or by project? How do you know what you've delivered against it?
5. Where do your cuts live? Do you already use Frame.io?
6. What does a client need to do today to approve? Would they accept an emailed invite with a login?
7. How much of a week goes to chasing and reconciling? Is it 3 to 5 hours?
8. Who would decide to pay $49 a month? Who would it come out of?
9. How do you invoice a month's work? Would a CSV of completed work be enough?
10. What do you use for payments in your market?

## Consistency check against the dashboard

Assumptions are from the `pasdiu` block in `mtmcya-dashboard/config/portfolio.ts`. "Supports", "Contradicts" and "Cannot verify" refer to this persona and the sources opened, not to market truth. No customer data exists for any row.

| Dashboard assumption | Verdict | Why |
|---|---|---|
| Buyer: "Studios and agencies of 4 to 20 people" | **Partly supports** | Studio tier covers up to 20 seats and the paid trigger is the fourth seat. But the band counts seats (freelancers included), not employees, and the XPRIZE form says "3 to 20". No count of studios in this exact band exists in the repo or in sources I opened |
| Regions "US, Spain, LatAm" | **Cannot verify; partly unsupported** | The app is en/es. Pricing is USD with card billing; regional pricing and local payment methods are deferred. `MARKET_SIZING.md` lists Spain and LatAm counts as "not yet counted" and says it was written without web access |
| SAM 50,000 to 100,000 teams of 4 to 20 | **Cannot verify; possibly inconsistent** | The only US proxies (`MARKET_SIZING.md`, all tagged low confidence, not re-verified by me because the Census API needs a key) are ~20 to 30k + ~2.5 to 4k + ~13 to 15k establishments of **all sizes**, roughly 36 to 49k combined and overlapping. A 4 to 20 slice of that is smaller. So 50 to 100k depends on Spain and LatAm, which were never counted. One Spanish source I opened (an advertising-sector observatory citing INE DIRCE) reports 45,641 advertising companies, about 7 in 10 with no employees and 99.2% with under 20, so most are too small for a 4-seat paid plan. That source is secondhand and covers advertising, not video production |
| Tiers: Studio $49 80% / Agency $149 20% | **Cannot verify; tension** | Within a 4 to 20 band, Studio covers everyone by seats. Agency is differentiated only by unlimited limits, priority support and SSO (SSO not found in code). Contractor-heavy studios exceeding 20 seats push the other way. The 20% is an assumption in `BUSINESS_MODEL.md` and could be higher or lower |
| Activation = invited a teammate within 7 days | **Partly supports** | Fits the trigger (fourth seat). But `BUSINESS_MODEL.md` section 7.2 defines activation as client + project + invite in week 1; the dashboard keeps only the invite. A studio whose first value is a **client** approving, with freelancers added later, could be active without a teammate invite |
| Funnel 100 / 60 / 35 / 20 | **Cannot verify** | No usage data in the repo. PostHog and signup attribution are wired but no results appear |
| Base conversion 4% | **Cannot verify** | The 2/4/8% scenarios come from vendor freemium benchmarks (`BUSINESS_MODEL.md` sources), not from Pasdiu data. A solo freelancer (3 seats, 3 clients) can use Free indefinitely |
| Churn 3.5% per month | **Cannot verify** | Stated as an SMB assumption. Project-based and seasonal studios (wedding, event) may pause; package and retainer agencies are likely stickier *(to validate)* |
| ROI line: saves $300 to 800 a month of PM time | **Cannot verify** | Arithmetic from 3 to 5 hours a week at $25 to 40 an hour is internally consistent, but the hours are an unsourced assumption. External evidence is a vendor survey of US marketing professionals with "up to one day a week" wording |
| Pitch line "less than one billable hour a month" | **Cannot verify** | Depends on the studio's billable rate, which no source in the repo gives |
| "Client reviewers free; every invite is a potential next customer" | **Cannot verify** | No measured invite-to-own-workspace rate. Also, the site's "no account needed" claim contradicts the invited-account flow, which makes the loop harder than described |
| Status "Pre-launch: flat pricing adopted" | **Supports** | XPRIZE form says pre-revenue, $0 collected. Flat pricing is in `shared/src/plans.ts` and `BUSINESS_MODEL.md` |

## Sources

**Repo (read for this doc):**
- `pasdiu-app/BUSINESS_MODEL.md`, `MARKET_SIZING.md`, `README.md`, `XPRIZE Submission Form.md`.
- `pasdiu-app/docs/deliverables/README.md` and phase 2b, 3, 4, 5 files (beta-session notes, one user), `docs/demo-profiles.md`.
- Code checked for "built" claims: `app/src/pages/` (portal, Iteration Room, Slate, Ledger, Calendar), `app/src/components/BatchCreateWizard.vue`, `app/src/lib/capacity.ts`, `shared/src/plans.ts`, `shared/src/types.ts`, `firebase/functions/src/routes/approval.ts` and `calendar.ts`.
- `pasdiu-website/www/public/llms-full.txt`, `www/i18n/locales/pages/Index.ts`, `Features.ts`, `Pricing.ts`, `Contact.ts`, `www/content/news/welcome.md`.
- `pasdiu-promo-video/README.md`.
- Internal inconsistency noted: `llms-full.txt` lists the contact team-size bands as 2 to 15 and 16 to 50; the Contact page locale file uses 2 to 20 and 21 to 50.

**External (pages opened):**
- Frame.io, [Adobe announces intent to acquire Frame.io](https://blog.frame.io/2021/08/19/adobe-announces-intent-to-acquire-frameio/): confirms the $1.275B deal. The "1M+ users" figure in `MARKET_SIZING.md` was not on this page and is unverified here.
- Frame.io, [Pricing](https://frame.io/pricing): per-member Pro and Team prices and member caps; confirms comment, annotation and comparison features exist there.
- Avaza, [Agency project management](https://www.avaza.com/agency-project-management/): vendor source. Cites a 2026 AgencyAnalytics survey (494 professionals, 49% under 11 staff) and notes that at about 20 people several delivery roles sit on one person. Secondhand for those figures.
- StreamWork, [Creative teams are losing up to one full day each workweek on approvals](https://www.streamwork.com/post/creative-teams-are-losing-up-to-one-full-day-each-workweek-on-approvals): vendor survey (500 US marketing and advertising professionals, Pollfish, October 2025).
- Puromarketing, [Observatorio de la Publicidad en España 2024](https://www.puromarketing.com/14/214645/observatorio-publicidad-espana-2024-crece-empleo-volumen-negocio): reports the aea observatory using INE DIRCE; secondary source; advertising, not video production.

**Tried and failed:** the US Census County Business Patterns API (needs a key), so none of the NAICS counts in `MARKET_SIZING.md` were re-verified. No sources were found for Mexico or LatAm counts.
