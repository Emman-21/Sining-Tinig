<div align="center">
  <img src="./banner.svg" alt="Sining-Tinig — Ang boses mo, hinahabi bilang sining. Your voice, woven into art." width="100%" />
</div>

<p align="center">
  <strong>Sining-Tinig</strong> is an interactive, voice-driven generative textile web experience inspired by <strong>Batangas <em>hablon</em></strong> handloom weaving. Speak, hum, or sing into your microphone to weave organic earth-and-indigo brushstrokes across an unbleached abaca canvas — while your spoken words are woven directly onto the cloth as live captions.
</p>

---

## Features

### Animated Hablon Loom Start Screen
- Hundreds of flying warp and weft threads in **indigo**, **sienna**, **abaca gold**, and **madder red** arc into place to weave **"Sining-Tinig"** over and under like a traditional loom.
- Once formed, the woven letters ripple gently like cloth in the wind as a slow, diagonal silk shimmer sweeps across the weave.
- Flowing sound-wave silk strands in the background bend smoothly toward your mouse cursor or touch.
- Clicking **Speak or Hum to Paint** bursts and unravels the title into the painting canvas in ~1 second without delaying microphone access.
- Respects `prefers-reduced-motion` and stops its animation loop once the overlay is hidden (automatically restarting if the microphone is disconnected).

### Voice-to-Weave Mapping (Web Audio API + p5.js)
- **Room Calibration & Noise Gating:** Measures ambient room noise for ~0.8 seconds at startup, then uses a hysteresis noise gate and unpitched-sound rejection (for fans, traffic, or typing) so painting pauses naturally during silence.
- **Loudness → Stroke Width & Bristles:** Measured in decibels above the noise gate with fast attack and smooth release.
- **Pitch → Dye Color:** Detected via normalized autocorrelation over **80–400 Hz** (with median and exponential smoothing), blending smoothly from warm earth/abaca tones to deep Batangas indigo.
- **Generative Plain Weave:** Symmetric plaid band patterns, Perlin-noise thread drift, dry-brush breaks, and subtle shadows where weft threads dip under warp threads. Each finished cloth pauses briefly, fades softly, and begins a fresh weave cycle.

### Live Woven Captions
- Powered by the **Web Speech API** (`fil-PH`, continuous with interim results) via `captions.js`.
- Displays interim speech in the bottom-right corner and weaves finalized phrases directly onto the canvas while storing them in `window.transcript`.
- Automatically reconnects after transient errors or browser session timeouts.

### Live HUD & Keyboard Shortcuts
A compact bottom-left meter displays live loudness, detected pitch (0–100 and Hz), and current painting state.

| Key | Action |
| --- | --- |
| `H` | Toggle the live HUD meter |
| `R` | Start a new weave cycle (while listening) |
| `S` | Save the current canvas as `hablon-weave.png` |

---

## Getting Started

> **Note:** Modern browsers require `http://localhost` or `https://` for microphone and Web Speech API access. Serve the folder locally instead of double-clicking `index.html` over `file://`.

1. **Clone the repository:**
   ```bash
   git clone https://github.com/Emman-21/Sining-Tinig.git
   cd Sining-Tinig
   ```

2. **Start a local server:**

   Using **Python**:
   ```bash
   python -m http.server 8000
   ```
   Or using **Node.js**:
   ```bash
   npx serve .
   ```

3. **Open in your browser:**  
   Visit `http://localhost:8000` (or the address printed by `serve`), click **Speak or Hum to Paint**, allow microphone access, and stay quiet for a moment while it calibrates.

### Browser Compatibility
- **Voice weaving:** Works in modern Chromium, Firefox, and Safari browsers (needs an internet connection to load `p5.js` from CDN).
- **Live captions (`SpeechRecognition`):** Supported in **Chrome** and **Edge**; voice weaving still works normally in other browsers.

---

## Project Structure

```text
Sining-Tinig/
├── index.html    # Animated hablon start screen, p5.js weaving sketch, Web Audio pitch/loudness analysis, HUD
├── captions.js   # Live Filipino (fil-PH) captions woven onto the canvas via Web Speech API
├── banner.svg    # Centered hablon-styled title & bilingual tagline banner for this README
└── README.md     # Project documentation
```

---

## Built With
- **HTML5 / CSS3 / Vanilla JavaScript** — animated loom overlay, layout, and lifecycle controls
- **[p5.js](https://p5js.org/) `1.11.1`** (via jsDelivr CDN) — generative Perlin-noise textile brushstrokes
- **Web Audio API** — filtering, room-noise calibration, loudness gating, and autocorrelation pitch detection
- **Web Speech API** — live `fil-PH` transcription woven onto the artwork

---

## Deployment
Sining-Tinig is a zero-build static site and can be hosted directly with **GitHub Pages** (Settings → Pages → Deploy from branch `main` / root). GitHub Pages serves over HTTPS automatically, enabling microphone access in browsers without any extra setup.
