/**
 * app.js - Frontend Application Logic for AeroScope AQI
 * Air Quality Index Monitoring & Analysis System
 */

// Application Global State
const state = {
  currentCity: 'New Delhi',
  currentCoords: null,
  currentScale: 'indian_cpcb',
  activeSection: 'dashboard',
  activeHours: 24,
  currentData: null,
  charts: {
    aqiTrend: null,
    pollutantsTrend: null,
    standardsBar: null
  },
  searchDebounceTimer: null
};

// Safe Standard Limits (CPCB 24-hr standards for reference)
const CPCB_STANDARDS = {
  pm2_5: 60.0,            // µg/m³
  pm10: 100.0,            // µg/m³
  nitrogen_dioxide: 80.0, // µg/m³
  sulphur_dioxide: 80.0,  // µg/m³
  carbon_monoxide: 2.0,   // mg/m³
  ozone: 100.0            // µg/m³
};

// DOM Content Loaded - Initialization
document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  initSearchAutocomplete();
  initScaleSelector();
  initPresets();
  initModal();
  initTimeRangeControls();
  initHistoryControls();
  initPollutantSeriesToggles();

  // Initial Data Fetch (Default: New Delhi, India)
  fetchAirQuality({ city: state.currentCity });
});

/* ==========================================================================
   Navigation & Section Switching
   ========================================================================== */
function initNavigation() {
  const navLinks = document.querySelectorAll('.nav-link');
  navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetSection = link.getAttribute('data-section');
      switchSection(targetSection);
    });
  });

  // Manual Refresh Button
  const refreshBtn = document.getElementById('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      refreshBtn.querySelector('i').classList.add('fa-spin');
      const params = state.currentCoords 
        ? { lat: state.currentCoords.lat, lon: state.currentCoords.lon }
        : { city: state.currentCity };

      fetchAirQuality(params, () => {
        setTimeout(() => refreshBtn.querySelector('i').classList.remove('fa-spin'), 600);
      });
    });
  }

  // Browser Geolocation ("My Location") Button
  const currentLocBtn = document.getElementById('currentLocBtn');
  if (currentLocBtn) {
    currentLocBtn.addEventListener('click', () => {
      if (!navigator.geolocation) {
        showAlert('Geolocation is not supported by your browser.', 'warning');
        return;
      }
      currentLocBtn.disabled = true;
      currentLocBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Locating...';

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          currentLocBtn.disabled = false;
          currentLocBtn.innerHTML = '<i class="fa-solid fa-location-arrow"></i> My Location';
          const lat = parseFloat(pos.coords.latitude.toFixed(4));
          const lon = parseFloat(pos.coords.longitude.toFixed(4));
          state.currentCoords = { lat, lon };
          state.currentCity = null;
          fetchAirQuality({ lat, lon });
        },
        (err) => {
          currentLocBtn.disabled = false;
          currentLocBtn.innerHTML = '<i class="fa-solid fa-location-arrow"></i> My Location';
          showAlert(`Geolocation failed: ${err.message}. Using default location.`, 'warning');
        },
        { timeout: 10000, enableHighAccuracy: true }
      );
    });
  }
}

function switchSection(sectionId) {
  state.activeSection = sectionId;

  // Update nav links active class
  document.querySelectorAll('.nav-link').forEach(link => {
    link.classList.toggle('active', link.getAttribute('data-section') === sectionId);
  });

  // Update page sections
  document.querySelectorAll('.page-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const targetEl = document.getElementById(`section${sectionId.charAt(0).toUpperCase() + sectionId.slice(1)}`);
  if (targetEl) {
    targetEl.classList.add('active');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    // Re-render / resize charts when entering Analysis tab
    if (sectionId === 'analysis' && state.currentData) {
      setTimeout(() => renderAllCharts(state.currentData), 50);
    }

    // Refresh history if history section opened
    if (sectionId === 'history') {
      loadHistoryTable();
    }
  }
}

/* ==========================================================================
   API Call: Fetch Air Quality Data
   ========================================================================== */
async function fetchAirQuality(params, callback) {
  showSkeletons();
  clearAlert();

  let url = '/api/air-quality?';
  if (params.city) {
    url += `city=${encodeURIComponent(params.city)}`;
  } else if (params.lat !== undefined && params.lon !== undefined) {
    url += `lat=${params.lat}&lon=${params.lon}`;
  } else {
    url += `city=New%20Delhi`;
  }

  try {
    const response = await fetch(url);
    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch air quality data from server.');
    }

    state.currentData = data;
    if (data.location) {
      state.currentCity = data.location.name;
      state.currentCoords = { lat: data.location.latitude, lon: data.location.longitude };
    }

    // Populate UI
    updateDashboardUI(data);

    // Render charts
    renderAllCharts(data);

    showAlert(`Successfully loaded air quality for ${data.location.name}.`, 'success', 3000);

  } catch (error) {
    console.error('Fetch error:', error);
    showAlert(`Error: ${error.message}`, 'danger');
  } finally {
    hideSkeletons();
    if (callback) callback();
  }
}

