# Design system: Sage

How every page of the portal looks, and which ready-made piece to use. Agreed by the owner on 24 Dec 2026 (spec U3, U3a).
Modelled on the calm, editorial AUREL dashboard, in soft greens and white. The owner chose this palette over navy, brown and other greens.

## The idea
A well-kept account book: soft green-white cards on a pale sage page beside a pale green menu (no pure white in light mode, owner 25 Dec 2026, to be easier on the eyes), thin lines, plenty of order and very little strong colour.

1. **Strong green is for the main button only.** The menu, the selected thing and at most **one** key figure on a page are soft green.
2. **Colour means something.** Sage is a link, the selected thing, or data. The brighter green (done), blue (in progress), amber and red are statuses, always with a word.
3. **Lines, not shadows.** Cards have a hairline border. Only things that float (menus, dialogs) have a shadow.
4. **The serif speaks, the sans works.** Headings and figures in the serif at normal weight; everything you read, press or fill in is in the sans.
5. **One main action per screen.** The rest are white buttons or links.

Avoid: gradients, blurred glass, colourful cards, big icons in tinted boxes, all-caps labels, oversized headings, boxes inside boxes.

## Colour
Every colour lives in `frontend/src/index.css`, and nowhere else. Its opening comment lists each class and its job. Dark mode needs no extra classes: the same class gives the right colour in both modes.

| Use | Class |
|---|---|
| Page / card / hairline | `bg-slate-950` / `glass-panel` / `border-slate-800` |
| Quiet area inside a card | `surface-subtle` |
| The one key figure | `surface-ink` (through `<Stat ink>`) |
| Heading / body / secondary / muted text | `text-white` / `text-slate-300` / `text-slate-400` / `text-slate-500` |
| Link | `text-brand-300` |
| Selected row in a list | `row-on` |
| Bar, meter, progress | `chart-mark` on `chart-track` |

Three traps:
- `slate-600` is for faint icons, never text.
- `brand-600` is too dark for a bar in dark mode, so use `chart-mark`.
- Sage and the "done" green are close, so never show a status with `brand`. Something still in progress (Submitted, not checked yet) is `info`, which is blue.

On the menu and the key figure card, `text-on-brand` and `text-ink-200` give the right text for that surface: dark in light mode, light in dark mode. Everywhere else `on-brand` is white.

## Type
| Piece | Class | Size |
|---|---|---|
| Page title | `page-title` | serif 26 / 30 px |
| Card title | `card-title` | serif 18 px |
| Key figure | `figure` | serif 26 px |
| Small figure in a row of facts | `font-display text-xl` | serif 20 px |
| Side-panel heading | `text-sm font-semibold` | sans 14 px |
| Body, fields, buttons | `text-sm` | sans 14 px (fields 16 px on a phone, so it does not zoom) |
| Labels, notes | `text-[13px]` or `text-xs` | sans 13 / 12 px |
| Application and family IDs | `font-mono text-xs` | mono 12 px |

Fonts: Source Serif 4, Noto Sans, IBM Plex Mono, with Noto Serif Gujarati and Noto Sans Gujarati. Numbers in columns use `tabular-nums` and line up on the right.

## Space and shape
- One page width: `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8`, so the title lines up with what is below it.
- 16 px (`gap-4`) between cards. 20 to 24 px inside a card; 12 px above and below a table row.
- Corners: fields and buttons 6 px (`rounded-lg`), cards 8 px (`rounded-xl`). Full rounding only for initials, badges and bars.
- A form stays 44 rem wide at most, so lines stay readable.

## Ready-made pieces
| Need | Use |
|---|---|
| Top of a page | `PageHeader`; for a page with a way back, `FormPage` |
| Button | `Button`: `primary` (one per screen), `secondary`, `ghost`, `danger` |
| Key figure | `Stat` |
| Status or tag | `Badge`. A status gets a dot by itself; a role or tag does not |
| Message | `Alert` |
| Parts of a page | `tabs` + `tab` with `role="tab"` and `aria-selected` |
| A small set of choices or filters | `segments` + `segment` with `aria-pressed` or `aria-checked` |
| Section list beside Settings and Admin | `side-link` with `aria-current="page"` |
| A person | `avatar` with `getInitials(name)` |
| Fields | `fieldCls` and `labelCls` in `utils/formFields.js`, `SelectBox`, `YesNo` |
| Stages of an application | `ApplicationProgress` |

**Tables** live in one card: search and filters, a line of column names (`table-head`), rows of two short lines, then "Showing 1–10 of 19" and the pages. On a phone each row becomes a short list with its own words. The whole row opens.

**Charts** use one green. Hairline grid, a small scale at the side, the number on hover or keyboard focus, and the same numbers as a table.

**Movement** only answers something the person did: a page fading in, a menu opening. Nothing loops, and it stops for anyone who has asked their device for less motion.

## Before a page is done
- Light and dark; 1440, 820 and 360 px wide with no sideways scroll; English and Gujarati.
- Keyboard: every control can be reached and its focus is visible.
- Text contrast meets WCAG AA (4.5 to 1; 3 to 1 for large text, bars and icons).
- New words are in both files in `frontend/src/locales`.
