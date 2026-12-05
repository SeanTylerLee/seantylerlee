(function () {
  "use strict";

  var DEFAULT_MILEAGE_RATE = 0.70;
  var DEFAULT_TAX_RESERVE = 30;
  var DEFAULT_DEPOSIT = 50;
  var DEFAULT_QUOTE_DAYS = 14;
  var STORAGE_DEFAULT_SECTION = "stl_studio_default_section";

  var root = null;
  var db = null;
  var dirty = false;
  var saving = false;
  var userEmail = "";

  var mileageRate = DEFAULT_MILEAGE_RATE;
  var taxReserve = DEFAULT_TAX_RESERVE;
  var defaultSection = "overview";
  var defaultSectionReady = false;
  var depositPercent = DEFAULT_DEPOSIT;
  var validDays = DEFAULT_QUOTE_DAYS;
  var connections = null;
  var backingUp = false;

  var SECTION_CHOICES = [
    { id: "overview", title: "Overview" },
    { id: "finances", title: "Finances" },
    { id: "business", title: "Business Info" },
    { id: "loginVault", title: "Login Vault" },
    { id: "renewals", title: "Renewals" },
    { id: "calendar", title: "Calendar" },
    { id: "competitors", title: "Competitors" },
    { id: "websites", title: "Websites" },
    { id: "imageAssets", title: "Image Assets" },
    { id: "support", title: "Support" },
    { id: "permitPathAdmin", title: "Permit Path Admin" },
    { id: "haulPathAdmin", title: "HaulPath Admin" },
    { id: "pc4hAdmin", title: "PC4H Admin" },
    { id: "inbox", title: "Messages" },
    { id: "emails", title: "Email Lists" },
    { id: "notifications", title: "App Notices" },
    { id: "clientWork", title: "Clients" },
    { id: "notes", title: "Notes" }
  ];

  var SECTION_ALIASES = {
    apps: "overview",
    promos: "overview",
    appleAnalytics: "overview",
    subscribed: "overview",
    leads: "clientWork",
    clients: "clientWork",
    projects: "clientWork",
    billing: "clientWork",
    sop: "overview",
    bank: "finances",
    taxes: "finances",
    expenses: "finances",
    income: "finances",
    ownerDraws: "finances",
    inventory: "finances",
    mileage: "finances"
  };

  function canonicalSection(id) {
    if (SECTION_ALIASES[id]) return SECTION_ALIASES[id];
    if (SECTION_CHOICES.some(function (c) { return c.id === id; })) return id;
    return "overview";
  }

  function el(name) {
    return root ? root.querySelector('[data-el="' + name + '"]') : null;
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showMsg(msg, ok) {
    var box = el("banner");
    if (!box) return;
    box.textContent = msg || "";
    box.classList.toggle("is-on", !!msg);
    box.classList.toggle("is-ok", !!msg && !!ok);
    box.classList.toggle("is-bad", !!msg && !ok);
  }

  function settingsVisible() {
    var app = document.getElementById("app");
    return !!(app && app.classList.contains("is-settings"));
  }

  function syncSave() {
    if (!settingsVisible()) return;
    var btn = document.getElementById("global-save");
    if (!btn) return;
    btn.classList.remove("hidden");
    btn.disabled = !dirty || saving;
    btn.textContent = saving ? "Saving…" : "Save";
  }

  function markDirty() {
    dirty = true;
    syncSave();
  }

  function readStoredDefault() {
    try {
      var v = localStorage.getItem(STORAGE_DEFAULT_SECTION) || "overview";
      return canonicalSection(v);
    } catch (err) {}
    return "overview";
  }

  function writeStoredDefault(id) {
    try {
      localStorage.setItem(STORAGE_DEFAULT_SECTION, id || "overview");
    } catch (err) {}
  }

  function applySettingsRows(rows) {
    (rows || []).forEach(function (row) {
      if (row.key === "mileage_rate") {
        var n = Number(row.value);
        if (Number.isFinite(n) && n >= 0) mileageRate = n;
      }
      if (row.key === "tax_reserve_percent") {
        var r = Number(row.value);
        if (Number.isFinite(r)) taxReserve = Math.max(0, Math.min(100, r));
      }
      if (row.key === "default_section") {
        defaultSection = canonicalSection(row.value);
        writeStoredDefault(defaultSection);
      }
    });
  }

  function harvest() {
    var rateEl = el("mileage-rate");
    var reserveEl = el("tax-reserve");
    var startEl = el("default-section");
    var depositEl = el("deposit");
    var daysEl = el("quote-days");
    if (rateEl) {
      var n = Number(rateEl.value);
      mileageRate = Number.isFinite(n) && n >= 0 ? n : mileageRate;
    }
    if (reserveEl) {
      var r = Number(reserveEl.value);
      taxReserve = Number.isFinite(r) ? Math.max(0, Math.min(100, r)) : taxReserve;
    }
    if (startEl) defaultSection = startEl.value || "overview";
    if (depositEl) {
      var d = Number(depositEl.value);
      depositPercent = Number.isFinite(d) ? Math.max(0, Math.min(100, d)) : depositPercent;
    }
    if (daysEl) {
      var days = Number(daysEl.value);
      validDays = Number.isFinite(days) && days >= 1 ? days : validDays;
    }
  }

  function statusDot(ok) {
    return '<span class="settings-dot' + (ok ? " is-ok" : "") + '"></span>';
  }

  function connectionRows() {
    if (!connections) {
      return '<p class="sub" style="margin:0">Checking connections…</p>';
    }
    var rows = [
      ["Mercury bank", !!connections.mercury],
      ["Permit Path announcements", !!connections.permitpath],
      ["Pilot Car 4 Hire announcements", !!connections.pc4h],
      ["Haul Path states", !!connections.haulpath]
    ];
    return (
      '<ul class="settings-status">' +
      rows.map(function (row) {
        return (
          "<li>" +
            statusDot(row[1]) +
            "<span>" + esc(row[0]) + "</span>" +
            '<em>' + (row[1] ? "Ready" : "Missing") + "</em>" +
          "</li>"
        );
      }).join("") +
      "</ul>"
    );
  }

  function shell() {
    return (
      '<div class="ops-workspace">' +
        '<div class="ops-header">' +
          "<h1>Settings</h1>" +
          "<p>Studio defaults follow your account on every device you sign in on.</p>" +
        "</div>" +
        '<p class="status ops-banner" data-el="banner"></p>' +
        '<div class="ops-body" data-el="body"></div>' +
      "</div>"
    );
  }

  function render() {
    var body = el("body");
    if (!body) return;

    var options = SECTION_CHOICES.map(function (c) {
      return '<option value="' + esc(c.id) + '"' + (c.id === defaultSection ? " selected" : "") + ">" + esc(c.title) + "</option>";
    }).join("");

    body.innerHTML =
      '<div class="ops-card">' +
        "<h3>Account</h3>" +
        '<p class="sub">Signed in as <strong>' + esc(userEmail || "—") + "</strong>.</p>" +
        '<div class="ops-actions">' +
          '<button class="btn btn-ghost" type="button" data-el="sign-out">Sign out</button>' +
        "</div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Startup</h3>" +
        '<p class="sub">Which page opens after you sign in, on this Mac and on the web.</p>' +
        '<div class="ops-field"><label>Default page</label>' +
          '<select data-el="default-section">' + options + "</select></div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Finance defaults</h3>" +
        '<p class="sub">Used by Mileage PDFs and the Taxes reserve estimate. Same values as on those pages.</p>' +
        '<div class="ops-grid">' +
          '<div class="ops-field"><label>Mileage rate ($/mi)</label>' +
            '<input data-el="mileage-rate" type="number" min="0" step="0.01" value="' + esc(mileageRate) + '" /></div>' +
          '<div class="ops-field"><label>Tax reserve (%)</label>' +
            '<input data-el="tax-reserve" type="number" min="0" max="100" step="1" value="' + esc(taxReserve) + '" /></div>' +
        "</div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Billing defaults</h3>" +
        '<p class="sub">Deposit percent and quote validity used when you make a quote. Same values as in Pricing.</p>' +
        '<div class="ops-grid">' +
          '<div class="ops-field"><label>Deposit (%)</label>' +
            '<input data-el="deposit" type="number" min="0" max="100" step="1" value="' + esc(depositPercent) + '" /></div>' +
          '<div class="ops-field"><label>Quote valid (days)</label>' +
            '<input data-el="quote-days" type="number" min="1" step="1" value="' + esc(validDays) + '" /></div>' +
        "</div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Connections</h3>" +
        '<p class="sub">Keys live in this Mac’s <code>secrets/</code> folder and sync to your Studio account when you open Studio signed in locally.</p>' +
        connectionRows() +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Phone alerts</h3>" +
        '<p class="sub" data-el="alerts-note"></p>' +
        '<div class="ops-actions">' +
          '<button class="btn btn-primary" type="button" data-el="alerts-on">Turn on</button>' +
          '<button class="btn btn-ghost hidden" type="button" data-el="alerts-test">Send a test</button>' +
          '<button class="btn btn-ghost hidden" type="button" data-el="alerts-off">Turn off</button>' +
        "</div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>Backup</h3>" +
        '<p class="sub">Press Backup on your Mac. It saves everything into a new dated folder on the Desktop, inside <strong>studio backups</strong>: all the code, the secrets and API keys, the Android signing keys, your Desktop and Documents, and every record, account, and uploaded file from Studio, Permit Path, Pilot Car 4 Hire, and Haul Path. Then drag that folder onto your storage device. Keep it private.</p>' +
        '<div class="ops-actions">' +
          '<button class="btn btn-primary" type="button" data-el="backup-log"' + (backingUp ? " disabled" : "") + ">" +
            (backingUp ? "Backing up…" : "Backup") +
          "</button>" +
        "</div>" +
      "</div>" +

      '<div class="ops-card">' +
        "<h3>About</h3>" +
        '<p class="sub" style="margin:0">STL Studio · private ops for STL Apps LLC. Live UI at seantylerlee.com/studio. Local Mac app serves this folder via <code>server.py</code>.</p>' +
      "</div>";

    bind();
    if (window.STLPhoneAlerts && window.STLPhoneAlerts.fill) window.STLPhoneAlerts.fill(body);
    syncSave();
  }

  function bind() {
    ["mileage-rate", "tax-reserve", "default-section", "deposit", "quote-days"].forEach(function (name) {
      var node = el(name);
      if (!node) return;
      node.oninput = markDirty;
      node.onchange = markDirty;
    });
    var out = el("sign-out");
    if (out) {
      out.onclick = function () {
        if (db && db.auth) db.auth.signOut();
      };
    }
    var backup = el("backup-log");
    if (backup) backup.onclick = runBackup;
    var alertsOn = el("alerts-on");
    if (alertsOn) alertsOn.onclick = function () {
      if (!window.STLPhoneAlerts) return;
      showMsg("Turning on phone alerts…", true);
      window.STLPhoneAlerts.turnOn().then(function () {
        if (root) render();
        showMsg("Phone alerts are on.", true);
      }).catch(function (err) {
        if (root) render();
        showMsg((err && err.message) || "Could not turn on phone alerts.", false);
      });
    };
    var alertsOff = el("alerts-off");
    if (alertsOff) alertsOff.onclick = function () {
      if (!window.STLPhoneAlerts) return;
      window.STLPhoneAlerts.turnOff().then(function () {
        if (root) render();
        showMsg("Phone alerts are off.", true);
      }).catch(function (err) {
        showMsg((err && err.message) || "Could not turn off phone alerts.", false);
      });
    };
    var alertsTest = el("alerts-test");
    if (alertsTest) alertsTest.onclick = function () {
      if (!window.STLPhoneAlerts) return;
      showMsg("Sending a test…", true);
      window.STLPhoneAlerts.test().then(function () {
        showMsg("Test sent. Check this phone.", true);
      }).catch(function (err) {
        showMsg((err && err.message) || "Could not send a test.", false);
      });
    };
  }

  // A Mac computer, not a phone or tablet. Only the Mac can copy code, keys, and files.
  function onMac() {
    return /Mac/i.test(navigator.platform || "") && !(navigator.maxTouchPoints > 1);
  }

  function backupDone(ok, msg) {
    backingUp = false;
    if (root) render();
    showMsg(msg, ok);
  }

  function runBackup() {
    if (backingUp) return;
    if (!db) { showMsg("Sign in first.", false); return; }
    if (!onMac()) {
      showMsg("Backup runs on your Mac. Open Studio on the Mac and press Backup there.", false);
      return;
    }
    backingUp = true;
    var btn = el("backup-log");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Backing up…";
    }
    showMsg("Starting the backup on this Mac…", true);
    var run = "b" + Date.now();
    var started = Date.now();
    var seen = false;
    // Opens Studio Backup.app on this Mac, which does the copying.
    window.location.href = "stlstudio-backup://run?id=" + run;

    function check() {
      if (!backingUp) return;
      db.from("studio_settings").select("value").eq("key", "mac_backup").maybeSingle().then(function (res) {
        var info = {};
        try { info = JSON.parse((res.data && res.data.value) || "{}"); } catch (err) { info = {}; }
        if (info.run === run) {
          seen = true;
          if (info.state === "done") return backupDone(true, info.text || "Backup finished.");
          if (info.state === "problems") return backupDone(false, info.text || "Backup finished with problems.");
          showMsg(info.text || "Backing up…", true);
        } else if (!seen && Date.now() - started > 45000) {
          return backupDone(false, "The backup did not start. If the Mac asked to open Studio Backup, press Allow and try again. On a new Mac, run stl-studio/tools/install-backup-helper.sh once.");
        }
        if (Date.now() - started > 45 * 60000) return backupDone(false, "The backup is taking too long. Look in Desktop / studio backups for BACKUP-REPORT.txt.");
        setTimeout(check, 3000);
      }).catch(function () { setTimeout(check, 5000); });
    }
    setTimeout(check, 3000);
  }

  function upsertSetting(uid, key, value) {
    var row = { key: key, value: String(value) };
    if (uid) row.user_id = uid;
    return db.from("studio_settings").upsert(row, { onConflict: "user_id,key" });
  }

  function applyLive() {
    if (window.STLMileage && typeof window.STLMileage.applyRate === "function") {
      window.STLMileage.applyRate(mileageRate);
    }
    if (window.STLTaxes && typeof window.STLTaxes.applyReserve === "function") {
      window.STLTaxes.applyReserve(taxReserve);
    }
    if (window.STLPricing && typeof window.STLPricing.applyDefaults === "function") {
      window.STLPricing.applyDefaults(depositPercent, validDays);
    }
  }

  function saveAll() {
    if (saving || !dirty || !db) return;
    harvest();
    saving = true;
    syncSave();
    showMsg("Saving…", true);
    writeStoredDefault(defaultSection);
    db.auth.getUser().then(function (auth) {
      var uid = auth.data && auth.data.user && auth.data.user.id;
      var bill = { deposit_percent: depositPercent, valid_days: validDays };
      if (uid) bill.user_id = uid;
      return Promise.all([
        upsertSetting(uid, "mileage_rate", mileageRate),
        upsertSetting(uid, "tax_reserve_percent", taxReserve),
        upsertSetting(uid, "default_section", defaultSection),
        db.from("studio_pricing_settings").upsert(bill, { onConflict: "user_id" })
      ]);
    }).then(function (results) {
      saving = false;
      var err = results.map(function (r) { return r && r.error; }).filter(Boolean)[0];
      if (err) {
        showMsg(err.message || "Save failed.", false);
        syncSave();
        return;
      }
      dirty = false;
      applyLive();
      syncSave();
      showMsg("Saved on your account", true);
      setTimeout(function () { showMsg(""); }, 900);
      return loadConnections().then(function () {
        if (root && !dirty) render();
      });
    }).catch(function (err) {
      saving = false;
      showMsg((err && err.message) || "Save failed.", false);
      syncSave();
    });
  }

  function loadSettings() {
    return Promise.all([
      db.from("studio_settings").select("key,value").in("key", ["mileage_rate", "tax_reserve_percent", "default_section"]),
      db.from("studio_pricing_settings").select("deposit_percent,valid_days").limit(1).maybeSingle()
    ]).then(function (pair) {
      applySettingsRows((pair[0] && pair[0].data) || []);
      var bill = pair[1] && pair[1].data;
      if (bill) {
        var d = Number(bill.deposit_percent);
        var v = Number(bill.valid_days);
        if (Number.isFinite(d)) depositPercent = Math.max(0, Math.min(100, d));
        if (Number.isFinite(v) && v >= 1) validDays = v;
      }
    }).catch(function () {});
  }

  function loadConnections() {
    var api = window.STLLocalApi;
    if (api && api.isLocal && api.isLocal()) {
      return api.get("/api/export-secrets").then(function (res) {
        var d = (res && res.data) || {};
        connections = {
          mercury: !!d.mercury_token,
          permitpath: !!(d.permitpath_service_role_key && d.permitpath_supabase_url),
          pc4h: !!(d.pilotcar4hire_service_role_key && d.pilotcar4hire_supabase_url),
          haulpath: !!(d.haulpath_service_role_key && d.haulpath_supabase_url)
        };
      }).catch(function () {
        connections = {
          mercury: false, permitpath: false, pc4h: false, haulpath: false
        };
      });
    }
    if (!db) {
      connections = {
        mercury: false, permitpath: false, pc4h: false, haulpath: false
      };
      return Promise.resolve();
    }
    return db.from("studio_secrets").select(
      "mercury_token,permitpath_service_role_key,permitpath_supabase_url,pilotcar4hire_service_role_key,pilotcar4hire_supabase_url,haulpath_service_role_key,haulpath_supabase_url"
    ).limit(1).maybeSingle().then(function (res) {
      var d = (res && res.data) || {};
      connections = {
        mercury: !!d.mercury_token,
        permitpath: !!(d.permitpath_service_role_key && d.permitpath_supabase_url),
        pc4h: !!(d.pilotcar4hire_service_role_key && d.pilotcar4hire_supabase_url),
        haulpath: !!(d.haulpath_service_role_key && d.haulpath_supabase_url)
      };
    }).catch(function () {
      connections = {
        mercury: false, permitpath: false, pc4h: false, haulpath: false
      };
    });
  }

  function load() {
    showMsg("Loading settings…", true);
    defaultSection = readStoredDefault();
    Promise.all([
      db.auth.getUser().then(function (auth) {
        var user = auth.data && auth.data.user;
        userEmail = (user && user.email) || "";
      }).catch(function () { userEmail = ""; }),
      loadSettings(),
      loadConnections()
    ]).then(function () {
      dirty = false;
      showMsg("");
      render();
    }).catch(function (err) {
      showMsg((err && err.message) || "Could not load settings.", false);
      render();
    });
  }

  function hydrate(client) {
    if (client) db = client;
    defaultSection = readStoredDefault();
    if (!db) return Promise.resolve(defaultSection);
    return db.from("studio_settings").select("key,value").in("key", ["mileage_rate", "tax_reserve_percent", "default_section"])
      .then(function (res) {
        var rows = (res && res.data) || [];
        var hadDefault = rows.some(function (row) { return row.key === "default_section"; });
        applySettingsRows(rows);
        if (hadDefault) return defaultSection;
        return db.auth.getUser().then(function (auth) {
          var uid = auth.data && auth.data.user && auth.data.user.id;
          return upsertSetting(uid, "default_section", defaultSection);
        }).then(function () { return defaultSection; });
      })
      .catch(function () { return defaultSection; });
  }

  window.STLSettings = {
    mount: function (panel, client) {
      root = panel;
      db = client;
      dirty = false;
      saving = false;
      connections = null;
      panel.classList.add("ops-wide");
      panel.innerHTML = shell();
      load();
    },
    unmount: function () {
      root = null;
      db = null;
    },
    shown: function () {
      if (!root || !db || dirty || saving) return;
      load();
    },
    isDirty: function () { return dirty; },
    saveAll: saveAll,
    defaultSection: function () {
      if (!defaultSectionReady) {
        defaultSection = readStoredDefault();
        defaultSectionReady = true;
      }
      return defaultSection || "overview";
    },
    hydrate: hydrate
  };
})();
