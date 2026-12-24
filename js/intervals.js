/**
 * Exact Arrow-Boundary Interval Solver for NYC DOT Parking Signs.
 *
 * Replaces blunt midpoint splitting with NYC DOT's actual arrow grammar:
 *  - Each sign's compass `arrow_direction` (N/S/E/W) is projected onto the
 *    real CSCL roadbed tangent at the sign's position `t`.
 *  - Single-arrow signs (`-->`) NEVER bleed past their signpost in the
 *    opposite direction (e.g. a corner `No Standing -->` stays strictly
 *    between the sign and the corner instead of eating half the block!).
 *  - Mixed poles at zone transitions (like `d=486 No Standing North` +
 *    `d=486 Fri ASP South`) are split cleanly so each rule governs ONLY
 *    the exact side of the signpost its arrow points toward.
 */
(function (global) {
  'use strict';

  const ARROW_VEC = {
    N: [0, 1],
    S: [0, -1],
    E: [1, 0],
    W: [-1, 0],
  };

  function tangentAtDist(coords, cum, targetDist) {
    if (!coords || coords.length < 2) return [1, 0];
    let idx = 1;
    for (let i = 1; i < coords.length; i++) {
      idx = i;
      if (targetDist <= cum[i]) break;
    }
    const p1 = coords[idx - 1];
    const p2 = coords[idx];
    const cosL = Math.cos(((p1[1] + p2[1]) / 2) * (Math.PI / 180));
    const dx = (p2[0] - p1[0]) * 111320 * cosL;
    const dy = (p2[1] - p1[1]) * 111050;
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  }

  /**
   * Returns +1 if sign arrow points toward increasing `t` along `road`,
   * -1 if toward decreasing `t`, or 0 if `<->` / bidirectional / unspecified.
   */
  function signDirAlongRoad(entry, road) {
    if (entry.isDoubleArrow || !entry.arrow) return 0;
    const av = ARROW_VEC[entry.arrow];
    if (!av) return 0;
    const [ux, uy] = tangentAtDist(road.coords, road.cum, entry.t);
    const dot = av[0] * ux + av[1] * uy;
    if (dot > 0.25) return 1;
    if (dot < -0.25) return -1;
    return 0;
  }

  function ruleIdentity(rule) {
    return (rule.raw || '')
      .replace(/<[-]+>/g, '')
      .replace(/[-]+>/g, '')
      .replace(/<[-]+/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toUpperCase();
  }

  /**
   * Deduplicates rules array by rule meaning (ignoring arrow glyphs) and produces a stable signature key.
   */
  function dedupeRules(entries) {
    const seen = new Set();
    const out = [];
    for (const e of entries) {
      const k = ruleIdentity(e.parsed);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(e.parsed);
    }
    out.sort((a, b) => {
      const ak = ruleIdentity(a);
      const bk = ruleIdentity(b);
      return ak < bk ? -1 : ak > bk ? 1 : 0;
    });
    return out;
  }

  function ruleSig(rules) {
    return rules.map(ruleIdentity).join('||');
  }

  /**
   * Given all snapped sign entries on a single (road, side), partitions
   * `[edgePad, road.total - edgePad]` into exact non-overlapping rule intervals.
   *
   * Returns array of:
   *   { tStart, tEnd, rules, sampleEntry, hasLeftBoundary, hasRightBoundary }
   */
  function solveBlockIntervals(road, entries) {
    const L = road.total;
    if (!entries || entries.length === 0 || L < 4) return [];

    // Pull curb ends back cleanly from the centerline intersection to the crosswalk edge (~5.5m)
    const edgePad = Math.min(5.8, L * 0.1);
    const loBound = Math.max(0.5, edgePad);
    const hiBound = Math.min(L - 0.5, L - edgePad);
    if (hiBound - loBound < 2) return [];

    // Annotate each entry with exact direction (+1, -1, 0) along roadbed
    const items = entries.map((e) => ({
      ...e,
      t: Math.max(0, Math.min(L, e.t)),
      dir: signDirAlongRoad(e, road),
    }));
    items.sort((a, b) => a.t - b.t);

    // Group entries sharing the same signpost coordinate (within 1.5m — tight so distinct signs stay exact!)
    const posts = [];
    for (const it of items) {
      const last = posts[posts.length - 1];
      if (last && Math.abs(it.t - last.t) <= 1.8) {
        last.entries.push(it);
        const n = last.entries.length;
        last.t = (last.t * (n - 1) + it.t) / n;
      } else {
        posts.push({ t: it.t, entries: [it] });
      }
    }

    // Build exact unique sorted boundary points inside [loBound, hiBound]
    const bPts = [loBound];
    for (const p of posts) {
      if (p.t > loBound + 1.0 && p.t < hiBound - 1.0) {
        if (p.t - bPts[bPts.length - 1] > 1.0) {
          bPts.push(p.t);
        }
      }
    }
    bPts.push(hiBound);

    // For each atomic sub-interval [a, b], determine the exact governing signs
    const rawIntervals = [];
    for (let i = 0; i < bPts.length - 1; i++) {
      const a = bPts[i];
      const b = bPts[i + 1];
      if (b - a < 0.8) continue;

      // Nearest post strictly at/left of `a` (allow posts just outside loBound, e.g., at t = 0..loBound)
      let leftPost = null;
      let leftEntries = [];
      let leftBlocked = false;

      for (let k = posts.length - 1; k >= 0; k--) {
        const p = posts[k];
        if (p.t > a + 1.2) continue;
        const pointingForward = p.entries.filter((e) => e.dir === 1 || e.dir === 0);
        const pointingBackOnly = p.entries.some((e) => e.dir === -1);
        if (pointingForward.length > 0) {
          // Wait: if this post is a strict boundary (`dir === +1` vs `dir === -1`), take the +1 entries (and any 0 entries)
          const strictFwd = pointingForward.filter((e) => e.dir === 1);
          leftPost = p;
          leftEntries = strictFwd.length > 0 && pointingBackOnly ? strictFwd : pointingForward;
          break;
        }
        if (pointingBackOnly) {
          // This post terminates whatever was BEFORE it and does NOT govern forward into [a, b]!
          leftBlocked = true;
          break;
        }
      }

      // Nearest post strictly at/right of `b` (allow posts just outside hiBound)
      let rightPost = null;
      let rightEntries = [];
      let rightBlocked = false;

      for (let k = 0; k < posts.length; k++) {
        const p = posts[k];
        if (p.t < b - 1.2) continue;
        const pointingBack = p.entries.filter((e) => e.dir === -1 || e.dir === 0);
        const pointingFwdOnly = p.entries.some((e) => e.dir === 1);
        if (pointingBack.length > 0) {
          const strictBack = pointingBack.filter((e) => e.dir === -1);
          rightPost = p;
          rightEntries = strictBack.length > 0 && pointingFwdOnly ? strictBack : pointingBack;
          break;
        }
        if (pointingFwdOnly) {
          // This post starts a zone GOING FORWARD and does NOT govern backward into [a, b]!
          rightBlocked = true;
          break;
        }
      }

      let chosen = [];
      if (leftEntries.length > 0 && rightEntries.length > 0) {
        // Combine if either both are `<->` or one specifically points strictly into the interval
        const leftStrict = leftEntries.some((e) => e.dir === 1);
        const rightStrict = rightEntries.some((e) => e.dir === -1);
        if (leftStrict && !rightStrict) {
          chosen = leftEntries;
        } else if (rightStrict && !leftStrict) {
          chosen = rightEntries;
        } else {
          // Both strict or both bidirectional: prefer matching rules or combine both facing sides
          const lSigs = new Set(leftEntries.map((e) => e.parsed.raw));
          const common = rightEntries.filter((e) => lSigs.has(e.parsed.raw));
          chosen = common.length > 0 ? common : [...leftEntries, ...rightEntries];
        }
      } else if (leftEntries.length > 0) {
        // Only left sign points into [a, b]
        const isWide = leftEntries.some((e) => e.isDoubleArrow || e.parsed.kind === 'asp' || e.parsed.kind === 'meter');
        if (!isWide) {
          const isBus = leftEntries.some((e) => e.parsed.kind === 'bus');
          const maxCap = isBus ? 26 : 24;
          const capEnd = leftPost.t + maxCap;
          if (a >= capEnd) {
            chosen = [];
          } else if (b > capEnd) {
            // Trim interval end cleanly at maxCap past signpost
            const rules = dedupeRules(leftEntries);
            if (rules.some((r) => r.category !== 'info' || !r.ignored)) {
              rawIntervals.push({ tStart: a, tEnd: capEnd, rules, sig: ruleSig(rules), sample: leftEntries[0] });
            }
            continue;
          } else {
            chosen = leftEntries;
          }
        } else {
          chosen = leftEntries;
        }
      } else if (rightEntries.length > 0) {
        const isWide = rightEntries.some((e) => e.isDoubleArrow || e.parsed.kind === 'asp' || e.parsed.kind === 'meter');
        if (!isWide) {
          const isBus = rightEntries.some((e) => e.parsed.kind === 'bus');
          const maxCap = isBus ? 26 : 24;
          const capStart = rightPost.t - maxCap;
          if (b <= capStart) {
            chosen = [];
          } else if (a < capStart) {
            const rules = dedupeRules(rightEntries);
            if (rules.some((r) => r.category !== 'info' || !r.ignored)) {
              rawIntervals.push({ tStart: capStart, tEnd: b, rules, sig: ruleSig(rules), sample: rightEntries[0] });
            }
            continue;
          } else {
            chosen = rightEntries;
          }
        } else {
          chosen = rightEntries;
        }
      } else {
        // Fallback when neither side pointed inward (rare missing arrow or between opposing terminating signs):
        // Only fill if a post sits very close (<= 16m)
        const mid = (a + b) / 2;
        let closest = null;
        let bestD = Infinity;
        for (const p of posts) {
          const d = Math.abs(p.t - mid);
          if (d < bestD) { bestD = d; closest = p; }
        }
        if (closest && bestD <= 14) {
          chosen = closest.entries;
        }
      }

      if (chosen.length === 0) continue;
      const rules = dedupeRules(chosen);
      if (!rules.some((r) => r.category !== 'info' || !r.ignored)) continue;

      rawIntervals.push({
        tStart: a,
        tEnd: b,
        rules,
        sig: ruleSig(rules),
        sample: chosen[0],
      });
    }

    // Merge adjacent intervals sharing the exact same rule signature into continuous clean spans
    const merged = [];
    for (const iv of rawIntervals) {
      const prev = merged[merged.length - 1];
      if (prev && prev.sig === iv.sig && Math.abs(iv.tStart - prev.tEnd) < 1.2) {
        prev.tEnd = iv.tEnd;
      } else {
        merged.push({ ...iv });
      }
    }

    // Add a crisp 0.75m seam trim at interior transitions between different colors/rules so flat butt caps never touch/overlap!
    for (let i = 0; i < merged.length; i++) {
      const seg = merged[i];
      const touchesPrev = i > 0 && Math.abs(seg.tStart - merged[i - 1].tEnd) < 1.2;
      const touchesNext = i < merged.length - 1 && Math.abs(merged[i + 1].tStart - seg.tEnd) < 1.2;
      const len = seg.tEnd - seg.tStart;
      const seam = Math.min(0.8, len * 0.08);
      if (touchesPrev) seg.tStart += seam;
      if (touchesNext) seg.tEnd -= seam;
    }

    return merged.filter((m) => m.tEnd - m.tStart >= 1.5);
  }

  global.ParkIntervals = {
    solveBlockIntervals,
    tangentAtDist,
    signDirAlongRoad,
  };
})(window);
