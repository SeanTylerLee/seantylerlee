(function () {
  "use strict";

  var TYPES = [
    { id: "contact", title: "Contact" },
    { id: "release_notify", title: "Notify me" },
    { id: "quote", title: "Quote" },
    { id: "permit_sample", title: "Permit sample" },
    { id: "okpdf_upload", title: "OKPDF Upload" },
    { id: "lapdf_upload", title: "LAPDF Upload" },
    { id: "mopdf_upload", title: "MOPDF Upload" },
    { id: "arpdf_upload", title: "ARPDF Upload" },
    { id: "tnpdf_upload", title: "TNPDF Upload" },
    { id: "permit_fail", title: "Failed Permit" },
    { id: "haulpath_report", title: "Haul Path report" },
    { id: "fleet_replace", title: "Code replacement" },
    { id: "fleet_reset", title: "Fleet password reset" },
    { id: "fleet_expiry", title: "Fleet expiry" }
  ];

  var root = null;
  var db = null;
  var items = [];
  var selectedId = null;
  var search = "";
  var loading = false;
  var searchBound = false;
  var filter = "inbox";
  var listScroll = 0;

  var FILTERS = [
    { id: "inbox", title: "Inbox", test: function (row) { return row.status !== "archived"; } },
    { id: "unread", title: "Unread", test: function (row) { return row.status === "unread"; } },
    { id: "quotes", title: "Quotes", test: function (row) { return row.source === "quote" && row.status !== "archived"; } },
    { id: "notify", title: "Notify me", test: function (row) { return row.source === "release_notify" && row.status !== "archived"; } },
    { id: "fleet", title: "Fleet", test: function (row) { return /^fleet_/.test(row.source || "") && row.status !== "archived"; } },
    { id: "archived", title: "Archived", test: function (row) { return row.status === "archived"; } }
  ];

  function filterTest() {
    var f = FILTERS.filter(function (x) { return x.id === filter; })[0] || FILTERS[0];
    return f.test;
  }

  function dayGroup(iso) {
    var t = new Date(iso || "");
    if (isNaN(t.getTime())) return "Earlier";
    var start = new Date();
    start.setHours(0, 0, 0, 0);
    var day = new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime();
    var diff = Math.round((start.getTime() - day) / 86400000);
    if (diff <= 0) return "Today";
    if (diff === 1) return "Yesterday";
    if (diff < 7) return "This week";
    if (diff < 31) return "This month";
    return "Earlier";
  }

  function el(name) { return root ? root.querySelector('[data-el="' + name + '"]') : null; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function trim(s) { return String(s == null ? "" : s).trim(); }
  function showMsg(msg, ok) {
    var box = el("banner");
    if (!box) return;
    box.textContent = msg || "";
    box.classList.toggle("is-on", !!msg);
    box.classList.toggle("is-ok", !!ok);
    box.classList.toggle("is-bad", !!msg && !ok);
  }
  function hideSave() {
    var btn = document.getElementById("global-save");
    if (!btn) return;
    btn.classList.add("hidden");
    btn.disabled = true;
  }
  function publishUnread() {
    var n = items.filter(function (row) { return row.status === "unread"; }).length;
    if (window.STLApp && typeof window.STLApp.setInboxUnread === "function") {
      window.STLApp.setInboxUnread(n);
    }
  }
  function selected() {
    return items.filter(function (row) { return row.id === selectedId; })[0] || null;
  }
  function typeTitle(source) {
    var found = TYPES.filter(function (t) { return t.id === source; })[0];
    return found ? found.title : "Message";
  }
  function siteTitle(site) {
    var s = String(site || "").toLowerCase();
    if (s.indexOf("pilotcar") !== -1) return "Pilot Car 4 Hire";
    if (s.indexOf("permitpath") !== -1) return "Permit Path";
    if (s.indexOf("haulpath") !== -1) return "Haul Path";
    if (s.indexOf("seantylerlee") !== -1 || s.indexOf("stlapps") !== -1) return "STL Apps";
    return trim(site) || "Website";
  }
  function replySubject(row) {
    if (row && row.source === "quote") {
      var draft = billingDraft(row);
      var num = draft && draft.number;
      return num ? "STL Apps quote " + num : "STL Apps quote";
    }
    if (row && row.source === "release_notify") {
      return siteTitle(row.site) + " — your signup";
    }
    if (row && row.source === "permit_sample") {
      return siteTitle(row.site) + " — your permit sample";
    }
    if (row && row.source === "fleet_replace") {
      return "Permit Path code replacement";
    }
    if (row && row.source === "fleet_reset") {
      return "Permit Path fleet password reset";
    }
    if (row && row.source === "fleet_expiry") {
      return "Permit Path fleet codes expire soon";
    }
    return siteTitle(row && row.site) + " — your message";
  }
  function replyBody(row) {
    var lines = ["", "", "----- Original message -----"];
    var from = trim(row && row.name) || "—";
    if (trim(row && row.email)) from += " <" + trim(row.email) + ">";
    lines.push("From: " + from);
    if (row && row.source === "quote") {
      var info = quoteContact(row);
      var p = quotePayload(row);
      if (info.phone) lines.push("Phone: " + info.phone);
      lines.push("Best contact: " + (info.method === "phone" ? "Phone" : "Email"));
      if (trim(p.company)) lines.push("Company: " + trim(p.company));
    }
    lines.push("Via: " + typeTitle(row && row.source) + " · " + siteTitle(row && row.site));
    lines.push("Date: " + stamp(row && row.created_at));
    if (row && row.source === "quote") {
      var draft = billingDraft(row);
      var payload = quotePayload(row);
      if (draft && draft.number) lines.push("Quote: " + draft.number);
      if (draft && (draft.total != null || payload.total != null)) {
        lines.push("Total: " + money(draft.total != null ? draft.total : payload.total));
      }
      if (draft && trim(draft.projectName)) lines.push("Project: " + trim(draft.projectName));
    }
    var attached = filesOf(row);
    if (attached.length) {
      lines.push("Files: " + attached.map(function (file) { return trim(file.name) || "file"; }).join(", "));
    }
    lines.push("");
    var msg = trim(row && row.message);
    if (msg.length > 1800) msg = msg.slice(0, 1800) + "…";
    if (msg) lines.push(msg);
    return lines.join("\n");
  }
  function replyMailto(row) {
    return "mailto:" + encodeURIComponent(trim(row.email)) +
      "?subject=" + encodeURIComponent(replySubject(row)) +
      "&body=" + encodeURIComponent(replyBody(row));
  }
  function money(n) {
    var x = Number(n);
    if (!isFinite(x)) x = 0;
    return x.toLocaleString("en-US", { style: "currency", currency: "USD" });
  }
  function asObject(v) {
    if (!v) return {};
    if (typeof v === "object") return v;
    if (typeof v === "string") {
      try {
        var parsed = JSON.parse(v);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch (e) {}
    }
    return {};
  }
  function quotePayload(row) {
    return asObject(row && row.payload);
  }
  function filesOf(row) {
    var files = asObject(row && row.payload).files;
    return Array.isArray(files) ? files.filter(function (file) { return file && trim(file.path); }) : [];
  }
  function fileSize(n) {
    var x = Number(n);
    if (!isFinite(x) || x < 0) return "";
    if (x < 1024) return x + " B";
    if (x < 1024 * 1024) return (x / 1024).toFixed(x < 10 * 1024 ? 1 : 0) + " KB";
    return (x / (1024 * 1024)).toFixed(x < 10 * 1024 * 1024 ? 1 : 0) + " MB";
  }
  function billingDraft(row) {
    var p = quotePayload(row);
    if (p.billing && typeof p.billing === "object") return p.billing;
    if (Array.isArray(p.items)) return p;
    return null;
  }
  function when(iso) {
    if (!iso) return "";
    var t = new Date(iso).getTime();
    if (isNaN(t)) return "";
    var s = (Date.now() - t) / 1000;
    if (s < 60) return "just now";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    if (s < 86400 * 7) return Math.floor(s / 86400) + "d ago";
    return new Date(iso).toLocaleDateString();
  }
  function stamp(iso) {
    if (!iso) return "";
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleString();
  }

  function snippet(text) {
    return trim(text).replace(/\s+/g, " ").slice(0, 88);
  }
  function initials(name, email) {
    var s = trim(name) || trim(email);
    if (!s) return "•";
    var parts = s.replace(/@.*$/, "").split(/[\s._-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return s.slice(0, 2).toUpperCase();
  }
  function siteTone(site) {
    var s = String(site || "").toLowerCase();
    if (s.indexOf("pilotcar") !== -1) return "pc";
    if (s.indexOf("permitpath") !== -1) return "pp";
    if (s.indexOf("seantylerlee") !== -1 || s.indexOf("stlapps") !== -1) return "sa";
    return "xx";
  }
  function visible() {
    var test = filterTest();
    var list = items.filter(function (row) { return test(row); });
    var q = trim(search).toLowerCase();
    if (q) {
      list = list.filter(function (row) {
        var draft = billingDraft(row);
        var fileNames = filesOf(row).map(function (file) { return file.name; }).join(" ");
        return [row.name, row.email, row.message, row.site, typeTitle(row.source), siteTitle(row.site), draft && draft.number, draft && draft.projectName, fileNames]
          .some(function (v) { return String(v || "").toLowerCase().indexOf(q) !== -1; });
      });
    }
    list.sort(function (a, b) {
      return String(b.created_at || "") < String(a.created_at || "") ? -1 : 1;
    });
    return list;
  }

  function shell() {
    return (
      '<div class="ops-workspace inbox-shell inbox-msgs" data-el="shell">' +
        '<div class="inbox-head">' +
          '<div class="inbox-head-title"><h1>Messages</h1><p>Website messages and quotes. Reply from your own email.</p></div>' +
          '<div class="inbox-head-tools">' +
            '<input data-el="search" type="search" placeholder="Search messages" />' +
            '<button class="btn btn-ghost" type="button" data-el="mark-all">Mark all read</button>' +
          "</div>" +
        "</div>" +
        '<div class="inbox-filters" data-el="filters"></div>' +
        '<p class="status ops-banner" data-el="banner"></p>' +
        '<div class="inbox-split">' +
          '<div class="inbox-list" data-el="list"></div>' +
          '<div class="inbox-read" data-el="read"></div>' +
        "</div>" +
        '<div class="inbox-picker hidden" data-el="picker"></div>' +
      "</div>"
    );
  }

  function renderFilters() {
    var box = el("filters");
    if (box) {
      box.innerHTML = FILTERS.map(function (f) {
        var n = items.filter(function (row) { return f.test(row); }).length;
        var hot = f.id === "unread" && n > 0;
        return '<button type="button" class="inbox-filter' + (f.id === filter ? " is-on" : "") + (hot ? " is-hot" : "") + '" data-filter="' + f.id + '">' +
          esc(f.title) + (n ? '<span class="n">' + n + "</span>" : "") + "</button>";
      }).join("");
      box.querySelectorAll("[data-filter]").forEach(function (btn) {
        btn.onclick = function () {
          filter = btn.getAttribute("data-filter");
          if (selectedId && !visible().some(function (row) { return row.id === selectedId; })) selectedId = null;
          render();
        };
      });
    }
    var markAll = el("mark-all");
    if (markAll) {
      var unread = items.filter(function (row) { return row.status === "unread"; }).length;
      markAll.disabled = !unread;
      markAll.onclick = markAllRead;
    }
  }

  function markAllRead() {
    var ids = items.filter(function (row) { return row.status === "unread"; }).map(function (row) { return row.id; });
    if (!ids.length) return;
    showMsg("Marking " + ids.length + " read…", true);
    db.from("studio_inbox").update({ status: "read" }).in("id", ids).then(function (res) {
      if (res.error) return showMsg(res.error.message, false);
      items.forEach(function (row) { if (ids.indexOf(row.id) !== -1) row.status = "read"; });
      publishUnread();
      showMsg("All caught up.", true);
      setTimeout(function () { showMsg(""); }, 1200);
      render();
    });
  }

  function renderList() {
    renderFilters();
    var box = el("list");
    if (!box) return;
    var list = visible();
    if (!list.length) {
      var emptyText = !items.length
        ? "No messages yet. Contact forms, quotes, notify-me signups, and permit samples land here."
        : (trim(search) ? "No matches." : (filter === "unread" ? "All caught up. No unread messages." : "Nothing here."));
      box.innerHTML = '<p class="inbox-empty">' + esc(emptyText) + "</p>";
      return;
    }
    var lastGroup = "";
    box.innerHTML = list.map(function (item) {
      var group = dayGroup(item.created_at);
      var header = group !== lastGroup ? '<div class="inbox-group">' + esc(group) + "</div>" : "";
      lastGroup = group;
      return header + rowHtml(item);
    }).join("");
    bindRows(box);
  }

  function rowHtml(item) {
      var draft = billingDraft(item);
      var label = trim(item.name) || trim(item.email) || (draft && draft.number) || "Message";
      var extra = item.source === "quote"
        ? money((draft && draft.total != null) ? draft.total : quotePayload(item).total)
        : (item.source === "permit_sample" || item.source === "okpdf_upload" || item.source === "lapdf_upload" || item.source === "mopdf_upload" || item.source === "arpdf_upload" || item.source === "tnpdf_upload" || item.source === "permit_fail"
          ? (filesOf(item).length === 1 ? "1 file" : filesOf(item).length + " files")
          : "");
      var snip = snippet(item.message);
      return (
        '<button type="button" class="inbox-row' +
          (item.id === selectedId ? " is-on" : "") +
          (item.status === "unread" ? " is-unread" : "") +
          (item.status === "archived" ? " is-archived" : "") +
          '" data-id="' + item.id + '">' +
          '<span class="inbox-dot" aria-hidden="true"></span>' +
          '<span class="inbox-avatar is-' + siteTone(item.site) + '">' + esc(initials(item.name, item.email)) + "</span>" +
          '<span class="inbox-row-body">' +
            '<span class="inbox-row-top"><strong>' + esc(label) + "</strong><time>" + esc(when(item.created_at)) + "</time></span>" +
            '<span class="inbox-row-meta">' +
              '<span class="inbox-tag is-' + esc(item.source) + '">' + esc(typeTitle(item.source)) + "</span>" +
              (item.status === "archived" ? '<span class="inbox-tag is-archived">Archived</span>' : "") +
              (item.replied ? '<span class="inbox-tag is-replied">Replied</span>' : "") +
              "<span>" + esc(siteTitle(item.site)) + (extra ? " · " + extra : "") + "</span>" +
            "</span>" +
            (snip ? '<span class="inbox-row-snip">' + esc(snip) + "</span>" : "") +
          "</span>" +
        "</button>"
      );
  }

  function bindRows(box) {
    box.querySelectorAll("[data-id]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-id");
        if (id === selectedId) return;
        listScroll = box.scrollTop;
        selectedId = id;
        var row = selected();
        render();
        if (row && row.status === "unread") setStatus(row, "read");
      };
    });
  }

  function renderRead() {
    var box = el("read");
    if (!box) return;
    var row = selected();
    var shellEl = el("shell");
    if (shellEl) shellEl.classList.toggle("is-reading", !!row);
    if (!row) {
      box.innerHTML = '<div class="inbox-placeholder"><strong>Select a message</strong><p>Replies open in your own email with the original note quoted.</p></div>';
      return;
    }
    var info = row.source === "quote" ? quoteContact(row) : { phone: "", method: "email" };
    var bits = [];
    if (trim(row.email)) bits.push('<a href="mailto:' + esc(row.email) + '">' + esc(row.email) + "</a>");
    if (info.phone) bits.push('<a href="tel:' + esc(info.phone.replace(/[^\d+]/g, "")) + '">' + esc(info.phone) + "</a>");
    if (row.source === "quote") bits.push("Prefers " + (info.method === "phone" ? "phone" : "email"));
    box.innerHTML =
      '<article class="inbox-letter">' +
        '<button type="button" class="inbox-back" data-el="back">‹ Messages</button>' +
        '<header class="inbox-letter-head">' +
          '<span class="inbox-avatar lg is-' + siteTone(row.site) + '">' + esc(initials(row.name, row.email)) + "</span>" +
          "<div>" +
            "<h2>" + esc(trim(row.name) || trim(row.email) || "Message") + "</h2>" +
            (bits.length ? '<p class="inbox-letter-contact">' + bits.join(" · ") + "</p>" : "") +
            '<p class="inbox-letter-meta">' + esc(typeTitle(row.source)) + " · " + esc(siteTitle(row.site)) + " · " + esc(stamp(row.created_at)) + "</p>" +
            '<label class="inbox-replied"><input type="checkbox" data-el="replied" ' + (row.replied ? "checked " : "") + "/> Replied</label>" +
          "</div>" +
          '<span class="inbox-tag is-' + esc(row.source) + '">' + esc(typeTitle(row.source)) + "</span>" +
        "</header>" +
        quoteDetailHtml(row) +
        filesHtml(row) +
        (trim(row.message) ? '<div class="inbox-letter-body">' + esc(row.message) + "</div>" : "") +
        '<footer class="inbox-letter-foot">' +
          '<div class="inbox-letter-primary">' + contactActionHtml(row) +
            (row.source === "quote"
              ? (row.billing_id
                ? '<button class="btn btn-ghost" type="button" data-el="open-billing">Open in Billing</button>'
                : '<button class="btn btn-ghost" type="button" data-el="send-billing">Send to Billing</button>')
              : "") +
          "</div>" +
          '<div class="inbox-letter-more">' +
            (row.status === "unread"
              ? '<button class="btn btn-ghost" type="button" data-el="read">Mark read</button>'
              : '<button class="btn btn-ghost" type="button" data-el="unread">Mark unread</button>') +
            (row.status === "archived"
              ? '<button class="btn btn-ghost" type="button" data-el="unarchive">Move to inbox</button>'
              : '<button class="btn btn-ghost" type="button" data-el="archive">Archive</button>') +
            '<button class="btn btn-ghost" type="button" data-el="delete">Delete</button>' +
          "</div>" +
        "</footer>" +
      "</article>";
    bindRead();
  }

  function render() {
    renderList();
    renderRead();
    hideSave();
  }

  function quoteContact(row) {
    var p = quotePayload(row);
    var draft = billingDraft(row) || {};
    return {
      phone: trim(draft.clientPhone || p.phone || ""),
      method: (p.contactMethod || draft.contactMethod) === "phone" ? "phone" : "email"
    };
  }

  function isFleetReplace(row) {
    if (!row) return false;
    if (row.source === "fleet_replace") return true;
    return asObject(row.payload).kind === "fleet_replace";
  }

  function openFleetMessage(row) {
    var payload = asObject(row && row.payload);
    if (window.STLApp && window.STLApp.navigate) window.STLApp.navigate("permitPathAdmin");
    if (window.STLPermitPathAdmin && window.STLPermitPathAdmin.openFleet) {
      window.STLPermitPathAdmin.openFleet(String(payload.fleet_id || ""), String(payload.seat_id || ""));
    }
  }

  function contactActionHtml(row) {
    if (isFleetReplace(row)) {
      var reply = trim(row.email)
        ? '<a class="btn btn-ghost" data-el="reply" href="' + esc(replyMailto(row)) + '">Reply</a>'
        : "";
      return '<button class="btn btn-primary" type="button" data-el="open-fleet">Open in Fleet Management</button>' + reply;
    }
    var info = row && row.source === "quote" ? quoteContact(row) : { phone: "", method: "email" };
    var html = "";
    var emailLink = trim(row.email)
      ? '<a class="btn btn-primary" data-el="reply" href="' + esc(replyMailto(row)) + '">Reply</a>'
      : "";
    var addList = trim(row.email)
      ? '<button class="btn btn-ghost" type="button" data-el="add-to-list">Add to list</button>'
      : "";
    var callLink = info.phone
      ? '<a class="btn btn-ghost" href="tel:' + esc(info.phone.replace(/[^\d+]/g, "")) + '">Call</a>'
      : "";
    var ticketBtn = linkedTicketId(row)
      ? '<button class="btn btn-ghost" type="button" data-el="open-ticket">Open ticket</button>'
      : '<button class="btn btn-ghost" type="button" data-el="make-ticket">Turn into ticket</button>';
    if (info.method === "phone") html += callLink + emailLink + addList + ticketBtn;
    else html += emailLink + addList + ticketBtn + callLink;
    // Sent from inside the Permit Path app: open that phone's profile (history, diagnostics, messages).
    var installId = String(asObject(row && row.payload).install_id || "");
    if (installId.length >= 8) {
      html += '<button class="btn btn-ghost" type="button" data-el="open-phone" data-install="' + esc(installId) + '">Open phone profile</button>';
    }
    return html;
  }

  function linkedTicketId(row) {
    if (!row) return "";
    if (row.support_ticket_id) return String(row.support_ticket_id);
    var payload = asObject(row.payload);
    return String(payload.supportTicketId || payload.support_ticket_id || "");
  }

  function appIdForSite(apps, site) {
    var blobSite = String(site || "").toLowerCase();
    function matches(app, needles) {
      var blob = [app.name, app.bundle_identifier, app.google_package_name].join(" ").toLowerCase();
      return needles.some(function (needle) { return blob.indexOf(needle) !== -1; });
    }
    if (blobSite.indexOf("permitpath") !== -1) {
      var permit = (apps || []).filter(function (app) { return matches(app, ["permit path", "permitpath"]); })[0];
      return permit ? permit.id : null;
    }
    if (blobSite.indexOf("pilotcar") !== -1) {
      var pilot = (apps || []).filter(function (app) { return matches(app, ["pilot car", "pilotcar"]); })[0];
      return pilot ? pilot.id : null;
    }
    return null;
  }

  function openTicket(ticketId) {
    if (window.STLSupport && window.STLSupport.focusTicket) window.STLSupport.focusTicket(ticketId);
    if (window.STLApp && window.STLApp.navigate) window.STLApp.navigate("support");
  }

  function turnIntoTicket(row) {
    if (!row || !db) return;
    var existing = linkedTicketId(row);
    if (existing) {
      openTicket(existing);
      return;
    }
    var who = trim(row.name) || trim(row.email) || "Website";
    if (!window.confirm("Create a support ticket from " + who + "?")) return;
    showMsg("Creating ticket…", true);
    Promise.all([
      db.from("support_tickets").select("ticket_number"),
      db.from("managed_apps").select("id,name,bundle_identifier,google_package_name")
    ]).then(function (pair) {
      if (pair[0].error) return showMsg(pair[0].error.message, false);
      var max = 0;
      (pair[0].data || []).forEach(function (ticket) {
        var n = parseInt(ticket.ticket_number, 10);
        if (!isNaN(n)) max = Math.max(max, n);
      });
      var number = String(max + 1).padStart(3, "0");
      var info = row.source === "quote" ? quoteContact(row) : { phone: "", method: "email" };
      var details = trim(row.message);
      var fromLine = "From Messages · " + typeTitle(row.source) + " · " + siteTitle(row.site);
      details = details ? (details + "\n\n" + fromLine) : fromLine;
      return db.from("support_tickets").insert({
        ticket_number: number,
        title: (typeTitle(row.source) + " from " + who).slice(0, 180),
        details: details,
        customer_name: trim(row.name),
        customer_email: trim(row.email),
        customer_phone: info.phone || "",
        platform: "Unknown",
        source: "website",
        category: row.source === "quote" ? "billing" : "other",
        priority: "normal",
        status: "open",
        app_id: appIdForSite(pair[1].data, row.site),
        internal_notes: "Inbox message " + row.id
      }).select("id").single().then(function (res) {
        if (res.error) return showMsg(res.error.message, false);
        var ticketId = res.data.id;
        var payload = asObject(row.payload);
        payload.supportTicketId = ticketId;
        return db.from("studio_inbox").update({
          support_ticket_id: ticketId,
          payload: payload
        }).eq("id", row.id).then(function (up) {
          if (up.error && /support_ticket_id|schema cache/i.test(up.error.message || "")) {
            return db.from("studio_inbox").update({ payload: payload }).eq("id", row.id);
          }
          return up;
        }).then(function (up) {
          if (up && up.error) return showMsg(up.error.message, false);
          row.support_ticket_id = ticketId;
          row.payload = payload;
          showMsg("Ticket #" + number + " created.", true);
          render();
          openTicket(ticketId);
        });
      });
    }).catch(function (err) {
      showMsg((err && err.message) || "Could not create the ticket.", false);
    });
  }

  function filesHtml(row) {
    var files = filesOf(row);
    if (!files.length) return "";
    return (
      '<section class="inbox-files">' +
        '<div class="inbox-files-top">' +
          "<strong>" + (files.length === 1 ? "1 file" : files.length + " files") + "</strong>" +
          (files.length > 1 ? '<button class="btn btn-ghost" type="button" data-el="save-all">Save all</button>' : "") +
        "</div>" +
        files.map(function (file, index) {
          var size = fileSize(file.size);
          return (
            '<div class="inbox-file">' +
              '<div class="inbox-file-name"><b>' + esc(trim(file.name) || "File") + "</b>" +
                (size ? "<span>" + esc(size) + "</span>" : "") +
              "</div>" +
              '<div class="inbox-file-actions">' +
                '<button class="btn btn-ghost" type="button" data-open-file="' + index + '">Open</button>' +
                '<button class="btn btn-primary" type="button" data-save-file="' + index + '">Save</button>' +
              "</div>" +
            "</div>"
          );
        }).join("") +
      "</section>"
    );
  }

  function quoteDetailHtml(row) {
    if (!row || row.source !== "quote") return "";
    var p = quotePayload(row);
    var draft = billingDraft(row);
    if (!draft) return "";
    var items = Array.isArray(draft.items) ? draft.items : [];
    var html =
      '<section class="inbox-quote">' +
        '<div class="inbox-quote-top">' +
          "<strong>" + esc(draft.number || "Website quote") + "</strong>" +
          "<span>" + money(draft.total != null ? draft.total : p.total) + "</span>" +
        "</div>" +
        '<p>' +
          (p.intent === "interested" ? "Interested · " : "") +
          (row.billing_id ? "In Billing · " : "") +
          "Deposit " + money(p.deposit != null ? p.deposit : (Number(draft.total || 0) * Number(draft.depositPercent || 0) / 100)) +
          " · Valid until " + esc(draft.validUntil || draft.dueDate || "—") +
        "</p>" +
        (trim(draft.projectName) ? "<p>" + esc(draft.projectName) + "</p>" : "");
    if (items.length) {
      html += "<ul>";
      items.forEach(function (item) {
        html += "<li><span>" + esc(item.desc || "Item") + "</span><b>" + money(item.rate) + "</b></li>";
      });
      html += "</ul>";
    }
    html += "</section>";
    return html;
  }

  function openInBilling(id) {
    if (!id) return;
    if (window.STLBilling && typeof window.STLBilling.openDoc === "function") {
      window.STLBilling.openDoc(id);
    }
    if (window.STLApp && typeof window.STLApp.navigate === "function") {
      window.STLApp.navigate("billing");
    }
  }

  function sendToBilling(row) {
    if (!row) return;
    if (row.billing_id) {
      openInBilling(row.billing_id);
      return;
    }
    var draft = billingDraft(row);
    if (!draft) {
      showMsg("This quote has no billing details.", false);
      return;
    }
    var items = (Array.isArray(draft.items) ? draft.items : []).map(function (item) {
      return {
        desc: trim(item.desc || item.label || ""),
        qty: Number(item.qty) || 1,
        rate: Number(item.rate != null ? item.rate : item.amount) || 0
      };
    });
    if (!items.length) items = [{ desc: "Website quote", qty: 1, rate: Number(quotePayload(row).total) || 0 }];
    var total = Number(draft.total != null ? draft.total : quotePayload(row).total);
    if (!isFinite(total)) {
      total = items.reduce(function (sum, item) { return sum + item.qty * item.rate; }, 0);
    }
    var payload = {
      kind: "quote",
      number: draft.number || "",
      documentDate: draft.documentDate || draft.quoteDate || "",
      dueDate: draft.validUntil || draft.dueDate || "",
      terms: "14",
      poNumber: "",
      projectName: draft.projectName || "",
      linkedClientID: "",
      fromName: draft.fromName || "STL Apps LLC",
      fromContact: draft.fromContact || "Sean Tyler Lee",
      fromEmail: draft.fromEmail || "",
      fromPhone: draft.fromPhone || "",
      fromWebsite: draft.fromWebsite || "seantylerlee.com",
      fromTaxId: draft.fromTaxId || "",
      fromAddress: draft.fromAddress || "",
      clientName: draft.clientName || row.name || "",
      clientEmail: draft.clientEmail || row.email || "",
      clientPhone: draft.clientPhone || quotePayload(row).phone || "",
      clientAddress: draft.clientAddress || "",
      contactMethod: quotePayload(row).contactMethod || draft.contactMethod || "email",
      items: items,
      discountType: draft.discountType || "none",
      discountValue: Number(draft.discountValue) || 0,
      taxPercent: Number(draft.taxPercent) || 0,
      amountPaid: 0,
      paidDate: "",
      paymentNotes: draft.paymentNotes || "",
      notes: draft.notes || "",
      validDays: String(draft.validDays || "14"),
      validUntil: draft.validUntil || draft.dueDate || "",
      depositPercent: Number(draft.depositPercent) || 50,
      hourlyRate: Number(draft.hourlyRate) || 30
    };
    var contactLine = "Best contact: " + (payload.contactMethod === "phone" ? "phone" : "email") +
      (payload.clientPhone ? " · " + payload.clientPhone : "") + ".";
    payload.notes = contactLine + (payload.notes ? "\n\n" + payload.notes : "");
    showMsg("Sending to Billing…", true);
    function insertQuote(attempt) {
      var number = payload.number || ("QTE-WEB-" + Date.now());
      if (attempt) number = number + "-" + attempt;
      payload.number = number;
      return db.from("billing_documents").insert({
        kind: "quote",
        number: number,
        client_name: payload.clientName,
        client_email: payload.clientEmail,
        project_name: payload.projectName,
        status: "estimate",
        amount: total,
        issued_on: payload.documentDate || null,
        due_on: payload.validUntil || null,
        notes: payload.notes,
        payload: payload
      }).select("*").single().then(function (res) {
        if (res.error && attempt < 5 && /duplicate|unique|billing_documents_user_kind_number/i.test(res.error.message || "")) {
          return insertQuote(attempt + 1);
        }
        if (res.error) return showMsg(res.error.message, false);
        db.from("studio_inbox").update({ billing_id: res.data.id, status: "archived" }).eq("id", row.id).then(function (up) {
          if (up.error) return showMsg(up.error.message, false);
          row.billing_id = res.data.id;
          row.status = "archived";
          publishUnread();
          showMsg("Moved to Billing.", true);
          openInBilling(res.data.id);
        });
      });
    }
    insertQuote(0);
  }

  function bindSearch() {
    var searchEl = el("search");
    if (!searchEl || searchBound) return;
    searchBound = true;
    searchEl.addEventListener("input", function () {
      search = searchEl.value;
      if (selectedId && !visible().some(function (row) { return row.id === selectedId; })) selectedId = null;
      renderList();
    });
  }

  function closePicker() {
    var picker = el("picker");
    if (picker) {
      picker.classList.add("hidden");
      picker.innerHTML = "";
    }
  }

  function addToList(row) {
    var email = trim(row && row.email).toLowerCase();
    if (!email) {
      showMsg("This message has no email.", false);
      return;
    }
    var picker = el("picker");
    if (!picker) {
      showMsg("Could not open lists.", false);
      return;
    }
    picker.classList.remove("hidden");
    picker.innerHTML = '<div class="inbox-picker-card"><p>Loading lists…</p></div>';
    picker.onclick = function (e) {
      if (e.target === picker) closePicker();
    };
    db.from("email_lists").select("id,name").order("name").then(function (res) {
      if (res.error) {
        picker.innerHTML = '<div class="inbox-picker-card"><p>' + esc(res.error.message) + '</p><button class="btn btn-ghost" type="button" data-el="picker-close">Close</button></div>';
        bindPicker();
        return;
      }
      var lists = res.data || [];
      if (!lists.length) {
        picker.innerHTML =
          '<div class="inbox-picker-card">' +
            "<h3>Add to list</h3>" +
            "<p>No lists yet. Make one under Email Lists first.</p>" +
            '<button class="btn btn-ghost" type="button" data-el="picker-close">Close</button>' +
          "</div>";
        bindPicker();
        return;
      }
      picker.innerHTML =
        '<div class="inbox-picker-card">' +
          "<h3>Add to list</h3>" +
          "<p>" + esc(email) + "</p>" +
          '<div class="inbox-picker-lists">' +
            lists.map(function (list) {
              return '<button type="button" class="inbox-picker-item" data-list="' + list.id + '">' + esc(list.name || "Untitled list") + "</button>";
            }).join("") +
          "</div>" +
          '<button class="btn btn-ghost" type="button" data-el="picker-close">Cancel</button>' +
        "</div>";
      bindPicker(row, email);
    });
  }

  function bindPicker(row, email) {
    var close = el("picker-close");
    if (close) close.onclick = closePicker;
    var picker = el("picker");
    if (!picker) return;
    picker.querySelectorAll("[data-list]").forEach(function (btn) {
      btn.onclick = function () {
        var listId = btn.getAttribute("data-list");
        showMsg("Adding to list…", true);
        db.from("email_contacts").select("id,email").eq("list_id", listId).then(function (found) {
          if (found.error) return showMsg(found.error.message, false);
          var exists = (found.data || []).some(function (c) {
            return String(c.email || "").trim().toLowerCase() === email;
          });
          if (exists) {
            showMsg("Already on that list.", true);
            closePicker();
            return;
          }
          db.from("email_contacts").insert({
            list_id: listId,
            email: email,
            name: trim(row && row.name) || "",
            cells: [email],
            sort_order: (found.data || []).length
          }).select("id").single().then(function (ins) {
            if (ins.error) return showMsg(ins.error.message, false);
            showMsg("Added " + email + " to the list.", true);
            closePicker();
          });
        });
      };
    });
  }

  function saveBlob(blob, fileName) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = fileName || "permit";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  function downloadFile(file) {
    if (!file || !file.path) return Promise.reject(new Error("Missing file."));
    return db.storage.from("inbox-uploads").download(file.path).then(function (res) {
      if (res.error) throw res.error;
      saveBlob(res.data, trim(file.name) || "permit");
    });
  }

  function openFile(file) {
    if (!file || !file.path) return;
    if (!window.STLFileFloat) {
      showMsg("File viewer missing. Refresh the page.", false);
      return;
    }
    showMsg("Opening…", true);
    db.storage.from("inbox-uploads").createSignedUrl(file.path, 600).then(function (res) {
      if (res.error) return showMsg(res.error.message, false);
      showMsg("");
      window.STLFileFloat.open({
        title: trim(file.name) || "Permit",
        fileName: trim(file.name) || file.path,
        url: res.data.signedUrl
      });
    });
  }

  function saveAll(row) {
    var files = filesOf(row);
    if (!files.length) return;
    showMsg("Saving files…", true);
    var chain = Promise.resolve();
    files.forEach(function (file, index) {
      chain = chain.then(function () {
        return downloadFile(file).then(function () {
          return new Promise(function (resolve) { setTimeout(resolve, index === files.length - 1 ? 0 : 250); });
        });
      });
    });
    chain.then(function () {
      showMsg("Saved to your computer.", true);
      setTimeout(function () { showMsg(""); }, 900);
    }).catch(function (err) {
      showMsg((err && err.message) || "Could not save the files.", false);
    });
  }

  function removeUploads(row) {
    var paths = filesOf(row).map(function (file) { return file.path; }).filter(Boolean);
    if (!paths.length) return Promise.resolve();
    return db.storage.from("inbox-uploads").remove(paths).then(function (res) {
      if (res.error) throw res.error;
    });
  }

  function bindRead() {
    var back = el("back");
    if (back) back.onclick = function () {
      selectedId = null;
      render();
      var list = el("list");
      if (list) list.scrollTop = listScroll;
    };
    var addListBtn = el("add-to-list");
    if (addListBtn) addListBtn.onclick = function () { addToList(selected()); };
    var makeTicket = el("make-ticket");
    if (makeTicket) makeTicket.onclick = function () { turnIntoTicket(selected()); };
    var openTicketBtn = el("open-ticket");
    if (openTicketBtn) openTicketBtn.onclick = function () {
      var row = selected();
      var ticketId = linkedTicketId(row);
      if (ticketId) openTicket(ticketId);
    };
    var sendBilling = el("send-billing");
    if (sendBilling) sendBilling.onclick = function () { sendToBilling(selected()); };
    var openBilling = el("open-billing");
    if (openBilling) openBilling.onclick = function () {
      var row = selected();
      if (row && row.billing_id) openInBilling(row.billing_id);
    };
    var openPhone = el("open-phone");
    if (openPhone) {
      openPhone.onclick = function () {
        var id = openPhone.getAttribute("data-install") || "";
        if (id && window.STLInstallProfile && window.STLInstallProfile.open) window.STLInstallProfile.open(id);
      };
    }
    var openFleet = el("open-fleet");
    if (openFleet) openFleet.onclick = function () { openFleetMessage(selected()); };
    var saveAllBtn = el("save-all");
    if (saveAllBtn) saveAllBtn.onclick = function () { saveAll(selected()); };
    var readPane = el("read");
    if (readPane) {
      readPane.querySelectorAll("[data-save-file]").forEach(function (btn) {
        btn.onclick = function (event) {
          event.stopPropagation();
          var file = filesOf(selected())[Number(btn.getAttribute("data-save-file"))];
          if (!file) return;
          showMsg("Saving…", true);
          downloadFile(file).then(function () {
            showMsg("Saved to your computer.", true);
            setTimeout(function () { showMsg(""); }, 900);
          }).catch(function (err) {
            showMsg((err && err.message) || "Could not save the file.", false);
          });
        };
      });
      readPane.querySelectorAll("[data-open-file]").forEach(function (btn) {
        btn.onclick = function (event) {
          event.stopPropagation();
          openFile(filesOf(selected())[Number(btn.getAttribute("data-open-file"))]);
        };
      });
    }
    var repliedBox = el("replied");
    if (repliedBox) {
      repliedBox.onchange = function () {
        setReplied(selected(), !!repliedBox.checked);
      };
    }
    var readBtn = root ? root.querySelector(".inbox-letter-foot [data-el='read']") : null;
    if (readBtn) readBtn.onclick = function () { setStatus(selected(), "read"); };
    var unreadBtn = el("unread");
    if (unreadBtn) unreadBtn.onclick = function () { setStatus(selected(), "unread"); };
    var archiveBtn = el("archive");
    if (archiveBtn) archiveBtn.onclick = function () { setStatus(selected(), "archived"); };
    var unarchiveBtn = el("unarchive");
    if (unarchiveBtn) unarchiveBtn.onclick = function () { setStatus(selected(), "read"); };
    var del = el("delete");
    if (del) {
      del.onclick = function () {
        var row = selected();
        if (!row || !window.confirm("Delete this message?")) return;
        showMsg("Deleting…", true);
        removeUploads(row).catch(function () { return null; }).then(function () {
          return db.from("studio_inbox").delete().eq("id", row.id);
        }).then(function (res) {
          if (res && res.error) return showMsg(res.error.message, false);
          items = items.filter(function (item) { return item.id !== row.id; });
          selectedId = null;
          publishUnread();
          showMsg("Deleted", true);
          setTimeout(function () { showMsg(""); }, 900);
          render();
        });
      };
    }
  }

  function setReplied(row, on) {
    if (!row) return;
    db.from("studio_inbox").update({ replied: on }).eq("id", row.id).then(function (res) {
      if (res.error) {
        showMsg(/does not exist|schema cache|column/i.test(res.error.message || "")
          ? "Run sql/059_inbox_replied.sql in Supabase, then refresh."
          : res.error.message, false);
        render();
        return;
      }
      row.replied = on;
      render();
    });
  }

  function setStatus(row, status) {
    if (!row || row.status === status) {
      render();
      return;
    }
    db.from("studio_inbox").update({ status: status }).eq("id", row.id).then(function (res) {
      if (res.error) return showMsg(res.error.message, false);
      row.status = status;
      if (status === "archived" && filter !== "archived") selectedId = null;
      if (status !== "archived" && filter === "archived") selectedId = null;
      publishUnread();
      render();
    });
  }

  function load() {
    if (!db) return;
    loading = true;
    showMsg("Loading inbox…", true);
    db.from("studio_inbox").select("*").order("created_at", { ascending: false }).then(function (res) {
      loading = false;
      if (res.error) {
        showMsg(/does not exist|schema cache/i.test(res.error.message || "") ? "Run sql/028_studio_inbox.sql in Supabase." : res.error.message, false);
        items = [];
      } else {
        items = (res.data || []).map(function (row) {
          var kind = asObject(row.payload).kind;
          if (kind === "fleet_replace") row.source = "fleet_replace";
          if (kind === "fleet_reset") row.source = "fleet_reset";
          if (kind === "fleet_expiry") row.source = "fleet_expiry";
          return row;
        });
        showMsg("");
      }
      if (selectedId && !items.some(function (row) { return row.id === selectedId; })) selectedId = null;
      publishUnread();
      render();
    });
  }

  window.STLInbox = {
    mount: function (panel, client) {
      db = client;
      root = panel;
      selectedId = null;
      search = "";
      filter = "inbox";
      items = [];
      searchBound = false;
      panel.classList.add("ops-wide");
      panel.innerHTML = shell();
      bindSearch();
      hideSave();
      load();
    },
    unmount: function (panel) {
      hideSave();
      searchBound = false;
      if (panel) panel.classList.remove("ops-wide");
      root = null;
    },
    shown: function () {
      if (db && root && !loading) load();
    }
  };
})();
