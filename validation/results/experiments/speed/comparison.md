### two lines, depth 14

A54-estimated final numbers: 60 s / 24 s / 30 s for the three bench games (113 s in all)

| Measure | Value | Change vs current (95% interval) | Verdict | p (worse) | Worse after Holm |
|---|---|---|---|---|---|
| Mean accuracy error vs Lichess | 2.40 | +0.28 (+0.01 to +0.56) | worse | 0.0213 | no |
| Judgment agreement with Lichess (per move) | 87.3% | -2.0 (-3.1 to -1.0) | worse | 0.0001 | yes |
| Same best move as Lichess (moves Lichess judged) | 78.2% | -1.6 (-3.9 to +0.6) | within noise | 0.0771 | no |
| Chess.com-style estimate error, all players (refitted, leave-one-player-out) | 3.25 | +0.28 (+0.11 to +0.45) | worse | 0.0005 | yes |
|   600–900 | 3.65 | +0.22 (-0.24 to +0.65) | within noise | 0.1631 | no |
|   900–1200 | 3.22 | +0.43 (+0.06 to +0.77) | worse | 0.0117 | no |
|   1200–1500 | 3.58 | +0.45 (+0.02 to +0.87) | worse | 0.0212 | no |
|   1500–1800 | 3.30 | +0.50 (+0.09 to +0.91) | worse | 0.0087 | no |
|   1800–2100 | 3.11 | +0.12 (-0.25 to +0.51) | within noise | 0.2588 | no |
|   2100–2500 | 2.67 | -0.04 (-0.46 to +0.36) | within noise | 0.5655 | no |

Great: 1562 under the current setting, 146 gained and 161 lost. Brilliant: 78, 3 gained and 2 lost (over 32828 moves).

**Fails:** Mean accuracy error vs Lichess; Judgment agreement with Lichess (per move); Chess.com-style estimate error, all players (refitted, leave-one-player-out); 900–1200; 1200–1500; 1500–1800

**Still worse after Holm's correction (10 measures):** Judgment agreement with Lichess (per move); Chess.com-style estimate error, all players (refitted, leave-one-player-out)

### two lines, depth 15

A54-estimated final numbers: 86 s / 34 s / 50 s for the three bench games (170 s in all)

| Measure | Value | Change vs current (95% interval) | Verdict | p (worse) | Worse after Holm |
|---|---|---|---|---|---|
| Mean accuracy error vs Lichess | 2.35 | +0.24 (+0.02 to +0.45) | worse | 0.0186 | no |
| Judgment agreement with Lichess (per move) | 88.2% | -1.1 (-1.9 to -0.3) | worse | 0.0026 | no |
| Same best move as Lichess (moves Lichess judged) | 78.6% | -1.2 (-2.9 to +0.6) | within noise | 0.0948 | no |
| Chess.com-style estimate error, all players (refitted, leave-one-player-out) | 3.02 | +0.05 (-0.08 to +0.18) | within noise | 0.2173 | no |
|   600–900 | 3.38 | -0.05 (-0.30 to +0.23) | within noise | 0.6489 | no |
|   900–1200 | 2.84 | +0.06 (-0.21 to +0.30) | within noise | 0.3253 | no |
|   1200–1500 | 3.39 | +0.26 (-0.09 to +0.56) | within noise | 0.0668 | no |
|   1500–1800 | 3.07 | +0.28 (-0.03 to +0.60) | within noise | 0.0413 | no |
|   1800–2100 | 2.80 | -0.19 (-0.49 to +0.08) | within noise | 0.9112 | no |
|   2100–2500 | 2.62 | -0.09 (-0.45 to +0.26) | within noise | 0.6992 | no |

Great: 1562 under the current setting, 95 gained and 104 lost. Brilliant: 78, 4 gained and 3 lost (over 32828 moves).

**Fails:** Mean accuracy error vs Lichess; Judgment agreement with Lichess (per move)

**After Holm's correction (10 measures):** nothing is worse.

### two lines, depth 16 (current)

A54-estimated final numbers: 87 s / 47 s / 65 s for the three bench games (199 s in all)

| Measure | Value | Change vs current (95% interval) | Verdict | p (worse) | Worse after Holm |
|---|---|---|---|---|---|
| Mean accuracy error vs Lichess | 2.12 | – | – | – | – |
| Judgment agreement with Lichess (per move) | 89.2% | – | – | – | – |
| Same best move as Lichess (moves Lichess judged) | 79.8% | – | – | – | – |
| Chess.com-style estimate error, all players (refitted, leave-one-player-out) | 2.97 | – | – | – | – |
|   600–900 | 3.43 | – | – | – | – |
|   900–1200 | 2.79 | – | – | – | – |
|   1200–1500 | 3.13 | – | – | – | – |
|   1500–1800 | 2.80 | – | – | – | – |
|   1800–2100 | 2.99 | – | – | – | – |
|   2100–2500 | 2.71 | – | – | – | – |

### one line + targeted, depth 16

A54-estimated final numbers: 41 s / 35 s / 59 s for the three bench games (135 s in all)

| Measure | Value | Change vs current (95% interval) | Verdict | p (worse) | Worse after Holm |
|---|---|---|---|---|---|
| Mean accuracy error vs Lichess | 2.21 | +0.09 (-0.22 to +0.42) | within noise | 0.2901 | no |
| Judgment agreement with Lichess (per move) | 89.4% | +0.2 (-0.5 to +0.9) | within noise | 0.6990 | no |
| Same best move as Lichess (moves Lichess judged) | 78.2% | -1.6 (-4.3 to +1.0) | within noise | 0.1241 | no |
| Chess.com-style estimate error, all players (refitted, leave-one-player-out) | 3.03 | +0.06 (-0.13 to +0.25) | within noise | 0.2691 | no |
|   600–900 | 3.18 | -0.25 (-0.64 to +0.17) | within noise | 0.8871 | no |
|   900–1200 | 2.91 | +0.12 (-0.23 to +0.42) | within noise | 0.2227 | no |
|   1200–1500 | 3.66 | +0.53 (+0.12 to +0.92) | worse | 0.0060 | no |
|   1500–1800 | 2.81 | +0.02 (-0.49 to +0.57) | within noise | 0.4715 | no |
|   1800–2100 | 2.98 | -0.01 (-0.39 to +0.38) | within noise | 0.5043 | no |
|   2100–2500 | 2.63 | -0.08 (-0.59 to +0.44) | within noise | 0.6143 | no |

Great: 1562 under the current setting, 140 gained and 128 lost. Brilliant: 78, 6 gained and 5 lost (over 32828 moves).

**Fails:** 1200–1500

**After Holm's correction (10 measures):** nothing is worse.
