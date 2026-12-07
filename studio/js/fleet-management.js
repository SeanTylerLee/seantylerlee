(function () {
  "use strict";

  var root = null;
  var fleets = [];
  var seats = [];
  var payments = [];
  var loading = false;
  var error = "";
  var notice = "";
  var openId = "";
  var focusSeatId = "";
  var folds = {};
  var draft = blankDraft();
  var formOpen = false;

  function blankDraft() {
    var through = new Date();
    through.setFullYear(through.getFullYear() + 1);
    return {
      id: "",
      company_name: "",
      contact_email: "",
      code: "",
      seats: 5,
      paid_through: through.toISOString().slice(0, 10),
      active: true,
      notes: "",
      billing_address: ""
    };
  }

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

  function makeCode(name) {
    var letters = String(name || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    var slug = (letters || "FLEET").slice(0, 8);
    if (slug.length < 2) slug = "FLEET";
    var alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var tail = "";
    for (var i = 0; i < 4; i += 1) tail += alphabet[Math.floor(Math.random() * alphabet.length)];
    return "PP-" + slug + "-" + tail;
  }

  function seatsFor(id) {
    return seats.filter(function (row) { return row.fleet_id === id; });
  }

  function isTrial(seat) {
    return String(seat.billing || "paid") === "trial";
  }

  function paidSeats(id) {
    return seatsFor(id).filter(function (seat) { return !isTrial(seat) && seat.active !== false; });
  }

  function trialSeats(id) {
    return seatsFor(id).filter(function (seat) { return isTrial(seat) && seat.active !== false; });
  }

  function money(n) {
    return Number(n || 0).toLocaleString("en-US", { style: "currency", currency: "USD" });
  }

  function rateFor(paidCount) {
    return paidCount >= 21 ? 3.39 : 3.99;
  }

  function paymentsFor(id) {
    return payments.filter(function (row) { return row.fleet_id === id; });
  }

  function todayStamp() {
    var today = new Date();
    return today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  }

  function seatUntil(seat, fleet) {
    if (isTrial(seat)) return String(seat.trial_until || "").slice(0, 10);
    return String(seat.paid_through || (fleet && fleet.paid_through) || "").slice(0, 10);
  }

  function seatNote(seat) {
    var label = String(seat.label || "");
    if (/^cs_/.test(label)) return "";
    return label;
  }

  function purposeLabel(row) {
    return String(row.purpose || "") === "renewal" ? "Renewal" : "New codes";
  }

  function seatsForPayment(fleet, row) {
    var id = String(row.stripe_session_id || "");
    var linked = seatsFor(fleet.id).filter(function (seat) {
      return id && (seat.source_session === id || seat.label === id);
    });
    if (linked.length) return linked;
    var list = String(row.code_list || "");
    if (!list) return [];
    return seatsFor(fleet.id).filter(function (seat) {
      return seat.code && list.indexOf(seat.code) !== -1;
    });
  }

  function codeLines(fleet, row) {
    if (row.code_list) return String(row.code_list);
    return seatsForPayment(fleet, row).map(function (seat) {
      var until = seatUntil(seat, fleet);
      return (seat.code || "Code") + (until ? " through " + until : "");
    }).join(", ");
  }

  function expiryHeadline(fleet) {
    var groups = {};
    var expired = 0;
    var today = todayStamp();
    seatsFor(fleet.id).forEach(function (seat) {
      if (seat.active === false || isTrial(seat)) return;
      var until = seatUntil(seat, fleet);
      if (!until) return;
      if (until < today) expired += 1;
      else groups[until] = (groups[until] || 0) + 1;
    });
    var bits = Object.keys(groups).sort().map(function (day) {
      return groups[day] + " through " + day;
    });
    if (expired) bits.push(expired + " expired");
    return bits.join(" · ");
  }

  function receiptText(fleet, row) {
    var when = String(row.paid_at || "").slice(0, 10);
    var through = String(row.paid_through || "").slice(0, 10);
    var lines = [
      "Permit Path fleet receipt",
      purposeLabel(row),
      "Company: " + (fleet.company_name || ""),
      "Paid: " + money(row.amount) + " on " + when,
      (row.seats || "—") + " code(s) for " + (row.months || "—") + " month(s)",
      through ? "Latest date on this payment: " + through : "",
      row.payer_email ? "Receipt email: " + row.payer_email : "Receipt email was not stored. Fleet login: " + (fleet.portal_email || fleet.contact_email || "none"),
      codeLines(fleet, row) ? "Codes: " + codeLines(fleet, row) : "",
      row.receipt_number ? "Stripe receipt number: " + row.receipt_number : "",
      row.stripe_session_id ? "Payment id: " + row.stripe_session_id : "",
      row.receipt_url ? "Stripe receipt: " + row.receipt_url : "Stripe receipt link was not stored. Run sql/064_fleet_payment_receipts.sql, then the next payment will keep a link."
    ];
    return lines.filter(Boolean).join("\n");
  }

  function paymentBlock(fleet) {
    var rows = paymentsFor(fleet.id);
    if (!rows.length) {
      return '<p class="fleet-fold-empty">No card payment yet. A purchase or renewal on the fleet page will show up here.</p>';
    }
    return rows.map(function (row) {
      var when = String(row.paid_at || "").slice(0, 10);
      var through = String(row.paid_through || "").slice(0, 10);
      var linked = seatsForPayment(fleet, row);
      var codes = codeLines(fleet, row);
      var open = row.receipt_url
        ? '<a href="' + esc(row.receipt_url) + '" target="_blank" rel="noopener">Open Stripe receipt</a>'
        : "Stripe receipt link not stored yet";
      var who = row.payer_email
        ? "Receipt email " + esc(row.payer_email)
        : "Receipt email was not stored. Fleet login " + esc(fleet.portal_email || fleet.contact_email || "is missing");
      return (
        '<div class="fleet-company-notes">' +
          "<p><strong>" + esc(purposeLabel(row)) + "</strong> · " + money(row.amount) + " on " + esc(when) +
            " · " + esc(row.seats || "—") + " code" + (Number(row.seats) === 1 ? "" : "s") +
            " · " + esc(row.months || "—") + " month" + (Number(row.months) === 1 ? "" : "s") +
            (through ? " · latest date " + esc(through) : "") +
            (row.receipt_number ? " · #" + esc(row.receipt_number) : "") +
          "</p>" +
          "<p>" + who + " · " + open +
            (linked.length ? " · " + linked.length + " code" + (linked.length === 1 ? "" : "s") + " on this payment" : "") +
          "</p>" +
          (codes ? "<p>" + esc(codes) + "</p>" : "") +
          '<button type="button" class="btn btn-ghost" data-copy-receipt="' + esc(row.id) + '">Copy receipt</button>' +
        "</div>"
      );
    }).join("");
  }

  function paymentsFold(fleet) {
    var rows = paymentsFor(fleet.id);
    var latest = rows[0];
    var when = latest ? String(latest.paid_at || "").slice(0, 10) : "";
    var hint = rows.length
      ? rows.length + " on file" + (when ? " · latest " + money(latest.amount) + " on " + when : "")
      : "None yet";
    return (
      '<details class="fleet-fold"' + (folds["pay-" + fleet.id] ? " open" : "") + ' data-fold="pay-' + esc(fleet.id) + '">' +
        "<summary><span>Payments</span><em>" + esc(hint) + "</em></summary>" +
        '<div class="fleet-fold-body">' + paymentBlock(fleet) + "</div>" +
      "</details>"
    );
  }

  function fleetStillPaid(fleet) {
    if (!fleet || !fleet.paid_through) return false;
    var today = new Date().toISOString().slice(0, 10);
    if (String(fleet.paid_through).slice(0, 10) < today) return false;
    var paid = payments.some(function (row) { return row.fleet_id === fleet.id; });
    return paid || paidSeats(fleet.id).length > 0;
  }

  function seatAttention(fleet) {
    var today = todayStamp();
    var soonEnd = new Date();
    soonEnd.setDate(soonEnd.getDate() + 30);
    var soonStamp = soonEnd.getFullYear() + "-" + String(soonEnd.getMonth() + 1).padStart(2, "0") + "-" + String(soonEnd.getDate()).padStart(2, "0");
    var expired = 0;
    var soon = 0;
    seatsFor(fleet.id).forEach(function (seat) {
      if (seat.active === false || isTrial(seat)) return;
      var until = seatUntil(seat, fleet);
      if (!until) return;
      if (until < today) expired += 1;
      else if (until <= soonStamp) soon += 1;
    });
    var pays = paymentsFor(fleet.id);
    var last = pays[0];
    var lines = [];
    if (expired) {
      lines.push(expired + " paid code" + (expired === 1 ? " is" : "s are") + " expired. Access stops on the next online check until the company renews " + (expired === 1 ? "it" : "them") + ".");
    }
    if (soon) {
      lines.push(soon + " paid code" + (soon === 1 ? " expires" : "s expire") + " within 30 days.");
    }
    if (last && !last.payer_email) {
      lines.push("The latest payment has no receipt email stored. Fleet login is " + (fleet.portal_email || fleet.contact_email || "missing") + ".");
    }
    var waiting = seatsFor(fleet.id).filter(pendingReplacement);
    if (waiting.length) {
      lines.push(waiting.map(function (seat) {
        return "Replacement requested for " + (seat.code || "a code") + ". Use Replace code on that row.";
      }).join(" "));
    }
    return lines;
  }

  function replacedBy(code) {
    var want = String(code || "").toUpperCase();
    if (!want) return null;
    return seats.filter(function (row) {
      return String(row.replaces_code || "").toUpperCase() === want;
    })[0] || null;
  }

  function pendingReplacement(seat) {
    if (!seat || !seat.replacement_requested_at) return false;
    return !replacedBy(seat.code);
  }

  function isTest(fleet) {
    return fleet && fleet.is_test === true;
  }

  function statusOf(fleet) {
    if (isTest(fleet)) return "Test";
    if (!fleet.active) return "Off";
    var day = String(fleet.paid_through || "");
    var today = new Date().toISOString().slice(0, 10);
    if (day && day < today) return "Unpaid";
    return "Paid";
  }

  function shell() {
    return (
      '<div class="fleet-shell">' +
        '<div class="direct-stats" data-el="summary"></div>' +
        '<p class="tos-note">1–20 paid devices are $3.99 each per month. 21 or more are $3.39 each per month. Trial codes are free for one month and are not in that price.</p>' +
        '<p class="fleet-error" data-el="notice"></p>' +
        '<button type="button" class="btn btn-primary" data-el="add-toggle">Add a company</button>' +
        '<form class="fleet-form hidden" data-el="form">' +
          "<h2>Add a company</h2>" +
          '<label>Company name<input name="company_name" required placeholder="Harper Trucking"></label>' +
          '<label>Contact email<input name="contact_email" type="email" placeholder="office@harper.example"></label>' +
          '<label>Fleet login email<input name="portal_email" type="email" placeholder="office@harper.example"></label>' +
          '<label>Fleet password<input name="portal_password" type="text" autocomplete="off" placeholder="At least 8 characters. Leave blank to keep the current password."></label>' +
          '<label>Billing address<textarea name="billing_address" rows="2" placeholder="Street, city, state, ZIP"></textarea></label>' +
          '<div class="fleet-form-row">' +
            '<label>Paid seats<input name="seats" type="number" min="1" max="5000" value="5" required></label>' +
            '<label>Paid through<input name="paid_through" type="date" required></label>' +
          "</div>" +
          '<p class="tos-note">Paid seats are billed. Add trial codes from the company after it is saved. A trial lasts one month.</p>' +
          '<label>Company notes<textarea name="notes" rows="3" placeholder="Who to call, how they pay, anything you want to remember"></textarea></label>' +
          '<div class="fleet-form-actions">' +
            '<button type="submit" class="btn btn-primary">Save company</button>' +
            '<button type="button" class="btn btn-ghost" data-el="add-close">Close</button>' +
          "</div>" +
        "</form>" +
        '<div data-el="list"></div>' +
      "</div>"
    );
  }

  function fillForm() {
    var form = el("form");
    if (!form) return;
    form.company_name.value = draft.company_name || "";
    form.contact_email.value = draft.contact_email || "";
    if (form.portal_email) form.portal_email.value = draft.portal_email || "";
    if (form.portal_password) form.portal_password.value = "";
    form.seats.value = draft.seats || 5;
    form.paid_through.value = draft.paid_through || "";
    form.billing_address.value = draft.billing_address || "";
    form.notes.value = draft.notes || "";
    var title = form.querySelector("h2");
    var submit = form.querySelector('button[type="submit"]');
    if (title) title.textContent = draft.id ? "Edit company" : "Add a company";
    if (submit) submit.textContent = draft.id ? "Save changes" : "Save company";
    form.classList.toggle("hidden", !(formOpen || draft.id));
    var toggle = el("add-toggle");
    if (toggle) toggle.classList.toggle("hidden", !!(formOpen || draft.id));
  }

  function readForm() {
    var form = el("form");
    return {
      id: draft.id || "",
      company_name: form.company_name.value.trim(),
      contact_email: form.contact_email.value.trim(),
      portal_email: form.portal_email.value.trim(),
      portal_password: form.portal_password.value,
      seats: Number(form.seats.value || 1),
      paid_through: form.paid_through.value,
      notes: form.notes.value.trim(),
      billing_address: form.billing_address.value.trim(),
      active: draft.id ? draft.active !== false : true
    };
  }

  function invoiceBlock(fleet, deviceRows) {
    var all = seatsFor(fleet.id);
    var inUse = all.filter(function (seat) { return seat.install_id; }).length;
    return (
      '<section class="fleet-codes-panel">' +
        '<div class="fleet-tool-head fleet-codes-head">' +
          "<div><h4>Seat codes</h4><p>" + inUse + " in use · " + (all.length - inUse) + " not used. In-use codes are listed first.</p></div>" +
          '<button type="button" class="btn btn-ghost" data-copy-all="' + esc(fleet.id) + '">Copy all codes</button>' +
        "</div>" +
        '<div class="fleet-codes-table-wrap">' +
          '<table class="fleet-seats"><thead><tr><th>Code</th><th>Note</th><th>Status</th><th></th></tr></thead><tbody>' +
            (deviceRows || '<tr><td colspan="4">No codes yet.</td></tr>') +
          "</tbody></table>" +
        "</div>" +
      "</section>"
    );
  }

  function card(fleet) {
    var used = seatsFor(fleet.id).slice().sort(function (a, b) {
      var aOn = a.install_id ? 0 : 1;
      var bOn = b.install_id ? 0 : 1;
      if (aOn !== bOn) return aOn - bOn;
      return String(a.code || "").localeCompare(String(b.code || ""));
    });
    var open = openId === fleet.id;
    var claimed = used.filter(function (seat) { return seat.install_id; }).length;
    var rows = used.map(function (seat) {
      var phone = seat.platform === "ios" ? "iPhone or iPad" : seat.platform === "android" ? "Android" : "Phone or tablet";
      var until = isTrial(seat)
        ? String(seat.trial_until || "").slice(0, 10)
        : String(seat.paid_through || fleet.paid_through || "").slice(0, 10);
      var where = isTrial(seat) ? "Trial" : "Paid";
      if (until) where += " · through " + until;
      if (seat.install_id) where += " · " + phone;
      else where += " · not used";
      if (until) {
        var today = new Date();
        var stamp = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
        if (until < stamp) where = "Expired " + until + (seat.install_id ? " · " + phone : "");
      }
      if (seat.active === false) where = "Off" + (until ? " · was through " + until : "");
      var successor = replacedBy(seat.code);
      if (successor) where += " · replaced by " + (successor.code || "a new code");
      if (seat.replaces_code) where += " · new code replaces " + seat.replaces_code;
      var inUse = !!seat.install_id && seat.active !== false;
      var useBadge = inUse
        ? '<span class="fleet-use fleet-use-on">In use</span>'
        : '<span class="fleet-use fleet-use-off">Not used</span>';
      var replaceBtn = pendingReplacement(seat)
        ? '<button type="button" class="btn btn-primary" data-replace-seat="' + esc(seat.id) + '" data-replace-code="' + esc(seat.code || "") + '">Replace code</button>'
        : "";
      var rowClass = inUse ? "fleet-row-used" : "fleet-row-open";
      if (pendingReplacement(seat) || seat.id === focusSeatId) rowClass += " fleet-row-replace";
      return (
        '<tr class="' + rowClass + '" data-seat-row="' + esc(seat.id) + '">' +
          '<td class="fleet-code">' + useBadge + esc(seat.code || "—") + "</td>" +
          '<td class="fleet-note-cell">' +
            '<div class="fleet-note-edit">' +
              '<input type="text" maxlength="240" value="' + esc(seatNote(seat)) + '" placeholder="Add a note" data-note-input="' + esc(seat.id) + '">' +
              '<button type="button" class="btn btn-ghost" data-save-note="' + esc(seat.id) + '">Save</button>' +
            "</div>" +
          "</td>" +
          '<td><span class="fleet-seat-status">' + esc(where) + "</span>" +
            (seat.install_id
              ? '<button type="button" class="fleet-install-id" data-copy-install="' + esc(seat.install_id) + '" title="The phone this code is on. Click to copy the install ID.">' + esc(seat.install_id) + "</button>"
              : "") +
          "</td>" +
          '<td class="fleet-seat-actions">' +
            (seat.install_id
              ? '<button type="button" class="btn" data-open-profile="' + esc(seat.install_id) + '" title="Everything about the phone this code is on">Profile</button>'
              : "") +
            replaceBtn +
            '<button type="button" class="btn btn-ghost" data-copy="' + esc(seat.code || "") + '">Copy</button>' +
            '<button type="button" class="btn btn-ghost" data-seat="' + esc(seat.id) + '" data-seat-active="' + (seat.active === false ? "1" : "0") + '">' +
            (seat.active === false ? "Turn on" : "Turn off") + "</button>" +
            '<button type="button" class="btn btn-danger" data-delete-seat="' + esc(seat.id) + '" data-delete-code="' + esc(seat.code || "") + '">Delete</button>' +
          "</td>" +
        "</tr>"
      );
    }).join("");
    var batches = expiryHeadline(fleet);
    var summaryLine =
      (paidSeats(fleet.id).length ? paidSeats(fleet.id).length + " paid" : "No paid codes") +
      " · " + trialSeats(fleet.id).length + " trial · " + claimed + " in use" +
      (batches ? " · " + batches : " · paid through " + esc(fleet.paid_through));
    return (
      '<article class="fleet-card' + (open ? " is-open" : "") + '">' +
        '<button type="button" class="fleet-card-toggle" data-open="' + esc(fleet.id) + '" aria-expanded="' + (open ? "true" : "false") + '">' +
          '<div class="fleet-card-toggle-main">' +
            '<span class="fleet-card-chevron" aria-hidden="true"></span>' +
            '<div>' +
              "<h3>" + esc(fleet.company_name) + "</h3>" +
              "<p>" + esc(fleet.contact_email || "No email") + " · " + summaryLine + "</p>" +
            "</div>" +
          "</div>" +
          '<span class="fleet-status fleet-status-' + statusOf(fleet).toLowerCase() + '">' + esc(statusOf(fleet)) + "</span>" +
        "</button>" +
        '<div class="fleet-card-body">' +
          seatAttention(fleet).map(function (line) { return '<p class="fleet-error">' + esc(line) + "</p>"; }).join("") +
          (Number(fleet.trial_request_seats) > trialSeats(fleet.id).length ? '<p class="fleet-error">Free trial requested for ' + Number(fleet.trial_request_seats) + " drivers. Add the trial codes they asked for.</p>" : "") +
          '<div class="fleet-meta-line">' +
            "<span>" + (fleet.portal_email ? "Login " + esc(fleet.portal_email) : "No fleet login yet") + "</span>" +
            (fleet.portal_email ? "<span>Password " + esc(fleet.portal_password || "not saved yet") + "</span>" : "") +
          "</div>" +
          (fleet.notes ? '<p class="fleet-company-notes">' + esc(fleet.notes) + "</p>" : "") +
          invoiceBlock(fleet, rows) +
          paymentsFold(fleet) +
          '<details class="fleet-fold"' + (folds["gen-" + fleet.id] ? " open" : "") + ' data-fold="gen-' + esc(fleet.id) + '">' +
            "<summary><span>Generate codes</span></summary>" +
            '<div class="fleet-fold-body">' +
              '<p class="fleet-fold-empty">Random codes for this company. One phone per code.</p>' +
              '<div class="fleet-tool-grid">' +
                '<div class="fleet-tool-field">' +
                  "<label>Paid seats</label>" +
                  '<div class="fleet-tool-inline">' +
                    '<input type="number" min="1" max="500" value="1" data-add-count="paid-' + esc(fleet.id) + '">' +
                    '<button type="button" class="btn btn-ghost" data-add-seats="' + esc(fleet.id) + '" data-add-kind="paid">Add paid</button>' +
                  "</div>" +
                "</div>" +
                '<div class="fleet-tool-field">' +
                  "<label>Trial seats</label>" +
                  '<div class="fleet-tool-inline">' +
                    '<input type="number" min="1" max="500" value="2" data-add-count="trial-' + esc(fleet.id) + '">' +
                    '<button type="button" class="btn btn-ghost" data-add-seats="' + esc(fleet.id) + '" data-add-kind="trial">Add 1-month trial</button>' +
                  "</div>" +
                "</div>" +
              "</div>" +
            "</div>" +
          "</details>" +
          '<details class="fleet-fold"' + (folds["custom-" + fleet.id] ? " open" : "") + ' data-fold="custom-' + esc(fleet.id) + '">' +
            "<summary><span>Custom code</span></summary>" +
            '<div class="fleet-fold-body">' +
              '<p class="fleet-fold-empty">Type a code the driver enters in Company access. One phone per code.</p>' +
              '<div class="fleet-tool-grid fleet-tool-grid-custom">' +
                '<div class="fleet-tool-field">' +
                  "<label>Code</label>" +
                  '<input type="text" maxlength="40" placeholder="PP-HARPER-VIP1" data-custom-code="' + esc(fleet.id) + '">' +
                "</div>" +
                '<div class="fleet-tool-field">' +
                  "<label>Type</label>" +
                  '<select data-custom-kind="' + esc(fleet.id) + '"><option value="paid">Paid</option><option value="trial">1-month trial</option></select>' +
                "</div>" +
                '<div class="fleet-tool-field fleet-tool-field-wide">' +
                  "<label>Note</label>" +
                  '<input type="text" maxlength="240" placeholder="Dispatcher phone, truck 12" data-custom-note="' + esc(fleet.id) + '">' +
                "</div>" +
              "</div>" +
              '<div class="fleet-tool-footer">' +
                '<button type="button" class="btn btn-primary" data-add-custom="' + esc(fleet.id) + '">Add custom code</button>' +
              "</div>" +
            "</div>" +
          "</details>" +
          '<div class="fleet-form-actions fleet-card-actions">' +
            '<button type="button" class="btn btn-ghost" data-copy-link="https://permitpathnav.com/fleet-solutions.html#fleet-login">Copy login link</button>' +
            '<button type="button" class="btn btn-ghost" data-edit="' + esc(fleet.id) + '">Edit company</button>' +
            '<button type="button" class="btn btn-ghost" data-toggle="' + esc(fleet.id) + '">' + (fleet.active ? "Turn company off" : "Turn company on") + "</button>" +
            '<button type="button" class="btn btn-ghost" data-test="' + esc(fleet.id) + '" data-test-on="' + (isTest(fleet) ? "1" : "0") + '">' + (isTest(fleet) ? "Count as income" : "Test") + "</button>" +
            '<button type="button" class="btn btn-danger" data-remove="' + esc(fleet.id) + '">Delete</button>' +
          "</div>" +
        "</div>" +
      "</article>"
    );
  }

  function render() {
    if (!root) return;
    if (!root.querySelector("[data-el='form']")) root.innerHTML = shell();
    var note = el("notice");
    if (note) note.textContent = loading ? "Loading fleets…" : error || notice;
    var summary = el("summary");
    if (summary) {
      var paid = 0;
      var trial = 0;
      var monthly = 0;
      fleets.forEach(function (fleet) {
        if (isTest(fleet)) return;
        var count = paidSeats(fleet.id).length;
        paid += count;
        trial += trialSeats(fleet.id).length;
        monthly += count * rateFor(count);
      });
      summary.innerHTML =
        '<div class="direct-stat"><span>' + fleets.length + '</span><small>Companies</small></div>' +
        '<div class="direct-stat"><span>' + paid + '</span><small>Paid devices</small></div>' +
        '<div class="direct-stat"><span>' + trial + '</span><small>Trial devices</small></div>' +
        '<div class="direct-stat"><span>' + money(monthly) + '</span><small>Per month</small></div>';
    }
    fillForm();
    var list = el("list");
    if (!list) return;
    list.innerHTML = fleets.length
      ? fleets.map(card).join("")
      : '<div class="ops-empty">No companies yet. Add one above. The code is created here, not inside the app.</div>';
    bind();
  }

  function bind() {
    var opener = el("add-toggle");
    if (opener) opener.onclick = function () {
      formOpen = true;
      draft = blankDraft();
      render();
    };
    var closer = el("add-close");
    if (closer) closer.onclick = function () {
      formOpen = false;
      draft = blankDraft();
      render();
    };
    var form = el("form");
    if (form && !form.getAttribute("data-bound")) {
      form.setAttribute("data-bound", "1");
      form.addEventListener("submit", function (event) {
        event.preventDefault();
        save(readForm());
      });
      var newer = el("new-code");
    }
    if (!root) return;
    root.querySelectorAll("details.fleet-fold").forEach(function (node) {
      node.addEventListener("toggle", function () {
        var key = node.getAttribute("data-fold") || "";
        if (key) folds[key] = node.open;
      });
    });
    root.querySelectorAll("[data-open-profile]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-open-profile") || "";
        if (id && window.STLInstallProfile && window.STLInstallProfile.open) window.STLInstallProfile.open(id);
      };
    });
    root.querySelectorAll("[data-copy-install]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-copy-install") || "";
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(id);
        notice = id ? "Copied install ID" : "";
        error = "";
        render();
      };
    });
    root.querySelectorAll("[data-copy]").forEach(function (btn) {
      btn.onclick = function () {
        var code = btn.getAttribute("data-copy") || "";
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code);
        notice = code ? "Copied " + code : "";
        error = "";
        render();
      };
    });
    root.querySelectorAll("[data-add-seats]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-add-seats");
        var kind = btn.getAttribute("data-add-kind") || "paid";
        var input = root.querySelector('[data-add-count="' + kind + "-" + id + '"]');
        var fleet = fleets.filter(function (row) { return row.id === id; })[0];
        api().post("/api/permitpath-fleets", {
          action: "add-seats",
          id: id,
          company_name: fleet ? fleet.company_name : "",
          kind: kind,
          count: Number(input && input.value) || 1
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not add seats.";
            render();
            return;
          }
          notice = kind === "trial" ? "Trial codes added for one month." : "Paid codes added.";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not add seats.";
          render();
        });
      };
    });
    root.querySelectorAll("[data-add-custom]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-add-custom") || "";
        var codeInput = root.querySelector('[data-custom-code="' + id + '"]');
        var noteInput = root.querySelector('[data-custom-note="' + id + '"]');
        var kindInput = root.querySelector('[data-custom-kind="' + id + '"]');
        var code = codeInput ? String(codeInput.value || "").trim() : "";
        var note = noteInput ? String(noteInput.value || "").trim() : "";
        var kind = kindInput ? String(kindInput.value || "paid") : "paid";
        if (!code) {
          error = "Enter a custom code first.";
          notice = "";
          render();
          return;
        }
        api().post("/api/permitpath-fleets", {
          action: "add-custom-code",
          id: id,
          code: code,
          note: note,
          kind: kind
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not add that custom code.";
            notice = "";
            render();
            return;
          }
          notice = "Custom code added" + (kind === "trial" ? " as a 1-month trial." : ".");
          error = "";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not add that custom code.";
          notice = "";
          render();
        });
      };
    });
    root.querySelectorAll("[data-save-note]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-save-note") || "";
        var input = root.querySelector('[data-note-input="' + id + '"]');
        var note = input ? String(input.value || "").trim() : "";
        api().post("/api/permitpath-fleets", {
          action: "update-seat-note",
          id: id,
          note: note
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not save that note.";
            notice = "";
            render();
            return;
          }
          notice = "Note saved.";
          error = "";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not save that note.";
          notice = "";
          render();
        });
      };
    });
    root.querySelectorAll("[data-copy-link]").forEach(function (btn) {
      btn.onclick = function () {
        var link = btn.getAttribute("data-copy-link") || "";
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link);
        notice = "Copied the fleet login link.";
        error = "";
        render();
      };
    });
    root.querySelectorAll("[data-copy-receipt]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-copy-receipt") || "";
        var fleet = fleets.filter(function (row) { return paymentsFor(row.id).some(function (pay) { return pay.id === id; }); })[0];
        var row = payments.filter(function (pay) { return pay.id === id; })[0];
        if (!fleet || !row) return;
        var text = receiptText(fleet, row);
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
        notice = "Copied the receipt for " + fleet.company_name + ".";
        error = "";
        render();
      };
    });
    root.querySelectorAll("[data-copy-all]").forEach(function (btn) {
      btn.onclick = function () {
        var codes = activeSeatCodes(btn.getAttribute("data-copy-all"));
        var text = codes.join("\n");
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
        notice = codes.length ? "Copied " + codes.length + " codes." : "No active codes to copy.";
        error = "";
        render();
      };
    });
    root.querySelectorAll("[data-replace-seat]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-replace-seat") || "";
        var code = btn.getAttribute("data-replace-code") || "this code";
        if (!id) return;
        if (!window.confirm("Replace " + code + "?\n\nThis turns that code off and creates a new code with the same paid-through date.")) return;
        api().post("/api/permitpath-fleets", {
          action: "replace-seat",
          id: id
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not replace that code.";
            notice = "";
            render();
            return;
          }
          notice = (data.code || "New code") + " replaces " + (data.replaced || code) +
            (data.paid_through ? ". Covered through " + data.paid_through + "." : ".") +
            " The old code is off. The company sees the new code on their fleet page.";
          error = "";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not replace that code.";
          notice = "";
          render();
        });
      };
    });
    root.querySelectorAll("[data-seat]").forEach(function (btn) {
      btn.onclick = function () {
        api().post("/api/permitpath-fleets", {
          action: "toggle-seat",
          id: btn.getAttribute("data-seat"),
          active: btn.getAttribute("data-seat-active") === "1"
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not update that seat.";
            render();
            return;
          }
          notice = "Seat updated.";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not update that seat.";
          render();
        });
      };
    });
    root.querySelectorAll("[data-delete-seat]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-delete-seat") || "";
        var code = btn.getAttribute("data-delete-code") || "this code";
        if (!id) return;
        if (!window.confirm(
          "Delete " + code + "?\n\nThis removes the code from Fleet Management. If a phone is using it, that phone loses company access on the next online check."
        )) return;
        if (!window.confirm(
          "Confirm again: permanently delete " + code + "?\n\nPaid codes can be deleted too. This cannot be undone."
        )) return;
        api().post("/api/permitpath-fleets", {
          action: "delete-seat",
          id: id,
          confirm_twice: true
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not delete that code.";
            notice = "";
            render();
            return;
          }
          notice = "Deleted " + (data.deleted_code || code) + ".";
          error = "";
          load();
        }).catch(function (err) {
          error = (err && err.message) || "Could not delete that code.";
          notice = "";
          render();
        });
      };
    });
    root.querySelectorAll("[data-edit]").forEach(function (btn) {
      btn.onclick = function () {
        var found = fleets.filter(function (row) { return row.id === btn.getAttribute("data-edit"); })[0];
        if (!found) return;
        formOpen = true;
        draft = {
          id: found.id,
          company_name: found.company_name,
          contact_email: found.contact_email,
          code: found.code,
          seats: found.seats,
          paid_through: found.paid_through,
          active: found.active,
          notes: found.notes || "",
          billing_address: found.billing_address || "",
          portal_email: found.portal_email || ""
        };
        render();
        var formEl = el("form");
        if (formEl) formEl.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    });
    root.querySelectorAll("[data-test]").forEach(function (btn) {
      btn.onclick = function () {
        var found = fleets.filter(function (row) { return row.id === btn.getAttribute("data-test"); })[0];
        if (!found) return;
        var next = btn.getAttribute("data-test-on") !== "1";
        api().post("/api/permitpath-fleets", {
          action: "mark-test",
          id: found.id,
          is_test: next
        }).then(function (res) {
          var data = (res && res.data) || {};
          if (!res || !res.ok) {
            error = data.error || "Could not update that company.";
            notice = "";
            render();
            return;
          }
          found.is_test = next;
          notice = next
            ? found.company_name + " is a test. It is left out of the money totals."
            : found.company_name + " counts in the money totals again.";
          error = "";
          render();
        }).catch(function (err) {
          error = (err && err.message) || "Could not update that company.";
          notice = "";
          render();
        });
      };
    });
    root.querySelectorAll("[data-toggle]").forEach(function (btn) {
      btn.onclick = function () {
        var found = fleets.filter(function (row) { return row.id === btn.getAttribute("data-toggle"); })[0];
        if (!found) return;
        if (found.active && fleetStillPaid(found)) {
          window.alert(found.company_name + " is paid through " + found.paid_through + ". Studio will not turn off a fleet until that paid period has ended.");
          return;
        }
        save({
          id: found.id,
          company_name: found.company_name,
          contact_email: found.contact_email || "",
          code: found.code,
          seats: found.seats,
          paid_through: found.paid_through,
          notes: found.notes || "",
          billing_address: found.billing_address || "",
          active: !found.active
        });
      };
    });
    root.querySelectorAll("[data-open]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-open") || "";
        openId = openId === id ? "" : id;
        render();
      };
    });
    root.querySelectorAll("[data-remove]").forEach(function (btn) {
      btn.onclick = function () {
        var id = btn.getAttribute("data-remove") || "";
        var found = fleets.filter(function (row) { return row.id === id; })[0];
        if (!found) return;
        if (fleetStillPaid(found)) {
          window.alert(found.company_name + " is paid through " + found.paid_through + ". Studio will not delete a fleet until that paid period has ended.");
          return;
        }
        if (!window.confirm("Delete " + found.company_name + "? Their codes will stop working.")) return;
        remove(id);
      };
    });
  }

  function api() {
    if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) {
      throw new Error("Sign in, then open Studio again.");
    }
    return window.STLLocalApi;
  }

  function load() {
    loading = true;
    error = "";
    render();
    var client;
    try { client = api(); } catch (err) {
      loading = false;
      error = err.message;
      render();
      return;
    }
    client.get("/api/permitpath-fleets").then(function (res) {
      var data = (res && res.data) || {};
      if (!res || !res.ok) {
        fleets = [];
        seats = [];
          error = data.error || "Could not load fleets.";
      } else {
        fleets = data.fleets || [];
        seats = data.seats || [];
        payments = data.payments || [];
        error = "";
      }
      loading = false;
      render();
      scrollToFocus();
    }).catch(function (err) {
      fleets = [];
      seats = [];
      loading = false;
      error = (err && err.message) || "Could not load fleets.";
      render();
    });
  }

  function save(body) {
    notice = "";
    error = "";
    api().post("/api/permitpath-fleets", body).then(function (res) {
      var data = (res && res.data) || {};
      if (!res || !res.ok) {
        error = data.error || "Could not save.";
        render();
        return;
      }
      draft = blankDraft();
      formOpen = false;
      if (data.warning) {
        error = data.warning;
        notice = "";
      } else {
        error = "";
        notice = "Saved. Each seat below has its own code.";
      }
      load();
    }).catch(function (err) {
      error = (err && err.message) || "Could not save.";
      render();
    });
  }

  function remove(id) {
    api().post("/api/permitpath-fleets", { action: "delete", id: id }).then(function (res) {
      var data = (res && res.data) || {};
      if (!res || !res.ok) {
        error = data.error || "Could not delete.";
        render();
        return;
      }
      if (draft.id === id) draft = blankDraft();
      notice = "Company deleted.";
      load();
    }).catch(function (err) {
      error = (err && err.message) || "Could not delete.";
      render();
    });
  }

  function scrollToFocus() {
    if (!root || !focusSeatId) return;
    var row = root.querySelector('[data-seat-row="' + focusSeatId + '"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: "center" });
  }

  window.STLFleetManagement = {
    focus: function (fleetId, seatId) {
      if (fleetId) openId = fleetId;
      focusSeatId = seatId || "";
      if (!root) return;
      render();
      scrollToFocus();
    },
    mount: function (panel) {
      root = panel;
      fleets = [];
      seats = [];
      draft = blankDraft();
      error = "";
      notice = "";
      if (root) root.innerHTML = shell();
      load();
    },
    unmount: function () { root = null; },
    shown: function () { load(); }
  };
})();
