(function () {
  var data = window.TOKEN_RADAR;
  var meta = document.getElementById("meta");
  var body = document.getElementById("rows");
  var detail = document.getElementById("detail");
  var count = document.getElementById("count");
  var q = document.getElementById("q");
  var cat = document.getElementById("cat");
  var chain = document.getElementById("chain");
  var minv = document.getElementById("minv");
  var maxv = document.getElementById("maxv");
  var watch = document.getElementById("watch");
  var maxgas = document.getElementById("maxgas");
  var sortKey = "rank";
  var sortDir = 1;
  var current = null;

  function money(n) {
    return "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c];
    });
  }

  if (!data || !Array.isArray(data.rows)) {
    meta.textContent = "No board data. Run main.ts so it writes zdata.js.";
    return;
  }

  meta.textContent =
    data.rows.length +
    " protocols · snapshot as of " +
    (data.as_of || "?") +
    " · watchlist floor " +
    money(data.floor_usd || 0);

  function usd(n) {
    n = Number(n) || 0;
    return n < 1 ? "$" + n.toFixed(2) : money(n);
  }
  data.rows.forEach(function (r) {
    var f = r.farm || {};
    r.farm_gas_high = f.gas_high_usd;
    r.farm_net = f.net_per_1k_usd;
  });

  var cats = {};
  var chains = {};
  data.rows.forEach(function (r) {
    if (r.category) cats[r.category] = (cats[r.category] || 0) + 1;
    (r.chains || []).forEach(function (c) {
      chains[c] = (chains[c] || 0) + 1;
    });
  });
  Object.keys(cats)
    .sort()
    .forEach(function (c) {
      var o = document.createElement("option");
      o.value = c;
      o.textContent = c + " (" + cats[c] + ")";
      cat.appendChild(o);
    });
  Object.keys(chains)
    .sort(function (a, b) {
      return chains[b] - chains[a] || a.localeCompare(b);
    })
    .forEach(function (c) {
      var o = document.createElement("option");
      o.value = c;
      o.textContent = c + " (" + chains[c] + ")";
      chain.appendChild(o);
    });

  function visible() {
    var query = (q.value || "").trim().toLowerCase();
    var min = minv.value === "" ? -Infinity : Number(minv.value);
    var max = maxv.value === "" ? Infinity : Number(maxv.value);
    var rows = data.rows.filter(function (r) {
      if (watch.checked && !r.on_watchlist) return false;
      if (cat.value && r.category !== cat.value) return false;
      if (chain.value && (r.chains || []).indexOf(chain.value) === -1) return false;
      if (r.implied_value_usd < min || r.implied_value_usd > max) return false;
      if (maxgas.value && !(r.farm_gas_high < Number(maxgas.value))) return false;
      if (!query) return true;
      var blob = [r.name, r.slug, r.category].concat(r.chains || []).join(" ").toLowerCase();
      return blob.indexOf(query) !== -1;
    });
    rows.sort(function (a, b) {
      var va = a[sortKey];
      var vb = b[sortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "string") return va.localeCompare(vb) * sortDir;
      return (va - vb) * sortDir;
    });
    return rows;
  }

  function show(r) {
    current = r.slug;
    var html = "<h2>" + esc(r.name) + "</h2><div class='tags'>";
    html += "<span class='tag neon'>rank " + r.rank + "</span>";
    if (r.on_watchlist) html += "<span class='tag neon'>watchlist</span>";
    if (r.category) html += "<span class='tag'>" + esc(r.category) + "</span>";
    (r.chains || []).slice(0, 8).forEach(function (c) {
      html += "<span class='tag'>" + esc(c) + "</span>";
    });
    html += "</div>";
    html +=
      "<p>Implied value <strong>" +
      money(r.implied_value_usd) +
      "</strong> · TVL " +
      money(r.tvl_usd) +
      " · 7d " +
      (r.change_7d == null ? "n/a" : Number(r.change_7d).toFixed(2) + "%") +
      " · listed " +
      (r.listed_at || "unknown") +
      "</p>";
    var f = r.farm;
    if (f) {
      html += "<h3>Farm math</h3><div class='farm'>";
      html += "<div><span>Chain</span><b>" + esc(f.chain) + "</b></div>";
      html += "<div><span>Transactions</span><b>" + f.txs + "</b></div>";
      html += "<div><span>Fees, total</span><b>" + usd(f.gas_low_usd) + " – " + usd(f.gas_high_usd) + "</b></div>";
      html += "<div><span>Time</span><b>" + f.hours_low + "–" + f.hours_high + " h / " + f.window_weeks + " wk</b></div>";
      html += "<div><span>Per $1k (illustr.)</span><b>" + usd(f.reward_per_1k_usd) + "</b></div>";
      html += "<div><span>Break-even size</span><b>" + (f.breakeven_deposit_usd == null ? "n/a" : usd(f.breakeven_deposit_usd)) + "</b></div>";
      html += "</div><p class='fine'>Actions: " + esc(f.actions) + ". Per $1k assumes 5% of the implied value goes to users pro rata to TVL. Fees use the cheapest listed chain's typical range. Illustration, not advice.</p>";
    }
    html += "<h3>Why this value</h3><ol class='why'>";
    (r.why || []).forEach(function (w) {
      html += "<li>" + esc(w) + "</li>";
    });
    html += "</ol><h3>Farm plan (text only)</h3><ol>";
    (r.farm_steps || []).forEach(function (s) {
      html += "<li>" + esc(s) + "</li>";
    });
    html += "</ol>";
    detail.innerHTML = html;
    paint();
  }

  function paint() {
    var rows = visible();
    count.textContent = rows.length + " shown";
    body.innerHTML = "";
    rows.forEach(function (r) {
      var tr = document.createElement("tr");
      if (r.slug === current) tr.className = "active";
      tr.innerHTML =
        "<td class='num'>" +
        r.rank +
        "</td><td>" +
        esc(r.name) +
        (r.on_watchlist ? "<span class='watch'>WATCH</span>" : "") +
        "</td><td class='num'>" +
        money(r.implied_value_usd) +
        "</td><td class='num'>" +
        money(r.tvl_usd) +
        "</td><td class='num'>" +
        (r.change_7d == null ? "—" : r.change_7d.toFixed(2) + "%") +
        "</td><td class='num'>" +
        (r.farm ? usd(r.farm.gas_low_usd) + "–" + usd(r.farm.gas_high_usd) : "—") +
        "</td><td class='num " + (r.farm_net > 0 ? "pos" : "neg") + "'>" +
        (r.farm ? usd(Math.abs(r.farm_net)).replace("$", r.farm_net < 0 ? "−$" : "$") : "—") +
        "</td><td>" +
        esc(r.category || "—") +
        "</td>";
      tr.addEventListener("click", function () {
        show(r);
      });
      body.appendChild(tr);
    });
  }

  document.querySelectorAll("th[data-k]").forEach(function (th) {
    th.addEventListener("click", function () {
      var k = th.getAttribute("data-k");
      if (sortKey === k) sortDir *= -1;
      else {
        sortKey = k;
        sortDir = k === "name" || k === "category" ? 1 : -1;
        if (k === "rank") sortDir = 1;
      }
      document.querySelectorAll("th[data-k]").forEach(function (x) {
        x.className = x.getAttribute("data-k") === sortKey ? "active" : "";
      });
      paint();
    });
  });

  [q, cat, chain, minv, maxv, maxgas, watch].forEach(function (el) {
    el.addEventListener("input", paint);
    el.addEventListener("change", paint);
  });

  paint();
  if (data.rows[0]) show(data.rows[0]);
})();
