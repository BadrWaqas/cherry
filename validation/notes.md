## Summary

| Question | Answer |
|---|---|
| Are Cherry's formulas the same as Lichess's? | **Yes.** Given Lichess's own evals, Cherry reproduces Lichess's accuracy for 35 of 36 players after rounding (36 of 36 with the right starting eval), and every one of Lichess's 222 inaccuracy/mistake/blunder judgments, each with the same severity. |
| How close is Cherry's own analysis to Lichess's? | **Close, with no bias.** At the default setting (Lite, depth 16) accuracy differs by 2.1 points on average, with a mean difference of −0.1, and totals of 95/42/84 inaccuracies/mistakes/blunders against Lichess's 100/37/85 over 18 games. |
| What happens with Lichess's exact engine settings? | With the full network at 1,000,000 nodes per move, the same setup as Lichess, titled games match Lichess's accuracy within **0.7** points on average, and the totals of inaccuracies and blunders match exactly (100 and 85). On club games Stockfish 19 then reads about 2.6 points *below* Lichess, because it scales big advantages differently from Lichess's older Stockfish (see below). The default Lite engine has no bias at all on club games. |
| How close is Cherry to Chess.com? | Cherry's main accuracy (Lichess method) correlates with Chess.com's (r = 0.71) with almost no overall bias, but single games can differ by 10–30 points, almost always because of one catastrophic move. Cherry's separate *Chess.com-style estimate* is about **3 points** from Chess.com on average in every rating band from 600 to 2500, tested on players the fit never saw. Single games vary more: 80% are within 5 points, 90% within 7, and the worst miss was 14. |

## How to read the differences

**1. The formulas are exact (layer 1).** The tiny remaining gaps have two known causes:

