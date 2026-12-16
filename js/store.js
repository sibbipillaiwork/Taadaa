(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KramaStore = factory();
  }
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  var STORAGE_KEY = 'taadaa_state_v1';
  var LEGACY_STORAGE_KEYS = ['tada_state_v1', 'krama_state_v1'];

  var QUICK_GOALS = [
    { id: 'preset-study', title: 'Study Product', emoji: '' },
    { id: 'preset-walk', title: 'Go for a Walk', emoji: '' },
    { id: 'preset-read', title: 'Read a Book', emoji: '' },
    { id: 'preset-pray', title: 'Pray', emoji: '' },
    { id: 'preset-workout', title: 'Workout', emoji: '' },
    { id: 'preset-journal', title: 'Journal', emoji: '' }
  ];

  var QUICK_FOCUSES = [
    'Consistent steps every single day',
    'Product Prep',
    'Deep Work',
    'Health & Movement',
    'Mindfulness & Faith',
    'Learning & Reading'
  ];

  var EMOJI_PALETTE = [
    '', '📘', '🚶', '📖', '🤲', '💪', '✍️',
    '🧘', '💧', '🥗', '😴', '☀️', '💻', '🎯'
  ];

  function pad2(n) {
    return n < 10 ? '0' + n : String(n);
  }

  function toDateKey(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseDateKey(key) {
    var parts = String(key).split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0, 0);
  }

  function addDays(dateKey, delta) {
    var d = parseDateKey(dateKey);
    d.setDate(d.getDate() + delta);
    return toDateKey(d);
  }

  function diffDays(earlierKey, laterKey) {
    var a = parseDateKey(earlierKey);
    var b = parseDateKey(laterKey);
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function getDaysInMonth(year, monthIndex) {
    return new Date(year, monthIndex + 1, 0).getDate();
  }

  function makeDateKey(year, monthIndex, day) {
    return year + '-' + pad2(monthIndex + 1) + '-' + pad2(day);
  }

  function generateId(prefix) {
    return (prefix || 'goal') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

  function createDefaultState() {
    return {
      version: 1,
      profile: null,
      settings: {
        theme: 'dark',
        showGoalIcons: true
      },
      goals: [],
      history: {}
    };
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function buildGoalSnapshot(goals) {
    var map = {};
    for (var i = 0; i < goals.length; i++) {
      var g = goals[i];
      map[g.id] = { title: g.title, emoji: g.emoji };
    }
    return map;
  }

  function loadState(storage) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return createDefaultState();
    try {
      var raw = store.getItem(STORAGE_KEY) || store.getItem(LEGACY_STORAGE_KEYS[0]) || store.getItem(LEGACY_STORAGE_KEYS[1]);
      if (!raw) return createDefaultState();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return createDefaultState();
      var normalized = normalizeState(parsed);
      if (!store.getItem(STORAGE_KEY)) {
        try { store.setItem(STORAGE_KEY, JSON.stringify(normalized)); } catch (err) {}
      }
      return normalized;
    } catch (e) {
      return createDefaultState();
    }
  }

  function normalizeState(parsed) {
    var base = createDefaultState();
    if (parsed.profile && typeof parsed.profile === 'object' && parsed.profile.name) {
      var rawMotto = String(parsed.profile.motto || '').trim();
      var parsedFocuses = Array.isArray(parsed.profile.focuses)
        ? parsed.profile.focuses.map(function (f) { return String(f || '').trim(); }).filter(Boolean)
        : (rawMotto ? rawMotto.split(' · ').map(function (f) { return f.trim(); }).filter(Boolean) : []);
      base.profile = {
        name: String(parsed.profile.name).trim(),
        motto: parsedFocuses.length > 0 ? parsedFocuses.join(' · ') : rawMotto,
        focuses: parsedFocuses,
        createdAt: parsed.profile.createdAt || toDateKey(new Date())
      };
    }
    if (parsed.settings) {
      if (parsed.settings.theme === 'light' || parsed.settings.theme === 'dark') {
        base.settings.theme = parsed.settings.theme;
      }
      if (typeof parsed.settings.showGoalIcons === 'boolean') {
        base.settings.showGoalIcons = parsed.settings.showGoalIcons;
      }
    }
    if (Array.isArray(parsed.goals)) {
      base.goals = parsed.goals
        .filter(function (g) { return g && g.id && g.title; })
        .map(function (g) {
          return {
            id: String(g.id),
            title: String(g.title).trim(),
            emoji: typeof g.emoji === 'string' ? g.emoji : '',
            createdAt: g.createdAt || toDateKey(new Date())
          };
        });
    }
    if (parsed.history && typeof parsed.history === 'object') {
      var keys = Object.keys(parsed.history);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var entry = parsed.history[k];
        if (!entry || typeof entry !== 'object') continue;
        base.history[k] = {
          goalCount: Math.max(0, Number(entry.goalCount) || 0),
          completedIds: Array.isArray(entry.completedIds) ? entry.completedIds.map(String) : [],
          note: typeof entry.note === 'string' ? entry.note : '',
          goalSnapshot: entry.goalSnapshot && typeof entry.goalSnapshot === 'object' ? entry.goalSnapshot : {}
        };
      }
    }
    return base;
  }

  function saveState(state, storage) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return;
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {}
  }

  /**
   * Ensures today has a valid snapshot without mutating any past day's denominator.
   * Also backfills any skipped days between the last recorded snapshot and yesterday
   * with that last snapshot's goalCount so historical denominators stay intact even
   * when goals are edited later.
   */
  function syncTodaySnapshot(state, todayKey) {
    var key = todayKey || toDateKey(new Date());
    if (!state.profile) return state;

    var historyKeys = Object.keys(state.history).sort();
    var pastKeys = historyKeys.filter(function (k) { return k < key; });

    if (pastKeys.length > 0) {
      var lastPastKey = pastKeys[pastKeys.length - 1];
      var lastSnapshot = state.history[lastPastKey];
      var gap = diffDays(lastPastKey, key);
      if (gap > 1 && gap <= 365) {
        for (var d = 1; d < gap; d++) {
          var missingKey = addDays(lastPastKey, d);
          if (!state.history[missingKey]) {
            state.history[missingKey] = {
              goalCount: lastSnapshot.goalCount,
              completedIds: [],
              note: '',
              goalSnapshot: cloneState(lastSnapshot.goalSnapshot || {})
            };
          }
        }
      }
    }

    var activeGoalIds = {};
    for (var i = 0; i < state.goals.length; i++) {
      activeGoalIds[state.goals[i].id] = true;
    }

    if (!state.history[key]) {
      state.history[key] = {
        goalCount: state.goals.length,
        completedIds: [],
        note: '',
        goalSnapshot: buildGoalSnapshot(state.goals)
      };
    } else {
      // Today's snapshot stays synchronized with today's active goals
      var existing = state.history[key];
      existing.goalCount = state.goals.length;
      existing.completedIds = existing.completedIds.filter(function (id) {
        return !!activeGoalIds[id];
      });
      existing.goalSnapshot = buildGoalSnapshot(state.goals);
    }

    return state;
  }

  /**
   * Resolves the denominator (daily active goal count) for any date in a month.
   * - Recorded snapshots always use their frozen goalCount.
   * - Unrecorded past days before the earliest snapshot use the earliest snapshot's goalCount
   *   (preventing mid-month goal edits from distorting earlier days).
   * - Future days (> todayKey) use current active goals length.
   */
  function getDayDenominator(state, dateKey, todayKey) {
    var snap = state.history[dateKey];
    if (snap && typeof snap.goalCount === 'number') {
      return snap.goalCount;
    }
    if (dateKey <= todayKey) {
      var allKeys = Object.keys(state.history).sort();
      for (var i = 0; i < allKeys.length; i++) {
        if (allKeys[i] >= dateKey && typeof state.history[allKeys[i]].goalCount === 'number') {
          return state.history[allKeys[i]].goalCount;
        }
      }
    }
    return state.goals.length;
  }

  function getDayStats(state, dateKey, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    var snap = state.history[dateKey];
    var goalCount = getDayDenominator(state, dateKey, refToday);
    var completedIds = snap ? snap.completedIds : [];
    var completedCount = Math.min(completedIds.length, goalCount > 0 ? goalCount : completedIds.length);
    var percent = goalCount > 0 ? (completedCount / goalCount) * 100 : 0;
    var isStreakSecured = goalCount > 0 && percent >= 50;
    var isPerfect = goalCount > 0 && completedCount >= goalCount;
    var neededForStreak = goalCount > 0 ? Math.max(0, Math.ceil(goalCount * 0.5) - completedCount) : 0;

    return {
      dateKey: dateKey,
      goalCount: goalCount,
      completedCount: completedCount,
      completedIds: completedIds.slice(),
      percent: percent,
      roundedPercent: Math.round(percent),
      isStreakSecured: isStreakSecured,
      isPerfect: isPerfect,
      neededForStreak: neededForStreak,
      note: snap ? snap.note || '' : '',
      goalSnapshot: snap && snap.goalSnapshot ? snap.goalSnapshot : buildGoalSnapshot(state.goals)
    };
  }

  /**
   * Exact Monthly Progress Formula:
   * Monthly Progress % = (Total Completed Ticks in Current Month) /
   *                      (Sum of Daily Active Goal Counts across all days in the Month) * 100
   */
  function getMonthProgress(state, year, monthIndex, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    var totalDays = getDaysInMonth(year, monthIndex);
    var completedTicks = 0;
    var totalDenominator = 0;

    for (var day = 1; day <= totalDays; day++) {
      var k = makeDateKey(year, monthIndex, day);
      var denom = getDayDenominator(state, k, refToday);
      totalDenominator += denom;
      var snap = state.history[k];
      if (snap && Array.isArray(snap.completedIds)) {
        completedTicks += Math.min(snap.completedIds.length, denom);
      }
    }

    var percent = totalDenominator > 0 ? (completedTicks / totalDenominator) * 100 : 0;
    var todayStats = getDayStats(state, refToday, refToday);
    var todayGainPercent = totalDenominator > 0 ? (todayStats.completedCount / totalDenominator) * 100 : 0;
    var singleTickPercent = totalDenominator > 0 ? (1 / totalDenominator) * 100 : 0;

    var todayDate = parseDateKey(refToday);
    var remainingDays = 0;
    if (todayDate.getFullYear() === year && todayDate.getMonth() === monthIndex) {
      remainingDays = Math.max(0, totalDays - todayDate.getDate());
    } else if (new Date(year, monthIndex, 1) > todayDate) {
      remainingDays = totalDays;
    }

    return {
      year: year,
      monthIndex: monthIndex,
      totalDays: totalDays,
      completedTicks: completedTicks,
      totalDenominator: totalDenominator,
      percent: percent,
      percentFormatted: percent.toFixed(1),
      todayGainPercent: todayGainPercent,
      todayGainFormatted: todayGainPercent.toFixed(1),
      singleTickPercent: singleTickPercent,
      singleTickFormatted: singleTickPercent.toFixed(1),
      remainingDays: remainingDays
    };
  }

  function getMonthToDateProgress(state, year, monthIndex, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    var todayDate = parseDateKey(refToday);
    var totalDays = getDaysInMonth(year, monthIndex);
    var elapsedDays = 0;

    if (year < todayDate.getFullYear() || (year === todayDate.getFullYear() && monthIndex < todayDate.getMonth())) {
      elapsedDays = totalDays;
    } else if (year === todayDate.getFullYear() && monthIndex === todayDate.getMonth()) {
      elapsedDays = todayDate.getDate();
    }

    var completedTicks = 0;
    var mtdDenominator = 0;
    var createdKey = state.profile && state.profile.createdAt ? state.profile.createdAt : refToday;
    var sinceStartCompleted = 0;
    var sinceStartDenominator = 0;

    for (var day = 1; day <= elapsedDays; day++) {
      var k = makeDateKey(year, monthIndex, day);
      var denom = getDayDenominator(state, k, refToday);
      var snap = state.history[k];
      var ticks = (snap && Array.isArray(snap.completedIds)) ? Math.min(snap.completedIds.length, denom) : 0;
      mtdDenominator += denom;
      completedTicks += ticks;
      if (k >= createdKey) {
        sinceStartDenominator += denom;
        sinceStartCompleted += ticks;
      }
    }

    var mtdPercent = mtdDenominator > 0 ? (completedTicks / mtdDenominator) * 100 : 0;
    var sinceStartPercent = sinceStartDenominator > 0 ? (sinceStartCompleted / sinceStartDenominator) * 100 : 0;

    return {
      elapsedDays: elapsedDays,
      completedTicks: completedTicks,
      mtdDenominator: mtdDenominator,
      mtdPercent: mtdPercent,
      mtdPercentFormatted: mtdPercent.toFixed(1),
      sinceStartCompleted: sinceStartCompleted,
      sinceStartDenominator: sinceStartDenominator,
      sinceStartPercent: sinceStartPercent,
      sinceStartPercentFormatted: sinceStartPercent.toFixed(1)
    };
  }

  function isDayStreakSecured(state, dateKey) {
    var snap = state.history[dateKey];
    if (!snap || !snap.goalCount || snap.goalCount <= 0) return false;
    var completed = Math.min(snap.completedIds.length, snap.goalCount);
    return (completed / snap.goalCount) >= 0.5;
  }

  function computeStreaks(state, todayKey) {
    var refToday = todayKey || toDateKey(new Date());

    // Current streak: include today if >= 50%, otherwise anchor from yesterday so active streaks don't drop at midnight
    var currentStreak = 0;
    var cursor = isDayStreakSecured(state, refToday) ? refToday : addDays(refToday, -1);
    while (isDayStreakSecured(state, cursor)) {
      currentStreak += 1;
      cursor = addDays(cursor, -1);
    }

    // Best streak across all recorded history
    var securedKeys = Object.keys(state.history)
      .filter(function (k) { return k <= refToday && isDayStreakSecured(state, k); })
      .sort();

    var bestStreak = 0;
    var run = 0;
    var prev = null;
    for (var i = 0; i < securedKeys.length; i++) {
      var k = securedKeys[i];
      if (prev && diffDays(prev, k) === 1) {
        run += 1;
      } else {
        run = 1;
      }
      if (run > bestStreak) bestStreak = run;
      prev = k;
    }

    if (currentStreak > bestStreak) bestStreak = currentStreak;

    return {
      currentStreak: currentStreak,
      bestStreak: bestStreak
    };
  }

  function getMonthlyConsistency(state, year, monthIndex, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    var todayDate = parseDateKey(refToday);
    var totalDays = getDaysInMonth(year, monthIndex);

    var elapsedDays = 0;
    if (year < todayDate.getFullYear() || (year === todayDate.getFullYear() && monthIndex < todayDate.getMonth())) {
      elapsedDays = totalDays;
    } else if (year === todayDate.getFullYear() && monthIndex === todayDate.getMonth()) {
      elapsedDays = todayDate.getDate();
    } else {
      elapsedDays = 0;
    }

    var consistentDays = 0;
    for (var day = 1; day <= elapsedDays; day++) {
      var k = makeDateKey(year, monthIndex, day);
      if (isDayStreakSecured(state, k)) {
        consistentDays += 1;
      }
    }

    return {
      consistentDays: consistentDays,
      elapsedDays: elapsedDays
    };
  }

  function toggleTaskForDay(state, dateKey, goalId, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    if (dateKey === refToday) {
      syncTodaySnapshot(state, refToday);
    } else if (!state.history[dateKey]) {
      // Allow retroactive logging on an unrecorded past day in the month without distorting future/other days
      var denom = getDayDenominator(state, dateKey, refToday);
      state.history[dateKey] = {
        goalCount: denom || state.goals.length,
        completedIds: [],
        note: '',
        goalSnapshot: buildGoalSnapshot(state.goals)
      };
    }

    var snap = state.history[dateKey];
    var beforeStats = getDayStats(state, dateKey, refToday);
    var idx = snap.completedIds.indexOf(goalId);
    var justCompleted = false;

    if (idx === -1) {
      snap.completedIds.push(goalId);
      justCompleted = true;
    } else {
      snap.completedIds.splice(idx, 1);
      justCompleted = false;
    }

    var afterStats = getDayStats(state, dateKey, refToday);

    return {
      justCompleted: justCompleted,
      beforeStats: beforeStats,
      afterStats: afterStats
    };
  }

  function setNoteForDay(state, dateKey, note, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    if (dateKey === refToday) {
      syncTodaySnapshot(state, refToday);
    } else if (!state.history[dateKey]) {
      var denom = getDayDenominator(state, dateKey, refToday);
      state.history[dateKey] = {
        goalCount: denom || state.goals.length,
        completedIds: [],
        note: '',
        goalSnapshot: buildGoalSnapshot(state.goals)
      };
    }
    state.history[dateKey].note = String(note || '');
  }

  function addGoal(state, title, emoji, todayKey) {
    var cleanTitle = String(title || '').trim();
    if (!cleanTitle) return null;
    var refToday = todayKey || toDateKey(new Date());
    var goal = {
      id: generateId('goal'),
      title: cleanTitle,
      emoji: typeof emoji === 'string' ? emoji : '',
      createdAt: refToday
    };
    state.goals.push(goal);
    syncTodaySnapshot(state, refToday);
    return goal;
  }

  function updateGoal(state, goalId, title, emoji, todayKey) {
    var cleanTitle = String(title || '').trim();
    if (!cleanTitle) return false;
    var refToday = todayKey || toDateKey(new Date());
    for (var i = 0; i < state.goals.length; i++) {
      if (state.goals[i].id === goalId) {
        state.goals[i].title = cleanTitle;
        state.goals[i].emoji = typeof emoji === 'string' ? emoji : state.goals[i].emoji;
        syncTodaySnapshot(state, refToday);
        return true;
      }
    }
    return false;
  }

  function removeGoal(state, goalId, todayKey) {
    var refToday = todayKey || toDateKey(new Date());
    var nextGoals = state.goals.filter(function (g) { return g.id !== goalId; });
    if (nextGoals.length === state.goals.length) return false;
    state.goals = nextGoals;
    syncTodaySnapshot(state, refToday);
    return true;
  }

  function moveGoal(state, goalId, direction) {
    var idx = -1;
    for (var i = 0; i < state.goals.length; i++) {
      if (state.goals[i].id === goalId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) return false;
    var target = direction === 'up' ? idx - 1 : idx + 1;
    if (target < 0 || target >= state.goals.length) return false;
    var temp = state.goals[idx];
    state.goals[idx] = state.goals[target];
    state.goals[target] = temp;
    return true;
  }

  function csvEscapeCell(val) {
    var s = String(val === null || val === undefined ? '' : val);
    if (s.indexOf('"') !== -1 || s.indexOf(',') !== -1 || s.indexOf('\n') !== -1 || s.indexOf('\r') !== -1) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function parseCsvRows(text) {
    var clean = String(text || '').replace(/^\uFEFF/, '');
    var rows = [];
    var row = [];
    var cell = '';
    var inQuotes = false;

    for (var i = 0; i < clean.length; i++) {
      var ch = clean[i];
      var next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(cell);
          cell = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = '';
          i += 1;
        } else if (ch === '\n' || ch === '\r') {
          row.push(cell);
          rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    if (cell.length > 0 || row.length > 0) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  function joinPipe(arr) {
    return arr.map(function (v) {
      return String(v || '').replace(/\|/g, '/');
    }).join(' | ');
  }

  function splitPipe(str) {
    if (!String(str || '').trim()) return [];
    return String(str).split(' | ').map(function (s) { return s.trim(); });
  }

  function exportStateToCsv(state) {
    var lines = [];
    lines.push([
      'Date', 'Status', 'Completed', 'Total', 'Percent',
      'Completed Habits', 'Pending Habits', 'Reflection Note'
    ].map(csvEscapeCell).join(','));

    var keys = Object.keys(state.history || {}).sort();
    for (var i = 0; i < keys.length; i++) {
      var dateKey = keys[i];
      var snap = state.history[dateKey];
      if (!snap) continue;

      var completedSet = {};
      for (var c = 0; c < snap.completedIds.length; c++) {
        completedSet[snap.completedIds[c]] = true;
      }

      var snapIds = Object.keys(snap.goalSnapshot || {});
      var completedNames = [];
      var pendingNames = [];

      if (snapIds.length > 0) {
        for (var j = 0; j < snapIds.length; j++) {
          var gid = snapIds[j];
          var gInfo = snap.goalSnapshot[gid];
          if (!gInfo || !gInfo.title) continue;
          if (completedSet[gid]) completedNames.push(gInfo.title);
          else pendingNames.push(gInfo.title);
        }
      } else {
        for (var k = 0; k < state.goals.length; k++) {
          var g = state.goals[k];
          if (completedSet[g.id]) completedNames.push(g.title);
          else pendingNames.push(g.title);
        }
      }

      var denom = snap.goalCount || (completedNames.length + pendingNames.length);
      var doneCount = Math.min(snap.completedIds.length, denom > 0 ? denom : snap.completedIds.length);
      var pct = denom > 0 ? Math.round((doneCount / denom) * 100) : 0;
      var status = denom > 0 && doneCount >= denom
        ? 'Perfect'
        : denom > 0 && pct >= 50
          ? 'Streak Secured'
          : doneCount > 0
            ? 'Partial'
            : 'None';

      lines.push([
        dateKey,
        status,
        doneCount,
        denom,
        pct + '%',
        joinPipe(completedNames),
        joinPipe(pendingNames),
        snap.note || ''
      ].map(csvEscapeCell).join(','));
    }

    lines.push('');
    lines.push('Setting,Value');
    if (state.profile) {
      lines.push(['Profile Name', state.profile.name].map(csvEscapeCell).join(','));
      lines.push(['Created At', state.profile.createdAt || ''].map(csvEscapeCell).join(','));
      lines.push(['Daily Focus', (state.profile.focuses || []).join(' · ')].map(csvEscapeCell).join(','));
    }
    lines.push(['Theme', state.settings && state.settings.theme ? state.settings.theme : 'dark'].map(csvEscapeCell).join(','));
    lines.push(['Active Goals', joinPipe(state.goals.map(function (g) { return g.title; }))].map(csvEscapeCell).join(','));
    lines.push(['Goal Icons', joinPipe(state.goals.map(function (g) { return g.emoji || ''; }))].map(csvEscapeCell).join(','));

    return lines.join('\r\n');
  }

  function importStateFromCsv(csvText, fallbackState) {
    var rows = parseCsvRows(csvText);
    if (!rows || rows.length < 2) return null;

    var header = rows[0].map(function (h) { return String(h || '').trim().toLowerCase(); });
    if (header[0] !== 'date' || header.indexOf('completed habits') === -1) {
      return null;
    }

    var dateRe = /^\d{4}-\d{2}-\d{2}$/;
    var dayRows = [];
    var meta = {};
    var inSettings = false;

    for (var i = 1; i < rows.length; i++) {
      var r = rows[i];
      if (!r || r.every(function (c) { return !String(c || '').trim(); })) continue;
      var first = String(r[0] || '').trim();
      if (first.toLowerCase() === 'setting' && String(r[1] || '').trim().toLowerCase() === 'value') {
        inSettings = true;
        continue;
      }
      if (inSettings) {
        meta[first] = String(r[1] || '');
      } else if (dateRe.test(first)) {
        dayRows.push({
          dateKey: first,
          completedCount: Number(r[2]) || 0,
          totalCount: Number(r[3]) || 0,
          completedNames: splitPipe(r[5]),
          pendingNames: splitPipe(r[6]),
          note: String(r[7] || '')
        });
      }
    }

    if (dayRows.length === 0 && !meta['Profile Name']) return null;

    var next = createDefaultState();
    var baseProfile = fallbackState && fallbackState.profile ? fallbackState.profile : null;
    var profileName = (meta['Profile Name'] || (baseProfile ? baseProfile.name : '')).trim();
    if (!profileName) return null;

    var focusStr = meta['Daily Focus'] !== undefined ? meta['Daily Focus'] : (baseProfile ? baseProfile.motto : '');
    var focuses = focusStr ? focusStr.split(' · ').map(function (s) { return s.trim(); }).filter(Boolean) : [];
    var createdAt = meta['Created At'] && dateRe.test(meta['Created At'].trim())
      ? meta['Created At'].trim()
      : (dayRows.length > 0 ? dayRows[0].dateKey : toDateKey(new Date()));

    next.profile = {
      name: profileName,
      motto: focuses.join(' · '),
      focuses: focuses,
      createdAt: createdAt
    };

    if (meta['Theme'] === 'light' || meta['Theme'] === 'dark') {
      next.settings.theme = meta['Theme'];
    } else if (fallbackState && fallbackState.settings) {
      next.settings.theme = fallbackState.settings.theme;
    }

    var activeTitles = meta['Active Goals'] ? splitPipe(meta['Active Goals']).filter(Boolean) : [];
    var activeIcons = meta['Goal Icons'] !== undefined ? String(meta['Goal Icons']).split(' | ').map(function (s) { return s.trim(); }) : [];

    if (activeTitles.length === 0 && dayRows.length > 0) {
      var latest = dayRows[dayRows.length - 1];
      activeTitles = latest.completedNames.concat(latest.pendingNames);
    }

    var titleToId = {};
    for (var gIdx = 0; gIdx < activeTitles.length; gIdx++) {
      var title = activeTitles[gIdx];
      var gid = generateId('goal') + '-' + gIdx;
      titleToId[title.toLowerCase()] = gid;
      next.goals.push({
        id: gid,
        title: title,
        emoji: activeIcons[gIdx] || '',
        createdAt: createdAt
      });
    }

    for (var dIdx = 0; dIdx < dayRows.length; dIdx++) {
      var dRow = dayRows[dIdx];
      var snapObj = {};
      var completedIds = [];
      var allNames = dRow.completedNames.concat(dRow.pendingNames);

      for (var nIdx = 0; nIdx < allNames.length; nIdx++) {
        var name = allNames[nIdx];
        if (!name) continue;
        var mappedId = titleToId[name.toLowerCase()];
        if (!mappedId) {
          mappedId = generateId('hist') + '-' + nIdx;
          titleToId[name.toLowerCase()] = mappedId;
        }
        var goalMeta = next.goals.find(function (g) { return g.id === mappedId; });
        snapObj[mappedId] = { title: name, emoji: goalMeta ? goalMeta.emoji : '' };
        if (nIdx < dRow.completedNames.length) {
          completedIds.push(mappedId);
        }
      }

      next.history[dRow.dateKey] = {
        goalCount: dRow.totalCount > 0 ? dRow.totalCount : Object.keys(snapObj).length,
        completedIds: completedIds,
        note: dRow.note,
        goalSnapshot: snapObj
      };
    }

    return normalizeState(next);
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    QUICK_GOALS: QUICK_GOALS,
    QUICK_FOCUSES: QUICK_FOCUSES,
    EMOJI_PALETTE: EMOJI_PALETTE,
    toDateKey: toDateKey,
    parseDateKey: parseDateKey,
    addDays: addDays,
    diffDays: diffDays,
    getDaysInMonth: getDaysInMonth,
    makeDateKey: makeDateKey,
    generateId: generateId,
    createDefaultState: createDefaultState,
    normalizeState: normalizeState,
    loadState: loadState,
    saveState: saveState,
    syncTodaySnapshot: syncTodaySnapshot,
    getDayDenominator: getDayDenominator,
    getDayStats: getDayStats,
    getMonthProgress: getMonthProgress,
    getMonthToDateProgress: getMonthToDateProgress,
    computeStreaks: computeStreaks,
    getMonthlyConsistency: getMonthlyConsistency,
    toggleTaskForDay: toggleTaskForDay,
    setNoteForDay: setNoteForDay,
    addGoal: addGoal,
    updateGoal: updateGoal,
    removeGoal: removeGoal,
    moveGoal: moveGoal,
    exportStateToCsv: exportStateToCsv,
    importStateFromCsv: importStateFromCsv
  };
});