/* ==========================================================================
   UI Updates: Dashboard & Metrics
   ========================================================================== */
function updateDashboardUI(data) {
  const loc = data.location;
  const scales = data.scales;
  const currentScaleKey = state.currentScale;
  const activeScaleData = scales[currentScaleKey] || scales.indian_cpcb;

  // 1. Meta Header
  const locTitle = document.getElementById('locationTitle');
  if (locTitle) {
    const fullLoc = [loc.name, loc.admin1, loc.country].filter(Boolean).join(', ');
    locTitle.textContent = fullLoc || loc.name;
  }

  const coordsBadge = document.getElementById('coordsBadge');
  if (coordsBadge) {
    coordsBadge.innerHTML = `<i class="fa-solid fa-compass"></i> Lat: ${loc.latitude.toFixed(2)}, Lon: ${loc.longitude.toFixed(2)}`;
  }

  const timezoneBadge = document.getElementById('timezoneBadge');
  if (timezoneBadge) {
    timezoneBadge.innerHTML = `<i class="fa-regular fa-clock"></i> ${data.timezone || 'UTC'}`;
  }

  const obsTime = document.getElementById('observationTime');
  if (obsTime) {
    obsTime.textContent = formatTimestamp(data.timestamp);
  }

  const lastUpdate = document.getElementById('lastUpdatedTime');
  if (lastUpdate) {
    lastUpdate.textContent = new Date().toLocaleTimeString();
  }

  const footerServerTime = document.getElementById('footerServerTime');
  if (footerServerTime) {
    footerServerTime.textContent = `Server Time: ${data.server_time || new Date().toISOString()}`;
  }

  // 2. Active Scale Badge
  const activeScaleBadge = document.getElementById('activeScaleBadge');
  if (activeScaleBadge) {
    activeScaleBadge.textContent = activeScaleData.name;
  }

  // 3. Gauge Value & Visual Arc
  updateGauge(activeScaleData.aqi, activeScaleData.category, activeScaleData.color, currentScaleKey);

  // 4. Dominant Pollutant Box
  const dominantPollutantName = document.getElementById('dominantPollutantName');
  if (dominantPollutantName) {
    const cpcb = scales.indian_cpcb;
    if (cpcb && cpcb.dominant_pollutant_name) {
      dominantPollutantName.textContent = `${cpcb.dominant_pollutant_name} (${cpcb.dominant_pollutant}) [Sub-Index: ${cpcb.aqi}]`;
    } else {
      dominantPollutantName.textContent = 'Data Not Available';
    }
  }

  // 5. Health Recommendations Card
  updateHealthCard(scales.indian_cpcb);

  // 6. Scales Comparison Grid
  updateScalesComparison(scales);

  // 7. Pollutants Cards Grid
  updatePollutantCards(data.pollutants);
}

/* ==========================================================================
   Gauge Calculation & Arc Animation
   ========================================================================== */
function updateGauge(aqiValue, category, color, scaleKey) {
  const aqiNumberEl = document.getElementById('aqiNumber');
  const aqiCatBadge = document.getElementById('aqiCategoryBadge');
  const gaugeProgress = document.getElementById('gaugeProgress');

  if (!aqiNumberEl || !gaugeProgress) return;

  const aqi = aqiValue !== null && aqiValue !== undefined ? Math.round(aqiValue) : null;
  aqiNumberEl.textContent = aqi !== null ? aqi : '--';
  aqiCatBadge.textContent = category || 'Unknown';
  aqiCatBadge.style.backgroundColor = color || '#94a3b8';
  aqiCatBadge.style.color = getContrastColor(color || '#94a3b8');

  // Total semi-circle dash length: PI * R = 3.14159 * 80 = 251.32
  const maxArc = 251.32;
  let maxScale = 500;
  if (scaleKey === 'european_eaqi') maxScale = 100;

  let fraction = 0;
  if (aqi !== null) {
    fraction = Math.min(1.0, Math.max(0.0, aqi / maxScale));
  }

  // Stroke Dashoffset: 251.32 means 0% filled; 0 means 100% filled
  const offset = maxArc - (fraction * maxArc);
  gaugeProgress.style.strokeDashoffset = offset;
  gaugeProgress.style.stroke = color || '#10b981';
}