- **The starting-position eval.** Lichess's export leaves it out. Cherry uses Lichess's legacy +15cp, and newer Lichess analyses store a real engine eval (about +20cp). With +20, all 36 accuracies match.
- **Lichess never judges its engine's own top move.** Its export only names the best move on moves it judged, so in this layer Cherry can't tell. That accounts for the 5 extra inaccuracies (all tiny eval wobbles on moves that were most likely Lichess's top choice) and for the 5 players whose counts differ. The Cherry app itself knows its engine's best move and applies the same rule.

**2. Cherry's engine vs Lichess's engine (layer 2).** Every difference here traces back to evaluations, not formulas:

- **Different search.** Lichess analyses requested games with the full Stockfish network at 1,000,000 nodes per move and one line per position. Cherry's default is the Lite network at depth 16 with two lines per position (the second line is needed for "Great" moves). Running Cherry with Lichess's settings shows how much of the gap that explains: titled games then match within 0.7 points (1.5 with the default), and total judgments match 100/41/85 against Lichess's 100/37/85.
- **Lite compresses big advantages.** In clearly decided positions the Lite network reports smaller numbers than Lichess's full network (for example −4.97 against −7.23, or +3.30 against +4.65). The win% curve still slopes in the 2–7 pawn range, so this moves accuracy by a few points in either direction. That accounts for the four games that differ by 4–6 points.
- **Stockfish versions scale evals differently in the 3–6 pawn range.** Across all positions both of Cherry's networks track Lichess's evals at about 1:1 (slopes 0.95 for Lite and 1.02 for Full). Between +3 and +6, though, Stockfish 19 Full reports about 25% bigger numbers than Lichess's engine (median ratio 1.25). That's exactly where the win% curve is still steep, so blunders there look bigger and accuracy comes out lower: on club games Full reads about 2 points below Lichess on average. Lichess's accuracy formula was calibrated on Lichess's own engine, so some of this is unavoidable with a newer Stockfish. Game VPsHhsyD shows it most: evals there were about 1.5× Lichess's throughout, giving 43 against Lichess's 52.
- **Counts flip at thresholds.** A move that loses 9.8% on one engine and 10.3% on the other is an Inaccuracy on one and a Mistake on the other. Per player, counts are often off by one, but blunders match exactly for 25 of 36 players, and the totals over all games are within a few moves of each other.
- **Depth wobble.** Every position is searched separately. Shallower searches wobble more from one position to the next, and accuracy punishes every apparent drop, so shallower settings tend to read a little lower.

**3. Chess.com (layer 3).** Chess.com's formula (CAPS2) is private, so a perfect match isn't possible. The data does show clearly where the two disagree:

- **One catastrophic move.** Lichess's method, and so Cherry's, averages in the *harmonic mean* of per-move accuracies, which is dominated by the worst move. In one game Black's average move accuracy was 85.8, but a single move (19...Rfe8, walking into mate in 3 from −3.70) scored 1%. The harmonic mean fell to 20.9 and the accuracy to 44, while Chess.com said 74.1.
- **Across all 50 player results:** for the 16 players with one or two disastrous moves, Cherry is 11.8 points *below* Chess.com on average. For the other 34, Cherry is 4.0 points *above*, with an average gap of 5.7 and r = 0.83.
- **What Chess.com seems to track.** Chess.com's numbers follow the plain average of Cherry's per-move accuracies very closely, just on a different scale. Cherry uses that for its small *Chess.com-style estimate*, fitted and tested on 355 reviewed games across ratings 600–2500. It is about 3 points from Chess.com on average in every rating band; 80% of results are within 5 points and 90% within 7, so a single game can still miss by more. See the last section.

Cherry intentionally keeps Lichess's method as *the* accuracy: it is published, validated here, and Cherry can reproduce it exactly.

## Faster final-pass settings (2026-12-02)

**Current final pass (shipped):** Stockfish 19 Lite, depth 16, two lines per position (MultiPV 2), hash cleared per position, 4 engines on phones / up to 6 on desktops. A quick provisional pass (depth 12, one line) is shown first; final evals are unchanged from before the speed work. On the Galaxy A54 the review appears in 2.5–4.4 s and the final numbers take 42–95 s per game (198 s → 199 s for the three bench games).

**Already decided:**
- Approved and shipped: quick pass at depth 12, live refinement (key moments first, then game order, viewed move first), at most 4 engines on phones, idle engines duplicating slow positions, saved reviews in IndexedDB, engine pre-warm, immutable /assets, the noindex /bench.html page.
- One line + targeted second-best at depth 16 was tested on the 18 Lichess games and 25 Chess.com games and was slightly worse on every measure (see the experiment table above), so it was not shipped. Under the original rule ("anything worse → keep two lines") that settled it.
- The project owner then asked for a proper comparison with a noise margin (below). Nothing ships from it without their explicit OK.

**Candidates being compared with the current setting:** one line + targeted second-best at depths 16, 17 and 18; two lines at depths 15 and 14. One line alone (no second-best) can't produce "Great", so it's only a timing reference. Candidates that aren't faster than the current setting on the simulated A54 are dropped before validation.

**How:** each setting runs the same games: a larger set of about 120 public Lichess-analysed games (`validation/cache/lichess-games-large.json`, via `discoverLichess.ts --club 110 --titled 10`), the project owner's 25 Chess.com games, and the 360-game Chess.com rating-spread sample. Results go to `validation/results/experiments/speed/`. For each setting:
- A54-estimated final time: final-pass time with 4 engines on the simulated A54 (4 P + 4 E cores, Node), scaled by the measured A54 / simulation ratio for the current setting.
- Mean absolute accuracy error vs Lichess; per-move judgment agreement with Lichess (none / inaccuracy / mistake / blunder); same best move as Lichess on moves Lichess judged.
- Great/Brilliant labels changed vs the current setting, move by move.
- The Chess.com-style estimate refitted on that setting's sample (`fitChessCom.ts --dry-run`), with leave-one-player-out error per rating band.

**Noise margin:** the engine is deterministic, so re-running a setting gives identical numbers and run-to-run noise is zero. The noise is in which games happen to be in the sample, so each difference (candidate − current) gets a paired bootstrap over games: resample games with replacement 20,000 times, recompute both settings' measures on the same resample, and take the 95% interval of the difference. A candidate fails a measure if the whole interval is on the "worse" side. Matching Lichess more closely counts as better, even where it moves away from the current setting. The fastest candidate that fails nothing is recommended, and it ships only after the project owner's OK.

**Timing results (simulated A54, final pass only, 4 engines; A54 estimate calibrated per game on the real A54 run, in `validation/results/experiments/speed/timings.json`):** current 44.8 s simulated (A54 measured 87/47/65 s per game); one line + targeted depth 16: 29.6 s (A54 ≈ 41/35/59 s); depth 17: 50.0 s and depth 18: 60.1 s, both slower than the current setting, so they're dropped before validation; two lines depth 15: 37.8 s (A54 ≈ 86/34/50 s); two lines depth 14: 24.2 s (A54 ≈ 60/24/30 s); one line only depth 18: 41.3 s, but it can't produce "Great", so it's dropped. Being validated: current, one line + targeted depth 16, two lines depth 14, two lines depth 15 (script `validation/cache/val-speed.sh`, log `validation/cache/val-speed.log`, then `npx tsx validation/compareSettings.ts`). The Lichess set is 66 games (the original 18 plus 48 new ones), `validation/cache/lichess-games-large.json`.

**Results (`validation/results/experiments/speed/comparison.md`):** 10 measures per candidate. "Uncorrected fails" uses the per-measure 95% rule above. Each measure also has a one-sided bootstrap p-value, and Holm's correction is applied across the 10 at the same 2.5% level, because with 10 measures a stray "worse" is fairly likely by chance.

| Setting | A54 final time (3 bench games) | Accuracy error vs Lichess | Judgment agreement | Same best move | Estimate error | Uncorrected fails | Fails after Holm |
|---|---|---|---|---|---|---|---|
| Current: two lines, depth 16 | 87 / 47 / 65 s (199 s) | 2.12 | 89.2% | 79.8% | 2.97 | – | – |
| One line + targeted, depth 16 | 41 / 35 / 59 s (135 s) | 2.21 | 89.4% | 78.2% | 3.03 | 1 (1200–1500 estimate, +0.53, p = 0.006) | 0 |
| Two lines, depth 15 | 86 / 34 / 50 s (170 s) | 2.35 | 88.2% | 78.6% | 3.02 | 2 (accuracy error +0.24, p = 0.019; judgment agreement −1.1 pts, p = 0.0026) | 0 (judgment agreement only just misses: threshold 0.0025) |
| Two lines, depth 14 | 60 / 24 / 30 s (113 s) | 2.40 | 87.3% | 78.2% | 3.25 | 6 | 2 (judgment agreement, overall estimate) |

The 1200–1500 fail for one line + targeted is stable across bootstrap seeds (4 seeds, interval about +0.12 to +0.92 each time), so it's real for these 27 player groups. It doesn't survive Holm, though. One line doesn't match Lichess measurably better than two lines: accuracy error and same-best-move are slightly worse and judgment agreement slightly better, all within noise. Under the strict per-measure rule no candidate passes. Under Holm, one line + targeted is the fastest that passes. The decision is the project owner's; nothing has shipped.
