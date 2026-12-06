# Journal

## Session start — 2026-12-06 14:01 UTC

Directory was empty. Available tools: Node 26, Python 3.14, Firefox, Chromium through
`agent-browser`, ffmpeg. No package installation was needed.

### Chosen project: **WEFT — a small loom for small songs**

A self-contained browser instrument. The user weaves a 10 × 16 cloth: each stitch is a note,
each yarn colour is a voice, and the loom plays the cloth back as a looping piece with a
generated pad/bass accompaniment. Drag across a row to lay stitches; drag across filled
stitches to unpick them. A small wooden shuttle scans the cloth and makes the weave audible.

**Why this:** it fits the hour, needs no assets or network, and joins a tactile craft metaphor
to a real musical mechanic. The result can be looked at, heard, edited, and exported.

**Definition of done:**
- `index.html` opens directly with no server or install.
- 10 × 16 weave grid; paint and erase with mouse/touch.
- Web Audio plucks mapped to a D-minor pentatonic scale, colour-coded voices.
- Play/pause, tempo, clear, random pattern, undo, PNG export.
- Preloaded demo pattern so the first play is musical.
- Responsive, readable, visually intentional.
- README with run instructions and credits; this journal current.

**Assumptions:**
- Modern browser with Web Audio and Canvas 2D. Firefox and Chromium are the test targets.
- Sound requires a user gesture; the page starts silent with a visible play control.
- Desktop-first. Mobile works, but 16 rows in a phone-width canvas makes precise touch
  painting fiddly; this is documented in the README.
- No external fonts, samples, images, or libraries. Everything is generated.

---

## Time log

All timestamps below are UTC.

- **14:01** — start. Checked directory, runtimes, browsers. Chose WEFT and wrote this brief.
- **14:03** — fixed the musical scope: 10 columns of D-minor pentatonic (D4–C6), 16 rows,
  four bars of four rows. Chords: Dm7 → Bbmaj7 → F6 → C6. This gives random patterns a
  reliable harmonic floor and makes the demo immediately playable.
- **14:05** — built `index.html` and `style.css`: dark atelier, walnut frame, serif title,
  control deck, palette, hints, responsive fallback.
- **14:07** — built `app.js` v1: Canvas loom, stitch painting/erasing, pointer capture,
  history/undo, playback clock, visual playhead, particles, generative random pattern.
- **14:09** — ran `node --check` (clean). Took a Firefox headless screenshot at 1440×1000.
  The layout, frame, warp, stitches, and controls all rendered.
- **14:11** — switched to Chromium via `agent-browser` for interaction testing. Verified:
  painting a row adds exactly the expected cells; dragging over filled stitches erases;
  Backspace restores the prior state; play sets the audio context to `running` and the
  scheduler advances.
- **14:13** — added a moving shuttle along the playhead, a glowing plucked-warp column,
  and chord names in the right margin. Random patterns were increased from about 12 to about
  18 stitches on average so generated cloths have more visual weight.
- **14:15** — tested the **keep** button: it downloads a valid 900×620 transparent PNG of the
  loom. Verified with `agent-browser download` and by opening the PNG.
- **14:17** — audio check. Recorded six seconds with MediaRecorder from the master graph and
  measured with ffmpeg. First pass was **−29.8 LUFS** integrated — far too quiet. Raised the
  output stage to 2.8× and added a final limiter (threshold −3 dB, ratio 14:1). Re-measured:
  **−18.5 LUFS integrated**, **−1.5 dBFS true peak**, no clipping, clear harmonic lines in
  the spectrogram. This is the level the shipped build uses.
- **14:19** — changed the third chord from Fmaj7 to F6 to avoid a low E against the F
  melody notes; changed row 15 of the demo from F5 to G5 for a cleaner resolution into Dm.
- **14:20** — mobile screenshot at 390×844. Layout fits, controls stack, title remains
  legible. Noted the expected trade-off: rows are only ~11 CSS pixels high on a phone.
- **14:21** — accessibility audit with axe-core: **0 violations**, one manual
  color-contrast item caused by gradient backgrounds. No missing labels or roles.
- **14:23** — final visual verification in Chromium at 1440×1000, static and playing. Saved
  `preview.png` and wrote `README.md` and `LICENSE`.
- **14:25** — added guards around the audio scheduling helpers and reviewed the pointer,
  history, and playback paths. No new page or console errors.
- **14:27** — performance pass. Headless Chromium was drawing the entire loom every frame,
  including 26 wood-grain curves and a per-cell gradient: measured ~8–15 fps in software.
  Pre-rendered the frame, vignette, and five stitch tiles into offscreen canvases; removed the
  expensive CSS drop-shadow filter and the full-screen `soft-light` grain blend. The same
  headless measurement rose to ~29 fps, above a bare 1800×1240 canvas loop on the same
  machine (~26 fps). A GPU browser should hold 60 fps, but that is not verified here.
- **14:30** — final QA and documentation update. Fresh Chromium load, no page/console errors;
  axe-core 0 violations (19 passes, one manual gradient-contrast review); `node --check` clean.
