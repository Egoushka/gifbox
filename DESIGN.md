---
name: memebox
description: Desktop personal meme desk for finding, keeping, editing and remixing GIFs and still pictures.
colors:
  bg: "oklch(0.145 0.006 75)"
  surface: "oklch(0.19 0.007 75)"
  surface-2: "oklch(0.245 0.009 75)"
  line: "oklch(0.34 0.012 75)"
  text: "oklch(0.945 0.022 85)"
  muted: "oklch(0.74 0.018 85)"
  accent: "oklch(0.67 0.22 34)"
  on-accent: "oklch(0.16 0.02 30)"
  good: "oklch(0.78 0.12 150)"
  bad: "oklch(0.68 0.19 25)"
  warn: "oklch(0.82 0.15 82)"
typography:
  body: { fontFamily: "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif", fontSize: "16px", fontWeight: 400, lineHeight: "24px" }
  label: { fontFamily: "'Helvetica Neue', Helvetica, Arial, system-ui, sans-serif", fontSize: "13px", fontWeight: 600, lineHeight: "18px" }
  meta: { fontFamily: "ui-monospace, 'SF Mono', Menlo, Consolas, monospace", fontSize: "11px", fontWeight: 500, lineHeight: "16px" }
  heading: { fontFamily: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif", fontSize: "24px", fontWeight: 600, lineHeight: "1.1" }
  display: { fontFamily: "'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif", fontSize: "52px", fontWeight: 600, lineHeight: "0.94" }
rounded: { control: "2px", panel: "2px", image: "2px" }
spacing: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 5: "20px", 6: "24px", 8: "32px" }
components:
  button-primary: { backgroundColor: "{colors.accent}", textColor: "{colors.on-accent}", rounded: "{rounded.control}", height: "38px", shadow: "2px 2px 0 line" }
  button-secondary: { backgroundColor: "transparent", textColor: "{colors.text}", border: "1px solid line", rounded: "{rounded.control}", height: "38px" }
  chip: { backgroundColor: "transparent", textColor: "{colors.muted}", border: "1px solid line", rounded: "{rounded.control}", height: "32px" }
  chip-on: { backgroundColor: "{colors.text}", textColor: "{colors.bg}", rounded: "{rounded.control}", height: "32px" }
---

## Overview

Darkroom contact-sheet direction. A door for fast search and a desk for keeping, editing and remixing memes. Ink-black canvas, bone type, one vermillion signal. Flat hairlines replace rounded panels, gradients and glows. Images are the loudest thing on the page; chrome is a small masthead and text index.

## Colors

One dark set. No second accent hue.
- `bg` ink on every screen and margin.
- `surface` / `surface-2` only for editor panels, icon buttons and popovers; cards do not sit in boxes.
- `text` bone for titles and primary copy. `muted` for secondary copy and metadata, still above 4.5:1 on `bg`.
- `accent` vermillion for the single primary action, focus ring, active underline and selected image outline. `good` / `bad` / `warn` only for status and data.

## Typography

Three clearly distinct families and jobs:
- Serif display: wordmark, screen titles, landing question and figures that lead a view.
- Sans: body, labels, buttons, inputs.
- Mono: nav shortcut, source and kind metadata, timestamps, counts, key names, step numbers.
Weights in use: 400 body, 500 metadata, 600 labels/headings/names, 700 context/name emphasis, 600 serif display.

## Layout

Top masthead: wordmark, plain text index with a vermillion underline for the current screen, setup status as a small dot and words. Search landing is an asymmetric two-column desk; results are an unboxed contact sheet. Library, editor and settings use hairlines for sections instead of cards.

```
MEMEBOX   Search  Library  Remix  Editor  Generate  History  Taste  Settings     ● 6 to set up  [Jump]
---------------------------------------------------------------------------------------------------------
What should it           | 1 things to finish setup
say?                     | ------------------------------------------------
Search GIFs and ...      | [library] Your library
Recent  [facepalm] [cat] | [remix]   Remix from your stuff
                         | [editor]  Edit or meme
```

Results:
```
[huge underlined search field]
All 5   GIFs 3   Pictures 2                              5 shown
[image 01] [image 02] [image 03] [image 04]
title       title       title       title
source      source      source      source
```

## Elevation & Depth

No blur, no gradient, no soft glow. One depth language: a hard 2 px offset (`2px 2px 0 line`) on primary buttons and palette; focus and selection use a 2 px accent outline. Panels are flat surfaces separated by 1 px lines.

## Shapes

Sharp: 2 px radius on controls, images, panels and popovers. No pills, no 16 px rounded cards. Chips stay 32 px tall.

## Components

- Primary button: vermillion fill, ink text, 2 px hard offset, press moves 1 px and shrinks shadow. On results it copies the selected hit; one per region.
- Secondary button: transparent with hairline border; hover raises border to bone.
- Chips/filters: quiet text tags with a hairline on hover; selected is bone fill with ink text, and tab filters use a bone underline.
- Cards: borderless text blocks under a 1 px bordered image. No hover lift; hover brightens border. Sparse result sets show larger cards; actions are small labeled text buttons (Save, Edit, Hide), not glyph-only icons.
- Inputs: ink fill with hairline border; search field is an underlined serif line whose rule turns bone on focus, with the vermillion caret as the only accent.
- Status: dot + words in mono; banners are ruled notes, not rounded cards.

## Do's and Don'ts

- Do let images and serif headlines lead.
- Do keep one vermillion primary action per region.
- Don't import purple/violet gradients, glass blur, pill nav caps or lift animations.
- Don't put every item in a filled rounded card.
- Don't use tracked ALL-CAPS eyebrows above headings.

## Kept on purpose

- 2026-12-21: owner rejected the previous dark-purple rounded-card top-chrome design as "still same design". This file records the replacement direction.
- 2026-11-11: bold weight for emphasis; chips at least 24 px high; status labels readable; no heavy saturated secondary buttons.
- 2026-12-08: near-black canvas, serif names, quiet counts, dim everything but the focus.
- 2026-12-21: keep top masthead navigation, but as a plain text index, not a pill bar.