/* ==========================================================================
   Health Recommendations
   ========================================================================== */
function updateHealthCard(cpcbData) {
  if (!cpcbData) return;

  const healthImpactSummary = document.getElementById('healthImpactSummary');
  const healthImpactText = document.getElementById('healthImpactText');
  const recGeneral = document.getElementById('recGeneral');
  const recSensitive = document.getElementById('recSensitive');
  const recExercise = document.getElementById('recExercise');
  const recAction = document.getElementById('recAction');

  if (healthImpactSummary) {
    healthImpactSummary.textContent = `${cpcbData.category} Air Quality`;
    healthImpactSummary.className = `badge ${cpcbData.badge_class || 'badge-warning'}`;
  }

  if (healthImpactText) {
    healthImpactText.textContent = cpcbData.health_impact || 'No health impact information available.';
  }

  const rec = cpcbData.recommendation || {};
  if (recGeneral) recGeneral.textContent = rec.general || 'Normal outdoor activities.';
  if (recSensitive) recSensitive.textContent = rec.sensitive || 'No specific restrictions.';
  if (recExercise) recExercise.textContent = rec.exercise || 'Outdoor exercise is safe.';
  if (recAction) recAction.textContent = rec.action || 'Keep windows open for ventilation.';
}

/* ==========================================================================
   International Scales Comparison
   ========================================================================== */
function updateScalesComparison(scales) {
  const cpcb = scales.indian_cpcb || {};
  const us = scales.us_epa || {};
  const eu = scales.european_eaqi || {};

  // Indian CPCB
  const valCPCB = document.getElementById('scaleValCPCB');
  const catCPCB = document.getElementById('scaleCatCPCB');
  if (valCPCB) valCPCB.textContent = cpcb.aqi !== null ? cpcb.aqi : '--';
  if (catCPCB) {
    catCPCB.textContent = cpcb.category || '--';
    catCPCB.style.color = cpcb.color || '#334155';
  }

  // US EPA
  const valUS = document.getElementById('scaleValUS');
  const catUS = document.getElementById('scaleCatUS');
  if (valUS) valUS.textContent = us.aqi !== null ? Math.round(us.aqi) : '--';
  if (catUS) {
    catUS.textContent = us.category || '--';
    catUS.style.color = us.color || '#334155';
  }

  // European EAQI
  const valEU = document.getElementById('scaleValEU');
  const catEU = document.getElementById('scaleCatEU');
  if (valEU) valEU.textContent = eu.aqi !== null ? Math.round(eu.aqi) : '--';
  if (catEU) {
    catEU.textContent = eu.category || '--';
    catEU.style.color = eu.color || '#334155';
  }

  // Highlight active box
  document.getElementById('scaleBoxCPCB')?.classList.toggle('active-scale-box', state.currentScale === 'indian_cpcb');
  document.getElementById('scaleBoxUS')?.classList.toggle('active-scale-box', state.currentScale === 'us_epa');
  document.getElementById('scaleBoxEU')?.classList.toggle('active-scale-box', state.currentScale === 'european_eaqi');
}

/* ==========================================================================
   Key Pollutants Cards Grid
   ========================================================================== */
