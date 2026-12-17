# Free stand-ins for paid and system fonts

When the target site self-hosts a licensed or system-only face, don't copy the font file. Swap in the free face below and say so in the clone report. Every substitute except DejaVu Sans is on Google Fonts (checked 2026-10-21), so `impeccable/scripts/fetch-fonts.mjs` can fetch it.

Mapping from desigma's font substitution table (`crates/desigma-fonts/src/subst.rs`, deepfounder-ai/desigma, Apache-2.0), added to ATLAS in v10.22 (harvest finding 42).

## Same metrics: a drop-in, no layout shift

These open faces were drawn to the original's character widths, so line breaks and box sizes match.

| Paid or system face | Free face |
|---|---|
| Helvetica, Arial | Arimo |
| Times, Times New Roman | Tinos |
| Courier, Courier New | Cousine |
| Calibri | Carlito |
| Cambria | Caladea |

## Look-alikes: close in feel, not in metrics

Widths differ, so re-check line breaks and container heights at every breakpoint after the swap.

| Paid or system face | Free face |
|---|---|
| SF Pro (Text, Display, Rounded), `-apple-system`, `BlinkMacSystemFont`, `system-ui`, Segoe UI, Helvetica Neue, Graphik, Circular, Proxima Nova, Whyte | Inter |
| Georgia | Gelasio |
| Verdana | DejaVu Sans (not on Google Fonts: self-host it) |
| Menlo, Monaco, SF Mono, Consolas, `ui-monospace` | JetBrains Mono |
| Gotham | Montserrat |
| Futura | Jost |

A face that is not in either table: pick the closest Google Fonts family by x-height and width, and note the swap as a visible difference in the report.
