// Live captions woven onto the canvas. Load AFTER the main sketch script.
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  window.transcript = []; // kept for the postcard step

  const note = document.createElement('div');
  note.setAttribute('role', 'status');
  note.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:15;max-width:320px;' +
    'padding:8px 12px;border-radius:8px;background:#1c1612;color:#f1e6cf;' +
    'font:13px system-ui;display:none';
  document.body.append(note);
  const say = t => { note.textContent = t; note.style.display = t ? 'block' : 'none'; };

  let rec, stopped = false;

  function weaveText(words, i = window.transcript.length - 1) {
    push();
    textFont('Georgia');
    textStyle(ITALIC);
    textSize(constrain(width / 36, 18, 34));
    textAlign(CENTER, CENTER);
    const shown = words.length > 60 ? words.slice(0, 57) + '…' : words;
    const w = min(textWidth(shown) + 32, width - 32);
    const x = width / 2;
    const y = height * (0.2 + 0.12 * (i % 6));
    noStroke();
    fill(28, 22, 18, 190);
    rect(x - w / 2, y - textSize(), w, textSize() * 2, 6);
    fill(241, 230, 207);
    text(shown, x, y);
    pop();
  }

  function start() {
    if (!SR) return say('Captions need Chrome or Edge. Painting still works.');
    if (rec) return;
    rec = new SR();
    rec.lang = 'fil-PH';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = e => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const words = e.results[i][0].transcript.trim();
        if (!e.results[i].isFinal) interim += words + ' ';
        else if (words) { window.transcript.push(words); weaveText(words); }
      }
      say(interim.trim());
    };
    rec.onerror = e => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      // Only permission/setup errors are permanent; network drops get retried.
      stopped = ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported'].includes(e.error);
      say((stopped ? 'Captions stopped (' : 'Captions reconnecting (') + e.error + ').');
    };
    // Chrome ends sessions after pauses, so restart.
    rec.onend = () => {
      if (!stopped) setTimeout(() => { try { rec.start(); } catch {} }, 1000);
    };
    rec.start();
  }

  document.getElementById('start').addEventListener('click', () => { stopped = false; start(); });
})();
