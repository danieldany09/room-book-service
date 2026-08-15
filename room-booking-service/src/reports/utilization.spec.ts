import { businessHoursBetween, roundTo, utilizationRatio } from './utilization';

const IST = 'Asia/Kolkata';
const TOKYO = 'Asia/Tokyo';
const UTC = 'utc';

const ist = (date: string, time: string) =>
  new Date(`${date}T${time}:00+05:30`);

describe('businessHoursBetween', () => {
  it('counts a full business day as 12 hours', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '08:00'),
        ist('2026-08-17', '20:00'),
        IST,
      ),
    ).toBe(12);
  });

  it('counts a window inside business hours at face value', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '10:00'),
        ist('2026-08-17', '11:00'),
        IST,
      ),
    ).toBe(1);
  });

  it('clips a window that opens before 08:00', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '06:00'),
        ist('2026-08-17', '09:00'),
        IST,
      ),
    ).toBe(1);
  });

  it('clips a window that closes after 20:00', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '19:00'),
        ist('2026-08-17', '23:00'),
        IST,
      ),
    ).toBe(1);
  });

  it('returns 0 for a window entirely outside business hours', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '05:00'),
        ist('2026-08-17', '07:00'),
        IST,
      ),
    ).toBe(0);
  });

  it('returns 0 for a weekend-only range', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-15', '00:00'),
        ist('2026-08-16', '23:59'),
        IST,
      ),
    ).toBe(0);
  });

  it('skips the weekend inside a Friday-to-Monday range', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-21', '00:00'),
        ist('2026-08-25', '00:00'),
        IST,
      ),
    ).toBe(24);
  });

  it('counts a full Mon-Fri week as 60 hours', () => {
    expect(
      businessHoursBetween(
        ist('2026-08-17', '00:00'),
        ist('2026-08-22', '00:00'),
        IST,
      ),
    ).toBe(60);
  });

  it('returns 0 when the range is empty or inverted', () => {
    const instant = ist('2026-08-17', '10:00');
    expect(businessHoursBetween(instant, instant, IST)).toBe(0);
    expect(
      businessHoursBetween(
        ist('2026-08-18', '10:00'),
        ist('2026-08-17', '10:00'),
        IST,
      ),
    ).toBe(0);
  });

  describe('the same range differs by timezone', () => {
    const from = new Date('2026-08-17T00:00:00Z');
    const to = new Date('2026-08-22T00:00:00Z');

    it('gives Kolkata five whole business days', () => {
      expect(businessHoursBetween(from, to, IST)).toBe(60);
    });

    it('gives Tokyo one hour less', () => {
      expect(businessHoursBetween(from, to, TOKYO)).toBe(59);
    });

    it('gives UTC the full five days', () => {
      expect(businessHoursBetween(from, to, UTC)).toBe(60);
    });
  });
});

describe('utilizationRatio', () => {
  it('divides booked hours by available hours', () => {
    expect(utilizationRatio(3, 12)).toBe(0.25);
  });

  it('returns a fraction, not a 0-100 percentage', () => {
    expect(utilizationRatio(45, 100)).toBe(0.45);
  });

  it('returns 1 for a fully booked range', () => {
    expect(utilizationRatio(12, 12)).toBe(1);
  });

  it('returns 0 when nothing was booked', () => {
    expect(utilizationRatio(0, 12)).toBe(0);
  });

  it('returns 0 rather than dividing by zero business hours', () => {
    expect(utilizationRatio(0, 0)).toBe(0);
    expect(Number.isFinite(utilizationRatio(5, 0))).toBe(true);
    expect(utilizationRatio(5, 0)).toBe(0);
  });
});

describe('roundTo', () => {
  it('rounds to the requested precision', () => {
    expect(roundTo(1.23456, 2)).toBe(1.23);
    expect(roundTo(1.23456, 4)).toBe(1.2346);
  });

  it('leaves already-short values alone', () => {
    expect(roundTo(12.5, 2)).toBe(12.5);
    expect(roundTo(0.45, 4)).toBe(0.45);
  });

  it('rounds a repeating fraction predictably', () => {
    expect(roundTo(1 / 3, 4)).toBe(0.3333);
  });
});
