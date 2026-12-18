# Sela UI guidebook (Mobbin is the primary guide)

The owner's rule: Mobbin references are the MAIN guide for every screen, not loose inspiration.
For each screen, open the Mobbin screens linked at the bottom, and make the build follow
the listed pattern. Our prototype (`recolor/proto/project/*.dc.html`) supplies the content and data;
the Mobbin screens decide layout, hierarchy, component choice and density. Where the two conflict,
Mobbin wins on structure; PILOT.md colour rules (neutral chrome, ink primary, stage colour only on the
current step, selections and data marks) still apply. Every pattern you apply must be traceable: add a
one-line comment `// Mobbin: <app> <screen>` above the component that implements it.

## Global patterns
- Page header: breadcrumb small + muted, title plain ink on the page, status as a small pill next to the
  title (Upwork "Waiting to be accepted", GitLab "Open"). Primary action top right, ink filled (PayPal
  "Send", Deel "Continue"); secondary actions as outline buttons.
- Two-column detail layout on desktop: main column + right rail of properties/summary cards
  (Contra right rail "Project details", GitLab issue sidebar). Rail stacks under main on phone.
- Steppers: numbered compact steps, current one filled, done ones with a check (Deel side stepper,
  HubSpot top stepper "Step 7 of 7", Selfridges 1–5 track).

## Provider
| Screen | Follow | Pattern to copy |
| --- | --- | --- |
| P1 overview | `p1-contra-review.png`, `p1-gitlab-issue-sidebar.png` | Request as a card with a clear "what you need to do" block + one ink action (Contra "Review and sign"); activity list below; right rail of key facts (release, hours left) as label/value rows like GitLab's sidebar |
| P2 what-if | `p2-origin-forecast-scenario.png`, `p2-vercel-usage-segmented.png`, `p2-mercury-ledger-bars.png` | Origin: a scenario workspace with a "Save or discard N changes" bar and a review-changes step before committing → our Rewind/history and "Review and publish". Vercel: segmented Daily/Weekly control in the card header + breakdown table with coloured dot, label, value, right-aligned figures → forecast day control + options/scope table. Mercury: ledger rows with value, % and thin bar → hours-check bars |
| P3 publish | `p3-paypal-preview-as-customer.png`, `p3-hubspot-quote-review.png` | PayPal: neutral info banner "Here's what your customer will see" above a framed preview of the client view, total + action in a side card → publish screen must show the exact client preview (from toClientView) with price and expiry. HubSpot: quote header block with "Quote expires" date clearly separate |
| P4 confirm / result | `p4-airbnb-request-progress.png`, `p4-deel-request-changes.png` | Airbnb: summary with a vertical check timeline (received → preparing → ready) and timestamps → applying → checking → verified. Deel: numbered form steps inside the card for confirm inputs (staffing, confirm) |

## Client
| Screen | Follow | Pattern to copy |
| --- | --- | --- |
| C1 detail | `c1-upwork-contract-waiting.png` | Centered single card: status pill by the title, big price, milestone list as a vertical numbered/check timeline |
| C2 compare | `c2-klaviyo-compare-plans.png`, `c2-lyssna-compare-table.png` | Klaviyo: 3 option cards side by side, small tag ("Recommended"/"Current plan" → "Keeps Payment audit"/"Cheapest"), price large, included/excluded list with check/cross icons → what moves / what stays, ink "Select" button at the card bottom. Lyssna: highlighted row for the thing the user cares about → protected (client-locked) deliverables row highlighted. Stack cards on phone |
| C3 accept | `c3-upwork-approve-offer.png` | Upwork proposal: status line, milestones table (name, delivery date, amount), total, terms checkbox, then three actions: ink "Accept" (disabled until checkbox), outline "Counter" (= "Edit this offer"), text "Withdraw"/"Decline", plus a one-line note under the buttons explaining what happens next |
| C4 pending → verified | `c4-selfridges-decision-pending.png`, `c4-hers-status-timeline.png` | Selfridges: horizontal numbered track with the current step, big state title "Waiting for provider confirmation", info pair (what happened / timeframe), summary table with a status pill. Hers: vertical timeline where done steps have checks, current step a dot + "in progress" chip, future steps muted. "Verified" only as the final, checked step |

Mobbin links (for citations in docs/PR):
- Contra https://mobbin.com/screens/5f2ace4d-850b-4397-ac6d-626aee1d5cc7
- GitLab https://mobbin.com/screens/b86a07bd-de40-4ec9-ab9c-a98a462b71fe
- Origin https://mobbin.com/screens/9613842d-d74e-49f6-aff2-222c8f5d36e5
- Vercel https://mobbin.com/screens/fd0e54a5-45cc-4a47-be0d-3fdb7e804ec7
- Mercury https://mobbin.com/screens/f3cc6753-dc1c-49ec-babb-99599b85f605
- PayPal https://mobbin.com/screens/c6ebaab2-3369-4f7f-9e70-6577f528406f
- HubSpot https://mobbin.com/screens/ee1728cb-adf2-42ab-a116-a439551b002c
- Airbnb https://mobbin.com/screens/9529d42d-355f-41bf-bd8d-01efeae9d99c
- Deel https://mobbin.com/screens/fe5ed0e5-bce3-4892-9e16-5a3a302c835c
- Upwork contract https://mobbin.com/screens/4846d9a0-9226-4c72-a409-7feaf73201b3
- Klaviyo https://mobbin.com/screens/5ccb7b7e-ec8e-4648-8c78-fd9c4f837334
- Lyssna https://mobbin.com/screens/9fef04ca-adbe-4b18-89db-eb82edbcbad1
- Upwork proposal https://mobbin.com/screens/5a453a0b-0caa-49d6-bb1b-68d0a75780e2
- Selfridges https://mobbin.com/screens/8d4c6380-b082-4ea4-b7ff-f148cc0ceaf9
- Hers https://mobbin.com/screens/86231ec9-1c2b-4255-bfe0-8f30a3c32e4d
