# Visual research: what the best-looking examples have in common

Collected 2026-12. Praise for card-game UIs comes mostly from reviews and developer posts, not formal studies. Values for
Linear and Raycast come partly from unofficial reverse-engineered summaries.

## Card games

- **Legends of Runeterra.**
  - Reviewers praise the "slick interface design... loaded with small touches to make everything clear."
    — <https://www.pcworld.idg.com.au/article/679930/legends-runeterra-review-riot-card-game-may-trumped-hearthstone/>
  - Riot calls it deliberately skeuomorphic: "Everything you interact with should feel like it's a physical object."
    — <https://riotgames.com/en/news/complementary-visual-design-in-spirit-blossom>
- **Hearthstone.**
  - The GDC 2015 talk argued that "the UI is the game." Cards tilt when dragged, and the board reacts when clicked.
    — <https://gdcvault.com/play/1022036/Hearthstone-How-to-Create-an>
  - The art lead ranked numbers, title and art as the top priorities for readability.
    — <https://hearthstone.blizzard.com/en-gb/blog/13023802>
- **Balatro.**
  - Praised for its style and for feedback stacked in layers.
  - The CRT filter is called "headache inducing," so shader effects must be optional.
    — <https://cardgamer.com/reviews/balatro-review/>
- **Marvel Snap.** Called "a visual feast," but criticised for a busy UX outside matches.
  — <https://gamesradar.com/marvel-snap-review>
- **Gwent Homecoming.** Card art is "on full display on the board."
  — <https://techraptor.net/content/gwent-homecoming-preview>
- **MTG Arena.** Criticised for overlapping cards that hide text, blocking lines that tangle, dimmed tapped cards, and
  effects that cover the board.
  — <https://pcgamer.com/its-a-good-sign-that-our-biggest-magic-the-gathering-arena-concerns-are-cosmetic>

## App chrome

- **Linear.**
  - Theme built in LCH colour space from base, accent and contrast.
  - Elevation shown with black and white opacities.
  - Accent colour "limited" for a timeless look.
  - Inter Display for headings.
  - Source: <https://linear.app/now/how-we-redesigned-the-linear-ui>
- **Raycast.** Surfaces step up in small tone increments, with 1px hairlines at 6–10% white and almost no shadows.
- **Discord (2025).** Several dark levels and a compact/default/spacious density setting.
  — <https://www.engadget.com/gaming/pc/discords-redesigned-pc-app-has-multiple-dark-modes-a-new-overlay-and-more-160019822.html>
- **Material dark theme.**
  - Avoid pure black, make elevated surfaces lighter, and use desaturated colours because saturated ones "vibrate."
    — <https://m2.material.io/design/color/dark-theme>

## Motion

- **Balatro-style juice** (secondary analyses): <https://blakecrosley.com/guides/design/balatro> and
  <https://80.lv/articles/balatro-s-card-movements-shaders-recreated-in-unity>
  - Hover lifts the card 12px and scales it 1.05 over 150ms.
  - Selection lifts it 24px and scales it 1.08.
  - Counters roll on an overshoot curve.
  - Shake is scaled to how big the event is.
- **Material 3 easing tokens**: standard (.2,0,0,1), emphasized-decelerate (.05,.7,.1,1), emphasized-accelerate
  (.3,0,.8,.15).
- **WCAG 2.3.3**: honour `prefers-reduced-motion` and offer an in-app toggle.
  — <https://w3.org/WAI/WCAG21/Understanding/animation-from-interactions>

## Type and icons

- **Fonts.**
  - Inter is OFL, with tabular figures. Geist and Geist Mono are OFL.
  - Cinzel is the free stand-in for Riot's Beaufort, which is commercial.
  - Spectral works for lore and flavor text.
- **Lucide** (ISC licence) for app icons.
- **Andrew Gioia's Mana** (font OFL, CSS MIT): <https://github.com/andrewgioia/mana>
- **Keyrune** (font OFL, but its CSS is GPL-3.0, so we write our own CSS): <https://github.com/andrewgioia/keyrune>
- **Game-icons.net** (CC BY 3.0, attribution required).

## Cards on the battlefield

- Hearthstone pins stats to fixed corners and frames a minion that can attack in bright green.
  — <https://hearthstone.wiki.gg/wiki/Minions>
- Arena players report power/toughness that couldn't be read on alternate-art cards, so P/T should be drawn by the UI.
  — <https://feedback.wizards.com/forums/918667-mtg-arena-bugs-product-suggestions/suggestions/47710475-bug-can-t-see-power-toughness-for-fynn-the-fang>
