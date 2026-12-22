// 국어 수업 텍스트 RPG 엔진
// 각 게임 폴더의 story.js 가 window.STORY 를 채우고, 이 파일이 화면을 그립니다.
//
// STORY = {
//   key, title, work, hero, intro: [문장...], chapters: { 1: "장 이름", ... },
//   scenes: [{ ch, title, time, lines: [[누가, 대사], ...],
//              choice: { ask, opts: [[보기, null(소설과 같음) 또는 "게임 오버 설명"], ...], then: [[누가, 대사], ...] } }],
//   ending: { title, lines: [[누가, 대사], ...], note }
// }
// 누가: "" 는 지문, 주인공 이름은 주인공, "주인공(생각)" 은 속마음, 그 밖은 다른 인물입니다.
(function () {
  "use strict";
  var S = window.STORY;
  var $ = function (id) { return document.getElementById(id); };
  var calm = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  var SPEED = calm ? 0 : 26;


  // ── 효과음: 채점 타이머와 같은 방식(소리 파일 없이 짧은 네모파) ──
  var NOTE = { G4: 392, C5: 523.25, E5: 659.25, G5: 783.99, C6: 1046.5, E6: 1318.51, G6: 1567.98, C7: 2093, A3: 220, E4: 329.63, C4: 261.63 };
  var TUNES = {
    click: [[NOTE.C6, 30], [NOTE.G6, 40]],
    next: [[NOTE.G5, 25]],
    ask: [[NOTE.E5, 60], [NOTE.G5, 60], [NOTE.E6, 90]],
    pick: [[NOTE.C5, 60], [NOTE.E5, 60], [NOTE.G5, 110]],
    scene: [[NOTE.G4, 60], [NOTE.C5, 100]],
    over: [[NOTE.G4, 140], [NOTE.E4, 140], [NOTE.C4, 140], [NOTE.A3, 360]],
    piece: [[NOTE.E6, 50], [NOTE.G6, 50], [NOTE.C7, 120]],
    clap: [[NOTE.G5, 40], [NOTE.C6, 40], [NOTE.G5, 40], [NOTE.C6, 80]],
    clear: [[NOTE.C5, 80], [NOTE.E5, 80], [NOTE.G5, 80], [NOTE.C6, 80], [NOTE.E6, 80], [NOTE.G6, 80], [NOTE.C7, 320]]
  };
  var SOFT = { next: 0.45, click: 0.55 };
  var soundKey = S.key + ".sound";
  var soundOn = (function () { try { var v = localStorage.getItem(soundKey); return v === null ? true : v === "1"; } catch (e) { return true; } })();
  var actx = null;
  function unlock() {
    if (!soundOn) return;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      if (!actx) {
        actx = new Ctx();
        if (navigator.audioSession) navigator.audioSession.type = "ambient";
      }
      if (actx.state !== "running" && actx.resume) Promise.resolve(actx.resume()).catch(function () {});
    } catch (e) { actx = null; }
  }
  function sfx(name) {
    var tune = TUNES[name];
    if (!soundOn || !tune || !actx || actx.state !== "running") return;
    try {
      var vol = 0.09 * (SOFT[name] || 1);
      var t = actx.currentTime + 0.01;
      tune.forEach(function (n) {
        var len = n[1] / 1000, o = actx.createOscillator(), g = actx.createGain();
        o.type = "square";
        o.frequency.setValueAtTime(n[0], t);
        g.gain.setValueAtTime(vol, t);
        g.gain.setValueAtTime(vol, t + len * 0.7);
        g.gain.linearRampToValueAtTime(0, t + len);
        o.connect(g); g.connect(actx.destination);
        o.start(t); o.stop(t + len);
        t += len;
      });
    } catch (e) {}
  }
  function drawSoundChip() {
    var b = $("btn-sound");
    if (!b) return;
    b.textContent = soundOn ? "소리 켬" : "소리 끔";
    b.setAttribute("aria-pressed", String(soundOn));
  }

  var st = load();
  var steps = [];      // 지금 장면의 차례: {who, text} 또는 {choice: true}
  var at = 0;          // 지금 보이는 차례
  var typing = null;
  var current = null;  // 지금 대화창에 있는 것
  var mode = "title";  // title | play | choice | over | end

  function fresh() { return { s: 0, max: 0, overs: 0, got: [], claps: 0 }; }
  var THEME = S.theme || "";
  document.documentElement.dataset.theme = THEME;
  function load() {
    try {
      var d = JSON.parse(localStorage.getItem(S.key));
      if (d && typeof d.s === "number" && d.s >= 0 && d.s < S.scenes.length) return Object.assign(fresh(), d);
    } catch (e) {}
    return fresh();
  }
  function save() { try { localStorage.setItem(S.key, JSON.stringify(st)); } catch (e) {} }

  function kind(who) {
    if (!who) return "narr";
    if (who === S.hero) return "hero";
    if (who === S.hero + "(생각)") return "think";
    return "other";
  }

  function esc(t) {
    return String(t).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // ── 상태창 ──
  function status() {
    var sc = S.scenes[st.s];
    var playing = mode !== "title";
    $("chapter-name").textContent = playing && mode !== "end" ? sc.ch + "장 · " + S.chapters[sc.ch] : S.title;
    if (S.chapterLabel) $("chapter-name").textContent = playing && mode !== "end" ? S.chapterLabel(sc.ch) : S.title;
    var extra = THEME === "memory" ? "기억 조각 " + st.got.length + " / " + S.scenes.filter(function (x) { return x.piece; }).length
      : THEME === "stage" ? "박수 " + st.claps + "번" : "";
    $("place").textContent = (playing && mode !== "end" ? "장면 " + (st.s + 1) + " / " + S.scenes.length : S.work) + (extra && playing ? " · " + extra : "");
    $("over-count").textContent = st.overs ? "게임 오버 " + st.overs + "번" : "";
    var done = mode === "end" ? S.scenes.length : st.s;
    var pct = Math.round((done / S.scenes.length) * 100);
    $("progress-fill").style.width = pct + "%";
    $("progress-track").setAttribute("aria-valuenow", pct);
  }

  // ── 가운데 창 바꾸기 ──
  function showPanel(html, cls) {
    $("scene-wrap").hidden = true;
    var p = $("panel");
    p.hidden = false;
    p.className = cls || "";
    p.innerHTML = html;
    p.scrollTop = 0;
  }
  function showScene() {
    $("panel").hidden = true;
    $("scene-wrap").hidden = false;
  }

  // ── 대화창 ──
  function stopTyping() { clearInterval(typing); typing = null; }

  function say(who, text, tone) {
    stopTyping();
    var k = kind(who);
    var d = $("dialog");
    d.dataset.who = k;
    d.dataset.tone = tone || (k === "think" ? "think" : "");
    $("speaker").textContent = k === "narr" ? "" : who;
    $("choices").hidden = true;
    $("choices").innerHTML = "";
    $("dialog-next").hidden = true;
    $("dialog-live").textContent = (k === "narr" ? "" : who + ": ") + text;
    current = { who: who, text: text };
    var chars = Array.from(text);
    if (!SPEED) { $("dialog-typed").textContent = text; $("dialog-rest").textContent = ""; shown(); return; }
    var n = 0;
    $("dialog-typed").textContent = "";
    $("dialog-rest").textContent = text;
    typing = setInterval(function () {
      n += 2;
      $("dialog-typed").textContent = chars.slice(0, n).join("");
      $("dialog-rest").textContent = chars.slice(n).join("");
      if (n >= chars.length) finish();
    }, SPEED);
  }
  function finish() {
    stopTyping();
    if (!current) return;
    $("dialog-typed").textContent = current.text;
    $("dialog-rest").textContent = "";
    shown();
  }
  function shown() {
    if (mode === "choice") { drawChoices(); return; }
    if (mode === "play") $("dialog-next").hidden = false;
  }

  function addLog(who, text, cls) {
    var li = document.createElement("li");
    var k = cls || kind(who);
    li.className = "log-line " + k;
    var body = esc(text).replace(/^\(([^)]*)\)\s*/, "<i>($1)</i> ");
    li.innerHTML = (who && k !== "narr" && k !== "pick" && k !== "got" && k !== "clap" ? "<b>" + esc(who) + "</b>" : "") + body;
    $("log").appendChild(li);
    $("log").scrollTop = $("log").scrollHeight;
  }

  // ── 장면 ──
  function buildSteps(sc) {
    var out = sc.lines.map(function (l) { return { who: l[0], text: l[1] }; });
    if (sc.choice) {
      out.push({ choice: true });
      (sc.choice.then || []).forEach(function (l) { out.push({ who: l[0], text: l[1] }); });
    }
    if (THEME === "memory" && sc.piece) out.push({ piece: true });
    return out;
  }

  function startScene(i) {
    st.s = i;
    if (i > st.max) st.max = i;
    save();
    var sc = S.scenes[i];
    steps = buildSteps(sc);
    at = -1;
    mode = "play";
    $("app").dataset.era = sc.era || "";
    if (THEME === "stage" && (i === 0 || S.scenes[i - 1].ch !== sc.ch)) {
      var sceneBox = $("scene");
      sceneBox.classList.remove("curtain-open");
      void sceneBox.offsetWidth;
      sceneBox.classList.add("curtain-open");
    }
    $("scene-title").textContent = sc.title;
    $("scene-time").textContent = sc.time || "";
    $("log").innerHTML = "";
    $("btn-next").disabled = false;
    showScene();
    status();
    sfx("scene");
    advance();
  }

  function advance() {
    if (mode !== "play") return;
    if (typing) { finish(); return; }
    if (at >= 0) sfx("next");
    if (current && at >= 0 && steps[at] && !steps[at].choice) addLog(current.who, current.text, steps[at].piece ? "got" : null);
    at += 1;
    if (at >= steps.length) {
      current = null;
      if (st.s + 1 < S.scenes.length) startScene(st.s + 1);
      else ending();
      return;
    }
    var step = steps[at];
    if (step.piece) {
      var pc = S.scenes[st.s].piece;
      if (st.got.indexOf(st.s) < 0) { st.got.push(st.s); save(); }
      status();
      say("", "기억 조각 「" + pc[0] + "」 — " + pc[1], "piece");
      sfx("piece");
      return;
    }
    if (step.choice) {
      mode = "choice";
      $("btn-next").disabled = true;
      sfx("ask");
      var c = S.scenes[st.s].choice;
      say(S.hero + "(생각)", c.ask, "think");
      return;
    }
    say(step.who, step.text);
  }

  function drawChoices() {
    var c = S.scenes[st.s].choice;
    var box = $("choices");
    box.innerHTML = "";
    shuffle(c.opts).forEach(function (o) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip";
      b.textContent = o[0];
      b.addEventListener("click", function (ev) {
        ev.stopPropagation();
        if (mode !== "choice") return;
        pick(o);
      });
      box.appendChild(b);
    });
    box.hidden = false;
    $("dialog-next").hidden = true;
  }

  function pick(o) {
    current = null;
    if (o[1]) { gameOver(o); return; }
    addLog("", o[0], "pick");
    if (THEME === "stage") {
      st.claps += 1;
      save();
      status();
      var re = S.reactions || ["객석에서 박수가 나온다."];
      addLog("", re[Math.floor(Math.random() * re.length)], "clap");
      sfx("clap");
    } else sfx("pick");
    mode = "play";
    $("btn-next").disabled = false;
    advance();
  }

  function gameOver(o) {
    mode = "over";
    st.overs += 1;
    sfx("over");
    save();
    status();
    $("btn-next").disabled = true;
    var sc = S.scenes[st.s];
    var first = firstOfChapter(sc.ch);
    showPanel(
      "<h2>GAME OVER</h2>" + (S.overLine ? "<p class='over-line'>" + esc(S.overLine) + "</p>" : "") +
      "<p class='lead'>" + esc(S.hero) + "의 선택: " + esc(o[0]) + "</p>" +
      "<p class='note'><b>소설에서는</b> " + esc(o[1]) + "</p>" +
      "<div class='buttons'>" +
      "<button class='btn main' type='button' id='btn-retry'>이 장면 다시 하기</button>" +
      (first !== st.s ? "<button class='chip' type='button' id='btn-retry-ch'>" + esc(S.chapterLabel ? S.chapterLabel(sc.ch).split(" · ")[0] : sc.ch + "장") + " 처음부터</button>" : "") +
      "</div>", "over"
    );
    say("", "이야기가 소설과 다른 길로 갔다. 장면을 다시 해 보자.", "alert");
    $("dialog-next").hidden = true;
    $("btn-retry").onclick = function () { startScene(st.s); };
    if ($("btn-retry-ch")) $("btn-retry-ch").onclick = function () { startScene(first); };
  }

  function firstOfChapter(ch) {
    for (var i = 0; i < S.scenes.length; i++) if (S.scenes[i].ch === ch) return i;
    return 0;
  }

  // ── 엔딩: 마지막 대사들을 하나씩 보여 준 뒤 완료 화면 ──
  function ending() {
    mode = "end";
    st.max = S.scenes.length - 1;
    sfx("clear");
    save();
    status();
    var e = S.ending;
    var html = "<h2>" + esc(e.title || "THE END") + "</h2>";
    (e.lines || []).forEach(function (l) {
      html += "<p" + (l[0] ? "" : " class='small'") + ">" + (l[0] ? "<b>" + esc(l[0]) + "</b> " : "") + esc(l[1]) + "</p>";
    });
    if (e.note) html += "<p class='note'>" + esc(e.note) + "</p>";
    if (THEME === "memory") html += "<p class='lead'>모은 기억 조각 " + st.got.length + "개</p>";
    if (THEME === "stage") html += "<p class='lead'>받은 박수 " + st.claps + "번</p>";
    html += "<p class='small'>게임 오버 " + st.overs + "번 만에 끝까지 왔다.</p>";
    html += "<div class='buttons'><button class='btn main' type='button' id='btn-again'>처음부터 다시</button><button class='chip' type='button' id='btn-chapters2'>장 고르기</button></div>";
    showPanel(html, "clear");
    say("", "모든 장면을 마쳤다.");
    $("dialog-next").hidden = true;
    $("btn-next").disabled = true;
    $("btn-again").onclick = function () { st.overs = 0; st.claps = 0; startScene(0); };
    $("btn-chapters2").onclick = openSheet;
  }

  // ── 첫 화면 ──
  function title() {
    mode = "title";
    status();
    var resume = st.s > 0 && st.s < S.scenes.length;
    var html = "<h1>" + esc(S.title) + "</h1><p class='small'>" + esc(S.work) + "</p>";
    html += "<p class='lead'>당신은 " + esc(S.heroDesc || S.hero) + "입니다.</p>";
    S.intro.forEach(function (t) { html += "<p class='note'>" + esc(t) + "</p>"; });
    html += "<div class='buttons'>";
    if (resume) html += "<button class='btn main' type='button' id='btn-resume'>이어하기 · " + esc((S.chapterLabel ? S.chapterLabel(S.scenes[st.s].ch) : S.scenes[st.s].ch + "장")) + "</button>";
    html += "<button class='" + (resume ? "chip" : "btn main") + "' type='button' id='btn-new'>처음부터 시작</button></div>";
    showPanel(html);
    say("", "이야기를 따라가며, 소설 속 " + S.hero + "처럼 행동해 보자.");
    $("dialog-next").hidden = true;
    $("btn-next").disabled = true;
    if (resume) $("btn-resume").onclick = function () { startScene(st.s); };
    $("btn-new").onclick = function () { st.overs = 0; st.claps = 0; startScene(0); };
  }

  // ── 장 고르기 ──
  function openSheet() {
    var list = $("chapter-list");
    list.innerHTML = "";
    var seen = {};
    S.scenes.forEach(function (sc, i) {
      if (seen[sc.ch]) return;
      seen[sc.ch] = true;
      var b = document.createElement("button");
      b.type = "button";
      b.className = "chip chapter-pick";
      var open = i <= st.max;
      b.disabled = !open;
      if ((mode === "play" || mode === "choice" || mode === "over") && S.scenes[st.s].ch === sc.ch) b.setAttribute("aria-current", "true");
      b.innerHTML = "<span>" + esc(S.chapterLabel ? S.chapterLabel(sc.ch) : sc.ch + "장 · " + S.chapters[sc.ch]) + "</span><span class='small'>" + (open ? esc(sc.title) : "아직 가 보지 않은 곳") + "</span>";
      b.onclick = function () { closeSheet(); startScene(i); };
      list.appendChild(b);
    });
    var box = $("piece-box");
    if (box) {
      box.innerHTML = "";
      var got = st.got.slice().sort(function (a, b) { return a - b; });
      if (!got.length) box.innerHTML = "<li class='small'>아직 모은 조각이 없다.</li>";
      got.forEach(function (i) {
        var pc = S.scenes[i].piece;
        if (!pc) return;
        var li = document.createElement("li");
        li.innerHTML = "<b>" + esc(pc[0]) + "</b><span class='small'>" + esc(S.scenes[i].ch + "장 · " + pc[1]) + "</span>";
        box.appendChild(li);
      });
    }
    $("sheet").hidden = false;
  }
  function closeSheet() { $("sheet").hidden = true; }

  // ── 입력 ──
  document.addEventListener("pointerdown", unlock, { capture: true });
  document.addEventListener("keydown", unlock, { capture: true });
  document.addEventListener("click", function (e) {
    var b = e.target && e.target.closest ? e.target.closest(".chip, .btn") : null;
    if (!b || b.disabled || b.id === "btn-next" || b.closest("#choices") || b.id === "btn-sound") return;
    sfx("click");
  });
  if ($("btn-sound")) {
    drawSoundChip();
    $("btn-sound").addEventListener("click", function () {
      soundOn = !soundOn;
      try { localStorage.setItem(soundKey, soundOn ? "1" : "0"); } catch (e) {}
      if (soundOn) { unlock(); setTimeout(function () { sfx("click"); }, 30); }
      else if (actx) { var d = actx; actx = null; if (d.close) Promise.resolve(d.close()).catch(function () {}); }
      drawSoundChip();
    });
  }
  $("dialog").addEventListener("click", function () { if (mode === "choice" && typing) finish(); else advance(); });
  $("btn-next").addEventListener("click", advance);
  $("btn-chapters").addEventListener("click", openSheet);
  $("btn-home").addEventListener("click", function () { stopTyping(); current = null; title(); });
  $("btn-sheet-close").addEventListener("click", closeSheet);
  $("btn-sheet-title").addEventListener("click", function () { closeSheet(); stopTyping(); current = null; title(); });
  addEventListener("keydown", function (e) {
    if (!$("sheet").hidden) { if (e.key === "Escape") closeSheet(); return; }
    if (e.key === " " || e.key === "Enter" || e.key === "ArrowRight") {
      if (e.target && e.target.tagName === "BUTTON" && e.key !== "ArrowRight") return;
      e.preventDefault();
      if (mode === "choice" && typing) finish(); else advance();
    }
  });

  document.documentElement.dataset.ready = "1";
  title();
})();