- **14:32** — mobile polish. Moved the hint pill below the canvas under 760 px so it no longer
  covers the bottom rows; verified 390×844 with no horizontal overflow and the full loom visible.
- **14:33** — final details: dark wooden shuttle (it read as a gold note when it crossed a
  stitch), current-chord highlight in the margin, save-button feedback ("kept"), favicon and
  theme colour. Re-tested save: downloads a valid PNG and the label returns to "keep".
- **14:34** — regenerated `preview.png` from the current build; final fresh-load screenshot and
  accessibility audit. The session ends with all deliverables in place.
- **14:37** — cross-browser polish: replaced the native range appearance with explicit gold
  track/thumb styles, because Firefox rendered the default thumb cool-white. Rechecked a
  headless Firefox screenshot and the Chromium build; both now show the intended control.

---

## Decisions

- **Fixed grid instead of a growing cloth.** A growing cloth is more literally a loom, but
  makes revision and looping awkward. A fixed 10 × 16 score lets the user repaint and undo
  any stitch while still reading as woven cloth.
- **D minor pentatonic + four-chord pad.** Constraining pitches means a random doodle sounds
  intentional, and the generated accompaniment gives sparse patterns a body. Rejected a
  major scale: the minor-pentatonic avoid-notes made faster, denser sketching more forgiving.
- **Colour = voice.** The palette has a musical job, not just a visual one: amber harp, rose
  glass, sage wood, indigo air, bone mute. Rejected separate timbre and colour controls as
  unnecessary for a one-hour toy.
- **Lookahead audio scheduling.** Rows are scheduled on the Web Audio clock with a short
  horizon. This keeps the visual shuttle and the plucks in sync. Trade-off: a stitch added
  to the row currently being scanned may not be heard until the next pass. Documented.
- **Transparent export.** The **keep** PNG keeps the transparent margin so it can be
  composited onto another surface. Rejected a framed postcard export as extra scope.
- **No persistence.** A fresh load returns the composed demo, which is the intended first
  impression. Saving to `localStorage` would surprise a second visitor with someone else's
  last weave, and adds state-restoration edge cases.
- **No external assets.** The frame, cloth, shuttle, and sound are all code. This keeps the
  result portable and avoids licence questions.

## Verification

- `node --check app.js` — clean.
- Firefox headless screenshot — renders at 1440×1000.
- Chromium via `agent-browser` — page loads, no page errors, no console errors.
- Pointer test — one drag added 4 stitches to row 1; a reverse drag removed them; undo
  restored them.
- Palette test — selecting indigo then clicking an empty cell stored voice 3; undo removed it.
- Playback test — `AudioContext.state === "running"`; scheduler advanced past row 22 over
  seven seconds; stop disconnects the session bus.
- Export test — downloaded `weft-2026-12-06.png`, 622 KB, valid 900×620 image.
- Loudness/levels — recorded from the master limiter; ffmpeg `ebur128` and `astats` as above.
- Accessibility — axe-core 0 violations, 19 passes; one manual contrast check due to gradients.
- Mobile layout — 390×844 screenshot; no horizontal overflow, all controls reachable.

## Risks / honest limitations

- **Not listened to by ear.** The audio was verified by graph state, recording, spectrogram,
  loudness, and peak measurements, not by human audition. Synthesis taste may still need a
  pass on real speakers; the level and spectrum are sane.
- **Mobile precision.** A 16-row grid at phone width gives small touch targets. A magnified
  row editor is the obvious next improvement.
- **Lookahead editing latency.** Edits to the currently scanned row can be one pass late.
- **Reverb character.** The impulse response is generated noise; on some systems it may sound
  more metallic than the intended small room. It is filtered and wet at 0.4, but this is a
  taste risk, not a measured defect.
- **No persistence / share code / MIDI / audio export.** Deliberate scope cuts, documented
  in the README.

## Final state

The deliverable is complete: a single-page, dependency-free loom instrument with a demo,
interactive editing, a generated accompaniment, undo, random generation, tempo control, PNG
export, responsive layout, README, licence, preview image, and this journal. No git repository
was initialised, as requested.

## Summary

WEFT is a small browser instrument built from a single metaphor: a woven cloth is a score.
Ten warp threads are ten pitches; sixteen picks are sixteen time steps; coloured stitches are
voices. The user can repaint the cloth, scratch it, undo, and hear the result loop over a
generated Dm7–Bbmaj7–F6–C6 bed. The visual frame, stitch materials, and shuttle are drawn by
hand in Canvas 2D; all sound is synthesised in Web Audio, including a generated reverb. There
are no libraries, samples, external fonts, or network calls.

The first playable version existed within minutes; the rest of the session went into the
weave between visual and musical behaviour: colour-coded timbres, a strummed scan that matches
the visual shuttle, the plucked-warp glow, safe levels (a limiter and a measured −18.5 LUFS
reference), and a performance pass that moved static art into offscreen layers. The result is
deliberately a toy rather than a DAW. Its next obvious steps are a magnified touch-row editor,
pattern persistence/share codes, and MIDI or audio export — none of which were in scope for
this hour.

