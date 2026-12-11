// Token Launch Radar — board rendering: sort, filter, detail view.
//
// Reads window.RADAR (written by main.ts from the same board as board.json),
// so the page, the screenshots and the board can never disagree. The initial
// view can be set from the address bar, which is how the three screenshots
// are taken: ?slug=<slug> opens a detail view, ?tier=watchlist and
// ?cat=<category> filter, ?sort=value|tvl|growth|age|name sorts.

(function () {
  'use strict';
  var data = window.RADAR;
  if (!data) return;
  var rows = data.rows;
  var meta = data.meta;

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
  var money = function (n) {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  };
  var pct = function (n) {
    if (n === null || n === undefined) return '—';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  };
  var pctClass = function (n) {
    if (n === null || n === undefined) return '';
    return n > 0 ? 'pos' : n < 0 ? 'neg' : '';
  };

  // Header stats and the set-aside counts in the model box.
  $('asof').textContent = meta.as_of;
  $('st-rows').textContent = meta.board_rows;
  $('st-watch').textContent = meta.watchlist_total;
  $('st-total').textContent = money(meta.total_implied_usd);
  $('st-mult').textContent = '×' + meta.overall_multiple.toFixed(2);
  $('m-live').textContent = meta.set_aside_trading + ' protocols';
  $('m-side').textContent = meta.set_aside_pretoken + ' protocols';

  // Category filter options, most rows first.
  var catCount = {};
  rows.forEach(function (r) { catCount[r.category] = (catCount[r.category] || 0) + 1; });
  var catSel = $('cat');
  Object.keys(catCount)
    .sort(function (a, b) { return catCount[b] - catCount[a]; })
    .forEach(function (c) {
      var o = document.createElement('option');
      o.value = c;
      o.textContent = c + ' (' + catCount[c] + ')';
      catSel.appendChild(o);
    });

  var params = new URLSearchParams(window.location.search);
  var state = {
    q: params.get('q') || '',
    tier: params.get('tier') || '',
    cat: params.get('cat') || '',
    sort: params.get('sort') || 'value',
    dir: params.get('dir') === 'asc' ? 'asc' : 'desc',
    slug: params.get('slug') || null,
  };
  $('q').value = state.q;
  $('tier').value = state.tier;
  $('cat').value = state.cat;
  $('sort').value = state.sort;
  updateDirButton();

  function updateDirButton() {
    $('dir').textContent = state.dir === 'desc' ? '↓ Desc' : '↑ Asc';
  }

  function sortValue(r, key) {
    if (key === 'value') return r.implied_value_usd;
    if (key === 'tvl') return r.tvl_usd;
    if (key === 'growth') return r.change_7d === null ? -Infinity : r.change_7d;
    if (key === 'age') return r.days_no_token === null ? -Infinity : r.days_no_token;
    return r.name.toLowerCase();
  }

  function visible() {
    var q = state.q.trim().toLowerCase();
    var list = rows.filter(function (r) {
      if (state.tier && r.tier !== state.tier) return false;
      if (state.cat && r.category !== state.cat) return false;
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      return true;
    });
    var key = state.sort;
    var mul = state.dir === 'desc' ? -1 : 1;
    list.sort(function (a, b) {
      var va = sortValue(a, key);
      var vb = sortValue(b, key);
      if (va < vb) return -1 * mul;
      if (va > vb) return 1 * mul;
      return a.rank - b.rank;
    });
    return list;
  }

  function tierBadge(tier) {
    if (tier === 'watchlist') return '<span class="badge watchlist">Watchlist</span>';
    if (tier === 'versioned') return '<span class="badge versioned">Versioned</span>';
    return '<span class="badge early">Early</span>';
  }

  function renderRows(list) {
    var html = list.map(function (r) {
      var chains = r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '');
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.slug === r.slug ? ' class="sel"' : '') + '>' +
        '<td class="num rank">' + r.rank + '</td>' +
        '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span></td>' +
        '<td class="cat">' + esc(r.category) + '</td>' +
        '<td class="chains">' + esc(chains) + '</td>' +
        '<td class="num">' + money(r.tvl_usd) + '</td>' +
        '<td class="num ' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</td>' +
        '<td class="num">' + (r.days_no_token === null ? '—' : r.days_no_token) + '</td>' +
        '<td class="num value">' + money(r.implied_value_usd) + '</td>' +
        '<td>' + tierBadge(r.tier) + '</td></tr>';
    }).join('');
    $('rows').innerHTML = html || '<tr><td colspan="9">No protocols match this filter.</td></tr>';
    $('count').textContent = 'Showing ' + list.length + ' of ' + rows.length + ' ranked protocols';
  }

  function renderDetail() {
    var box = $('detail');
    var r = null;
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].slug === state.slug) { r = rows[i]; break; }
    }
    if (!r) { box.hidden = true; box.innerHTML = ''; return; }
    var steps = r.farm_steps.map(function (s, i) {
      return '<li><b>Step ' + (i + 1) + '.</b> ' + esc(s) + '</li>';
    }).join('');
    var days = r.days_no_token === null
      ? 'not reported'
      : r.days_no_token + ' days (' + (r.days_no_token / 365).toFixed(1) + ' yrs)';
    box.innerHTML =
      '<button class="close" type="button" id="dclose">Close ×</button>' +
      '<h2>' + esc(r.name) + ' <span class="ticker">#' + r.rank + ' · ' + esc(r.slug) + ' · ' + esc(r.category) + '</span></h2>' +
      '<p>' + tierBadge(r.tier) + ' &nbsp;Runs on ' + esc(r.chains.join(', ')) + '.</p>' +
      '<div class="facts">' +
      '<div><b>TVL</b><span>' + money(r.tvl_usd) + '</span></div>' +
      '<div><b>7-day change</b><span class="' + pctClass(r.change_7d) + '">' + pct(r.change_7d) + '</span></div>' +
      '<div><b>No token recorded for</b><span>' + days + '</span></div>' +
      '<div><b>Implied value</b><span style="color:var(--amber)">' + money(r.implied_value_usd) + '</span></div>' +
      '</div>' +
      '<p class="formula">Model: <code>' + money(r.tvl_usd) + ' TVL × ' + r.multiple.toFixed(2) + ' category multiple × ' +
      r.growth_factor.toFixed(2) + ' growth × ' + r.age_factor.toFixed(2) + ' age = ' + money(r.implied_value_usd) + '</code></p>' +
      '<h3>How to farm it — six steps, with amounts and times</h3>' +
      '<ol>' + steps + '</ol>' +
      '<p class="note">This protocol records no token in DefiLlama’s snapshot of ' + esc(meta.as_of) +
      '; that is the record, not proof that no token exists. The implied value is this entry’s own estimate, not a prediction that a token will be issued. Never deposit more than you can afford to lose.</p>';
    box.hidden = false;
    $('dclose').addEventListener('click', function () { state.slug = null; render(); });
  }

  function render() {
    renderRows(visible());
    renderDetail();
  }

  $('rows').addEventListener('click', function (ev) {
    var tr = ev.target.closest('tr[data-slug]');
    if (!tr) return;
    state.slug = tr.getAttribute('data-slug');
    render();
    $('detail').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.querySelectorAll('thead th[data-sort]').forEach(function (th) {
    th.addEventListener('click', function () {
      var key = th.getAttribute('data-sort');
      if (state.sort === key) {
        state.dir = state.dir === 'desc' ? 'asc' : 'desc';
      } else {
        state.sort = key;
        state.dir = 'desc';
      }
      $('sort').value = state.sort;
      updateDirButton();
      render();
    });
  });
  $('q').addEventListener('input', function () { state.q = $('q').value; render(); });
  $('tier').addEventListener('change', function () { state.tier = $('tier').value; render(); });
  $('cat').addEventListener('change', function () { state.cat = $('cat').value; render(); });
  $('sort').addEventListener('change', function () { state.sort = $('sort').value; render(); });
  $('dir').addEventListener('click', function () {
    state.dir = state.dir === 'desc' ? 'asc' : 'desc';
    updateDirButton();
    render();
  });

  render();
})();
