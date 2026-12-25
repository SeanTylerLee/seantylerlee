// Permit Path Admin → Diagnostics.
// Shows what the phones report: import results, route-building failures, navigation problems,
// account and purchase errors, crashes, off-route events, and daily Mapbox request counts.
// No permit numbers, files, company names, routes, or GPS positions are collected.
(function () {
  "use strict";

  var root = null;
  var rows = [];
  var loading = false;
  var error = "";
  var truncated = false;
  var loadedAt = null;

  var rangeDays = 7;
  var fPlatform = "";
  var fVersion = "";
  var fState = "";
  var fKind = "";
  var fInstall = "";
  var openGroup = "";
  var removing = false;
  var notice = "";

  var FETCH_DAYS = 30;

  var KIND_LABEL = {
    import: "Permit import",
    snap: "Turn calls after import",
    route: "Route building",
    off_route: "Off route",
    trip: "Trip",
    account: "Account",
    purchase: "Purchase",
    crash: "Crash",
    location: "Location setting",
    mapbox_usage: "Mapbox requests",
    ok_beta: "Oklahoma upload steps"
  };

  var STATE_NAME = {
    tx: "Texas", wy: "Wyoming", nd: "North Dakota", co: "Colorado",
    va: "Virginia", ga: "Georgia", ky: "Kentucky", ok: "Oklahoma", la: "Louisiana",
    nm: "New Mexico", "in": "Indiana", oh: "Ohio", ms: "Mississippi", wv: "West Virginia"
  };

  // Plain words for the reason codes the app sends. Unknown codes are shown as sent.
  var REASON_LABEL = {
    missingPermitId: "No permit code found in the file",
    missingPermitURL: "No permit QR code found in the file",
    invalidPermitId: "Not a valid permit ID",
    invalidPermitURL: "QR code is not a permit page for this state",
    unsupportedFile: "File is not named as a PDF",
    unreadableFile: "File could not be opened",
    heicUnsupported: "HEIC photo picked",
    noRoute: "State page had no route line",
    txprosNoRoute: "State returned no route line",
    txprosHTTP: "State website returned an error",
    txprosHttp: "State website returned an error",
    txprosMessage: "State website session failed",
    invalidResponse: "Unexpected answer from the state website",
    pageFailed: "State permit page did not open",
    timedOut: "State permit page timed out",
    message: "State website problem",
    place_failed: "Route could not be placed on the map",
    offline: "No internet connection",
    request_timed_out: "Request timed out",
    network_error: "Network error",
    ended_unexpectedly: "App closed unexpectedly",
    crash_report: "Crash report",
    app_not_responding: "App froze and was closed",
    native_crash: "Crash outside the app's own code",
    out_of_memory: "Phone ran out of memory",
    play_store_unreachable: "Google Play could not be reached",
    snap_failed: "Mapbox could not match the permit",
    snap_rejected: "Mapbox match did not fit the permit",
    products_unavailable: "Subscription not available from the store",
    products_load_failed: "Subscription could not load",
    purchase_failed: "Purchase failed",
    purchase_pending: "Purchase waiting for approval",
    restore_failed: "Restore failed",
    restore_none: "Restore found no subscription",
    terms_unreachable: "Terms acceptance: server not reached",
    terms_not_saved: "Terms acceptance: not saved",
    sign_in_failed: "Sign in failed",
    sign_up_failed: "Sign up failed",
    profile_sync_failed: "Profile did not sync",
    fleet_check_failed: "Company code could not be checked",
    delete_account_failed: "Account delete failed",
    noData: "Mapbox sent no data",
    apiError: "Mapbox returned an error",
    missingToken: "Mapbox token missing",
    invalidInput: "Route request was invalid",
    location_off: "Location is turned off for the app",
    location_restricted: "Location is restricted on the phone",
    location_not_precise: "Precise Location is turned off",
    location_services_off: "Location is turned off for the whole phone",
    left: "Left the route",
    rejoined: "Back on route",
    arrived: "Arrived",
    ended_early: "Ended before arriving"
  };

  function el(name) {
    return root ? root.querySelector('[data-el="' + name + '"]') : null;
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function shortId(value) {
    var text = String(value || "");
    return text.length > 8 ? text.slice(0, 8) : text;
  }

  function when(value) {
    var date = new Date(value || "");
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function extra(row) {
    return row && row.extra && typeof row.extra === "object" ? row.extra : {};
  }

  function reasonLabel(code) {
    var text = String(code || "");
    if (!text) return "No reason given";
    if (REASON_LABEL[text]) return REASON_LABEL[text];
    // Android sends a plain error message as a code ("could_not_read_that_permit_file").
    if (text.indexOf("_") > 0) {
      var words = text.replace(/_/g, " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
    return text;
  }

  function stateLabel(code) {
    var key = String(code || "").toLowerCase();
    return STATE_NAME[key] || (key ? key.toUpperCase() : "");
  }

  function seconds(ms) {
    var s = num(ms) / 1000;
    if (s <= 0) return "—";
    return s < 10 ? s.toFixed(1) + " s" : Math.round(s) + " s";
  }

  function median(list) {
    if (!list.length) return 0;
    var sorted = list.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function uniqueSorted(key) {
    var seen = {};
    rows.forEach(function (row) {
      var value = String(row[key] || "");
      if (value) seen[value] = true;
    });
    return Object.keys(seen).sort();
  }

  function visibleRows() {
    var cutoff = Date.now() - rangeDays * 24 * 60 * 60 * 1000;
    return rows.filter(function (row) {
      var at = new Date(row.created_at || "").getTime();
      if (!(at >= cutoff)) return false;
      if (fPlatform && row.platform !== fPlatform) return false;
      if (fVersion && row.app_version !== fVersion) return false;
      if (fState && row.state !== fState) return false;
      if (fKind && row.kind !== fKind) return false;
      if (fInstall && row.install_id !== fInstall) return false;
      return true;
    });
  }

  function countInstalls(list) {
    var seen = {};
    list.forEach(function (row) { seen[row.install_id] = true; });
    return Object.keys(seen).length;
  }

  function shell() {
    return (
      '<div class="diag">' +
        '<div class="diag-filters" data-el="filters"></div>' +
        '<p class="diag-note" data-el="note"></p>' +
        '<div data-el="content"></div>' +
      "</div>"
    );
  }

  function selectHtml(name, label, value, options) {
    var html = '<label class="diag-select"><span>' + esc(label) + '</span><select data-filter="' + name + '">';
    html += '<option value="">All</option>';
    options.forEach(function (opt) {
      html += '<option value="' + esc(opt.value) + '"' + (opt.value === value ? " selected" : "") + ">" + esc(opt.label) + "</option>";
    });
    return html + "</select></label>";
  }

  function filtersHtml() {
    var ranges = [{ d: 1, t: "24 hours" }, { d: 7, t: "7 days" }, { d: 30, t: "30 days" }];
    var html = '<div class="diag-range">';
    ranges.forEach(function (r) {
      html += '<button type="button" class="ops-pill' + (rangeDays === r.d ? " is-on" : "") + '" data-range="' + r.d + '">' + r.t + "</button>";
    });
    html += "</div>";
    html += selectHtml("platform", "Phone type", fPlatform, [
      { value: "ios", label: "iPhone" },
      { value: "android", label: "Android" }
    ]);
    html += selectHtml("version", "App version", fVersion, uniqueSorted("app_version").map(function (v) {
      return { value: v, label: v };
    }));
    html += selectHtml("state", "State", fState, uniqueSorted("state").map(function (v) {
      return { value: v, label: stateLabel(v) };
    }));
    html += selectHtml("kind", "Type", fKind, uniqueSorted("kind").map(function (v) {
      return { value: v, label: KIND_LABEL[v] || v };
    }));
    if (fInstall) {
      html += '<button type="button" class="diag-chip" data-clear-install="1">Phone ' + esc(shortId(fInstall)) + " ✕</button>";
    }
    return html;
  }

  function tile(label, value, sub, tone) {
    return (
      '<div class="diag-tile' + (tone ? " is-" + tone : "") + '">' +
        '<span class="diag-tile-k">' + esc(label) + "</span>" +
        '<span class="diag-tile-v">' + esc(value) + "</span>" +
        (sub ? '<span class="diag-tile-s">' + esc(sub) + "</span>" : "") +
      "</div>"
    );
  }

  function phoneButton(id) {
    return '<button type="button" class="diag-link" data-install="' + esc(id) + '">' + esc(shortId(id)) + "</button>";
  }

  function deviceLine(row) {
    var parts = [];
    if (row.app_version) parts.push("App " + row.app_version);
    if (row.os_version) parts.push((row.platform === "android" ? "Android " : "iOS ") + row.os_version);
    if (row.device_model) parts.push(row.device_model);
    if (row.network) parts.push(row.network);
    parts.push(row.is_paid ? "Paid" : "Free");
    if (row.screen) parts.push(row.screen + " screen");
    return parts.join(" · ");
  }

  function tilesHtml(list) {
    var imports = list.filter(function (r) { return r.kind === "import"; });
    var importOk = imports.filter(function (r) { return r.outcome === "ok"; }).length;
    var failures = list.filter(function (r) { return r.outcome === "fail"; });
    var crashes = list.filter(function (r) { return r.kind === "crash"; }).length;
    var offRoute = list.filter(function (r) { return r.kind === "off_route" && r.reason === "left"; }).length;
    var requests = 0;
    list.forEach(function (r) {
      if (r.kind !== "mapbox_usage") return;
      var x = extra(r);
      requests += num(x.directions) + num(x.matching);
    });
    var rate = imports.length ? Math.round((importOk / imports.length) * 100) + "%" : "—";
    return (
      '<div class="diag-tiles">' +
        tile("Problems reported", String(failures.length), countInstalls(failures) + " phones", failures.length ? "bad" : "") +
        tile("Imports that worked", rate, importOk + " of " + imports.length, "") +
        tile("Crashes", String(crashes), "", crashes ? "bad" : "") +
        tile("Off-route events", String(offRoute), "", "") +
        tile("Mapbox requests", requests.toLocaleString(), "Directions + Map Matching", "") +
        tile("Phones reporting", String(countInstalls(list)), "", "") +
      "</div>"
    );
  }

  function importsHtml(list) {
    var imports = list.filter(function (r) { return r.kind === "import"; });
    if (!imports.length) return "";
    var byState = {};
    imports.forEach(function (r) {
      var key = r.state || "?";
      if (!byState[key]) byState[key] = { ok: 0, fail: 0, locked: 0, pdf: 0, qr: 0, times: [], reasons: {} };
      var b = byState[key];
      if (r.outcome === "ok") {
        b.ok += 1;
        if (num(r.duration_ms) > 0) b.times.push(num(r.duration_ms));
        if (extra(r).locked) b.locked += 1;
      } else {
        b.fail += 1;
        b.reasons[r.reason || ""] = (b.reasons[r.reason || ""] || 0) + 1;
      }
      if (r.source === "qr") b.qr += 1; else b.pdf += 1;
    });
    var html = '<section class="diag-section"><h3>Imports by state</h3>';
    html += '<div class="diag-table-wrap"><table class="diag-table"><thead><tr>' +
      "<th>State</th><th>Worked</th><th>Failed</th><th>Success</th><th>PDF / QR</th><th>Typical time</th><th>Free users locked</th><th>Most common failure</th>" +
      "</tr></thead><tbody>";
    Object.keys(byState).sort().forEach(function (key) {
      var b = byState[key];
      var total = b.ok + b.fail;
      var top = "";
      var topCount = 0;
      Object.keys(b.reasons).forEach(function (reason) {
        if (b.reasons[reason] > topCount) { topCount = b.reasons[reason]; top = reason; }
      });
      var rate = total ? Math.round((b.ok / total) * 100) : 0;
      html += "<tr>" +
        "<td>" + esc(stateLabel(key)) + "</td>" +
        "<td>" + b.ok + "</td>" +
        '<td class="' + (b.fail ? "diag-bad" : "") + '">' + b.fail + "</td>" +
        '<td class="' + (rate < 90 && total >= 3 ? "diag-bad" : "") + '">' + rate + "%</td>" +
        "<td>" + b.pdf + " / " + b.qr + "</td>" +
        "<td>" + seconds(median(b.times)) + "</td>" +
        "<td>" + b.locked + "</td>" +
        '<td class="diag-left">' + (topCount ? esc(reasonLabel(top)) + " (" + topCount + ")" : "—") + "</td>" +
        "</tr>";
    });
    return html + "</tbody></table></div></section>";
  }

  function problemsHtml(list) {
    var failures = list.filter(function (r) { return r.outcome === "fail"; });
    var html = '<section class="diag-section"><h3>Problems</h3>';
    if (!failures.length) {
      return html + '<p class="diag-empty">No problems reported in this range.</p></section>';
    }
    var groups = {};
    failures.forEach(function (r) {
      var key = [r.kind, r.state || "", r.reason || ""].join("|");
      if (!groups[key]) groups[key] = { key: key, kind: r.kind, state: r.state, reason: r.reason, rows: [], versions: {} };
      groups[key].rows.push(r);
      if (r.app_version) groups[key].versions[r.app_version] = true;
    });
    var ordered = Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) {
      return b.rows.length - a.rows.length;
    });
    html += '<p class="diag-hint">The same problem is rolled into one line. Tap a line to see each report.</p>';
    ordered.forEach(function (g) {
      var open = openGroup === g.key;
      var last = g.rows[0];
      html += '<button type="button" class="diag-group' + (open ? " is-open" : "") + '" data-group="' + esc(g.key) + '">' +
        '<span class="diag-count">' + g.rows.length + "</span>" +
        '<span class="diag-group-main"><strong>' + esc(KIND_LABEL[g.kind] || g.kind) +
          (g.state ? " · " + esc(stateLabel(g.state)) : "") + "</strong>" +
          "<span>" + esc(reasonLabel(g.reason)) + "</span></span>" +
        '<span class="diag-group-meta">' + countInstalls(g.rows) + " phones · " +
          esc(Object.keys(g.versions).sort().join(", ") || "—") + " · last " + esc(when(last.created_at)) + "</span>" +
        "</button>";
      if (open) {
        html += '<div class="diag-rows">';
        html += '<div class="diag-remove-bar"><button type="button" class="diag-remove" data-remove-group="' + esc(g.key) + '"' +
          (removing ? " disabled" : "") + ">Remove " + (g.rows.length === 1 ? "this report" : "all " + g.rows.length + " reports") + "</button></div>";
        g.rows.slice(0, 100).forEach(function (r) { html += reportRowHtml(r); });
        if (g.rows.length > 100) html += '<p class="diag-hint">Showing the latest 100 of ' + g.rows.length + ".</p>";
        html += "</div>";
      }
    });
    return html + "</section>";
  }

  // ---- Phones with location turned off ------------------------------------------------
  // Built from every location report in the loaded 30 days (not the range picker): one line
  // per phone, newest report first, with a message box that sends a private notice to each
  // ticked phone. A phone is unticked to start with when it has reported other activity a
  // day or more after its last "location off" report (it has probably been fixed since).
  var LOC_SUBJECT = "Turn on Location for Permit Path";
  var LOC_MESSAGE = "Location is turned off for Permit Path on your phone. The app cannot show where you are or navigate without it.\n\n" +
    "Open your phone's Settings, find Permit Path, tap Location, and allow it while using the app. Also make sure Precise Location is turned on.";
  var locSubject = LOC_SUBJECT;
  var locMessage = LOC_MESSAGE;
  var locPicked = null;      // install id -> true/false once the list has been shown
  var locSending = false;
  var locResult = "";
  var locOpen = false;

  function locationPhones() {
    var latestAny = {};
    var byPhone = {};
    rows.forEach(function (r) {
      var id = r.install_id;
      if (!id) return;
      var at = new Date(r.created_at || "").getTime();
      if (!(at > 0)) return;
      if (!latestAny[id] || at > latestAny[id]) latestAny[id] = at;
      if (r.kind !== "location") return;
      if (fPlatform && r.platform !== fPlatform) return;
      if (!byPhone[id] || at > byPhone[id].at) byPhone[id] = { id: id, at: at, row: r, count: 0 };
    });
    rows.forEach(function (r) { if (r.kind === "location" && byPhone[r.install_id]) byPhone[r.install_id].count += 1; });
    return Object.keys(byPhone).map(function (id) {
      var p = byPhone[id];
      p.lastSeen = latestAny[id] || p.at;
      p.maybeFixed = p.lastSeen - p.at >= 24 * 60 * 60 * 1000;
      return p;
    }).sort(function (a, b) { return b.at - a.at; });
  }

  function locationPickedIds(phones) {
    if (!locPicked) {
      locPicked = {};
      phones.forEach(function (p) { locPicked[p.id] = !p.maybeFixed; });
    }
    phones.forEach(function (p) { if (!(p.id in locPicked)) locPicked[p.id] = !p.maybeFixed; });
    return phones.filter(function (p) { return locPicked[p.id]; }).map(function (p) { return p.id; });
  }

  function locationHtml() {
    var phones = locationPhones();
    var html = '<section class="diag-section"><h3>Phones with location turned off</h3>';
    if (!phones.length) return html + '<p class="diag-empty">No phone has reported location turned off in the last 30 days.</p></section>';
    var picked = locationPickedIds(phones);
    html += '<button type="button" class="diag-group' + (locOpen ? " is-open" : "") + '" data-loc-toggle="1">' +
      '<span class="diag-count">' + phones.length + "</span>" +
      '<span class="diag-group-main"><strong>Phones that reported location off</strong>' +
      "<span>Last 30 days. Tap to see the phones and send them a message.</span></span>" +
      '<span class="diag-group-meta">' + picked.length + " ticked · last " + esc(when(phones[0].row.created_at)) + "</span></button>";
    if (!locOpen) return html + "</section>";
    html += '<div class="diag-rows">';
    html += '<p class="diag-hint">Ticked phones get the message. A phone is unticked to start with when it has been used a day or more after its last report, which usually means the driver has turned location back on.</p>';
    html += '<div class="diag-loc-form">' +
      '<input type="text" class="diag-loc-subject" data-loc-subject="1" maxlength="120" value="' + esc(locSubject) + '" placeholder="Subject" />' +
      '<textarea class="diag-loc-message" data-loc-message="1" rows="5" maxlength="2000">' + esc(locMessage) + "</textarea>" +
      '<div class="diag-loc-actions">' +
        '<button type="button" class="diag-loc-send" data-loc-send="1"' + (locSending || !picked.length ? " disabled" : "") + ">" +
          (locSending ? "Sending…" : "Send to " + picked.length + (picked.length === 1 ? " phone" : " phones")) + "</button>" +
        '<button type="button" class="diag-loc-btn" data-loc-all="1">Tick all</button>' +
        '<button type="button" class="diag-loc-btn" data-loc-none="1">Untick all</button>' +
        (locResult ? '<span class="diag-loc-result">' + esc(locResult) + "</span>" : "") +
      "</div></div>";
    phones.forEach(function (p) {
      var r = p.row;
      html += '<div class="diag-row">' +
        '<div class="diag-row-top">' +
          '<label class="diag-loc-tick"><input type="checkbox" data-loc-pick="' + esc(p.id) + '"' + (locPicked[p.id] ? " checked" : "") + " /> Send</label>" +
          "<span>Phone " + phoneButton(p.id) + "</span>" +
          '<span class="diag-when">' + esc(when(r.created_at)) + "</span>" +
          '<span class="diag-meta">' + esc(deviceLine(r)) + "</span></div>" +
        '<div class="diag-detail">' + esc(reasonLabel(r.reason)) + (p.count > 1 ? " · reported " + p.count + " times" : "") +
          (p.maybeFixed ? " · used again " + esc(when(new Date(p.lastSeen).toISOString())) + " with no new report" : "") + "</div>" +
      "</div>";
    });
    return html + "</div></section>";
  }

  function sendLocationMessage() {
    var client = window.STLLocalApi;
    var ids = locationPickedIds(locationPhones());
    var subject = String(locSubject || "").trim();
    var message = String(locMessage || "").trim();
    if (!client || !ids.length || locSending) return;
    if (!message) { locResult = "Write a message first."; render(); return; }
    if (!window.confirm("Send this message to " + ids.length + (ids.length === 1 ? " phone" : " phones") + "?\n\n" + (subject || message.slice(0, 120)))) return;
    locSending = true;
    locResult = "";
    render();
    var sent = 0;
    var failed = 0;
    var next = function (i) {
      if (i >= ids.length) {
        locSending = false;
        locResult = "Sent to " + sent + (sent === 1 ? " phone" : " phones") + (failed ? ", " + failed + " could not be sent" : "") +
          ". Each driver sees it the next time they open the app.";
        render();
        return;
      }
      client.post("/api/permitpath-install/notice", { install_id: ids[i], subject: subject, message: message }).then(function (res) {
        if (res.ok) { sent += 1; locPicked[ids[i]] = false; } else { failed += 1; }
        next(i + 1);
      }).catch(function () { failed += 1; next(i + 1); });
    };
    next(0);
  }

  function reportRowHtml(r) {
    var x = extra(r);
    var bits = [];
    if (r.source) bits.push(r.source === "qr" ? "QR scan" : "PDF upload");
    if (r.step) bits.push("Step: " + r.step);
    if (num(r.duration_ms) > 0) bits.push("After " + seconds(r.duration_ms));
    if (x.pages) bits.push(x.pages + " pages, " + (x.has_text ? "has text" : "no text (looks scanned)"));
    if (x.pins) bits.push(x.pins + " pins");
    return (
      '<div class="diag-row">' +
        '<div class="diag-row-top"><span class="diag-when">' + esc(when(r.created_at)) + "</span>" +
          "<span>Phone " + phoneButton(r.install_id) + "</span>" +
          '<span class="diag-meta">' + esc(deviceLine(r)) + "</span>" +
          '<button type="button" class="diag-remove diag-remove-one" data-remove-id="' + esc(r.id) + '"' +
            (removing ? " disabled" : "") + ">Remove</button></div>" +
        (bits.length ? '<div class="diag-meta">' + esc(bits.join(" · ")) + "</div>" : "") +
        (r.detail ? '<div class="diag-detail">' + esc(r.detail) + "</div>" : "") +
      "</div>"
    );
  }

  function offRouteHtml(list) {
    var events = list.filter(function (r) { return r.kind === "off_route" && r.reason === "left"; });
    if (!events.length) return "";
    // Pair each "left" with the next "rejoined" from the same phone.
    var rejoins = list.filter(function (r) { return r.kind === "off_route" && r.reason === "rejoined"; });
    var html = '<section class="diag-section"><h3>Off route</h3>';
    html += '<div class="diag-table-wrap"><table class="diag-table"><thead><tr>' +
      "<th>When</th><th>Phone</th><th>Miles into trip</th><th>Trip length</th><th>How far off</th><th>GPS accuracy</th><th>Speed</th><th>Route type</th><th>Back on route</th>" +
      "</tr></thead><tbody>";
    events.slice(0, 60).forEach(function (r) {
      var x = extra(r);
      var at = new Date(r.created_at).getTime();
      var back = null;
      rejoins.forEach(function (j) {
        if (j.install_id !== r.install_id) return;
        var t = new Date(j.created_at).getTime();
        if (t >= at && (back === null || t < new Date(back.created_at).getTime())) back = j;
      });
      var backText = "Not reported";
      if (back) {
        var secs = num(extra(back).seconds_off);
        backText = secs >= 90 ? "After " + Math.round(secs / 60) + " min" : "After " + Math.round(secs) + " s";
      }
      var accuracy = num(x.accuracy_m);
      html += "<tr>" +
        '<td class="diag-left">' + esc(when(r.created_at)) + "</td>" +
        "<td>" + phoneButton(r.install_id) + "</td>" +
        "<td>" + num(r.miles).toFixed(1) + "</td>" +
        "<td>" + (num(x.total_miles) ? num(x.total_miles).toFixed(1) : "—") + "</td>" +
        "<td>" + (num(x.off_m) ? Math.round(num(x.off_m) * 3.281) + " ft" : "—") + "</td>" +
        '<td class="' + (accuracy > 50 ? "diag-bad" : "") + '">' + (accuracy ? "±" + Math.round(accuracy * 3.281) + " ft" : "—") + "</td>" +
        "<td>" + (x.mph != null ? Math.round(num(x.mph)) + " mph" : "—") + "</td>" +
        "<td>" + (x.official ? "Permit" : "Hand-built") + "</td>" +
        "<td>" + esc(backText) + "</td>" +
        "</tr>";
    });
    html += "</tbody></table></div>";
    html += '<p class="diag-hint">A GPS accuracy worse than about ±165 ft (red) usually means a bad GPS reading, not a wrong turn.</p>';
    if (events.length > 60) html += '<p class="diag-hint">Showing the latest 60 of ' + events.length + ".</p>";
    return html + "</section>";
  }

  function tripsHtml(list) {
    var trips = list.filter(function (r) { return r.kind === "trip"; });
    if (!trips.length) return "";
    var arrived = trips.filter(function (r) { return r.reason === "arrived"; });
    var early = trips.filter(function (r) { return r.reason === "ended_early"; });
    var muted = trips.filter(function (r) { return extra(r).muted; }).length;
    var html = '<section class="diag-section"><h3>Trips</h3>';
    html += '<p class="diag-hint">' + arrived.length + " arrived · " + early.length + " ended before arriving · " +
      muted + " ended with the voice muted.</p>";
    if (early.length) {
      html += '<div class="diag-table-wrap"><table class="diag-table"><thead><tr>' +
        "<th>When</th><th>Phone</th><th>Ended at mile</th><th>Trip length</th><th>How far through</th><th>Route type</th><th>Times off route</th>" +
        "</tr></thead><tbody>";
      early.slice(0, 40).forEach(function (r) {
        var x = extra(r);
        var total = num(x.total_miles);
        html += "<tr>" +
          '<td class="diag-left">' + esc(when(r.created_at)) + "</td>" +
          "<td>" + phoneButton(r.install_id) + "</td>" +
          "<td>" + num(r.miles).toFixed(1) + "</td>" +
          "<td>" + (total ? total.toFixed(1) : "—") + "</td>" +
          "<td>" + (total ? Math.round((num(r.miles) / total) * 100) + "%" : "—") + "</td>" +
          "<td>" + (x.official ? "Permit" : "Hand-built") + "</td>" +
          "<td>" + num(x.off_route_count) + "</td>" +
          "</tr>";
      });
      html += "</tbody></table></div>";
    }
    return html + "</section>";
  }

  function snapHtml(list) {
    var snaps = list.filter(function (r) { return r.kind === "snap"; });
    if (!snaps.length) return "";
    var ok = snaps.filter(function (r) { return r.outcome === "ok"; });
    var full = 0;
    var pieces = 0;
    var matched = 0;
    ok.forEach(function (r) {
      var x = extra(r);
      pieces += num(x.pieces);
      matched += num(x.matched);
      if (num(x.pieces) > 0 && num(x.matched) === num(x.pieces)) full += 1;
    });
    var html = '<section class="diag-section"><h3>Turn calls after import</h3>';
    html += '<p class="diag-hint">After an import the app asks Mapbox to match the permit line so it can call exits and ramps. ' +
      ok.length + " of " + snaps.length + " worked. " + full + " matched the whole permit. " +
      (pieces ? Math.round((matched / pieces) * 100) + "% of all permit pieces matched." : "") + "</p>";
    return html + "</section>";
  }

  function mapboxHtml(list) {
    var usage = list.filter(function (r) { return r.kind === "mapbox_usage"; });
    if (!usage.length) return "";
    var byDay = {};
    var byPhone = {};
    usage.forEach(function (r) {
      var x = extra(r);
      var day = String(x.day || "");
      if (!byDay[day]) byDay[day] = { d: 0, m: 0, dr: 0, mr: 0, phones: {} };
      byDay[day].d += num(x.directions);
      byDay[day].m += num(x.matching);
      byDay[day].dr += num(x.directions_reused);
      byDay[day].mr += num(x.matching_reused);
      byDay[day].phones[r.install_id] = true;
      byPhone[r.install_id] = (byPhone[r.install_id] || 0) + num(x.directions) + num(x.matching);
    });
    var html = '<section class="diag-section"><h3>Mapbox requests</h3>';
    html += '<p class="diag-hint">Each phone reports its totals for a day on the next day it opens the app. "Reused" means the app already had the answer and sent nothing.</p>';
    html += '<div class="diag-table-wrap"><table class="diag-table"><thead><tr>' +
      "<th>Day</th><th>Phones</th><th>Directions sent</th><th>Directions reused</th><th>Map Matching sent</th><th>Map Matching reused</th>" +
      "</tr></thead><tbody>";
    Object.keys(byDay).sort().reverse().slice(0, 31).forEach(function (day) {
      var b = byDay[day];
      html += "<tr>" +
        '<td class="diag-left">' + esc(day || "—") + "</td>" +
        "<td>" + Object.keys(b.phones).length + "</td>" +
        "<td>" + b.d.toLocaleString() + "</td>" +
        "<td>" + b.dr.toLocaleString() + "</td>" +
        "<td>" + b.m.toLocaleString() + "</td>" +
        "<td>" + b.mr.toLocaleString() + "</td>" +
        "</tr>";
    });
    html += "</tbody></table></div>";
    var top = Object.keys(byPhone).map(function (id) { return { id: id, n: byPhone[id] }; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 8);
    if (top.length) {
      html += '<p class="diag-hint">Phones sending the most: ' + top.map(function (t) {
        return phoneButton(t.id) + " " + t.n.toLocaleString();
      }).join(" · ") + "</p>";
    }
    return html + "</section>";
  }

  function historyHtml(list) {
    var html = '<section class="diag-section"><h3>Everything from phone ' + esc(shortId(fInstall)) + "</h3>";
    if (!list.length) return html + '<p class="diag-empty">Nothing from this phone in this range.</p></section>';
    html += '<p class="diag-hint">' + esc(deviceLine(list[0])) + "</p>";
    list.slice(0, 300).forEach(function (r) {
      var x = extra(r);
      var title = KIND_LABEL[r.kind] || r.kind;
      var line = "";
      if (r.kind === "import") {
        line = stateLabel(r.state) + " · " + (r.source === "qr" ? "QR" : "PDF") + " · " +
          (r.outcome === "ok" ? "worked in " + seconds(r.duration_ms) + (x.locked ? " (free user locked)" : "") : reasonLabel(r.reason));
      } else if (r.kind === "mapbox_usage") {
        line = (x.day || "") + ": " + num(x.directions) + " Directions, " + num(x.matching) + " Map Matching sent";
      } else if (r.kind === "off_route") {
        line = reasonLabel(r.reason) + (r.reason === "left" ? " at mile " + num(r.miles).toFixed(1) : "");
      } else if (r.kind === "trip") {
        line = reasonLabel(r.reason) + " at mile " + num(r.miles).toFixed(1) +
          (num(x.total_miles) ? " of " + num(x.total_miles).toFixed(1) : "");
      } else if (r.kind === "snap") {
        line = r.outcome === "ok" ? num(x.matched) + " of " + num(x.pieces) + " permit pieces matched" : reasonLabel(r.reason);
      } else {
        line = reasonLabel(r.reason);
      }
      html += '<div class="diag-row' + (r.outcome === "fail" ? " is-bad" : "") + '">' +
        '<div class="diag-row-top"><span class="diag-when">' + esc(when(r.created_at)) + "</span>" +
        "<strong>" + esc(title) + "</strong><span>" + esc(line) + "</span></div>" +
        (r.detail ? '<div class="diag-detail">' + esc(r.detail) + "</div>" : "") +
        "</div>";
    });
    if (list.length > 300) html += '<p class="diag-hint">Showing the latest 300 of ' + list.length + ".</p>";
    return html + "</section>";
  }

  function render() {
    if (!root) return;
    if (!el("content")) root.innerHTML = shell();
    var filters = el("filters");
    var note = el("note");
    var content = el("content");
    if (filters) filters.innerHTML = filtersHtml();
    bindFilters();

    if (loading && !rows.length) {
      if (note) note.textContent = "Loading diagnostics…";
      if (content) content.innerHTML = "";
      return;
    }
    if (error) {
      if (note) note.textContent = error;
      if (content) content.innerHTML = "";
      return;
    }
    var list = visibleRows();
    if (note) {
      var parts = [];
      if (!rows.length) parts.push("No reports yet. Phones start reporting after they update to the app version that includes diagnostics.");
      if (truncated) parts.push("Showing the newest 30,000 reports.");
      if (notice) parts.push(notice);
      if (loadedAt) parts.push("Loaded " + loadedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ".");
      note.textContent = parts.join(" ");
    }
    if (!content) return;
    if (!rows.length) {
      content.innerHTML = "";
      return;
    }
    var html = tilesHtml(list);
    if (fInstall) {
      html += historyHtml(list);
    } else {
      html += problemsHtml(list) + locationHtml() + importsHtml(list) + offRouteHtml(list) + tripsHtml(list) + snapHtml(list) + mapboxHtml(list);
    }
    content.innerHTML = html;
    bindContent();
  }

  function bindFilters() {
    if (!root) return;
    root.querySelectorAll("[data-range]").forEach(function (btn) {
      btn.onclick = function () {
        rangeDays = Number(btn.getAttribute("data-range")) || 7;
        render();
      };
    });
    root.querySelectorAll("[data-filter]").forEach(function (sel) {
      sel.onchange = function () {
        var name = sel.getAttribute("data-filter");
        if (name === "platform") fPlatform = sel.value;
        if (name === "version") fVersion = sel.value;
        if (name === "state") fState = sel.value;
        if (name === "kind") fKind = sel.value;
        render();
      };
    });
    root.querySelectorAll("[data-clear-install]").forEach(function (btn) {
      btn.onclick = function () {
        fInstall = "";
        render();
      };
    });
  }

  function bindContent() {
    if (!root) return;
    root.querySelectorAll("[data-group]").forEach(function (btn) {
      btn.onclick = function () {
        var key = btn.getAttribute("data-group") || "";
        openGroup = openGroup === key ? "" : key;
        render();
      };
    });
    root.querySelectorAll("[data-remove-id]").forEach(function (btn) {
      btn.onclick = function (event) {
        event.stopPropagation();
        var id = btn.getAttribute("data-remove-id") || "";
        if (!id || !window.confirm("Remove this report? This cannot be undone.")) return;
        removeReports([id]);
      };
    });
    root.querySelectorAll("[data-remove-group]").forEach(function (btn) {
      btn.onclick = function (event) {
        event.stopPropagation();
        var key = btn.getAttribute("data-remove-group") || "";
        var ids = visibleRows().filter(function (r) {
          return r.outcome === "fail" && [r.kind, r.state || "", r.reason || ""].join("|") === key;
        }).map(function (r) { return String(r.id); });
        if (!ids.length) return;
        var text = ids.length === 1 ? "Remove this report?" : "Remove all " + ids.length + " reports of this problem?";
        if (!window.confirm(text + " This cannot be undone.")) return;
        removeReports(ids);
      };
    });
    root.querySelectorAll("[data-loc-toggle]").forEach(function (btn) {
      btn.onclick = function () { locOpen = !locOpen; render(); };
    });
    root.querySelectorAll("[data-loc-pick]").forEach(function (box) {
      box.onchange = function () {
        if (!locPicked) locPicked = {};
        locPicked[box.getAttribute("data-loc-pick") || ""] = box.checked;
        render();
      };
    });
    root.querySelectorAll("[data-loc-all], [data-loc-none]").forEach(function (btn) {
      btn.onclick = function () {
        var on = btn.hasAttribute("data-loc-all");
        locationPhones().forEach(function (p) { locPicked[p.id] = on; });
        render();
      };
    });
    root.querySelectorAll("[data-loc-subject]").forEach(function (input) {
      input.oninput = function () { locSubject = input.value; };
    });
    root.querySelectorAll("[data-loc-message]").forEach(function (input) {
      input.oninput = function () { locMessage = input.value; };
    });
    root.querySelectorAll("[data-loc-send]").forEach(function (btn) {
      btn.onclick = function () { sendLocationMessage(); };
    });
    root.querySelectorAll("[data-install]").forEach(function (btn) {
      btn.onclick = function (event) {
        event.stopPropagation();
        var id = btn.getAttribute("data-install") || "";
        // Open the phone's full profile (activity, reports, notices). Without that page
        // loaded, fall back to filtering this list to the phone.
        if (window.STLInstallProfile && window.STLInstallProfile.open) {
          window.STLInstallProfile.open(id);
          return;
        }
        fInstall = id;
        render();
        if (root && root.scrollIntoView) root.scrollIntoView({ block: "start" });
      };
    });
  }

  // Deletes reports from the Permit Path database. Phones are not affected.
  function removeReports(ids) {
    if (removing || !ids.length) return;
    removing = true;
    notice = "Removing…";
    render();
    window.STLLocalApi.post("/api/permitpath-diagnostics/delete", { ids: ids }).then(function (res) {
      removing = false;
      if (!res.ok) {
        notice = (res.data && res.data.error) || "Could not remove those reports.";
      } else {
        var gone = {};
        ids.forEach(function (id) { gone[id] = true; });
        rows = rows.filter(function (r) { return !gone[String(r.id)]; });
        notice = ids.length === 1 ? "Report removed." : ids.length + " reports removed.";
      }
      render();
    }).catch(function (err) {
      removing = false;
      notice = (err && err.message) || "Could not remove those reports.";
      render();
    });
  }

  function load() {
    if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) {
      error = "Sign in, then open Studio again so diagnostics can load.";
      loading = false;
      render();
      return;
    }
    loading = true;
    error = "";
    render();
    window.STLLocalApi.get("/api/permitpath-diagnostics?days=" + FETCH_DAYS).then(function (res) {
      loading = false;
      if (!res.ok) {
        rows = [];
        error = (res.data && res.data.error) || "Could not load diagnostics.";
      } else {
        rows = (res.data && res.data.rows) || [];
        truncated = !!(res.data && res.data.truncated);
        loadedAt = new Date();
        error = "";
      }
      render();
    }).catch(function (err) {
      loading = false;
      rows = [];
      error = (err && err.message) || "Could not load diagnostics.";
      render();
    });
  }

  window.STLDiagnostics = {
    mount: function (host) {
      root = host;
      root.innerHTML = shell();
      load();
    },
    shown: function () {
      load();
    },
    unmount: function () {
      root = null;
    }
  };
})();