function updatePollutantCards(pollutants) {
  const grid = document.getElementById('pollutantsGrid');
  if (!grid) return;

  if (!pollutants || pollutants.length === 0) {
    grid.innerHTML = '<p class="text-muted">No pollutant concentration data returned.</p>';
    return;
  }

  let html = '';
  pollutants.forEach(item => {
    const val = item.value !== null && item.value !== undefined ? item.value.toFixed(1) : '--';
    const standard = item.standard_24h || 100;
    const ratio = item.value !== null ? (item.value / standard) * 100 : 0;
    const pct = Math.min(100, Math.max(0, ratio));

    let barColor = '#10b981'; // Green
    if (ratio > 200) barColor = '#ef4444'; // Red
    else if (ratio > 100) barColor = '#f97316'; // Orange
    else if (ratio > 50) barColor = '#f59e0b'; // Amber

    const subindexBadge = item.cpcb_subindex !== null && item.cpcb_subindex !== undefined
      ? `<span class="pollutant-subindex-badge">CPCB Sub-Index: ${item.cpcb_subindex}</span>`
      : '';

    html += `
      <div class="pollutant-card">
        <div class="pollutant-card-top">
          <div class="pollutant-name-wrap">
            <h4>${item.name}</h4>
            <span class="pollutant-fullname">${item.full_name}</span>
          </div>
          ${subindexBadge}
        </div>

        <div class="pollutant-val-row">
          <span class="pollutant-val">${val}</span>
          <span class="pollutant-unit">${item.unit}</span>
        </div>

        <div class="pollutant-standard-bar">
          <div class="bar-labels">
            <span>24h Safe Limit: ${standard} ${item.unit}</span>
            <span><strong>${ratio.toFixed(0)}%</strong> of standard</span>
          </div>
          <div class="bar-track">
            <div class="bar-fill" style="width: ${pct}%; background-color: ${barColor};"></div>
          </div>
        </div>

        <div class="pollutant-source">
          <strong>Primary Origin:</strong> ${item.source}
        </div>
      </div>
    `;
  });

  grid.innerHTML = html;
}

/* ==========================================================================
   Chart.js Visualizations
   ========================================================================== */
function renderAllCharts(data) {
  if (!data || !data.hourly_trends) return;

  const trends = data.hourly_trends;
  const times = trends.times || [];
  const totalPoints = times.length;

  if (totalPoints === 0) return;

  // Slice points based on activeHours selection (e.g., 24, 48, 72)
  const count = Math.min(state.activeHours, totalPoints);
  // Find current index to center or take surrounding points
  let currentIdx = times.findIndex(t => t === data.timestamp);
  if (currentIdx === -1) currentIdx = Math.floor(totalPoints / 2);

  // Take half past, half future for best perspective
  let startIdx = Math.max(0, currentIdx - Math.floor(count / 2));
  let endIdx = Math.min(totalPoints, startIdx + count);
  if (endIdx - startIdx < count) {
    startIdx = Math.max(0, endIdx - count);
  }

  const slicedTimes = times.slice(startIdx, endIdx);
  const slicedDataTypes = (trends.data_types || []).slice(startIdx, endIdx);

  // Format labels for X axis: "HH:mm (DD MMM)"
  const labels = slicedTimes.map(t => {
    try {
      const d = new Date(t);
      const day = d.getDate();
      const month = d.toLocaleString('en-US', { month: 'short' });
      const hours = String(d.getHours()).padStart(2, '0');
      return `${hours}:00 (${day} ${month})`;
    } catch {
      return t;
    }
  });

  // 1. Chart: AQI Temporal Trend (with Observation vs Forecast Demarcation)
  renderAqiTrendChart(labels, slicedDataTypes, {
    cpcb: (trends.cpcb_aqi || []).slice(startIdx, endIdx),
    us: (trends.us_aqi || []).slice(startIdx, endIdx),
    eu: (trends.european_aqi || []).slice(startIdx, endIdx)
  });

  // 2. Chart: Multi-Pollutant Hourly Dynamics
  renderPollutantsTrendChart(labels, {
    pm2_5: (trends.pm2_5 || []).slice(startIdx, endIdx),
    pm10: (trends.pm10 || []).slice(startIdx, endIdx),
    nitrogen_dioxide: (trends.nitrogen_dioxide || []).slice(startIdx, endIdx),
    ozone: (trends.ozone || []).slice(startIdx, endIdx),
    sulphur_dioxide: (trends.sulphur_dioxide || []).slice(startIdx, endIdx),
    carbon_monoxide: (trends.carbon_monoxide_mg || []).slice(startIdx, endIdx)
  });

  // 3. Chart: Current Concentrations vs Safe Standards
  renderStandardsBarChart(data.pollutants);
}

