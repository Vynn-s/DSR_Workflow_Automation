---
name: CathedralFlow
description: Venue booking and approvals for San Pedro Cathedral, recorded as clearly as a parish ledger.
colors:
  ledger-blue: "#0F3B8C"
  ledger-blue-hover: "#0B2F70"
  ledger-blue-night: "#60A5FA"
  approved-green: "#007A41"
  approved-green-bright: "#00A859"
  pending-amber: "#B45309"
  returned-orange: "#C2410C"
  rejected-red: "#B91C1C"
  paper: "#FFFFFF"
  paper-sunk: "#FAFAFA"
  rule-line: "#E4E4E7"
  ink: "#18181B"
  ink-muted: "#52525B"
  night: "#030712"
  night-card: "#09090B"
  night-rule: "#27272A"
  night-ink: "#F4F4F5"
  night-ink-muted: "#A1A1AA"
typography:
  headline:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.33
rounded:
  md: "8px"
  lg: "12px"
  xl: "16px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "24px"
  xl: "32px"
components:
  button-primary:
    backgroundColor: "{colors.ledger-blue}"
    textColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    padding: "10px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.ledger-blue-hover}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "10px 16px"
    height: "40px"
  button-destructive:
    backgroundColor: "{colors.rejected-red}"
    textColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    padding: "10px 16px"
  card:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "24px"
  input:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "10px 14px"
    height: "40px"
  nav-item-active:
    backgroundColor: "{colors.ledger-blue}"
    textColor: "{colors.paper}"
    rounded: "{rounded.lg}"
    padding: "8px 16px"
  status-badge:
    rounded: "{rounded.full}"
    padding: "2px 10px"
    typography: "{typography.label}"
---

# Design System: CathedralFlow

## Overview

**Creative North Star: "The Parish Ledger"**

CathedralFlow should read like a well-kept ledger: calm, orderly, and easy to trust. Each page holds a single clear entry: a title that says where you are, one line saying what the page is for, and one obvious next step. Surfaces are white paper (or night ink in dark mode) divided by thin rules. Colour is kept for meaning: one blue for "do this", and the status colours for "this is where your request stands".

The density is that of a working tool used by occasional visitors. It should feel modern and quiet, like Linear or Stripe's dashboard rather than a marketing site. Ornament is earned only by the logo. Gradients, glows, hero banners and stacks of tinted tiles are noise in this world.

**Key Characteristics:**
- Flat, bordered surfaces; shadows only on things that float.
- One accent blue for action, and status colours for state, never for decoration.
- One sans-serif family, five sizes, 12px floor.
- Works identically in light and dark mode.

## Colors

A modern neutral zinc palette with one confident blue and a small set of status colours.

### Primary
- **Ledger Blue** (`ledger-blue`): primary buttons, active nav item, links, selected rows, focus rings in light mode. In dark mode, focus rings and links use **Night Blue** (`ledger-blue-night`) so they stay visible on the night background.

### Status (semantic only)
- **Approved Green** (`approved-green`, bright variant `approved-green-bright` for dark mode): approved requests and success confirmations only.
- **Pending Amber** (`pending-amber`): waiting for review, short-notice warnings.
- **Returned Orange** (`returned-orange`): returned for revision. The requester must act.
- **Rejected Red** (`rejected-red`): rejected requests and destructive actions.

### Neutral
- **Paper / Paper Sunk** (`paper`, `paper-sunk`): page and card backgrounds; the sunk tone marks table headers and quiet wells.
- **Rule Line** (`rule-line`): every border and divider.
- **Ink / Ink Muted** (`ink`, `ink-muted`): body text and secondary text (≥4.5:1 on paper).
- **Night / Night Card / Night Rule / Night Ink**: the dark-mode counterparts.

### Named Rules
**The One Blue Rule.** Only Ledger Blue means "primary action". Green never decorates a button. It only ever means approved or success.

**The Status Source Rule.** Status colours come from `lib/status.ts` (`statusBadgeClass`, `statusLabel`). A page never invents its own status colours.

## Typography

**Body Font:** Plus Jakarta Sans (with system-ui, sans-serif)

