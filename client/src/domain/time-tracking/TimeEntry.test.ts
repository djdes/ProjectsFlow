import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeLiveLaborCostKopecks,
  formatTimerClock,
  secondsToHoursDecimal,
  splitHoursMinutes,
} from './TimeEntry';

describe('client TimeEntry helpers', () => {
  it('formats timer clock as MM:SS under 1 hour and H:MM:SS from 1 hour', () => {
    assert.equal(formatTimerClock(0), '00:00');
    assert.equal(formatTimerClock(65), '01:05');
    assert.equal(formatTimerClock(3599), '59:59');
    assert.equal(formatTimerClock(3600), '1:00:00');
    assert.equal(formatTimerClock(3661), '1:01:01');
  });

  it('splits seconds into hours and minutes', () => {
    assert.deepEqual(splitHoursMinutes(5400), { hours: 1, minutes: 30 });
    assert.deepEqual(splitHoursMinutes(45), { hours: 0, minutes: 0 });
  });

  it('converts seconds to decimal hours and computes live labor cost', () => {
    assert.equal(secondsToHoursDecimal(5400), 1.5);
    assert.equal(computeLiveLaborCostKopecks(1800, 100_000), 50_000);
    assert.equal(computeLiveLaborCostKopecks(1800, null), 0);
  });
});