// Chart 1: AQI Temporal Trend
function renderAqiTrendChart(labels, dataTypes, aqiSeries) {
  const ctx = document.getElementById('aqiTrendChart');
  if (!ctx) return;

  if (state.charts.aqiTrend) {
    state.charts.aqiTrend.destroy();
  }

  // Differentiate historical observations from forecast using point styling
  const pointBgColors = dataTypes.map(t => t.includes('Past') || t.includes('Obs') ? '#0284c7' : '#94a3b8');
  const pointRadii = dataTypes.map(t => t.includes('Past') || t.includes('Obs') ? 4 : 3);

  state.charts.aqiTrend = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Indian CPCB NAQI',
          data: aqiSeries.cpcb,
          borderColor: '#0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.08)',
          fill: true,
          tension: 0.3,
          borderWidth: 2.5,
          pointBackgroundColor: pointBgColors,
          pointRadius: pointRadii,
          pointHoverRadius: 6
        },
        {
          label: 'US EPA AQI',
          data: aqiSeries.us,
          borderColor: '#f59e0b',
          borderDash: [5, 5],
          tension: 0.3,
          borderWidth: 2,
          pointRadius: 2,
          fill: false
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: {
        mode: 'index',
        intersect: false
      },
      plugins: {
        legend: {
          position: 'top',
          labels: { font: { family: 'Inter', size: 12 } }
        },
        tooltip: {
          callbacks: {
            footer: (tooltipItems) => {
              const idx = tooltipItems[0].dataIndex;
              return `Phase: ${dataTypes[idx] || 'Observation'}`;
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Air Quality Index Value', font: { weight: 600 } },
          grid: { color: '#f1f5f9' }
        },
        x: {
          grid: { display: false },
          ticks: { maxRotation: 45, autoSkip: true, maxTicksLimit: 12 }
        }
      }
    }
  });
}

// Chart 2: Hourly Pollutants Breakdown
function renderPollutantsTrendChart(labels, seriesMap) {
  const ctx = document.getElementById('pollutantsTrendChart');
  if (!ctx) return;

  if (state.charts.pollutantsTrend) {
    state.charts.pollutantsTrend.destroy();
  }

  const datasetConfigs = {
    pm2_5: { label: 'PM2.5 (µg/m³)', color: '#ef4444', defaultVisible: true },
    pm10: { label: 'PM10 (µg/m³)', color: '#f97316', defaultVisible: true },
    nitrogen_dioxide: { label: 'NO₂ (µg/m³)', color: '#3b82f6', defaultVisible: true },
    ozone: { label: 'O₃ (µg/m³)', color: '#8b5cf6', defaultVisible: false },
    sulphur_dioxide: { label: 'SO₂ (µg/m³)', color: '#10b981', defaultVisible: false },
    carbon_monoxide: { label: 'CO (mg/m³)', color: '#64748b', defaultVisible: false }
  };

  const datasets = Object.keys(datasetConfigs).map(key => {
    const cfg = datasetConfigs[key];
    const checkbox = document.querySelector(`#pollutantToggleRow input[data-series="${key}"]`);
    const isVisible = checkbox ? checkbox.checked : cfg.defaultVisible;

    return {
      key: key,
      label: cfg.label,
      data: seriesMap[key] || [],
      borderColor: cfg.color,
      backgroundColor: cfg.color,
      tension: 0.3,
      borderWidth: 2,
      pointRadius: 2,
      hidden: !isVisible
    };
  });

  state.charts.pollutantsTrend = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }, // Controlled by custom checkboxes
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y !== null ? ctx.parsed.y.toFixed(1) : 'N/A'}`
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Concentration (µg/m³; CO in mg/m³)', font: { weight: 600 } },
          grid: { color: '#f1f5f9' }
        },
        x: {
          grid: { display: false },
          ticks: { maxRotation: 45, autoSkip: true, maxTicksLimit: 12 }
        }
      }
    }
  });
}

// Chart 3: Pollutant Level vs CPCB Standards Bar Chart
function renderStandardsBarChart(pollutants) {
  const ctx = document.getElementById('standardsBarChart');
  if (!ctx || !pollutants) return;

  if (state.charts.standardsBar) {
    state.charts.standardsBar.destroy();
  }

  const labels = [];
  const currentValues = [];
  const standardLimits = [];
  const barColors = [];

  pollutants.forEach(item => {
    labels.push(item.name);
    const val = item.value !== null ? item.value : 0;
    const std = item.standard_24h || 100;
    currentValues.push(val);
    standardLimits.push(std);

    // Color bar by ratio
    const ratio = val / std;
    if (ratio > 2.0) barColors.push('#ef4444');
    else if (ratio > 1.0) barColors.push('#f97316');
    else barColors.push('#10b981');
  });

  state.charts.standardsBar = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: labels,
      datasets: [
        {
          label: 'Current Measured Level',
          data: currentValues,
          backgroundColor: barColors,
          borderRadius: 6
        },
        {
          label: 'CPCB 24h Safe Threshold',
          data: standardLimits,
          backgroundColor: '#e2e8f0',
          borderColor: '#94a3b8',
          borderWidth: 1,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'top' },
        tooltip: {
          callbacks: {
            afterBody: (items) => {
              const idx = items[0].dataIndex;
              const cur = currentValues[idx];
              const std = standardLimits[idx];
              const pct = std > 0 ? ((cur / std) * 100).toFixed(0) : 0;
              return `Status: ${pct}% of safe permissible limit`;
            }
          }
        }
      },
      scales: {
        y: {
          beginAtZero: true,
          title: { display: true, text: 'Concentration (µg/m³; CO in mg/m³)', font: { weight: 600 } },
          grid: { color: '#f1f5f9' }
        },
        x: { grid: { display: false } }
      }
    }
  });
}

/* ==========================================================================
   Scale Selector Toggle
   ========================================================================== */
function initScaleSelector() {
  const scaleSelect = document.getElementById('scaleSelect');
  if (!scaleSelect) return;

  scaleSelect.addEventListener('change', (e) => {
    state.currentScale = e.target.value;
    if (state.currentData) {
      updateDashboardUI(state.currentData);
    }
  });
}

/* ==========================================================================
   Search Autocomplete & Input
   ========================================================================== */
function initSearchAutocomplete() {
  const cityInput = document.getElementById('cityInput');
  const searchBtn = document.getElementById('searchBtn');
  const clearBtn = document.getElementById('clearSearchBtn');
  const resultsDiv = document.getElementById('autocompleteResults');

  if (!cityInput) return;

  // Input debounced listener
  cityInput.addEventListener('input', (e) => {
    const val = e.target.value.trim();
    if (clearBtn) clearBtn.style.display = val.length > 0 ? 'block' : 'none';

    clearTimeout(state.searchDebounceTimer);
    if (val.length < 2) {
      if (resultsDiv) resultsDiv.style.display = 'none';
      return;
    }

    state.searchDebounceTimer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search-cities?q=${encodeURIComponent(val)}`);
        const json = await res.json();
        if (json.success && json.results && json.results.length > 0) {
          renderAutocompleteResults(json.results);
        } else {
          if (resultsDiv) resultsDiv.style.display = 'none';
        }
      } catch (err) {
        console.error('Autocomplete error:', err);
      }
    }, 280);
  });

  // Clear button
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      cityInput.value = '';
      clearBtn.style.display = 'none';
      if (resultsDiv) resultsDiv.style.display = 'none';
      cityInput.focus();
    });
  }

  // Trigger search on button click
  if (searchBtn) {
    searchBtn.addEventListener('click', () => {
      const q = cityInput.value.trim();
      if (q) {
        state.currentCity = q;
        state.currentCoords = null;
        if (resultsDiv) resultsDiv.style.display = 'none';
        fetchAirQuality({ city: q });
      }
    });
  }

  // Trigger search on Enter key
  cityInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const q = cityInput.value.trim();
      if (q) {
        state.currentCity = q;
        state.currentCoords = null;
        if (resultsDiv) resultsDiv.style.display = 'none';
        fetchAirQuality({ city: q });
      }
    }
  });

  // Hide autocomplete on click outside
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-box')) {
      if (resultsDiv) resultsDiv.style.display = 'none';
    }
  });
}

