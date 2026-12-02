# MathLab Studio — design system

Confirmed with the owner on 2026-12-02 through the ray-frontend-design interview.

| Decision | Value |
|---|---|
| Scope | Whole app; New research has three entry points (Continue from GitHub, Discover with Muse, Custom) |
| Theme | Minimal résumé style (owner's portfolio): warm paper, ink text, hairlines, no gradients, no 3D |
| Modes | Light by default; dark switch in the sidebar, remembered (`theme-v3`) |
| Layout | Sticky left sidebar (navigation + my studies) and document-style content, max width 1160 px; entries are “identifier column + content column”; solid rules between sections, dashed rules between items |
| Density | Moderate (≈5/10) |
| Elements | Sidebar, forms, tabs, route map, empty/loading/error states, statistics strip, evidence drawer, timeline |
| Motion | Light: 150 ms colour/border transitions, 1 px hover lift, drawer slide-in, a slow “breathe” for waiting on Muse; all disabled under `prefers-reduced-motion` |
| AI-template control | Strict: no eyebrow labels, no row of identical cards, no fake data, plain copy |
| Narrow windows | Below 900 px the sidebar becomes a drawer behind a menu button; content becomes one column |
| Performance | Relaxed (local app): open ≤ 1.5 s, no heavy effects |

## Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | `#f7f6f2` | `#0f1114` | page |
| `--panel` | `#ffffff` | `#171a1f` | cards, drawers |
| `--panel-2` | `#efede7` | `#14171b` | inset fields, hover |
| `--line` / `--line-strong` | `#e3e0d8` / `#d3cfc4` | `#262a31` / `#343944` | hairlines |
| `--ink` / `--ink-2` / `--ink-3` | `#16181d` / `#3a3f48` / `#636874` | `#ecebe6` / `#c9cac6` / `#9499a3` | text |
| `--accent` | `#1d4ed8` | `#8fb0ff` | links, focus, progress |
| `--gold` | `#a86a00` | `#f0bf4c` | only “proved / submitted” marks |
| `--ok` / `--warn` / `--bad` | `#0d7a52` / `#c2410c` / `#b42318` | `#5fd4a3` / `#ff9466` / `#ff7a6e` | status |

Fonts (bundled offline with @fontsource, SIL OFL 1.1): Instrument Serif (titles, large numerals), Hanken Grotesk (text; Chinese falls back to PingFang SC), JetBrains Mono (ids, dates, hashes).

Components (`src/ui.tsx`): primary button = ink solid, secondary = paper with hairline; cards radius 14 px with a hairline and a very light shadow; neutral tags are 4 % ink with a hairline (colour only for status); focus ring 2 px accent. `PageHeader`, `StatStrip`, `Entry`, `Drawer`, `Timeline`, `ScoreBar` implement the layout rules above. `Tex` renders `$…$` math plus escaped `**bold**`, `` `code` `` and link text (never raw HTML or clickable repository URLs).
