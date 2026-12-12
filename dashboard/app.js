// Why this file exists: the page ships as static files and reads a single
// global (window.TOKEN_RADAR) that main.ts writes into zdata.js. This script
// turns that data into a sortable, filterable table and a detail panel that
// explains each rank in plain words. It never talks to the network, never
// titles anything a "price", and escapes every snapshot string before it
// reaches innerHTML. All layout comes from app.css; this file only builds DOM.
(function () {
  "use strict";

  var DATA = window.TOKEN_RADAR;

  // Element handles. If one is missing the page markup drifted from this script.
  var elMeta = document.getElementById("meta");
  var elRows = document.getElementById("rows");
  var elDetail = document.getElementById("detail");
  var elCount = document.getElementById("count");
  var elSearch = document.getElementById("q");
  var elCategory = document.getElementById("cat");
  var elChain = document.getElementById("chain");
  var elMin = document.getElementById("minv");
  var elMax = document.getElementById("maxv");
  var elWatchOnly = document.getElementById("watch");
  var elMaxGas = document.getElementById("maxgas");

  // Which column the table is sorted by, and 1 for ascending / -1 for descending.
  var sortKey = "rank";
  var sortDir = 1;
  // Slug of the row currently shown in the detail panel.
  var selectedSlug = null;

  var HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

  /** Escape a value for safe interpolation into HTML. */
  function esc(value) {
    return String(value).replace(/[&<>"']/g, function (ch) {
      return HTML_ESCAPES[ch];
    });
  }

  /** Whole-dollar money for board cells (implied value, TVL, fees). */
  function money(n) {
    return "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
  }

  /** Money that keeps cents below $1, so tiny Solana-class fees are not shown as $0. */
  function usd(n) {
    n = Number(n) || 0;
    return n < 1 ? "$" + n.toFixed(2) : money(n);
  }

  // A missing zdata.js is a data problem, not a crash: say so and stop.
  if (!DATA || !Array.isArray(DATA.rows)) {
    elMeta.textContent = "No board data. Run main.ts so it writes zdata.js.";
    return;
  }

  elMeta.textContent =
    DATA.rows.length +
    " protocols · snapshot as of " +
    (DATA.as_of || "?") +
    " · watchlist floor " +
    money(DATA.floor_usd || 0);

  // Surface the two sortable farm columns as flat fields on each row.
  DATA.rows.forEach(function (row) {
    var farm = row.farm || {};
    row.farm_gas_high = farm.gas_high_usd;
    row.farm_net = farm.net_per_1k_usd;
  });

  /** Fill a <select> with "All" first, then each value and its count. */
  function fillSelect(select, counts, sortFn, allLabel) {
    var first = select.options[0];
    select.innerHTML = "";
    select.appendChild(first || new Option(allLabel, ""));
    Object.keys(counts)
      .sort(sortFn)
      .forEach(function (value) {
        var opt = document.createElement("option");
        opt.value = value;
        opt.textContent = value + " (" + counts[value] + ")";
        select.appendChild(opt);
      });
  }

  // Build category and chain filters from what is actually present.
  var categoryCounts = {};
  var chainCounts = {};
  DATA.rows.forEach(function (row) {
    if (row.category) categoryCounts[row.category] = (categoryCounts[row.category] || 0) + 1;
    (row.chains || []).forEach(function (chain) {
      chainCounts[chain] = (chainCounts[chain] || 0) + 1;
    });
  });
  fillSelect(elCategory, categoryCounts, function (a, b) {
    return a.localeCompare(b);
  }, "All");
  fillSelect(elChain, chainCounts, function (a, b) {
    return chainCounts[b] - chainCounts[a] || a.localeCompare(b);
  }, "All");

  /** True when a row passes every active filter. */
  function matches(row, query, min, max) {
    if (elWatchOnly.checked && !row.on_watchlist) return false;
    if (elCategory.value && row.category !== elCategory.value) return false;
    if (elChain.value && (row.chains || []).indexOf(elChain.value) === -1) return false;
    if (row.implied_value_usd < min || row.implied_value_usd > max) return false;
    if (elMaxGas.value && !(row.farm_gas_high < Number(elMaxGas.value))) return false;
    if (!query) return true;
    var blob = [row.name, row.slug, row.category].concat(row.chains || []).join(" ").toLowerCase();
    return blob.indexOf(query) !== -1;
  }

  /** Compare two rows on the active sort column; nulls always sink to the bottom. */
  function compare(a, b) {
    var va = a[sortKey];
    var vb = b[sortKey];
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (typeof va === "string") return va.localeCompare(vb) * sortDir;
    return (va - vb) * sortDir;
  }

  /** Rows currently visible under filters, in the active sort order. */
  function visibleRows() {
    var query = (elSearch.value || "").trim().toLowerCase();
    var min = elMin.value === "" ? -Infinity : Number(elMin.value);
    var max = elMax.value === "" ? Infinity : Number(elMax.value);
    return DATA.rows
      .filter(function (row) {
        return matches(row, query, min, max);
      })
      .sort(compare);
  }

  /** Render the detail panel for one row. */
  function showDetail(row) {
    selectedSlug = row.slug;

    var html = "<h2>" + esc(row.name) + "</h2><div class='tags'>";
    html += "<span class='tag neon'>rank " + row.rank + "</span>";
    if (row.on_watchlist) html += "<span class='tag neon'>watchlist</span>";
    if (row.category) html += "<span class='tag'>" + esc(row.category) + "</span>";
    (row.chains || []).slice(0, 8).forEach(function (chain) {
      html += "<span class='tag'>" + esc(chain) + "</span>";
    });
    html += "</div>";

    html +=
      "<p>Implied value <strong>" +
      money(row.implied_value_usd) +
      "</strong> · TVL " +
      money(row.tvl_usd) +
      " · 7d " +
      (row.change_7d == null ? "n/a" : Number(row.change_7d).toFixed(2) + "%") +
      " · listed " +
      (row.listed_at || "unknown") +
      "</p>";

    var farm = row.farm;
    if (farm) {
      html += "<h3>Farm math</h3><div class='farm'>";
      html += "<div><span>Chain</span><b>" + esc(farm.chain) + "</b></div>";
      html += "<div><span>Transactions</span><b>" + farm.txs + "</b></div>";
      html += "<div><span>Fees, total</span><b>" + usd(farm.gas_low_usd) + " – " + usd(farm.gas_high_usd) + "</b></div>";
      html += "<div><span>Time</span><b>" + farm.hours_low + "–" + farm.hours_high + " h / " + farm.window_weeks + " wk</b></div>";
      html += "<div><span>Per $1k (illustr.)</span><b>" + usd(farm.reward_per_1k_usd) + "</b></div>";
      html += "<div><span>Break-even size</span><b>" + (farm.breakeven_deposit_usd == null ? "n/a" : usd(farm.breakeven_deposit_usd)) + "</b></div>";
      html += "</div><p class='fine'>Actions: " + esc(farm.actions) + ". Per $1k assumes 5% of the implied value goes to users pro rata to TVL. Fees use the cheapest listed chain's typical range. Illustration, not advice.</p>";
    }

    html += "<h3>Why this value</h3><ol class='why'>";
    (row.why || []).forEach(function (line) {
      html += "<li>" + esc(line) + "</li>";
    });
    html += "</ol><h3>Farm plan (text only)</h3><ol>";
    (row.farm_steps || []).forEach(function (step) {
      html += "<li>" + esc(step) + "</li>";
    });
    html += "</ol>";

    elDetail.innerHTML = html;
    paintTable();
  }

  /** One board cell for an optional farm figure. */
  function farmNetCell(row) {
    if (!row.farm) return "—";
    var magnitude = usd(Math.abs(row.farm_net));
    return magnitude.replace("$", row.farm_net < 0 ? "−$" : "$");
  }

  /** Rebuild the table body from the current filters and sort. */
  function paintTable() {
    var rows = visibleRows();
    elCount.textContent = rows.length + " shown";
    elRows.innerHTML = "";

    rows.forEach(function (row) {
      var tr = document.createElement("tr");
      if (row.slug === selectedSlug) tr.className = "active";
      tr.innerHTML =
        "<td class='num'>" +
        row.rank +
        "</td><td>" +
        esc(row.name) +
        (row.on_watchlist ? "<span class='watch'>WATCH</span>" : "") +
        "</td><td class='num'>" +
        money(row.implied_value_usd) +
        "</td><td class='num'>" +
        money(row.tvl_usd) +
        "</td><td class='num'>" +
        (row.change_7d == null ? "—" : row.change_7d.toFixed(2) + "%") +
        "</td><td class='num'>" +
        (row.farm ? usd(row.farm.gas_low_usd) + "–" + usd(row.farm.gas_high_usd) : "—") +
        "</td><td class='num " + (row.farm_net > 0 ? "pos" : "neg") + "'>" +
        farmNetCell(row) +
        "</td><td>" +
        esc(row.category || "—") +
        "</td>";
      tr.addEventListener("click", function () {
        showDetail(row);
      });
      elRows.appendChild(tr);
    });
  }

  // Sorting: clicking the active column flips direction; a new column starts
  // text ascending and numbers descending (rank always ascending).
  function headerClick(th) {
    var key = th.getAttribute("data-k");
    if (sortKey === key) {
      sortDir *= -1;
    } else {
      sortKey = key;
      sortDir = key === "name" || key === "category" ? 1 : -1;
      if (key === "rank") sortDir = 1;
    }
    document.querySelectorAll("th[data-k]").forEach(function (other) {
      other.className = other.getAttribute("data-k") === sortKey ? "active" : "";
    });
    paintTable();
  }

  document.querySelectorAll("th[data-k]").forEach(function (th) {
    th.addEventListener("click", function () {
      headerClick(th);
    });
  });

  [elSearch, elCategory, elChain, elMin, elMax, elMaxGas, elWatchOnly].forEach(function (el) {
    el.addEventListener("input", paintTable);
    el.addEventListener("change", paintTable);
  });

  // First paint, then open the top-ranked row so the panel is never empty.
  paintTable();
  if (DATA.rows[0]) showDetail(DATA.rows[0]);
})();
