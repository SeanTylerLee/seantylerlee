// Permit Path Admin → App switches.
// Settings every phone reads when it opens: pause one state's permit import with a message
// (for example when that state's website changes), and ask old app versions to update.
// Only app versions that include switches follow them.
(function () {
  "use strict";

  var root = null;
  var loading = false;
  var error = "";
  var saved = "";
  var saving = false;

  var STATES = [
    ["tx", "Texas"], ["wy", "Wyoming"], ["nd", "North Dakota"], ["co", "Colorado"],
    ["va", "Virginia"], ["ga", "Georgia"], ["ky", "Kentucky"],
    ["nm", "New Mexico"], ["in", "Indiana"], ["oh", "Ohio"], ["ms", "Mississippi"], ["wv", "West Virginia"],
    ["ok", "Oklahoma (beta)"],
    ["la", "Louisiana (beta)"]
  ];
  // These states can also be taken out of the app's "Choose a state" list.
  var HIDEABLE = { tx: true, wy: true, nd: true, co: true, va: true, ga: true, ky: true, ok: true, la: true, nm: true, "in": true, oh: true, ms: true, wv: true };
  // Taking these out of the list only works on app version 5.3 and newer.
  var HIDE_NEEDS_53 = { tx: true, wy: true, nd: true, co: true, va: true, ga: true, ky: true };
  var DEFAULT_PAUSE = "Imports for this state are paused while we fix a problem. Please try again later.";

  var imports = {};
  var minVersion = { ios: "", android: "", message: "" };
  var requiredVersion = { ios: "", android: "", message: "" };
  var ratingOn = true;
  // A newer Mapbox key for the apps. Empty = the key each app shipped with.
  var mapboxKeys = { ios: "", android: "" };
  // Wording on the subscribe screen and the free waypoint limit. Empty = the app's own.
  var paywall = { headline: "", body: "", banner: "", free_waypoints: "" };
  var mapboxChecking = false;
  var DEFAULT_REQUIRED = "An update is required to use Permit Path.";

  // Message every phone on chosen iPhone software versions at once.
  var groups = [];
  var appVersions = [];
  var groupMode = "app";
  var groupPick = {};
  var groupSubject = "";
  var groupMessage = "";
  var groupNote = "";
  var groupError = "";
  var groupSending = false;

  // What is ticked right now: the rows to choose from, and how many phones the ticks add up to.
  function groupChoices() {
    var rows = groupMode === "app"
      ? appVersions.map(function (v) {
          return { key: v.platform + ":" + v.version, label: (v.platform === "ios" ? "iPhone " : "Android ") + v.version, phones: v.phones };
        })
      : groups.filter(function (g) { return g.platform === "ios"; }).map(function (g) {
          return { key: g.major, label: "iOS " + g.major, phones: g.phones };
        });
    var total = 0;
    var picked = [];
    rows.forEach(function (r) {
      if (groupPick[r.key]) { total += r.phones; picked.push(r); }
    });
    return { rows: rows, total: total, picked: picked };
  }

  function groupSection() {
    var choice = groupChoices();
    var html = '<section class="ip-section"><h3>Message a group of phones</h3>' +
      '<p class="ip-hint">Sends one private message to every phone in the groups you tick. Each driver sees it full screen the next time they open the app and can reply; replies show up in that phone\'s profile. Only phones that have reported to Studio in the last 60 days are counted, and each phone is counted under the version it last reported from. Phones on Permit Path older than 5.1.1 cannot receive these messages and are not listed.</p>' +
      '<div class="sw-row">' +
        '<label class="sw-toggle sw-group"><input type="radio" name="sw-group-mode" data-sw-mode="app"' + (groupMode === "app" ? " checked" : "") + " /> <strong>By Permit Path version</strong></label>" +
        '<label class="sw-toggle sw-group"><input type="radio" name="sw-group-mode" data-sw-mode="os"' + (groupMode === "os" ? " checked" : "") + " /> <strong>By iPhone software version</strong></label>" +
      "</div>";
    if (!choice.rows.length) html += '<p class="ip-hint">No phones found yet.</p>';
    html += '<div class="sw-row">';
    choice.rows.forEach(function (r) {
      html += '<label class="sw-toggle sw-group"><input type="checkbox" data-sw-group="' + esc(r.key) + '"' + (groupPick[r.key] ? " checked" : "") + " /> " +
        "<strong>" + esc(r.label) + "</strong><span>" + r.phones + (r.phones === 1 ? " phone" : " phones") + "</span></label>";
    });
    html += "</div>" +
      '<div class="ip-compose">' +
        '<input type="text" data-sw="group-subject" maxlength="140" placeholder="Subject (optional)" value="' + esc(groupSubject) + '" />' +
        '<textarea data-sw="group-message" rows="4" maxlength="4000" placeholder="Message to these phones">' + esc(groupMessage) + "</textarea>" +
        '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="group-send"' + (groupSending || !choice.total ? " disabled" : "") + ">" +
          (groupSending ? "Sending…" : "Send to " + choice.total + (choice.total === 1 ? " phone" : " phones")) + "</button></div>" +
      "</div>";
    if (groupError) html += '<p class="ip-bad">' + esc(groupError) + "</p>";
    if (groupNote) html += '<p class="ip-ok">' + esc(groupNote) + "</p>";
    return html + "</section>";
  }

  function readGroupDraft() {
    var subject = root.querySelector('[data-sw="group-subject"]');
    var message = root.querySelector('[data-sw="group-message"]');
    if (subject) groupSubject = subject.value;
    if (message) groupMessage = message.value;
  }

  function bindGroup() {
    root.querySelectorAll("[data-sw-mode]").forEach(function (radio) {
      radio.onchange = function () {
        readGroupDraft();
        groupMode = radio.getAttribute("data-sw-mode");
        groupPick = {};
        groupNote = "";
        groupError = "";
        render();
      };
    });
    root.querySelectorAll("[data-sw-group]").forEach(function (box) {
      box.onchange = function () {
        readGroupDraft();
        groupPick[box.getAttribute("data-sw-group")] = box.checked;
        groupNote = "";
        groupError = "";
        render();
      };
    });
    var send = root.querySelector('[data-sw="group-send"]');
    if (send) send.onclick = function () {
      readGroupDraft();
      var client = api();
      var choice = groupChoices();
      var keys = choice.picked.map(function (r) { return r.key; });
      var names = choice.picked.map(function (r) { return r.label; });
      groupNote = "";
      if (!client || groupSending || !keys.length) return;
      if (!groupMessage.trim()) {
        groupError = "Write a message.";
        render();
        return;
      }
      if (!window.confirm("Send this message to " + choice.total + " phones on " + names.join(", ") + "?\n\nIt cannot be taken back in one step once sent.")) return;
      groupSending = true;
      groupError = "";
      render();
      var body = { subject: groupSubject.trim(), message: groupMessage.trim() };
      if (groupMode === "app") body.app_versions = keys;
      else { body.platform = "ios"; body.majors = keys; }
      client.post("/api/permitpath-notice-group", body).then(function (res) {
        groupSending = false;
        if (!res.ok) groupError = (res.data && res.data.error) || "Could not send.";
        else {
          groupNote = "Sent to " + ((res.data && res.data.sent) || 0) + " phones.";
          groupSubject = "";
          groupMessage = "";
          groupPick = {};
        }
        render();
      }).catch(function (err) {
        groupSending = false;
        groupError = (err && err.message) || "Could not send.";
        render();
      });
    };
  }

  function loadGroups() {
    var client = api();
    if (!client) return;
    client.get("/api/permitpath-notice-group").then(function (res) {
      if (res.ok) {
        groups = (res.data && res.data.groups) || [];
        appVersions = (res.data && res.data.versions) || [];
      }
      else groupError = (res.data && res.data.error) || "Could not load the list of phones.";
      render();
    }).catch(function () {});
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function api() {
    return window.STLLocalApi && window.STLLocalApi.available && window.STLLocalApi.available() ? window.STLLocalApi : null;
  }

  function stateRow(code, name) {
    var item = imports[code] || {};
    var on = item.enabled !== false;
    var listed = item.hidden !== true;
    var listToggle = HIDEABLE[code]
      ? '<label class="sw-toggle sw-listed"><input type="checkbox" data-sw-listed="' + code + '"' + (listed ? " checked" : "") + " /> " +
          "<span>" + (listed ? "Shown in the app's state list" : "Removed from the app's state list") + (HIDE_NEEDS_53[code] ? " (app 5.3 and newer)" : "") + "</span></label>"
      : "";
    return (
      '<div class="sw-row">' +
        '<label class="sw-toggle"><input type="checkbox" data-sw-state="' + code + '"' + (on ? " checked" : "") + " /> " +
          "<strong>" + esc(name) + "</strong><span>" + (on ? "Imports on" : "Paused") + "</span></label>" +
        '<input type="text" class="sw-message" data-sw-message="' + code + '" maxlength="240" placeholder="Message shown while paused" value="' + esc(item.message || "") + '"' + (on ? " disabled" : "") + " />" +
        listToggle +
      "</div>" +
      '<div class="sw-row sw-row-more">' +
        '<label class="sw-toggle"><input type="checkbox" data-sw-qr="' + code + '"' + (item.qr !== false ? " checked" : "") + " /> <span>" + (item.qr !== false ? "QR scan on" : "QR scan paused") + "</span></label>" +
        '<label class="sw-toggle"><input type="checkbox" data-sw-pdf="' + code + '"' + (item.pdf !== false ? " checked" : "") + " /> <span>" + (item.pdf !== false ? "PDF upload on" : "PDF upload paused") + "</span></label>" +
        '<label class="sw-toggle"><input type="checkbox" data-sw-beta="' + code + '"' + (isBeta(code, item) ? " checked" : "") + " /> <span>" + (isBeta(code, item) ? "Labeled BETA" : "Not labeled BETA") + "</span></label>" +
        '<input type="text" class="sw-message" data-sw-notice="' + code + '" maxlength="240" placeholder="Notice shown on this state\'s scan or upload screen (optional)" value="' + esc(item.notice || "") + '" />' +
      "</div>"
    );
  }

  // Oklahoma and Louisiana are beta unless you say otherwise; every other state is not.
  function betaDefault(code) { return code === "ok" || code === "la"; }
  function isBeta(code, item) {
    return typeof (item || {}).beta === "boolean" ? item.beta : betaDefault(code);
  }

  function render() {
    if (!root) return;
    if (loading) {
      root.innerHTML = '<div class="ops-empty">Loading app switches…</div>';
      return;
    }
    var html = '<div class="sw">';
    if (error) html += '<p class="ip-bad">' + esc(error) + "</p>";
    html += '<section class="ip-section"><h3>Permit imports by state</h3>' +
      '<p class="ip-hint">Turn a state off to pause its imports. Users who pick that state see your message instead of the import screen. Phones pick up a change the next time the app is opened or brought to the front. A state removed from the list cannot be picked at all. On app 5.3 and newer you can also pause only the QR scan or only the PDF upload, label a state BETA, and show a notice on that state\'s scan or upload screen. Taking BETA off Oklahoma or Louisiana removes the label and the beta wording; their check-your-route warnings always stay.</p>';
    STATES.forEach(function (s) { html += stateRow(s[0], s[1]); });
    html += '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-imports"' + (saving ? " disabled" : "") + ">Save import switches</button></div>";
    html += "</section>";

    html += groupSection();

    html += '<section class="ip-section"><h3>Ask old versions to update</h3>' +
      '<p class="ip-hint">Phones on a version lower than this see your message with an Update button when they open the app. They can still tap Later and keep using the app. Leave the version empty to turn this off.</p>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Lowest iPhone version that is not asked</strong></label>' +
        '<input type="text" class="sw-version" data-sw="min-ios" maxlength="20" placeholder="for example 5.2.0" value="' + esc(minVersion.ios || "") + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Lowest Android version that is not asked</strong></label>' +
        '<input type="text" class="sw-version" data-sw="min-android" maxlength="20" placeholder="for example 5.2.0" value="' + esc(minVersion.android || "") + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Message</strong></label>' +
        '<input type="text" class="sw-message" data-sw="min-message" maxlength="240" placeholder="A newer version of Permit Path is available with important fixes." value="' + esc(minVersion.message || "") + '" /></div>' +
      '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-min"' + (saving ? " disabled" : "") + ">Save update message</button></div>" +
      "</section>";
    html += '<section class="ip-section"><h3>Require an update</h3>' +
      '<p class="ip-hint">Phones on a version lower than this cannot use the app. They see your message, the version they must update to, and an Update button, and nothing else until they update. A driver who is navigating is not interrupted; the screen appears when the drive ends. Only set a version that is already live in the store, or people will be locked out with nothing to update to. Leave the version empty to turn this off.</p>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Lowest iPhone version allowed</strong></label>' +
        '<input type="text" class="sw-version" data-sw="req-ios" maxlength="20" placeholder="empty = off" value="' + esc(requiredVersion.ios || "") + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Lowest Android version allowed</strong></label>' +
        '<input type="text" class="sw-version" data-sw="req-android" maxlength="20" placeholder="empty = off" value="' + esc(requiredVersion.android || "") + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Message</strong></label>' +
        '<input type="text" class="sw-message" data-sw="req-message" maxlength="240" placeholder="' + esc(DEFAULT_REQUIRED) + '" value="' + esc(requiredVersion.message || "") + '" /></div>' +
      '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-req"' + (saving ? " disabled" : "") + ">Save required version</button></div>" +
      "</section>";

    html += '<section class="ip-section"><h3>Rating prompt</h3>' +
      '<p class="ip-hint">The app asks for a star rating after a driver ends navigation or saves a route. Turn this off to stop asking, for example during a week with known problems.</p>' +
      '<div class="sw-row"><label class="sw-toggle"><input type="checkbox" data-sw="rating"' + (ratingOn ? " checked" : "") + " /> " +
        "<strong>Ask for ratings</strong><span>" + (ratingOn ? "On" : "Off") + "</span></label></div>" +
      '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-rating"' + (saving ? " disabled" : "") + ">Save rating prompt</button></div>" +
      "</section>";
    html += '<section class="ip-section"><h3>Subscribe screen and free limit</h3>' +
      '<p class="ip-hint">App 5.3 and newer. Leave a box empty to keep the app\'s own wording. Prices always come from the App Store and Google Play. Keep the wording true: both stores review what this screen says.</p>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Banner</strong></label>' +
        '<input type="text" class="sw-message" data-sw="pw-banner" maxlength="60" placeholder="for example: First month free this week (empty = no banner)" value="' + esc(paywall.banner) + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Headline</strong></label>' +
        '<input type="text" class="sw-message" data-sw="pw-headline" maxlength="80" placeholder="Navigate your permitted route" value="' + esc(paywall.headline) + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Text under it</strong></label>' +
        '<input type="text" class="sw-message" data-sw="pw-body" maxlength="240" placeholder="Import your permit PDF or scan the QR code on your permit, then navigate the state\'s permitted route turn by turn." value="' + esc(paywall.body) + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Free waypoints</strong></label>' +
        '<input type="text" class="sw-version" data-sw="pw-free" maxlength="2" placeholder="4" value="' + esc(paywall.free_waypoints) + '" /></div>' +
      '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-paywall"' + (saving ? " disabled" : "") + ">Save subscribe screen</button></div>" +
      "</section>";

    html += '<section class="ip-section"><h3>Mapbox key</h3>' +
      '<p class="ip-hint">Each app ships with a Mapbox key built in. Paste a new public key here (it starts with pk.) and phones on app version 5.3 or newer switch to it. ' +
      "Leave a box empty to use the built-in key. A phone picks up the new key when the app is opened with signal, and starts using it the next time the app is started, never in the middle of a drive. " +
      "Studio checks the key with Mapbox before saving, and each phone checks it again before using it. Phones on older versions never see it, so keep the old key working until they have updated. " +
      "Never paste a secret key (sk.) here.</p>" +
      '<div class="sw-row"><label class="sw-toggle"><strong>iPhone key</strong></label>' +
        '<input type="text" class="sw-message" data-sw="mapbox-ios" maxlength="800" spellcheck="false" autocomplete="off" placeholder="empty = built-in key" value="' + esc(mapboxKeys.ios || "") + '" /></div>' +
      '<div class="sw-row"><label class="sw-toggle"><strong>Android key</strong></label>' +
        '<input type="text" class="sw-message" data-sw="mapbox-android" maxlength="800" spellcheck="false" autocomplete="off" placeholder="empty = built-in key" value="' + esc(mapboxKeys.android || "") + '" /></div>' +
      '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-mapbox"' + (saving || mapboxChecking ? " disabled" : "") + ">" + (mapboxChecking ? "Checking with Mapbox…" : "Save Mapbox key") + "</button></div>" +
      "</section>";
    if (saved) html += '<p class="ip-ok">' + esc(saved) + "</p>";
    html += '<p class="ip-hint">Only app versions that include switches follow these. Versions released before that ignore them.</p></div>';
    root.innerHTML = html;
    bind();
    bindMore();
    bindGroup();
  }

  function readImports() {
    STATES.forEach(function (s) {
      var box = root.querySelector('[data-sw-state="' + s[0] + '"]');
      var msg = root.querySelector('[data-sw-message="' + s[0] + '"]');
      var on = box ? box.checked : true;
      var text = msg ? msg.value.trim() : "";
      imports[s[0]] = { enabled: on, message: on ? text : (text || DEFAULT_PAUSE) };
      var listed = root.querySelector('[data-sw-listed="' + s[0] + '"]');
      if (listed && !listed.checked) imports[s[0]].hidden = true;
      var qr = root.querySelector('[data-sw-qr="' + s[0] + '"]');
      if (qr && !qr.checked) imports[s[0]].qr = false;
      var pdf = root.querySelector('[data-sw-pdf="' + s[0] + '"]');
      if (pdf && !pdf.checked) imports[s[0]].pdf = false;
      var beta = root.querySelector('[data-sw-beta="' + s[0] + '"]');
      if (beta && beta.checked !== betaDefault(s[0])) imports[s[0]].beta = beta.checked;
      var notice = root.querySelector('[data-sw-notice="' + s[0] + '"]');
      if (notice && notice.value.trim()) imports[s[0]].notice = notice.value.trim();
    });
  }

  function bind() {
    root.querySelectorAll("[data-sw-state], [data-sw-listed], [data-sw-qr], [data-sw-pdf], [data-sw-beta]").forEach(function (box) {
      box.onchange = function () {
        readImports();
        saved = "";
        render();
      };
    });
    var saveImports = root.querySelector('[data-sw="save-imports"]');
    if (saveImports) saveImports.onclick = function () {
      readImports();
      var paused = STATES.filter(function (s) { return imports[s[0]].enabled === false; }).map(function (s) { return s[1]; });
      var removed = STATES.filter(function (s) { return imports[s[0]].hidden === true; }).map(function (s) { return s[1]; });
      var question = paused.length
        ? "Pause imports for " + paused.join(", ") + "? Users on app versions with switches will see your message instead of importing."
        : "Turn imports on for every state?";
      if (removed.length) question += "\n\nRemoved from the app's state list: " + removed.join(", ") + ".";
      var extra = [];
      STATES.forEach(function (s) {
        var it = imports[s[0]];
        if (it.qr === false) extra.push(s[1] + ": QR scan paused");
        if (it.pdf === false) extra.push(s[1] + ": PDF upload paused");
        if (typeof it.beta === "boolean") extra.push(s[1] + (it.beta ? ": labeled BETA" : ": BETA label removed"));
        if (it.notice) extra.push(s[1] + ": notice shown");
      });
      if (extra.length) question += "\n\nOn app 5.3 and newer:\n" + extra.join("\n");
      if (!window.confirm(question)) return;
      var note = paused.length ? "Saved. Paused: " + paused.join(", ") + "." : "Saved. All states are on.";
      if (removed.length) note += " Removed from the list: " + removed.join(", ") + ".";
      save("imports", imports, note);
    };
    var saveMin = root.querySelector('[data-sw="save-min"]');
    if (saveMin) saveMin.onclick = function () {
      var version = root.querySelector('[data-sw="min-ios"]').value.trim();
      var android = root.querySelector('[data-sw="min-android"]').value.trim();
      var message = root.querySelector('[data-sw="min-message"]').value.trim();
      var shape = /^\d+(\.\d+){0,3}$/;
      if ((version && !shape.test(version)) || (android && !shape.test(android))) {
        error = "Write the version like 5.2.0.";
        render();
        return;
      }
      minVersion = { ios: version, android: android, message: message };
      var asked = [];
      if (version) asked.push("iPhone below " + version);
      if (android) asked.push("Android below " + android);
      save("min_version", minVersion, asked.length ? "Saved. Asked to update: " + asked.join(", ") + "." : "Saved. Nobody is asked to update.");
    };
  }

  function bindMore() {
    var saveReq = root.querySelector('[data-sw="save-req"]');
    if (saveReq) saveReq.onclick = function () {
      var ios = root.querySelector('[data-sw="req-ios"]').value.trim();
      var android = root.querySelector('[data-sw="req-android"]').value.trim();
      var message = root.querySelector('[data-sw="req-message"]').value.trim();
      var shape = /^\d+(\.\d+){0,3}$/;
      if ((ios && !shape.test(ios)) || (android && !shape.test(android))) {
        error = "Write the version like 5.2.0.";
        render();
        return;
      }
      var locked = [];
      if (ios) locked.push("iPhone below " + ios);
      if (android) locked.push("Android below " + android);
      var question = locked.length
        ? "Lock out " + locked.join(" and ") + " until they update?\n\nThose users will not be able to use Permit Path at all. Only continue if that version is already live in the store."
        : "Turn the required update off? Every version will be able to use the app.";
      if (!window.confirm(question)) return;
      requiredVersion = { ios: ios, android: android, message: message };
      save("required_version", requiredVersion, locked.length ? "Saved. Must update: " + locked.join(", ") + "." : "Saved. No update is required.");
    };
    var rating = root.querySelector('[data-sw="rating"]');
    if (rating) rating.onchange = function () {
      ratingOn = rating.checked;
      saved = "";
      render();
    };
    var savePaywall = root.querySelector('[data-sw="save-paywall"]');
    if (savePaywall) savePaywall.onclick = function () {
      var val = function (name) { return root.querySelector('[data-sw="' + name + '"]').value.trim(); };
      paywall = { banner: val("pw-banner"), headline: val("pw-headline"), body: val("pw-body"), free_waypoints: val("pw-free") };
      var out = { banner: paywall.banner, headline: paywall.headline, body: paywall.body };
      if (paywall.free_waypoints) {
        var n = Number(paywall.free_waypoints);
        if (!(n >= 1 && n <= 50) || Math.floor(n) !== n) {
          error = "Free waypoints must be a whole number from 1 to 50, or empty for 4.";
          render();
          return;
        }
        out.free_waypoints = n;
      }
      var said = [];
      if (out.banner) said.push("Banner: " + out.banner);
      if (out.headline) said.push("Headline: " + out.headline);
      if (out.body) said.push("Text: " + out.body);
      said.push("Free waypoints: " + (out.free_waypoints || 4));
      if (!window.confirm("Save this for every phone on app 5.3 or newer?\n\n" + said.join("\n"))) return;
      save("paywall", out, "Saved. " + said.join(". ") + ".");
    };
    var saveMapbox = root.querySelector('[data-sw="save-mapbox"]');
    if (saveMapbox) saveMapbox.onclick = function () {
      var next = {
        ios: root.querySelector('[data-sw="mapbox-ios"]').value.trim(),
        android: root.querySelector('[data-sw="mapbox-android"]').value.trim()
      };
      var shape = /^pk\.[A-Za-z0-9_-]{20,600}\.[A-Za-z0-9_-]{10,120}$/;
      var wrong = ["ios", "android"].filter(function (side) { return next[side] && !shape.test(next[side]); });
      mapboxKeys = next;
      if (wrong.length) {
        error = "That is not a public Mapbox key. It must start with pk. and be pasted whole. Never paste a secret key (sk.).";
        render();
        return;
      }
      // Mapbox's own key check: not a map request, not billed.
      var check = function (key) {
        if (!key) return Promise.resolve("empty");
        return fetch("https://api.mapbox.com/tokens/v2?access_token=" + encodeURIComponent(key)).then(function (r) { return r.json(); }).then(function (j) {
          return j && j.code === "TokenValid" && j.token && j.token.usage === "pk" ? "good" : "bad";
        }).catch(function () { return "unknown"; });
      };
      mapboxChecking = true;
      error = "";
      saved = "";
      render();
      Promise.all([check(next.ios), check(next.android)]).then(function (got) {
        mapboxChecking = false;
        if (got.indexOf("bad") >= 0) {
          error = "Mapbox says the " + (got[0] === "bad" ? "iPhone" : "Android") + " key is not valid. Nothing was saved.";
          render();
          return;
        }
        if (got.indexOf("unknown") >= 0) {
          error = "Mapbox could not be reached to check the key. Nothing was saved. Try again.";
          render();
          return;
        }
        var parts = [];
        parts.push(next.ios ? "iPhone: the new key" : "iPhone: the built-in key");
        parts.push(next.android ? "Android: the new key" : "Android: the built-in key");
        if (!window.confirm("Save this for every phone on app 5.3 or newer?\n\n" + parts.join("\n") + "\n\nPhones start using it the next time the app is started.")) { render(); return; }
        save("mapbox", next, "Saved. " + parts.join(". ") + ".");
      });
    };
    var saveRating = root.querySelector('[data-sw="save-rating"]');
    if (saveRating) saveRating.onclick = function () {
      var box = root.querySelector('[data-sw="rating"]');
      ratingOn = box ? box.checked : true;
      save("rating_prompt", { enabled: ratingOn }, ratingOn ? "Saved. The app asks for ratings." : "Saved. The app will not ask for ratings.");
    };
  }

  function save(key, value, note) {
    var client = api();
    if (!client || saving) return;
    saving = true;
    error = "";
    saved = "";
    render();
    client.post("/api/permitpath-config", { key: key, value: value }).then(function (res) {
      saving = false;
      if (!res.ok) error = (res.data && res.data.error) || "Could not save.";
      else saved = note;
      render();
    }).catch(function (err) {
      saving = false;
      error = (err && err.message) || "Could not save.";
      render();
    });
  }

  function load() {
    var client = api();
    if (!client) {
      error = "Sign in, then open Studio again so app switches can load.";
      render();
      return;
    }
    loading = true;
    error = "";
    saved = "";
    render();
    loadGroups();
    client.get("/api/permitpath-config").then(function (res) {
      loading = false;
      if (!res.ok) {
        error = (res.data && res.data.error) || "Could not load app switches.";
      } else {
        imports = {};
        minVersion = { ios: "", android: "", message: "" };
        requiredVersion = { ios: "", android: "", message: "" };
        ratingOn = true;
        mapboxKeys = { ios: "", android: "" };
        paywall = { headline: "", body: "", banner: "", free_waypoints: "" };
        ((res.data && res.data.rows) || []).forEach(function (row) {
          if (row.key === "paywall" && row.value && typeof row.value === "object") {
            paywall = { headline: String(row.value.headline || ""), body: String(row.value.body || ""), banner: String(row.value.banner || ""),
              free_waypoints: row.value.free_waypoints ? String(row.value.free_waypoints) : "" };
          }
          if (row.key === "mapbox" && row.value && typeof row.value === "object") {
            mapboxKeys = { ios: String(row.value.ios || ""), android: String(row.value.android || "") };
          }
          if (row.key === "imports" && row.value && typeof row.value === "object") imports = row.value;
          if (row.key === "required_version" && row.value && typeof row.value === "object") {
            requiredVersion = { ios: String(row.value.ios || ""), android: String(row.value.android || ""), message: String(row.value.message || "") };
          }
          if (row.key === "rating_prompt" && row.value && typeof row.value === "object") {
            ratingOn = row.value.enabled !== false;
          }
          if (row.key === "min_version" && row.value && typeof row.value === "object") {
            minVersion = { ios: String(row.value.ios || ""), android: String(row.value.android || ""), message: String(row.value.message || "") };
          }
        });
      }
      render();
    }).catch(function (err) {
      loading = false;
      error = (err && err.message) || "Could not load app switches.";
      render();
    });
  }

  window.STLAppSwitches = {
    mount: function (host) { root = host; load(); },
    shown: function () { load(); },
    unmount: function () { root = null; }
  };
})();
