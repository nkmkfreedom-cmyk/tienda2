import { DateTime } from 'luxon';

/**
 * Zona IANA para calendarios de tienda (día mes, cortes reporte, fines de semana en promos).
 * Colombia sin DST conviene usar America/Bogota.
 */
export function appTimeZone(): string {
  return process.env.APP_TIMEZONE?.trim() || 'America/Bogota';
}

/**
 * Rango UTC [start, end) que corresponde a un día calendario en {@link appTimeZone}.
 * @param isoCalendarDay fecha YYYY-MM-DD en esa zona (opcional → hoy allí).
 */
export function localCalendarDayBoundsUtc(isoCalendarDay?: string): {
  start: Date;
  end: Date;
  calendarDate: string;
} {
  const tz = appTimeZone();
  let zoned: DateTime;

  const raw = isoCalendarDay?.trim();
  if (raw?.length) {
    zoned = DateTime.fromISO(raw, { zone: tz });
  } else {
    zoned = DateTime.now().setZone(tz);
  }

  if (!zoned.isValid) {
    throw new Error('INVALID_CALENDAR_DAY');
  }

  const startDay = zoned.startOf('day');
  const endDay = startDay.plus({ days: 1 }).startOf('day');

  return {
    start: startDay.toUTC().toJSDate(),
    end: endDay.toUTC().toJSDate(),
    calendarDate: startDay.toISODate()!,
  };
}

/** Rango UTC [start, end) del mes calendario YYYY-MM en {@link appTimeZone}. */
export function localMonthBoundsUtcFromYm(ym: string): { start: Date; end: Date } {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) throw new Error('INVALID_YM');
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (!(mo >= 1 && mo <= 12)) throw new Error('INVALID_YM');

  const tz = appTimeZone();
  const base = DateTime.fromObject({ year: y, month: mo, day: 1 }, { zone: tz });
  if (!base.isValid) throw new Error('INVALID_YM');

  return {
    start: base.startOf('day').toUTC().toJSDate(),
    end: base.plus({ months: 1 }).startOf('day').toUTC().toJSDate(),
  };
}

/** Marca temporal como ISO incluyendo offset de la zona de la tienda (CSV, tickets server-side). */
export function formatInstantInAppZone(d: Date): string {
  const s = DateTime.fromJSDate(d, { zone: 'utc' })
    .setZone(appTimeZone())
    .toISO({ suppressMilliseconds: true, includeOffset: true });
  return s ?? d.toISOString();
}
