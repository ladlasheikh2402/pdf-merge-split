/* ══════════════════════════════════════════════════════════════════
   protect.js — PDF Merge & Split copy protection (loaded on the page)

   What it does:
   - blocks right-click context menu (except inside text inputs,
     textareas, selects and content-editable fields, so paste still
     works)
   - blocks the usual DevTools / view-source shortcuts
     (F12, Ctrl+Shift+I/J/C/K, Ctrl+U, Ctrl+S, Mac Cmd+Opt+I/J)
   - stops text selection, copy/cut and image dragging outside
     editable fields (the tool's own Copy buttons use the clipboard
     API and are NOT affected)
   - a small console note for anyone who opens DevTools anyway

   Honest limit: this only deters casual copying. Any code sent
   to a browser can still be read with browser tools, extensions
   or a network inspector — no client-side script can truly hide
   it. Real protection would need server-side rendering, which a
   static Vercel site does not have. This file keeps the casual
   right-click / F12 route closed without breaking the app.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function isEditable(el) {
    return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' || !!el.isContentEditable);
  }

  /* Right-click: blocked everywhere except editable fields. */
  document.addEventListener('contextmenu', function (e) {
    if (!isEditable(e.target)) e.preventDefault();
  });

  /* DevTools / view-source / save shortcuts. */
  document.addEventListener('keydown', function (e) {
    if (isEditable(e.target)) return; /* typing mein kabhi block nahi */
    var k = (e.key || '').toLowerCase();
    var blocked =
      e.key === 'F12' ||
      ((e.ctrlKey || e.metaKey) && e.shiftKey && (k === 'i' || k === 'j' || k === 'c' || k === 'k')) ||
      ((e.ctrlKey || e.metaKey) && (k === 'u' || k === 's')) ||
      (e.metaKey && e.altKey && (k === 'i' || k === 'j'));
    if (blocked) e.preventDefault();
  });

  /* Selection + copy/cut + image drag (CSS bhi inject hoti hai). */
  var st = document.createElement('style');
  st.textContent =
    'html,body{-webkit-user-select:none!important;user-select:none!important}' +
    'input,textarea,select,[contenteditable]{-webkit-user-select:text!important;user-select:text!important}' +
    'img{-webkit-user-drag:none!important}';
  document.head.appendChild(st);
  document.addEventListener('selectstart', function (e) { if (!isEditable(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', function (e) {
    if (e.target && e.target.tagName === 'IMG') e.preventDefault();
  });
  document.addEventListener('copy', function (e) { if (!isEditable(e.target)) e.preventDefault(); });
  document.addEventListener('cut', function (e) { if (!isEditable(e.target)) e.preventDefault(); });

  /* Console note. */
  try {
    console.log('%cSheikh Ali · PDF Merge & Split', 'color:#059669;font-weight:bold;font-size:14px');
    console.log('%cThis tool is free to use — please don\'t copy its code.', 'color:#888');
  } catch (e) {}
})();

/* DevTools-open debugger trap: pauses inspection while DevTools is open.
   Harmless when DevTools is closed (debugger is a no-op there). */
(function () {
  'use strict';
  setInterval(function () {
    var t0 = performance.now();
    debugger;
    if (performance.now() - t0 > 120) {
      for (var i = 0; i < 20; i++) { debugger; }
    }
  }, 2000);
})();
