(function () {
  'use strict';

  if (window.__hivekanbanMcpBridgeInstalled) return;
  window.__hivekanbanMcpBridgeInstalled = true;

  var SOURCE = 'hivekanban-mcp-bridge';
  var HOST_SOURCE = 'hivekanban-mcp-bridge-host';
  var MAX_LOGS = 200;

  var consoleEntries = [];
  var networkErrors = [];
  var refMap = new Map();
  var agentActive = false;
  var userTookOver = false;
  var cursorEl = null;
  var cursorHideTimer = null;

  function nowMs() {
    return Date.now();
  }

  function pushConsole(level, text) {
    if (consoleEntries.length >= MAX_LOGS) {
      consoleEntries.shift();
    }
    consoleEntries.push({
      level: level,
      text: String(text || ''),
      timestamp_ms: nowMs(),
    });
  }

  function pushNetworkError(url, method, status, errorText) {
    if (networkErrors.length >= MAX_LOGS) {
      networkErrors.shift();
    }
    networkErrors.push({
      url: String(url || ''),
      method: method ? String(method) : null,
      status: typeof status === 'number' ? status : null,
      error_text: errorText ? String(errorText) : null,
      timestamp_ms: nowMs(),
    });
  }

  function serializeArg(arg) {
    if (arg === null) return 'null';
    if (arg === undefined) return 'undefined';
    if (typeof arg === 'string') return arg;
    if (arg instanceof Error) return arg.stack || arg.message || String(arg);
    try {
      return JSON.stringify(arg);
    } catch (e) {
      return String(arg);
    }
  }

  // Install console & error listeners early in <head>
  ['log', 'info', 'warn', 'error'].forEach(function (level) {
    var orig = console[level];
    if (typeof orig !== 'function') return;
    console[level] = function () {
      try {
        var parts = [];
        for (var i = 0; i < arguments.length; i++) {
          parts.push(serializeArg(arguments[i]));
        }
        pushConsole(level, parts.join(' '));
        if (level === 'error') emitStatus();
      } catch (_) {}
      return orig.apply(this, arguments);
    };
  });

  window.addEventListener('error', function (event) {
    var msg = event && event.message ? event.message : 'Uncaught error';
    pushConsole('error', msg);
    emitStatus();
  });

  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason ? serializeArg(event.reason) : 'Unhandled rejection';
    pushConsole('error', reason);
    emitStatus();
  });

  // Intercept fetch errors >= 400
  if (typeof window.fetch === 'function') {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var method = (init && init.method) || (input && input.method) || 'GET';
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      return origFetch(input, init).then(
        function (res) {
          if (res && res.status >= 400) {
            pushNetworkError(res.url || url, method, res.status, res.statusText || 'HTTP Error');
            emitStatus();
          }
          return res;
        },
        function (err) {
          pushNetworkError(url, method, null, err && err.message ? err.message : 'Fetch failed');
          emitStatus();
          throw err;
        }
      );
    };
  }

  // Intercept XMLHttpRequest errors
  if (typeof XMLHttpRequest === 'function') {
    var origOpen = XMLHttpRequest.prototype.open;
    var origSend = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__hdMethod = method;
      this.__hdUrl = url;
      return origOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var xhr = this;
      xhr.addEventListener('loadend', function () {
        if (xhr.status >= 400) {
          pushNetworkError(xhr.responseURL || xhr.__hdUrl, xhr.__hdMethod || 'GET', xhr.status, xhr.statusText || 'XHR Error');
          emitStatus();
        } else if (xhr.status === 0 && xhr.__hdUrl) {
          pushNetworkError(xhr.__hdUrl, xhr.__hdMethod || 'GET', null, 'Network error');
          emitStatus();
        }
      });
      return origSend.apply(this, arguments);
    };
  }

  function postToParent(payload) {
    try {
      window.parent.postMessage(Object.assign({ source: SOURCE }, payload), '*');
    } catch (_) {}
  }

  function consoleErrorCount() {
    var count = 0;
    for (var i = 0; i < consoleEntries.length; i++) {
      if (consoleEntries[i].level === 'error') count++;
    }
    return count;
  }

  function emitStatus(activeOverride) {
    var active = typeof activeOverride === 'boolean' ? activeOverride : true;
    postToParent({
      type: 'bridge_status',
      active: active,
      url: location.href,
      title: document.title || '',
      viewport_width: window.innerWidth || 1280,
      viewport_height: window.innerHeight || 800,
      console_error_count: consoleErrorCount(),
      network_error_count: networkErrors.length,
      agent_active: agentActive,
      user_took_over: userTookOver,
    });
  }

  function ensureCursor() {
    if (cursorEl && document.documentElement.contains(cursorEl)) return cursorEl;
    if (!document.body) return null;
    cursorEl = document.createElement('div');
    cursorEl.id = '__hd_agent_cursor';
    cursorEl.style.cssText =
      'position:fixed;top:0;left:0;z-index:2147483647;pointer-events:none;opacity:0;' +
      'transform:translate3d(-100px,-100px,0);transition:transform 140ms cubic-bezier(0.22,1,0.36,1),opacity 180ms;' +
      'display:inline-flex;align-items:center;gap:5px;padding:3px 9px;border-radius:9999px;' +
      'background:#ea580c;color:#fff;font:600 11px/1.2 -apple-system,BlinkMacSystemFont,sans-serif;' +
      'box-shadow:0 4px 12px rgba(0,0,0,0.35);white-space:nowrap;';
    cursorEl.innerHTML = '<span style="width:6px;height:6px;border-radius:50%;background:#fff;display:inline-block"></span><span id="__hd_agent_cursor_label">Agent</span>';
    document.body.appendChild(cursorEl);
    return cursorEl;
  }

  function showCursor(x, y, label) {
    var el = ensureCursor();
    if (!el) return;
    var labelEl = el.querySelector('#__hd_agent_cursor_label');
    if (labelEl) labelEl.textContent = label || 'Agent';
    el.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)';
    el.style.opacity = '1';
    if (cursorHideTimer) clearTimeout(cursorHideTimer);
    cursorHideTimer = setTimeout(function () {
      if (cursorEl) cursorEl.style.opacity = '0';
    }, 2200);
  }

  // Detect real human input when agent is active -> pause agent automation
  function onUserInput(e) {
    if (!e || !e.isTrusted) return;
    if (agentActive && !userTookOver) {
      userTookOver = true;
      emitStatus(true);
    }
  }
  window.addEventListener('mousedown', onUserInput, true);
  window.addEventListener('keydown', onUserInput, true);

  function buildSnapshot() {
    refMap.clear();
    var selector = [
      'a[href]',
      'button',
      'input:not([type="hidden"])',
      'textarea',
      'select',
      'summary',
      '[role="button"]',
      '[role="link"]',
      '[role="tab"]',
      '[role="checkbox"]',
      '[role="menuitem"]',
      '[contenteditable="true"]',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',');
    var nodes = document.querySelectorAll(selector);
    var elements = [];
    var counter = 0;

    for (var i = 0; i < nodes.length && elements.length < 150; i++) {
      var el = nodes[i];
      if (!el || el.id === '__hd_agent_cursor') continue;
      var style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      var rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;

      counter++;
      var refId = '@e' + counter;
      refMap.set(refId, el);

      var role = el.getAttribute('role') || el.tagName.toLowerCase();
      var label =
        el.getAttribute('aria-label') ||
        el.getAttribute('title') ||
        (el.innerText || el.textContent || '').trim().slice(0, 80) ||
        el.getAttribute('name') ||
        '';
      var placeholder = el.getAttribute('placeholder') || null;
      var value =
        typeof el.value === 'string'
          ? el.value.slice(0, 80)
          : el.isContentEditable
            ? (el.textContent || '').slice(0, 80)
            : null;

      elements.push({
        ref_id: refId,
        tag: el.tagName.toLowerCase(),
        role: role,
        label: label,
        placeholder: placeholder,
        value: value,
        x: Math.round((rect.left + rect.width / 2) * 10) / 10,
        y: Math.round((rect.top + rect.height / 2) * 10) / 10,
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      });
    }

    return {
      url: location.href,
      title: document.title || '',
      viewport_width: window.innerWidth || 1280,
      viewport_height: window.innerHeight || 800,
      elements: elements,
    };
  }

  function resolveTarget(target) {
    if (!target) throw new Error('Target selector or @ref is required');
    var el = null;
    if (String(target).startsWith('@')) {
      el = refMap.get(String(target)) || null;
    }
    if (!el) {
      el = document.querySelector(String(target));
    }
    if (!el) {
      throw new Error('Element not found for target: ' + target);
    }
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    }
    var rect = el.getBoundingClientRect();
    return {
      el: el,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  }

  function assertNotTakenOver() {
    if (userTookOver) {
      throw new Error('User took over browser control');
    }
  }

  function setNativeValue(el, value) {
    var proto =
      el.tagName === 'TEXTAREA'
        ? window.HTMLTextAreaElement && window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement && window.HTMLInputElement.prototype;
    var descriptor = proto && Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor && typeof descriptor.set === 'function') {
      descriptor.set.call(el, value);
    } else if ('value' in el) {
      el.value = value;
    } else if (el.isContentEditable) {
      el.textContent = value;
    }
  }

  function dispatchClick(el, x, y) {
    var opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, view: window };
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
    }
    el.dispatchEvent(new MouseEvent('mousedown', opts));
    el.dispatchEvent(new MouseEvent('mouseup', opts));
    if (typeof el.click === 'function') {
      el.click();
    } else {
      el.dispatchEvent(new MouseEvent('click', opts));
    }
  }

  function safeJson(val) {
    try {
      return JSON.parse(JSON.stringify(val === undefined ? null : val));
    } catch (_) {
      return String(val);
    }
  }

  async function handleRpc(payload) {
    var action = payload && payload.action;
    if (action === 'snapshot') {
      agentActive = true;
      emitStatus(true);
      return buildSnapshot();
    }
    if (action === 'click') {
      assertNotTakenOver();
      agentActive = true;
      var c = resolveTarget(payload.target);
      showCursor(c.x, c.y, 'Click');
      dispatchClick(c.el, c.x, c.y);
      emitStatus(true);
      return { x: c.x, y: c.y };
    }
    if (action === 'hover') {
      assertNotTakenOver();
      agentActive = true;
      var h = resolveTarget(payload.target);
      showCursor(h.x, h.y, 'Hover');
      var opts = { bubbles: true, cancelable: true, clientX: h.x, clientY: h.y, view: window };
      if (typeof PointerEvent === 'function') {
        h.el.dispatchEvent(new PointerEvent('pointerover', opts));
      }
      h.el.dispatchEvent(new MouseEvent('mouseover', opts));
      h.el.dispatchEvent(new MouseEvent('mousemove', opts));
      emitStatus(true);
      return { x: h.x, y: h.y };
    }
    if (action === 'type') {
      assertNotTakenOver();
      agentActive = true;
      var t = resolveTarget(payload.target);
      showCursor(t.x, t.y, 'Type');
      if (typeof t.el.focus === 'function') t.el.focus();
      setNativeValue(t.el, String(payload.text || ''));
      t.el.dispatchEvent(new Event('input', { bubbles: true }));
      t.el.dispatchEvent(new Event('change', { bubbles: true }));
      if (payload.submit) {
        t.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
        t.el.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', bubbles: true }));
        if (t.el.form && typeof t.el.form.requestSubmit === 'function') {
          t.el.form.requestSubmit();
        }
      }
      emitStatus(true);
      return { ok: true };
    }
    if (action === 'press_key') {
      assertNotTakenOver();
      agentActive = true;
      var targetEl = document.activeElement || document.body || document.documentElement;
      var key = String(payload.key || '');
      targetEl.dispatchEvent(new KeyboardEvent('keydown', { key: key, bubbles: true }));
      targetEl.dispatchEvent(new KeyboardEvent('keyup', { key: key, bubbles: true }));
      emitStatus(true);
      return { ok: true };
    }
    if (action === 'scroll') {
      if (payload.target) {
        var s = resolveTarget(payload.target);
        s.el.scrollBy({ left: Number(payload.delta_x || 0), top: Number(payload.delta_y || 0), behavior: 'smooth' });
      } else {
        window.scrollBy({ left: Number(payload.delta_x || 0), top: Number(payload.delta_y || 0), behavior: 'smooth' });
      }
      return { ok: true };
    }
    if (action === 'console') {
      var entries = consoleEntries.slice();
      if (payload.clear) consoleEntries.length = 0;
      return { entries: entries };
    }
    if (action === 'network') {
      var errors = networkErrors.slice();
      if (payload.clear) networkErrors.length = 0;
      return { errors: errors };
    }
    if (action === 'eval') {
      var raw = (0, eval)(String(payload.expression || 'null'));
      if (raw && typeof raw.then === 'function') {
        raw = await raw;
      }
      return { value: safeJson(raw) };
    }
    if (action === 'export_state') {
      var ls = [];
      var ss = [];
      try {
        for (var i = 0; i < localStorage.length; i++) {
          var lk = localStorage.key(i);
          if (lk !== null) ls.push([lk, localStorage.getItem(lk) || '']);
        }
      } catch (_) {}
      try {
        for (var j = 0; j < sessionStorage.length; j++) {
          var sk = sessionStorage.key(j);
          if (sk !== null) ss.push([sk, sessionStorage.getItem(sk) || '']);
        }
      } catch (_) {}
      return {
        url: location.href,
        cookies: document.cookie || '',
        local_storage: ls,
        session_storage: ss,
        scroll_x: window.scrollX || 0,
        scroll_y: window.scrollY || 0,
        viewport_width: window.innerWidth || 1280,
        viewport_height: window.innerHeight || 800,
      };
    }
    throw new Error('Unsupported bridge action: ' + action);
  }

  window.addEventListener('message', function (event) {
    var data = event && event.data;
    if (!data || data.source !== HOST_SOURCE) return;
    if (data.type === 'set_take_over') {
      userTookOver = Boolean(data.active);
      if (userTookOver) agentActive = false;
      emitStatus(true);
      return;
    }
    if (data.type === 'rpc_request') {
      var reqId = data.req_id;
      Promise.resolve()
        .then(function () {
          return handleRpc(data.payload || {});
        })
        .then(
          function (result) {
            postToParent({ type: 'rpc_response', req_id: reqId, ok: true, result: result });
          },
          function (err) {
            postToParent({
              type: 'rpc_response',
              req_id: reqId,
              ok: false,
              error: err && err.message ? err.message : String(err),
            });
          }
        );
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      emitStatus(true);
    });
  } else {
    emitStatus(true);
  }
  window.addEventListener('load', function () {
    emitStatus(true);
  });
  window.addEventListener('popstate', function () {
    emitStatus(true);
  });
  window.addEventListener('hashchange', function () {
    emitStatus(true);
  });
  window.addEventListener('pagehide', function () {
    emitStatus(false);
  });
})();
