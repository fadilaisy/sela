# Pilot v2: every decision traced to a Mobbin reference

| Decision | Reference (Mobbin) | What it does there |
|---|---|---|
| No dark app bar, no colour band behind the title. Title is plain ink text on the page, breadcrumb muted above it | Deel "Request changes", Linear settings, Mercury Team Spend | Title sits on the page background; colour is never used to frame the header |
| Primary button is ink #1A1D29 (Moody Blues), not a stage colour | Deel "Continue", Linear | The one strong action is black; colour is kept for meaning |
| Section headings are ink, 15px 600, no dots or coloured markers | Linear, Deel ("Custom agreement changes") | Hierarchy comes from size and spacing |
| Stage progress is a compact numbered stepper; only the current number carries the stage colour | Deel side stepper ("1 Refining EA language" / "2 Review") | Current step is a quiet filled item, future steps muted |
| Lists are white cards with hairline rows, status as text with a small dot | Linear settings rows, Vercel usage table | Rows are neutral; the dot is the only colour |
| Selected sub-choice = white/very light tint card with a 2px darker stage border and a "Selected" mark; never a full dark fill | YNAB filter chip "Money Available", Linear radio/toggle | Selection is a border/tint step, readable text stays ink |
| Segmented control for the forecast day | Vercel "Daily / Weekly / Monthly", OpenAI "Group by" | Grey track, selected segment raised |
| Colour depth lives in the data: one hue in light-to-dark steps (freed / spare / bought) | Mercury Team Spend allocation bar (two blues + legend dots), Snowflake (blue actual vs grey forecast) | The only multi-step colour on the page explains the numbers |
| Info notes are neutral boxes with an info icon | Deel "About custom agreement changes" | Neutral, not tinted |
| Form steps are numbered inside the card | Deel request changes (1 Add a reason, 2 Add your suggestions) | Numbers order the form instead of coloured headings |

Stage colours stay: What-if = blue (#2F62B0 / darker #1F4886 / deepest #142F59), Offer/Accept = teal (#1F6F78 / #165359). Per screen, the stage colour appears only in: current stepper number, selected sub-choices, focus ring, and the data marks.
