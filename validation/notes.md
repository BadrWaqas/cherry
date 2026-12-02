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
