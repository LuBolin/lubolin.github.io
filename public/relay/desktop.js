'use strict';
(() => {
  const el = id => document.getElementById(id);
  const inFrame = window.self !== window.top;
  const phoneURL = 'https://lubolin.github.io/relay/grid/?v=6#';
  const waitingKey = 'relay.waitingTab.v1';
  const minute = 60 * 1000;
  let expiresAt = 0, concealAt = 0, link = '', timer;
  let channel, waitingTimer, privacy;

  function state(step) {
    document.body.dataset.step = step;
    el('phone').hidden = true;
    el('pairCard').hidden = false;
    el('get').hidden = step === 'scan';
    el('running').hidden = step !== 'scan';
  }

  function message(title, note) {
    el('qr').hidden = true;
    el('qr').width = 0;
    el('pending').hidden = false;
    el('waitTitle').textContent = title;
    el('waitNote').textContent = note;
    el('announce').textContent = title + '. ' + note;
    el('hide').hidden = !link;
    el('hide').textContent = 'Show code';
  }

  function clearCode(expired) {
    window.clearTimeout(timer);
    link = '';
    state('start');
    el('kicker').textContent = 'Local network · No account';
    el('title').innerHTML = 'Your agents,<br><em>on your phone.</em>';
    el('description').textContent = 'Start Relay on your PC to open a fresh pairing code here.';
    el('address').textContent = el('expires').textContent = '';
    message(expired ? 'Session expired' : 'Code unavailable', 'Run Relay.exe again or choose Show QR code from its tray icon.');
  }

  function checkTime() {
    window.clearTimeout(timer);
    if (!link) return;
    const now = Date.now();
    if (now >= expiresAt) return clearCode(true);
    if (now >= concealAt && !el('qr').hidden) message('Code hidden', 'Show the QR when your phone is ready.');
    timer = window.setTimeout(checkTime, (el('qr').hidden ? expiresAt : Math.min(concealAt, expiresAt)) - now);
  }

  function showCode() {
    if (!link || Date.now() >= expiresAt) return clearCode(true);
    concealAt = Date.now() + 5 * minute;
    try {
      relayQR(el('qr'), link);
      el('pending').hidden = true;
      el('qr').hidden = el('hide').hidden = false;
      el('hide').textContent = 'Hide code';
      el('announce').textContent = 'Your pairing code is ready to scan.';
    } catch {
      message('Can’t draw the QR', 'Open %LOCALAPPDATA%\\Relay Grid\\pairing\\Pair.png on this PC.');
    }
    checkTime();
  }

  function parse(raw) {
    const parts = typeof raw === 'string' && raw.length < 160 && /^pair=(\d{10})\/(.+)$/.exec(raw);
    if (!parts || inFrame) return null;
    const target = device.parse(parts[2]);
    const end = Number(parts[1]) * 1000;
    if (!target || end > Date.now() + 721 * minute) return null;
    return {end, host:target.host, url:phoneURL + parts[2]};
  }

  function pair(data) {
    clearTimeout(waitingTimer);
    if (channel) channel.close();
    if (!data || data.end <= Date.now()) return clearCode(!!data);
    link = data.url;
    expiresAt = data.end;
    state('scan');
    el('kicker').textContent = 'Local network · Private pairing';
    el('title').innerHTML = 'Scan to pair<br><em>your phone.</em>';
    el('description').textContent = 'Join the same network as this PC. Scan the code with your phone’s camera and open the link. Keep Relay.exe running.';
    el('address').textContent = data.host;
    el('expires').textContent = new Date(data.end).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
    // Hide both copies if someone conceals the code in either tab.
    if (privacy) privacy.close();
    if ('BroadcastChannel' in window) {
      try {
        privacy = new BroadcastChannel('relay.conceal.v1');
        privacy.onmessage = () => { if (link) conceal(); };
      } catch { /* Hiding still works in this tab. */ }
    }
    showCode();
  }

  // The companion opens a fresh tab in the default browser. Also fill the
  // waiting download tab if it is in the same browser profile. Only the
  // temporary channel name and its expiry go into storage.
  function receiver() {
    const r = JSON.parse(localStorage.getItem(waitingKey));
    return r && /^[a-f0-9-]{36}$/.test(r.id) && r.until > Date.now() && r.until <= Date.now()+10*minute ? r : null;
  }
  function waitForRelay() {
    if (inFrame) return;
    state('wait');
    message('Waiting for Relay', 'Open Relay.exe from Downloads. Your QR will appear here or in a new browser tab.');
    if (channel) channel.close();
    clearTimeout(waitingTimer);
    try {
      const id = crypto.randomUUID();
      channel = new BroadcastChannel('relay.' + id);
      const until = Date.now() + 10*minute;
      channel.onmessage = e => {
        const data = parse(e.data);
        if (data && Date.now() < until && Date.now() < data.end) {
          channel.close();
          clearTimeout(waitingTimer);
          pair(data);
        }
      };
      localStorage.setItem(waitingKey, JSON.stringify({id,until}));
    } catch { /* The newly opened tab works without storage. */ }
    waitingTimer = setTimeout(() => {
      if (channel) channel.close();
      message('Already running?', 'Click Relay in the Windows system tray and choose Show QR code.');
    }, 10*minute);
  }

  el('phoneHint').hidden = !/iPhone|iPad|Android/i.test(navigator.userAgent);
  el('download').addEventListener('click', waitForRelay);
  function conceal() {
    message('Code hidden', 'Show the QR when your phone is ready.');
    checkTime();
  }
  el('hide').addEventListener('click', () => {
    if (el('qr').hidden) return showCode();
    conceal();
    if (privacy) privacy.postMessage('hide');
  });
  window.addEventListener('pageshow', checkTime);
  document.addEventListener('visibilitychange', checkTime);

  function receiveLink() {
    const fragment = location.hash.slice(1);
    if (!fragment || fragment === 'setup' || fragment === 'help') return;
    history.replaceState(null, '', location.pathname + location.search);
    if (inFrame) return;
    if (device.parse(fragment)) {
      location.replace('./legacy.html#' + fragment);
      return;
    }
    const data = parse(fragment);
    pair(data);
    if (data && data.end > Date.now()) {
      try {
        const r = receiver();
        if (!r) return;
        const sender = new BroadcastChannel('relay.' + r.id);
        localStorage.removeItem(waitingKey);
        sender.postMessage(fragment);
        sender.close();
      } catch { /* This tab already shows the code. */ }
    }
  }
  window.addEventListener('hashchange', receiveLink);
  receiveLink();
})();
