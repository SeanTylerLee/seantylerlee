// Permit Path Admin → Oklahoma.
// Everything about Oklahoma (beta) imports in one place: how many permits build with no red,
// which ones do not and why, failures, the upload steps drivers take, phones, Mapbox requests,
// and the permit PDFs drivers chose to send (those live in Messages as "OKPDF Upload").
// The app sends counts and step numbers only: no road names, routes, or GPS positions.
(function () {
  "use strict";

  var root = null;
  var db = null;
  // Oklahoma and Louisiana are both beta states built by the same engine and report the same things.
  // The switch at the top of the page picks which one is shown.
  var STATE_NAMES = { ok: "Oklahoma", la: "Louisiana" };
  var PDF_SOURCE = { ok: "okpdf_upload", la: "lapdf_upload" };
  var PDF_TAG = { ok: "OKPDF Upload", la: "LAPDF Upload" };
  var stateCode = "ok";
  function stateName() { return STATE_NAMES[stateCode] || "Oklahoma"; }
  var allRows = [];   // every Oklahoma and Louisiana report from the phones
  var allPdfs = [];   // OKPDF Upload and LAPDF Upload messages
  var rows = [];      // the reports of the state being shown
  var pdfs = [];      // that state's PDF messages
  function pickState() {
    rows = allRows.filter(function (r) { return r.state === stateCode; });
    pdfs = allPdfs.filter(function (m) { return m.source === PDF_SOURCE[stateCode]; });
  }
  var loading = false;
  var error = "";
  var pdfError = "";
  var truncated = false;
  var loadedAt = null;
  var rangeDays = 30;
  var fInstall = "";
  var FETCH_DAYS = 30;

  var WHY = {
    twice: "Same road driven twice",
    not_on_map: "Street not in the map data",
    no_turn: "Permit turns, line does not",
    other_road: "On a different road than the permit",
    miles: "Miles do not match"
  };

  var STEP = {
    notice_shown: "Saw the beta warning",
    notice_accepted: "Accepted the warning",
    notice_cancelled: "Cancelled at the warning",
    share_ticked: "Ticked \"send my permits\"",
    share_declined: "Left the box unticked",
    share_cancelled: "Cancelled at the send-permits card",
    pdf_chosen: "Chose a PDF",
    qr_chosen: "Opened the QR scanner",
    qr_scanned: "Scanned the permit's QR code",
    method_cancelled: "Cancelled at upload-or-scan",
    go_pressed: "Pressed Go on a beta route",
    go_pressed_edited: "Pressed Go on a beta route they edited",
    edit_opened: "Unlocked Edit Imported Route",
    route_edited: "Redrew part of the route"
  };
  function isGo(r) { return r.kind === "ok_beta" && (r.step === "go_pressed" || r.step === "go_pressed_edited"); }

  function el(name) { return root ? root.querySelector('[data-el="' + name + '"]') : null; }
  function esc(value) {
    return String(value == null ? "" : value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function num(value) { var n = Number(value); return isFinite(n) ? n : 0; }
  function extra(row) { return row && row.extra && typeof row.extra === "object" ? row.extra : {}; }
  function shortId(value) { var t = String(value || ""); return t.length > 8 ? t.slice(0, 8) : t; }
  function when(value) {
    var d = new Date(value || "");
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }
  function dayKey(value) {
    var d = new Date(value || "");
    if (isNaN(d.getTime())) return "";
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function pct(a, b) { return b ? Math.round((a / b) * 100) + "%" : "—"; }
  function one(n) { return (Math.round(num(n) * 10) / 10).toFixed(1); }
  function seconds(ms) { return ms > 0 ? (ms / 1000).toFixed(1) + " s" : "—"; }
  function median(list) {
    if (!list.length) return 0;
    var s = list.slice().sort(function (a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }
  function countInstalls(list) {
    var seen = {};
    list.forEach(function (r) { if (r.install_id) seen[r.install_id] = 1; });
    return Object.keys(seen).length;
  }
  function tile(label, value, sub, tone) {
    return '<div class="diag-tile' + (tone ? " is-" + tone : "") + '">' +
      '<span class="diag-tile-k">' + esc(label) + "</span>" +
      '<span class="diag-tile-v">' + esc(value) + "</span>" +
      (sub ? '<span class="diag-tile-s">' + esc(sub) + "</span>" : "") + "</div>";
  }
  function phoneButton(id) {
    return '<button type="button" class="diag-link" data-install="' + esc(id) + '" title="' + esc(id) + '">' + esc(shortId(id)) + "</button>";
  }
  function table(title, note, head, body) {
    return '<section class="diag-section"><h3>' + esc(title) + "</h3>" +
      (note ? '<p class="diag-note">' + esc(note) + "</p>" : "") +
      '<div class="diag-table-wrap"><table class="diag-table"><thead><tr>' +
      head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + body + "</tbody></table></div></section>";
  }

  // What happened to one upload.
  //   full  = built, nothing red        red  = built, something is red
  //   plain = built, older app (no detail sent)        fail = did not build
  function result(row) {
    if (row.outcome !== "ok") return "fail";
    var x = extra(row);
    if (!x.v) return "plain";
    return num(x.red_steps) > 0 || num(x.red_pieces) > 0 ? "red" : "full";
  }
  function milesGap(row) {
    var x = extra(row);
    if (!x.v || !num(x.permit_mi)) return 0;
    return num(x.drawn_mi) - num(x.permit_mi);
  }
  // More than a mile and more than 1% off: outside the usual rounding gap.
  function gapIsBig(row) {
    var gap = Math.abs(milesGap(row));
    return gap > 1 && gap > num(extra(row).permit_mi) * 0.01;
  }
  function whyText(row) {
    var text = String(extra(row).red_why || "");
    if (!text) return "";
    return text.split(",").map(function (part) {
      var bits = part.split(":");
      return (WHY[bits[0]] || bits[0]) + (num(bits[1]) > 1 ? " ×" + bits[1] : "");
    }).join("; ");
  }
  function pdfFor(row) {
    var x = extra(row);
    if (!x.file_id) return null;
    for (var i = 0; i < pdfs.length; i += 1) {
      var p = pdfs[i].payload || {};
      if (p.file_id === x.file_id && p.install_id === row.install_id) return pdfs[i];
    }
    return null;
  }
  function pdfCell(row) {
    var x = extra(row);
    var got = pdfFor(row);
    if (got) {
      var files = (got.payload && got.payload.files) || [];
      return "In Messages: " + esc((files[0] && files[0].name) || "PDF");
    }
    if (x.shared === true) return "Sending was on, not received";
    if (x.shared === false) return "Not sent (box not ticked)";
    return "—";
  }

  function visible() {
    var cutoff = Date.now() - rangeDays * 86400000;
    return rows.filter(function (r) {
      if (fInstall && r.install_id !== fInstall) return false;
      var t = new Date(r.created_at || "").getTime();
      return !isNaN(t) && t >= cutoff;
    });
  }
  function visiblePdfs() {
    var cutoff = Date.now() - rangeDays * 86400000;
    return pdfs.filter(function (m) {
      if (fInstall && (m.payload || {}).install_id !== fInstall) return false;
      var t = new Date(m.created_at || "").getTime();
      return !isNaN(t) && t >= cutoff;
    });
  }

  function shell() {
    return '<div class="diag">' +
      '<div class="diag-filters" data-el="filters"></div>' +
      '<p class="diag-note" data-el="note"></p>' +
      '<div data-el="content"></div></div>';
  }

  function filtersHtml() {
    var html = '<div class="diag-range">';
    ["ok", "la"].forEach(function (code) {
      html += '<button type="button" class="ops-pill' + (stateCode === code ? " is-on" : "") + '" data-state="' + code + '">' + STATE_NAMES[code] + "</button>";
    });
    html += '</div><div class="diag-range">';
    [{ d: 1, t: "24 hours" }, { d: 7, t: "7 days" }, { d: 30, t: "30 days" }].forEach(function (r) {
      html += '<button type="button" class="ops-pill' + (rangeDays === r.d ? " is-on" : "") + '" data-range="' + r.d + '">' + r.t + "</button>";
    });
    html += "</div>";
    if (fInstall) html += '<button type="button" class="diag-chip" data-clear-install="1">Phone ' + esc(shortId(fInstall)) + " ✕</button>";
    return html;
  }

  function tilesHtml(imports, list, mail) {
    var full = 0, red = 0, plain = 0, fail = 0, requests = 0, detailed = 0, sharing = 0, bigGap = 0;
    imports.forEach(function (r) {
      var kind = result(r);
      if (kind === "full") full += 1; else if (kind === "red") red += 1; else if (kind === "plain") plain += 1; else fail += 1;
      var x = extra(r);
      if (x.v) { detailed += 1; requests += num(x.mb_req); }
      if (x.shared === true) sharing += 1;
      if (kind === "full" && gapIsBig(r)) bigGap += 1;
    });
    var go = list.filter(isGo).length;
    var goEdited = list.filter(function (r) { return r.kind === "ok_beta" && r.step === "go_pressed_edited"; }).length;
    var edits = list.filter(function (r) { return r.kind === "ok_beta" && r.step === "route_edited"; });
    var known = full + red + fail;
    return '<div class="diag-tiles">' +
      tile("Uploads", String(imports.length), countInstalls(imports) + " phones", "") +
      tile("Built full, no red", String(full), pct(full, known) + " of " + known, "") +
      tile("Built with red", String(red), pct(red, known) + " of " + known, red ? "bad" : "") +
      tile("Did not build", String(fail), pct(fail, known) + " of " + known, fail ? "bad" : "") +
      tile("No red but miles are off", String(bigGap), "over 1 mile and 1%", bigGap ? "bad" : "") +
      tile("Pressed Go", String(go), goEdited + " on a route they edited", "") +
      tile("Route edits", String(edits.length), countInstalls(edits) + " phones", edits.length ? "bad" : "") +
      tile("PDFs received", String(mail.length), sharing + " uploads had sending on", "") +
      tile("Mapbox requests", requests.toLocaleString(), detailed ? one(requests / detailed) + " per upload" : "", "") +
      (plain ? tile("Built, no detail", String(plain), "older app version", "") : "") +
      "</div>";
  }

  function funnelHtml(list, imports) {
    var count = function (step) { return list.filter(function (r) { return r.kind === "ok_beta" && r.step === step; }).length; };
    var built = imports.filter(function (r) { return r.outcome === "ok"; }).length;
    var steps = [
      ["Tapped " + stateName(), count("notice_shown")],
      ["Chose a PDF or scanned the QR code", count("pdf_chosen") + count("qr_scanned")],
      ["Route was built", built],
      ["Accepted the beta warning (shown after the import)", count("notice_accepted")],
      ["Pressed Go", count("go_pressed") + count("go_pressed_edited")]
    ];
    var first = steps[0][1];
    var body = steps.map(function (s, i) {
      var prev = i ? steps[i - 1][1] : 0;
      // Phones on an older app version report builds but not the steps, so a step can outnumber the one before it.
      var share = function (a, b) { return a > b ? "—" : pct(a, b); };
      return "<tr><td>" + esc(s[0]) + "</td><td>" + s[1] + "</td><td>" + (i ? share(s[1], prev) : "—") + "</td><td>" + share(s[1], first) + "</td></tr>";
    }).join("");
    var side = "Cancelled at the warning: " + count("notice_cancelled") +
      ". PDF uploads: " + count("pdf_chosen") + ", QR scans: " + count("qr_scanned") + ". Send-permits card: ticked " + count("share_ticked") + ", left unticked " + count("share_declined") + ", cancelled " + count("share_cancelled") + ".";
    return table("Upload steps", side, ["Step", "Times", "Of the step before", "Of everyone who tapped " + stateName()], body);
  }

  function redHtml(imports) {
    var list = imports.filter(function (r) { return result(r) === "red"; });
    if (!list.length) return "";
    var body = list.map(function (r) {
      var x = extra(r);
      return "<tr><td>" + esc(when(r.created_at)) + "</td><td>" + phoneButton(r.install_id) + "</td>" +
        '<td class="diag-bad">' + num(x.red_steps) + " of " + num(x.steps) + "</td>" +
        '<td class="diag-left">' + esc(x.red_list || "—") + "</td>" +
        '<td class="diag-left">' + esc(whyText(r) || "—") + "</td>" +
        "<td>" + one(x.red_mi) + "</td>" +
        "<td>" + one(x.drawn_mi) + " / " + one(x.permit_mi) + "</td>" +
        '<td class="diag-left">' + pdfCell(r) + "</td>" +
        "<td>" + esc(r.app_version) + "</td></tr>";
    }).join("");
    return table("Not building full: routes with red", "Newest first. Step numbers match the permit's Driving Directions.",
      ["When", "Phone", "Red steps", "Which steps", "Why", "Red miles", "Drawn / permit miles", "PDF", "App"], body);
  }

  function gapHtml(imports) {
    var list = imports.filter(function (r) { return result(r) === "full" && gapIsBig(r); });
    if (!list.length) return "";
    var body = list.map(function (r) {
      var x = extra(r);
      var gap = milesGap(r);
      return "<tr><td>" + esc(when(r.created_at)) + "</td><td>" + phoneButton(r.install_id) + "</td>" +
        "<td>" + one(x.drawn_mi) + "</td><td>" + one(x.permit_mi) + "</td>" +
        '<td class="diag-bad">' + (gap > 0 ? "+" : "") + one(gap) + "</td>" +
        "<td>" + num(x.steps) + "</td>" +
        '<td class="diag-left">' + pdfCell(r) + "</td><td>" + esc(r.app_version) + "</td></tr>";
    }).join("");
    return table("No red, but the miles are off", "These built with nothing red, yet the line is more than a mile and 1% longer or shorter than the permit. Worth a look: no red does not prove the line is right.",
      ["When", "Phone", "Drawn miles", "Permit miles", "Difference", "Steps", "PDF", "App"], body);
  }

  function failHtml(imports) {
    var list = imports.filter(function (r) { return r.outcome !== "ok"; });
    if (!list.length) return "";
    var body = list.map(function (r) {
      var x = extra(r);
      var file = x.pages != null ? num(x.pages) + " pages, " + (x.has_text ? "has text" : "no text (a scan or photo)") : "—";
      return "<tr><td>" + esc(when(r.created_at)) + "</td><td>" + phoneButton(r.install_id) + "</td>" +
        '<td class="diag-left">' + esc(r.reason || "—") + "</td>" +
        '<td class="diag-left">' + esc(r.detail || "—") + "</td>" +
        '<td class="diag-left">' + esc(r.step || "—") + "</td>" +
        '<td class="diag-left">' + esc(file) + "</td>" +
        '<td class="diag-left">' + pdfCell(r) + "</td><td>" + esc(r.app_version) + "</td></tr>";
    }).join("");
    return table("Did not build", "Newest first.", ["When", "Phone", "Reason", "Message the driver saw", "Stopped at", "File", "PDF", "App"], body);
  }

  // Drivers fixing a route by hand: each edit marks a place where the import was wrong.
  function editsHtml(list) {
    var edits = list.filter(function (r) { return r.kind === "ok_beta" && r.step === "route_edited"; });
    var opened = list.filter(function (r) { return r.kind === "ok_beta" && r.step === "edit_opened"; }).length;
    if (!edits.length && !opened) return "";
    var body = edits.map(function (r) {
      var x = extra(r);
      return "<tr><td>" + esc(when(r.created_at)) + "</td><td>" + phoneButton(r.install_id) + "</td>" +
        '<td class="diag-left">' + esc(x.steps || "—") + "</td>" +
        "<td>" + one(x.old_mi) + "</td><td>" + one(x.new_mi) + "</td>" +
        "<td>" + num(x.edits) + "</td><td>" + esc(r.app_version) + "</td></tr>";
    }).join("");
    if (!body) body = '<tr><td class="diag-left" colspan="7">Nobody has redrawn a stretch yet.</td></tr>';
    return table("Routes drivers edited by hand",
      "Edit Imported Route was unlocked " + opened + " times. Each row is one stretch a driver redrew: the step numbers show where the import was wrong.",
      ["When", "Phone", "Permit steps touched", "Miles replaced", "New miles", "Edits on that route so far", "App"], body);
  }

  function whyHtml(imports) {
    var totals = {}, permits = {};
    imports.forEach(function (r) {
      String(extra(r).red_why || "").split(",").forEach(function (part) {
        var bits = part.split(":");
        if (!bits[0]) return;
        totals[bits[0]] = (totals[bits[0]] || 0) + (num(bits[1]) || 1);
        permits[bits[0]] = (permits[bits[0]] || 0) + 1;
      });
    });
    var keys = Object.keys(totals).sort(function (a, b) { return totals[b] - totals[a]; });
    if (!keys.length) return "";
    var body = keys.map(function (k) {
      return "<tr><td>" + esc(WHY[k] || k) + "</td><td>" + totals[k] + "</td><td>" + permits[k] + "</td></tr>";
    }).join("");
    return table("Why steps are red", "", ["Reason", "Red steps", "Uploads affected"], body);
  }

  function allHtml(imports) {
    if (!imports.length) return "";
    var label = { full: "Built full", red: "Built with red", plain: "Built (no detail)", fail: "Did not build" };
    var body = imports.slice(0, 300).map(function (r) {
      var x = extra(r);
      var kind = result(r);
      return "<tr><td>" + esc(when(r.created_at)) + "</td><td>" + phoneButton(r.install_id) + "</td>" +
        '<td class="' + (kind === "red" || kind === "fail" ? "diag-bad" : "") + '">' + label[kind] + "</td>" +
        "<td>" + (x.v ? num(x.steps) : "—") + "</td>" +
        "<td>" + (x.v ? num(x.red_steps) : "—") + "</td>" +
        "<td>" + (x.v ? one(x.drawn_mi) + " / " + one(x.permit_mi) : "—") + "</td>" +
        "<td>" + (x.v ? num(x.calls) : "—") + "</td>" +
        "<td>" + (x.v ? num(x.mb_req) + (num(x.mb_pieces) ? " (" + num(x.mb_used) + " of " + num(x.mb_pieces) + " pieces used)" : "") : "—") + "</td>" +
        "<td>" + seconds(num(r.duration_ms)) + "</td>" +
        "<td>" + (r.is_paid ? "Paid" : "Free") + (x.locked ? ", locked" : "") + "</td>" +
        '<td class="diag-left">' + pdfCell(r) + "</td>" +
        "<td>" + esc(r.app_version) + "</td><td>" + esc(r.device_model) + "</td><td>" + esc(r.network) + "</td></tr>";
    }).join("");
    return table("Every upload", imports.length > 300 ? "Showing the newest 300 of " + imports.length + "." : "Newest first.",
      ["When", "Phone", "Result", "Steps", "Red steps", "Drawn / permit miles", "Turn calls", "Mapbox requests", "Time", "User", "PDF", "App", "Phone model", "Network"], body);
  }

  function phonesHtml(imports, list) {
    var by = {};
    var touch = function (r) {
      if (!r.install_id) return null;
      if (!by[r.install_id]) by[r.install_id] = { id: r.install_id, full: 0, red: 0, plain: 0, fail: 0, go: 0, edits: 0, sharing: null, last: "", version: "", model: "", paid: false };
      var p = by[r.install_id];
      if (String(r.created_at) > p.last) { p.last = String(r.created_at); p.version = r.app_version; p.model = r.device_model; p.paid = !!r.is_paid; }
      return p;
    };
    imports.forEach(function (r) {
      var p = touch(r);
      if (!p) return;
      p[result(r)] += 1;
      if (extra(r).shared != null && (p.sharingAt == null || String(r.created_at) > p.sharingAt)) { p.sharing = extra(r).shared; p.sharingAt = String(r.created_at); }
    });
    list.forEach(function (r) {
      if (r.kind !== "ok_beta") return;
      var p = touch(r);
      if (p && isGo(r)) p.go += 1;
      if (p && r.step === "route_edited") p.edits += 1;
    });
    var phones = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.last < b.last ? 1 : -1; });
    if (!phones.length) return "";
    var body = phones.map(function (p) {
      var uploads = p.full + p.red + p.plain + p.fail;
      return "<tr><td>" + phoneButton(p.id) + "</td><td>" + uploads + "</td><td>" + p.full + "</td>" +
        '<td class="' + (p.red ? "diag-bad" : "") + '">' + p.red + "</td>" +
        '<td class="' + (p.fail ? "diag-bad" : "") + '">' + p.fail + "</td>" +
        "<td>" + p.go + "</td>" +
        '<td class="' + (p.edits ? "diag-bad" : "") + '">' + p.edits + "</td>" +
        "<td>" + (p.sharing === true ? "On" : (p.sharing === false ? "Off" : "—")) + "</td>" +
        "<td>" + (p.paid ? "Paid" : "Free") + "</td>" +
        "<td>" + esc(when(p.last)) + "</td><td>" + esc(p.version) + "</td><td>" + esc(p.model) + "</td></tr>";
    }).join("");
    return table("Phones using " + stateName(), "Click a phone to open its full profile and message that user.",
      ["Phone", "Uploads", "Built full", "With red", "Did not build", "Pressed Go", "Route edits", "Sends PDFs", "User", "Last seen", "App", "Phone model"], body);
  }

  function repeatsHtml(imports) {
    var by = {};
    imports.forEach(function (r) {
      var id = extra(r).file_id;
      if (!id) return;
      if (!by[id]) by[id] = [];
      by[id].push(r);
    });
    var keys = Object.keys(by).filter(function (k) { return by[k].length > 1; });
    if (!keys.length) return "";
    var label = { full: "full", red: "red", plain: "built", fail: "failed" };
    var body = keys.map(function (k) {
      var list = by[k];
      return "<tr><td>" + esc(k) + "</td><td>" + list.length + "</td><td>" + countInstalls(list) + "</td>" +
        '<td class="diag-left">' + list.map(function (r) { return label[result(r)]; }).join(", ") + "</td>" +
        "<td>" + esc(when(list[0].created_at)) + "</td></tr>";
    }).join("");
    return table("Same permit uploaded more than once", "A driver uploading the same file again often means the first result looked wrong.",
      ["File ID", "Uploads", "Phones", "Results, newest first", "Last upload"], body);
  }

  function daysHtml(imports) {
    var by = {};
    imports.forEach(function (r) {
      var k = dayKey(r.created_at);
      if (!by[k]) by[k] = { full: 0, red: 0, plain: 0, fail: 0, req: 0, times: [], list: [] };
      by[k][result(r)] += 1;
      by[k].req += num(extra(r).mb_req);
      by[k].list.push(r);
      if (r.outcome === "ok" && num(r.duration_ms) > 0) by[k].times.push(num(r.duration_ms));
    });
    var keys = Object.keys(by).sort().reverse();
    if (!keys.length) return "";
    var body = keys.map(function (k) {
      var b = by[k];
      var known = b.full + b.red + b.fail;
      return "<tr><td>" + esc(k) + "</td><td>" + b.list.length + "</td><td>" + countInstalls(b.list) + "</td><td>" + b.full + "</td>" +
        '<td class="' + (b.red ? "diag-bad" : "") + '">' + b.red + "</td>" +
        '<td class="' + (b.fail ? "diag-bad" : "") + '">' + b.fail + "</td>" +
        "<td>" + pct(b.full, known) + "</td><td>" + b.req + "</td><td>" + seconds(median(b.times)) + "</td></tr>";
    }).join("");
    return table("By day", "", ["Day", "Uploads", "Phones", "Built full", "With red", "Did not build", "Full rate", "Mapbox requests", "Typical build time"], body);
  }

  function versionsHtml(imports) {
    var by = {};
    imports.forEach(function (r) {
      var k = (r.app_version || "?") + " · " + (r.platform === "android" ? "Android" : "iPhone");
      if (!by[k]) by[k] = { full: 0, red: 0, plain: 0, fail: 0, list: [] };
      by[k][result(r)] += 1;
      by[k].list.push(r);
    });
    var keys = Object.keys(by).sort().reverse();
    if (!keys.length) return "";
    var body = keys.map(function (k) {
      var b = by[k];
      var known = b.full + b.red + b.fail;
      return "<tr><td>" + esc(k) + "</td><td>" + b.list.length + "</td><td>" + countInstalls(b.list) + "</td><td>" + b.full + "</td><td>" + b.red + "</td><td>" + b.fail + "</td><td>" + b.plain + "</td><td>" + pct(b.full, known) + "</td></tr>";
    }).join("");
    return table("By app version", "", ["Version", "Uploads", "Phones", "Built full", "With red", "Did not build", "No detail", "Full rate"], body);
  }

  function pdfsHtml(mail, imports) {
    if (pdfError) return '<section class="diag-section"><h3>Permit PDFs received</h3><p class="diag-note">' + esc(pdfError) + "</p></section>";
    if (!mail.length) return '<section class="diag-section"><h3>Permit PDFs received</h3><p class="diag-note">None yet. They arrive in Messages as "' + PDF_TAG[stateCode] + '" when a driver ticks the box.</p></section>';
    var label = { full: "Built full", red: "Built with red", plain: "Built", fail: "Did not build" };
    var body = mail.slice(0, 300).map(function (m) {
      var p = m.payload || {};
      var files = p.files || [];
      var match = null;
      imports.forEach(function (r) {
        if (!match && p.file_id && extra(r).file_id === p.file_id && r.install_id === p.install_id) match = r;
      });
      var kind = match ? result(match) : "";
      return "<tr><td>" + esc(when(m.created_at)) + "</td><td>" + (p.install_id ? phoneButton(p.install_id) : "—") + "</td>" +
        '<td class="diag-left">' + esc((files[0] && files[0].name) || "PDF") + "</td>" +
        '<td class="' + (kind === "red" || kind === "fail" ? "diag-bad" : "") + '">' + (kind ? label[kind] + (kind === "red" ? " (steps " + esc(extra(match).red_list || "") + ")" : "") : "No result reported") + "</td>" +
        "<td>" + esc(p.file_id || "—") + "</td><td>" + (m.status === "unread" ? "Unread" : "Opened") + "</td></tr>";
    }).join("");
    return table("Permit PDFs received", "Open them in Messages (tag: " + PDF_TAG[stateCode] + "). The result column pairs each PDF with what the app built from it.",
      ["Received", "Phone", "File", "What the app built", "File ID", "In Messages"], body);
  }

  function render() {
    if (!root) return;
    if (!el("content")) root.innerHTML = shell();
    var filters = el("filters"), note = el("note"), content = el("content");
    if (filters) filters.innerHTML = filtersHtml();
    if (loading && !rows.length) {
      if (note) note.textContent = "Loading " + stateName() + "…";
      if (content) content.innerHTML = "";
      bind();
      return;
    }
    if (error) {
      if (note) note.textContent = error;
      if (content) content.innerHTML = "";
      bind();
      return;
    }
    var list = visible();
    var imports = list.filter(function (r) { return r.kind === "import"; });
    var mail = visiblePdfs();
    if (note) {
      var parts = [];
      if (!rows.length) parts.push("No " + stateName() + " uploads reported yet. Phones report once they have the app version with " + stateName() + ".");
      parts.push("Step numbers and counts only: road names are not sent. Reports are kept about four months; this page reads the last 30 days.");
      if (truncated) parts.push("The report list was cut at the newest 30,000 rows, so older days may be incomplete.");
      if (loadedAt) parts.push("Loaded " + loadedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + ".");
      note.textContent = parts.join(" ");
    }
    if (content) {
      content.innerHTML = tilesHtml(imports, list, mail) + funnelHtml(list, imports) +
        redHtml(imports) + editsHtml(list) + gapHtml(imports) + failHtml(imports) + whyHtml(imports) +
        phonesHtml(imports, list) + repeatsHtml(imports) + pdfsHtml(mail, imports) +
        daysHtml(imports) + versionsHtml(imports) + allHtml(imports);
    }
    bind();
  }

  function bind() {
    if (!root) return;
    root.querySelectorAll("[data-state]").forEach(function (btn) {
      btn.onclick = function () { stateCode = btn.getAttribute("data-state") || "ok"; fInstall = ""; pickState(); render(); };
    });
    root.querySelectorAll("[data-range]").forEach(function (btn) {
      btn.onclick = function () { rangeDays = Number(btn.getAttribute("data-range")) || 30; render(); };
    });
    root.querySelectorAll("[data-clear-install]").forEach(function (btn) {
      btn.onclick = function () { fInstall = ""; render(); };
    });
    root.querySelectorAll("[data-install]").forEach(function (btn) {
      btn.onclick = function (event) {
        event.stopPropagation();
        var id = btn.getAttribute("data-install") || "";
        if (window.STLInstallProfile && window.STLInstallProfile.open) { window.STLInstallProfile.open(id); return; }
        fInstall = id;
        render();
      };
    });
  }

  function loadPdfs() {
    if (!db) { pdfError = "Sign in to see the permit PDFs received."; return Promise.resolve(); }
    return db.from("studio_inbox").select("id, created_at, status, payload, source").in("source", ["okpdf_upload", "lapdf_upload"])
      .order("created_at", { ascending: false }).limit(1000).then(function (res) {
        if (res.error) { allPdfs = []; pickState(); pdfError = "Could not load the permit PDFs received."; return; }
        allPdfs = res.data || [];
        pickState();
        pdfError = "";
      }).catch(function () { allPdfs = []; pickState(); pdfError = "Could not load the permit PDFs received."; });
  }

  function load() {
    if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) {
      error = "Sign in, then open Studio again so this page can load.";
      loading = false;
      render();
      return;
    }
    loading = true;
    error = "";
    render();
    var reports = window.STLLocalApi.get("/api/permitpath-diagnostics?days=" + FETCH_DAYS).then(function (res) {
      if (!res.ok) {
        allRows = []; pickState();
        error = (res.data && res.data.error) || "Could not load the reports.";
        return;
      }
      allRows = ((res.data && res.data.rows) || []).filter(function (r) {
        return (r.state === "ok" || r.state === "la") && (r.kind === "import" || r.kind === "ok_beta");
      }).sort(function (a, b) { return String(a.created_at) < String(b.created_at) ? 1 : -1; });
      pickState();
      truncated = !!(res.data && res.data.truncated);
      error = "";
    }).catch(function (err) {
      allRows = []; pickState();
      error = (err && err.message) || "Could not load the reports.";
    });
    Promise.all([reports, loadPdfs()]).then(function () {
      loading = false;
      loadedAt = new Date();
      render();
    });
  }

  window.STLOklahoma = {
    mount: function (host, client) {
      root = host;
      db = client || db;
      root.innerHTML = shell();
      load();
    },
    shown: function () { load(); },
    unmount: function () { root = null; }
  };
})();
