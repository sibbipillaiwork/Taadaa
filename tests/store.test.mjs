import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Store = require('../js/store.js');

function makeGoals(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `g${i + 1}`,
    title: `Goal ${i + 1}`,
    emoji: '📘',
    createdAt: '2026-12-01'
  }));
}

test('monthly progress exact math matches 66 / 155 = 42.6%', () => {
  const state = Store.createDefaultState();
  state.profile = { name: 'Alex', motto: 'Steady', createdAt: '2026-12-01' };
  state.goals = makeGoals(5);

  // 13 days * 5 = 65 ticks + 1 tick on day 14 = 66 ticks across December 2026 (31 days * 5 = 155)
  for (let day = 1; day <= 13; day++) {
    const key = Store.makeDateKey(2026, 11, day);
    state.history[key] = {
      goalCount: 5,
      completedIds: ['g1', 'g2', 'g3', 'g4', 'g5'],
      note: '',
      goalSnapshot: {}
    };
  }
  state.history['2026-12-14'] = {
    goalCount: 5,
    completedIds: ['g1'],
    note: '',
    goalSnapshot: {}
  };

  const monthStats = Store.getMonthProgress(state, 2026, 11, '2026-12-17');
  assert.equal(monthStats.completedTicks, 66);
  assert.equal(monthStats.totalDenominator, 155);
  assert.equal(monthStats.percentFormatted, '42.6');
  assert.equal(monthStats.remainingDays, 14);
});

test('adding or removing goals mid-month never distorts past days denominators', () => {
  const state = Store.createDefaultState();
  state.profile = { name: 'Alex', motto: '', createdAt: '2026-12-01' };
  state.goals = makeGoals(4);

  // Days 1..10 recorded with 4 goals
  for (let day = 1; day <= 10; day++) {
    const key = Store.makeDateKey(2026, 11, day);
    state.history[key] = {
      goalCount: 4,
      completedIds: ['g1', 'g2'],
      note: '',
      goalSnapshot: {}
    };
  }

  // On Dec 15, user adds 2 new goals (now 6 active goals). Dec 11..14 were missed so sync backfills them with 4.
  Store.syncTodaySnapshot(state, '2026-12-15');
  Store.addGoal(state, 'Goal 5', '💪', '2026-12-15');
  Store.addGoal(state, 'Goal 6', '✍️', '2026-12-15');

  // Verify Dec 1..14 still have goalCount = 4
  for (let day = 1; day <= 14; day++) {
    const key = Store.makeDateKey(2026, 11, day);
    assert.equal(Store.getDayDenominator(state, key, '2026-12-15'), 4);
  }
  // Verify Dec 15..31 have goalCount = 6
  for (let day = 15; day <= 31; day++) {
    const key = Store.makeDateKey(2026, 11, day);
    assert.equal(Store.getDayDenominator(state, key, '2026-12-15'), 6);
  }

  const monthStats = Store.getMonthProgress(state, 2026, 11, '2026-12-15');
  assert.equal(monthStats.totalDenominator, 14 * 4 + 17 * 6);
  assert.equal(monthStats.completedTicks, 20);
});

test('streak computation honors >= 50% threshold and anchors active streak at yesterday before today completes', () => {
  const state = Store.createDefaultState();
  state.profile = { name: 'Alex', motto: '', createdAt: '2026-12-10' };
  state.goals = makeGoals(4);

  // Dec 12..13: 4/4 (secured) -> best streak = 2
  // Dec 14: 1/4 = 25% (broken)
  // Dec 15: 2/4 = 50% (secured)
  // Dec 16: 3/4 = 75% (secured)
  // Dec 17 (today): 0/4 so far -> current streak should still be 2 from Dec 15-16
  state.history['2026-12-12'] = { goalCount: 4, completedIds: ['g1', 'g2', 'g3', 'g4'], note: '', goalSnapshot: {} };
  state.history['2026-12-13'] = { goalCount: 4, completedIds: ['g1', 'g2', 'g3', 'g4'], note: '', goalSnapshot: {} };
  state.history['2026-12-14'] = { goalCount: 4, completedIds: ['g1'], note: '', goalSnapshot: {} };
  state.history['2026-12-15'] = { goalCount: 4, completedIds: ['g1', 'g2'], note: '', goalSnapshot: {} };
  state.history['2026-12-16'] = { goalCount: 4, completedIds: ['g1', 'g2', 'g3'], note: '', goalSnapshot: {} };
  state.history['2026-12-17'] = { goalCount: 4, completedIds: [], note: '', goalSnapshot: {} };

  let streaks = Store.computeStreaks(state, '2026-12-17');
  assert.equal(streaks.currentStreak, 2);
  assert.equal(streaks.bestStreak, 2);

  // Now complete 2/4 today (50%) -> currentStreak becomes 3, bestStreak becomes 3
  Store.toggleTaskForDay(state, '2026-12-17', 'g1', '2026-12-17');
  Store.toggleTaskForDay(state, '2026-12-17', 'g2', '2026-12-17');
  streaks = Store.computeStreaks(state, '2026-12-17');
  assert.equal(streaks.currentStreak, 3);
  assert.equal(streaks.bestStreak, 3);

  const consistency = Store.getMonthlyConsistency(state, 2026, 11, '2026-12-17');
  assert.equal(consistency.consistentDays, 5); // Dec 12, 13, 15, 16, 17
  assert.equal(consistency.elapsedDays, 17);

  const mtd = Store.getMonthToDateProgress(state, 2026, 11, '2026-12-17');
  assert.equal(mtd.elapsedDays, 17);
  assert.equal(mtd.mtdDenominator, 17 * 4);
  assert.equal(mtd.completedTicks, 16);
  assert.equal(mtd.mtdPercentFormatted, '23.5');
});

