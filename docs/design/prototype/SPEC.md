# Sela restyle spec: "Moody Blues" stage-colour hierarchy

Product: Sela lets a freelancer (provider, inside a Jira project page) price a client's change request by moving features to a later release, and lets the client (Maya, in a JSM portal) accept, counter or withdraw. Sample: "Google sign-in request", Atlas, release "Launch Dec 23", later release "Next".

Goal from the owner: add colour depth so every stage of the flow has its own colour, and inside a stage the hierarchy goes deeper/darker for sub-levels (e.g. the "add a feature / what-if" stage is blue; its sub-choices are a darker blue). Bold, but nobody may get confused about where they are or what to click.

## 1. Neutral ramp (Moody Blues; chrome, surfaces and body text)

| token | hex | use |
|---|---|---|
| ink | #1A1D29 | primary text, app top bar background (dark) |
| charcoal | #3D3F4A | secondary text |
| muted | #5E6470 | muted/meta text (passes 4.5:1 on white and on #F3F4F6) |
| slate | #7D8491 | icons, disabled text on dark only, dividers on dark |
| silver | #B1B2B5 | disabled borders, ruler ticks |
| canvas | #F3F4F6 | page background |
| surface | #FFFFFF | cards |
| sunken | #ECEDF0 | wells, inactive tracks, skeletons |
| hairline | rgba(26,29,41,0.10) | every border (1px) |
| on-dark text | #FFFFFF primary, #B1B2B5 secondary (on #1A1D29) |

Replace every old Atlassian neutral: #172B4D→#1A1D29, #44546F→#3D3F4A, #626F86→#5E6470, #8590A2/#B3B9C4/#C1C7D0→#B1B2B5, #F7F8F9/#F4F5F7→#F3F4F6, #F1F2F4/#EBECF0/#DFE1E6→#ECEDF0, rgba(9,30,66,x)→rgba(26,29,41,x). The old link blue #0C66E4/#0055CC goes away: links take the stage d1 colour.

## 2. Stage hues (each colour MEANS a stage)

Each stage has 5 steps. d1 = level-1 (section headings, primary button, links, key figure). d2 = level-2, darker (selected sub-choice / selected option card / chosen day / active chip, with white text). d3 = deepest (stage band at top of page, white text). tint = soft fill for unselected sub-choices and info panels. line = border of tinted items.

| stage | screens | d1 | d2 | d3 | tint | line |
|---|---|---|---|---|---|---|
| 1 Request (violet-slate) | P1, P1Empty, PDenied, C1, C1Waiting, CDenied | #4A4F8C | #353A6E | #23264A | #EEEFF7 | #CFD1E8 |
| 2 Add a feature / What-if (blue) | Main (P2), P2Loading, C2 | #2F62B0 | #1F4886 | #142F59 | #E8EFF9 | #C4D4EE |
| 3 Offer (teal) | P3, PCounter, C3, C2Counter, C1Stale, CWithdraw | #1F6F78 | #165359 | #0D363B | #E5F1F2 | #B9DADD |
| 4 Confirm and apply (copper, the warm stage) | P4, P4Stale, PResult, C4 | #9A5A1F | #74431A | #4B2B11 | #F8EFE5 | #E8D2B6 |

All d1/d2/d3 pass 4.5:1 with white text and as text on white.

Semantic (meaning only, toned to sit in the palette): success #2E6B4F on #E6F2EB; warning #8A5A00 on #FBF1DC; danger #A3352B on #F9E7E5. "Verified" uses success. "Pending" uses the stage-4 tint, never success. Old orange #A54800/#C25100/#E56910/#FFF3EB family: if it means "cost / warning" use warning; if it was just decoration use stage colour.

## 3. Hierarchy rules (this is the point; apply on every screen)

- L0 App bar: full-width #1A1D29 bar, 48px tall, holds the Sela wordmark (white, 600), breadcrumb (#B1B2B5) and the role ("Provider · Jira" or "Client · Maya"). Neutral, no stage colour except the signature below.
- Signature: the **stage strip**, directly under the app bar on every screen: four segments "1 Request · 2 What-if · 3 Offer · 4 Confirm" (client side labels: "1 Request · 2 Compare · 3 Accept · 4 Result"). Done segments: d1 text with a small filled dot of their own stage colour. Current segment: d3 background of the current stage, white text, 600. Future segments: muted text, hollow dot. Height 40px, segments flex equally, wraps on phone (allow 2x2 grid under 480px via flex-wrap with min-width 160px). It is a nav landmark: `<nav aria-label="Stage">` with `aria-current="step"` on the current one. Real `<a>` links to the other screens' artboards are welcome where the target file exists in the same canvas (e.g. href="P1.dc.html").
- L1 Page header band: the page title block sits on a d3 band (white h1, #CFD1E8-ish light secondary text using rgba(255,255,255,0.72)), padding 24px 32px, full width of the content column, radius 16px (or flush full-bleed – pick one per file and keep it). Status pill on the band: white 12% bg, white text.
- L2 Section heading inside cards: d1 text, 600, 16px, preceded by a 8px square stage dot (radius 2px) in d1. No coloured left borders on cards (AI trope); no gradients; no glows; no coloured shadows.
- L3 Sub-choices (options, day pills, lock toggles, chips, tabs, option cards): unselected = tint bg + line border + d1 text; hover = slightly deeper (line bg); selected/checked = d2 bg + white text (or a d2 2px border on a white card when the card holds lots of text, plus a d2 "Selected" tag). Keyboard focus ring: 2px solid d1, offset 2px.
- L4 Body content: neutral ramp only. Numbers keep IBM Plex Mono with tabular-nums.
- Primary button: d1 bg, white text, radius 8px, min-height 40 (44 on phone). Hover: d2. Secondary: white bg, hairline border, ink text. Destructive: danger text.
- One stage per screen. A screen may *reference* another stage only through the stage strip, or a small tag in that stage's tint (e.g. a client "Accepted" chip on P4 can be stage-3 tint).
- Cards: white, 1px hairline, radius 12px, padding 20–24px, shadow none (or 0 1px 2px rgba(26,29,41,0.06)).
- Spacing on a 4px grid. Sentence case, no uppercase tracked labels, no emoji, no exclamation marks, weights 400/500/600 only.

## 4. What must NOT change

- Copy, data, numbers, sections and their order, interactivity (handlers, state, sc-if/sc-for), and the file's root sizing behaviour. You restyle; you don't redesign the content.
- The .dc.html format rules: keep `<script src="./support.js"></script>` exactly; `{{hole}}` is only a dotted lookup (no expressions); styles that depend on state are computed in renderVals() and bound whole (e.g. style="{{ d.style }}"); close every element, quote every attribute; no innerHTML; classic JS `class Component extends DCLogic`. If renderVals() builds style strings with old hex values, update those strings too.
- Do not touch canvas.json or the *Phone.dc.html wrapper files.
- Fonts stay Inter + IBM Plex Mono.
- Accessibility: real buttons/links/labels, 4.5:1 text contrast, colours that must be told apart also differ in lightness.

## 5. Done check per file

grep the file: none of #172B4D #44546F #626F86 #0C66E4 #0055CC #F7F8F9 #F4F5F7 #F1F2F4 rgba(9,30,66 remain; stage strip present with the right current stage; header band in that stage's d3; selected states in d2; no `{{ a + b }}` style holes.
