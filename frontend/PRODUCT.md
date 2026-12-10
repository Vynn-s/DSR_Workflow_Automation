# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Requesters:** ministry and parish-organization members, and also public parishioners, who book San Pedro Cathedral venues. They use it now and then, often on a phone, and many are first-time users.
- **Approvers:** the Parish Secretary and the Parish Priest. They work through a queue of pending requests and approve, return or reject each one.
- **Administrators:** they manage users and venues, read the audit log, and watch the workload and conflict signals.

## Product Purpose
CathedralFlow (San Pedro Cathedral, Davao City) replaces texts, verbal coordination and paper forms for venue and facility requests. Every request goes through a defined workflow that checks for conflicts and leaves an audit trail.

Success means:
- no double-bookings;
- the parish rules are applied the same way every time;
- a clear record of who approved what, and when.

## Positioning
A workflow built around governance for a faith-based organization with a hierarchy of authority. A Decision Support System (DSS) gives approvers advice on each request, and the advice is never binding.

## Operating Context
- **Request lifecycle:** Draft → Pending → Approved / Rejected / Returned for revision. Approval is a single stage while a request is Pending.
- **Review:** approvers read the DSS panel and decide. Rejecting or returning a request requires remarks. A returned request is edited and resubmitted by the requester.
- **Deployment:** frontend on Vercel, backend on Render, data and sign-in on Supabase.

## Capabilities and Constraints
- These business rules are fixed and must not change:
  - at least 3 days' advance notice;
  - venue capacity;
  - ministry authorization;
  - no overlapping bookings;
  - bookings between 06:00 and 22:00, Manila time;
  - required signatures;
  - attachments are optional.
- UI stack: React 18, Vite, Tailwind 4, shadcn/Radix. shadcn is the only UI library, and no new dependencies are added without approval.
- Terms such as "DSR" and "DSS" are internal or research terms. Avoid them in copy that users see, or explain them.

## Brand Commitments
- **Name:** San Pedro Cathedral; the product name is CathedralFlow.
- **Logo:** `public/logo.png`.
- **Colors:** the parish colours (blue #0F3B8C, green #00A859, gold #C99700) are heritage, not binding. The owner allows a modern palette; DESIGN.md owns colour decisions.
- **Voice:** plain and warm, in simple everyday English, respectful of the parish setting, and without jargon.

## Evidence on Hand
- The system was evaluated with 32 participants using ISO/IEC 25010, SUS, TAM and a digital-readiness assessment (capstone, Mapúa Malayan Colleges Mindanao). See the repo README.
- No testimonials or published metrics are on hand. Do not invent any.

## Product Principles
1. A first-time user always knows where they are, what the page is for, and what to do next.
2. Show a rule before someone breaks it, not only in the error afterwards.
3. Every decision has a visible consequence and leaves a record.
4. DSS advice informs people and never decides for them.
5. It has to work on a cheap phone over a slow connection.

## Accessibility & Inclusion
- WCAG 2.1 AA: contrast, keyboard access, visible focus and labels.
- Light and dark mode must both fully work.
- Pages stay light for low-end phones and slow data.