function renderAutocompleteResults(cities) {
  const resultsDiv = document.getElementById('autocompleteResults');
  const cityInput = document.getElementById('cityInput');
  if (!resultsDiv) return;

  let html = '';
  cities.forEach(c => {
    html += `
      <div class="autocomplete-item" data-name="${c.name}" data-lat="${c.latitude}" data-lon="${c.longitude}">
        <i class="fa-solid fa-location-dot"></i>
        <span><strong>${c.name}</strong>, ${[c.admin1, c.country].filter(Boolean).join(', ')}</span>
      </div>
    `;
  });

  resultsDiv.innerHTML = html;
  resultsDiv.style.display = 'block';

  resultsDiv.querySelectorAll('.autocomplete-item').forEach(item => {
    item.addEventListener('click', () => {
      const cityName = item.getAttribute('data-name');
      const lat = parseFloat(item.getAttribute('data-lat'));
      const lon = parseFloat(item.getAttribute('data-lon'));

      cityInput.value = cityName;
      resultsDiv.style.display = 'none';
      state.currentCity = cityName;
      state.currentCoords = { lat, lon };
      fetchAirQuality({ lat, lon });
    });
  });
}

/* ==========================================================================
   Quick Preset Locations
   ========================================================================== */
function initPresets() {
  const chips = document.querySelectorAll('.chip');
  chips.forEach(chip => {
    chip.addEventListener('click', () => {
      chips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');

      const cityName = chip.getAttribute('data-city');
      const cityInput = document.getElementById('cityInput');
      if (cityInput) cityInput.value = cityName;

      state.currentCity = cityName;
      state.currentCoords = null;
      fetchAirQuality({ city: cityName });
    });
  });
}

