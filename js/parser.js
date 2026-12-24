/**
 * NYC DOT Parking Regulation Sign Parser & Real-Time Evaluator.
 * Converts cryptic DOT sign text (e.g. "2 HMP 9AM-7PM EXCEPT SUNDAY",
 * "NO PARKING (SANITATION BROOM SYMBOL) TUESDAY FRIDAY 9:30AM-11AM")
 * into structured rules, plain-English explanations, status verdicts,
 * and "safe until" predictions.
 */
(function (global) {
  'use strict';

  const DAY_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
  const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  const DAY_MAP = {
    SUN: 0, SUNDAY: 0, SUNDAYS: 0,
    MON: 1, MONDAY: 1, MONDAYS: 1,
    TUE: 2, TUES: 2, TUESDAY: 2, TUESDAYS: 2,
    WED: 3, WEDS: 3, WEDNESDAY: 3, WEDNESDAYS: 3,
    THU: 4, THUR: 4, THURS: 4, THURSDAY: 4, THURSDAYS: 4,
    FRI: 5, FRIDAY: 5, FRIDAYS: 5,
    SAT: 6, SATURDAY: 6, SATURDAYS: 6,
  };
  const MONTH_MAP = {
    JAN: 1, JANUARY: 1, FEB: 2, FEBRUARY: 2, MAR: 3, MARCH: 3,
    APR: 4, APRIL: 4, MAY: 5, JUN: 6, JUNE: 6, JUL: 7, JULY: 7,
    AUG: 8, AUGUST: 8, SEP: 9, SEPT: 9, SEPTEMBER: 9, OCT: 10, OCTOBER: 10,
    NOV: 11, NOVEMBER: 11, DEC: 12, DECEMBER: 12,
  };

  const parsedCache = new Map();

  function cleanText(raw) {
    if (!raw) return '';
    return raw
      .replace(/\(SUPERSEDES[\s\S]*$/i, '')
      .replace(/\(SUPERSEDED[\s\S]*$/i, '')
      .replace(/<[-]+>/g, '')
      .replace(/[-]+>/g, '')
      .replace(/<[-]+/g, '')
      .replace(/\(SYMBOLS?\)/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseTimeToken(tok) {
    if (!tok) return null;
    const t = tok.toUpperCase().replace(/\./g, '').replace(/\s+/g, '');
    if (t === 'MIDNIGHT' || t === 'MIDNITE' || t === '12MID' || t === '12MIDNIGHT') return 0;
    if (t === 'NOON' || t === '12NOON') return 720;
    const m = t.match(/^(\d{1,2})(?::(\d{2}))?(AM|PM)?$/);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = m[2] ? parseInt(m[2], 10) : 0;
    const ap = m[3];
    if (h > 24 || min > 59) return null;
    if (ap === 'AM') {
      if (h === 12) h = 0;
    } else if (ap === 'PM') {
      if (h < 12) h += 12;
    } else {
      return null;
    }
    return h * 60 + min;
  }

  function extractTimeRanges(text) {
    const ranges = [];
    const rx = /\b(MIDNIGHT|MIDNITE|NOON|\d{1,2}(?::\d{2})?\s*(?:AM|PM))\s*(?:-|TO|–|—)\s*(MIDNIGHT|MIDNITE|NOON|\d{1,2}(?::\d{2})?\s*(?:AM|PM))\b/gi;
    let m;
    while ((m = rx.exec(text)) !== null) {
      const start = parseTimeToken(m[1]);
      let end = parseTimeToken(m[2]);
      if (start === null || end === null) continue;
      if (end === 0 && start > 0) end = 1440; // e.g., 6PM-MIDNIGHT -> 1080..1440
      if (end === 0 && start === 0) {
        ranges.push([0, 1440]);
      } else if (end <= start) {
        // Overnight range (e.g., 6PM-6AM or 10PM-7AM)
        ranges.push([start, end + 1440]);
      } else {
        ranges.push([start, end]);
      }
    }
    return ranges;
  }

  function extractDays(upper) {
    // Check explicit "ALL DAYS" / "ANYTIME" / "7 DAYS"
    if (/\b(ANYTIME|ALL DAYS|7 DAYS|SEVEN DAYS|DAILY)\b/.test(upper)) {
      return { days: [0, 1, 2, 3, 4, 5, 6], sevenDays: true, explicit: true };
    }
    if (/\bEXCEPT\s+SUN(DAY)?\b/.test(upper)) {
      return { days: [1, 2, 3, 4, 5, 6], sevenDays: false, explicit: true };
    }
    if (/\bEXCEPT\s+SAT(URDAY)?\s*(?:&|AND)?\s*SUN(DAY)?\b/.test(upper)) {
      return { days: [1, 2, 3, 4, 5], sevenDays: false, explicit: true };
    }
    if (/\bSCHOOL\s*DAYS\b/.test(upper)) {
      return { days: [1, 2, 3, 4, 5], sevenDays: false, explicit: true, schoolDays: true };
    }

    const found = new Set();

    // Ranges like MONDAY-FRIDAY, MON THRU FRI, TUES-SAT
    const rangeRx = /\b(SUN(?:DAY)?|MON(?:DAY)?|TUE(?:S|SDAY)?|WED(?:S|NESDAY)?|THU(?:R|RS|RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?)\s*(?:-|–|—|THRU|THROUGH|TO)\s*(SUN(?:DAY)?|MON(?:DAY)?|TUE(?:S|SDAY)?|WED(?:S|NESDAY)?|THU(?:R|RS|RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?)\b/g;
    let remaining = upper;
    let m;
    while ((m = rangeRx.exec(upper)) !== null) {
      const a = DAY_MAP[m[1]];
      const b = DAY_MAP[m[2]];
      if (a !== undefined && b !== undefined) {
        let d = a;
        for (let i = 0; i < 7; i++) {
          found.add(d);
          if (d === b) break;
          d = (d + 1) % 7;
        }
        remaining = remaining.replace(m[0], ' ');
      }
    }

    // Individual day mentions
    const singleRx = /\b(SUNDAYS?|MONDAYS?|TUESDAYS?|TUES|WEDNESDAYS?|WEDS|THURSDAYS?|THURS|THUR|FRIDAYS?|SATURDAYS?|SUN|MON|TUE|WED|THU|FRI|SAT)\b/g;
    while ((m = singleRx.exec(remaining)) !== null) {
      const d = DAY_MAP[m[1]];
      if (d !== undefined) found.add(d);
    }

    if (found.size > 0) {
      const days = Array.from(found).sort((a, b) => a - b);
      return { days, sevenDays: days.length === 7, explicit: true };
    }

    return { days: [0, 1, 2, 3, 4, 5, 6], sevenDays: true, explicit: false };
  }

  function extractSeason(upper) {
    const rx = /\b(JAN|JANUARY|FEB|FEBRUARY|MAR|MARCH|APR|APRIL|MAY|JUN|JUNE|JUL|JULY|AUG|AUGUST|SEP|SEPT|SEPTEMBER|OCT|OCTOBER|NOV|NOVEMBER|DEC|DECEMBER)\s+(\d{1,2})\s*(?:-|–|—|TO|THRU)\s*(JAN|JANUARY|FEB|FEBRUARY|MAR|MARCH|APR|APRIL|MAY|JUN|JUNE|JUL|JULY|AUG|AUGUST|SEP|SEPT|SEPTEMBER|OCT|OCTOBER|NOV|NOVEMBER|DEC|DECEMBER)\s+(\d{1,2})\b/;
    const m = upper.match(rx);
    if (!m) return null;
    return {
      startMonth: MONTH_MAP[m[1]],
      startDay: parseInt(m[2], 10),
      endMonth: MONTH_MAP[m[3]],
      endDay: parseInt(m[4], 10),
      label: `${m[1].slice(0, 3)} ${m[2]}–${m[3].slice(0, 3)} ${m[4]}`,
    };
  }

  function fmtMin(min) {
    const m = ((min % 1440) + 1440) % 1440;
    if (m === 0) return '12 AM';
    if (m === 720) return '12 PM';
    const h = Math.floor(m / 60);
    const mm = m % 60;
    const ap = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return mm === 0 ? `${h12} ${ap}` : `${h12}:${String(mm).padStart(2, '0')} ${ap}`;
  }

  function fmtDaysShort(days) {
    if (!days || days.length === 7) return 'Every day';
    const s = [...days].sort((a, b) => a - b);
    const key = s.join(',');
    if (key === '1,2,3,4,5') return 'Mon–Fri';
    if (key === '1,2,3,4,5,6') return 'Mon–Sat';
    if (key === '0,6') return 'Sat & Sun';
    if (key === '1,4') return 'Mon & Thu';
    if (key === '2,5') return 'Tue & Fri';
    if (key === '3,6') return 'Wed & Sat';
    return s.map((d) => DAY_SHORT[d]).join(', ');
  }

  function fmtRanges(ranges) {
    if (!ranges || ranges.length === 0) return 'All day';
    return ranges.map(([a, b]) => (a === 0 && b === 1440 ? '24 hours' : `${fmtMin(a)}–${fmtMin(b)}`)).join(' & ');
  }

  function parseSign(rawDesc) {
    if (parsedCache.has(rawDesc)) return parsedCache.get(rawDesc);

    const cleaned = cleanText(rawDesc);
    const upper = cleaned.toUpperCase();
    const result = {
      raw: rawDesc,
      clean: cleaned,
      kind: 'info', // 'asp', 'no_stopping', 'no_standing', 'no_parking', 'meter', 'commercial', 'loading', 'bus', 'school', 'authorized', 'angle', 'meter_exempt', 'info'
      category: 'info', // 'free', 'meter', 'banned', 'info', 'modifier'
      title: 'Parking info',
      shortLabel: 'Info',
      days: [0, 1, 2, 3, 4, 5, 6],
      ranges: [],
      sevenDays: true,
      anytime: false,
      commercialOnly: false,
      schoolDays: false,
      season: null,
      maxHours: null,
      holidaysIncluded: false,
      signStyle: 'white', // 'asp', 'red', 'green', 'blue', 'white'
      signHeader: 'INFO',
      overnight: /MOON\s*&?\s*STARS/i.test(upper),
      ignored: false,
    };

    // Modifier sign: meters suspended during street cleaning
    if (/METERS\s+ARE\s+NOT\s+IN\s+EFFECT/i.test(upper)) {
      result.kind = 'meter_exempt';
      result.category = 'modifier';
      result.title = 'Meters off during street cleaning';
      result.shortLabel = 'Meter exempt w/ ASP';
      result.ignored = false;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // Informational / non-restrictive signs (back-in angle parking, snow emergency, etc.)
    if (/BACK\s*-?\s*IN\s*(ANGLE|90|60|45|DEG)|HEAD\s*-?\s*IN\s*ONLY|PARALLEL\s*PARKING\s*ONLY|PARKING\s*AREA|PUBLIC\s*PARKING/i.test(upper)) {
      result.kind = 'angle';
      result.category = 'free';
      result.title = /BACK/i.test(upper) ? 'Back-in parking allowed' : 'Parking allowed';
      result.shortLabel = /BACK/i.test(upper) ? 'Back-in parking' : 'Parking area';
      result.signStyle = 'green';
      result.signHeader = 'PARKING';
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/EMERGENCY\s+SNOW|SNOW\s+ROUTE|NO\s+PARKING\s+WHEN\s+SNOW/i.test(upper)) {
      result.kind = 'info';
      result.category = 'info';
      result.title = 'Snow emergency route';
      result.shortLabel = 'Snow route';
      result.signStyle = 'red';
      result.signHeader = 'SNOW';
      parsedCache.set(rawDesc, result);
      return result;
    }

    const timeRanges = extractTimeRanges(upper);
    const dayInfo = extractDays(upper);
    const season = extractSeason(upper);
    result.days = dayInfo.days;
    result.ranges = timeRanges;
    result.sevenDays = dayInfo.sevenDays;
    result.schoolDays = !!dayInfo.schoolDays;
    result.season = season;
    result.holidaysIncluded = /&\s*HOLIDAYS|\bHOLIDAYS\b/.test(upper);
    result.commercialOnly = /\bCOMMERCIAL\s+VEHICLES?\s+ONLY\b|\bTRUCK\s+LOADING\b|\bTRUCKS?\s+ONLY\b|\bDELIVERY\s+ONLY\b/.test(upper);

    // 1. Alternate Side Parking (Sanitation Broom Symbol / Street Cleaning)
    if (/BROOM|SANITATION|STREET\s+CLEANING/.test(upper)) {
      result.kind = 'asp';
      result.category = 'banned';
      result.signStyle = 'asp';
      result.signHeader = 'NO PARKING';
      result.title = 'Street cleaning (ASP)';
      result.shortLabel = `ASP ${fmtDaysShort(result.days)}`;
      // Special check: "7:30AM-8AM EXCEPT SUNDAY" has no explicit weekdays but excludes Sunday
      result.sevenDays = false;
      result.anytime = false;
      if (result.ranges.length === 0) {
        // Rare fallback if broom sign has no parseable time
        result.ranges = [[480, 570]];
      }
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 2. Bus Stop
    if (/BUS\s+STOP|NO\s+STANDING.*BUS|HANDICAP\s+BUS|LAYOVER\s+AREA|MTA\s+BUS/.test(upper)) {
      result.kind = 'bus';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'BUS STOP';
      result.title = 'Bus stop (No Standing)';
      result.shortLabel = 'Bus stop';
      result.days = [0, 1, 2, 3, 4, 5, 6];
      result.ranges = [];
      result.sevenDays = true;
      result.anytime = true;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 3. No Stopping
    if (/NO\s+STOPPING/.test(upper)) {
      result.kind = 'no_stopping';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'NO STOPPING';
      result.anytime = /ANYTIME/.test(upper) || (timeRanges.length === 0 && !dayInfo.explicit);
      if (result.anytime) {
        result.sevenDays = true;
        result.title = 'No stopping anytime';
        result.shortLabel = 'No Stopping';
      } else {
        result.title = `No stopping (${fmtDaysShort(result.days)})`;
        result.shortLabel = 'No Stopping';
      }
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 4. Fire Zone / Taxi / Carshare / Hotel Loading / Embassy / Diplomatic
    if (/CARSHARE\s+PARKING/.test(upper)) {
      result.kind = 'authorized';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'CARSHARE';
      result.title = 'Carshare vehicles only';
      result.shortLabel = 'Carshare only';
      result.anytime = true;
      result.sevenDays = true;
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/FIRE\s+ZONE|FIRE\s+LANE/.test(upper)) {
      result.kind = 'no_standing';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'FIRE ZONE';
      result.title = 'Fire zone (No Standing)';
      result.shortLabel = 'Fire zone';
      result.anytime = true;
      result.sevenDays = true;
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/TAXI\s+STAND|TAXI\s*\/\s*FHV|TAXI\s+RELIEF|FOR[\s-]+HIRE\s+VEHICLES/.test(upper)) {
      result.kind = 'authorized';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'TAXI ONLY';
      result.title = 'Taxi / FHV stand only';
      result.shortLabel = 'Taxi stand';
      result.anytime = timeRanges.length === 0 && !dayInfo.explicit;
      result.sevenDays = result.anytime || dayInfo.sevenDays;
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/HOTEL\s+LOADING/.test(upper)) {
      result.kind = 'loading';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'HOTEL ZONE';
      result.title = 'Hotel loading zone';
      result.shortLabel = 'Hotel loading';
      result.anytime = timeRanges.length === 0 && !dayInfo.explicit;
      result.sevenDays = result.anytime || dayInfo.sevenDays;
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/FARMERS\s+MARKET/.test(upper)) {
      result.kind = 'loading';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'MARKET';
      result.title = result.season
        ? `Farmers market (${result.season.label})`
        : 'Farmers market only';
      result.shortLabel = 'Farmers mkt';
      result.anytime = timeRanges.length === 0 && !dayInfo.explicit;
      result.sevenDays = false;
      parsedCache.set(rawDesc, result);
      return result;
    }

    if (/MOTORCYCLE\s+PARKING\s+ONLY/.test(upper)) {
      result.kind = 'authorized';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'MOTO ONLY';
      result.title = 'Motorcycle parking only';
      result.shortLabel = 'Moto only';
      result.anytime = timeRanges.length === 0 && !dayInfo.explicit;
      result.sevenDays = result.anytime || dayInfo.sevenDays;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 5. Metered Parking / Hour Limit (e.g., "2 HMP 9AM-7PM EXCEPT SUNDAY", "1 HOUR PARKING")
    const hmpMatch = upper.match(/\b(\d+(?:\.\d+)?)\s*(?:HMP|HR|HRS|HOUR|HOURS)\s*(?:METERED\s*)?(?:PARKING)?\b|\b(\d+)\s*MIN(?:UTE)?\s*(?:METERED\s*)?PARKING\b/);
    if (hmpMatch && !/NO\s+PARKING|NO\s+STANDING/.test(upper)) {
      const isMin = !!hmpMatch[2];
      const val = isMin ? parseFloat(hmpMatch[2]) / 60 : parseFloat(hmpMatch[1]);
      result.maxHours = val;
      result.kind = result.commercialOnly ? 'commercial' : 'meter';
      result.category = result.commercialOnly ? 'banned' : 'meter';
      result.signStyle = result.commercialOnly ? 'red' : 'green';
      const durLabel = isMin ? `${hmpMatch[2]} min` : `${hmpMatch[1]} hr`;
      result.signHeader = result.commercialOnly ? 'COMMERCIAL' : `${durLabel.toUpperCase()} METER`;
      result.title = result.commercialOnly
        ? `Commercial vehicles only (${durLabel} meter)`
        : `${durLabel} metered parking`;
      result.shortLabel = result.commercialOnly ? `Comm. ${durLabel}` : `${durLabel} meter`;
      result.anytime = false;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 6. Truck / Neighborhood Loading Zone (NLZ)
    if (/\bNLZ\b|LOADING\s+ONLY|LOADING\s+ZONE|TRUCK\s+LOADING|COMMERCIAL\s+VEHICLES?\s+ONLY|AMBULETTE|FOOD\s+TRUCK|VENDOR/.test(upper)) {
      result.kind = 'loading';
      result.category = 'banned';
      result.commercialOnly = /TRUCK|COMMERCIAL|NLZ|LOADING/.test(upper);
      result.signStyle = 'red';
      result.signHeader = 'LOADING';
      result.title = /TRUCK/.test(upper)
        ? 'Truck loading zone'
        : /NLZ/.test(upper)
          ? 'Neighborhood loading zone'
          : 'Loading / Commercial zone';
      result.shortLabel = /TRUCK/.test(upper) ? 'Truck loading' : 'Loading zone';
      result.anytime = timeRanges.length === 0 && !dayInfo.explicit;
      result.sevenDays = result.anytime || dayInfo.sevenDays;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 7. Authorized Vehicles Only (AVO) / Permit / Diplomatic / School / Doctors / Press / Ambulance
    if (/\bAVO\b|AUTHORIZED\s+VEHICLES?|PERMIT\s+ONLY|CONSUL|DIPLOMAT|PRESS\s+VEHICLES?|\bNYP\b\s+LICENSE|DOCTOR\s+LICENSE|AMBULANCE\s+ONLY|NYPD|POLICE\s+DEPARTMENT|FDNY|FIRE\s+DEPT|DEPT\s+OF\s+EDUCATION|HOSPITAL\s+PARKING|DISABILITY|HANDICAP|DISABLED\s+PARKING/.test(upper)) {
      result.kind = result.schoolDays ? 'school' : 'authorized';
      result.category = 'banned';
      result.signStyle = 'red';
      if (/SCHOOL/.test(upper)) {
        result.signHeader = 'SCHOOL ZONE';
        result.title = 'School authorized vehicles only';
        result.shortLabel = 'School zone';
      } else if (/POLICE|NYPD/.test(upper)) {
        result.signHeader = 'NYPD ONLY';
        result.title = 'Authorized NYPD vehicles only';
        result.shortLabel = 'NYPD only';
      } else if (/AMBULANCE/.test(upper)) {
        result.signHeader = 'AMBULANCE';
        result.title = 'Ambulance only';
        result.shortLabel = 'Ambulance';
      } else if (/DOCTOR/.test(upper)) {
        result.signHeader = 'DOCTOR ONLY';
        result.title = 'Doctor plates only';
        result.shortLabel = 'Doctor only';
      } else if (/\bNYP\b|PRESS/.test(upper)) {
        result.signHeader = 'PRESS ONLY';
        result.title = 'Press (NYP) plates only';
        result.shortLabel = 'Press only';
      } else if (/CONSUL|DIPLOMAT/.test(upper)) {
        result.signHeader = 'DIPLOMAT';
        result.title = 'Diplomatic / Consul vehicles only';
        result.shortLabel = 'Diplomat only';
      } else if (/DISAB|HANDICAP/.test(upper)) {
        result.signHeader = 'DISABILITY';
        result.title = 'Accessible permit parking only';
        result.shortLabel = 'Permit only';
      } else {
        result.signHeader = 'AUTH ONLY';
        result.title = 'Authorized vehicles only';
        result.shortLabel = 'Auth. only';
      }
      result.anytime = /ANYTIME/.test(upper) || (timeRanges.length === 0 && !dayInfo.explicit);
      result.sevenDays = result.anytime || dayInfo.sevenDays;
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 8. No Standing
    if (/NO\s+STANDING/.test(upper)) {
      result.kind = result.schoolDays ? 'school' : 'no_standing';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'NO STANDING';
      result.anytime = /ANYTIME/.test(upper) || (timeRanges.length === 0 && !dayInfo.explicit);
      if (result.schoolDays) {
        result.title = 'No standing — school days';
        result.shortLabel = 'School hours';
      } else if (result.anytime) {
        result.sevenDays = true;
        result.title = 'No standing anytime';
        result.shortLabel = 'No Standing';
      } else {
        result.title = `No standing (${fmtDaysShort(result.days)})`;
        result.shortLabel = 'No Standing';
      }
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 9. No Parking (generic / time-limited)
    if (/NO\s+PARKING/.test(upper)) {
      result.kind = 'no_parking';
      result.category = 'banned';
      result.signStyle = 'red';
      result.signHeader = 'NO PARKING';
      result.anytime = /ANYTIME/.test(upper) || (timeRanges.length === 0 && !dayInfo.explicit && !season);
      if (result.anytime) {
        result.sevenDays = true;
        result.title = 'No parking anytime';
        result.shortLabel = 'No Parking';
      } else if (season) {
        result.title = `No parking (${season.label})`;
        result.shortLabel = 'Seasonal rule';
      } else {
        result.title = `No parking (${fmtDaysShort(result.days)})`;
        result.shortLabel = 'No Parking';
      }
      parsedCache.set(rawDesc, result);
      return result;
    }

    // 10. Non-parking regulatory plaques / riders / misc
    if (/BIKE|CITIBIKE|CITI BIKE|CORRAL|ELECTRIC\s+VEHICLE|EV\s+CHARGING|PASSENGER\s+LOADING|DROP[\s-]OFF|PICK[\s-]UP/.test(upper)) {
      if (/EV\s+CHARGING|ELECTRIC\s+VEHICLE/.test(upper)) {
        result.kind = 'meter';
        result.category = 'meter';
        result.title = 'EV charging zone';
        result.shortLabel = 'EV charging';
        result.signStyle = 'green';
        result.signHeader = 'EV ONLY';
      } else if (/BIKE|CORRAL/.test(upper)) {
        result.kind = 'no_parking';
        result.category = 'banned';
        result.anytime = true;
        result.sevenDays = true;
        result.title = 'Bike corral / parking';
        result.shortLabel = 'Bike zone';
        result.signStyle = 'red';
        result.signHeader = 'BIKE ONLY';
      } else {
        result.kind = 'loading';
        result.category = 'banned';
        result.title = 'Passenger drop-off / loading';
        result.shortLabel = 'Drop-off';
        result.signStyle = 'red';
        result.signHeader = 'LOADING';
      }
      parsedCache.set(rawDesc, result);
      return result;
    }

    // Fallback: mark as minor/informational plaque so we don't falsely paint red
    result.ignored = /ARROW|SIGN|RIDER|PANEL|EXCEPT|ZONE|STREET|AVENUE|SPEED|STOP\s+SIGN|YIELD|WAIT|PUSH|BUTTON|TRUCK\s+ROUTE|EXEMPTION|TOWED|BOOTED|IMPOUND|CAMERA|FINE|PENALTY|PLEASE|CAUTION|WARNING|DETOUR|CONSTRUCTION|WORK|IDLING|DELINEATOR|PARKING\s+CARD|NYC-TAXI|NO\s+BUS\s+LAYOVER|MEDICAL\s+FACILITY/.test(upper);
    result.kind = 'info';
    result.category = 'info';
    result.title = cleaned.length > 48 ? cleaned.slice(0, 48) + '…' : cleaned;
    result.shortLabel = 'See sign';
    parsedCache.set(rawDesc, result);
    return result;
  }

  function isInSeason(season, date) {
    if (!season) return true;
    const mmdd = (date.getMonth() + 1) * 100 + date.getDate();
    const start = season.startMonth * 100 + season.startDay;
    const end = season.endMonth * 100 + season.endDay;
    if (start <= end) {
      return mmdd >= start && mmdd <= end;
    }
    return mmdd >= start || mmdd <= end;
  }

  function isMinuteInRanges(minuteOfDay, ranges, activeDaySet, dayOfWeek) {
    if (!ranges || ranges.length === 0) {
      return activeDaySet.has(dayOfWeek);
    }
    for (const [start, end] of ranges) {
      if (activeDaySet.has(dayOfWeek) && minuteOfDay >= start && minuteOfDay < end) {
        return true;
      }
      // Overnight spill from previous day (e.g., 6PM-6AM started yesterday)
      const prevDay = (dayOfWeek + 6) % 7;
      if (end > 1440 && activeDaySet.has(prevDay) && minuteOfDay + 1440 < end) {
        return true;
      }
    }
    return false;
  }

  /**
   * Evaluates a single parsed rule at a specific NYC wall-clock Date.
   * Returns: 'free' | 'meter' | 'banned' | 'info' | 'suspended'
   */
  function evaluateRule(rule, date, opts) {
    if (!rule || rule.category === 'info' || rule.category === 'modifier') return 'info';
    if (rule.category === 'free') return 'free';

    const vehicle = (opts && opts.vehicle) || 'passenger';
    const emergencySuspended = !!(opts && opts.emergencySuspended);
    const holiday = global.ParkCalendar.getHolidayInfo(date);
    const isMajor = !!(holiday && holiday.major);

    // Commercial vehicle checking a commercial-only meter/loading zone
    if (vehicle === 'commercial' && rule.commercialOnly && (rule.kind === 'commercial' || rule.kind === 'loading')) {
      if (rule.kind === 'commercial') {
        // Still metered during those hours
        if (!isInSeason(rule.season, date)) return 'free';
        const daySet = new Set(rule.days);
        const min = date.getHours() * 60 + date.getMinutes();
        if (isMajor) return 'suspended';
        return isMinuteInRanges(min, rule.ranges, daySet, date.getDay()) ? 'meter' : 'free';
      }
      return 'free';
    }

    // Check season
    if (!isInSeason(rule.season, date)) return 'free';

    // Always-active 24/7 restrictions (Bus stops, No Standing Anytime, Hydrants, etc.)
    if (rule.anytime && rule.sevenDays) {
      return rule.category;
    }

    // Holiday & emergency ASP suspensions
    if (rule.kind === 'asp') {
      if (emergencySuspended || holiday || date.getDay() === 0) {
        return 'suspended';
      }
    } else if (isMajor && !rule.sevenDays) {
      // Major Legal Holiday suspends meters and non-7-day No Stopping/Standing/Parking
      return 'suspended';
    }

    // "SAT SUN & HOLIDAYS" seasonal signs
    if (rule.holidaysIncluded && holiday) {
      const min = date.getHours() * 60 + date.getMinutes();
      if (rule.ranges.length === 0 || isMinuteInRanges(min, rule.ranges, new Set([date.getDay()]), date.getDay())) {
        return rule.category;
      }
    }

    const daySet = new Set(rule.days);
    const min = date.getHours() * 60 + date.getMinutes();
    const active = isMinuteInRanges(min, rule.ranges, daySet, date.getDay());
    return active ? rule.category : 'free';
  }

  /**
   * Evaluates all parsed rules on a single curb segment.
   * Properly applies "METERS ARE NOT IN EFFECT ABOVE TIMES" when ASP is active.
   */
  function evaluateRules(rules, date, opts) {
    let hasMeterExempt = false;
    let hasActiveAsp = false;
    let hasActiveBan = false;
    let hasActiveMeter = false;
    let primaryBan = null;
    let primaryMeter = null;
    let suspendedNote = null;
    let anyKnownRule = false;

    const states = rules.map((r) => {
      if (r.kind === 'meter_exempt') hasMeterExempt = true;
      const st = evaluateRule(r, date, opts);
      if (st !== 'info') anyKnownRule = true;
      if (r.kind === 'asp' && st === 'banned') hasActiveAsp = true;
      if (r.kind === 'asp' && st === 'suspended') {
        const asp = global.ParkCalendar.getAspStatus(date, opts && opts.emergencySuspended);
        suspendedNote = asp.reason ? `ASP suspended (${asp.reason})` : 'ASP suspended today';
      }
      if (st === 'banned') {
        hasActiveBan = true;
        if (!primaryBan || r.anytime) primaryBan = r;
      } else if (st === 'meter') {
        hasActiveMeter = true;
        if (!primaryMeter) primaryMeter = r;
      }
      return { rule: r, state: st };
    });

    if (hasActiveAsp && hasMeterExempt) {
      hasActiveMeter = false;
    }

    if (hasActiveBan) {
      return {
        status: 'banned',
        reason: primaryBan.title,
        rule: primaryBan,
        suspendedNote,
        states,
      };
    }

    if (hasActiveMeter) {
      return {
        status: 'meter',
        reason: primaryMeter.title,
        rule: primaryMeter,
        suspendedNote,
        states,
      };
    }

    if (!anyKnownRule) {
      return {
        status: 'info',
        reason: 'Check posted sign',
        rule: rules[0] || null,
        suspendedNote: null,
        states,
      };
    }

    // Build a friendly "free" reason
    const aspRule = rules.find((r) => r.kind === 'asp');
    let freeReason = 'OK to park right now';
    if (suspendedNote && aspRule) {
      freeReason = `${suspendedNote} — OK to park!`;
    } else if (aspRule) {
      freeReason = `Street cleaning is ${fmtDaysShort(aspRule.days)} ${fmtRanges(aspRule.ranges)}`;
    } else if (rules.some((r) => r.kind === 'meter')) {
      const m = rules.find((r) => r.kind === 'meter');
      freeReason = `Outside metered hours (${fmtDaysShort(m.days)} ${fmtRanges(m.ranges)})`;
    } else if (rules.some((r) => r.category === 'banned' && !r.anytime)) {
      const b = rules.find((r) => r.category === 'banned' && !r.anytime);
      freeReason = `Restriction inactive right now (${fmtDaysShort(b.days)} ${fmtRanges(b.ranges)})`;
    }

    return {
      status: 'free',
      reason: freeReason,
      rule: null,
      suspendedNote,
      states,
    };
  }

  /**
   * Scans forward up to 7 days in 15-minute increments to find when the
   * current status changes (e.g., "Safe until Fri 9:30 AM" or "Open at 11:00 AM").
   */
  function computeNextChange(rules, startDate, currentStatus, opts) {
    if (!rules || rules.length === 0) return null;
    // Fast check: if permanently banned anytime
    if (currentStatus === 'banned' && rules.some((r) => r.anytime && r.sevenDays && r.category === 'banned')) {
      return { label: 'Always restricted', never: true };
    }

    // Align to next 15-min mark
    const baseMs = Math.ceil(startDate.getTime() / (15 * 60000)) * (15 * 60000);
    const maxSteps = 7 * 96; // 7 days
    let prevStatus = currentStatus;

    for (let i = 1; i <= maxSteps; i++) {
      const dt = new Date(baseMs + i * 15 * 60000);
      const res = evaluateRules(rules, dt, opts);
      if (res.status !== prevStatus) {
        const isToday = dt.toDateString() === startDate.toDateString();
        const tomorrow = new Date(startDate);
        tomorrow.setDate(tomorrow.getDate() + 1);
        const isTomorrow = dt.toDateString() === tomorrow.toDateString();
        const timeStr = dt.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
        const dayStr = isToday
          ? 'today'
          : isTomorrow
            ? 'tomorrow'
            : dt.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        return {
          at: dt,
          nextStatus: res.status,
          nextReason: res.reason,
          label: `${dayStr} at ${timeStr}`,
          isToday,
          isTomorrow,
        };
      }
    }

    return { label: '7+ days', alwaysOpen: currentStatus === 'free' };
  }

  /**
   * Produces a 7-day dot matrix [Sun..Sat] indicating whether each day in the
   * week of refDate has any restriction ('banned', 'meter', or 'free'),
   * accounting for actual NYC holiday suspensions.
   */
  function getWeekSummary(rules, opts, refDate) {
    const out = [];
    const base = refDate ? new Date(refDate) : global.ParkCalendar.getNowInNYC();
    const weekStart = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay());

    for (let d = 0; d < 7; d++) {
      const dt = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + d);
      const holiday = global.ParkCalendar.getHolidayInfo(dt);
      const isMajor = !!(holiday && holiday.major);
      const isEmergency = !!(opts && opts.emergencySuspended && dt.toDateString() === base.toDateString());

      let hasBan = false;
      let hasMeter = false;
      let label = 'Free';
      let suspendedReason = null;

      for (const r of rules) {
        if (r.category === 'info' || r.category === 'modifier' || r.category === 'free') continue;
        if (opts && opts.vehicle === 'commercial' && r.commercialOnly && r.kind === 'loading') continue;
        if (!isInSeason(r.season, dt)) continue;

        const activeDay = r.anytime || r.days.includes(d) || (r.holidaysIncluded && !!holiday);
        if (!activeDay) continue;

        // Holiday & Sunday suspensions
        if (r.kind === 'asp' && (d === 0 || holiday || isEmergency)) {
          suspendedReason = holiday ? holiday.name : isEmergency ? 'Emergency suspension' : 'Sunday';
          continue;
        }
        if (isMajor && !r.sevenDays && !(r.anytime && r.sevenDays)) {
          suspendedReason = holiday.name;
          continue;
        }

        if (r.category === 'banned') {
          hasBan = true;
          label = r.shortLabel;
        } else if (r.category === 'meter') {
          hasMeter = true;
          if (!hasBan) label = r.shortLabel;
        }
      }

      if (!hasBan && !hasMeter && suspendedReason) {
        label = `OK to park (${suspendedReason})`;
      }

      out.push({
        dayIndex: d,
        short: DAY_SHORT[d],
        letter: DAY_LETTER[d],
        dateLabel: dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        level: hasBan ? 'banned' : hasMeter ? 'meter' : 'free',
        label,
        holiday: holiday ? holiday.name : null,
      });
    }
    return out;
  }

  function formatRuleSchedule(rule) {
    if (rule.kind === 'meter_exempt') return 'During street cleaning hours';
    if (rule.anytime && rule.sevenDays) return 'All days • 24 hours';
    const parts = [];
    if (rule.season) parts.push(rule.season.label);
    if (rule.schoolDays) parts.push('School days (Mon–Fri)');
    else parts.push(fmtDaysShort(rule.days));
    if (rule.ranges && rule.ranges.length > 0) parts.push(fmtRanges(rule.ranges));
    if (rule.overnight) parts.push('Overnight');
    return parts.join(' • ');
  }

  global.ParkParser = {
    parseSign,
    evaluateRule,
    evaluateRules,
    computeNextChange,
    getWeekSummary,
    formatRuleSchedule,
    fmtDaysShort,
    fmtRanges,
    fmtMin,
    DAY_NAMES,
    DAY_SHORT,
  };
})(window);
