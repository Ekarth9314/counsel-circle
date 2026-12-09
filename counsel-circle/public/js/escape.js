// Output-encoding helpers. Every piece of user-controlled data that goes
// into an HTML template string must pass through one of these.
(function () {
  const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };

  // HTML text and quoted attribute values: <p>${esc(x)}</p>, title="${esc(x)}"
  window.esc = function (value) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"'`]/g, ch => map[ch]);
  };

  // A string argument inside an inline handler: onclick="fn(${jsArg(x)})".
  // Two layers run here: the HTML parser decodes entities first, then the JS
  // engine parses the result. JSON.stringify makes a valid JS string literal,
  // esc() then protects it while it sits inside the HTML attribute.
  window.jsArg = function (value) {
    const s = value === null || value === undefined ? '' : String(value);
    return window.esc(JSON.stringify(s).replace(/</g, '\u003c'));
  };
})();
