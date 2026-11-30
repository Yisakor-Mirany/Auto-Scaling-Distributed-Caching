'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const stats = { hits: 0, misses: 0, hitMs: 0, missMs: 0, instances: new Map() };

  function render() {
    $('stat-hits').textContent = stats.hits;
    $('stat-misses').textContent = stats.misses;
    $('stat-hit-avg').textContent = stats.hits ? (stats.hitMs / stats.hits).toFixed(1) : '-';
    $('stat-miss-avg').textContent = stats.misses ? (stats.missMs / stats.misses).toFixed(1) : '-';
    $('stat-instances').textContent = stats.instances.size;
    const list = $('instances');
    list.replaceChildren();
    for (const [name, count] of stats.instances) {
      const li = document.createElement('li');
      li.textContent = `${name} (${count} responses)`;
      list.appendChild(li);
    }
  }

  function addLogRow(cells, cacheClass) {
    const tr = document.createElement('tr');
    cells.forEach((value, i) => {
      const td = document.createElement('td');
      td.textContent = value;
      if (i === 3 && cacheClass) td.className = cacheClass;
      if (i === 6) td.className = 'num';
      tr.appendChild(td);
    });
    $('log').prepend(tr);
  }

  // Measures round-trip latency in the browser (includes network time).
  async function timedFetch(url) {
    const started = performance.now();
    // cache: 'no-store' stops the BROWSER from caching; we want to test Redis.
    const res = await fetch(url, { cache: 'no-store' });
    const body = await res.json().catch(() => ({}));
    return { res, body, ms: performance.now() - started };
  }

  async function fetchData(id) {
    const url = `/api/data/${encodeURIComponent(id)}`;
    try {
      const { res, body, ms } = await timedFetch(url);
      const cacheHeader = res.headers.get('X-Cache') || '-';
      const instance = res.headers.get('X-Instance') || '?';
      if (cacheHeader === 'HIT') { stats.hits += 1; stats.hitMs += ms; }
      if (cacheHeader === 'MISS') { stats.misses += 1; stats.missMs += ms; }
      stats.instances.set(instance, (stats.instances.get(instance) || 0) + 1);
      const cacheLabel = res.headers.get('X-Cache-Error') ? `${cacheHeader} (redis down)` : cacheHeader;
      addLogRow([new Date().toLocaleTimeString(), url, res.status, cacheLabel, instance, body.generatedBy || '-', ms.toFixed(1)],
        res.ok ? cacheHeader : 'ERR');
    } catch (err) {
      addLogRow([new Date().toLocaleTimeString(), url, 'ERR', err.message, '-', '-', '-'], 'ERR');
    }
    render();
  }

  async function withButton(btn, fn) {
    btn.disabled = true;
    try { await fn(); } finally { btn.disabled = false; }
  }

  $('btn-fetch').addEventListener('click', (e) => withButton(e.target, () => fetchData($('data-id').value.trim())));

  $('btn-fetch-many').addEventListener('click', (e) => withButton(e.target, async () => {
    const n = Math.min(Math.max(parseInt($('data-repeat').value, 10) || 1, 1), 50);
    for (let i = 0; i < n; i += 1) {
      await fetchData($('data-id').value.trim()); // sequential so the first one fills the cache
    }
  }));

  $('btn-random').addEventListener('click', () => {
    $('data-id').value = `item-${Math.random().toString(36).slice(2, 8)}`;
  });

  $('btn-compute').addEventListener('click', (e) => withButton(e.target, async () => {
    const iterations = parseInt($('cpu-iterations').value, 10) || 20000;
    const url = `/api/compute?iterations=${iterations}`;
    try {
      const { res, body, ms } = await timedFetch(url);
      const instance = res.headers.get('X-Instance') || '?';
      stats.instances.set(instance, (stats.instances.get(instance) || 0) + 1);
      addLogRow([new Date().toLocaleTimeString(), `${url} (server ${body.durationMs ?? '?'} ms)`, res.status, 'n/a', instance, '-', ms.toFixed(1)],
        res.ok ? '' : 'ERR');
    } catch (err) {
      addLogRow([new Date().toLocaleTimeString(), url, 'ERR', err.message, '-', '-', '-'], 'ERR');
    }
    render();
  }));

  $('btn-clear').addEventListener('click', () => {
    stats.hits = 0; stats.misses = 0; stats.hitMs = 0; stats.missMs = 0; stats.instances.clear();
    $('log').replaceChildren();
    render();
  });

  fetch('/health', { cache: 'no-store' })
    .then((res) => { $('page-instance').textContent = res.headers.get('X-Instance') || '?'; })
    .catch(() => { $('page-instance').textContent = 'unreachable'; });

  render();
})();