**Character:** One friendly, legible geometric sans in a few weights. Hierarchy comes from size and weight, not from extra families. (Playfair Display is loaded but is not part of the app's working type.)

### Hierarchy
- **Headline** (700, 1.5rem, 1.25): page titles, via `PageHeader` only.
- **Title** (600, 1.125rem, 1.4): card and section headings.
- **Body** (400, 0.875rem, 1.6): content, descriptions, table cells. Keep prose near 65ch.
- **Label** (600, 0.75rem): field labels, badges, metadata. Sentence case; uppercase is reserved for the occasional table header.

### Named Rules
**The 12px Floor Rule.** No text smaller than 12px (`text-xs`). `text-[9px]`, `text-[10px]` and `text-[11px]` are legacy and are removed as pages are touched.

**The Weight Budget Rule.** Use weights 400, 600 and 700 only; `font-black` is retired.

## Layout

The page container is centred at a maximum of 1280px, with 16px gutters on phones, 24px on tablets and 32px on desktop. Spacing follows a 4px base scale (4, 8, 16, 24, 32). Page header to content is 24px, and sibling cards sit 16–24px apart.

The sticky shell holds both the header and the nav, so destinations never scroll away. Nav items wrap onto a second line at 375px rather than scrolling sideways.

Dense tables become stacked cards below the `md` breakpoint (768px), or scroll sideways inside their own card. The page itself never scrolls horizontally. List-and-detail screens are two columns at `lg` and above. On phones they stack, and selecting an item scrolls its detail into view.

## Elevation & Depth

The system is flat. Depth comes from 1px Rule Line borders and the Paper Sunk tone, not from shadows. Shadows appear only on elements that float above the page: dialogs, popovers, menus and toasts.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 10px 30px rgb(0 0 0 / 0.12)`): dialogs, popovers, dropdown menus.
- **Hairline** (`box-shadow: 0 1px 2px rgb(0 0 0 / 0.05)`): optional on the active nav item and primary button.

### Named Rules
**The Flat Page Rule.** Cards never carry a resting shadow. If a card needs to stand out, it gets a better heading, not a shadow.

## Shapes

Corners are softly rounded: 8px for small controls, 12px for buttons, inputs and nav items, and 16px for cards. Pills (`full`) are used only for status badges and count chips. Corners never exceed 16px (`rounded-3xl` is retired).

## Components

### Buttons
- **Shape:** 12px radius, 40px tall (44px touch target with spacing).
- **Primary:** Ledger Blue background, white text, 600 weight. One per view.
- **Outline:** a transparent button with a Rule Line border and Ink text. Used for secondary actions such as Save draft, Cancel and Retry.
- **Destructive:** solid Rejected Red. Used only after an `AlertDialog` that states the consequence.
- **Hover / Focus:** hover darkens the fill. Focus shows a 2px outline offset by 2px: Ledger Blue in light mode, Night Blue in dark mode. The global `:focus-visible` rule draws it.

### Status badges
- **Style:** pill, label size, tinted background with a darker text of the same hue and a 1px border. Always from `statusBadgeClass`, with text from `statusLabel`.

### Cards / Containers
- **Corner Style:** 16px.
- **Background:** Paper (Night Card in dark mode).
- **Border:** 1px Rule Line.
- **Internal Padding:** 16px on phones, 24px from `sm` up.

### Inputs / Fields
- **Style:** 1px border, Paper background, 12px radius, 40px tall. Text is 14px (16px on phones to avoid iOS zoom).
- **Focus:** Ledger Blue border plus a 3px ring at 35% (Night Blue in dark mode).
- **Error:** Rejected Red border, with a plain-language message directly under the field linked by `aria-describedby`.

### Navigation
- **Style:** a row of bordered pill-rect links with an icon and a short label ("Approvals", "Audit Log").
- **Active:** solid Ledger Blue with white text.
- **Mobile:** wraps; never hides a destination. The Notifications item shows a red unread count.

### Page header
`PageHeader` holds the title, a one-line description, and at most one primary action plus one secondary action. Breadcrumbs appear only on pages two levels deep.

### Empty, loading and error states
Skeletons (`SkeletonRows`) appear while loading; numbers are never shown as 0 before the data arrives. `EmptyState` has an icon, a title, a one-line reason and a next action. `ErrorState` has a plain message and a "Try again" button.

## Do's and Don'ts

### Do:
- **Do** give every page a `PageHeader` with one primary action.
- **Do** use Ledger Blue for the single primary action and outline buttons for everything else.
- **Do** take status colour and wording from `lib/status.ts`.
- **Do** show business rules (3-day notice, 6 AM–10 PM Manila time, capacity) before the user can break them.
- **Do** check every change at 375px and 1440px, in light and dark mode.

### Don't:
- **Don't** use gradients, glows, or marketing-style hero banners inside the app.
- **Don't** use green, gold or any second colour as a primary button.
- **Don't** set text below 12px or use `font-black`.
- **Don't** put a resting shadow on a card.
- **Don't** hardcode hex colours in pages; use the `brand`, `success` and `gold` theme tokens, or the status helpers.
