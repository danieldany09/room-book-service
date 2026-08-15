import { ValidationError } from '../common/errors';
import {
  assertCancellable,
  assertValidBookingWindow,
  parseInstant,
  rangesOverlap,
} from './booking-rules';

const IST = 'Asia/Kolkata';
const TOKYO = 'Asia/Tokyo';

const MONDAY = '2026-08-17';
const SATURDAY = '2026-08-15';
const SUNDAY = '2026-08-16';

const ist = (date: string, time: string) =>
  new Date(`${date}T${time}:00+05:30`);
const monday = (time: string) => ist(MONDAY, time);

const window =
  (start: Date, end: Date, zone = IST) =>
  () =>
    assertValidBookingWindow(start, end, zone);

describe('assertValidBookingWindow', () => {
  describe('ordering', () => {
    it('accepts a normal one-hour weekday booking', () => {
      expect(window(monday('09:00'), monday('10:00'))).not.toThrow();
    });

    it('rejects endTime before startTime', () => {
      expect(window(monday('11:00'), monday('10:00'))).toThrow(
        'startTime must be before endTime',
      );
    });

    it('rejects a zero-length booking', () => {
      expect(window(monday('11:00'), monday('11:00'))).toThrow(
        'startTime must be before endTime',
      );
    });

    it('throws ValidationError, not a generic Error', () => {
      expect(window(monday('11:00'), monday('10:00'))).toThrow(ValidationError);
    });
  });

  describe('duration between 15 minutes and 4 hours', () => {
    it('rejects 14 minutes', () => {
      expect(window(monday('09:00'), monday('09:14'))).toThrow(
        'at least 15 minutes',
      );
    });

    it('accepts exactly 15 minutes', () => {
      expect(window(monday('09:00'), monday('09:15'))).not.toThrow();
    });

    it('accepts exactly 4 hours', () => {
      expect(window(monday('09:00'), monday('13:00'))).not.toThrow();
    });

    it('rejects 4 hours and 1 minute', () => {
      expect(window(monday('09:00'), monday('13:01'))).toThrow(
        'must not exceed 240 minutes',
      );
    });
  });

  describe('working days', () => {
    it('rejects Saturday', () => {
      expect(window(ist(SATURDAY, '09:00'), ist(SATURDAY, '10:00'))).toThrow(
        'Monday to Friday',
      );
    });

    it('rejects Sunday', () => {
      expect(window(ist(SUNDAY, '09:00'), ist(SUNDAY, '10:00'))).toThrow(
        'Monday to Friday',
      );
    });

    it('accepts Friday', () => {
      expect(
        window(ist('2026-08-21', '09:00'), ist('2026-08-21', '10:00')),
      ).not.toThrow();
    });
  });

  describe('business hours 08:00-20:00', () => {
    it('rejects a start before 08:00', () => {
      expect(window(monday('07:45'), monday('08:30'))).toThrow(
        'at or after 08:00',
      );
    });

    it('accepts a start at exactly 08:00', () => {
      expect(window(monday('08:00'), monday('09:00'))).not.toThrow();
    });

    it('accepts an end at exactly 20:00', () => {
      expect(window(monday('19:00'), monday('20:00'))).not.toThrow();
    });

    it('rejects an end after 20:00', () => {
      expect(window(monday('19:30'), monday('20:15'))).toThrow(
        'at or before 20:00',
      );
    });
  });

  describe('single local day', () => {
    it('rejects a booking that crosses midnight', () => {
      expect(window(monday('23:00'), ist('2026-08-18', '01:00'))).toThrow(
        'same day',
      );
    });
  });

  describe('rules are evaluated in the room timezone', () => {
    const start = new Date('2026-08-17T00:00:00Z');
    const end = new Date('2026-08-17T01:00:00Z');

    it('rejects the instant for an IST room (05:30 local)', () => {
      expect(window(start, end, IST)).toThrow('at or after 08:00');
    });

    it('accepts the same instant for a Tokyo room (09:00 local)', () => {
      expect(window(start, end, TOKYO)).not.toThrow();
    });
  });
});

