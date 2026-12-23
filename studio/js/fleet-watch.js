// Permit Path Admin → Fleet Watch.
// Everything happening on every fleet account, in one place: who signed in, permits uploaded,
// routes built, saved, linked and sent to drivers (and whether the driver opened them), codes,
// users and payments. Reads through the Studio server; nothing here can change a fleet.
(function () {
  "use strict";

  var root = null;
  var data = null;
  var loading = false;
  var error = "";
  var loadedAt = null;
  var timer = null;

  var days = 7;
  var fleetId = "";        // "" = every company
  var group = "all";
  var search = "";
  var hideTest = false;
  var auto = true;
  var shownRows = 200;
  var viewer = null;       // { title, body } while a route is open

  var REFRESH_MS = 30000;
  var LIVE_MINUTES = 15;

  var GROUPS = [
    ["all", "Everything"],
    ["routes", "Routes built"],
    ["sending", "Sent to drivers"],
    ["permits", "Permits"],
    ["money", "Money"],
    ["codes", "Codes and phones"],
    ["people", "Sign-ins and users"]
  ];

  // kind → [group, what happened]
  var KINDS = {
    account_created: ["people", "Company account created"],
    account_deleted: ["people", "Company account deleted"],
    company_renamed: ["people", "Company renamed"],
    account_turned_on: ["people", "Account turned on"],
    account_turned_off: ["people", "Account turned off"],
    owner_password_changed: ["people", "Owner password changed"],
    owner_email_changed: ["people", "Owner email changed"],
    signed_in: ["people", "Signed in"],
    dashboard_opened: ["people", "Opened the dashboard"],
    user_added: ["people", "User added"],
    user_removed: ["people", "User removed"],
    user_changed: ["people", "User changed"],
    user_password_changed: ["people", "User password changed"],
    trial_requested: ["money", "Asked for a free trial"],
    payment: ["money", "Payment"],
    paid_through_changed: ["money", "Paid-through date changed"],
    code_count_changed: ["codes", "Number of codes changed"],
    code_created: ["codes", "Code made"],
    code_deleted: ["codes", "Code deleted"],
    code_entered_on_phone: ["codes", "Code entered on a phone"],
    code_removed_from_phone: ["codes", "Code taken off a phone"],
    code_moved_to_another_phone: ["codes", "Code moved to another phone"],
    driver_named: ["codes", "Driver name set"],
    code_turned_on: ["codes", "Code turned on"],
    code_turned_off: ["codes", "Code turned off"],
    code_replaced: ["codes", "Code replaced"],
    code_paid_through_changed: ["money", "Code paid-through date changed"],
    code_replacement_requested: ["codes", "Asked for a replacement code"],
    route_builder_opened: ["routes", "Opened the route builder"],
    route_built_by_hand: ["routes", "Built a route by hand"],
    route_saved: ["routes", "Saved a route"],
    route_saved_again: ["routes", "Saved a route again"],
    saved_route_opened: ["routes", "Opened a saved route"],
    saved_route_deleted: ["routes", "Deleted a saved route"],
    permit_uploaded: ["permits", "Uploaded a permit"],
    permit_upload_failed: ["permits", "Permit upload FAILED"],
    permit_pdf_stored: ["permits", "Permit PDF stored for the driver"],
    permit_pdf_downloaded_by_phone: ["permits", "A phone downloaded the permit PDF"],
    sent_to_driver: ["sending", "Sent a route to a driver's app"],
    driver_opened_route: ["sending", "Driver opened the route"],
    sent_route_taken_back: ["sending", "Took back a sent route"],
    link_made: ["sending", "Made a route link"],
    link_email_or_text_opened: ["sending", "Opened email or text with the link"],
    link_copied: ["sending", "Copied the link"],
    route_file_shared: ["sending", "Shared the route file"],
    route_file_downloaded: ["sending", "Downloaded the route file"]
  };

  var DETAIL_LABELS = {
    name: "Route", driver: "Driver", code: "Code", note: "Note", official: "Official permit route", miles: "Miles",
    pins: "Pins", turns: "Turns", permit_pdf: "Permit PDF attached", permit_pdf_name: "Permit PDF", state: "State",
    permit: "Permit number", file: "File", error: "Error", amount: "Amount", months: "Months", codes: "Codes",
    purpose: "For", paid_through: "Paid through", receipt: "Receipt", payer_email: "Payer email", email: "Email",
    company: "Company", from: "From", to: "To", platform: "Phone type", install_id: "Phone ID",
    old_install_id: "Old phone ID", billing: "Billing", bytes: "Size", times: "Downloads so far",
    was_opened: "Driver had opened it", can_build: "Can build routes", can_buy: "Can buy", can_codes: "Can manage codes",
    active: "Active", how: "By"
  };
  var DETAIL_HIDE = { permit_pdf_id: 1, sent_id: 1, link_id: 1, route_id: 1 };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function money(n) {
    var v = Number(n) || 0;
    return "$" + v.toLocaleString("en-US", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  }

  function when(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var now = new Date();
    var time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === now.toDateString()) return "Today " + time;
    var y = new Date(now.getTime() - 86400000);
    if (d.toDateString() === y.toDateString()) return "Yesterday " + time;
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" }) + " " + time;
  }

  function day(iso) {
    if (!iso) return "";
    var d = new Date(String(iso).length === 10 ? iso + "T12:00:00" : iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function ago(iso) {
    if (!iso) return "never";
    var ms = Date.now() - new Date(iso).getTime();
    if (isNaN(ms)) return "";
    if (ms < 60000) return "just now";
    if (ms < 3600000) return Math.floor(ms / 60000) + " min ago";
    if (ms < 86400000) return Math.floor(ms / 3600000) + " hr ago";
    return Math.floor(ms / 86400000) + " days ago";
  }

  function size(bytes) {
    var n = Number(bytes) || 0;
    if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
    return Math.max(1, Math.round(n / 1024)) + " KB";
  }

  function list(name) {
    return (data && Array.isArray(data[name])) ? data[name] : [];
  }

  function fleetName(id) {
    var f = list("fleets").filter(function (x) { return x.id === id; })[0];
    return f ? f.company_name : "(deleted company)";
  }

  function visibleFleets() {
    return list("fleets").filter(function (f) { return !(hideTest && f.is_test); });
  }

  function fleetOk(id) {
    if (fleetId) return id === fleetId;
    if (!hideTest) return true;
    var f = list("fleets").filter(function (x) { return x.id === id; })[0];
    return !(f && f.is_test);
  }

  function inRange(iso) {
    if (!iso) return false;
    return Date.now() - new Date(iso).getTime() <= days * 86400000;
  }

  function detailText(kind, d) {
    d = d || {};
    var parts = [];
    Object.keys(d).forEach(function (k) {
      if (DETAIL_HIDE[k]) return;
      var v = d[k];
      if (v === null || v === undefined || v === "") return;
      if (k === "amount") v = money(v);
      else if (k === "bytes") v = size(v);
      else if (k === "paid_through") v = day(v);
      else if (k === "state") v = String(v).toUpperCase();
      else if (v === true) v = "yes";
      else if (v === false) v = "no";
      else if (typeof v === "object") v = JSON.stringify(v);
      parts.push('<span class="fw-kv"><b>' + esc(DETAIL_LABELS[k] || k) + ":</b> " + esc(v) + "</span>");
    });
    return parts.join(" ");
  }

  function activityRows() {
    var q = search.trim().toLowerCase();
    return list("activity").filter(function (a) {
      if (!fleetOk(a.fleet_id)) return false;
      if (!inRange(a.at)) return false;
      var meta = KINDS[a.kind];
      if (group !== "all" && (!meta || meta[0] !== group)) return false;
      if (q) {
        var hay = (fleetName(a.fleet_id) + " " + (a.who || "") + " " + (meta ? meta[1] : a.kind) + " " + JSON.stringify(a.detail || {})).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });
  }

  function count(kind, rows) {
    return rows.filter(function (a) { return a.kind === kind; }).length;
  }

  // ---- Sections --------------------------------------------------------------------

  function tiles() {
    var acts = list("activity").filter(function (a) { return fleetOk(a.fleet_id) && inRange(a.at); });
    var liveCut = Date.now() - LIVE_MINUTES * 60000;
    var live = {};
    acts.forEach(function (a) { if (new Date(a.at).getTime() >= liveCut) live[a.fleet_id] = 1; });
    var paid = 0;
    list("payments").forEach(function (p) { if (fleetOk(p.fleet_id) && inRange(p.paid_at)) paid += Number(p.amount) || 0; });
    var sent = list("sent").filter(function (r) { return fleetOk(r.fleet_id) && inRange(r.created_at); });
    var opened = sent.filter(function (r) { return r.opened_at; }).length;
    var failed = count("permit_upload_failed", acts);
    var cells = [
      ["Companies", fleetId ? 1 : visibleFleets().length, "fleet accounts", false],
      ["Active right now", Object.keys(live).length, "did something in the last " + LIVE_MINUTES + " min", false],
      ["Permits uploaded", count("permit_uploaded", acts), failed ? failed + " failed" : "none failed", failed > 0],
      ["Routes built by hand", count("route_built_by_hand", acts), "on the website", false],
      ["Sent to drivers", sent.length, opened + " opened by the driver", false],
      ["Links made", list("links").filter(function (r) { return fleetOk(r.fleet_id) && inRange(r.created_at); }).length, "email or text", false],
      ["Paid", money(paid), "in this time", false]
    ];
    return '<div class="diag-tiles">' + cells.map(function (c) {
      return '<div class="diag-tile' + (c[3] ? " is-bad" : "") + '"><span class="diag-tile-k">' + esc(c[0]) +
        '</span><span class="diag-tile-v">' + esc(c[1]) + '</span><span class="diag-tile-s">' + esc(c[2]) + "</span></div>";
    }).join("") + "</div>";
  }

  function liveSection() {
    var cut = Date.now() - LIVE_MINUTES * 60000;
    var latest = {};
    list("activity").forEach(function (a) {
      if (!fleetOk(a.fleet_id) || new Date(a.at).getTime() < cut) return;
      if (!latest[a.fleet_id]) latest[a.fleet_id] = { last: a, n: 0 };
      latest[a.fleet_id].n += 1;
    });
    var ids = Object.keys(latest);
    var html = '<div class="diag-section"><h3>Right now</h3>';
    if (!ids.length) return html + '<p class="diag-empty">No fleet has done anything in the last ' + LIVE_MINUTES + " minutes.</p></div>";
    html += ids.map(function (id) {
      var a = latest[id].last;
      var meta = KINDS[a.kind];
      return '<button type="button" class="diag-group fw-live" data-fleet="' + esc(id) + '"><span class="fw-dot"></span>' +
        '<span class="diag-group-main"><strong>' + esc(fleetName(id)) + "</strong><span>" + esc((a.who ? a.who + ": " : "") + (meta ? meta[1] : a.kind)) +
        "</span></span>" + '<span class="diag-group-meta">' + esc(ago(a.at)) + "<br>" + latest[id].n + " in the last " + LIVE_MINUTES + " min</span></button>";
    }).join("");
    return html + "</div>";
  }

  function companiesSection() {
    var acts = list("activity");
    var rows = visibleFleets().map(function (f) {
      var mine = function (name) { return list(name).filter(function (r) { return r.fleet_id === f.id; }); };
      var seats = mine("seats");
      var lastAct = acts.filter(function (a) { return a.fleet_id === f.id; })[0];
      var sent = mine("sent");
      var paid = 0;
      mine("payments").forEach(function (p) { paid += Number(p.amount) || 0; });
      return {
        f: f, users: mine("users").length, seats: seats.length,
        onPhones: seats.filter(function (s) { return s.install_id; }).length,
        saved: mine("saved").length, links: mine("links").length, sent: sent.length,
        opened: sent.filter(function (r) { return r.opened_at; }).length,
        permits: mine("permits").length, paid: paid, last: lastAct ? lastAct.at : ""
      };
    });
    rows.sort(function (a, b) { return String(b.last || b.f.created_at || "").localeCompare(String(a.last || a.f.created_at || "")); });
    var html = '<div class="diag-section"><h3>Companies</h3><p class="diag-hint">Click a company to see everything on that account.</p>';
    if (!rows.length) return html + '<p class="diag-empty">No fleet accounts yet.</p></div>';
    html += '<div class="diag-table-wrap"><table class="diag-table"><thead><tr><th>Company</th><th class="diag-left">Owner email</th><th>Users</th><th>Codes on phones</th>' +
      "<th>Saved routes</th><th>Links</th><th>Sent to drivers</th><th>Permit PDFs</th><th>Paid</th><th>Paid through</th><th>Last activity</th></tr></thead><tbody>";
    html += rows.map(function (r) {
      var f = r.f;
      return '<tr class="fw-click' + (fleetId === f.id ? " is-on" : "") + '" data-fleet="' + esc(f.id) + '"><td><strong>' + esc(f.company_name) + "</strong>" +
        (f.is_test ? ' <span class="fw-tag">test</span>' : "") + (f.active === false ? ' <span class="fw-tag is-bad">off</span>' : "") + "</td>" +
        '<td class="diag-left">' + esc(f.portal_email || f.contact_email || "") + "</td><td>" + r.users + "</td><td>" + r.onPhones + " of " + r.seats + "</td><td>" + r.saved +
        "</td><td>" + r.links + "</td><td>" + r.sent + (r.sent ? " (" + r.opened + " opened)" : "") + "</td><td>" + r.permits + "</td><td>" + esc(money(r.paid)) +
        "</td><td>" + esc(day(f.paid_through)) + "</td><td>" + esc(r.last ? ago(r.last) : "none recorded") + "</td></tr>";
    }).join("");
    return html + "</tbody></table></div></div>";
  }

  function table(title, hint, head, rows) {
    var html = '<div class="diag-section"><h3>' + esc(title) + " (" + rows.length + ")</h3>" + (hint ? '<p class="diag-hint">' + esc(hint) + "</p>" : "");
    if (!rows.length) return html + '<p class="diag-empty">None.</p></div>';
    html += '<div class="diag-table-wrap"><table class="diag-table fw-left"><thead><tr>' + head.map(function (h) { return "<th>" + esc(h) + "</th>"; }).join("") + "</tr></thead><tbody>";
    html += rows.map(function (r) { return "<tr>" + r.map(function (c) { return "<td>" + c + "</td>"; }).join("") + "</tr>"; }).join("");
    return html + "</tbody></table></div></div>";
  }

  function yes(v) { return v ? "Yes" : "No"; }

  function fleetDetail() {
    var f = list("fleets").filter(function (x) { return x.id === fleetId; })[0];
    if (!f) return "";
    var mine = function (name) { return list(name).filter(function (r) { return r.fleet_id === f.id; }); };
    var seats = mine("seats");
    var seatById = {};
    seats.forEach(function (s) { seatById[s.id] = s; });
    var signedIn = {};
    mine("sessions").forEach(function (s) { signedIn[s.user_id || "owner"] = 1; });

    var html = '<div class="fw-company"><div class="fw-company-head"><h2>' + esc(f.company_name) + "</h2>" +
      '<button type="button" class="btn btn-ghost" data-act="all-fleets">Back to every company</button></div>' +
      '<p class="diag-hint">' + [
        "Owner email: " + esc(f.portal_email || f.contact_email || "none"),
        "Account made " + esc(day(f.created_at)),
        "Paid through " + esc(day(f.paid_through)),
        f.active === false ? "Account is OFF" : "Account is on",
        f.is_test ? "Test company" : "",
        signedIn.owner ? "Owner is signed in" : ""
      ].filter(Boolean).join(" · ") + "</p>" +
      (f.notes ? '<p class="diag-hint">Notes: ' + esc(f.notes) + "</p>" : "") + "</div>";

    html += table("Users", "People who can sign in to this company on the website.", ["Name", "Email", "Build routes", "Buy", "Manage codes", "Active", "Signed in now", "Last sign-in", "Added"],
      mine("users").map(function (u) {
        return [esc(u.name), esc(u.email), yes(u.can_build), yes(u.can_buy), yes(u.can_codes), yes(u.active), yes(signedIn[u.id]), esc(u.last_login_at ? when(u.last_login_at) : "never"), esc(day(u.created_at))];
      }));

    html += table("Codes and drivers", "One code per phone.", ["Code", "Driver", "On a phone", "Phone type", "Phone last seen", "Billing", "Paid through", "Active"],
      seats.map(function (s) {
        return ["<code>" + esc(s.code || "") + "</code>", esc(s.label || ""), s.install_id ? "Yes" : "Not entered yet", esc(s.platform || ""),
          esc(s.install_id ? ago(s.last_seen) : ""), esc(s.billing || ""), esc(day(s.paid_through || s.trial_until)), yes(s.active !== false)];
      }));

    html += table("Routes sent to drivers' apps", "Removed 30 days after sending.", ["Route", "Driver", "Sent by", "Sent", "Opened by driver", "Note", ""],
      mine("sent").map(function (r) {
        var s = seatById[r.seat_id] || {};
        return [esc(r.name), esc((s.label || "") + (s.code ? " (" + s.code + ")" : "")), esc(r.sent_by || ""), esc(when(r.created_at)),
          r.opened_at ? esc(when(r.opened_at)) : '<span class="diag-bad">Not yet</span>', esc(r.note || ""),
          '<button type="button" class="btn btn-ghost fw-mini" data-route="sent" data-id="' + esc(r.id) + '">See what was sent</button>'];
      }));

    html += table("Route links (email or text)", "A link works for 30 days.", ["Route", "Made by", "Made", "Expires", ""],
      mine("links").map(function (r) {
        return [esc(r.name), esc(r.created_by || ""), esc(when(r.created_at)), esc(day(r.expires_at)),
          '<button type="button" class="btn btn-ghost fw-mini" data-route="link" data-id="' + esc(r.id) + '">See the route</button>'];
      }));

    html += table("Permit PDFs stored for drivers", "Each copy is removed after 30 days.", ["Permit", "Size", "Uploaded by", "Uploaded", "Phone downloads", "Last download", ""],
      mine("permits").map(function (p) {
        return [esc(p.name), esc(size(p.bytes)), esc(p.uploaded_by || ""), esc(when(p.created_at)), String(p.downloads || 0), esc(p.last_download_at ? when(p.last_download_at) : "never"),
          '<button type="button" class="btn btn-ghost fw-mini" data-permit="' + esc(p.id) + '">Open the PDF</button>'];
      }));

    html += table("Saved routes", "The company's saved list on the website.", ["Route", "Made by", "Last saved by", "Last saved", "Details", ""],
      mine("saved").map(function (r) {
        var sum = r.summary || {};
        var bits = [];
        if (sum.official) bits.push("official permit");
        if (sum.miles) bits.push(sum.miles + " mi");
        if (sum.pins) bits.push(sum.pins + " pins");
        if (sum.from || sum.to) bits.push((sum.from || "") + " to " + (sum.to || ""));
        return [esc(r.name), esc(r.created_by || ""), esc(r.updated_by || ""), esc(when(r.updated_at)), esc(bits.join(", ")),
          '<button type="button" class="btn btn-ghost fw-mini" data-route="saved" data-id="' + esc(r.id) + '" data-fleet-of="' + esc(f.id) + '">Download</button>'];
      }));

    html += table("Payments", "", ["Paid", "Amount", "Codes", "Months", "For", "By", "Paid through", "Receipt"],
      mine("payments").map(function (p) {
        var receipt = p.receipt_url && /^https:\/\//.test(p.receipt_url)
          ? '<a href="' + esc(p.receipt_url) + '" target="_blank" rel="noopener">' + esc(p.receipt_number || "Receipt") + "</a>" : esc(p.receipt_number || "");
        return [esc(when(p.paid_at)), esc(money(p.amount)), String(p.seats || 0), String(p.months || 0), esc(p.purpose || ""), esc(p.by_name || p.payer_email || ""), esc(day(p.paid_through)), receipt];
      }));
    return html;
  }

  function activitySection() {
    var rows = activityRows();
    var html = '<div class="diag-section"><h3>' + (fleetId ? "Everything this company did" : "Everything, newest first") + " (" + rows.length + ")</h3>";
    html += '<div class="diag-filters"><div class="diag-range">' + GROUPS.map(function (g) {
      return '<button type="button" class="ops-pill' + (group === g[0] ? " is-on" : "") + '" data-group="' + g[0] + '">' + esc(g[1]) + "</button>";
    }).join("") + '</div><label class="diag-select">Search<input type="search" class="fw-search" value="' + esc(search) + '" placeholder="driver, route, code, permit"></label></div>';
    if (data && (data.missing || []).indexOf("activity") >= 0) {
      return html + '<p class="diag-empty diag-bad">The running record is not switched on yet. Paste sql/101_fleet_activity.sql into the Permit Path Supabase SQL editor. ' +
        "The tables above already show what each company has right now.</p></div>";
    }
    if (!rows.length) return html + '<p class="diag-empty">Nothing recorded in this time. The record starts from when sql/101_fleet_activity.sql was run.</p></div>';
    html += '<div class="diag-table-wrap"><table class="diag-table fw-left fw-feed"><thead><tr><th>When</th>' + (fleetId ? "" : "<th>Company</th>") + "<th>Who</th><th>What</th><th>Details</th><th></th></tr></thead><tbody>";
    html += rows.slice(0, shownRows).map(function (a) {
      var meta = KINDS[a.kind];
      var d = a.detail || {};
      var btn = "";
      if (d.permit_pdf_id) btn += '<button type="button" class="btn btn-ghost fw-mini" data-permit="' + esc(d.permit_pdf_id) + '">Permit PDF</button>';
      if (d.sent_id && a.kind === "sent_to_driver") btn += '<button type="button" class="btn btn-ghost fw-mini" data-route="sent" data-id="' + esc(d.sent_id) + '">Route</button>';
      if (d.link_id) btn += '<button type="button" class="btn btn-ghost fw-mini" data-route="link" data-id="' + esc(d.link_id) + '">Route</button>';
      return '<tr class="' + (a.kind === "permit_upload_failed" ? "fw-bad" : "") + '"><td title="' + esc(new Date(a.at).toLocaleString()) + '">' + esc(when(a.at)) + "</td>" +
        (fleetId ? "" : '<td><button type="button" class="fw-link" data-fleet="' + esc(a.fleet_id || "") + '">' + esc(fleetName(a.fleet_id)) + "</button></td>") +
        "<td>" + esc(a.who || "") + '</td><td><span class="fw-kind fw-g-' + esc(meta ? meta[0] : "other") + '">' + esc(meta ? meta[1] : a.kind) + '</span></td><td class="fw-detail">' +
        detailText(a.kind, d) + "</td><td>" + btn + "</td></tr>";
    }).join("");
    html += "</tbody></table></div>";
    if (rows.length > shownRows) html += '<button type="button" class="btn btn-ghost" data-act="more">Show more (' + (rows.length - shownRows) + " left)</button>";
    return html + "</div>";
  }

  function viewerHtml() {
    if (!viewer) return "";
    return '<div class="fw-modal" data-act="close-viewer"><div class="fw-modal-card"><div class="fw-company-head"><h2>' + esc(viewer.title) +
      '</h2><button type="button" class="btn btn-ghost" data-act="close-viewer">Close</button></div>' + viewer.body + "</div></div>";
  }

  function shell() {
    var fleets = visibleFleets();
    var html = '<div class="diag fw">';
    html += '<div class="diag-filters"><div class="diag-range">' + [[1, "Today"], [7, "7 days"], [30, "30 days"], [180, "6 months"]].map(function (r) {
      return '<button type="button" class="ops-pill' + (days === r[0] ? " is-on" : "") + '" data-days="' + r[0] + '">' + r[1] + "</button>";
    }).join("") + "</div>";
    html += '<label class="diag-select">Company<select data-el="fleet"><option value="">Every company</option>' + fleets.map(function (f) {
      return '<option value="' + esc(f.id) + '"' + (f.id === fleetId ? " selected" : "") + ">" + esc(f.company_name) + "</option>";
    }).join("") + "</select></label>";
    html += '<label class="fw-check"><input type="checkbox" data-el="hide-test"' + (hideTest ? " checked" : "") + "> Hide test companies</label>";
    html += '<label class="fw-check"><input type="checkbox" data-el="auto"' + (auto ? " checked" : "") + "> Refresh every 30 seconds</label>";
    html += '<button type="button" class="btn btn-ghost" data-act="refresh">' + (loading ? "Loading…" : "Refresh now") + "</button></div>";
    html += '<p class="diag-note">' + (error ? '<span class="diag-bad">' + esc(error) + "</span>" : (loadedAt ? "Updated " + esc(loadedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit" })) + ". Passwords are never shown here." : "Loading…")) + "</p>";
    if (data) {
      var gone = (data.missing || []).filter(function (m) { return m !== "activity"; });
      if (gone.length) html += '<p class="diag-note diag-bad">Could not read: ' + esc(gone.join(", ")) + ". Those parts show as empty.</p>";
      html += tiles();
      if (fleetId) html += fleetDetail();
      else html += liveSection() + companiesSection();
      html += activitySection();
    }
    return html + viewerHtml() + "</div>";
  }

  // ---- Opening a route or a permit PDF ---------------------------------------------

  function api() { return window.STLLocalApi; }

  function openPermit(id, btn) {
    var old = btn ? btn.textContent : "";
    if (btn) { btn.textContent = "Opening…"; btn.disabled = true; }
    api().get("/api/permitpath-fleet-watch?permit=" + encodeURIComponent(id)).then(function (res) {
      if (btn && btn.isConnected) { btn.textContent = old; btn.disabled = false; }
      if (!res.ok || !res.data || !res.data.data) throw new Error((res.data && res.data.error) || "Could not open that permit.");
      var bin = atob(res.data.data);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      var win = window.open(url, "_blank");
      if (!win) {
        var a = document.createElement("a");
        a.href = url;
        a.download = res.data.name || "Permit.pdf";
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(function () { URL.revokeObjectURL(url); }, 120000);
    }).catch(function (err) {
      if (btn && btn.isConnected) { btn.textContent = old; btn.disabled = false; }
      window.alert((err && err.message) || "Could not open that permit.");
    });
  }

  var lastRouteFile = null;

  function openRoute(kind, id, fleet, btn) {
    var old = btn ? btn.textContent : "";
    if (btn) { btn.textContent = "Opening…"; btn.disabled = true; }
    var path = "/api/permitpath-fleet-watch?route=" + encodeURIComponent(kind) + "&id=" + encodeURIComponent(id) + (fleet ? "&fleet=" + encodeURIComponent(fleet) : "");
    api().get(path).then(function (res) {
      if (btn && btn.isConnected) { btn.textContent = old; btn.disabled = false; }
      if (!res.ok || !res.data || !res.data.ok) throw new Error((res.data && res.data.error) || "Could not open that route.");
      var name = res.data.name || "Route";
      var text = res.data.route || "";
      lastRouteFile = { name: name, text: text };
      var j = null;
      try { j = JSON.parse(text); } catch (err) { j = null; }
      var body = "";
      if (j && (j.startPin || j.encodedRouteGeometry)) {
        var pin = function (p) {
          if (!p) return "";
          return esc(p.name || p.title || p.address || "") + (p.latitude != null ? " (" + Number(p.latitude).toFixed(4) + ", " + Number(p.longitude).toFixed(4) + ")" : "");
        };
        var facts = [
          ["Kind", j.isOfficialPermitRoute ? "Official permit route" : "Built by hand"],
          ["Length", j.savedDistanceMeters ? (Math.round(j.savedDistanceMeters / 160.9344) / 10) + " miles" : ""],
          ["Start", pin(j.startPin)],
          ["End", pin(j.endPin)],
          ["Stops in between", String((j.waypoints || []).length)],
          ["Permit PDF sent with it", j.permitDoc && j.permitDoc.id ? esc(j.permitDoc.name || "Yes") : "No"]
        ];
        body += '<div class="fw-facts">' + facts.filter(function (f) { return f[1] !== ""; }).map(function (f) {
          return "<div><b>" + esc(f[0]) + "</b><span>" + f[1] + "</span></div>";
        }).join("") + "</div>";
        var turns = Array.isArray(j.savedManeuvers) ? j.savedManeuvers : [];
        if (turns.length) {
          body += "<h3>Turns the driver gets (" + turns.length + ')</h3><ol class="fw-turns">' + turns.map(function (m) {
            return "<li>" + esc(String(m.directionRaw || m.instruction || "").replace(/_/g, " ")) + (m.streetName ? " · " + esc(m.streetName) : "") + "</li>";
          }).join("") + "</ol>";
        }
        if (j.permitDoc && j.permitDoc.id) body += '<button type="button" class="btn btn-ghost" data-permit="' + esc(j.permitDoc.id) + '">Open the permit PDF</button> ';
      } else {
        body += '<p class="diag-hint">This is the website\'s own saved copy of the route. Download it to look inside.</p>';
      }
      body += '<button type="button" class="btn btn-ghost" data-act="download-route">Download the route file</button>';
      viewer = { title: name, body: body };
      render();
    }).catch(function (err) {
      if (btn && btn.isConnected) { btn.textContent = old; btn.disabled = false; }
      window.alert((err && err.message) || "Could not open that route.");
    });
  }

  function downloadRoute() {
    if (!lastRouteFile) return;
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lastRouteFile.text], { type: "application/json" }));
    a.download = String(lastRouteFile.name).replace(/[^\w.-]+/g, "_") + ".json";
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }

  // ---- Wiring ----------------------------------------------------------------------

  function render() {
    if (!root) return;
    var searchBox = root.querySelector(".fw-search");
    var hadFocus = searchBox && document.activeElement === searchBox;
    var caret = hadFocus ? searchBox.selectionStart : 0;
    var top = window.scrollY;
    root.innerHTML = shell();
    if (hadFocus) {
      var box = root.querySelector(".fw-search");
      if (box) { box.focus(); try { box.setSelectionRange(caret, caret); } catch (err) {} }
    }
    window.scrollTo(0, top);
  }

  function pickFleet(id) {
    fleetId = id || "";
    shownRows = 200;
    render();
    if (root && fleetId) root.scrollIntoView({ block: "start" });
  }

  function onClick(ev) {
    var t = ev.target;
    var permit = t.closest("[data-permit]");
    if (permit) { ev.stopPropagation(); openPermit(permit.getAttribute("data-permit"), permit); return; }
    var routeBtn = t.closest("[data-route]");
    if (routeBtn) { openRoute(routeBtn.getAttribute("data-route"), routeBtn.getAttribute("data-id"), routeBtn.getAttribute("data-fleet-of") || "", routeBtn); return; }
    var act = t.closest("[data-act]");
    if (act) {
      var name = act.getAttribute("data-act");
      if (name === "close-viewer") {
        if (act.classList.contains("fw-modal") && t !== act) return;
        viewer = null; render(); return;
      }
      if (name === "refresh") { load(); return; }
      if (name === "more") { shownRows += 300; render(); return; }
      if (name === "all-fleets") { pickFleet(""); return; }
      if (name === "download-route") { downloadRoute(); return; }
    }
    var d = t.closest("[data-days]");
    if (d) {
      var want = Number(d.getAttribute("data-days")) || 7;
      var needLoad = !data || want > (data.days || 0);
      days = want;
      shownRows = 200;
      if (needLoad) load(); else render();
      return;
    }
    var g = t.closest("[data-group]");
    if (g) { group = g.getAttribute("data-group"); shownRows = 200; render(); return; }
    var f = t.closest("[data-fleet]");
    if (f && f.getAttribute("data-fleet")) { pickFleet(f.getAttribute("data-fleet")); }
  }

  function onChange(ev) {
    var el = ev.target.getAttribute && ev.target.getAttribute("data-el");
    if (el === "fleet") pickFleet(ev.target.value);
    else if (el === "hide-test") { hideTest = ev.target.checked; render(); }
    else if (el === "auto") { auto = ev.target.checked; schedule(); }
  }

  function onInput(ev) {
    if (ev.target.classList && ev.target.classList.contains("fw-search")) {
      search = ev.target.value;
      shownRows = 200;
      render();
    }
  }

  function schedule() {
    if (timer) { clearInterval(timer); timer = null; }
    if (!root || !auto) return;
    timer = setInterval(function () {
      if (!root || !root.isConnected) { schedule(); return; }
      if (document.hidden || loading || viewer) return;
      load(true);
    }, REFRESH_MS);
  }

  function load(quiet) {
    if (!api() || !api().available || !api().available()) {
      error = "Sign in, then open Studio again so Fleet Watch can load.";
      loading = false;
      render();
      return;
    }
    loading = true;
    if (!quiet) { error = ""; render(); }
    api().get("/api/permitpath-fleet-watch?days=" + Math.max(days, 7)).then(function (res) {
      loading = false;
      if (!res.ok || !res.data || !res.data.ok) {
        error = (res.data && res.data.error) || "Could not load Fleet Watch.";
        if (res.status === 404) error = "Fleet Watch is not switched on in the Studio server yet.";
      } else {
        data = res.data;
        loadedAt = new Date();
        error = "";
        if (fleetId && !list("fleets").some(function (f) { return f.id === fleetId; })) fleetId = "";
      }
      render();
    }).catch(function (err) {
      loading = false;
      error = (err && err.message) || "Could not load Fleet Watch.";
      render();
    });
  }

  window.STLFleetWatch = {
    mount: function (host) {
      root = host;
      root.addEventListener("click", onClick);
      root.addEventListener("change", onChange);
      root.addEventListener("input", onInput);
      root.innerHTML = shell();
      load();
      schedule();
    },
    shown: function () {
      load(true);
      schedule();
    },
    unmount: function () {
      if (timer) { clearInterval(timer); timer = null; }
      if (root) {
        root.removeEventListener("click", onClick);
        root.removeEventListener("change", onChange);
        root.removeEventListener("input", onInput);
      }
      root = null;
      viewer = null;
    }
  };
})();
