+++
title = "Stats"
date = 2025-01-01
template = "page.html"
[extra]
no_kudos = true
skip_feed = true
extra_css = ["/css/stats.css"]
extra_js = ["/js/page-stats.js"]
+++

<div id="stats-page" class="stats-page">

  <div id="stats-loader" class="sl-wrap">
    <div class="sl-card">
      <div class="sl-icon">📊</div>
      <div class="sl-text">
        <div class="sl-title">Loading archive stats...</div>
        <div id="sl-phase" class="sl-phase">Fetching data...</div>
      </div>
      <div class="sl-bar"><div id="sl-fill" class="sl-fill"></div></div>
    </div>
  </div>

  <h3 class="stats-section-head">Archive Growth</h3>
  <div class="chart-wrap">
    <canvas id="stats-chart" aria-label="Entries per year, split by posts and notes"></canvas>
  </div>

  <h3 class="stats-section-head">Summary</h3>
  <div id="summary" class="stats-grid"></div>

  <h3 class="stats-section-head">Entry Mix</h3>
  <div id="entry-mix" class="stats-grid"></div>

  <h3 class="stats-section-head">Decades</h3>
  <div id="decades" class="stats-grid"></div>

  <div id="year-recap" class="stat-panel" style="display:none;"></div>

  <h3 class="stats-section-head">Images</h3>
  <div id="image-stats" class="stats-grid" style="display:none;"></div>

  <h3 class="stats-section-head">Year Breakdown</h3>
  <div id="picker-wrap" class="picker-wrap" style="display:none;">
    <label>Year:
      <select id="year-picker"></select>
    </label>
    <div id="year-summary" class="muted-line"></div>
  </div>
  <div id="monthly-grid" class="stats-grid" style="display:none;"></div>

  <h3 class="stats-section-head">Top Entries</h3>
  <div id="top-posts" class="top-grid" style="display:none;"></div>

  <h3 class="stats-section-head">Milestones</h3>
  <div id="milestones" class="stats-grid" style="display:none;"></div>

  <h3 class="stats-section-head">Reading Time</h3>
  <div id="reading" class="stats-grid" style="display:none;"></div>

  <h3 class="stats-section-head">Posting Streaks</h3>
  <div id="streaks" class="stats-grid" style="display:none;"></div>

  <p id="stats-foot" class="stats-foot"></p>
</div>
