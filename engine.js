(function (root) {
  'use strict';

  const DAY = 86_400_000;
  const OFFSET = 5 * 3_600_000; // Maldives time (UTC+5)
  const EPOCH_DAY = 20811;
  const DAILY_SEED = 5712026;
  const MAX_GUESSES = 6;
  const EARTH_RADIUS_KM = 6371;
  const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  const scheduleCache = new Map();

  function normalize(text) {
    return String(text ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\u0780-\u07bf]/g, '');
  }

  function dayNumber(now = Date.now()) {
    return Math.floor((now + OFFSET) / DAY);
  }

  function dateKey(day) {
    return new Date(day * DAY).toISOString().slice(0, 10);
  }

  function shuffle(length, seed) {
    const items = Array.from({ length }, (_, i) => i);
    let state = seed >>> 0;
    for (let i = length - 1; i > 0; i--) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      const j = state % (i + 1);
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }

  // Frozen order and seed: no repeats within each full cycle.
  function dailyIndex(day, length) {
    if (!Number.isInteger(length) || length <= 0) return -1;
    let order = scheduleCache.get(length);
    if (!order) {
      order = shuffle(length, DAILY_SEED);
      scheduleCache.set(length, order);
    }
    return order[((day - EPOCH_DAY) % length + length) % length];
  }

  function navigation(from, to) {
    const rad = deg => (deg * Math.PI) / 180;
    const lat1 = rad(from.lat);
    const lat2 = rad(to.lat);
    const dLat = lat2 - lat1;
    const dLon = rad(to.lon - from.lon);

    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    const km = EARTH_RADIUS_KM * 2 * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));

    const bearing = Math.atan2(
      Math.sin(dLon) * Math.cos(lat2),
      Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
    );
    const degrees = ((bearing * 180) / Math.PI + 360) % 360;
    const index = Math.round(degrees / 45) % 8;

    return {
      km,
      direction: DIRECTIONS[index],
      angle: index * 45
    };
  }

  function summarize(records, today) {
    const distribution = Array(MAX_GUESSES).fill(0);
    if (!records || typeof records !== 'object') {
      return { played: 0, wins: 0, rate: 0, current: 0, best: 0, distribution };
    }

    const days = Object.keys(records)
      .map(Number)
      .filter(d => Number.isInteger(d) && d <= today && records[d]?.finished)
      .sort((a, b) => a - b);

    let wins = 0;
    let best = 0;
    let run = 0;
    let previous = -Infinity;

    for (const d of days) {
      const record = records[d];
      if (record.won) {
        wins++;
        const count = Array.isArray(record.guesses) ? record.guesses.length : 0;
        if (count >= 1 && count <= MAX_GUESSES) distribution[count - 1]++;
        run = d === previous + 1 ? run + 1 : 1;
        if (run > best) best = run;
      } else {
        run = 0;
      }
      previous = d;
    }

    let current = 0;
    let d = records[today]?.finished ? today : today - 1;
    while (records[d]?.finished && records[d]?.won) {
      current++;
      d--;
    }

    return {
      played: days.length,
      wins,
      rate: days.length ? Math.round((wins / days.length) * 100) : 0,
      current,
      best,
      distribution
    };
  }

  root.IslandEngine = {
    DAY,
    OFFSET,
    EPOCH_DAY,
    MAX_GUESSES,
    normalize,
    dayNumber,
    dateKey,
    dailyIndex,
    navigation,
    summarize
  };

  if (typeof module !== 'undefined') module.exports = root.IslandEngine;
})(typeof window !== 'undefined' ? window : globalThis);
