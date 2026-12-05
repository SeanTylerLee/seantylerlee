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
    ["ok", "Oklahoma (beta)"],
    ["la", "Louisiana (beta)"]
  ];
  var DEFAULT_PAUSE = "Imports for this state are paused while we fix a problem. Please try again later.";

  var imports = {};
  var minVersion = { ios: "", android: "", message: "" };
  var requiredVersion = { ios: "", android: "", message: "" };
  var ratingOn = true;
  var DEFAULT_REQUIRED = "An update is required to use Permit Path.";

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
    return (
      '<div class="sw-row">' +
        '<label class="sw-toggle"><input type="checkbox" data-sw-state="' + code + '"' + (on ? " checked" : "") + " /> " +
          "<strong>" + esc(name) + "</strong><span>" + (on ? "Imports on" : "Paused") + "</span></label>" +
        '<input type="text" class="sw-message" data-sw-message="' + code + '" maxlength="240" placeholder="Message shown while paused" value="' + esc(item.message || "") + '"' + (on ? " disabled" : "") + " />" +
      "</div>"
    );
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
      '<p class="ip-hint">Turn a state off to pause its imports. Users who pick that state see your message instead of the import screen. Phones pick up a change the next time the app is opened or brought to the front.</p>';
    STATES.forEach(function (s) { html += stateRow(s[0], s[1]); });
    html += '<div class="ip-compose-row"><button type="button" class="btn btn-primary" data-sw="save-imports"' + (saving ? " disabled" : "") + ">Save import switches</button></div>";
    html += "</section>";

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
    if (saved) html += '<p class="ip-ok">' + esc(saved) + "</p>";
    html += '<p class="ip-hint">Only app versions that include switches follow these. Versions released before that ignore them.</p></div>';
    root.innerHTML = html;
    bind();
    bindMore();
  }

  function readImports() {
    STATES.forEach(function (s) {
      var box = root.querySelector('[data-sw-state="' + s[0] + '"]');
      var msg = root.querySelector('[data-sw-message="' + s[0] + '"]');
      var on = box ? box.checked : true;
      var text = msg ? msg.value.trim() : "";
      imports[s[0]] = { enabled: on, message: on ? text : (text || DEFAULT_PAUSE) };
    });
  }

  function bind() {
    root.querySelectorAll("[data-sw-state]").forEach(function (box) {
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
      var question = paused.length
        ? "Pause imports for " + paused.join(", ") + "? Users on app versions with switches will see your message instead of importing."
        : "Turn imports on for every state?";
      if (!window.confirm(question)) return;
      save("imports", imports, paused.length ? "Saved. Paused: " + paused.join(", ") + "." : "Saved. All states are on.");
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
    client.get("/api/permitpath-config").then(function (res) {
      loading = false;
      if (!res.ok) {
        error = (res.data && res.data.error) || "Could not load app switches.";
      } else {
        imports = {};
        minVersion = { ios: "", android: "", message: "" };
        requiredVersion = { ios: "", android: "", message: "" };
        ratingOn = true;
        ((res.data && res.data.rows) || []).forEach(function (row) {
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
