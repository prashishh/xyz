// Product analytics for prashish.xyz (Dec 2026): Segment-format events sent to our own ingest service
// (~/work/event-and-dashboard), which stores them in ClickHouse. Config comes from window.xyzAnalytics, written by
// partials/analytics.html from [params.analytics] in config.toml. Runs only on the site's own host (baseURL, with or
// without www), so not on the Hugo dev server, Netlify previews or the GitHub Pages copy.
//
// Privacy, as in the shared site tracker (event-and-dashboard/ingest/web/s.js): never what people type, never query
// strings or fragments. A referrer from another site is cut to its origin; campaign tags (utm_*) are kept, with emails
// and long tokens blanked. Links and buttons are named, not their pages' text.
//
// Identity: a random id in localStorage, kept 13 months, so return visits link up (the site already runs Google
// Analytics). With Global Privacy Control or Do Not Track on, nothing is stored on the device: the ids live in memory
// and end with the page.
//
// v4 (22 Dec 2026, after the second review): sizes are counted in UTF-8 bytes and requests that outlive the page share
// one 60 KB budget (a refused one is sent again normally); leaving no longer starts an ordinary send; engaged time
// counts the last partial second and coming back to the tab; a page restored from the back/forward cache is a new view;
// landing on a #link (or a restored position) doesn't count as having read down to it; every event has the view's id.
//
// v5 (22 Dec 2026): session recordings with Microsoft Clarity when [params.analytics] has a clarity project id, as on
// the owner's other sites (the shared tracker's data-replay). Off under Global Privacy Control or Do Not Track. Clarity
// sets its own cookies (_clck, _clsk) and masks what people type. Each recording is tagged with the site and our ids,
// and events sent once Clarity has started carry replay_url, the link that opens the recording.
//
// v6 (23 Dec 2026): with `clicks` in [params.analytics], the ingest's own click script (event-and-dashboard/ingest/web/c.js)
// sends "Element Clicked" for links within the site, buttons and tabs, and "Form Submitted". It finds this tracker under the
// name it knows, window.siteAnalytics, and so leaves links to other sites and files to the events below.
//
// v7 (23 Dec 2026): with `recording` in [params.analytics], visits are recorded by our own ingest (event-and-dashboard/ingest/web/r.js):
// "on" for every visit, "1" to "99" for that share of them, "manual" for none until siteAnalytics.startRecording(). Never what people
// type. Not under Global Privacy Control or Do Not Track. The part below does what the shared tracker (s.js) does for the recorder: keep
// them alike.
// v8 (24 Dec 2026): the page's own texts are in the recording as they are, not as blanks, unless the ingest says "hide" for this
// project (recordings_text in its settings). "signed-out" is the same as "show" here: nobody signs in on this site.
//
// v9 (24 Dec 2026): for the heatmaps, with `clicks` in [params.analytics]: clicks on links to other sites and on files say where on the
// page they were, as the shared tracker's do (a short path in CSS, which of the links it fits, where in it). "Page Left" says how high
// the page and the window were, and on a list, too, how far down people got. On a post max_scroll_percent is still how far into the post.
(function () {
  var cfg = window.xyzAnalytics;
  if (!cfg || !cfg.endpoint || !cfg.writeKey) return;
  var site = String(cfg.host || "").replace(/^www\./, "");
  function ours(host) { return host === site || host === "www." + site; }
  if (!site || !ours(location.hostname)) return;
  // www and the bare host are one site: pages are counted under the bare host's URL.
  var origin = location.protocol + "//" + site;

  var LIB = { name: "prashish-xyz-analytics", version: "9" };
  var EMAIL = /[A-Z0-9._%+-]+(?:@|%40)[A-Z0-9.-]+\.[A-Z]{2,}/gi;   // also percent-encoded (%40)
  var UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
  var TOKEN = /\b(?=\w*\d)(?=\w*[A-Za-z])\w{24,}\b/g;   // long ids, keys and hashes (not slugs: they have hyphens)
  function scrub(s, max) {
    if (s === null || s === undefined) return null;
    s = String(s).replace(EMAIL, "[email]").replace(UUID, "[id]").replace(TOKEN, "[id]");
    return s.length > max ? s.slice(0, max) : s;
  }
  // This site's referrers as origin + path; another site's as its origin only. Never a query or fragment.
  function referrerOf(r) {
    var u;
    if (!r) return "";
    try { u = new URL(r); } catch (e) { return ""; }
    if (!/^https?:$/.test(u.protocol)) return "";
    return ours(u.hostname) ? origin + scrub(u.pathname, 300) : u.origin;
  }
  function title() { return scrub(document.title, 200); }

  // ---- identity ----------------------------------------------------------------------------------
  var privacy = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1" ||
    navigator.doNotTrack === "yes" || window.doNotTrack === "1";
  function storage(kind) {
    if (privacy) return null;
    try { var s = window[kind], t = "xyz_test"; s.setItem(t, t); s.removeItem(t); return s; } catch (e) { return null; }
  }
  var local = storage("localStorage"), session = storage("sessionStorage");
  function get(s, k) { try { return s ? s.getItem(k) : null; } catch (e) { return null; } }
  function put(s, k, v) { try { if (s) s.setItem(k, v); } catch (e) {} }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0;
      return (c === "x" ? r : (r & 3) | 8).toString(16);
    });
  }
  var THIRTEEN_MONTHS = 395 * 864e5, SESSION_GAP = 30 * 60 * 1000;
  var anonymousId = (function () {
    var id = get(local, "xyz_aid"), since = +get(local, "xyz_aid_t") || 0, now = Date.now();
    if (id && since && now - since < THIRTEEN_MONTHS) return id;
    // An id from before the 13-month clock (tracker v2) keeps going, and its clock starts now.
    if (!id || since) id = uuid();
    put(local, "xyz_aid", id);
    put(local, "xyz_aid_t", String(now));
    return id;
  })();
  var memSession = { id: uuid(), seen: Date.now() };
  // A session ends after 30 minutes without an event, as in most analytics tools.
  function sessionId() {
    var now = Date.now();
    if (!session) {
      if (now - memSession.seen > SESSION_GAP) memSession.id = uuid();
      memSession.seen = now;
      return memSession.id;
    }
    var id = get(session, "xyz_sid"), last = +get(session, "xyz_seen") || 0;
    if (!id || now - last > SESSION_GAP) { id = uuid(); put(session, "xyz_sid", id); }
    put(session, "xyz_seen", String(now));
    return id;
  }
  // The session as it is, without prolonging it; null when it is over.
  function currentSession() {
    var now = Date.now();
    if (!session) return now - memSession.seen > SESSION_GAP ? null : memSession.id;
    return now - (+get(session, "xyz_seen") || 0) > SESSION_GAP ? null : get(session, "xyz_sid");
  }

  // ---- session recording (Microsoft Clarity) ---------------------------------------------------------
  var replayUrl = null;
  (function () {
    var id = String(cfg.clarity || ""), w = window;
    if (privacy || !/^[a-z0-9]{6,20}$/.test(id)) return;
    try {
      if (typeof w.clarity !== "function") {
        w.clarity = function () { (w.clarity.q = w.clarity.q || []).push(arguments); };
        var tag = document.createElement("script");
        tag.async = true;
        tag.src = "https://www.clarity.ms/tag/" + id;
        (document.head || document.documentElement).appendChild(tag);
      }
      w.clarity("set", "site", site);
      w.clarity("set", "session_id", sessionId());
      w.clarity("set", "anonymous_id", anonymousId);
      // Not in Clarity's documented API, but supported by its maintainers (microsoft/clarity issues 272, 508).
      w.clarity("metadata", function (m) {
        if (m && m.projectId && m.userId && m.sessionId)
          replayUrl = "https://clarity.microsoft.com/player/" + m.projectId + "/" + m.userId + "/" + m.sessionId;
      }, false);
    } catch (e) {}
  })();

  var page = cfg.page || {};
  var campaign = (function () {
    var q = new URLSearchParams(location.search), c = {}, n = 0;
    ["source", "medium", "campaign", "term", "content"].forEach(function (k) {
      var v = q.get("utm_" + k);
      if (v) { c[k === "campaign" ? "name" : k] = scrub(v, 100); n++; }
    });
    var ref = q.get("ref") || q.get("via");
    if (ref && !c.source) { c.source = scrub(ref, 100); n++; }
    return n ? c : undefined;
  })();
  var path = scrub(location.pathname, 300), url = origin + path, referrer = referrerOf(document.referrer);
  function context() {
    return {
      library: LIB,
      locale: navigator.language,
      timezone: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone,
      screen: { width: screen.width, height: screen.height },
      page: { path: path, url: url, title: title(), referrer: referrer },
      campaign: campaign,
    };
  }

  // ---- sending -------------------------------------------------------------------------------------
  var queue = [], timer = null, endpoint = cfg.endpoint.replace(/\/$/, "") + "/v1/batch";
  var canKeepalive = (function () {
    try { return new Request(endpoint, { method: "POST", keepalive: true }).keepalive === true; } catch (e) { return false; }
  })();
  function body(events) { return JSON.stringify({ batch: events, sentAt: new Date().toISOString(), writeKey: cfg.writeKey }); }
  var encoder = window.TextEncoder ? new TextEncoder() : null;
  function bytes(s) { return encoder ? encoder.encode(s).length : unescape(encodeURIComponent(s)).length; }
  // Requests that outlive the page (keepalive fetches and beacons) share the browser's 64 KB, counted in UTF-8 bytes
  // and across every request still in flight. 60 KB leaves room for anything else the page sends that way.
  var KEEPALIVE_BUDGET = 60000, keepaliveInFlight = 0;
  function post(events, tries, keepalive) {
    var b = body(events), n = keepalive ? bytes(b) : 0;
    keepaliveInFlight += n;
    fetch(endpoint, { method: "POST", body: b, keepalive: keepalive, credentials: "omit",
      headers: { "Content-Type": "text/plain" } })
      .then(function (r) { keepaliveInFlight -= n; n = 0; if (r.status >= 500 || r.status === 429) throw new Error(String(r.status)); })
      .catch(function () {
        keepaliveInFlight -= n; n = 0;
        // A refused keepalive request (over the budget, say) goes again as an ordinary one, which may still finish if
        // the page is only hidden. Ordinary ones are retried a few times. (The same messageIds: a copy merges away.)
        if (keepalive) post(events, 2, false);
        else if (tries < 3) setTimeout(function () { post(events, tries + 1, false); }, 2000 * Math.pow(2, tries));
      });
  }
  // Leaving the page: in chunks that each fit in what is left of the budget.
  function flushOnLeave(events) {
    var chunk = [], size = 0;
    function send(list) {
      var b = body(list), n = bytes(b);
      if (canKeepalive && n <= KEEPALIVE_BUDGET - keepaliveInFlight) { post(list, 3, true); return; }
      try {
        if (n <= KEEPALIVE_BUDGET - keepaliveInFlight && navigator.sendBeacon && navigator.sendBeacon(endpoint, new Blob([b], { type: "text/plain" }))) {
          keepaliveInFlight += n;                       // a beacon uses the same budget; it says nothing when done
          setTimeout(function () { keepaliveInFlight -= n; }, 10000);
          return;
        }
      } catch (e) {}
      post(list, 0, false);   // no room to outlive the page: an ordinary request, which may still finish
    }
    events.forEach(function (e) {
      var n = bytes(JSON.stringify(e));
      if (chunk.length && size + n > 40000) { send(chunk); chunk = []; size = 0; }
      chunk.push(e);
      size += n;
    });
    if (chunk.length) send(chunk);
  }
  function flush(leaving) {
    clearTimeout(timer); timer = null;
    var events = queue.splice(0, queue.length);
    if (!events.length) return;
    if (leaving) flushOnLeave(events);
    else post(events, 0, false);
  }
  var leaving = false;   // inside leave(): its flush sends everything, so nothing starts an ordinary send meanwhile
  function enqueue(msg) {
    msg.anonymousId = anonymousId;
    msg.messageId = uuid();
    msg.timestamp = new Date().toISOString();
    msg.context = context();
    msg.properties.session_id = sessionId();
    queue.push(msg);
    if (leaving) return;
    if (queue.length >= 10) flush(false);
    else if (!timer) timer = setTimeout(function () { flush(false); }, 1000);
  }
  var viewId = uuid();   // one page view, so its events (and several Page Left) can be put together
  function props(extra) {
    var p = { section: page.section || null, kind: page.kind || null, view_id: viewId };
    if (replayUrl) p.replay_url = replayUrl;
    for (var k in extra) if (extra[k] !== undefined) p[k] = extra[k];
    return p;
  }
  function track(event, extra) { enqueue({ type: "track", event: event, properties: props(extra) }); }
  window.xyzTrack = track;

  // ---- session recording (our own) -------------------------------------------------------------------
  // r.js does it. It is fetched only for a visit that is to be recorded, once the ingest says that this site is recorded now.
  var recorder = null, recording = String(cfg.recording || ""), asked = false, connection = navigator.connection || {};
  // Not a small phone's data, nor a robot's visit. Browsers without CompressionStream couldn't pack it (before 2023).
  var canRecord = !privacy && recording && window.CompressionStream && window.Proxy && !connection.saveData && !/2g/.test(connection.effectiveType || "") &&
    !/bot|crawl|spider|headless|lighthouse|pagespeed|prerender/i.test(navigator.userAgent);
  function tell(what, value) { if (recorder) recorder(what, value); }
  // What was said about one visit (by the page, or by the ingest refusing it) goes before the setting: the last ten, "visit on visit off".
  function decisions() { return (get(local, "xyz_rec") || "").split(" "); }
  function decide(visit, how) {
    var all = decisions(), i = all.indexOf(visit);
    if (i >= 0) all.splice(i, 2);
    put(local, "xyz_rec", all.concat(visit, how).slice(-20).join(" ").trim());
  }
  function wanted(visit) {
    var all = decisions(), i = all.indexOf(visit);
    if (i >= 0) return all[i + 1] === "on";
    return recording === "on" || (/^[1-9]\d?$/.test(recording) && parseInt(visit.slice(0, 8), 16) % 100 < +recording);
  }
  function record() {
    if (!canRecord || asked || !wanted(sessionId())) return;
    asked = true;
    var base = cfg.endpoint.replace(/\/$/, "") + "/v1", nativeFetch = window.fetch;
    nativeFetch(base + "/r/" + encodeURIComponent(cfg.writeKey), { credentials: "omit" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (answer) {
      if (!answer || answer.record !== true) return;
      var tag = document.createElement("script");
      tag.async = true;
      tag.src = base + "/r.js";
      tag.siteRecorder = {
        url: base + "/r", key: cfg.writeKey, show: answer.text === "show" || answer.text === "signed-out", blank: [EMAIL, UUID, TOKEN, /\d(?:[ .,-]?\d){3,}/g], wanted: wanted,
        visit: function () { return currentSession() || sessionId(); },
        who: function () { return { user: "", anonymous: anonymousId }; },
        path: function () { return path; },
        fetch: function (url, options) { return nativeFetch(url, options); },
        // Takes room for so many bytes in the requests that outlive the page, or gives it back (less than nothing); the events need some.
        room: function (n) { if (n > 0 && (!canKeepalive || keepaliveInFlight + n > 40000)) return false; keepaliveInFlight += n; return true; },
        refused: function (visit) { decide(visit, "off"); },
        // This tab, whatever pages it has; and a note for the next one.
        tab: function () { var id = get(session, "xyz_tab") || uuid(); put(session, "xyz_tab", id); return id; },
        note: function (text) { if (text) put(session, "xyz_part", text); return get(session, "xyz_part") || ""; },
        // Hosts that don't let scripts read their style sheets: asked once a visit.
        closed: function (host) {
          var hosts = (get(session, "xyz_css") || "").split(" ").filter(Boolean);
          if (host) put(session, "xyz_css", hosts.concat(host).slice(-20).join(" "));
          return hosts;
        },
        ready: function (hear) { recorder = hear; },
      };
      (document.head || document.documentElement).appendChild(tag);
    }).catch(function () {});   // no connection: this page isn't recorded
  }
  window.siteAnalytics = {
    track: track,
    startRecording: function () { if (!canRecord) return; decide(sessionId(), "on"); record(); tell("start"); },
    stopRecording: function () { decide(sessionId(), "off"); tell("stop"); },
  };

  if (cfg.clicks) (function () {
    var tag = document.createElement("script");
    tag.async = true;
    tag.src = cfg.endpoint.replace(/\/$/, "") + "/v1/c.js";
    (document.head || document.documentElement).appendChild(tag);
  })();

  // The page view, with what Hugo knows about the page.
  function pageView() {
    enqueue({ type: "page", name: title(), properties: props({
      path: path, url: url, title: title(), referrer: referrer, words: page.words || null,
      reading_minutes: page.minutes || null, published: page.date || null, tags: page.tags || [],
      has_audio: !!document.getElementById("abBar"),
    }) });
  }
  pageView();
  record();

  // ---- reading: how far down the article people get, and for how long they actually look at it -----
  var article = document.querySelector(".main-body") || document.body;
  var marks = [25, 50, 75, 100], maxDepth = 0, engagedMs = 0, finished = false;
  var loadedAt = Date.now(), lastTick = loadedAt, lastActive = loadedAt, scrolled = false;
  var landedAt = 0;   // how far down the browser put the page (a #link, a restored position): not read, so not counted
  function depth() {
    var r = article.getBoundingClientRect(), seen = window.innerHeight - r.top, total = r.height || 1;
    return Math.max(0, Math.min(100, Math.round((seen / total) * 100)));
  }
  // How far down a list somebody got, of the whole page, as the shared tracker counts it: not at all where there is nothing much to scroll.
  function pageHeight() { return document.documentElement.scrollHeight; }
  function onList() {
    var all = pageHeight(), view = window.innerHeight;
    if (all > view * 1.2) maxDepth = Math.max(maxDepth, Math.min(100, Math.round((((window.scrollY || 0) + view) / all) * 100)));
  }
  var isArticle = page.kind === "page";
  // Milestones are sent once the reader scrolls: what fits on screen at load is not how far anyone read. A page the
  // browser opens partway down (a #link, a restored position, in the first second) skips the milestones above it.
  function onScroll(byReader) {
    // How much was read means something on a post, not on a list.
    if (!isArticle) { if (byReader && Date.now() - loadedAt > 1000) onList(); return; }
    var d = depth(), early = !byReader || Date.now() - loadedAt <= 1000;
    if (early && (window.scrollY || 0) > 50) landedAt = Math.max(landedAt, d);
    if (d > maxDepth) maxDepth = d;
    if (!early) scrolled = true;
    while (marks.length && marks[0] <= landedAt) marks.shift();
    while (scrolled && marks.length && maxDepth >= marks[0]) track("Article Scrolled", { percent: marks.shift() });
    checkFinished();
  }
  function checkFinished() {
    if (finished || !isArticle) return;
    var needed = Math.max(15, (page.minutes || 1) * 60 * 0.3) * 1000;   // 30% of the reading time, at least 15 s
    if (maxDepth >= 90 && landedAt < 90 && engagedMs >= needed) {
      finished = true;
      track("Article Finished", { engaged_seconds: Math.round(engagedMs / 1000), reading_minutes: page.minutes || null });
    }
  }
  function activity() { lastActive = Date.now(); }
  setInterval(function () {
    var now = Date.now();
    // At most 2 s a tick: a laptop waking from sleep must not add the hours it slept.
    if (document.visibilityState === "visible" && now - lastActive < 30000) engagedMs += Math.min(now - lastTick, 2000);
    lastTick = now;
    checkFinished();
  }, 1000);
  ["scroll", "keydown", "pointerdown", "pointermove", "touchstart"].forEach(function (n) {
    addEventListener(n, n === "scroll" ? function () { activity(); onScroll(true); } : activity, { passive: true });
  });
  onScroll(false);

  // Sent each time the page is hidden (tab switch, app switch, closing). engaged_seconds counts only since the last
  // one, so summing them per page view gives its total.
  var left = false, reportedMs = 0;
  function leave() {
    if (left) return;
    left = true;
    var now = Date.now();   // the part of a second since the last tick (the page was in view until now)
    if (now - lastActive < 30000) engagedMs += Math.min(now - lastTick, 2000);
    lastTick = now;
    leaving = true;
    track("Page Left", { engaged_seconds: Math.round((engagedMs - reportedMs) / 1000), max_scroll_percent: isArticle ? maxDepth : maxDepth || null,
      page_height: pageHeight(), window_height: window.innerHeight });
    leaving = false;
    reportedMs = engagedMs;
    flush(true);
    tell("leave");   // after the events: a page's last requests share what little room the browser gives them
  }
  function back() { left = false; lastTick = lastActive = Date.now(); }   // looking at the page again counts as attention
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") leave(); else back();
  });
  addEventListener("pagehide", leave);
  // Back or forward to a page kept in the browser's cache: nothing reloads, so start a new view here.
  addEventListener("pageshow", function (e) {
    if (!e.persisted) return;
    back();
    viewId = uuid();
    marks = [25, 50, 75, 100]; maxDepth = 0; engagedMs = 0; reportedMs = 0; finished = false;
    scrolled = false; loadedAt = Date.now(); landedAt = 0;
    pageView();
    onScroll(false);
    tell("back");
  });

  // ---- clicks: links to other sites and to files, the prompt blocks' buttons ------------------------
  // Where a click was, for the picture of the page with the clicks on it: as spot() in event-and-dashboard/ingest/web/s.js does it.
  function placed(el, e, out) {
    if (!cfg.clicks) return out;
    var parts = [], n = el, all = [], nth, r = el.getBoundingClientRect();
    function part(at, size) { return Math.max(0, Math.min(100, Math.round((at / size) * 100))); }
    while (n && !/^(BODY|HTML)$/.test(n.tagName) && parts.length < 5) {
      var id = n.getAttribute("id"), named = id && !/\d{3,}|[:.\s]/.test(id);
      var cls = (n.getAttribute("class") || "").split(/\s+/).filter(function (c) { return /^[a-z][a-z-]{1,30}$/i.test(c); })[0];
      parts.unshift(n.tagName.toLowerCase() + (named ? "#" + id : cls ? "." + cls : ""));
      if (named) break;
      n = n.parentElement;
    }
    out.selector = scrub(parts.join(" > "), 200);
    try { all = [].slice.call(document.querySelectorAll(out.selector)); } catch (err) {}
    nth = all.indexOf(el) + 1;
    if (nth !== 1 || all.length > 1) out.nth = nth;
    if (e.detail && r.width && r.height) { out.x_percent = part(e.clientX - r.left, r.width); out.y_percent = part(e.clientY - r.top, r.height); }
    return out;
  }
  var promptCopiedAt = 0;
  function linkClicked(a, e) {
    var u;
    try { u = new URL(a.getAttribute("href"), location.href); } catch (err) { return; }
    var text = scrub((a.textContent || "").trim().replace(/\s+/g, " "), 80);
    if (/^https?:$/.test(u.protocol) && !ours(u.hostname)) {
      track("Outbound Link Clicked", placed(a, e, { url: scrub(u.origin + u.pathname, 300), host: u.hostname, text: text }));
    } else if (ours(u.hostname) && /\.(xml|txt|pdf|mp3|m4a|json|csv|zip)$/i.test(u.pathname)) {
      track("File Link Clicked", placed(a, e, { path: scrub(u.pathname, 300), text: text }));
    }
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a[href]");
    if (a) linkClicked(a, e);
    var b = e.target.closest && e.target.closest("button");
    if (b && b.classList.contains("prompt-copy")) {
      promptCopiedAt = Date.now();
      track("Prompt Copied", { prompt_index: [].indexOf.call(document.querySelectorAll(".prompt-copy"), b) });
    }
    if (b && b.classList.contains("prompt-toggle")) track("Prompt Expanded", { prompt_index: [].indexOf.call(document.querySelectorAll(".prompt-toggle"), b) });
  }, true);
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
