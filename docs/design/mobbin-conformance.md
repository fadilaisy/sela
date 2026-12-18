# Mobbin conformance: provider and client Custom UIs

The Mobbin references in the Sela UI guidebook are the main guide for how each screen is structured. This page lists, for every screen,
the reference it follows, the pattern taken from the reference image, what the screen looked like before, and what changed. The
prototype still supplies the copy and data. The PILOT colour rules still apply: neutral chrome, an ink primary button, and stage colour
only on the current step, selections and data marks.

Each component that implements a pattern carries a `// Mobbin: <app> <screen>` comment, or `{/* Mobbin: ... */}` inside JSX.

Before and after screenshots were taken at 1280 px and 360 px from `npm run dev:provider` and `npm run dev:client` (sample data).

## Shared pieces

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Airbnb request progress ([Mobbin](https://mobbin.com/screens/9529d42d-355f-41bf-bd8d-01efeae9d99c)), Hers status timeline ([Mobbin](https://mobbin.com/screens/86231ec9-1c2b-4255-bfe0-8f30a3c32e4d)), Upwork contract ([Mobbin](https://mobbin.com/screens/4846d9a0-9226-4c72-a409-7feaf73201b3)) | Vertical timeline: a check on done steps, a dot or number on the current step, hollow muted future steps, joined by a line, with a timestamp under the title | Each screen had its own list (`sela-steps`, `sela-progress-steps`, `sela-track`) | New `Timeline` primitive (`static/ui/primitives/Timeline.tsx`) with `check` and `number` markers, `blocked` state, optional time and chip. The state is spelled out for screen readers |
| Vercel usage ([Mobbin](https://mobbin.com/screens/fd0e54a5-45cc-4a47-be0d-3fdb7e804ec7)) | Segmented Daily/Weekly/Monthly control in the card header | `Card` only had a muted `meta` slot | `Card` takes `controls`, right-aligned in the heading row; on phone it drops under the title |
| Klaviyo compare plans ([Mobbin](https://mobbin.com/screens/5ccb7b7e-ec8e-4648-8c78-fd9c4f837334)) | Full-width ink "Select Plan" at the bottom of each plan card | Radio cards showed a small "Selected" mark | `RadioCards` takes `selectLabel`: an ink bar reading "Select", or "Selected" in the stage colour on the checked card. It is part of the radio, so the group keeps one tab stop and arrow-key selection |

## Provider

### P1 request overview

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Contra review ([Mobbin](https://mobbin.com/screens/5f2ace4d-850b-4397-ac6d-626aee1d5cc7)) | "Review Alex's project" block: ink left bar, title, short explanation, one ink action at the bottom right | An ink "Open what-if" button in the card head plus a separate status notice with its own "Open" button | One to-do block (`TodoBlock`) per request state with one ink action ("Open what-if", "Open offer", "Review and confirm", ...). When the open offer no longer fits, the block uses the warning bar and title colour |
| Contra review | Activity list under the request: dot, sentence, timestamp | No activity | `Activity` lists the request, each published offer and each client or provider decision, newest first, with times in the baseline zone |
| Contra review | Pre-launch checklist in the right rail (checked, current, empty circles) | Horizontal SM01 bar track inside the request card | SM01 progress moved to a "Progress" rail card as a vertical `Timeline` (aria-label "Request progress", current step `aria-current`) |
| GitLab issue sidebar ([Mobbin](https://mobbin.com/screens/b86a07bd-de40-4ec9-ab9c-a98a462b71fe)) | Label/value property rows with hairline separators | The rail mixed a hours total, the bars and the later release line | "Details" card with property rows: client, wanted by, kept for the client, release, working days, hours left, later release. The per-feature hour bars stay in their own rail card |

### P2 what-if

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Vercel usage | Segmented period control in the card header | "Forecast from" control sat in the body next to the expiry field | The forecast-day `SegmentedControl` is in the "Release timeline" card header. The quote expiry stays a separate field in the body, so the two still never change each other |
| Vercel usage | Breakdown table: header row, coloured dot, label, right-aligned figures | Three option cards, each with its own skill table | "Compare options" is a breakdown table: Option, Moves to Next, Freed, To buy, Internal cost (right-aligned). Each row is a toggle button (`aria-pressed`) with a stage dot when selected. Figure labels are read by screen readers and shown on phone |
| Vercel usage | Group rows ("Vercel Delivery Network") with dot + label rows under them | Flat scope list, status dot next to the status text | Scope table has a header row, "Requested by Maya" and "In Launch Dec 23" group rows, the dot before each name, right-aligned hours |
| Mercury ledger bars ([Mobbin](https://mobbin.com/screens/f3cc6753-dc1c-49ec-babb-99599b85f605)) | Ledger row: label, value and % on one line, thin bar underneath | 28 px stacked gauges | Hours check rows show "16 of 16 h" and the % covered, over a 6 px bar with the freed, spare, bought and short segments and the needed mark |
| Origin forecast scenario ([Mobbin](https://mobbin.com/screens/9613842d-d74e-49f6-aff2-222c8f5d36e5)) | "Save or discard 1 change" bar plus a review step before committing | Rewind and "Review and publish" in the page header | Sticky change bar at the bottom: "N changes since run 1", outline Rewind, ink "Review and publish Option A". The review step is P3 |

### P3 publish, waiting

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| PayPal preview as customer ([Mobbin](https://mobbin.com/screens/c6ebaab2-3369-4f7f-9e70-6577f528406f)) | Neutral info banner "Here's what your customer will see" | Side card titled "What Maya will see in the portal" | Neutral `Notice` above the preview: "Here's what Maya will see in the portal..." |
| PayPal preview as customer | Framed preview (window bar with three dots) of the real customer page | A hand-built summary of the offer | `ClientFrame` renders the client's own `OptionPlan` card from `previewClientView()`, which builds a would-be published revision and passes it through `toClientView()`. Only allowlisted fields reach the preview; with no price the frame says Maya sees no offer. Dots are neutral grey |
| PayPal preview as customer | Total and the action in a side card | Price form in the main card, publish at its bottom | "Set the offer" side card: numbered price and expiry fields, large total, ink "Publish to Maya", quiet "Back to what-if" |
| HubSpot quote review ([Mobbin](https://mobbin.com/screens/ee1728cb-adf2-42ab-a116-a439551b002c)) | "Quote expires" date set apart in the quote header | Expiry in a three-column fact grid | "Quote expires" is the first, shaded row of the side card's date list, above delivery date and forecast day |
| PayPal preview as customer | Same framed customer view | "Offer sent" showed only facts | The waiting state adds the frame built from `toClientView(view)`: what Maya sees now |

### P4 confirm, result, stale

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Deel request changes ([Mobbin](https://mobbin.com/screens/fe5ed0e5-bce3-4892-9e16-5a3a302c835c)) | Numbered form steps inside the card | Checks and the staffing checkbox stacked loosely | "Before you confirm" is a numbered list: 1 release unchanged, 2 offer still valid, 3 staffing lined up (when hours are bought) |
| Airbnb request progress | Summary as a vertical check timeline (received, preparing, ready) with timestamps | Result side card had a paragraph only | `Timeline` "Apply progress": You confirmed, Applying changes in Jira, Checking against Jira, Verified, each with its time and "n of m" detail. "Verified" is checked only when the execution is Verified; partial writes show a blocked step |
| Airbnb request progress | Same timeline for the blocked state | A single red-dot "Release changed" line | Stale side card: Maya accepted (time, checked), Release changed since the offer (blocked), Search again (todo) |

## Client

### C1 request, waiting, stale or expired, withdrawn

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Upwork contract waiting ([Mobbin](https://mobbin.com/screens/4846d9a0-9226-4c72-a409-7feaf73201b3)) | Centered single card, status pill by the title, big price | Two columns: offer card plus current plan card, "Your request" in a rail | One centered card (max 880 px) per state; the page title keeps the status pill; price at 32 px |
| Upwork contract waiting | Milestones as a vertical numbered/check timeline | Current plan as a two-column grid | "Milestones in your current plan" section uses `Timeline` with numbers: done milestones checked, in-progress current |
| Upwork contract waiting | Progress as a timeline | Waiting card used a dot list | "Where your request is" is a `Timeline`: Request sent (done), Provider is estimating (current), Offer for you to review |
| Upwork contract waiting | Everything about the contract in one card | "Your request" side card | "Your request" (quote, wanted by, protected chips, withdraw or ask to cancel) is the last section of the same card. The stale and expired offer card keeps its disabled Accept and Counter with the reason |

### C2 compare, counter

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Klaviyo compare plans | Cards side by side, small tag next to the name, price large | Radio cards with name, price and two text lines | `OptionPlan` card: name with tags ("Keeps Payment audit" when every protected feature stays, "Cheapest" among several), 32 px price, dates |
| Klaviyo compare plans | "Includes:" list with check and cross icons | "Moves to Next: ..." as one sentence | "Launch Dec 23 includes:" list: added and staying features with a check, moved ones with a cross and "moved to Next"; protected ones say "kept, as you asked" or "you protected this" |
| Klaviyo compare plans | Ink "Select" at the bottom; cards stack on phone | Small "Selected" mark | `selectLabel="Select"` bar; grid stacks at 360 px |
| Lyssna compare table ([Mobbin](https://mobbin.com/screens/9fef04ca-adbe-4b18-89db-eb82edbcbad1)) | One highlighted row for what the user cares about | The added row was tinted | Protected rows are highlighted (stage tint and a stage left edge, since protection is the client's selection). The added row is neutral with its "Not planned" tag |
| Deel request changes, Upwork approve offer | Numbered steps; ink action first, text cancel, one-line note | Outline Cancel before the ink Send | Counter keeps its numbered steps, puts ink "Send to provider" first, a quiet Cancel and a one-line note on what happens next |

### C3 accept

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Upwork approve offer ([Mobbin](https://mobbin.com/screens/5a453a0b-0caa-49d6-bb1b-68d0a75780e2)) | Status line ("Status: Awaiting your response", contract title) | Label/value summary list | Status pair: "Status: Waiting for your answer" and "Offer 1 · answer by Dec 20" |
| Upwork approve offer | Milestones table: name, delivery date, amount | Summary list | Table "What you accept": every feature with its note (added, stays, moves), delivery (date or Next release) and amount (price for the added work, "In your fixed price" for the rest) |
| Upwork approve offer | "Milestone total" line | Price inside the summary list | "Added to your fixed price: $200" total line |
| Upwork approve offer | Terms checkbox, then ink Approve (disabled until checked), outline Edit, text Decline, a note under the buttons | Accept and "Not yet", plus a "What happens next" side card | Consent checkbox (same wording), ink "Accept offer" disabled until checked, outline "Ask for a new offer", text "Withdraw request", and one line: "Accepting records your decision only..." The side card is gone |

### C4 pending, confirmed, verified, cancellation

| Reference | Pattern | Before | Change made |
| --- | --- | --- | --- |
| Selfridges decision pending ([Mobbin](https://mobbin.com/screens/8d4c6380-b082-4ea4-b7ff-f148cc0ceaf9)) | Horizontal numbered track, current step highlighted | None | `ProgressTrack`: 1 You accepted, 2 Your provider confirms, 3 Plan updated, 4 Checked. Done steps are ink with a check line, the current number uses the stage colour. The last label reads "Verified" only once checked |
| Selfridges decision pending | Big state title and an info pair ("Bag details submitted" / "Timeframe") | Explanation only inside the provider card | The page title stays the state; `InfoPair` under the track: "What happened" and "What happens next" for each phase |
| Selfridges decision pending | Summary table with a status pill | "Your decision" as a label/value list | "Your decision" card is a table: option, added price, delivered, and the "You accepted" pill |
| Hers status timeline | Vertical timeline: checks on done, current dot with an "in progress" chip, future muted; the final step checked only when it is done | Dashed circles | Provider confirmation uses `Timeline` with an "In progress" chip on the current step. The final step reads "Checked" until Resolved and "All changes verified" after. Pending states never show the word "verified" or the success colour |

## Not matched, and why

- Hers shows average durations ("avg 12 hrs"). Sela has no measured durations for provider confirmation, so the timeline has no time
  estimates.
- Contra and GitLab show avatars. Sela has display names only, so activity and properties use dots and text.
- PayPal and HubSpot show the full document (addresses, line items). The client view holds no addresses or line items, and showing hours
  or issue keys would break the privacy rules, so the frame shows the client's option card only.
- Klaviyo, Hers and Selfridges use green, orange or yellow accents. PILOT allows stage colour only on the current step, selections and
  data marks, so checks are ink (the added feature's check uses the stage tint), crosses use the warning colour, and the current step uses the stage colour.
- Selfridges' track stays in one row at 360 px with two-line labels; the numbers keep their alignment, but long labels wrap.
