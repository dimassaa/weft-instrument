# WEFT

> a small loom for small songs

![WEFT running in a desktop browser: a dark walnut frame with coloured stitches, a scanning shuttle, and transport controls](preview.png)

**WEFT** is a self-contained browser instrument: a 10 × 16 loom whose stitches are notes.
Drag across the warp to weave a pattern, choose a yarn colour to change the voice, and press
**weave** to hear the cloth loop. A generated pad and bass follow a four-chord progression, so
even a handful of stitches becomes a small piece of music.

No build step. No packages. No network. No samples.

## Requirements

| Item | Requirement |
| --- | --- |
| Browser | Modern browser with Canvas 2D and Web Audio API; tested in Firefox and Chromium |
| Runtime | None — `index.html` runs directly from disk |
| Optional | Python 3 or any static file server, if the browser restricts local files |
| Input | Mouse, touch, or stylus; a keyboard for the shortcuts |
| Screen | Desktop first; responsive down to a phone, where the rows are necessarily small |

## Run it

Open `index.html` in a browser. That is enough.

If your browser is restrictive about local files, serve the folder:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Sound starts only after a gesture (clicking **weave** or painting a stitch), as required by
browser autoplay policies.

## How to play

| Action | Result |
| --- | --- |
| **weave** button, or `Space` | Play / stop the loop |
| Drag across a row | Lay stitches; each one previews its note |
| Drag across filled stitches | Unpick them |
| Right-click a stitch | Unpick one stitch |
| Yarn swatches | Choose the voice for new stitches |
| Tempo slider | 60–140 BPM; the row is an eighth note |
| **re-weave**, or `R` | Generate a new pattern in the current chord progression |
| **unravel** | Remove every stitch (the accompaniment keeps time) |
| **keep** | Download the current loom as a transparent PNG |
| `Backspace`, `Ctrl/Cmd+Z` | Undo the last change |

The palette is five voices: amber harp, rose glass, sage wood, indigo air, and bone mute.
Columns rise through a D-minor pentatonic scale from D4 to C6. The right margin shows the
current four-chord progression, one chord per four rows: **Dm7 → Bbmaj7 → F6 → C6**.

The page is designed for a desktop first. It is responsive down to a phone, but the rows are
necessarily small on a narrow screen; a stylus or a wider window makes precise weaving easier.

## How it works

- **Stack:** plain HTML, CSS, and JavaScript (ES2017+). No framework, bundler, or package
  manager. Canvas 2D draws the instrument; Web Audio synthesises all sound; Pointer Events
  unify mouse, touch, and stylus input.
- **Rendering:** a single Canvas 2D surface draws the walnut frame, warp threads, woven
  stitches, playhead, shuttle, particles, and vignette. The UI around it is plain HTML/CSS.
  The expensive static elements — the walnut frame, vignette, and five stitch materials — are
  pre-rendered into offscreen canvases. Each animation frame is left with the background
  guides, dynamic stitches, playhead, and particles. A 900×620 retina canvas stays light
  enough to run smoothly without a game engine, and the page has no external assets.
- **Score:** a 10 × 16 grid in memory. Each occupied cell stores one of five voice indices;
  empty cells are rests. The demo pattern is written into the grid at boot.
- **Sound:** Web Audio, entirely synthesised. Melodic voices are short additive tones with
  filtered partials, a noise transient, stereo placement by column, and a generated stereo
  convolution reverb. The pad is a slow, filtered four-note chord per bar; the bass is a
  sine fundamental.
- **Timing:** a lookahead scheduler schedules rows on the audio clock, not on animation
  frames. The visual playhead and note flashes are derived from the same clock, so the
  scanning line and the plucks stay together. Each row is strummed left-to-right, which is
  why notes light up as the shuttle crosses them.
- **Loudness:** the master bus has gentle compression, a generated reverb send, and a final
  limiter. The reference recording measured **−18.5 LUFS integrated**, **−1.5 dBFS true peak**.

## Verification

There is no automated test suite; the instrument is verified manually. The local checks are:

```bash
node --check app.js         # JavaScript syntax check
python3 -m http.server 8000 # then test in the browser
```

The current build was checked in headless Firefox and Chromium: page and console clean;
painting, erasing, undo, random generation, tempo changes, PNG export, keyboard shortcuts, and
responsive layout at 390×844 all behave; axe-core reported 0 violations. Audio was recorded
from the master bus and measured at −18.5 LUFS integrated / −1.5 dBFS true peak. The full
process log, including the exact tests, is in [JOURNAL.md](JOURNAL.md).

The sound has not been auditioned by a human on studio monitors — it was verified by graph
state, spectrogram, loudness, and peak measurements. Treat the synthesis as measured but not
taste-approved.

## Status and limitations

The loop that exists is complete and verified. WEFT is deliberately a toy, not a DAW.

**Working:** painting and unpicking, all five voices, undo, playback with generated
accompaniment, tempo changes while playing, random pattern generation, clear, PNG export,
keyboard shortcuts, responsive layout, mouse and touch input.

**Not implemented:** saving patterns between visits, audio/MIDI export, shareable URLs,
per-stitch editing after the fact, and a magnified row editor for small touch screens.

**Known trade-offs:**

- Playback uses a short lookahead, so a stitch added to the row currently under the shuttle
  may be heard on the next pass rather than immediately.
- On a phone, 16 rows make small touch targets; a stylus or a wider window helps.
- The reverb impulse is generated noise and may read as metallic on some systems.
- No persistence is deliberate: a fresh load returns the composed demo, which is the intended
  first impression.

## Project structure

| File | Purpose |
| --- | --- |
| `index.html` | Page structure and controls |
| `style.css` | Atelier palette, layout, responsive rules |
| `app.js` | Canvas rendering, interaction, audio synthesis and scheduling |
| `preview.png` | Screenshot of the running instrument |
| `README.md` | This document |
| `JOURNAL.md` | Timestamped process, decisions, and verification notes |
| `LICENSE` | MIT licence |

## Contributing

Issues and pull requests are welcome. Keep the project dependency-free and portable: no build
step, no external assets, no network calls at runtime. If you change audio, rendering, or
layout, repeat the checks in [Verification](#verification) and update this README and
[JOURNAL.md](JOURNAL.md) where the behaviour changed.

## Credits and licence

Everything in this repository was made for this project: the drawing, the interface, the
synthesis recipes, and the generated demo pattern. There are no third-party libraries, fonts,
images, samples, or datasets.

Browser APIs used: Canvas 2D, Web Audio API, Pointer Events, DPR-aware canvas sizing, and
`canvas.toBlob` for the PNG export.

Released under the MIT Licence © 2026 dimassaa — see [LICENSE](LICENSE).

---

*Weft: the crosswise threads drawn through the warp. The cloth is the score.*