/* ==========================================================================
   Modal Dialog: Custom Coordinates
   ========================================================================== */
function initModal() {
  const coordModalBtn = document.getElementById('coordModalBtn');
  const modal = document.getElementById('coordModal');
  const closeModalBtn = document.getElementById('closeCoordModal');
  const cancelCoordBtn = document.getElementById('cancelCoordBtn');
  const submitCoordBtn = document.getElementById('submitCoordBtn');

  if (!modal) return;

  const openModal = () => modal.classList.add('active');
  const closeModal = () => modal.classList.remove('active');

  if (coordModalBtn) coordModalBtn.addEventListener('click', openModal);
  if (closeModalBtn) closeModalBtn.addEventListener('click', closeModal);
  if (cancelCoordBtn) cancelCoordBtn.addEventListener('click', closeModal);

  // Close when clicking modal backdrop
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });

  // Preset links in modal
  document.querySelectorAll('.coord-sample').forEach(a => {
    a.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById('inputLat').value = a.getAttribute('data-lat');
      document.getElementById('inputLon').value = a.getAttribute('data-lon');
    });
  });

  // Submit Coordinates
  if (submitCoordBtn) {
    submitCoordBtn.addEventListener('click', () => {
      const latVal = parseFloat(document.getElementById('inputLat').value);
      const lonVal = parseFloat(document.getElementById('inputLon').value);

      if (isNaN(latVal) || latVal < -90 || latVal > 90) {
        showAlert('Please enter a valid Latitude between -90 and 90.', 'warning');
        return;
      }
      if (isNaN(lonVal) || lonVal < -180 || lonVal > 180) {
        showAlert('Please enter a valid Longitude between -180 and 180.', 'warning');
        return;
      }

      closeModal();
      state.currentCoords = { lat: latVal, lon: lonVal };
      state.currentCity = null;
      fetchAirQuality({ lat: latVal, lon: lonVal });
    });
  }
}

/* ==========================================================================
   Time Range Filter Controls
   ========================================================================== */
function initTimeRangeControls() {
  const buttons = document.querySelectorAll('.time-btn');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      buttons.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeHours = parseInt(btn.getAttribute('data-hours'), 10) || 24;
      if (state.currentData) {
        renderAllCharts(state.currentData);
      }
    });
  });
}

/* ==========================================================================
   Pollutant Series Checkbox Toggles
   ========================================================================== */
function initPollutantSeriesToggles() {
  const checkboxes = document.querySelectorAll('#pollutantToggleRow input[type="checkbox"]');
  checkboxes.forEach(cb => {
    cb.addEventListener('change', () => {
      const seriesKey = cb.getAttribute('data-series');
      if (state.charts.pollutantsTrend) {
        const dataset = state.charts.pollutantsTrend.data.datasets.find(d => d.key === seriesKey);
        if (dataset) {
          dataset.hidden = !cb.checked;
          state.charts.pollutantsTrend.update();
        }
      }
    });
  });
}

/* ==========================================================================
   SQLite History Log Operations
   ========================================================================== */
async function loadHistoryTable() {
  const tableBody = document.getElementById('historyTableBody');
  if (!tableBody) return;

  try {
    const res = await fetch('/api/history?limit=25');
    const data = await res.json();

    if (!data.success || !data.history || data.history.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="10" class="text-center" style="padding:24px; color:#64748b;">No recent queries logged yet. Search a city to create entries.</td></tr>';
      return;
    }

    let rowsHtml = '';
    data.history.forEach((row, i) => {
      const aqi = row.aqi_in !== null ? row.aqi_in : (row.aqi_us || '--');
      const cat = row.category_in || row.category_us || 'N/A';
      const badgeClass = getBadgeClassForCategory(cat);

      rowsHtml += `
        <tr>
          <td>${i + 1}</td>
          <td><strong>${row.location_name}</strong>${row.country ? ', ' + row.country : ''}</td>
          <td><code>${row.latitude.toFixed(2)}, ${row.longitude.toFixed(2)}</code></td>
          <td><span class="badge ${badgeClass}">${aqi}</span></td>
          <td>${cat}</td>
          <td><strong>${row.dominant_pollutant || 'N/A'}</strong></td>
          <td>${row.pm25 !== null ? row.pm25.toFixed(1) + ' µg' : '--'}</td>
          <td>${row.pm10 !== null ? row.pm10.toFixed(1) + ' µg' : '--'}</td>
          <td><small>${formatTimestamp(row.timestamp)}</small></td>
          <td>
            <button class="btn btn-secondary btn-sm" onclick="loadLocationFromHistory(${row.latitude}, ${row.longitude}, '${encodeURIComponent(row.location_name)}')">
              <i class="fa-solid fa-arrow-up-right-from-square"></i> View
            </button>
          </td>
        </tr>
      `;
    });

    tableBody.innerHTML = rowsHtml;
  } catch (err) {
    console.error('Failed to load history:', err);
    tableBody.innerHTML = `<tr><td colspan="10" class="text-center text-danger">Failed to fetch database history: ${err.message}</td></tr>`;
  }
}

