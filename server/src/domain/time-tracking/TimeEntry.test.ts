import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_USD_TO_RUB_RATE,
  WORKING_HOURS_PER_MONTH,
  computeEntryDurationSec,
  computeLaborCostKopecks,
  computeTaskTrueCost,
  monthlySalaryToHourlyRateKopecks,
} from './TimeEntry.js';

describe('TimeEntry domain calculations', () => {
  it('computes elapsed duration for a running timer using now', () => {
    const startedAt = new Date('2026-12-27T10:00:00.000Z');
    const now = new Date('2026-12-27T10:25:30.900Z');
    assert.equal(
      computeEntryDurationSec({ startedAt, endedAt: null, durationSec: 0 }, now),
      25 * 60 + 30,
    );
  });

  it('clamps negative running duration to 0 when clock skew occurs', () => {
    const startedAt = new Date('2026-12-27T10:05:00.000Z');
    const now = new Date('2026-12-27T10:00:00.000Z');
    assert.equal(computeEntryDurationSec({ startedAt, endedAt: null, durationSec: 0 }, now), 0);
  });

  it('returns stored durationSec for completed entries and falls back to endedAt - startedAt', () => {
    const startedAt = new Date('2026-12-27T10:00:00.000Z');
    const endedAt = new Date('2026-12-27T11:00:00.000Z');
    assert.equal(computeEntryDurationSec({ startedAt, endedAt, durationSec: 1800 }), 1800);
    assert.equal(computeEntryDurationSec({ startedAt, endedAt, durationSec: 0 }), 3600);
  });

  it('converts monthly salary to hourly rate in kopecks using 160h month', () => {
    assert.equal(WORKING_HOURS_PER_MONTH, 160);
    // 160 000 RUB = 16 000 000 kopecks -> 1 000 RUB/hr = 100 000 kopecks/hr
    assert.equal(monthlySalaryToHourlyRateKopecks(16_000_000), 100_000);
    assert.equal(monthlySalaryToHourlyRateKopecks(0), 0);
    assert.equal(monthlySalaryToHourlyRateKopecks(-500), 0);
  });

  it('computes labor cost in kopecks accurately with rounding', () => {
    // 1.5 hours at 2000 RUB/hr (200_000 kopecks/hr) = 3000 RUB (300_000 kopecks)
    assert.equal(computeLaborCostKopecks(5400, 200_000), 300_000);
    // 20 minutes (1/3 hour) at 100_000 kopecks/hr -> 33_333 kopecks
    assert.equal(computeLaborCostKopecks(1200, 100_000), 33_333);
    // Missing or zero hourly rate -> 0
    assert.equal(computeLaborCostKopecks(3600, null), 0);
    assert.equal(computeLaborCostKopecks(3600, 0), 0);
    assert.equal(computeLaborCostKopecks(0, 100_000), 0);
  });

  it('computes task true cost combining human labor and AI USD spend', () => {
    const result = computeTaskTrueCost({
      humanCostKopecks: 150_000, // 1 500 RUB
      aiCostUsd: 1.5,
      usdToRubRate: 100, // $1.5 * 100 RUB * 100 kop = 15_000 kop (150 RUB)
    });
    assert.equal(result.humanCostKopecks, 150_000);
    assert.equal(result.aiCostUsd, 1.5);
    assert.equal(result.aiCostKopecks, 15_000);
    assert.equal(result.totalCostKopecks, 165_000);
    assert.equal(result.usdToRubRate, 100);

    // Defaults to DEFAULT_USD_TO_RUB_RATE when rate omitted
    const withDefault = computeTaskTrueCost({
      humanCostKopecks: 0,
      aiCostUsd: 2,
    });
    assert.equal(withDefault.usdToRubRate, DEFAULT_USD_TO_RUB_RATE);
    assert.equal(withDefault.aiCostKopecks, Math.round(2 * DEFAULT_USD_TO_RUB_RATE * 100));
  });
});
