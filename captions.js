// Live captions woven onto the canvas. Load AFTER the main sketch script.
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const STORAGE_KEY = 'sining-tinig-caption-lang';
  const ENABLED_KEY = 'sining-tinig-caption-enabled';
  const LANGUAGES = [
    { code: 'fil-PH', label: 'Tagalog (fil-PH)' },
    { code: 'en-US', label: 'English (en-US)' },
    { code: 'ja-JP', label: '日本語 (ja-JP)' },
  ];
  const VALID_CODES = new Set(LANGUAGES.map(l => l.code));
  const PERMANENT_ERRORS = new Set([
    'not-allowed',
    'service-not-allowed',
    'audio-capture',
    'language-not-supported',
  ]);
  const CJK_RE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
  const JP_NO_LINE_START = /^[、。！？）」』】〉》〕］｝・ー,.!?;:)\]]$/;
  const CANVAS_FONT_FALLBACK = 'Georgia, "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "Meiryo", "Yu Gothic", serif';
  const UI_FONT_FALLBACK = 'system-ui, -apple-system, "Segoe UI", "Yu Gothic", "Hiragino Sans", "Noto Sans JP", sans-serif';
  const MAX_ALT = 3;
  const RESTART_DELAY_MS = 800;
  const HANDOFF_FALLBACK_MS = 250;

  window.transcript = []; // kept for the postcard step
  const entries = [];     // parallel metadata: { text, alternatives, lang, index, box }

  function loadLang() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && VALID_CODES.has(saved)) return saved;
    } catch {}
    return 'fil-PH';
  }

  function saveLang(code) {
    try { localStorage.setItem(STORAGE_KEY, code); } catch {}
  }

  function loadEnabled() {
    try {
      const saved = localStorage.getItem(ENABLED_KEY);
      if (saved === 'false') return false;
    } catch {}
    return true;
  }

  function saveEnabled(val) {
    try { localStorage.setItem(ENABLED_KEY, val ? 'true' : 'false'); } catch {}
  }

  let currentLang = loadLang();
  let enabled = loadEnabled();
  let rec = null;
  let sessionId = 0;
  let restartTimer = null;
  let handoffTimer = null;
  let started = false;
  let stopped = false;
  let statusMessage = false;
  let picker = null;

  // ===================== Top-right language selector =====================
  const langWrap = document.createElement('div');
  langWrap.setAttribute('data-caption-ui', '1');
  langWrap.style.cssText =
    'position:fixed;top:16px;right:16px;z-index:25;display:flex;align-items:center;gap:8px;' +
    'padding:6px 10px;border-radius:8px;background:rgba(28,22,18,0.84);color:#f1e6cf;' +
    'border:1px solid rgba(194,154,98,0.45);box-shadow:0 4px 14px rgba(0,0,0,0.22);' +
    `font:12px/1.2 ${UI_FONT_FALLBACK};backdrop-filter:blur(4px)`;

  const langLabel = document.createElement('label');
  langLabel.htmlFor = 'captionLang';
  langLabel.textContent = 'Caption';
  langLabel.style.cssText = 'opacity:0.78;letter-spacing:0.03em;white-space:nowrap';

  const toggleBtn = document.createElement('button');
  toggleBtn.id = 'captionToggle';
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-label', 'Toggle live captions');

  const langSelect = document.createElement('select');
  langSelect.id = 'captionLang';
  langSelect.setAttribute('aria-label', 'Caption language');
  langSelect.style.cssText =
    `background:#261d17;color:#f1e6cf;border:1px solid rgba(194,154,98,0.4);border-radius:6px;` +
    `padding:4px 8px;cursor:pointer;font:12px/1.2 ${UI_FONT_FALLBACK};outline:none`;
  for (const l of LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = l.code;
    opt.textContent = l.label;
    langSelect.appendChild(opt);
  }
  langSelect.value = currentLang;

  function updateToggleUI() {
    toggleBtn.setAttribute('aria-pressed', String(enabled));
    toggleBtn.textContent = enabled ? 'On' : 'Off';
    toggleBtn.style.cssText =
      'padding:4px 9px;border-radius:6px;cursor:pointer;white-space:nowrap;' +
      `font:${enabled ? '600' : '400'} 12px/1.2 ${UI_FONT_FALLBACK};outline:none;` +
      (enabled
        ? 'background:#1b2a52;border:1px solid #c29a62;color:#f1e6cf'
        : 'background:#261d17;border:1px solid rgba(241,230,207,0.22);color:#b8aa96');
    langSelect.style.opacity = enabled ? '1' : '0.55';
  }
  updateToggleUI();

  toggleBtn.addEventListener('click', () => {
    enabled = !enabled;
    saveEnabled(enabled);
    updateToggleUI();
    if (!enabled) {
      stopSession();
      closePicker();
      say('');
    } else {
      stopped = false;
      if (started && !rec) launchSession();
    }
  });

  langWrap.append(langLabel, toggleBtn, langSelect);
  document.body.appendChild(langWrap);

  // Prevent H, R, S, and T shortcuts from leaking while interacting with the selector.
  langWrap.addEventListener('keydown', e => {
    e.stopPropagation();
  });

  // ===================== Bottom-right live interim / status box =====================
  const note = document.createElement('div');
  note.setAttribute('role', 'status');
  note.setAttribute('aria-live', 'polite');
  note.style.cssText =
    'position:fixed;right:16px;bottom:16px;z-index:15;max-width:min(360px,calc(100vw - 32px));' +
    'padding:8px 12px;border-radius:8px;background:rgba(28,22,18,0.86);color:#f1e6cf;' +
    'border:1px solid rgba(194,154,98,0.28);word-break:break-word;overflow-wrap:anywhere;' +
    `font:13px/1.4 ${UI_FONT_FALLBACK};display:none`;
  document.body.appendChild(note);

  function say(text, isInterim = false) {
    statusMessage = Boolean(text && !isInterim);
    if (!text) {
      note.textContent = '';
      note.style.display = 'none';
      note.style.fontStyle = 'normal';
      return;
    }
    note.style.fontStyle = isInterim && !CJK_RE.test(text) ? 'italic' : 'normal';
    note.style.opacity = isInterim ? '0.94' : '1';
    note.textContent = isInterim ? `“${text}…”` : text;
    note.style.display = 'block';
  }

  // ===================== Text wrapping & canvas weaving =====================
  function tokenizeForWrap(str) {
    const tokens = [];
    let buf = '';
    for (const ch of str) {
      if (CJK_RE.test(ch)) {
        if (buf) { tokens.push(buf); buf = ''; }
        tokens.push(ch);
      } else if (/\s/.test(ch)) {
        if (buf) { tokens.push(buf); buf = ''; }
        tokens.push(' ');
      } else {
        buf += ch;
      }
    }
    if (buf) tokens.push(buf);
    return tokens;
  }

  function appendEllipsis(line, maxWidth, measure) {
    const ell = '…';
    let out = line.trimEnd();
    while (out.length > 0 && measure(out + ell) > maxWidth) {
      out = Array.from(out).slice(0, -1).join('').trimEnd();
    }
    return out + ell;
  }

  function wrapLines(str, maxWidth, measure, maxLines = 3) {
    const cleaned = String(str || '').trim();
    if (!cleaned) return [''];
    const tokens = tokenizeForWrap(cleaned);
    const lines = [];
    let cur = '';
    let truncated = false;

    const pushLine = line => {
      lines.push(line.trimEnd());
      return lines.length >= maxLines;
    };

    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok === ' ' && !cur) continue;

      const candidate = cur + tok;
      if (measure(candidate) <= maxWidth) {
        cur = candidate;
        continue;
      }

      // Keep trailing Japanese/closing punctuation attached if there is room on the current line
      // or pull the previous character down so punctuation never starts a line alone.
      if (cur && tok.length === 1 && JP_NO_LINE_START.test(tok)) {
        if (measure(cur + tok) <= maxWidth + 6) {
          cur += tok;
          continue;
        }
        const chars = Array.from(cur);
        const moved = chars.length > 1 ? chars.pop() : '';
        if (moved && pushLine(chars.join(''))) {
          truncated = true;
          cur = '';
          break;
        }
        cur = moved + tok;
        continue;
      }

      if (cur) {
        if (pushLine(cur)) {
          truncated = true;
          cur = '';
          break;
        }
        cur = '';
        if (tok === ' ') continue;
      }

      // Single token wider than maxWidth: wrap by character.
      if (measure(tok) > maxWidth) {
        let piece = '';
        const chars = Array.from(tok);
        for (let j = 0; j < chars.length; j++) {
          const ch = chars[j];
          if (piece && measure(piece + ch) > maxWidth) {
            if (pushLine(piece)) {
              truncated = true;
              piece = '';
              break;
            }
            piece = ch;
          } else {
            piece += ch;
          }
        }
        if (truncated) break;
        cur = piece;
      } else {
        cur = tok;
      }
    }

    if (!truncated && cur.trim()) {
      lines.push(cur.trimEnd());
    }
    if (truncated && lines.length) {
      lines[lines.length - 1] = appendEllipsis(lines[lines.length - 1], maxWidth, measure);
    }
    return lines.length ? lines : [''];
  }

  function weaveText(words, i = window.transcript.length - 1, lang = currentLang, isCorrection = false) {
    const entry = entries[i];
    const useJP = lang === 'ja-JP' || CJK_RE.test(words);
    const hasDC = useJP && typeof drawingContext !== 'undefined' && drawingContext;

    push();
    const fs = constrain(width / 36, 18, 34);
    let measure;
    if (hasDC) {
      drawingContext.font = `${fs}px Georgia, "Yu Mincho", "Hiragino Mincho ProN", "Noto Serif JP", "Meiryo", serif`;
      measure = s => drawingContext.measureText(s).width;
    } else {
      textFont('Georgia');
      textStyle(useJP ? NORMAL : ITALIC);
      textSize(fs);
      textAlign(CENTER, CENTER);
      measure = s => textWidth(s);
    }

    const padX = 16;
    const padY = Math.round(fs * 0.36);
    const maxTextW = max(120, min(width - 64, 720) - padX * 2);
    const lines = wrapLines(words, maxTextW, measure, 3);

    let maxLineW = 0;
    for (const line of lines) maxLineW = max(maxLineW, measure(line));
    const lineH = fs * 1.28;
    const w = min(maxLineW + padX * 2, width - 32);
    const h = lines.length * lineH + padY * 2;
    const x = width / 2;
    const rawY = height * (0.2 + 0.12 * (i % 6));
    const y = constrain(rawY, h / 2 + 64, height - h / 2 - 64);

    noStroke();
    if (isCorrection && entry && entry.box) {
      const b = entry.box;
      fill(233, 223, 200);
      rect(b.x - b.w / 2 - 2, b.y - b.h / 2 - 2, b.w + 4, b.h + 4, 8);
    }

    fill(28, 22, 18, 190);
    rect(x - w / 2, y - h / 2, w, h, 6);

    const startY = y - ((lines.length - 1) * lineH) / 2;
    if (hasDC) {
      drawingContext.textAlign = 'center';
      drawingContext.textBaseline = 'middle';
      drawingContext.fillStyle = '#f1e6cf';
      for (let li = 0; li < lines.length; li++) {
        drawingContext.fillText(lines[li], x, startY + li * lineH);
      }
    } else {
      fill(241, 230, 207);
      for (let li = 0; li < lines.length; li++) {
        text(lines[li], x, startY + li * lineH);
      }
    }
    pop();

    if (entry) entry.box = { x, y, w, h };
  }

  // ===================== Recognition lifecycle (single session) =====================
  function clearTimers() {
    if (restartTimer !== null) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (handoffTimer !== null) {
      clearTimeout(handoffTimer);
      handoffTimer = null;
    }
  }

  function stopSession() {
    clearTimers();
    sessionId++;
    if (rec) {
      const old = rec;
      rec = null;
      old.onresult = null;
      old.onerror = null;
      old.onend = null;
      try { old.abort(); } catch {}
    }
  }

  function scheduleRestart(forId) {
    clearTimers();
    restartTimer = setTimeout(() => {
      restartTimer = null;
      if (forId === sessionId && started && enabled && !stopped && !rec) {
        launchSession();
      }
    }, RESTART_DELAY_MS);
  }

  function launchSession() {
    if (!SR) {
      say('Captions need Chrome or Edge. Painting still works.');
      return;
    }
    if (!started || !enabled || stopped || rec) return;

    clearTimers();
    const myId = ++sessionId;
    const r = new SR();
    r.lang = currentLang;
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = MAX_ALT;

    r.onresult = e => {
      if (myId !== sessionId || !enabled) return;
      const interimParts = [];
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (!res.isFinal) {
          const part = (res[0] && res[0].transcript || '').trim();
          if (part) interimParts.push(part);
          continue;
        }
        const alts = [];
        for (let a = 0; a < res.length && alts.length < MAX_ALT; a++) {
          const t = (res[a] && res[a].transcript || '').trim();
          if (t && !alts.includes(t)) alts.push(t);
        }
        if (alts.length) {
          const idx = window.transcript.length;
          window.transcript.push(alts[0]);
          entries.push({
            text: alts[0],
            alternatives: alts,
            lang: currentLang,
            index: idx,
            box: null,
          });
          weaveText(alts[0], idx, currentLang, false);
        }
      }
      const joiner = currentLang === 'ja-JP' ? '' : ' ';
      const interim = interimParts.join(joiner).trim();
      if (interim) say(interim, true);
      else if (!statusMessage) say('');
    };

    r.onerror = e => {
      if (myId !== sessionId) return;
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      const permanent = PERMANENT_ERRORS.has(e.error);
      if (permanent) stopped = true;
      say((permanent ? 'Captions stopped (' : 'Captions reconnecting (') + e.error + ').');
    };

    // Chrome ends sessions after pauses, so schedule a single controlled restart.
    r.onend = () => {
      if (myId !== sessionId) return;
      rec = null;
      if (!statusMessage) say('');
      if (!stopped && started && enabled) scheduleRestart(myId);
    };

    rec = r;
    try {
      r.start();
    } catch {
      rec = null;
      if (!stopped && started && enabled) scheduleRestart(myId);
    }
  }

  function switchLanguage() {
    clearTimers();
    const targetId = ++sessionId;
    if (!SR) {
      say('Captions need Chrome or Edge. Painting still works.');
      return;
    }
    if (!started || !enabled) return;

    if (rec) {
      const old = rec;
      rec = null;
      let handedOff = false;
      const proceed = () => {
        if (handedOff) return;
        handedOff = true;
        if (handoffTimer !== null) {
          clearTimeout(handoffTimer);
          handoffTimer = null;
        }
        if (targetId === sessionId && started && enabled && !stopped && !rec) {
          launchSession();
        }
      };
      old.onresult = null;
      old.onerror = null;
      old.onend = proceed;
      handoffTimer = setTimeout(proceed, HANDOFF_FALLBACK_MS);
      try { old.abort(); } catch {}
    } else {
      launchSession();
    }
  }

  langSelect.addEventListener('change', () => {
    const next = langSelect.value;
    if (!VALID_CODES.has(next)) return;
    currentLang = next;
    saveLang(currentLang);
    say('');
    if (started && enabled) {
      stopped = false;
      switchLanguage();
    }
  });

  // ===================== T-to-correct popover (pick alternatives or edit) =====================
  function closePicker() {
    if (!picker) return;
    picker.remove();
    picker = null;
  }

  function applyCorrection(idx, newText) {
    const cleaned = String(newText || '').trim();
    if (!cleaned || !entries[idx]) return;
    window.transcript[idx] = cleaned;
    entries[idx].text = cleaned;
    weaveText(cleaned, idx, entries[idx].lang, true);
    closePicker();
  }

  function openCorrectionPicker() {
    closePicker();
    if (!entries.length) {
      say('No caption to correct yet.');
      return;
    }
    const idx = entries.length - 1;
    const entry = entries[idx];

    const box = document.createElement('div');
    box.setAttribute('data-caption-ui', '1');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Correct last caption');
    box.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:28;' +
      'width:min(420px,calc(100vw - 32px));padding:12px 14px;border-radius:10px;' +
      'background:rgba(28,22,18,0.94);color:#f1e6cf;' +
      'border:1px solid rgba(194,154,98,0.55);box-shadow:0 10px 30px rgba(0,0,0,0.38);' +
      `font:13px/1.35 ${UI_FONT_FALLBACK}`;

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;font-weight:600';
    header.innerHTML = '<span>Correct last caption</span>';

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.style.cssText = 'background:transparent;border:0;color:#f1e6cf;font-size:18px;cursor:pointer;padding:0 4px';
    closeBtn.addEventListener('click', closePicker);
    header.appendChild(closeBtn);
    box.appendChild(header);

    if (entry.alternatives.length > 1) {
      const hint = document.createElement('div');
      hint.textContent = 'Pick an alternative:';
      hint.style.cssText = 'font-size:11px;opacity:0.75;margin-bottom:6px';
      box.appendChild(hint);

      const list = document.createElement('div');
      list.style.cssText = 'display:flex;flex-direction:column;gap:5px;margin-bottom:10px';
      entry.alternatives.forEach((alt, ai) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isActive = alt === entry.text;
        btn.textContent = `${ai + 1}. ${alt}`;
        btn.style.cssText =
          'text-align:left;padding:6px 10px;border-radius:6px;cursor:pointer;' +
          `font:13px/1.3 ${UI_FONT_FALLBACK};color:#f1e6cf;` +
          (isActive
            ? 'background:#1b2a52;border:1px solid #c29a62'
            : 'background:#2b221c;border:1px solid rgba(241,230,207,0.18)');
        btn.addEventListener('click', () => applyCorrection(idx, alt));
        list.appendChild(btn);
      });
      box.appendChild(list);
    }

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:8px';

    const input = document.createElement('input');
    input.type = 'text';
    input.value = entry.text;
    input.setAttribute('aria-label', 'Edit caption text');
    input.style.cssText =
      `flex:1;min-width:0;padding:7px 10px;border-radius:6px;border:1px solid rgba(194,154,98,0.45);` +
      `background:#261d17;color:#f1e6cf;font:13px/1.3 ${UI_FONT_FALLBACK}`;

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.textContent = 'Apply';
    applyBtn.style.cssText =
      `padding:7px 14px;border:0;border-radius:6px;background:#c29a62;color:#1c1612;font:600 13px/1 ${UI_FONT_FALLBACK};cursor:pointer`;
    applyBtn.addEventListener('click', () => applyCorrection(idx, input.value));

    row.append(input, applyBtn);
    box.appendChild(row);

    box.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closePicker();
      } else if (e.key === 'Enter' && document.activeElement === input) {
        e.preventDefault();
        applyCorrection(idx, input.value);
      } else if (['1', '2', '3'].includes(e.key) && document.activeElement !== input) {
        const alt = entry.alternatives[Number(e.key) - 1];
        if (alt) {
          e.preventDefault();
          applyCorrection(idx, alt);
        }
      }
      e.stopPropagation();
    });

    document.body.appendChild(box);
    picker = box;
    input.focus();
    input.select();
  }

  function isFormFocused() {
    const el = document.activeElement;
    return Boolean(el && (
      el.tagName === 'SELECT' ||
      el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.isContentEditable ||
      (el.closest && el.closest('[data-caption-ui]'))
    ));
  }

  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isFormFocused()) return;
    const overlay = document.getElementById('overlay');
    if (overlay && !overlay.classList.contains('hidden')) return;
    if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      openCorrectionPicker();
    }
  });

  document.getElementById('start').addEventListener('click', () => {
    started = true;
    stopped = false;
    if (enabled && !rec) launchSession();
  });
})();
