# SCRUM-92 demo script: client and provider, Google sign-in request

Target length 3:00. Recorder: Zahran. Narration: agree wording with Fadil. Installation: a clean
install from the release candidate, prepared with kool bash (Tokyo). Rehearse once end to end before
recording (SCRUM-86).

Must show (ticket): Google sign-in request, a free swap that disappears, a counteroffer, a verified
result. Must make clear: what is a forecast versus a live Jira edit. Must hide: private data.

## Before recording

- Two browser profiles: provider (Jira project page "Sela") and client Maya (JSM portal). Never show
  both logged-in emails; use demo accounts only.
- Atlas sample data, release "Launch Dec 23", later release "Next". Check the "Sample data" badge is
  visible on every screen while in sample mode; switch to the live site only for the final apply.
- Hide bookmarks bar, notifications, other tabs. 1440x900 window, 100% zoom. Phone clip: 390px wide.
- Close the Jira issue panel that lists internal rates; the client view must never show rates, hours,
  internal cost or issue keys.

## Shot list

| # | Time | Side | Screen | Action | Narration (draft) |
| --- | --- | --- | --- | --- | --- |
| 1 | 0:00 | Client | C1 | Maya opens her request "Add Google sign-in" in the portal | "Maya wants Google sign-in in the Dec 23 launch. The price is fixed, so something has to give." |
| 2 | 0:15 | Client | C1 | Marks Payment audit as protected (client lock) | "She protects the one feature she cannot lose." |
| 3 | 0:25 | Provider | P1 | Provider opens the same request in Jira | "The provider sees the request next to the real release." |
| 4 | 0:35 | Provider | P2 | Forecast day Dec 18: free alternative (defer four small features, $0) | "This is a forecast, nothing in Jira has changed. Today the swap is free." |
| 5 | 0:55 | Provider | P2 | Move forecast day to Dec 19 with the keyboard | "Wait one day and the free swap disappears: two backend hours short, $200." |
| 6 | 1:10 | Provider | P2 | Lock a feature, compare three alternatives, then Rewind | "Locks re-run the search; rewind brings back the earlier result." |
| 7 | 1:25 | Provider | P3 | Sets customer price, publishes the Dec 18 offer; expiry shown separately | "Publishing sends only what Maya may see: what moves, price, delivery date." |
| 8 | 1:40 | Client | C2 | Maya compares options, her protected feature is kept | |
| 9 | 1:50 | Client | C2 Counter | Maya counters one option | "She can push back instead of just saying yes." |
| 10 | 2:05 | Provider | PCounter, P3 | Provider answers with a new revision; old one marked superseded | |
| 11 | 2:20 | Client | C3 | Maya accepts and gives consent | "Her acceptance alone cannot edit Jira." |
| 12 | 2:30 | Client | C4 | Status shows Pending, not verified | "Until the provider confirms, it stays pending." |
| 13 | 2:35 | Provider | P4 | Provider confirms the same revision and option, applies | "This is the live edit." |
| 14 | 2:45 | Provider | PResult | Applying, then verified by Jira readback | "Sela reads Jira back and only then says verified." |
| 15 | 2:55 | Client | C4 | Maya sees Verified with the new delivery date | "Same change, both sides, one version." |

## Judge walkthrough (text to submit with the video)

1. Install the app (see the judge installation package, SCRUM-89).
2. Open the Atlas sample in the Jira project page "Sela"; the sample badge marks sample data.
3. In the what-if workspace, move the forecast day from Dec 18 to Dec 19 and watch the free swap
   disappear; lock a feature; rewind.
4. Publish, then open the portal as the client, compare, counter or accept.
5. Confirm as the provider and apply; check the result reads back as verified.

## Open items for the team

- Narration sign-off: Fadil.
- Clean install and live site for shots 13–14: kool bash.
- Shots depend on SCRUM-85, SCRUM-87 (UI) and SCRUM-93 (apply + readback).
