# FocusFlow design decisions

Reference: nine Stitch exports and `focusflow/DESIGN.md` under `frontend/` (local design references are ignored by the supplied `.gitignore`).

- Cream canvas (`#F6F4EF`), white cards, charcoal text; semantic CSS variables provide equivalent dark and high-contrast palettes.
- Primary uses Stitch's darker indigo (`#3250D3`, represented in HSL); the lighter `#4F6BED` is not used behind small white text. Teal uses the darker accessible `#006B57` variant.
- Controls use 8px corners; cards use 16px. These resolve conflicting exported radius scales. Pills are reserved for status.
- Atkinson Hyperlegible Next is the default, served locally. Reader defaults: 19px, 1.8 line height, 0.25px letter spacing, at most 64ch. Controls can increase to 32px, 2.4 line height, and 2px spacing.
- Spacing: 6/12/20/32/48px, 24px desktop gutters, 16px mobile gutters. Desktop retains the reader and reading aids; Phase 2/3 side panels are omitted.
- The isolation mask de-emphasizes inactive text with an AA-compliant muted foreground, not opacity or blur. Active text gains an indigo anchor and quiet tint. No decorative animation.
- Focus indicators remain visible. Controls have 44px minimum targets. Themes are checked using axe and explicit contrast tests; reduced motion and forced colors remain supported.

Fonts and original licenses are in `public/fonts/`. Sources: [Google Fonts](https://github.com/google/fonts/tree/main/ofl/atkinsonhyperlegiblenext), [OpenDyslexic](https://github.com/antijingoist/opendyslexic/tree/main/compiled).