function initHistoryControls() {
  const clearHistoryBtn = document.getElementById('clearHistoryBtn');
  if (clearHistoryBtn) {
    clearHistoryBtn.addEventListener('click', async () => {
      if (!confirm('Are you sure you want to clear all persistent search records from the database?')) {
        return;
      }
      try {
        const res = await fetch('/api/history/clear', { method: 'POST' });
        const json = await res.json();
        if (json.success) {
          showAlert('History records cleared successfully.', 'success');
          loadHistoryTable();
        } else {
          showAlert(json.error || 'Failed to clear history.', 'danger');
        }
      } catch (err) {
        showAlert(`Error: ${err.message}`, 'danger');
      }
    });
  }
}

window.loadLocationFromHistory = function(lat, lon, encodedName) {
  const name = decodeURIComponent(encodedName);
  state.currentCity = name;
  state.currentCoords = { lat, lon };
  switchSection('dashboard');
  fetchAirQuality({ lat, lon });
};

/* ==========================================================================
   Utilities & Helpers
   ========================================================================== */
function showAlert(message, type = 'info', timeout = 5000) {
  const container = document.getElementById('alertContainer');
  if (!container) return;

  const alert = document.createElement('div');
  alert.className = `alert alert-${type}`;
  alert.innerHTML = `
    <span>${message}</span>
    <button class="alert-close">&times;</button>
  `;

  alert.querySelector('.alert-close').addEventListener('click', () => {
    alert.remove();
  });

  container.appendChild(alert);

  if (timeout > 0) {
    setTimeout(() => {
      if (alert.parentNode) alert.remove();
    }, timeout);
  }
}

function clearAlert() {
  const container = document.getElementById('alertContainer');
  if (container) container.innerHTML = '';
}

function showSkeletons() {
  const grid = document.getElementById('pollutantsGrid');
  if (grid && (!state.currentData || state.currentData.pollutants.length === 0)) {
    grid.innerHTML = `
      <div class="pollutant-card skeleton"></div>
      <div class="pollutant-card skeleton"></div>
      <div class="pollutant-card skeleton"></div>
      <div class="pollutant-card skeleton"></div>
      <div class="pollutant-card skeleton"></div>
      <div class="pollutant-card skeleton"></div>
    `;
  }
}

function hideSkeletons() {
  // Handled by updatePollutantCards
}

function formatTimestamp(isoStr) {
  if (!isoStr) return 'N/A';
  try {
    const d = new Date(isoStr);
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return isoStr;
  }
}

function getBadgeClassForCategory(category) {
  const cat = (category || '').toLowerCase();
  if (cat.includes('good')) return 'badge-good';
  if (cat.includes('satisfactory') || cat.includes('fair')) return 'badge-satisfactory';
  if (cat.includes('moderate')) return 'badge-moderate';
  if (cat.includes('very poor') || cat.includes('unhealthy')) return 'badge-very-poor';
  if (cat.includes('poor')) return 'badge-poor';
  if (cat.includes('severe') || cat.includes('hazardous')) return 'badge-severe';
  return 'badge-light';
}

function getContrastColor(hexColor) {
  // Convert hex to rgb
  let hex = hexColor.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const r = parseInt(hex.substring(0, 2), 16) || 0;
  const g = parseInt(hex.substring(2, 4), 16) || 0;
  const b = parseInt(hex.substring(4, 6), 16) || 0;
  const brightness = (r * 299 + g * 587 + b * 114) / 1000;
  return brightness > 140 ? '#0f172a' : '#ffffff';
}
