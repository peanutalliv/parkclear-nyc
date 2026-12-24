/**
 * Official NYC DOT 2026 & 2027 Alternate Side Parking (ASP) Suspension Calendar.
 * Source: https://www.nyc.gov/html/dot/html/motorist/alternate-side-parking.shtml
 *
 * major: true  -> Major Legal Holiday (*): ASP, meters, AND non-7-day No Stopping/
 *                 No Standing/No Parking rules are suspended.
 * major: false -> Street cleaning (ASP) suspended only. Meters & other rules stay active.
 */
(function (global) {
  'use strict';

  const HOLIDAYS = {
    // 2026
    '2026-01-01': { name: "New Year's Day", major: true },
    '2026-01-06': { name: "Three Kings' Day", major: false },
    '2026-01-19': { name: "Martin Luther King, Jr. Day", major: false },
    '2026-02-12': { name: "Lincoln's Birthday", major: false },
    '2026-02-16': { name: "Presidents' Day & Lunar New Year's Eve", major: false },
    '2026-02-17': { name: "Lunar New Year", major: false },
    '2026-02-18': { name: "Ash Wednesday & Losar", major: false },
    '2026-03-03': { name: "Purim", major: false },
    '2026-03-20': { name: "Eid al-Fitr", major: false },
    '2026-03-21': { name: "Eid al-Fitr", major: false },
    '2026-04-02': { name: "Holy Thursday & Passover", major: false },
    '2026-04-03': { name: "Good Friday & Passover", major: false },
    '2026-04-08': { name: "Passover (7th Day)", major: false },
    '2026-04-09': { name: "Passover (8th Day) & Holy Thursday (Orth.)", major: false },
    '2026-04-10': { name: "Good Friday (Orthodox)", major: false },
    '2026-05-14': { name: "Solemnity of the Ascension", major: false },
    '2026-05-22': { name: "Shavuoth (1st Day)", major: false },
    '2026-05-23': { name: "Shavuoth (2nd Day)", major: false },
    '2026-05-25': { name: "Memorial Day", major: true },
    '2026-05-27': { name: "Eid al-Adha", major: false },
    '2026-05-28': { name: "Eid al-Adha", major: false },
    '2026-06-19': { name: "Juneteenth", major: false },
    '2026-07-03': { name: "Independence Day (Observed)", major: true },
    '2026-07-04': { name: "Independence Day", major: true },
    '2026-07-23': { name: "Tisha B'Av", major: false },
    '2026-08-15': { name: "Feast of the Assumption", major: false },
    '2026-09-07': { name: "Labor Day", major: true },
    '2026-09-12': { name: "Rosh Hashanah", major: false },
    '2026-09-13': { name: "Rosh Hashanah", major: false },
    '2026-09-21': { name: "Yom Kippur", major: false },
    '2026-09-26': { name: "Succoth (1st Day)", major: false },
    '2026-09-27': { name: "Succoth (2nd Day)", major: false },
    '2026-10-03': { name: "Shemini Atzereth", major: false },
    '2026-10-04': { name: "Simchas Torah", major: false },
    '2026-10-12': { name: "Columbus Day", major: false },
    '2026-11-01': { name: "All Saints' Day", major: false },
    '2026-11-03': { name: "Election Day", major: false },
    '2026-11-08': { name: "Diwali", major: false },
    '2026-11-11': { name: "Veterans Day", major: false },
    '2026-11-26': { name: "Thanksgiving Day", major: true },
    '2026-12-08': { name: "Immaculate Conception", major: false },
    '2026-12-25': { name: "Christmas Day", major: true },

    // 2027
    '2027-01-01': { name: "New Year's Day", major: true },
    '2027-01-06': { name: "Three Kings' Day", major: false },
    '2027-01-18': { name: "Martin Luther King, Jr. Day", major: false },
    '2027-02-05': { name: "Lunar New Year's Eve", major: false },
    '2027-02-06': { name: "Lunar New Year", major: false },
    '2027-02-07': { name: "Losar (Tibetan New Year)", major: false },
    '2027-02-10': { name: "Ash Wednesday", major: false },
    '2027-02-12': { name: "Lincoln's Birthday", major: false },
    '2027-02-15': { name: "Presidents' Day", major: false },
    '2027-03-09': { name: "Eid al-Fitr", major: false },
    '2027-03-10': { name: "Eid al-Fitr", major: false },
    '2027-03-23': { name: "Purim", major: false },
    '2027-03-25': { name: "Holy Thursday", major: false },
    '2027-03-26': { name: "Good Friday", major: false },
    '2027-03-28': { name: "Easter", major: false },
    '2027-04-22': { name: "Passover", major: false },
    '2027-04-23': { name: "Passover", major: false },
    '2027-04-28': { name: "Passover (7th Day)", major: false },
    '2027-04-29': { name: "Passover (8th Day) & Holy Thursday (Orth.)", major: false },
    '2027-04-30': { name: "Good Friday (Orthodox)", major: false },
    '2027-05-06': { name: "Solemnity of the Ascension", major: false },
    '2027-05-16': { name: "Eid al-Adha", major: false },
    '2027-05-17': { name: "Eid al-Adha", major: false },
    '2027-05-31': { name: "Memorial Day", major: true },
    '2027-06-11': { name: "Shavuoth (1st Day)", major: false },
    '2027-06-12': { name: "Shavuoth (2nd Day)", major: false },
    '2027-06-18': { name: "Juneteenth Observed", major: false },
    '2027-06-19': { name: "Juneteenth", major: false },
    '2027-07-04': { name: "Independence Day", major: true },
    '2027-07-05': { name: "Independence Day Observed", major: true },
    '2027-08-12': { name: "Tisha B'Av", major: false },
    '2027-08-15': { name: "Feast of the Assumption", major: false },
    '2027-09-06': { name: "Labor Day", major: true },
    '2027-10-02': { name: "Rosh Hashanah (1st Day)", major: false },
    '2027-10-03': { name: "Rosh Hashanah (2nd Day)", major: false },
    '2027-10-11': { name: "Columbus Day & Yom Kippur", major: false },
    '2027-10-16': { name: "Succoth (1st Day)", major: false },
    '2027-10-17': { name: "Succoth (2nd Day)", major: false },
    '2027-10-23': { name: "Shemini Atzereth", major: false },
    '2027-10-24': { name: "Simchas Torah", major: false },
    '2027-10-28': { name: "Diwali", major: false },
    '2027-11-01': { name: "All Saints' Day", major: false },
    '2027-11-02': { name: "Election Day", major: false },
    '2027-11-11': { name: "Veterans Day", major: false },
    '2027-11-25': { name: "Thanksgiving Day", major: true },
    '2027-12-08': { name: "Immaculate Conception", major: false },
    '2027-12-24': { name: "Christmas Day Observed", major: true },
    '2027-12-25': { name: "Christmas Day", major: true },
    '2027-12-31': { name: "New Year's Day Observed", major: true },
  };

  const SORTED_DATES = Object.keys(HOLIDAYS).sort();

  function dateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getHolidayInfo(date) {
    return HOLIDAYS[dateKey(date)] || null;
  }

  function getAspStatus(date, emergencySuspended) {
    if (emergencySuspended) {
      return {
        suspended: true,
        major: false,
        reason: 'Emergency / Snow Suspension',
        detail: 'Street cleaning suspended. Meters & other signs still apply.',
      };
    }
    const h = getHolidayInfo(date);
    if (h) {
      return {
        suspended: true,
        major: h.major,
        reason: h.name,
        detail: h.major
          ? 'Major Legal Holiday: ASP, meters & non-7-day signs suspended.'
          : 'Street cleaning suspended today. Meters & other rules stay active.',
      };
    }
    if (date.getDay() === 0) {
      return {
        suspended: true,
        major: false,
        reason: 'Sunday',
        detail: 'No street cleaning & most meters are free on Sundays.',
      };
    }
    const next = getNextSuspension(date);
    return {
      suspended: false,
      major: false,
      reason: null,
      detail: next
        ? `Next holiday suspension: ${next.label} (${next.name}${next.major ? '*' : ''}).`
        : 'Normal street cleaning rules apply.',
      next,
    };
  }

  function getNextSuspension(date) {
    const todayKey = dateKey(date);
    for (const k of SORTED_DATES) {
      if (k > todayKey) {
        const [y, m, d] = k.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const label = dt.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        });
        return { dateKey: k, label, ...HOLIDAYS[k] };
      }
    }
    return null;
  }

  function getNowInNYC() {
    // Convert current instant into a Date whose local getters reflect America/New_York wall clock
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const hr = Number(map.hour) === 24 ? 0 : Number(map.hour);
    return new Date(Number(map.year), Number(map.month) - 1, Number(map.day), hr, Number(map.minute));
  }

  global.ParkCalendar = {
    HOLIDAYS,
    dateKey,
    getHolidayInfo,
    getAspStatus,
    getNextSuspension,
    getNowInNYC,
  };
})(window);
