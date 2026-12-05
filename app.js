/* ══════════════════════════════════════════════════════════════════
   PDF Merge & Split by Sheikh Ali Ahmad (Ladla Sheikh) — app.js
   100% client-side. PDF work by the vendored pdf-lib library
   (pdf-lib.min.js); ZIP output by the vendored JSZip (jszip.min.js).
   All logic here is readable.
   ══════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, html) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  }
  function fmtSize(b) {
    if (b < 1024) return b + ' B';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    return (b / 1048576).toFixed(1) + ' MB';
  }
  function safeName(name, fallback) {
    name = (name || '').trim();
    if (!name) name = fallback;
    name = name.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim() || fallback;
    if (!/\.pdf$/i.test(name)) name += '.pdf';
    return name;
  }

  /* ── Toast ── */
  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  /* ── Error box ── */
  function showErr(msg) {
    var b = $('errBox');
    b.textContent = msg;
    b.hidden = false;
  }
  function clearErr() { $('errBox').hidden = true; }

  /* ── Theme toggle ── */
  (function () {
    var btn = $('themeBtn');
    if (!btn) return;
    function paint() {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      $('themeIco').className = dark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      $('themeTxt').textContent = dark ? 'Light' : 'Dark';
    }
    btn.addEventListener('click', function () {
      var next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('pms_theme', next); } catch (e) {}
      paint();
    });
    paint();
  })();

  /* ── Scroll progress + mobile drawer ── */
  window.addEventListener('scroll', function () {
    var h = document.documentElement;
    var max = h.scrollHeight - h.clientHeight;
    $('scrollBar').style.width = (max > 0 ? (h.scrollTop / max) * 100 : 0) + '%';
  }, { passive: true });

  (function () {
    var btn = $('pmsMenuBtn'), drawer = $('pmsDrawer'), overlay = $('pmsDrawerOverlay'), x = $('pmsDrawerX');
    function close() {
      drawer.classList.remove('open'); overlay.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
    }
    btn.addEventListener('click', function () {
      var open = drawer.classList.toggle('open');
      overlay.classList.toggle('open', open);
      btn.setAttribute('aria-expanded', String(open));
    });
    x.addEventListener('click', close);
    overlay.addEventListener('click', close);
    drawer.querySelectorAll('a.drawer-link').forEach(function (a) { a.addEventListener('click', close); });
  })();

  /* ── Mode tabs ── */
  var mode = 'merge';
  function setMode(m) {
    mode = m;
    $('tabMerge').classList.toggle('active', m === 'merge');
    $('tabSplit').classList.toggle('active', m === 'split');
    $('tabMerge').setAttribute('aria-selected', String(m === 'merge'));
    $('tabSplit').setAttribute('aria-selected', String(m === 'split'));
    $('mergePanel').hidden = m !== 'merge';
    $('splitPanel').hidden = m !== 'split';
    $('dzSub').textContent = m === 'merge'
      ? 'or click to browse — merge takes many files, split takes one'
      : 'or click to browse — split takes one PDF';
    clearErr();
  }
  $('tabMerge').addEventListener('click', function () { setMode('merge'); });
  $('tabSplit').addEventListener('click', function () { setMode('split'); });

  /* ── State ── */
  /* mergeFiles: [{name, size, bytes, pages}] in merge order */
  var mergeFiles = [];
  /* splitFile: {name, size, bytes, pages} | null */
  var splitFile = null;
  var splitSelected = {}; /* page number (1-based) -> true */
  var splitOut = 'zip';

  /* ── Download helper ── */
  function downloadBytes(bytes, filename, mime) {
    var blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime || 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  /* ── PDF validation: only real PDFs, opened by pdf-lib ── */
  function loadPdf(file) {
    return file.arrayBuffer().then(function (buf) {
      var bytes = new Uint8Array(buf);
      /* Quick magic check before pdf-lib does the heavy work. */
      if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3], bytes[4]) !== '%PDF-') {
        throw new Error('not-pdf');
      }
      return PDFLib.PDFDocument.load(bytes, { ignoreEncryption: false }).then(function (doc) {
        return { name: file.name, size: file.size, bytes: bytes, pages: doc.getPageCount() };
      });
    }).catch(function (err) {
      if (err && err.message === 'not-pdf') {
        throw new Error('"' + file.name + '" is not a PDF file. Please choose a file ending in .pdf.');
      }
      var msg = String((err && err.message) || err || '');
      if (/encrypt/i.test(msg)) {
        throw new Error('"' + file.name + '" is password-protected (encrypted). Please use an unlocked copy — locked PDFs cannot be opened in the browser.');
      }
      throw new Error('"' + file.name + '" could not be opened — it may be damaged or corrupt. Please try another file.');
    });
  }

  /* ══════════════ MERGE ══════════════ */
  var mergeList = $('mergeList');

  function renderMerge() {
    mergeList.innerHTML = '';
    var total = 0;
    mergeFiles.forEach(function (f, i) {
      total += f.pages;
      var li = el('li', 'file-row');
      li.draggable = true;
      li.dataset.idx = String(i);
      li.appendChild(el('span', 'grip', '<i class="fa-solid fa-grip-vertical" aria-hidden="true"></i>'));
      li.appendChild(el('span', 'pos', String(i + 1)));
      li.appendChild(el('span', 'fr-ico', '<i class="fa-solid fa-file-pdf" aria-hidden="true"></i>'));
      var info = el('div', 'fr-info');
      info.appendChild(el('b', null, ''));
      info.lastChild.textContent = f.name;
      info.appendChild(el('span', null, fmtSize(f.size) + ' · ' + f.pages + (f.pages === 1 ? ' page' : ' pages')));
      li.appendChild(info);
      li.appendChild(el('span', 'fr-pages', f.pages + (f.pages === 1 ? ' page' : ' pages')));
      var mv = el('span', 'fr-move');
      var up = el('button', null, '<i class="fa-solid fa-chevron-up" aria-hidden="true"></i>');
      up.type = 'button'; up.setAttribute('aria-label', 'Move up');
      up.disabled = i === 0;
      up.addEventListener('click', function () { moveMerge(i, -1); });
      var dn = el('button', null, '<i class="fa-solid fa-chevron-down" aria-hidden="true"></i>');
      dn.type = 'button'; dn.setAttribute('aria-label', 'Move down');
      dn.disabled = i === mergeFiles.length - 1;
      dn.addEventListener('click', function () { moveMerge(i, 1); });
      mv.appendChild(up); mv.appendChild(dn);
      li.appendChild(mv);
      var del = el('button', 'fr-del', '<i class="fa-solid fa-xmark" aria-hidden="true"></i>');
      del.type = 'button'; del.setAttribute('aria-label', 'Remove ' + f.name);
      del.addEventListener('click', function () { mergeFiles.splice(i, 1); renderMerge(); });
      li.appendChild(del);
      /* Drag reorder */
      li.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('text/plain', String(i));
        e.dataTransfer.effectAllowed = 'move';
        li.classList.add('dragging');
      });
      li.addEventListener('dragend', function () { li.classList.remove('dragging'); });
      li.addEventListener('dragover', function (e) { e.preventDefault(); li.classList.add('drag-over'); });
      li.addEventListener('dragleave', function () { li.classList.remove('drag-over'); });
      li.addEventListener('drop', function (e) {
        e.preventDefault();
        li.classList.remove('drag-over');
        var from = parseInt(e.dataTransfer.getData('text/plain'), 10);
        if (isNaN(from) || from === i) return;
        var item = mergeFiles.splice(from, 1)[0];
        mergeFiles.splice(i, 0, item);
        renderMerge();
      });
      mergeList.appendChild(li);
    });
    $('mergeEmpty').hidden = mergeFiles.length > 0;
    $('mergeCount').textContent = mergeFiles.length + (mergeFiles.length === 1 ? ' file' : ' files');
    $('mergeSummary').textContent = mergeFiles.length + (mergeFiles.length === 1 ? ' file' : ' files') + ' · ' + total + (total === 1 ? ' page' : ' pages');
    $('mergeGo').disabled = mergeFiles.length < 2;
  }

  function moveMerge(i, dir) {
    var j = i + dir;
    if (j < 0 || j >= mergeFiles.length) return;
    var tmp = mergeFiles[i]; mergeFiles[i] = mergeFiles[j]; mergeFiles[j] = tmp;
    renderMerge();
  }

  $('mergeClear').addEventListener('click', function () {
    mergeFiles = [];
    renderMerge();
    toast('Cleared');
  });

  function setBusy(on, text) {
    $('busy').hidden = !on;
    if (text) $('busyText').textContent = text;
  }

  $('mergeGo').addEventListener('click', function () {
    if (mergeFiles.length < 2) { toast('Add at least two PDFs to merge.'); return; }
    setBusy(true, 'Merging ' + mergeFiles.length + ' PDFs…');
    PDFLib.PDFDocument.create().then(function (out) {
      var chain = Promise.resolve();
      mergeFiles.forEach(function (f) {
        chain = chain.then(function () {
          return PDFLib.PDFDocument.load(f.bytes).then(function (src) {
            return out.copyPages(src, src.getPageIndices()).then(function (pages) {
              pages.forEach(function (p) { out.addPage(p); });
            });
          });
        });
      });
      return chain.then(function () { return out.save(); });
    })
      .then(function (bytes) {
        downloadBytes(bytes, safeName($('mergeName').value, 'merged.pdf'));
        toast('Merged PDF downloaded');
      })
      .catch(function (err) {
        showErr('Merging failed: ' + (err && err.message ? err.message : err));
      })
      .finally(function () { setBusy(false); });
  });

  /* ══════════════ SPLIT ══════════════ */
  var pageGrid = $('pageGrid');

  function renderSplit() {
    var has = !!splitFile;
    $('splitFile').hidden = !has;
    $('splitEmpty').hidden = has;
    $('splitBody').hidden = !has;
    if (!has) {
      $('splitCount').textContent = 'no file';
      return;
    }
    $('splitFileName').textContent = splitFile.name;
    $('splitFileMeta').textContent = fmtSize(splitFile.size) + ' · ' + splitFile.pages + (splitFile.pages === 1 ? ' page' : ' pages');
    $('splitCount').textContent = splitFile.pages + (splitFile.pages === 1 ? ' page' : ' pages');
    /* Page grid */
    pageGrid.innerHTML = '';
    for (var p = 1; p <= splitFile.pages; p++) {
      (function (page) {
        var b = el('button', 'pg' + (splitSelected[page] ? ' sel' : ''), '<i class="fa-regular fa-file-lines" aria-hidden="true"></i><b>' + page + '</b>');
        b.type = 'button';
        b.setAttribute('aria-label', 'Page ' + page + (splitSelected[page] ? ', selected' : ''));
        b.addEventListener('click', function () {
          if (splitSelected[page]) delete splitSelected[page]; else splitSelected[page] = true;
          syncSplitSelection();
        });
        pageGrid.appendChild(b);
      })(p);
    }
    syncSplitSelection();
  }

  function selectedPages() {
    return Object.keys(splitSelected).map(Number).sort(function (a, b) { return a - b; });
  }

  function syncSplitSelection() {
    var sel = selectedPages();
    Array.prototype.forEach.call(pageGrid.children, function (b, i) {
      b.classList.toggle('sel', !!splitSelected[i + 1]);
    });
    $('selCount').textContent = sel.length + ' selected';
    $('splitSummary').textContent = sel.length + (sel.length === 1 ? ' page' : ' pages') + ' selected';
    $('splitGo').disabled = sel.length === 0;
    /* Keep the range box in sync with the grid (only when ranges are empty or fully match). */
    var ranges = parseRanges($('rangeInput').value);
    if (ranges.error) { renderRangeChips(ranges); return; }
    var fromRanges = [];
    ranges.ranges.forEach(function (r) { for (var p = r.from; p <= r.to; p++) fromRanges.push(p); });
    var same = fromRanges.length === sel.length && fromRanges.every(function (p, i) { return p === sel[i]; });
    if (!same && sel.length > 0) {
      /* Compact the selection into ranges, e.g. 1-3, 5. */
      var out = [], start = sel[0], prev = sel[0];
      for (var i = 1; i <= sel.length; i++) {
        if (i < sel.length && sel[i] === prev + 1) { prev = sel[i]; continue; }
        out.push(start === prev ? String(start) : start + '-' + prev);
        if (i < sel.length) { start = prev = sel[i]; }
      }
      $('rangeInput').value = out.join(', ');
    }
    renderRangeChips(parseRanges($('rangeInput').value));
  }

  /* Parse "1-3, 5, 7-9" -> {ranges:[{from,to}], error:string|null} */
  function parseRanges(text) {
    var ranges = [];
    var error = null;
    var parts = String(text || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length === 0) return { ranges: ranges, error: null };
    var max = splitFile ? splitFile.pages : 0;
    for (var i = 0; i < parts.length; i++) {
      var m = parts[i].match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (!m) { error = 'Could not read "' + parts[i] + '" — use numbers like 1-3, 5, 7-9.'; break; }
      var from = parseInt(m[1], 10), to = m[2] ? parseInt(m[2], 10) : from;
      if (from < 1 || to < 1 || from > to) { error = '"' + parts[i] + '" is not a valid range.'; break; }
      if (max && to > max) { error = 'Page ' + to + ' is past the end — this PDF has ' + max + (max === 1 ? ' page' : ' pages') + '.'; break; }
      ranges.push({ from: from, to: to });
    }
    return { ranges: ranges, error: error };
  }

  function renderRangeChips(parsed) {
    var box = $('rangeChips');
    box.innerHTML = '';
    if (parsed.error) {
      box.appendChild(el('span', 'range-chip bad', ''));
      box.lastChild.textContent = parsed.error;
      return;
    }
    parsed.ranges.forEach(function (r) {
      var c = el('span', 'range-chip', '');
      c.textContent = r.from === r.to ? 'Page ' + r.from : 'Pages ' + r.from + '–' + r.to;
      box.appendChild(c);
    });
  }

  $('rangeInput').addEventListener('input', function () {
    var parsed = parseRanges($('rangeInput').value);
    renderRangeChips(parsed);
    if (!parsed.error) {
      splitSelected = {};
      parsed.ranges.forEach(function (r) { for (var p = r.from; p <= r.to; p++) splitSelected[p] = true; });
      syncSplitSelection();
    }
  });

  $('selAll').addEventListener('click', function () {
    if (!splitFile) return;
    for (var p = 1; p <= splitFile.pages; p++) splitSelected[p] = true;
    syncSplitSelection();
  });
  $('selNone').addEventListener('click', function () {
    splitSelected = {};
    $('rangeInput').value = '';
    renderRangeChips({ ranges: [], error: null });
    syncSplitSelection();
  });

  $('splitRemove').addEventListener('click', function () {
    splitFile = null;
    splitSelected = {};
    $('rangeInput').value = '';
    renderRangeChips({ ranges: [], error: null });
    renderSplit();
  });

  $('splitOutSeg').addEventListener('click', function (e) {
    var b = e.target.closest('.seg-btn');
    if (!b) return;
    splitOut = b.dataset.out;
    Array.prototype.forEach.call($('splitOutSeg').children, function (x) { x.classList.toggle('active', x === b); });
    $('splitName').value = splitOut === 'zip' ? 'split.zip' : 'split.pdf';
  });

  $('splitGo').addEventListener('click', function () {
    if (!splitFile) return;
    var parsed = parseRanges($('rangeInput').value);
    if (parsed.error) { showErr(parsed.error); return; }
    var sel = selectedPages();
    if (sel.length === 0) { toast('Pick some pages first.'); return; }
    clearErr();
    setBusy(true, 'Splitting…');
    PDFLib.PDFDocument.load(splitFile.bytes).then(function (src) {
      if (splitOut === 'one') {
        return PDFLib.PDFDocument.create().then(function (out) {
          return out.copyPages(src, sel.map(function (p) { return p - 1; })).then(function (pages) {
            pages.forEach(function (p) { out.addPage(p); });
            return out.save();
          });
        }).then(function (bytes) {
          downloadBytes(bytes, safeName($('splitName').value, 'split.pdf'));
          toast('Split PDF downloaded');
        });
      }
      /* ZIP: one PDF per range (or per selected page if no ranges typed). */
      var groups = parsed.ranges.length ? parsed.ranges.map(function (r) {
        var arr = [];
        for (var p = r.from; p <= r.to; p++) arr.push(p);
        return { label: r.from === r.to ? 'page-' + r.from : 'pages-' + r.from + '-' + r.to, pages: arr };
      }) : sel.map(function (p) { return { label: 'page-' + p, pages: [p] }; });
      var zip = new JSZip();
      var chain = Promise.resolve();
      groups.forEach(function (g) {
        chain = chain.then(function () {
          return PDFLib.PDFDocument.create().then(function (out) {
            return out.copyPages(src, g.pages.map(function (p) { return p - 1; })).then(function (pages) {
              pages.forEach(function (p) { out.addPage(p); });
              return out.save();
            });
          }).then(function (bytes) {
            zip.file(g.label + '.pdf', bytes);
          });
        });
      });
      return chain.then(function () { return zip.generateAsync({ type: 'blob' }); })
        .then(function (blob) {
          var zipName = ($('splitName').value || '').trim().replace(/\.(pdf|zip)$/i, '').replace(/[\\/:*?"<>|]/g, '') || 'split';
          downloadBytes(blob, zipName + '.zip', 'application/zip');
          toast('ZIP downloaded — ' + groups.length + (groups.length === 1 ? ' PDF' : ' PDFs') + ' inside');
        });
    }).catch(function (err) {
      showErr('Splitting failed: ' + (err && err.message ? err.message : err));
    }).finally(function () { setBusy(false); });
  });

  /* ══════════════ UPLOAD (drop zone + browse) ══════════════ */
  var dz = $('dropZone'), input = $('fileInput');

  dz.addEventListener('click', function (e) {
    if (e.target === input) return;
    input.click();
  });
  dz.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); }
  });
  ['dragenter', 'dragover'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add('dragover'); });
  });
  ['dragleave', 'drop'].forEach(function (ev) {
    dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove('dragover'); });
  });
  dz.addEventListener('drop', function (e) {
    handleFiles(e.dataTransfer.files);
  });
  input.addEventListener('change', function () {
    handleFiles(input.files);
    input.value = '';
  });

  function handleFiles(fileList) {
    var files = Array.prototype.slice.call(fileList || []);
    if (!files.length) return;
    clearErr();
    var nonPdf = files.filter(function (f) { return !/\.pdf$/i.test(f.name) && f.type !== 'application/pdf'; });
    if (nonPdf.length) {
      showErr('Only PDF files are accepted — "' + nonPdf[0].name + '" is not a PDF.');
      files = files.filter(function (f) { return f !== nonPdf[0] && (/\.pdf$/i.test(f.name) || f.type === 'application/pdf'); });
      if (!files.length) return;
    }
    setBusy(true, 'Reading PDF' + (files.length > 1 ? 's' : '') + '…');
    var chain = Promise.resolve();
    var errors = [];
    files.forEach(function (file) {
      chain = chain.then(function () {
        return loadPdf(file).then(function (pdf) {
          if (mode === 'merge') {
            mergeFiles.push(pdf);
          } else {
            if (splitFile) errors.push('Split takes one PDF — "' + pdf.name + '" replaced "' + splitFile.name + '".');
            splitFile = pdf;
            splitSelected = {};
            $('rangeInput').value = '';
            renderRangeChips({ ranges: [], error: null });
          }
        }).catch(function (err) { errors.push(err.message); });
      });
    });
    chain.then(function () {
      renderMerge();
      renderSplit();
      if (errors.length) showErr(errors.join(' '));
      else if (files.length) toast(files.length === 1 ? 'PDF added' : files.length + ' PDFs added');
    }).finally(function () { setBusy(false); });
  }

  /* ══════════════ PWA INSTALL POPUP + HEADER BUTTON ══════════════
     Visit rule (final): if the app is NOT installed, the popup shows
     on loads 1-2, hides 3-6, shows 7-8, hides 9-12, then repeats.
     Installed (standalone / appinstalled) => never show. "Not now"
     snoozes 7 days. Once per session. */
  (function () {
    var dip = null;
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
    var modal = $('pwaModal'), headerBtn = $('pmsInstallBtn');

    function installedFlag() {
      try { return localStorage.getItem('pms_installed') === '1'; } catch (e) { return false; }
    }
    function dismissed() {
      try { return Date.now() - (+localStorage.getItem('pms_install_dismissed') || 0) < 6048e5; } catch (e) { return false; }
    }
    function updateHeaderBtn() {
      if (!headerBtn) return;
      /* Hide with visibility, NOT display:none: the button must keep its
         place in the header so the theme button / hamburger do not slide
         into its spot and leave a gap. The `hidden` attribute is always
         removed — visibility does the job. */
      headerBtn.hidden = false;
      headerBtn.classList.toggle('pms-reserve', !!(standalone || installedFlag() || (!dip && !ios)));
    }

    /* Count this load (only when NOT installed). */
    var visits = 0;
    try {
      if (!standalone && !installedFlag()) {
        visits = (parseInt(localStorage.getItem('pms_install_visits') || '0', 10) || 0) + 1;
        localStorage.setItem('pms_install_visits', String(visits));
      }
    } catch (e) { visits = 0; }

    function openModal(force) {
      if (!modal) return;
      if (!force) {
        if (standalone || installedFlag()) return;
        if (((visits - 1) % 6) >= 2) return; /* loads 1-2 show, 3-6 hide, 7-8 show... */
        if (dismissed()) return;
        try { if (sessionStorage.getItem('pms_pwa_shown')) return; } catch (e) {}
      }
      try { sessionStorage.setItem('pms_pwa_shown', '1'); } catch (e) {}
      var manual = ios || !dip;
      $('pwaIos').hidden = !ios;
      $('pwaInstall').innerHTML = manual ? 'Got it' : '<i class="fas fa-download"></i><span>Install app</span>';
      modal.hidden = false;
      requestAnimationFrame(function () { modal.classList.add('open'); });
    }
    function closeModal() {
      if (!modal) return;
      modal.classList.remove('open');
      setTimeout(function () { modal.hidden = true; }, 300);
    }
    /* Manual bypass (also for testing): opens the popup ignoring the
       visit cycle and the 7-day snooze. */
    window.__pmsShowInstall = function () {
      try { sessionStorage.removeItem('pms_pwa_shown'); localStorage.removeItem('pms_install_dismissed'); } catch (e) {}
      openModal(true);
    };
    $('pwaLater').addEventListener('click', function () {
      try { localStorage.setItem('pms_install_dismissed', String(Date.now())); } catch (e) {}
      closeModal();
    });
    $('pwaX').addEventListener('click', closeModal);
    modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
    headerBtn.addEventListener('click', function () { openModal(true); });
    var drawerInstall = $('pmsDrawerInstall');
    if (drawerInstall) drawerInstall.addEventListener('click', function () { openModal(true); });
    $('pwaInstall').addEventListener('click', function () {
      if (ios || !dip) { closeModal(); return; } /* manual mode: just close */
      var p = dip; dip = null;
      closeModal();
      try {
        p.prompt();
        var ch = p.userChoice && p.userChoice.catch(function () { return null; });
        if (ch && ch.then) ch.then(function (r) { if (r && r.outcome === 'accepted') toast('App installed ✦'); });
      } catch (e) { /* prompt unavailable — browser menu still works */ }
      updateHeaderBtn();
    });
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      dip = e;
      updateHeaderBtn();
      setTimeout(function () { openModal(false); }, 1200);
    });
    /* No Chrome prompt (e.g. iOS): still offer the manual steps, once. */
    if (ios && !standalone) setTimeout(function () { openModal(false); }, 6000);
    window.addEventListener('appinstalled', function () {
      try { localStorage.setItem('pms_installed', '1'); } catch (e) {}
      closeModal();
      updateHeaderBtn();
      toast('App installed ✦');
    });
    updateHeaderBtn();
  })();

  /* ── Service worker ── */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () { /* offline use is a bonus, not a blocker */ });
    });
  }

  /* First render. */
  renderMerge();
  renderSplit();
})();
