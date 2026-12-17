(function () {
  'use strict';

  var Store = window.KramaStore;
  var Icons = window.KramaIcons;

  var SPLASH_DURATION_MS = 1400;

  var appState = Store.loadState();
  var todayKey = Store.toDateKey(new Date());
  if (appState.profile) {
    Store.syncTodaySnapshot(appState, todayKey);
    Store.saveState(appState);
  }

  var now = new Date();
  var ui = {
    activeTab: 'today', // 'today' | 'calendar' | 'routine' | 'profile'
    progressView: 'today', // 'today' | 'mtd'
    openProfileSection: null, // null | 'edit' | 'appearance' | 'install' | 'backup'
    exportMenuOpen: false,
    animateScreen: true,
    onboardingStep: 1,
    onboardingName: '',
    onboardingFocuses: [],
    onboardingFocusDraft: '',
    onboardingGoals: [],
    onboardingEmoji: '',
    onboardingEmojiOpen: false,
    onboardingCustomTitle: '',
    onboardingError: '',
    settingsFocusDraft: '',
    routineEmoji: '',
    routineEmojiOpen: false,
    routineCustomTitle: '',
    calendarYear: now.getFullYear(),
    calendarMonth: now.getMonth(),
    selectedDateKey: todayKey,
    isStandalone: Boolean(window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone)
  };

  var noteSavedTimer = null;
  var toastTimer = null;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pickLatestGrapheme(str) {
    var trimmed = String(str || '').trim();
    if (!trimmed) return '';
    if (typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function') {
      var seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
      var list = [];
      var iter = seg.segment(trimmed)[Symbol.iterator]();
      var step = iter.next();
      while (!step.done) {
        list.push(step.value.segment);
        step = iter.next();
      }
      return list.length > 0 ? list[list.length - 1] : '';
    }
    var arr = Array.from(trimmed);
    return arr.length > 0 ? arr[arr.length - 1] : '';
  }

  function bindKeyboardIconInput(inputEl, clearBtnEl, onChange) {
    if (!inputEl) return;
    function syncIconValue() {
      var picked = pickLatestGrapheme(inputEl.value);
      inputEl.value = picked;
      if (clearBtnEl) {
        clearBtnEl.classList.toggle('is-active', !picked);
      }
      onChange(picked);
    }
    inputEl.addEventListener('input', function (e) {
      if (e && e.isComposing) return;
      syncIconValue();
    });
    inputEl.addEventListener('compositionend', syncIconValue);
    inputEl.addEventListener('change', syncIconValue);
    if (clearBtnEl) {
      clearBtnEl.addEventListener('click', function () {
        inputEl.value = '';
        clearBtnEl.classList.add('is-active');
        onChange('');
      });
    }
  }

  function renderGoalMarker(emoji) {
    if (!emoji) return '';
    return '<span class="goal-custom-glyph">' + escapeHtml(emoji) + '</span>';
  }

  function sortByCompletion(items, completedIds) {
    var pending = [];
    var done = [];
    for (var i = 0; i < items.length; i++) {
      if (completedIds.indexOf(items[i].id) !== -1) {
        done.push(items[i]);
      } else {
        pending.push(items[i]);
      }
    }
    return pending.concat(done);
  }

  function lerpRgb(a, b, t) {
    var clamped = Math.max(0, Math.min(1, t));
    var r = Math.round(a[0] + (b[0] - a[0]) * clamped);
    var g = Math.round(a[1] + (b[1] - a[1]) * clamped);
    var bl = Math.round(a[2] + (b[2] - a[2]) * clamped);
    return 'rgb(' + r + ', ' + g + ', ' + bl + ')';
  }

  /**
   * Maps completion ratio (0..1) along Lavender (<= 20%) -> Lilac (60%) -> Purple (100%).
   */
  function getCompletionStops(ratio) {
    var isLight = appState.settings.theme === 'light';
    var lavender = isLight ? [196, 181, 253] : [221, 214, 254]; // 20%
    var lilac = isLight ? [147, 51, 234] : [168, 85, 247];      // 60%
    var purple = isLight ? [109, 40, 217] : [124, 58, 237];     // 100%

    var r = Math.max(0, Math.min(1, ratio));
    var startColor = lerpRgb(lavender, lavender, 0);
    var endColor;
    if (r <= 0.2) {
      endColor = startColor;
    } else if (r <= 0.6) {
      endColor = lerpRgb(lavender, lilac, (r - 0.2) / 0.4);
    } else {
      endColor = lerpRgb(lilac, purple, (r - 0.6) / 0.4);
    }
    return {
      start: startColor,
      mid: r > 0.6 ? lerpRgb(lilac, lilac, 0) : endColor,
      end: endColor,
      cssGradient: 'linear-gradient(90deg, ' + startColor + ' 0%, ' + (r > 0.6 ? lerpRgb(lilac, lilac, 0) + ' 55%, ' : '') + endColor + ' 100%)'
    };
  }

  function applyTheme(theme) {
    var mode = theme === 'light' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', mode);
    var meta = document.getElementById('theme-color-meta');
    if (meta) {
      meta.setAttribute('content', mode === 'light' ? '#F4F2FA' : '#0D0B14');
    }
    appState.settings.theme = mode;
    Store.saveState(appState);
  }

  function getTimeGreeting(date) {
    var h = (date || new Date()).getHours();
    if (h >= 5 && h < 12) return 'Morning';
    if (h >= 12 && h < 17) return 'Afternoon';
    return 'Evening';
  }

  function formatDisplayDate(dateKey) {
    var d = Store.parseDateKey(dateKey);
    return d.toLocaleDateString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric'
    });
  }

  function formatMonthYear(year, monthIndex) {
    var d = new Date(year, monthIndex, 1);
    return d.toLocaleDateString(undefined, {
      month: 'long',
      year: 'numeric'
    });
  }

  function showToast(message) {
    var existing = document.getElementById('krama-toast');
    if (existing) existing.remove();
    if (toastTimer) clearTimeout(toastTimer);

    var shell = document.getElementById('device-shell');
    if (!shell) return;
    var el = document.createElement('div');
    el.id = 'krama-toast';
    el.className = 'toast-banner';
    el.textContent = message;
    shell.appendChild(el);

    toastTimer = setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2400);
  }

  /* Bottom Sheet Helper */
  function openSheet(htmlContent, onMount) {
    var backdrop = document.getElementById('sheet-backdrop');
    var panel = document.getElementById('sheet-panel');
    if (!backdrop || !panel) return;
    panel.innerHTML = htmlContent;
    backdrop.hidden = false;
    if (typeof onMount === 'function') onMount(panel);
  }

  function closeSheet() {
    var backdrop = document.getElementById('sheet-backdrop');
    var panel = document.getElementById('sheet-panel');
    if (backdrop) backdrop.hidden = true;
    if (panel) panel.innerHTML = '';
  }

  function addUniqueFocus(list, rawVal) {
    var val = String(rawVal || '').trim();
    if (!val) return false;
    var exists = list.some(function (item) {
      return item.toLowerCase() === val.toLowerCase();
    });
    if (!exists) list.push(val);
    return !exists;
  }

  function toggleFocusInList(list, value) {
    var idx = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].toLowerCase() === value.toLowerCase()) {
        idx = i;
        break;
      }
    }
    if (idx !== -1) {
      list.splice(idx, 1);
    } else {
      list.push(value);
    }
  }

  function buildFocusFieldHtml(focuses, draftValue, prefix) {
    var selectedMap = {};
    for (var i = 0; i < focuses.length; i++) {
      selectedMap[focuses[i].toLowerCase()] = true;
    }

    var presetChips = Store.QUICK_FOCUSES.map(function (label) {
      var active = !!selectedMap[label.toLowerCase()];
      return (
        '<button type="button" class="focus-chip' + (active ? ' is-selected' : '') + '" data-' + prefix + '-focus-preset="' + escapeHtml(label) + '">' +
          (active ? '✓ ' : '+ ') + escapeHtml(label) +
        '</button>'
      );
    }).join('');

    var selectedTags = focuses.length > 0
      ? '<div class="selected-focus-list">' +
          focuses.map(function (item, idx) {
            return (
              '<span class="focus-tag">' +
                '<span>' + escapeHtml(item) + '</span>' +
                '<button type="button" class="focus-tag-remove" aria-label="Remove ' + escapeHtml(item) + '" data-' + prefix + '-focus-remove="' + idx + '">' +
                  Icons.get('x') +
                '</button>' +
              '</span>'
            );
          }).join('') +
        '</div>'
      : '';

    return (
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
        '<div class="chip-grid">' + presetChips + '</div>' +
        '<div class="custom-goal-row">' +
          '<input id="' + prefix + '-motto" class="input-field" type="text" maxlength="50" placeholder="Add a custom focus (e.g., Product Prep)" value="' + escapeHtml(draftValue) + '" />' +
          '<button type="button" class="add-goal-btn" id="' + prefix + '-add-focus" aria-label="Add focus">' + Icons.get('plus') + '</button>' +
        '</div>' +
        selectedTags +
      '</div>'
    );
  }

  /* Onboarding Rendering */
  function renderOnboarding() {
    var root = document.getElementById('app-root');
    if (!root) return;

    if (ui.onboardingStep === 1) {
      var previewName = ui.onboardingName.trim() || 'Friend';
      var greeting = getTimeGreeting(new Date());
      var previewFocuses = ui.onboardingFocuses.slice();
      if (ui.onboardingFocusDraft.trim()) {
        addUniqueFocus(previewFocuses, ui.onboardingFocusDraft);
      }
      var previewMotto = previewFocuses.join(' · ');

      root.innerHTML =
        '<div class="onboarding-wrap screen-enter">' +
          '<div class="onboarding-topbar">' +
            '<div class="brand-lockup">' +
              Icons.logo(34) +
              '<span class="brand-lockup-name">Taadaa</span>' +
            '</div>' +
            '<span class="step-badge">Step 1 of 2</span>' +
          '</div>' +
          '<div class="onboarding-hero">' +
            '<h2>Build your daily rhythm.</h2>' +
            '<p>Small, repeatable steps compounded every day. Let\'s personalize your space.</p>' +
          '</div>' +
          '<div class="card" style="display:flex;flex-direction:column;gap:16px;">' +
            '<div>' +
              '<label class="field-label" for="ob-name">Your Name</label>' +
              '<input id="ob-name" class="input-field" type="text" maxlength="32" placeholder="e.g., Alex" value="' + escapeHtml(ui.onboardingName) + '" autocomplete="given-name" />' +
            '</div>' +
            '<div>' +
              '<label class="field-label" for="ob-motto">Daily Focus / Motto (Optional · Pick or Add Multiple)</label>' +
              buildFocusFieldHtml(ui.onboardingFocuses, ui.onboardingFocusDraft, 'ob') +
            '</div>' +
            '<div class="greeting-preview">' +
              '<div style="min-width:0;">' +
                '<div>Preview: <strong id="ob-greeting-preview">' + greeting + ', ' + escapeHtml(previewName) + '</strong></div>' +
                '<div class="greeting-preview-motto" id="ob-motto-preview"' + (previewMotto ? '' : ' hidden') + '></div>' +
              '</div>' +
              '<span class="preview-streak"><span class="inline-svg">' + Icons.get('flame') + '</span><span>0 Days</span></span>' +
            '</div>' +
            (ui.onboardingError ? '<div style="color:var(--danger);font-size:13px;font-weight:600;">' + escapeHtml(ui.onboardingError) + '</div>' : '') +
          '</div>' +
          '<div class="onboarding-footer">' +
            '<button type="button" class="btn-primary" id="ob-next-btn">Continue to Routine</button>' +
          '</div>' +
        '</div>';

      var nameInput = document.getElementById('ob-name');
      var mottoInput = document.getElementById('ob-motto');
      var previewEl = document.getElementById('ob-greeting-preview');
      var mottoPreviewEl = document.getElementById('ob-motto-preview');

      function updateMottoPreview() {
        var list = ui.onboardingFocuses.slice();
        if (ui.onboardingFocusDraft.trim()) {
          addUniqueFocus(list, ui.onboardingFocusDraft);
        }
        var text = list.join(' · ');
        if (text) {
          mottoPreviewEl.textContent = '“' + text + '”';
          mottoPreviewEl.hidden = false;
        } else {
          mottoPreviewEl.textContent = '';
          mottoPreviewEl.hidden = true;
        }
      }
      updateMottoPreview();

      nameInput.addEventListener('input', function () {
        ui.onboardingName = nameInput.value;
        ui.onboardingError = '';
        previewEl.textContent = greeting + ', ' + (ui.onboardingName.trim() || 'Friend');
      });

      mottoInput.addEventListener('input', function () {
        ui.onboardingFocusDraft = mottoInput.value;
        updateMottoPreview();
      });

      function addOnboardingFocus() {
        if (addUniqueFocus(ui.onboardingFocuses, ui.onboardingFocusDraft)) {
          ui.onboardingFocusDraft = '';
          renderOnboarding();
          var el = document.getElementById('ob-motto');
          if (el) el.focus();
        } else if (ui.onboardingFocusDraft.trim()) {
          ui.onboardingFocusDraft = '';
          renderOnboarding();
        }
      }

      document.getElementById('ob-add-focus').addEventListener('click', addOnboardingFocus);
      mottoInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          addOnboardingFocus();
        }
      });

      root.querySelectorAll('[data-ob-focus-preset]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          toggleFocusInList(ui.onboardingFocuses, btn.getAttribute('data-ob-focus-preset'));
          renderOnboarding();
        });
      });

      root.querySelectorAll('[data-ob-focus-remove]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = Number(btn.getAttribute('data-ob-focus-remove'));
          ui.onboardingFocuses.splice(idx, 1);
          renderOnboarding();
        });
      });

      document.getElementById('ob-next-btn').addEventListener('click', function () {
        if (!ui.onboardingName.trim()) {
          ui.onboardingError = 'Please enter your name to continue.';
          renderOnboarding();
          var el = document.getElementById('ob-name');
          if (el) el.focus();
          return;
        }
        if (ui.onboardingFocusDraft.trim()) {
          addUniqueFocus(ui.onboardingFocuses, ui.onboardingFocusDraft);
          ui.onboardingFocusDraft = '';
        }
        ui.onboardingError = '';
        ui.onboardingStep = 2;
        renderOnboarding();
      });
      return;
    }

    // Step 2 — Set Your Routine
    var selectedTitles = {};
    for (var i = 0; i < ui.onboardingGoals.length; i++) {
      selectedTitles[ui.onboardingGoals[i].title.toLowerCase()] = true;
    }

    var chipsHtml = Store.QUICK_GOALS.map(function (preset) {
      var isSelected = !!selectedTitles[preset.title.toLowerCase()];
      return (
        '<button type="button" class="quick-chip' + (isSelected ? ' is-selected' : '') + '" data-preset-title="' + escapeHtml(preset.title) + '" data-preset-emoji="' + escapeHtml(preset.emoji) + '">' +
          '<span>' + (isSelected ? '✓ ' : '+ ') + escapeHtml(preset.title) + '</span>' +
        '</button>'
      );
    }).join('');

    var selectedListHtml = ui.onboardingGoals.length > 0
      ? '<div class="selected-goals-list">' +
          ui.onboardingGoals.map(function (g, idx) {
            var marker = renderGoalMarker(g.emoji);
            return (
              '<div class="selected-goal-item">' +
                '<div class="selected-goal-left">' +
                  marker +
                  '<span>' + escapeHtml(g.title) + '</span>' +
                '</div>' +
                '<button type="button" class="icon-btn is-danger" aria-label="Remove ' + escapeHtml(g.title) + '" data-remove-ob="' + idx + '">' +
                  Icons.get('x') +
                '</button>' +
              '</div>'
            );
          }).join('') +
        '</div>'
      : '<div class="card" style="text-align:center;color:var(--text-muted);font-size:13.5px;">Tap quick-add pills above or add your own custom habit below.</div>';

    var count = ui.onboardingGoals.length;
    var canLaunch = count >= 2;
    var hintText = canLaunch
      ? count + ' daily habits ready · 50% daily secures your streak'
      : 'Add ' + (2 - count) + ' more goal' + (2 - count === 1 ? '' : 's') + ' to launch (minimum 2)';

    root.innerHTML =
      '<div class="onboarding-wrap screen-enter">' +
        '<div class="onboarding-topbar">' +
          '<button type="button" class="btn-secondary" id="ob-back-btn" style="min-height:36px;padding:6px 12px;font-size:13px;">' +
            '<span style="width:16px;height:16px;display:inline-flex;">' + Icons.get('chevronLeft') + '</span>' +
            'Back' +
          '</button>' +
          '<span class="step-badge">Step 2 of 2</span>' +
        '</div>' +
        '<div class="onboarding-hero">' +
          '<h2>Set your routine.</h2>' +
          '<p>Choose at least 2 daily goals. You can refine or reorder them anytime.</p>' +
        '</div>' +
        '<div>' +
          '<span class="field-label">Quick Add</span>' +
          '<div class="chip-grid">' + chipsHtml + '</div>' +
        '</div>' +
        '<div>' +
          '<span class="field-label">Custom Goal</span>' +
          '<div class="custom-goal-row">' +
            '<input id="ob-emoji-input" class="emoji-keyboard-input" type="text" placeholder="+" aria-label="Icon from keyboard" value="' + escapeHtml(ui.onboardingEmoji) + '" />' +
            '<input id="ob-custom-input" class="input-field" type="text" maxlength="44" placeholder="e.g., Meditate 10 mins" value="' + escapeHtml(ui.onboardingCustomTitle) + '" />' +
            '<button type="button" class="add-goal-btn" id="ob-add-custom" aria-label="Add custom goal">' + Icons.get('plus') + '</button>' +
          '</div>' +
        '</div>' +
        '<div>' +
          '<div class="section-header">' +
            '<span class="field-label" style="margin:0;">Your Daily Routine</span>' +
            '<span class="section-meta">' + count + ' selected</span>' +
          '</div>' +
          selectedListHtml +
        '</div>' +
        '<div class="onboarding-footer">' +
          '<button type="button" class="btn-primary" id="ob-launch-btn"' + (canLaunch ? '' : ' disabled') + '>Launch Taadaa</button>' +
          '<div class="onboarding-hint">' + hintText + '</div>' +
        '</div>' +
      '</div>';

    document.getElementById('ob-back-btn').addEventListener('click', function () {
      ui.onboardingStep = 1;
      renderOnboarding();
    });

    root.querySelectorAll('[data-preset-title]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var title = btn.getAttribute('data-preset-title');
        var emoji = btn.getAttribute('data-preset-emoji');
        var existingIdx = -1;
        for (var j = 0; j < ui.onboardingGoals.length; j++) {
          if (ui.onboardingGoals[j].title.toLowerCase() === title.toLowerCase()) {
            existingIdx = j;
            break;
          }
        }
        if (existingIdx !== -1) {
          ui.onboardingGoals.splice(existingIdx, 1);
        } else {
          ui.onboardingGoals.push({ title: title, emoji: emoji });
        }
        renderOnboarding();
      });
    });

    bindKeyboardIconInput(
      document.getElementById('ob-emoji-input'),
      null,
      function (val) { ui.onboardingEmoji = val; }
    );

    var customInput = document.getElementById('ob-custom-input');
    customInput.addEventListener('input', function () {
      ui.onboardingCustomTitle = customInput.value;
    });

    function addCustomFromOnboarding() {
      var val = ui.onboardingCustomTitle.trim();
      if (!val) return;
      var iconEl = document.getElementById('ob-emoji-input');
      var pickedEmoji = iconEl ? pickLatestGrapheme(iconEl.value) : ui.onboardingEmoji;
      var duplicate = ui.onboardingGoals.some(function (g) {
        return g.title.toLowerCase() === val.toLowerCase();
      });
      if (!duplicate) {
        ui.onboardingGoals.push({ title: val, emoji: pickedEmoji });
      }
      ui.onboardingCustomTitle = '';
      ui.onboardingEmoji = '';
      ui.onboardingEmojiOpen = false;
      renderOnboarding();
    }

    document.getElementById('ob-add-custom').addEventListener('click', addCustomFromOnboarding);
    customInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        addCustomFromOnboarding();
      }
    });

    root.querySelectorAll('[data-remove-ob]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var idx = Number(btn.getAttribute('data-remove-ob'));
        ui.onboardingGoals.splice(idx, 1);
        renderOnboarding();
      });
    });

    document.getElementById('ob-launch-btn').addEventListener('click', function () {
      if (ui.onboardingGoals.length < 2) return;
      todayKey = Store.toDateKey(new Date());
      appState.profile = {
        name: ui.onboardingName.trim(),
        motto: ui.onboardingFocuses.join(' · '),
        focuses: ui.onboardingFocuses.slice(),
        createdAt: todayKey
      };
      appState.goals = ui.onboardingGoals.map(function (g) {
        return {
          id: Store.generateId('goal'),
          title: g.title,
          emoji: g.emoji,
          createdAt: todayKey
        };
      });
      Store.syncTodaySnapshot(appState, todayKey);
      Store.saveState(appState);
      ui.activeTab = 'today';
      ui.selectedDateKey = todayKey;
      renderMainApp();
    });
  }

  /* Screen 1: Today */
  function renderTodayScreen() {
    var currentNow = new Date();
    var year = currentNow.getFullYear();
    var monthIndex = currentNow.getMonth();
    var greeting = getTimeGreeting(currentNow);
    var dayStats = Store.getDayStats(appState, todayKey, todayKey);
    var monthStats = Store.getMonthProgress(appState, year, monthIndex, todayKey);
    var mtdStats = Store.getMonthToDateProgress(appState, year, monthIndex, todayKey);
    var streaks = Store.computeStreaks(appState, todayKey);

    var streakLabel = streaks.currentStreak + 'd streak';
    var monthShort = currentNow.toLocaleDateString(undefined, { month: 'short' });
    var remainingLabel = monthStats.remainingDays === 0
      ? 'Last day'
      : monthStats.remainingDays + 'd left';

    var isMtd = ui.progressView === 'mtd';
    var heroBodyHtml = '';

    if (!isMtd) {
      var todayRatio = dayStats.goalCount > 0 ? Math.min(1, dayStats.completedCount / dayStats.goalCount) : 0;
      var todayGrad = getCompletionStops(todayRatio);
      var todayStatusText = dayStats.isPerfect
        ? 'All habits completed today'
        : dayStats.isStreakSecured
          ? 'Streak secured · ' + (dayStats.goalCount - dayStats.completedCount) + ' left for 100%'
          : 'Complete ' + dayStats.neededForStreak + ' more to lock your streak';

      heroBodyHtml =
        '<div class="hero-pct-row">' +
          '<div class="hero-pct-value">' + dayStats.roundedPercent + '<span>%</span></div>' +
          '<div class="hero-fraction">' + dayStats.completedCount + ' of ' + dayStats.goalCount + ' done</div>' +
        '</div>' +
        '<div class="progress-track" role="progressbar" aria-valuenow="' + dayStats.roundedPercent + '" aria-valuemin="0" aria-valuemax="100">' +
          '<div class="progress-fill" style="width:' + Math.min(100, dayStats.percent).toFixed(2) + '%;background:' + todayGrad.cssGradient + ';"></div>' +
          '<div class="progress-streak-mark' + (dayStats.isStreakSecured ? ' is-reached' : '') + '" title="50% Streak Threshold"></div>' +
        '</div>' +
        '<div class="hero-sub-meta">' +
          '<span>' + todayStatusText + '</span>' +
          '<span class="hero-meta-tag">' + (dayStats.isStreakSecured ? 'Streak locked' : '50% = Streak') + '</span>' +
        '</div>';
    } else {
      var mtdParts = mtdStats.mtdPercentFormatted.split('.');
      var mtdGrad = getCompletionStops(mtdStats.mtdPercent / 100);
      heroBodyHtml =
        '<div class="hero-pct-row">' +
          '<div class="hero-pct-value">' + mtdParts[0] + '.' + mtdParts[1] + '<span>%</span></div>' +
          '<div class="hero-fraction">' + mtdStats.completedTicks + ' / ' + mtdStats.mtdDenominator + ' tasks</div>' +
        '</div>' +
        '<div class="progress-track" role="progressbar" aria-valuenow="' + mtdStats.mtdPercentFormatted + '" aria-valuemin="0" aria-valuemax="100">' +
          '<div class="progress-fill" style="width:' + Math.min(100, mtdStats.mtdPercent).toFixed(2) + '%;background:' + mtdGrad.cssGradient + ';"></div>' +
        '</div>' +
        '<div class="hero-sub-meta">' +
          '<span>' + monthShort + ' 1–' + mtdStats.elapsedDays + ' · ' + remainingLabel + '</span>' +
          '<span>Full month: ' + monthStats.percentFormatted + '%</span>' +
        '</div>';
    }

    var orderedTodayGoals = sortByCompletion(appState.goals, dayStats.completedIds);
    var checklistHtml = orderedTodayGoals.length > 0
      ? '<div class="checklist-group">' +
          orderedTodayGoals.map(function (goal) {
            var isDone = dayStats.completedIds.indexOf(goal.id) !== -1;
            var marker = renderGoalMarker(goal.emoji);
            return (
              '<button type="button" class="task-row' + (isDone ? ' is-done' : '') + '" data-toggle-goal="' + escapeHtml(goal.id) + '" aria-pressed="' + (isDone ? 'true' : 'false') + '">' +
                '<span class="task-left">' +
                  marker +
                  '<span class="task-title">' + escapeHtml(goal.title) + '</span>' +
                '</span>' +
                '<span class="task-check-circle">' + Icons.get('check') + '</span>' +
              '</button>'
            );
          }).join('') +
        '</div>'
      : '<div class="card" style="text-align:center;color:var(--text-muted);font-size:13.5px;">No active goals yet. Tap Edit to add your routine.</div>';

    var anim = ui.animateScreen;
    return (
      '<div class="screen-scroll' + (anim ? ' screen-enter' : '') + '">' +
        '<header class="today-header">' +
          '<div class="header-identity">' +
            '<div class="header-logo">' + Icons.logo(38) + '</div>' +
            '<div class="header-titles">' +
              '<h1 class="header-greeting">' + greeting + ', ' + escapeHtml(appState.profile.name) + '</h1>' +
              '<div class="header-date">' + formatDisplayDate(todayKey) + '</div>' +
            '</div>' +
          '</div>' +
          '<div class="streak-pill' + (dayStats.isStreakSecured ? ' is-secured' : '') + '" title="Current daily streak (≥ 50% completion)">' +
            '<span class="inline-svg">' + Icons.get('flame') + '</span>' +
            '<span>' + streakLabel + '</span>' +
          '</div>' +
        '</header>' +

        '<section class="hero-progress-card' + (anim ? ' anim-stagger-1' : '') + '" aria-label="Progress overview">' +
          '<div class="hero-top-row">' +
            '<h2 class="hero-title">' + (isMtd ? 'Month to Date' : 'Today\'s Progress') + '</h2>' +
            '<div class="view-toggle" role="tablist" aria-label="Progress timeframe">' +
              '<button type="button" class="view-toggle-btn' + (!isMtd ? ' is-active' : '') + '" data-progress-view="today" role="tab" aria-selected="' + (!isMtd ? 'true' : 'false') + '">Today</button>' +
              '<button type="button" class="view-toggle-btn' + (isMtd ? ' is-active' : '') + '" data-progress-view="mtd" role="tab" aria-selected="' + (isMtd ? 'true' : 'false') + '">Month</button>' +
            '</div>' +
          '</div>' +
          heroBodyHtml +
        '</section>' +

        '<section class="routine-section' + (anim ? ' anim-stagger-2' : '') + '">' +
          '<div class="section-header">' +
            '<h3 class="section-title">TODAY\'S ROUTINE</h3>' +
            '<div class="section-actions">' +
              '<span class="section-meta">' + dayStats.completedCount + ' / ' + dayStats.goalCount + '</span>' +
              '<button type="button" class="section-link-btn" id="today-edit-routine">Edit</button>' +
            '</div>' +
          '</div>' +
          checklistHtml +
        '</section>' +

        '<section class="reflection-card' + (anim ? ' anim-stagger-3' : '') + '" aria-label="Daily reflection">' +
          '<div class="note-label-row">' +
            '<label for="eod-note-input">Daily Reflection</label>' +
            '<span class="note-saved-tag" id="note-saved-tag">Saved</span>' +
          '</div>' +
          '<input id="eod-note-input" class="note-input" type="text" maxlength="160" placeholder="One line on how today felt..." value="' + escapeHtml(dayStats.note) + '" />' +
        '</section>' +
      '</div>'
    );
  }

  function bindTodayEvents(container) {
    container.querySelectorAll('[data-progress-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var view = btn.getAttribute('data-progress-view');
        if (view === ui.progressView) return;
        ui.progressView = view;
        renderMainApp();
      });
    });

    var editRoutineBtn = document.getElementById('today-edit-routine');
    if (editRoutineBtn) {
      editRoutineBtn.addEventListener('click', function () {
        ui.activeTab = 'routine';
        ui.animateScreen = true;
        renderMainApp();
      });
    }

    container.querySelectorAll('[data-toggle-goal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var goalId = btn.getAttribute('data-toggle-goal');
        var goal = null;
        for (var i = 0; i < appState.goals.length; i++) {
          if (appState.goals[i].id === goalId) {
            goal = appState.goals[i];
            break;
          }
        }
        if (!goal) return;

        var result = Store.toggleTaskForDay(appState, todayKey, goalId, todayKey);
        Store.saveState(appState);

        if (result.justCompleted && window.navigator && typeof window.navigator.vibrate === 'function') {
          try { window.navigator.vibrate(12); } catch (e) {}
        }

        renderMainApp();

        if (result.justCompleted) {
          if (result.afterStats.goalCount > 0 && result.afterStats.completedCount >= result.afterStats.goalCount) {
            showToast('All habits completed today');
          } else if (result.beforeStats.percent < 50 && result.afterStats.percent >= 50) {
            showToast('Daily streak secured');
          }
        }
      });
    });

    var noteInput = document.getElementById('eod-note-input');
    var savedTag = document.getElementById('note-saved-tag');
    if (noteInput) {
      noteInput.addEventListener('input', function () {
        Store.setNoteForDay(appState, todayKey, noteInput.value, todayKey);
        Store.saveState(appState);
        if (savedTag) {
          savedTag.classList.add('is-visible');
          if (noteSavedTimer) clearTimeout(noteSavedTimer);
          noteSavedTimer = setTimeout(function () {
            savedTag.classList.remove('is-visible');
          }, 1200);
        }
      });
    }
  }

  /* Screen 2: Calendar */
  function renderCalendarScreen() {
    var year = ui.calendarYear;
    var monthIndex = ui.calendarMonth;
    var streaks = Store.computeStreaks(appState, todayKey);
    var consistency = Store.getMonthlyConsistency(appState, year, monthIndex, todayKey);
    var totalDays = Store.getDaysInMonth(year, monthIndex);
    var firstWeekday = new Date(year, monthIndex, 1).getDay(); // 0=Sun..6=Sat

    var todayObj = Store.parseDateKey(todayKey);
    var isCurrentMonth = todayObj.getFullYear() === year && todayObj.getMonth() === monthIndex;

    var cells = [];
    for (var blank = 0; blank < firstWeekday; blank++) {
      cells.push('<div class="cal-ring-cell is-empty"></div>');
    }

    var ringCirc = 94.25; // 2 * pi * 15
    for (var day = 1; day <= totalDays; day++) {
      var dateKey = Store.makeDateKey(year, monthIndex, day);
      var isFuture = dateKey > todayKey;
      var isToday = dateKey === todayKey;
      var isSelected = dateKey === ui.selectedDateKey;
      var stats = Store.getDayStats(appState, dateKey, todayKey);

      var ratio = !isFuture && stats.goalCount > 0 ? Math.min(1, stats.completedCount / stats.goalCount) : 0;
      var targetOffset = (ringCirc * (1 - ratio)).toFixed(2);
      var levelClass = '';
      if (!isFuture && stats.completedCount > 0) {
        if (stats.isPerfect) levelClass = ' level-perfect';
        else if (stats.isStreakSecured) levelClass = ' level-secured';
        else levelClass = ' level-partial';
      }

      var ringDelay = Math.min(day * 10, 260);
      var ringColors = getCompletionStops(ratio);
      var gradId = 'cal-grad-' + year + '-' + monthIndex + '-' + day;
      cells.push(
        '<button type="button" class="cal-ring-cell' + levelClass +
          (isToday ? ' is-today' : '') +
          (isSelected ? ' is-selected' : '') +
          (isFuture ? ' is-future' : '') + '"' +
          (isFuture ? ' disabled aria-disabled="true"' : ' data-cal-day="' + dateKey + '"') +
          ' style="--ring-offset:' + targetOffset + ';--ring-delay:' + ringDelay + 'ms;--ring-color:' + ringColors.end + ';"' +
          ' aria-label="' + formatDisplayDate(dateKey) + ', ' + stats.completedCount + ' of ' + stats.goalCount + ' completed">' +
          '<svg class="cal-ring-svg" viewBox="0 0 36 36" aria-hidden="true">' +
            (ratio > 0
              ? '<defs><linearGradient id="' + gradId + '" x1="0%" y1="0%" x2="100%" y2="100%">' +
                  '<stop offset="0%" stop-color="' + ringColors.start + '"/>' +
                  '<stop offset="100%" stop-color="' + ringColors.end + '"/>' +
                '</linearGradient></defs>'
              : '') +
            '<circle class="cal-ring-track" cx="18" cy="18" r="15" />' +
            (ratio > 0 ? '<circle class="cal-ring-progress" cx="18" cy="18" r="15" stroke="url(#' + gradId + ')" style="stroke:url(#' + gradId + ');" stroke-dasharray="' + ringCirc + '" stroke-dashoffset="' + targetOffset + '" />' : '') +
          '</svg>' +
          '<span class="cal-ring-day">' + day + '</span>' +
        '</button>'
      );
    }

    // Selected day details
    var selKey = ui.selectedDateKey;
    var isTodaySelected = selKey === todayKey;
    var selStats = Store.getDayStats(appState, selKey, todayKey);
    var selSnapIds = Object.keys(selStats.goalSnapshot || {});
    var selTaskList = [];

    if (isTodaySelected) {
      selTaskList = appState.goals.map(function (g) {
        return { id: g.id, title: g.title, emoji: g.emoji };
      });
    } else if (selSnapIds.length > 0) {
      selTaskList = selSnapIds.map(function (id) {
        return { id: id, title: selStats.goalSnapshot[id].title, emoji: selStats.goalSnapshot[id].emoji };
      });
    }

    var orderedSelTasks = sortByCompletion(selTaskList, selStats.completedIds);
    var selTasksHtml = orderedSelTasks.length > 0
      ? '<div class="checklist-group">' +
          orderedSelTasks.map(function (g) {
            var done = selStats.completedIds.indexOf(g.id) !== -1;
            var marker = renderGoalMarker(g.emoji);
            if (!isTodaySelected) {
              return (
                '<div class="task-row is-readonly' + (done ? ' is-done' : '') + '">' +
                  '<span class="task-left">' +
                    marker +
                    '<span class="task-title">' + escapeHtml(g.title) + '</span>' +
                  '</span>' +
                  '<span class="task-check-circle">' + Icons.get('check') + '</span>' +
                '</div>'
              );
            }
            return (
              '<button type="button" class="task-row' + (done ? ' is-done' : '') + '" data-cal-toggle="' + escapeHtml(g.id) + '" aria-pressed="' + (done ? 'true' : 'false') + '">' +
                '<span class="task-left">' +
                  marker +
                  '<span class="task-title">' + escapeHtml(g.title) + '</span>' +
                '</span>' +
                '<span class="task-check-circle">' + Icons.get('check') + '</span>' +
              '</button>'
            );
          }).join('') +
        '</div>'
      : '<div class="card" style="font-size:13px;color:var(--text-muted);text-align:center;">No habits logged for this day.</div>';

    var selBadgeText = selStats.isPerfect
      ? selStats.completedCount + ' of ' + selStats.goalCount + ' · Perfect'
      : selStats.isStreakSecured
        ? selStats.completedCount + ' of ' + selStats.goalCount + ' · Streak'
        : selStats.completedCount + ' of ' + selStats.goalCount + ' · ' + selStats.roundedPercent + '%';

    var anim = ui.animateScreen;
    return (
      '<div class="screen-scroll' + (anim ? ' screen-enter' : '') + '">' +
        '<div class="page-title-row">' +
          '<h1 class="page-title">Calendar</h1>' +
        '</div>' +

        '<div class="stats-glass-bar' + (anim ? ' anim-stagger-1' : '') + '">' +
          '<div class="stats-bar-item">' +
            '<div class="stat-value is-accent"><span class="inline-svg">' + Icons.get('flame') + '</span><span>' + streaks.currentStreak + 'd</span></div>' +
            '<div class="stat-label">Current Streak</div>' +
          '</div>' +
          '<div class="stats-bar-item">' +
            '<div class="stat-value is-accent"><span class="inline-svg">' + Icons.get('award') + '</span><span>' + streaks.bestStreak + 'd</span></div>' +
            '<div class="stat-label">Best Streak</div>' +
          '</div>' +
          '<div class="stats-bar-item">' +
            '<div class="stat-value">' + consistency.consistentDays + '/' + consistency.elapsedDays + 'd</div>' +
            '<div class="stat-label">This Month</div>' +
          '</div>' +
        '</div>' +

        '<section class="calendar-card' + (anim ? ' anim-stagger-2' : '') + '" aria-label="Monthly calendar">' +
          '<div class="cal-nav">' +
            '<button type="button" class="icon-btn" id="cal-prev-month" aria-label="Previous month">' + Icons.get('chevronLeft') + '</button>' +
            '<div class="cal-month-label">' + formatMonthYear(year, monthIndex) + '</div>' +
            '<div class="cal-nav-actions">' +
              (!isCurrentMonth ? '<button type="button" class="cal-today-btn" id="cal-jump-today">Today</button>' : '') +
              '<button type="button" class="icon-btn" id="cal-next-month" aria-label="Next month">' + Icons.get('chevronRight') + '</button>' +
            '</div>' +
          '</div>' +

          '<div class="cal-weekdays">' +
            '<div class="cal-weekday">Sun</div>' +
            '<div class="cal-weekday">Mon</div>' +
            '<div class="cal-weekday">Tue</div>' +
            '<div class="cal-weekday">Wed</div>' +
            '<div class="cal-weekday">Thu</div>' +
            '<div class="cal-weekday">Fri</div>' +
            '<div class="cal-weekday">Sat</div>' +
          '</div>' +

          '<div class="cal-grid">' + cells.join('') + '</div>' +

          '<div class="cal-legend">' +
            '<span class="legend-item"><span>20% Lavender</span><span class="legend-gradient-pill" aria-hidden="true"></span><span>100% Purple</span></span>' +
          '</div>' +
        '</section>' +

        '<section class="day-detail-section' + (anim ? ' anim-stagger-3' : '') + '" aria-label="Selected day snapshot">' +
          '<div class="day-detail-top">' +
            '<div class="day-detail-date">' + formatDisplayDate(selKey) + (!isTodaySelected ? ' <span class="view-only-tag">View only</span>' : '') + '</div>' +
            '<div class="day-detail-score' + (selStats.isStreakSecured ? ' is-secured' : '') + '">' + selBadgeText + '</div>' +
          '</div>' +
          selTasksHtml +
          (selStats.note
            ? '<div class="day-detail-note"><strong>Reflection:</strong> ' + escapeHtml(selStats.note) + '</div>'
            : '') +
        '</section>' +
      '</div>'
    );
  }

  function bindCalendarEvents(container) {
    var prevBtn = document.getElementById('cal-prev-month');
    var nextBtn = document.getElementById('cal-next-month');
    var todayBtn = document.getElementById('cal-jump-today');

    if (prevBtn) {
      prevBtn.addEventListener('click', function () {
        if (ui.calendarMonth === 0) {
          ui.calendarMonth = 11;
          ui.calendarYear -= 1;
        } else {
          ui.calendarMonth -= 1;
        }
        var maxDay = Store.getDaysInMonth(ui.calendarYear, ui.calendarMonth);
        var candidate = Store.makeDateKey(ui.calendarYear, ui.calendarMonth, Math.min(1, maxDay));
        if (candidate <= todayKey) ui.selectedDateKey = candidate;
        renderMainApp();
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', function () {
        if (ui.calendarMonth === 11) {
          ui.calendarMonth = 0;
          ui.calendarYear += 1;
        } else {
          ui.calendarMonth += 1;
        }
        var todayObj = Store.parseDateKey(todayKey);
        if (ui.calendarYear === todayObj.getFullYear() && ui.calendarMonth === todayObj.getMonth()) {
          ui.selectedDateKey = todayKey;
        } else {
          var firstOfViewed = Store.makeDateKey(ui.calendarYear, ui.calendarMonth, 1);
          if (firstOfViewed <= todayKey) ui.selectedDateKey = firstOfViewed;
        }
        renderMainApp();
      });
    }

    if (todayBtn) {
      todayBtn.addEventListener('click', function () {
        var todayObj = Store.parseDateKey(todayKey);
        ui.calendarYear = todayObj.getFullYear();
        ui.calendarMonth = todayObj.getMonth();
        ui.selectedDateKey = todayKey;
        renderMainApp();
      });
    }

    container.querySelectorAll('[data-cal-day]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        ui.selectedDateKey = btn.getAttribute('data-cal-day');
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-cal-toggle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (ui.selectedDateKey !== todayKey) return;
        var goalId = btn.getAttribute('data-cal-toggle');
        Store.toggleTaskForDay(appState, ui.selectedDateKey, goalId, todayKey);
        Store.saveState(appState);
        renderMainApp();
      });
    });
  }

  /* Screen 3: Routine Manager */
  function renderRoutineScreen() {
    var activeTitles = {};
    for (var i = 0; i < appState.goals.length; i++) {
      activeTitles[appState.goals[i].title.toLowerCase()] = true;
    }

    var suggestions = Store.QUICK_GOALS.filter(function (p) {
      return !activeTitles[p.title.toLowerCase()];
    });

    var suggestionsHtml = suggestions.length > 0
      ? '<div style="margin-bottom:16px;">' +
          '<span class="field-label">Quick Suggestions</span>' +
          '<div class="chip-grid">' +
            suggestions.map(function (p) {
              return (
                '<button type="button" class="quick-chip" data-routine-preset="' + escapeHtml(p.title) + '" data-routine-emoji="' + escapeHtml(p.emoji) + '">' +
                  '<span>+ ' + escapeHtml(p.title) + '</span>' +
                '</button>'
              );
            }).join('') +
          '</div>' +
        '</div>'
      : '';

    var listHtml = appState.goals.map(function (g, idx) {
      var marker = renderGoalMarker(g.emoji);
      return (
        '<div class="routine-goal-row">' +
          '<div class="selected-goal-left">' +
            marker +
            '<span>' + escapeHtml(g.title) + '</span>' +
          '</div>' +
          '<div class="routine-goal-actions">' +
            '<button type="button" class="icon-btn" aria-label="Move up" data-move-up="' + escapeHtml(g.id) + '"' + (idx === 0 ? ' disabled style="opacity:0.3;"' : '') + '>' + Icons.get('chevronUp') + '</button>' +
            '<button type="button" class="icon-btn" aria-label="Move down" data-move-down="' + escapeHtml(g.id) + '"' + (idx === appState.goals.length - 1 ? ' disabled style="opacity:0.3;"' : '') + '>' + Icons.get('chevronDown') + '</button>' +
            '<button type="button" class="icon-btn" aria-label="Edit goal" data-edit-goal="' + escapeHtml(g.id) + '">' + Icons.get('edit') + '</button>' +
            '<button type="button" class="icon-btn is-danger" aria-label="Delete goal" data-delete-goal="' + escapeHtml(g.id) + '">' + Icons.get('trash') + '</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    return (
      '<div class="screen-scroll screen-enter">' +
        '<div class="page-title-row">' +
          '<h1 class="page-title">Routine</h1>' +
          '<span class="section-meta">' + appState.goals.length + ' active</span>' +
        '</div>' +

        '<div class="routine-note-banner">' +
          'Changes apply from today onward. Past days keep their exact goal count snapshots so your monthly history stays accurate.' +
        '</div>' +

        '<div class="card" style="margin-bottom:16px;">' +
          '<span class="field-label">Add New Habit</span>' +
          '<div class="custom-goal-row">' +
            '<input id="rt-emoji-input" class="emoji-keyboard-input" type="text" placeholder="+" aria-label="Icon from keyboard" value="' + escapeHtml(ui.routineEmoji) + '" />' +
            '<input id="rt-custom-input" class="input-field" type="text" maxlength="44" placeholder="Add a daily habit..." value="' + escapeHtml(ui.routineCustomTitle) + '" />' +
            '<button type="button" class="add-goal-btn" id="rt-add-btn" aria-label="Add habit">' + Icons.get('plus') + '</button>' +
          '</div>' +
        '</div>' +

        suggestionsHtml +

        '<div class="section-header">' +
          '<h3 class="section-title">ACTIVE DAILY GOALS</h3>' +
        '</div>' +
        '<div style="display:flex;flex-direction:column;gap:8px;">' + listHtml + '</div>' +
      '</div>'
    );
  }

  function bindRoutineEvents(container) {
    bindKeyboardIconInput(
      document.getElementById('rt-emoji-input'),
      null,
      function (val) { ui.routineEmoji = val; }
    );

    var customInput = document.getElementById('rt-custom-input');
    customInput.addEventListener('input', function () {
      ui.routineCustomTitle = customInput.value;
    });

    function submitNewGoal() {
      var val = ui.routineCustomTitle.trim();
      if (!val) return;
      var iconEl = document.getElementById('rt-emoji-input');
      var pickedEmoji = iconEl ? pickLatestGrapheme(iconEl.value) : ui.routineEmoji;
      if (pickedEmoji) {
        appState.settings.showGoalIcons = true;
      }
      Store.addGoal(appState, val, pickedEmoji, todayKey);
      Store.saveState(appState);
      ui.routineCustomTitle = '';
      ui.routineEmoji = '';
      ui.routineEmojiOpen = false;
      showToast('Added "' + val + '" to your routine');
      renderMainApp();
    }

    document.getElementById('rt-add-btn').addEventListener('click', submitNewGoal);
    customInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitNewGoal();
      }
    });

    container.querySelectorAll('[data-routine-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var title = btn.getAttribute('data-routine-preset');
        var emoji = btn.getAttribute('data-routine-emoji');
        Store.addGoal(appState, title, emoji, todayKey);
        Store.saveState(appState);
        showToast('Added "' + title + '"');
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-move-up]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        Store.moveGoal(appState, btn.getAttribute('data-move-up'), 'up');
        Store.saveState(appState);
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-move-down]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        Store.moveGoal(appState, btn.getAttribute('data-move-down'), 'down');
        Store.saveState(appState);
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-edit-goal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var id = btn.getAttribute('data-edit-goal');
        var goal = appState.goals.find(function (g) { return g.id === id; });
        if (!goal) return;
        var chosenEmoji = goal.emoji;

        openSheet(
          '<div class="sheet-header">' +
            '<h3 class="sheet-title">Edit Goal</h3>' +
            '<button type="button" class="icon-btn" id="sheet-close-btn" aria-label="Close">' + Icons.get('x') + '</button>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:12px;">' +
            '<div class="custom-goal-row">' +
              '<input id="edit-emoji-input" class="emoji-keyboard-input" type="text" placeholder="+" aria-label="Icon from keyboard" value="' + escapeHtml(chosenEmoji) + '" />' +
              '<input id="edit-goal-title" class="input-field" type="text" maxlength="44" value="' + escapeHtml(goal.title) + '" />' +
            '</div>' +
            '<button type="button" class="btn-primary" id="save-edit-goal">Save Changes</button>' +
          '</div>',
          function (panel) {
            panel.querySelector('#sheet-close-btn').addEventListener('click', closeSheet);
            bindKeyboardIconInput(
              panel.querySelector('#edit-emoji-input'),
              null,
              function (val) { chosenEmoji = val; }
            );
            panel.querySelector('#save-edit-goal').addEventListener('click', function () {
              var newTitle = panel.querySelector('#edit-goal-title').value.trim();
              if (!newTitle) return;
              var iconEl = panel.querySelector('#edit-emoji-input');
              var finalEmoji = iconEl ? pickLatestGrapheme(iconEl.value) : chosenEmoji;
              if (finalEmoji) {
                appState.settings.showGoalIcons = true;
              }
              Store.updateGoal(appState, id, newTitle, finalEmoji, todayKey);
              Store.saveState(appState);
              closeSheet();
              showToast('Goal updated');
              renderMainApp();
            });
          }
        );
      });
    });

    container.querySelectorAll('[data-delete-goal]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (appState.goals.length <= 1) {
          showToast('Keep at least 1 active goal in your routine.');
          return;
        }
        var id = btn.getAttribute('data-delete-goal');
        var goal = appState.goals.find(function (g) { return g.id === id; });
        if (!goal) return;

        openSheet(
          '<div class="sheet-header">' +
            '<h3 class="sheet-title">Remove Habit?</h3>' +
            '<button type="button" class="icon-btn" id="sheet-close-btn" aria-label="Close">' + Icons.get('x') + '</button>' +
          '</div>' +
          '<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:var(--text-secondary);">Remove <strong>' + escapeHtml((appState.settings.showGoalIcons !== false && goal.emoji ? goal.emoji + ' ' : '') + goal.title) + '</strong> from today onward? Past days remain preserved.</p>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
            '<button type="button" class="btn-secondary" id="cancel-del-btn">Cancel</button>' +
            '<button type="button" class="btn-danger-soft" id="confirm-del-btn">Remove</button>' +
          '</div>',
          function (panel) {
            panel.querySelector('#sheet-close-btn').addEventListener('click', closeSheet);
            panel.querySelector('#cancel-del-btn').addEventListener('click', closeSheet);
            panel.querySelector('#confirm-del-btn').addEventListener('click', function () {
              Store.removeGoal(appState, id, todayKey);
              Store.saveState(appState);
              closeSheet();
              showToast('Goal removed');
              renderMainApp();
            });
          }
        );
      });
    });
  }

  /* Screen 4: My Profile */
  function buildAccordionItem(key, title, summaryText, bodyHtml, isOpen) {
    return (
      '<div class="accordion-item' + (isOpen ? ' is-open' : '') + '">' +
        '<button type="button" class="accordion-trigger" data-profile-acc="' + key + '" aria-expanded="' + (isOpen ? 'true' : 'false') + '">' +
          '<span class="accordion-title">' + title + '</span>' +
          '<span class="accordion-right">' +
            (summaryText ? '<span class="accordion-summary">' + escapeHtml(summaryText) + '</span>' : '') +
            '<span class="accordion-chevron">' + Icons.get('chevronDown') + '</span>' +
          '</span>' +
        '</button>' +
        (isOpen ? '<div class="accordion-body">' + bodyHtml + '</div>' : '') +
      '</div>'
    );
  }

  function renderProfileScreen() {
    var theme = appState.settings.theme;
    var streaks = Store.computeStreaks(appState, todayKey);
    var initial = appState.profile.name ? appState.profile.name.trim().charAt(0).toUpperCase() : 'K';
    var createdLabel = appState.profile.createdAt
      ? Store.parseDateKey(appState.profile.createdAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
      : '';
    var focusCount = Array.isArray(appState.profile.focuses) ? appState.profile.focuses.length : 0;
    var openKey = ui.openProfileSection;
    var anim = ui.animateScreen;

    var editBody =
      '<div style="display:flex;flex-direction:column;gap:12px;">' +
        '<div>' +
          '<label class="field-label" for="set-name" style="font-size:11px;">Name</label>' +
          '<input id="set-name" class="input-field" type="text" maxlength="32" value="' + escapeHtml(appState.profile.name) + '" />' +
        '</div>' +
        '<div>' +
          '<label class="field-label" for="set-motto" style="font-size:11px;">Daily Focus / Motto</label>' +
          buildFocusFieldHtml(appState.profile.focuses || [], ui.settingsFocusDraft, 'set') +
        '</div>' +
        '<button type="button" class="btn-primary" id="save-profile-btn" style="min-height:44px;">Save Profile</button>' +
      '</div>';

    var appearanceBody =
      '<div class="theme-segmented" role="radiogroup" aria-label="Theme">' +
        '<button type="button" class="theme-option' + (theme === 'dark' ? ' is-active' : '') + '" data-set-theme="dark">' +
          Icons.get('moon') + '<span>Dark</span>' +
        '</button>' +
        '<button type="button" class="theme-option' + (theme === 'light' ? ' is-active' : '') + '" data-set-theme="light">' +
          Icons.get('sun') + '<span>Light</span>' +
        '</button>' +
      '</div>';

    var installBody = ui.isStandalone
      ? '<div style="font-size:13px;color:var(--text-secondary);">Taadaa is already running from your home screen icon.</div>'
      : '<div style="display:flex;flex-direction:column;gap:10px;">' +
          '<ol class="pwa-steps" style="margin:0;">' +
            '<li><strong>iPhone (Safari):</strong> Open this URL in Safari, tap <em>Share</em>, then <em>Add to Home Screen</em>.</li>' +
            '<li><strong>Android (Chrome):</strong> Open this URL in Chrome, tap <em>Menu (⋮)</em>, then <em>Add to home screen</em>.</li>' +
          '</ol>' +
          '<button type="button" class="btn-secondary" id="copy-url-btn">Copy Page URL</button>' +
        '</div>';

    var backupBody =
      '<div style="display:flex;flex-direction:column;gap:10px;">' +
        '<button type="button" class="btn-secondary' + (ui.exportMenuOpen ? ' is-open' : '') + '" id="export-dropdown-btn" style="width:100%;" aria-expanded="' + (ui.exportMenuOpen ? 'true' : 'false') + '">' +
          '<span style="width:16px;height:16px;display:inline-flex;">' + Icons.get('download') + '</span>' +
          '<span>Export</span>' +
          '<span class="export-caret' + (ui.exportMenuOpen ? ' is-open' : '') + '">' + Icons.get('chevronDown') + '</span>' +
        '</button>' +
        (ui.exportMenuOpen
          ? '<div class="export-dropdown-menu" role="menu" aria-label="Choose export format">' +
              '<div class="export-dropdown-label">Choose format</div>' +
              '<button type="button" class="export-option" id="export-csv-btn" role="menuitem">' +
                '<span class="export-option-title">CSV Spreadsheet</span>' +
                '<span class="export-option-sub">Google Sheets &amp; Excel</span>' +
              '</button>' +
              '<button type="button" class="export-option" id="export-pdf-btn" role="menuitem">' +
                '<span class="export-option-title">PDF Report</span>' +
                '<span class="export-option-sub">Printable summary</span>' +
              '</button>' +
            '</div>'
          : '') +
        '<button type="button" class="btn-danger-soft" id="reset-app-btn">Reset All Data</button>' +
      '</div>';

    return (
      '<div class="screen-scroll' + (anim ? ' screen-enter' : '') + '">' +
        '<div class="page-title-row">' +
          '<h1 class="page-title">My Profile</h1>' +
        '</div>' +

        '<section class="profile-hero-card' + (anim ? ' anim-stagger-1' : '') + '">' +
          '<div class="profile-avatar">' + escapeHtml(initial) + '</div>' +
          '<div class="profile-hero-info">' +
            '<h2 class="profile-hero-name">' + escapeHtml(appState.profile.name) + '</h2>' +
            '<div class="profile-hero-meta">' +
              (createdLabel ? 'Since ' + createdLabel + ' · ' : '') +
              appState.goals.length + ' habits · ' + streaks.bestStreak + 'd best' +
            '</div>' +
          '</div>' +
        '</section>' +

        '<section class="accordion-group' + (anim ? ' anim-stagger-2' : '') + '">' +
          buildAccordionItem('edit', 'Edit Profile', focusCount > 0 ? focusCount + ' focus' : '', editBody, openKey === 'edit') +
          buildAccordionItem('appearance', 'Appearance', theme === 'dark' ? 'Dark' : 'Light', appearanceBody, openKey === 'appearance') +
          buildAccordionItem('install', 'Add to Home Screen', ui.isStandalone ? 'Added' : 'Guide', installBody, openKey === 'install') +
          buildAccordionItem('backup', 'Backup & Data', 'CSV · PDF', backupBody, openKey === 'backup') +
        '</section>' +

        '<div style="text-align:center;font-size:11.5px;color:var(--text-muted);padding:14px 0 8px;">' +
          'Taadaa · order · rhythm · steady progress' +
        '</div>' +
      '</div>'
    );
  }

  function bindProfileEvents(container) {
    container.querySelectorAll('[data-profile-acc]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-profile-acc');
        ui.openProfileSection = ui.openProfileSection === key ? null : key;
        if (ui.openProfileSection !== 'backup') ui.exportMenuOpen = false;
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-set-theme]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyTheme(btn.getAttribute('data-set-theme'));
        renderMainApp();
      });
    });

    var setMottoInput = document.getElementById('set-motto');
    if (setMottoInput) {
      setMottoInput.addEventListener('input', function () {
        ui.settingsFocusDraft = setMottoInput.value;
      });
      setMottoInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          document.getElementById('set-add-focus').click();
        }
      });
    }

    var setAddFocusBtn = document.getElementById('set-add-focus');
    if (setAddFocusBtn) {
      setAddFocusBtn.addEventListener('click', function () {
        if (!Array.isArray(appState.profile.focuses)) appState.profile.focuses = [];
        if (addUniqueFocus(appState.profile.focuses, ui.settingsFocusDraft)) {
          appState.profile.motto = appState.profile.focuses.join(' · ');
          Store.saveState(appState);
        }
        ui.settingsFocusDraft = '';
        renderMainApp();
      });
    }

    container.querySelectorAll('[data-set-focus-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!Array.isArray(appState.profile.focuses)) appState.profile.focuses = [];
        toggleFocusInList(appState.profile.focuses, btn.getAttribute('data-set-focus-preset'));
        appState.profile.motto = appState.profile.focuses.join(' · ');
        Store.saveState(appState);
        renderMainApp();
      });
    });

    container.querySelectorAll('[data-set-focus-remove]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        if (!Array.isArray(appState.profile.focuses)) appState.profile.focuses = [];
        var idx = Number(btn.getAttribute('data-set-focus-remove'));
        appState.profile.focuses.splice(idx, 1);
        appState.profile.motto = appState.profile.focuses.join(' · ');
        Store.saveState(appState);
        renderMainApp();
      });
    });

    var saveProfileBtn = document.getElementById('save-profile-btn');
    if (saveProfileBtn) {
      saveProfileBtn.addEventListener('click', function () {
        var name = document.getElementById('set-name').value.trim();
        if (!name) {
          showToast('Name cannot be empty.');
          return;
        }
        if (!Array.isArray(appState.profile.focuses)) appState.profile.focuses = [];
        if (ui.settingsFocusDraft.trim()) {
          addUniqueFocus(appState.profile.focuses, ui.settingsFocusDraft);
          ui.settingsFocusDraft = '';
        }
        appState.profile.name = name;
        appState.profile.motto = appState.profile.focuses.join(' · ');
        Store.saveState(appState);
        ui.openProfileSection = null;
        showToast('Profile saved');
        renderMainApp();
      });
    }

    var copyUrlBtn = document.getElementById('copy-url-btn');
    if (copyUrlBtn) {
      copyUrlBtn.addEventListener('click', function () {
        var pageUrl = window.location.href;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(pageUrl)
            .then(function () { showToast('URL copied'); })
            .catch(function () { showToast(pageUrl); });
        } else {
          showToast(pageUrl);
        }
      });
    }

    var exportDropdownBtn = document.getElementById('export-dropdown-btn');
    if (exportDropdownBtn) {
      exportDropdownBtn.addEventListener('click', function () {
        ui.exportMenuOpen = !ui.exportMenuOpen;
        renderMainApp();
      });
    }

    var exportCsvBtn = document.getElementById('export-csv-btn');
    if (exportCsvBtn) {
      exportCsvBtn.addEventListener('click', function () {
        ui.exportMenuOpen = false;
        var csv = Store.exportStateToCsv(appState);
        var blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'taadaa-routine-' + todayKey + '.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToast('CSV exported (Google Sheets ready)');
        renderMainApp();
      });
    }

    var exportPdfBtn = document.getElementById('export-pdf-btn');
    if (exportPdfBtn) {
      exportPdfBtn.addEventListener('click', function () {
        ui.exportMenuOpen = false;
        renderMainApp();
        var printRoot = document.getElementById('print-report-root');
        if (!printRoot) return;
        var nowObj = new Date();
        var streaks = Store.computeStreaks(appState, todayKey);
        var mtd = Store.getMonthToDateProgress(appState, nowObj.getFullYear(), nowObj.getMonth(), todayKey);
        var monthStats = Store.getMonthProgress(appState, nowObj.getFullYear(), nowObj.getMonth(), todayKey);
        var keys = Object.keys(appState.history || {}).sort().reverse();

        var rowsHtml = keys.map(function (k) {
          var s = Store.getDayStats(appState, k, todayKey);
          var snapIds = Object.keys(s.goalSnapshot || {});
          var doneNames = [];
          for (var i = 0; i < snapIds.length; i++) {
            var gid = snapIds[i];
            if (s.completedIds.indexOf(gid) !== -1 && s.goalSnapshot[gid]) {
              doneNames.push(s.goalSnapshot[gid].title);
            }
          }
          return (
            '<tr>' +
              '<td>' + escapeHtml(k) + '</td>' +
              '<td>' + s.completedCount + ' / ' + s.goalCount + ' (' + s.roundedPercent + '%)</td>' +
              '<td>' + escapeHtml(doneNames.join(', ') || '—') + '</td>' +
              '<td>' + escapeHtml(s.note || '—') + '</td>' +
            '</tr>'
          );
        }).join('');

        printRoot.innerHTML =
          '<div class="print-header">' +
            '<div>' +
              '<h1 class="print-title">Taadaa — Routine Report</h1>' +
              '<p class="print-sub">' + escapeHtml(appState.profile.name) + (appState.profile.motto ? ' · ' + escapeHtml(appState.profile.motto) : '') + '</p>' +
            '</div>' +
            '<div class="print-sub">Generated ' + escapeHtml(todayKey) + '</div>' +
          '</div>' +
          '<div class="print-stats">' +
            '<div class="print-stat-box"><div class="print-stat-val">' + streaks.currentStreak + ' days</div><div class="print-stat-lbl">Current Streak</div></div>' +
            '<div class="print-stat-box"><div class="print-stat-val">' + streaks.bestStreak + ' days</div><div class="print-stat-lbl">Best Streak</div></div>' +
            '<div class="print-stat-box"><div class="print-stat-val">' + mtd.mtdPercentFormatted + '%</div><div class="print-stat-lbl">Month to Date</div></div>' +
            '<div class="print-stat-box"><div class="print-stat-val">' + monthStats.percentFormatted + '%</div><div class="print-stat-lbl">Full Month</div></div>' +
          '</div>' +
          '<table class="print-table">' +
            '<thead><tr><th>Date</th><th>Completion</th><th>Completed Habits</th><th>Reflection</th></tr></thead>' +
            '<tbody>' + (rowsHtml || '<tr><td colspan="4">No daily history recorded yet.</td></tr>') + '</tbody>' +
          '</table>';

        window.print();
      });
    }

    var resetBtn = document.getElementById('reset-app-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        openSheet(
          '<div class="sheet-header">' +
            '<h3 class="sheet-title">Reset All Data?</h3>' +
            '<button type="button" class="icon-btn" id="sheet-close-btn" aria-label="Close">' + Icons.get('x') + '</button>' +
          '</div>' +
          '<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:var(--text-secondary);">This clears your profile, routine goals, streaks, and monthly snapshots from this device.</p>' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
            '<button type="button" class="btn-secondary" id="cancel-reset-btn">Cancel</button>' +
            '<button type="button" class="btn-danger-soft" id="confirm-reset-btn">Reset Everything</button>' +
          '</div>',
          function (panel) {
            panel.querySelector('#sheet-close-btn').addEventListener('click', closeSheet);
            panel.querySelector('#cancel-reset-btn').addEventListener('click', closeSheet);
            panel.querySelector('#confirm-reset-btn').addEventListener('click', function () {
              var currentTheme = appState.settings.theme;
              appState = Store.createDefaultState();
              appState.settings.theme = currentTheme;
              Store.saveState(appState);
              ui.onboardingStep = 1;
              ui.onboardingName = '';
              ui.onboardingFocuses = [];
              ui.onboardingFocusDraft = '';
              ui.onboardingGoals = [];
              ui.openProfileSection = null;
              closeSheet();
              renderOnboarding();
            });
          }
        );
      });
    }
  }

  /* Main Navigation Shell */
  function renderMainApp() {
    var root = document.getElementById('app-root');
    if (!root) return;

    if (!appState.profile) {
      renderOnboarding();
      return;
    }

    var prevScrollEl = root.querySelector('.screen-scroll');
    var savedScrollTop = (!ui.animateScreen && prevScrollEl) ? prevScrollEl.scrollTop : 0;

    var screenHtml = '';
    if (ui.activeTab === 'today') screenHtml = renderTodayScreen();
    else if (ui.activeTab === 'calendar') screenHtml = renderCalendarScreen();
    else if (ui.activeTab === 'routine') screenHtml = renderRoutineScreen();
    else screenHtml = renderProfileScreen();

    var navItems = [
      { id: 'today', label: 'Today', icon: 'today' },
      { id: 'calendar', label: 'Calendar', icon: 'calendar' },
      { id: 'routine', label: 'Routine', icon: 'routine' },
      { id: 'profile', label: 'Profile', icon: 'user' }
    ];

    var navHtml =
      '<nav class="bottom-nav" aria-label="Main navigation">' +
        navItems.map(function (item) {
          var active = ui.activeTab === item.id;
          return (
            '<button type="button" class="nav-item' + (active ? ' is-active' : '') + '" data-tab="' + item.id + '" aria-current="' + (active ? 'page' : 'false') + '">' +
              Icons.get(item.icon) +
              '<span>' + item.label + '</span>' +
            '</button>'
          );
        }).join('') +
      '</nav>';

    root.innerHTML = screenHtml + navHtml;
    ui.animateScreen = false;

    var nextScrollEl = root.querySelector('.screen-scroll');
    if (nextScrollEl && savedScrollTop > 0) {
      nextScrollEl.scrollTop = savedScrollTop;
    }

    if (ui.activeTab === 'today') bindTodayEvents(root);
    else if (ui.activeTab === 'calendar') bindCalendarEvents(root);
    else if (ui.activeTab === 'routine') bindRoutineEvents(root);
    else bindProfileEvents(root);

    root.querySelectorAll('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var nextTab = btn.getAttribute('data-tab');
        if (nextTab === ui.activeTab) return;
        ui.activeTab = nextTab;
        ui.animateScreen = true;
        if (nextTab === 'calendar') {
          var t = Store.parseDateKey(todayKey);
          ui.calendarYear = t.getFullYear();
          ui.calendarMonth = t.getMonth();
          ui.selectedDateKey = todayKey;
        }
        renderMainApp();
      });
    });
  }

  /* Midnight rollover check */
  function checkDateRollover() {
    var freshKey = Store.toDateKey(new Date());
    if (freshKey !== todayKey) {
      todayKey = freshKey;
      if (appState.profile) {
        Store.syncTodaySnapshot(appState, todayKey);
        Store.saveState(appState);
        ui.selectedDateKey = todayKey;
        var t = Store.parseDateKey(todayKey);
        ui.calendarYear = t.getFullYear();
        ui.calendarMonth = t.getMonth();
        renderMainApp();
      }
    }
  }

  /* Bootstrap */
  function init() {
    applyTheme(appState.settings.theme);

    var splashLogoWrap = document.getElementById('splash-logo-wrap');
    if (splashLogoWrap) {
      splashLogoWrap.innerHTML = Icons.logo(78);
    }

    var sheetBackdrop = document.getElementById('sheet-backdrop');
    if (sheetBackdrop) {
      sheetBackdrop.addEventListener('click', function (e) {
        if (e.target === sheetBackdrop) closeSheet();
      });
    }

    // Render initial screen behind splash immediately
    if (appState.profile) {
      renderMainApp();
    } else {
      renderOnboarding();
    }

    // Transition out splash screen after 1.4s
    setTimeout(function () {
      var splash = document.getElementById('splash-screen');
      if (!splash) return;
      splash.classList.add('is-leaving');
      setTimeout(function () {
        splash.hidden = true;
      }, 420);
    }, SPLASH_DURATION_MS);

    // Register Service Worker when served over HTTP/HTTPS
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) checkDateRollover();
    });
    setInterval(checkDateRollover, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
