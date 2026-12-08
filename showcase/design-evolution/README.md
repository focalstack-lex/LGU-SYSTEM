# Design evolution: May to October 2026

Screenshots of every major design stage of the COE Official Student Portal, from the initial commit to the present build. Each stage is the real client code at that commit, rendered with the same mock data (fictional names and figures, no live database), so the only thing that changes between folders is the design.

Overview grids: `overview-dashboard.jpg` and `overview-login.jpg` show all 14 stages side by side.

| # | Date | Commit | Stage | What changed |
| --- | --- | --- | --- | --- |
| 01 | 2026-05-11 | `d33152e` | Initial commit | First working build of the COE Budget Transparency System. |
| 02 | 2026-05-12 | `f076515` | Official logo and Lucide icons | Emojis replaced with Lucide SVG icons, real COE logo, mobile bottom navigation. |
| 03 | 2026-05-13 | `9b0d862` | Glassmorphism and theme switcher | Light and dark modes, splash screen, card ledger on mobile, glass search bar. |
| 04 | 2026-05-25 | `9eaedba` | Foundation modernization | Typography, semantic colors and layout density pass. |
| 05 | 2026-08-19 | `b8e7455` | Institutional portal login | Split login with Google SSO first, app made permanently dark. |
| 06 | 2026-08-20 | `abd2b2e` | Graphite, steel blue and engineering orange | New palette and Icon Park outline icons. |
| 07 | 2026-09-02 | `f5cc4cc` | Visual hierarchy overhaul | Card polish, five-tab mobile navigation with a More sheet, auto-hiding floating nav. |
| 08 | 2026-09-03 | `66ff86a` | Electric orange gradient | Vibrant gradient accent with luminous styling. |
| 09 | 2026-09-08 | `18d17c9` | Flat charcoal and coral | Gradients removed: flat dark charcoal surfaces with a coral accent. |
| 10 | 2026-09-09 | `32b0b7d` | Dashboard redesign polish | Financial summary hierarchy, minimalist announcements feed. |
| 11 | 2026-09-24 | `d4aa379` | Smoothness and skeletons | View transitions, spring physics and a matching loading skeleton. |
| 12 | 2026-09-28 | `20e81ad` | Soft coral palette | Lower intensity palette that is easier on the eyes. |
| 13 | 2026-10-06 | `3ecb2e8` | Navigation consolidation | Five sidebar entries with pill tabs, one button family. |
| 14 | 2026-10-09 | `9fad918` | Present | Color audit applied: one grey family, accent as information. |

Each folder holds eight shots:

- Desktop, 1440 x 900 at 2x: `login-desktop.png`, `dashboard-desktop.png`, `events-desktop.png`, `transactions-desktop.png`, `reports-desktop.png`
- Phone, 390 x 844 at 3x: `login-mobile.png`, `dashboard-mobile.png`, `transactions-mobile.png`

## Capture notes

- All shots are signed in as the mock administrator, so every stage shows the full navigation.
- 09 is shown in dark mode. That commit defaulted first visits to light mode, a default corrected hours later in `b0def76`.
- 07 uses `f5cc4cc`, the last commit of the 2026-09-01 navigation round, which started with `5a16a5a`.

## Regenerate

```bash
node scripts/capture-design-evolution.mjs
```

`--only=01,14` recaptures selected stages. The milestone list lives in `MILESTONES` at the top of the script.