describe('parseInstant', () => {
  it('honours an explicit UTC offset', () => {
    expect(parseInstant('2026-08-17T09:00:00+05:30', 'startTime', IST)).toEqual(
      new Date('2026-08-17T03:30:00Z'),
    );
  });

  it('honours an explicit Z suffix regardless of the room zone', () => {
    expect(parseInstant('2026-08-17T09:00:00Z', 'startTime', IST)).toEqual(
      new Date('2026-08-17T09:00:00Z'),
    );
  });

  it('resolves a timestamp with no offset in the room timezone', () => {
    expect(parseInstant('2026-08-17T09:00:00', 'startTime', IST)).toEqual(
      new Date('2026-08-17T03:30:00Z'),
    );
  });

  it('resolves the same bare timestamp differently per timezone', () => {
    expect(parseInstant('2026-08-17T09:00:00', 'startTime', TOKYO)).toEqual(
      new Date('2026-08-17T00:00:00Z'),
    );
  });

  it('rejects an unparseable value', () => {
    expect(() => parseInstant('not a date', 'startTime', IST)).toThrow(
      ValidationError,
    );
  });

  it('names the offending field in the message', () => {
    expect(() => parseInstant('nope', 'endTime', IST)).toThrow(
      'endTime must be a valid ISO-8601 date-time',
    );
  });
});

describe('assertCancellable', () => {
  const start = new Date('2026-08-17T09:00:00Z');
  const minutesBefore = (minutes: number) =>
    new Date(start.getTime() - minutes * 60_000);

  it('allows cancelling well in advance', () => {
    expect(() => assertCancellable(start, minutesBefore(180))).not.toThrow();
  });

  it('allows cancelling at exactly 60 minutes before', () => {
    expect(() => assertCancellable(start, minutesBefore(60))).not.toThrow();
  });

  it('rejects cancelling 59 minutes before', () => {
    expect(() => assertCancellable(start, minutesBefore(59))).toThrow(
      'up to 60 minutes before it starts',
    );
  });

  it('rejects cancelling after the booking has started', () => {
    expect(() => assertCancellable(start, minutesBefore(-30))).toThrow(
      ValidationError,
    );
  });
});

describe('rangesOverlap', () => {
  const existing = [monday('09:00'), monday('10:00')] as const;

  const overlapsExisting = (start: string, end: string) =>
    rangesOverlap(monday(start), monday(end), existing[0], existing[1]);

  describe('ranges that conflict', () => {
    it('detects an identical range', () => {
      expect(overlapsExisting('09:00', '10:00')).toBe(true);
    });

    it('detects a range starting inside the existing one', () => {
      expect(overlapsExisting('09:30', '10:30')).toBe(true);
    });

    it('detects a range ending inside the existing one', () => {
      expect(overlapsExisting('08:30', '09:30')).toBe(true);
    });

    it('detects a range that fully contains the existing one', () => {
      expect(overlapsExisting('08:00', '11:00')).toBe(true);
    });

    it('detects a range fully contained by the existing one', () => {
      expect(overlapsExisting('09:15', '09:45')).toBe(true);
    });
  });

  describe('ranges that must be allowed', () => {
    it('allows a range starting exactly when the existing one ends', () => {
      expect(overlapsExisting('10:00', '11:00')).toBe(false);
    });

    it('allows a range ending exactly when the existing one starts', () => {
      expect(overlapsExisting('08:00', '09:00')).toBe(false);
    });

    it('allows a range entirely before the existing one', () => {
      expect(overlapsExisting('08:00', '08:30')).toBe(false);
    });

    it('allows a range entirely after the existing one', () => {
      expect(overlapsExisting('11:00', '12:00')).toBe(false);
    });
  });

  it('is symmetric — argument order does not change the answer', () => {
    const [aStart, aEnd] = [monday('09:30'), monday('10:30')];

    expect(rangesOverlap(aStart, aEnd, existing[0], existing[1])).toBe(
      rangesOverlap(existing[0], existing[1], aStart, aEnd),
    );
  });
});