test('CSV export and import round-trips profile, emojis, commas/quotes, and snapshots', () => {
  const state = Store.createDefaultState();
  state.profile = {
    name: 'Sibbiraj',
    motto: 'Product Prep · Deep Work',
    focuses: ['Product Prep', 'Deep Work'],
    createdAt: '2026-12-16'
  };
  state.settings.theme = 'light';
  state.goals = [
    { id: 'g1', title: 'Study Product', emoji: '', createdAt: '2026-12-16' },
    { id: 'g2', title: 'best', emoji: '🔥', createdAt: '2026-12-16' }
  ];
  state.history['2026-12-17'] = {
    goalCount: 2,
    completedIds: ['g2'],
    note: 'Great "evening", focused',
    goalSnapshot: {
      g1: { title: 'Study Product', emoji: '' },
      g2: { title: 'best', emoji: '🔥' }
    }
  };

  const csv = Store.exportStateToCsv(state);
  assert.match(csv, /^Date,Status,Completed,Total,Percent,Completed Habits,Pending Habits,Reflection Note/);
  assert.match(csv, /"Great ""evening"", focused"/);

  const restored = Store.importStateFromCsv(csv);
  assert.equal(restored.profile.name, 'Sibbiraj');
  assert.deepEqual(restored.profile.focuses, ['Product Prep', 'Deep Work']);
  assert.equal(restored.settings.theme, 'light');
  assert.equal(restored.goals.length, 2);
  assert.equal(restored.goals[1].emoji, '🔥');
  assert.equal(restored.history['2026-12-17'].note, 'Great "evening", focused');
  assert.equal(restored.history['2026-12-17'].completedIds.length, 1);
  assert.equal(restored.history['2026-12-17'].goalCount, 2);
});

test('past calendar dates are strictly view-only and cannot be mutated', () => {
  const state = Store.createDefaultState();
  state.profile = { name: 'Sibbiraj', focuses: ['Product Prep'] };
  state.goals = [
    { id: 'g1', title: 'Read', emoji: '📖' },
    { id: 'g2', title: 'Walk', emoji: '🚶' },
  ];
  state.history['2026-12-16'] = {
    goalCount: 2,
    completedIds: ['g1'],
    goalSnapshot: {
      g1: { title: 'Read', emoji: '📖' },
      g2: { title: 'Walk', emoji: '🚶' },
    },
    note: 'Locked yesterday note',
  };

  const togglePast = Store.toggleTaskForDay(state, '2026-12-16', 'g2', '2026-12-17');
  assert.equal(togglePast.readOnly, true);
  assert.equal(togglePast.justCompleted, false);
  assert.deepEqual(state.history['2026-12-16'].completedIds, ['g1']);

  const toggleUnloggedPast = Store.toggleTaskForDay(state, '2026-12-15', 'g1', '2026-12-17');
  assert.equal(toggleUnloggedPast.readOnly, true);
  assert.equal(state.history['2026-12-15'], undefined);

  Store.setNoteForDay(state, '2026-12-16', 'Attempted edit', '2026-12-17');
  assert.equal(state.history['2026-12-16'].note, 'Locked yesterday note');

  Store.setNoteForDay(state, '2026-12-15', 'Attempted new note', '2026-12-17');
  assert.equal(state.history['2026-12-15'], undefined);

  const toggleToday = Store.toggleTaskForDay(state, '2026-12-17', 'g1', '2026-12-17');
  assert.equal(toggleToday.justCompleted, true);
  assert.deepEqual(state.history['2026-12-17'].completedIds, ['g1']);
});

test('routines added today do not appear on earlier unlogged calendar dates, only today and future', () => {
  const state = Store.createDefaultState();
  state.profile = { name: 'Alex', motto: '', createdAt: '2026-12-17' };
  Store.addGoal(state, 'Go for a Walk', '', '2026-12-17');
  Store.addGoal(state, 'Journal', '', '2026-12-17');

  const yesterdayStats = Store.getDayStats(state, '2026-12-16', '2026-12-17');
  assert.deepEqual(yesterdayStats.goalSnapshot, {});

  const todayStats = Store.getDayStats(state, '2026-12-17', '2026-12-17');
  assert.equal(Object.keys(todayStats.goalSnapshot).length, 2);

  const tomorrowStats = Store.getDayStats(state, '2026-12-18', '2026-12-17');
  assert.equal(Object.keys(tomorrowStats.goalSnapshot).length, 2);
});
