// Permit Path Admin → one phone's profile.
// Everything tied to one install id, in one place: activity counts, permit imports by state,
// problems the phone reported, trips, terms accepted, announcements cleared, company code,
// and private notices sent to that phone alone. Opened from any install id in Permit Path Admin:
//   window.STLInstallProfile.open(installId)
(function () {
  "use strict";

  var overlay = null;
  var installId = "";
  var data = null;
  var loading = false;
  var error = "";
  var sending = false;
  var sendError = "";
  var sentNote = "";
  var draftSubject = "";
  var draftMessage = "";
  // Studio's own database (for the private note kept with each phone). Set by Permit Path Admin.
  var studioDb = null;
  var note = "";
  var noteSaved = "";

  var STATES = [
    ["tx", "Texas"], ["wy", "Wyoming"], ["nd", "North Dakota"], ["co", "Colorado"],
    ["va", "Virginia"], ["ga", "Georgia"], ["ky", "Kentucky"],
    ["nm", "New Mexico"], ["in", "Indiana"], ["oh", "Ohio"], ["ms", "Mississippi"], ["wv", "West Virginia"],
    ["ok", "Oklahoma (beta)"],
    ["la", "Louisiana (beta)"]
  ];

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
    mapbox_usage: "Mapbox requests"
  };

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function num(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function when(value) {
    var date = new Date(value || "");
    if (isNaN(date.getTime())) return "";
    return date.toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function shortId(value) {
    var text = String(value || "");
    return text.length > 8 ? text.slice(0, 8) : text;
  }

  function extra(row) {
    return row && row.extra && typeof row.extra === "object" ? row.extra : {};
  }

  function api() {
    return window.STLLocalApi && window.STLLocalApi.available && window.STLLocalApi.available() ? window.STLLocalApi : null;
  }

  function stat(label, value) {
    return '<div class="ip-stat"><span>' + esc(label) + "</span><strong>" + esc(value) + "</strong></div>";
  }

  function headerHtml() {
    var install = data && data.install;
    var latest = data && data.diagnostics && data.diagnostics[0];
    var chips = [];
    var platform = (install && install.platform) || (latest && latest.platform) || "";
    if (platform) chips.push(platform === "android" ? "Android" : "iPhone");
    var version = (install && install.app_version) || (latest && latest.app_version) || "";
    if (version) chips.push("App " + version);
    if (latest && latest.os_version) chips.push((platform === "android" ? "Android " : "iOS ") + latest.os_version);
    if (latest && latest.device_model) chips.push(latest.device_model);
    if (install) chips.push(install.is_subscribed ? "Paid" : "Free");
    if (data && data.fleet && data.fleet.company_name) chips.push("Company: " + data.fleet.company_name);
    var email = install && install.user_email ? install.user_email : "";
    var html = '<div class="ip-head">' +
      "<div>" +
        '<p class="ip-kicker">Phone</p>' +
        "<h2>" + esc(shortId(installId)) + "</h2>" +
        '<p class="ip-id">' + esc(installId) + ' <button type="button" class="ip-link" data-ip="copy-id">Copy</button></p>' +
        (email
          ? '<p class="ip-id">Signed in as ' + esc(email) + ' <button type="button" class="ip-link" data-ip="copy-email">Copy</button></p>'
          : '<p class="ip-id">' + (install && install.is_signed_in ? "Signed in" : "Not signed in (guest)") + "</p>") +
        '<div class="ip-chips">' + chips.map(function (c) { return "<span>" + esc(c) + "</span>"; }).join("") + "</div>" +
      "</div>" +
      '<button type="button" class="btn btn-ghost" data-ip="close">Close</button>' +
      "</div>";
    return html;
  }

  function activityHtml() {
    var r = data && data.install;
    if (!r) {
      return '<section class="ip-section"><h3>Activity</h3><p class="ip-empty">No activity row for this phone in Direct App Analytics.</p></section>';
    }
    var html = '<section class="ip-section"><h3>Activity</h3><div class="ip-stats">' +
      stat("First seen", when(r.first_seen) || "—") +
      stat("Last activity", when(r.last_seen) || "—") +
      stat("Days opened", num(r.days_opened)) +
      stat("Routes built", r.routes_estimated ? "~" + num(r.routes_built) + " (est.)" : num(r.routes_built)) +
      stat("Permits imported", num(r.imports_pdf) + num(r.imports_qr)) +
      stat("Navigations", num(r.navigations_started)) +
      stat("Arrivals", num(r.arrivals)) +
      stat("Miles driven", Math.round(num(r.miles_driven)).toLocaleString()) +
      stat("Off-route trips", num(r.off_route_trips)) +
      stat("Routes shared", num(r.routes_shared)) +
      stat("Paywall shown", num(r.paywall_shown)) +
      stat("Subscribe tapped", num(r.subscribe_tapped)) +
      "</div>";
    var rows = "";
    STATES.forEach(function (s) {
      var pdf = num(r["import_pdf_" + s[0]]);
      var qr = num(r["import_qr_" + s[0]]);
      var fail = num(r["import_fail_" + s[0]]);
      if (!pdf && !qr && !fail) return;
      rows += "<tr><td>" + esc(s[1]) + "</td><td>" + pdf + "</td><td>" + qr + '</td><td class="' + (fail ? "ip-bad" : "") + '">' + fail + "</td></tr>";
    });
    if (rows) {
      html += '<table class="ip-table"><thead><tr><th>Imports by state</th><th>PDF</th><th>QR</th><th>Failed</th></tr></thead><tbody>' + rows + "</tbody></table>";
    }
    return html + "</section>";
  }

  function noticesHtml() {
    var notices = (data && data.notices) || [];
    var replies = (data && data.replies) || [];
    // One conversation, oldest first: what Studio sent and what the user answered.
    // Announcements sent to everyone since this phone was first seen: it received those too.
    var broadcasts = (data && data.broadcasts) || [];
    var clearedAt = {};
    ((data && data.clears) || []).forEach(function (c) { clearedAt[c.announcement_id] = c.cleared_at; });
    var thread = notices.map(function (n) { return { mine: true, at: n.created_at, row: n }; })
      .concat(broadcasts.map(function (b) { return { mine: true, everyone: true, at: b.created_at, row: b }; }))
      .concat(replies.map(function (r) { return { mine: false, at: r.created_at, row: r }; }))
      .sort(function (a, b) { return new Date(a.at).getTime() - new Date(b.at).getTime(); });
    var html = '<section class="ip-section"><h3>Messages with this user</h3>' +
      '<p class="ip-hint">Everything you sent this phone and everything it sent you. A message you write below goes to this phone only and opens full screen the next time they open the app. The user sees the same list in the app under Menu, Messages. Deleting a message here also removes it from that list on their phone.</p>';
    if (!thread.length) {
      html += '<p class="ip-empty">No messages with this phone yet.</p>';
    } else {
      html += '<div class="ip-thread">';
      thread.forEach(function (item) {
        if (item.everyone) {
          var b = item.row;
          html += '<div class="ip-bubble is-mine">' +
            '<div class="ip-bubble-top"><strong>You</strong><span class="ip-tag">Sent to everyone</span><span class="ip-meta">' + esc(when(b.created_at)) + "</span></div>" +
            '<div class="ip-bubble-subject">' + esc(b.subject) + "</div>" +
            '<div class="ip-message">' + esc(b.message) + "</div>" +
            '<div class="ip-bubble-foot"><span class="' + (clearedAt[b.id] ? "ip-ok" : "ip-meta") + '">' +
              esc(clearedAt[b.id] ? "Cleared " + when(clearedAt[b.id]) : "Delete it in Notifications to remove it from every phone") + "</span></div>" +
            "</div>";
        } else if (item.mine) {
          var n = item.row;
          var status = n.cleared_at
            ? "Cleared " + when(n.cleared_at)
            : n.seen_at ? "Opened " + when(n.seen_at) + ", not cleared yet" : "Not opened yet";
          html += '<div class="ip-bubble is-mine">' +
            '<div class="ip-bubble-top"><strong>You</strong><span class="ip-meta">' + esc(when(n.created_at)) + "</span></div>" +
            '<div class="ip-bubble-subject">' + esc(n.subject) + "</div>" +
            '<div class="ip-message">' + esc(n.message) + "</div>" +
            '<div class="ip-bubble-foot"><span class="' + (n.cleared_at ? "ip-ok" : "ip-meta") + '">' + esc(status) + "</span>" +
              '<button type="button" class="ip-link" data-ip-delete="' + esc(n.id) + '">Delete</button></div>' +
            "</div>";
        } else {
          var r = item.row;
          var tag = r.kind === "problem_report" ? "Problem report" : r.kind === "support" ? "Support message" : "";
          var ctx = r.context && typeof r.context === "object" ? r.context : {};
          var ctxBits = [];
          if (ctx.state) ctxBits.push(String(ctx.state).toUpperCase());
          if (ctx.source) ctxBits.push(ctx.source === "qr" ? "QR scan" : "PDF upload");
          if (ctx.reason) ctxBits.push("Reason: " + ctx.reason);
          if (ctx.app_version) ctxBits.push("App " + ctx.app_version);
          html += '<div class="ip-bubble is-theirs' + (r.read_at ? "" : " is-new") + '">' +
            '<div class="ip-bubble-top"><strong>User</strong>' +
              (tag ? '<span class="ip-tag">' + tag + "</span>" : "") +
              '<span class="ip-meta">' + esc(when(r.created_at)) + "</span>" +
              (r.read_at ? "" : '<span class="ip-new">New</span>') + "</div>" +
            '<div class="ip-message">' + esc(r.message) + "</div>" +
            (r.email ? '<div class="ip-meta">Reply-to email: ' + esc(r.email) + "</div>" : "") +
            (ctxBits.length ? '<div class="ip-meta">' + esc(ctxBits.join(" · ")) + "</div>" : "") +
            '<div class="ip-bubble-foot"><span class="ip-meta"></span>' +
              '<button type="button" class="ip-link" data-ip-delete-reply="' + esc(r.id) + '">Delete</button></div>' +
            "</div>";
        }
      });
      html += "</div>";
    }
    html += '<div class="ip-compose">' +
        '<input type="text" data-ip="subject" maxlength="140" placeholder="Subject (optional)" value="' + esc(draftSubject) + '" />' +
        '<textarea data-ip="message" rows="4" maxlength="4000" placeholder="' + (thread.length ? "Write back to this user" : "Message to this user") + '">' + esc(draftMessage) + "</textarea>" +
        '<div class="ip-compose-row">' +
          '<button type="button" class="btn btn-primary" data-ip="send"' + (sending ? " disabled" : "") + ">" + (sending ? "Sending…" : "Send to this phone only") + "</button>" +
          (sendError ? '<span class="ip-bad">' + esc(sendError) + "</span>" : "") +
          (sentNote ? '<span class="ip-ok">' + esc(sentNote) + "</span>" : "") +
        "</div>" +
      "</div>";
    return html + "</section>";
  }

  function noteHtml() {
    var html = '<section class="ip-section"><h3>My note about this phone</h3>';
    if (!studioDb) {
      return html + '<p class="ip-empty">Notes are available when this is opened from Permit Path Admin.</p></section>';
    }
    html += '<p class="ip-hint">Only you see this. It is the same note shown on this phone\'s card in Direct App Analytics.</p>' +
      '<textarea class="ip-note" data-ip="note" rows="3" maxlength="500" placeholder="For example: called 12/3 about a Kentucky permit">' + esc(note) + "</textarea>" +
      '<div class="ip-compose-row"><button type="button" class="btn" data-ip="save-note">Save note</button>' +
        (noteSaved ? '<span class="ip-ok">' + esc(noteSaved) + "</span>" : "") + "</div>";
    return html + "</section>";
  }

  function loadNote() {
    note = "";
    noteSaved = "";
    if (!studioDb || !installId) return;
    var wanted = installId;
    studioDb.from("direct_app_watch").select("note").eq("install_id", installId).limit(1).then(function (res) {
      if (wanted !== installId || res.error) return;
      note = res.data && res.data[0] ? String(res.data[0].note || "") : "";
      render();
    });
  }

  function saveNote(text) {
    if (!studioDb || !installId) return;
    var wanted = installId;
    var value = String(text || "").slice(0, 500);
    studioDb.from("direct_app_watch")
      .upsert({ install_id: installId, note: value, updated_at: new Date().toISOString() }, { onConflict: "user_id,install_id" })
      .then(function (res) {
        if (wanted !== installId) return;
        note = value;
        noteSaved = res.error ? "Could not save the note." : "Saved.";
        render();
      });
  }

  function diagnosticsHtml() {
    var rows = (data && data.diagnostics) || [];
    var html = '<section class="ip-section"><h3>What this phone reported</h3>';
    if (!rows.length) {
      return html + '<p class="ip-empty">No diagnostics from this phone. It may be on an app version from before diagnostics.</p></section>';
    }
    var problems = rows.filter(function (r) { return r.outcome === "fail"; }).length;
    html += '<p class="ip-hint">' + rows.length + " reports, " + problems + " of them problems. Newest first.</p>";
    rows.slice(0, 200).forEach(function (r) {
      var x = extra(r);
      var line = "";
      if (r.kind === "import") {
        line = String(r.state || "").toUpperCase() + " · " + (r.source === "qr" ? "QR" : "PDF") + " · " +
          (r.outcome === "ok"
            ? "worked in " + (num(r.duration_ms) / 1000).toFixed(1) + " s" + (x.locked ? " (free user locked)" : "")
            : "failed: " + (r.reason || "no reason"));
      } else if (r.kind === "mapbox_usage") {
        line = (x.day || "") + ": " + num(x.directions) + " Directions and " + num(x.matching) + " Map Matching sent, " +
          (num(x.directions_reused) + num(x.matching_reused)) + " reused";
      } else if (r.kind === "off_route") {
        line = r.reason === "left"
          ? "Left the route at mile " + num(r.miles).toFixed(1) + (num(x.total_miles) ? " of " + num(x.total_miles).toFixed(1) : "")
          : "Back on route after " + Math.round(num(x.seconds_off)) + " s";
      } else if (r.kind === "trip") {
        line = (r.reason === "arrived" ? "Arrived" : "Ended early") + " at mile " + num(r.miles).toFixed(1) +
          (num(x.total_miles) ? " of " + num(x.total_miles).toFixed(1) : "");
      } else if (r.kind === "snap") {
        line = r.outcome === "ok" ? num(x.matched) + " of " + num(x.pieces) + " permit pieces matched" : (r.reason || "failed");
      } else {
        line = r.reason || "";
      }
      html += '<div class="ip-row' + (r.outcome === "fail" ? " is-bad" : "") + '">' +
        '<div class="ip-row-top"><span class="ip-meta">' + esc(when(r.created_at)) + "</span>" +
        "<strong>" + esc(KIND_LABEL[r.kind] || r.kind) + "</strong><span>" + esc(line) + "</span></div>" +
        (r.detail ? '<div class="ip-detail">' + esc(r.detail) + "</div>" : "") +
        "</div>";
    });
    if (rows.length > 200) html += '<p class="ip-hint">Showing the newest 200 of ' + rows.length + ".</p>";
    return html + "</section>";
  }

  function recordsHtml() {
    var terms = (data && data.terms) || [];
    var clears = (data && data.clears) || [];
    var subjects = {};
    ((data && data.announcements) || []).forEach(function (a) { subjects[a.id] = a.subject; });
    var seat = data && data.seat;
    var html = '<section class="ip-section"><h3>Records</h3>';
    html += "<h4>Terms accepted</h4>";
    if (!terms.length) {
      html += '<p class="ip-empty">No terms acceptance on file for this phone.</p>';
    } else {
      terms.forEach(function (t) {
        html += '<div class="ip-row"><div class="ip-row-top"><strong>Terms ' + esc(t.terms_version || "—") + "</strong>" +
          '<span class="ip-meta">' + esc(when(t.accepted_at)) + "</span>" +
          '<span class="ip-meta">App ' + esc(t.app_version || "—") + "</span>" +
          '<span class="ip-meta">' + esc(t.account_email || "Guest") + "</span>" +
          '<span class="ip-meta">IP ' + esc(t.ip_address || "—") + "</span></div></div>";
      });
    }
    html += "<h4>Announcements cleared</h4>";
    if (!clears.length) {
      html += '<p class="ip-empty">None recorded for this phone.</p>';
    } else {
      clears.slice(0, 30).forEach(function (c) {
        html += '<div class="ip-row"><div class="ip-row-top"><strong>' + esc(subjects[c.announcement_id] || "Announcement") + "</strong>" +
          '<span class="ip-meta">Cleared ' + esc(when(c.cleared_at)) + "</span></div></div>";
      });
    }
    html += "<h4>Company code</h4>";
    if (!seat) {
      html += '<p class="ip-empty">This phone is not using a company code.</p>';
    } else {
      html += '<div class="ip-row"><div class="ip-row-top"><strong>' + esc((data.fleet && data.fleet.company_name) || "Company") + "</strong>" +
        '<span class="ip-meta">Code ' + esc(seat.code || "—") + "</span>" +
        (seat.label ? '<span class="ip-meta">' + esc(seat.label) + "</span>" : "") +
        (seat.last_seen ? '<span class="ip-meta">Last checked ' + esc(when(seat.last_seen)) + "</span>" : "") +
        "</div></div>";
    }
    return html + "</section>";
  }

  function render() {
    if (!overlay) return;
    var card = overlay.querySelector(".ip-card");
    if (!card) return;
    if (loading && !data) {
      card.innerHTML = '<div class="ip-head"><div><p class="ip-kicker">Phone</p><h2>' + esc(shortId(installId)) +
        '</h2></div><button type="button" class="btn btn-ghost" data-ip="close">Close</button></div><p class="ip-empty">Loading…</p>';
    } else if (error) {
      card.innerHTML = '<div class="ip-head"><div><p class="ip-kicker">Phone</p><h2>' + esc(shortId(installId)) +
        '</h2></div><button type="button" class="btn btn-ghost" data-ip="close">Close</button></div><p class="ip-bad">' + esc(error) + "</p>";
    } else {
      card.innerHTML = headerHtml() + noticesHtml() + noteHtml() + activityHtml() + diagnosticsHtml() + recordsHtml();
    }
    bind(card);
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () { window.prompt("Copy", text); });
    } else {
      window.prompt("Copy", text);
    }
  }

  function bind(card) {
    card.querySelectorAll('[data-ip="close"]').forEach(function (btn) { btn.onclick = close; });
    var copyId = card.querySelector('[data-ip="copy-id"]');
    if (copyId) copyId.onclick = function () { copy(installId); };
    var copyEmail = card.querySelector('[data-ip="copy-email"]');
    if (copyEmail) copyEmail.onclick = function () { copy((data && data.install && data.install.user_email) || ""); };
    var subject = card.querySelector('[data-ip="subject"]');
    var message = card.querySelector('[data-ip="message"]');
    if (subject) subject.oninput = function () { draftSubject = subject.value; };
    if (message) message.oninput = function () { draftMessage = message.value; };
    var send = card.querySelector('[data-ip="send"]');
    if (send) send.onclick = sendNotice;
    var noteBox = card.querySelector('[data-ip="note"]');
    if (noteBox) noteBox.oninput = function () { note = noteBox.value; noteSaved = ""; };
    var saveNoteBtn = card.querySelector('[data-ip="save-note"]');
    if (saveNoteBtn && noteBox) saveNoteBtn.onclick = function () { saveNote(noteBox.value); };
    card.querySelectorAll("[data-ip-delete]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-ip-delete") || "";
        if (!id) return;
        if (!window.confirm("Delete this message? If the user has not opened it yet, they will never see it.")) return;
        deleteNotice(id);
      };
    });
    card.querySelectorAll("[data-ip-delete-reply]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-ip-delete-reply") || "";
        if (!id) return;
        if (!window.confirm("Delete this message from the user? It is also removed from the message list on their phone.")) return;
        deleteReply(id);
      };
    });
  }

  function sendNotice() {
    var client = api();
    if (!client || sending) return;
    var subject = draftSubject.trim();
    var message = draftMessage.trim();
    sendError = "";
    sentNote = "";
    if (!message) {
      sendError = "Write a message.";
      render();
      return;
    }
    if (!window.confirm("Send this message to phone " + shortId(installId) + " only?\n\n" + (subject || message.slice(0, 120)))) return;
    sending = true;
    render();
    client.post("/api/permitpath-install/notice", { install_id: installId, subject: subject, message: message }).then(function (res) {
      sending = false;
      if (!res.ok) {
        sendError = (res.data && res.data.error) || "Could not send the notice.";
        render();
        return;
      }
      draftSubject = "";
      draftMessage = "";
      sentNote = "Sent. They will see it the next time they open the app.";
      load(true);
    }).catch(function (err) {
      sending = false;
      sendError = (err && err.message) || "Could not send the notice.";
      render();
    });
  }

  function deleteNotice(id) {
    var client = api();
    if (!client) return;
    client.post("/api/permitpath-install/notice/delete", { id: id }).then(function (res) {
      if (!res.ok) {
        sendError = (res.data && res.data.error) || "Could not delete the notice.";
        render();
        return;
      }
      sentNote = "";
      load(true);
    }).catch(function (err) {
      sendError = (err && err.message) || "Could not delete the notice.";
      render();
    });
  }

  function deleteReply(id) {
    var proxy = api();
    if (!proxy) return;
    proxy.post("/api/permitpath-install/reply/delete", { id: id }).then(function (res) {
      if (!res.ok) {
        sendError = (res.data && res.data.error) || "Could not delete the message.";
        render();
        return;
      }
      sentNote = "";
      load(true);
    }).catch(function (err) {
      sendError = (err && err.message) || "Could not delete the message.";
      render();
    });
  }

  function load(keep) {
    var client = api();
    if (!client) {
      error = "Sign in, then open Studio again so this phone's details can load.";
      loading = false;
      render();
      return;
    }
    var wanted = installId;
    loading = true;
    if (!keep) {
      data = null;
      error = "";
    }
    render();
    client.get("/api/permitpath-install?id=" + encodeURIComponent(installId)).then(function (res) {
      if (wanted !== installId) return;
      loading = false;
      if (!res.ok) {
        error = (res.data && res.data.error) || "Could not load this phone.";
      } else {
        data = res.data || {};
        error = "";
        if (window.STLPermitPathReplies && window.STLPermitPathReplies.refresh) window.STLPermitPathReplies.refresh();
      }
      render();
    }).catch(function (err) {
      if (wanted !== installId) return;
      loading = false;
      error = (err && err.message) || "Could not load this phone.";
      render();
    });
  }

  function close() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    data = null;
    installId = "";
    document.removeEventListener("keydown", onKey);
  }

  function onKey(event) {
    if (event.key === "Escape") close();
  }

  function open(id) {
    var wanted = String(id || "").trim();
    if (wanted.length < 8) return;
    close();
    installId = wanted;
    draftSubject = "";
    draftMessage = "";
    sendError = "";
    sentNote = "";
    overlay = document.createElement("div");
    overlay.className = "ip-overlay";
    overlay.innerHTML = '<div class="ip-card" role="dialog" aria-label="Phone profile"></div>';
    overlay.addEventListener("click", function (event) {
      if (event.target === overlay) close();
    });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey);
    load(false);
    loadNote();
  }

  window.STLInstallProfile = {
    open: open,
    close: close,
    setDb: function (client) { studioDb = client || null; }
  };
})();
