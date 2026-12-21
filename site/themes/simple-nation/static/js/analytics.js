// Product analytics for prashish.xyz (Dec 2026): Segment-format events sent to our own ingest service
// (~/work/event-and-dashboard), which stores them in ClickHouse. Config comes from window.xyzAnalytics, written by
// partials/analytics.html from [params.analytics] in config.toml. Runs only on the site's own host (baseURL), so not
// on the Hugo dev server, Netlify previews or the GitHub Pages copy. Never sends what people type; links and buttons are named, not their pages' text.
//
// Identity: a random id in localStorage, so return visits link up (the site already runs Google Analytics). With
// Global Privacy Control or Do Not Track on, the id lives in sessionStorage only and is forgotten with the tab.
(function () {
  var cfg = window.xyzAnalytics;
  if (!cfg || !cfg.endpoint || !cfg.writeKey) return;
  if (location.hostname !== cfg.host && location.hostname !== "www." + cfg.host) return;

  var LIB = { name: "prashish-xyz-analytics", version: "1" };
  var privacy = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
  var store = privacy ? window.sessionStorage : window.localStorage;
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    });
  }
  function kept(s, key) {
    try {
      var v = s.getItem(key);
      if (!v) { v = uuid(); s.setItem(key, v); }
      return v;
    } catch (e) { return uuid(); }
  }
  var anonymousId = kept(store, "xyz_aid");
  // A session ends after 30 minutes without an event, as in most analytics tools.
  function sessionId() {
    try {
      var now = Date.now(), last = +sessionStorage.getItem("xyz_seen") || 0, id = sessionStorage.getItem("xyz_sid");
      if (!id || now - last > 30 * 60 * 1000) { id = uuid(); sessionStorage.setItem("xyz_sid", id); }
      sessionStorage.setItem("xyz_seen", String(now));
      return id;
    } catch (e) { return null; }
  }

  var page = cfg.page || {};
  var campaign = {};
  var q = new URLSearchParams(location.search);
  ["source", "medium", "campaign", "term", "content"].forEach(function (k) {
    var v = q.get("utm_" + k);
    if (v) campaign[k === "campaign" ? "name" : k] = v.slice(0, 200);
  });
  function context() {
    return {
      library: LIB,
      locale: navigator.language,
      timezone: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone,
      screen: { width: screen.width, height: screen.height },
      page: { path: location.pathname, url: location.origin + location.pathname, title: document.title,
        referrer: document.referrer, search: location.search.slice(0, 500) },
      campaign: Object.keys(campaign).length ? campaign : undefined,
    };
  }

  var queue = [], timer = null, url = cfg.endpoint.replace(/\/$/, "") + "/v1/batch";
  function body(events) { return JSON.stringify({ batch: events, sentAt: new Date().toISOString(), writeKey: cfg.writeKey }); }
  function send(events, tries) {
    if (!events.length) return;
    fetch(url, { method: "POST", body: body(events), keepalive: true, headers: { "Content-Type": "text/plain" } })
      .then(function (r) { if (r.status >= 500 || r.status === 429) throw new Error(r.status); })
      .catch(function () { if ((tries || 0) < 3) setTimeout(function () { send(events, (tries || 0) + 1); }, 2000 * Math.pow(2, tries || 0)); });
  }
  function flush(leaving) {
    clearTimeout(timer); timer = null;
    var events = queue.splice(0, queue.length);
    if (!events.length) return;
    if (leaving && navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body(events)], { type: "text/plain" }))) return;
    send(events, 0);
  }
  function enqueue(msg) {
    msg.anonymousId = anonymousId;
    msg.messageId = uuid();
    msg.timestamp = new Date().toISOString();
    msg.context = context();
    var sid = sessionId();
    if (sid) msg.properties.session_id = sid;
    queue.push(msg);
    if (queue.length >= 10) flush(false);
    else if (!timer) timer = setTimeout(function () { flush(false); }, 1000);
  }
  function props(extra) {
    var p = { section: page.section || null, kind: page.kind || null };
    for (var k in extra) if (extra[k] !== undefined) p[k] = extra[k];
    return p;
  }
  function track(event, extra) { enqueue({ type: "track", event: event, properties: props(extra) }); }
  window.xyzTrack = track;

  // The page view, with what Hugo knows about the page.
  enqueue({ type: "page", name: document.title, properties: props({
    path: location.pathname, url: location.origin + location.pathname, title: document.title, referrer: document.referrer,
    search: location.search ? location.search.slice(0, 500) : "", words: page.words || null, reading_minutes: page.minutes || null,
    published: page.date || null, tags: page.tags || [], has_audio: !!document.getElementById("abBar"),
  }) });

  // Reading: how far down the article people get, and for how long they actually look at it.
  var article = document.querySelector(".main-body") || document.body;
  var marks = [25, 50, 75, 100], maxDepth = 0, engagedMs = 0, lastTick = Date.now(), lastActive = Date.now(), finished = false;
  function depth() {
    var r = article.getBoundingClientRect(), seen = window.innerHeight - r.top, total = r.height || 1;
    return Math.max(0, Math.min(100, Math.round((seen / total) * 100)));
  }
  var isArticle = page.kind === "page";
  function onScroll() {
    if (!isArticle) return;   // depth means something on a post, not on lists
    var d = depth();
    if (d > maxDepth) maxDepth = d;
    while (marks.length && maxDepth >= marks[0]) track("Article Scrolled", { percent: marks.shift() });
    checkFinished();
  }
  function checkFinished() {
    if (finished || !isArticle) return;
    var needed = Math.max(15, (page.minutes || 1) * 60 * 0.3) * 1000;   // 30% of the reading time, at least 15 s
    if (maxDepth >= 90 && engagedMs >= needed) {
      finished = true;
      track("Article Finished", { engaged_seconds: Math.round(engagedMs / 1000), reading_minutes: page.minutes || null });
    }
  }
  function activity() { lastActive = Date.now(); }
  setInterval(function () {
    var now = Date.now();
    if (document.visibilityState === "visible" && now - lastActive < 30000) engagedMs += now - lastTick;
    lastTick = now;
    checkFinished();
  }, 1000);
  ["scroll", "keydown", "pointerdown", "pointermove", "touchstart"].forEach(function (n) {
    addEventListener(n, n === "scroll" ? function () { activity(); onScroll(); } : activity, { passive: true });
  });
  onScroll();

  // Sent each time the page is hidden (tab switch, app switch, closing). engaged_seconds counts only since the last
  // one, so summing them per page view gives its total.
  var left = false, reportedMs = 0;
  function leave() {
    if (left) return;
    left = true;
    track("Page Left", { engaged_seconds: Math.round((engagedMs - reportedMs) / 1000), max_scroll_percent: isArticle ? maxDepth : null });
    reportedMs = engagedMs;
    flush(true);
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") leave();
    else { left = false; lastTick = Date.now(); }
  });
  addEventListener("pagehide", leave);

  // Links: other sites, and files (RSS, llms.txt, PDFs, audio).
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (a) {
      var u;
      try { u = new URL(a.getAttribute("href"), location.href); } catch (err) { return; }
      var text = (a.textContent || "").trim().replace(/\s+/g, " ").slice(0, 80);
      if (u.hostname && u.hostname !== location.hostname) track("Outbound Link Clicked", { url: u.origin + u.pathname, host: u.hostname, text: text });
      else if (/\.(xml|txt|pdf|mp3|m4a|json|csv|zip)$/i.test(u.pathname)) track("File Link Clicked", { path: u.pathname, text: text });
    }
    var b = e.target.closest && e.target.closest("button");
    if (b && b.classList.contains("prompt-copy")) promptCopiedAt = Date.now();
    if (b && b.classList.contains("prompt-copy")) track("Prompt Copied", { prompt_index: [].indexOf.call(document.querySelectorAll(".prompt-copy"), b) });
    if (b && b.classList.contains("prompt-toggle")) track("Prompt Expanded", { prompt_index: [].indexOf.call(document.querySelectorAll(".prompt-toggle"), b) });
  }, true);
  var promptCopiedAt = 0;
  document.addEventListener("copy", function () {
    if (Date.now() - promptCopiedAt < 2000) return;   // the Copy button already said so
    var sel = String(window.getSelection ? window.getSelection() : "");
    if (sel.length > 20) track("Text Copied", { characters: sel.length });   // how much, never what
  });

  // The audiobook player reports its own events (audiobook.js calls window.xyzTrackAudio).
  var audioNames = { audio_play: "Audio Played", audio_progress: "Audio Progress", audio_complete: "Audio Completed",
    audio_speed: "Audio Speed Changed", audio_error: "Audio Failed", reader_open: "Read Along Opened",
    audio_model_change: "Audio Model Changed", audio_voice_change: "Audio Voice Changed" };
  window.xyzTrackAudio = function (name, params) {
    var p = {};
    for (var k in params) p[k] = params[k];
    track(audioNames[name] || name, p);
  };
})();
