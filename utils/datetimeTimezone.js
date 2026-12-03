const FALLBACK_TIMEZONES = [
  'Asia/Jerusalem',
  'UTC',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Warsaw',
  'America/New_York',
  'America/Los_Angeles',
];

export const getDeviceTimezone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FALLBACK_TIMEZONES[0];
  } catch (_error) {
    return FALLBACK_TIMEZONES[0];
  }
};

export const getTimezoneOptions = () => {
  const current = getDeviceTimezone();
  const timezones = Intl.supportedValuesOf?.("timeZone") ?? [...FALLBACK_TIMEZONES];
  return Array.from(new Set([current, ...timezones]));
};

export const getTimezoneCityLabel = (timezone) => {
  if (!timezone) return '';
  const city = timezone.split('/').pop()?.replace(/_/g, ' ') || timezone;
  return `${city} time`;
};

export const formatTimezoneLabel = (timezone) => (
  timezone ? `${timezone}` : ''
);

export const toLocalDateTimeString = (date) => {
  if (!date) return null;
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return null;
  const pad = (value) => String(value).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

// A "wall date" is a Date whose UTC fields hold the clock time of some zone, so
// calendar math isn't affected by the device's zone or its DST gaps.
export const toWallDate = (instant, timeZone) => {
  const date = new Date(instant);
  try {
    const formatted = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(date);
    const [month, day, year, hour, minute, second] = formatted.match(/\d+/g).map(Number);
    // Some engines print midnight as "24".
    return new Date(Date.UTC(year, month - 1, day, hour % 24, minute, second));
  } catch (_error) {
    // Unknown zone: fall back to the device's.
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  }
};

export const parseLocalDateTime = (localDateTime) => {
  const match = String(localDateTime || '').match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second = 0] = match.map((part) => part && Number(part));
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
};

// Turns a clock time in `timeZone` into what the API takes: the moment
// (`value`, ISO with "Z") and the same moment as that zone's local string.
export const wallDateToZonedValue = (wallDate, timeZone) => {
  const wall = wallDate.getTime();
  const offsetAt = (time) => toWallDate(time, timeZone).getTime() - Math.floor(time / 1000) * 1000;
  // The second pass covers a DST change between the guess and the answer.
  const instant = new Date(wall - offsetAt(wall - offsetAt(wall)));
  return {
    value: instant.toISOString(),
    // Re-read from the moment: a time skipped by DST doesn't exist as chosen.
    localDateTime: toWallDate(instant, timeZone).toISOString().slice(0, 19),
  };
};

// Keeps the clock time a field shows and reads it in another zone.
export const moveToTimezone = (value, localValue, fromZone, toZone) => {
  const wall = parseLocalDateTime(localValue) ?? (value ? toWallDate(value, fromZone) : null);
  return wall ? wallDateToZonedValue(wall, toZone) : null;
};

export const formatDisplayDateTime = (date, includeTime = true) => {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (v) => String(v).padStart(2, '0');
  const dateStr = `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
  if (!includeTime) return dateStr;
  return `${dateStr}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const formatLocalDateTime = (localDateTime, _locale, includeTime = true) => {
  if (!localDateTime) return '';
  const match = String(localDateTime).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!match) return localDateTime;
  const [, year, month, day, hour, minute] = match;
  if (!includeTime) return `${day}.${month}.${year}`;
  return `${day}.${month}.${year}, ${hour}:${minute}`;
};
