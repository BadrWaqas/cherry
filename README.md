# Cherry

**A free, open-source chess game reviewer that runs entirely in your browser.**

Paste a PGN or pick a recent game from Chess.com or Lichess, and Cherry analyses every move with Stockfish compiled to WebAssembly, right on your machine. There's no server and no account, and nothing is uploaded. You get:

- move classifications: Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss, Blunder, with each move's badge shown on the board
- an accuracy score for each player
- an eval bar, a clickable eval graph and arrows for the move played and the engine's best move
- the best move named whenever you missed it, and a "Show best move" button that plays it, and the engine's line after it, on the board
- move sounds (with a mute button that's remembered)
- a summary with counts, the opening name and the key moments to jump to
- **Retry the move**: on any Inaccuracy, Mistake, Miss or Blunder, play another move on the board and have it judged exactly like a review move, with a hint and a "Show answer" button, and a **Practice my mistakes** run through a game's errors with a score at the end
- **My stats**: results, accuracy and mistakes across your last 25, 50 or 100 Chess.com or Lichess games, by opening, game phase, time control and time pressure, with the most common mistake types, and practice for all of them

> **Status:** the engine, the analysis, the dark cherry design, My stats and Retry the move are done, on desktop and phone. Plain-English explanations and optional local-AI explanations are planned next.

<p align="center">
  <img src="docs/screenshots/review-desktop.png" alt="Cherry's review screen on a laptop: the board with a blunder badge on the square the knight moved to, a rose arrow for the move played and a green arrow for the engine's best move, the card naming the best move with a Show best move button, the eval bar and graph, each player's accuracy and the move list" width="100%">
</p>
<p align="center">
  <img src="docs/screenshots/home.png" alt="Cherry's home screen: the cherry logo, tabs to paste a PGN or load Chess.com or Lichess games, and folded-away settings" width="62%">
  &nbsp;
  <img src="docs/screenshots/review-phone.png" alt="Cherry's review screen on a phone: the board fills the width with the eval bar above it and a blunder badge on the moved piece, the verdict and best move for the current move, section tabs and a sticky bar of move buttons" width="27%">
</p>

<p align="center">
  <img src="docs/screenshots/retry-desktop.png" alt="Retry the move on a laptop: the position before 9. Nh4, which was a mistake, with Nh4 played again and judged a mistake, and Try again, Hint and Show answer buttons" width="62%">
  &nbsp;
  <img src="docs/screenshots/retry-phone.png" alt="Retry the move on a phone: castling found, with a Best badge on the king and the message that O-O is the best move" width="27%">
</p>

<sub>Screenshots show a public Lichess game ([8J4hVkQd](https://lichess.org/8J4hVkQd)).</sub>

## Run it locally

You need Node.js 22.12 or newer.

```bash
git clone https://github.com/BadrWaqas/cherry.git
cd cherry
npm install
npm run dev        # http://localhost:5173
```

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server (copies the Stockfish files into `public/engine` first) |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm test` | Unit tests, plus engine tests that run real Stockfish in Node |
| `npm run validate` | Compare Cherry with Lichess and Chess.com on real games (see [Validation](#validation)) |
| `npm run openings` | Rebuild the opening book from the Lichess dataset |

The build is a plain static site, so it can be hosted anywhere (Vercel, Netlify, GitHub Pages, Cloudflare Pages). No special headers are needed (see [Engine](#engine) for why).

## How it works

```
src/
  core/        Pure TypeScript, no React/DOM: runs in the browser and in Node
    chess/       PGN parsing, game timeline, notation, material and exchange evaluation
    eval/        Score type (cp / mate / checkmate, always from White's view), win%
    accuracy/    Lichess accuracy formulas
    classify/    Lichess judgments + the Chess.com-style classifier, all thresholds in one file
    openings/    Opening book and names (Lichess chess-openings dataset)
    review/      Combines everything into a GameReview, finds key moments
    stats/       My stats: clock times, game phases, mistake patterns, aggregations
    retry/       Retry the move: playing an attempt and judging it like a review move
  engine/      UCI client, Web Worker engine pool, analyzeGame()
  sources/     Pasted PGN, Chess.com API, Lichess API → one shared game format
  ui/          React components and screens; all styling via CSS tokens in ui/theme/tokens.css
validation/  Node tool that checks Cherry against Lichess and Chess.com
tests/       Vitest unit and engine tests
```

The UI only ever sees a `GameReview` object, and the core only sees evaluations through an `Engine` interface. So the engine, the analysis and the UI can each change without touching the others.

### Engine

Cherry uses the [stockfish.js](https://github.com/nmrugg/stockfish.js) build of **Stockfish 19**:

- **Lite** (default, ~2 MB): served with the site. A smaller neural network, still far stronger than any human.
- **Full** (~99 MB): the full network, downloaded from a CDN only when you switch it on in settings. Set `VITE_FULL_ENGINE_WASM_URL` to host it yourself.

Each position is analysed independently. Cherry sends the full move history (so the engine sees repetitions, castling rights and en passant exactly as in the game) and clears the hash first. Checkmate, stalemate and draws by rule are scored by the rules, without asking the engine.

**Why several single-threaded engines instead of one multi-threaded one?** Multi-threaded Stockfish needs `SharedArrayBuffer`, which needs COOP/COEP headers. Measured at a fixed depth, though, it was *slower*: with 4 threads Stockfish searched 54 million nodes to reach depth 16 in one test position, against 3.3 million on one thread, and its results change from run to run. Cherry instead runs up to 6 single-threaded engines in parallel (4 on phones), each on different positions:

| One 72-move game, depth 16 | Time |
|---|---|
| One engine, hash kept between positions | 177 s |
| One engine, hash cleared per position | 50 s |
| 4 engines in parallel | 20 s |

Because every position starts from a clean hash, the results are identical however many engines run, and Cherry works on any static host.

### Speed

A review appears in about two seconds and then sharpens live:

1. **Quick pass.** Every position is searched to depth 12 (one line). That is enough for a complete, rougher review: the eval graph, labels and an approximate accuracy (shown as "~72"). Moves still waiting for the full analysis are marked "~", and the Chess.com-style estimate is hidden until the end.
2. **Final pass.** The positions around the key moments are analysed first, then the game from the start, and whatever move you are looking at jumps the queue. A move switches to its final label once both of its positions are done. The finished review is exactly what the full analysis alone would give.
3. **Saved reviews.** Finished analyses are kept in the browser (IndexedDB), so reopening a game is instant. Settings has a button to clear them.

Engines start while you pick a game, phones run at most 4 (more didn't help on 4 fast + 4 slow cores), and near the end idle engines duplicate any position still running on a slow core (the first answer wins; results are identical either way).

Measured with the speed-test page ([`/bench.html`](bench.html), not linked from the app) on three public 36–44 move Lichess games, depth 16:

| | Before: review appears | After: review appears | Final numbers (before → after) |
|---|---|---|---|
| Laptop (i5-13420H) | 18–40 s | **1.5–2.1 s** | 81 s → 83 s for all three |
| Simulated phone (4 fast + 4 slow cores) | 17–38 s | **1.3–1.9 s** | 80 s → 86 s for all three |
| Samsung Galaxy A54 (Chrome) | 42–95 s | **2.5–4.4 s** | 198 s → 199 s for all three |

The final-number timings in this table were measured with the earlier final pass, which searched two lines in every position. The final pass now searches one line, plus the best *other* move only where "Great" needs it. On the A54 that is estimated to bring the final numbers from 199 s to about **135 s** for the three games (41 / 35 / 59 s per game), from runs on the simulated phone scaled by the measured A54-to-simulation ratio. It was adopted only after validation found no measure worse beyond noise (see [validation](#validation)). Chrome's CPU throttling doesn't slow Web Workers, so the simulated phone pins the browser to 4 performance and 4 efficiency cores of the laptop; the real A54 turned out about 2.5× slower than that. On the A54, 4 engines finished the final pass slightly faster than 5 or 6 (199 s against 204 s and 212 s for all three games).

### My stats

Enter a Chess.com or Lichess username, pick 25, 50 or 100 recent games and, if you like, one time control (bullet, blitz, rapid, daily, and classical on Lichess) and one colour. Games shorter than 6 moves each, unfinished games and custom start positions are left out.

**Keeping it fast.** A full review of 50 games would take over half an hour on a phone (about 45 s a game on the A54), so My stats uses the review's own quick pass for each game: Stockfish Lite at depth 12, one line, the same first pass every review shows. The screen says so. Then:

- a finished review already saved in the browser is used instead (at your depth, or the default one);
- every new quick pass is saved, and a review you open later reuses it as its quick pass (the result is the same as searching again, because every search starts from a clean hash);
- a short summary of each game is saved too, so coming back shows everything straight away instead of labelling every game again;
- all positions of all games share one engine queue, newest games first, so no engine waits at the end of a game, and results appear game by game under a progress bar.

Lichess's own stored analysis isn't used: it only names the engine's best move for moves Lichess flagged, which isn't enough for the mistake patterns, Best labels or practice, and mixing two engines would make the numbers less comparable.

Measured on a Chess.com player's 50 most recent rapid games (about 75 positions each on average), from tapping the button:

| | First results | All 50 games | Coming back |
|---|---|---|---|
| Laptop (i5-13420H, 6 engines) | 2.2 s | 43 s | 0.2 s |
| Simulated phone (4 fast + 4 slow cores, 4 engines) | 2.2 s | 45 s | |
| Samsung Galaxy A54 (estimate) | about 5 s | **about 1¾–2 minutes** | about a second |

The A54 figure is the simulated phone's time multiplied by the 2.3–2.5× the real A54 measured slower than the simulation in the [speed](#speed) tests. The stats screen shows the time each run took on the device, so the real number is easy to check.

**What it shows**, each with a one-line explanation on screen. Every number can be tapped to list the games or moves behind it, and each opens its normal review at that move.

- **Headline:** games, wins / draws / losses, average accuracy, blunders per game.
- **Openings:** results (score: win 1, draw ½) and average accuracy by opening family ("Sicilian Defense", from the deepest named opening position), as White and as Black. The best and worst openings are marked only among openings with at least 3 games (5 for 100 games), and only if they score above or below the player's overall score with that colour.
- **Where mistakes happen:** inaccuracies, mistakes (with misses) and blunders per game that reached each phase. *Opening:* moves 1–10. *Endgame:* from the first position with 6 or fewer queens, rooks, bishops and knights left (both sides, kings and pawns not counted), and from then on. *Middlegame:* everything in between.
- **Accuracy over time:** each game's accuracy, oldest to newest, with a 5-game moving average (10 for 80+ games), and average accuracy by time control.
- **Time pressure:** from the `[%clk]` times in the PGN. A move is played *low on time* when the player had under 10% of the starting time left as the move began (under a minute in a 10-minute game, 18 s in 3+2). It compares the share of moves that were a Mistake, Miss or Blunder, low on time and not, once each side has at least 20 moves. Daily games and book moves are left out.
- **Common mistake types**, checked only on moves rated Mistake, Miss or Blunder:
  - *Left a piece hanging:* the move left at least a minor piece's worth of material to be won by captures (static exchange evaluation, compared with what was already hanging), and the engine's best reply is that capture.
  - *Missed a winning capture:* the engine's best move captured something and won at least a minor piece's worth after the recaptures on that square.
  - *Missed a forced mate* and *Allowed a forced mate*, from the engine's mate scores.
  - Everything else is counted as "No simple pattern". Patterns that can't be read reliably from one engine line (forks, pins, back-rank weaknesses) are left out on purpose.

Labels come from the quick pass, so a game's full review, which searches deeper, can rate a move differently.

### Retry the move and practice

On any move rated Inaccuracy, Mistake, Miss or Blunder, the move card has a **Retry** button. The board goes back to the position before the move, and you drag a piece or tap it and then a square (legal squares are dotted; promotions ask for the piece). Your move is judged exactly like a move in the review:

- the position after it is searched by the same engine, at the same depth as the review (one line, from a clean hash, as in the review's final pass);
- `classifyMove` labels it against the review's own evaluation of the position before, with the same best move, second-best line and opening book;
- Best, Excellent and Good (and Great, Brilliant or Book) count as found; anything else says it's still not good enough and lets you try again. The move from the game reuses the review's own evaluation, so it always gets its review label.

**Hint** rings the piece the engine would move; **Show answer** plays the engine's best move with its arrow. Moves play the usual move and capture sounds, and the label's badge appears on the square.

**Practice my mistakes** goes through every Mistake, Miss and Blunder of the player at the bottom of the board (flip the board for the other side; inaccuracies can be included), and ends with a score such as "3 of 5 found". It opens once the full analysis has finished, so every label is final. My stats has the same practice across all the analysed games, newest first, 10 at a time; those positions are checked at the depth their stats came from.

### Win%

Every evaluation is turned into a win chance with the curve Lichess fitted to real games ([lila#11148](https://github.com/lichess-org/lila/pull/11148)):

```
win% = 50 + 50 × (2 / (1 + e^(−0.00368208 × cp)) − 1)
```

Like Lichess, centipawns are capped at ±1000 and any mate counts as ±1000 (about 97.5%) for accuracy.

### Accuracy

This is Lichess's method, ported line by line from [`AccuracyPercent.scala`](https://github.com/lichess-org/lila/blob/master/modules/analyse/src/main/AccuracyPercent.scala):

1. **Per move:** `103.1668 × e^(−0.04354 × win%-lost) − 3.1669`, plus a +1 allowance for imperfect analysis, kept between 0 and 100. A move that loses nothing scores 100.
2. **Per player:** the average of
   - a mean weighted by volatility: each move is weighted by the standard deviation of win% in a sliding window of 2–8 positions, kept between 0.5 and 12, so moves in sharp positions count more;
   - the harmonic mean of the move accuracies, which punishes a few very bad moves.

Validation shows this reproduces Lichess's accuracy exactly when given Lichess's evaluations (see below).

### Chess.com-style estimate

Next to its main accuracy, Cherry shows a small **Chess.com-style estimate** for players with a Chess.com rating. Chess.com's formula is private, but its numbers closely follow the plain average of per-move accuracy. The estimate is a straight line fitted on 355 reviewed Chess.com games from players rated 600–2500:

```
estimate ≈ 2.192 × (average move accuracy) − 118.4      (kept between 0 and 100)
```

Tested on players the fit never saw, it is about **3 points** from Chess.com's own number on average, in every rating band. Single games vary more: 80% are within 5 points, 90% within 7, and the worst miss was 14, so the app's tooltip says "usually within 5 points … but sometimes more" rather than quoting the average. Players who made fewer than 20 moves missed by clearly more (worst 26, in a 16-move game), so for them the app says "Game too short for a Chess.com-style estimate" instead. Lichess's method is 5–10 points away, mainly because its harmonic mean punishes a single blunder much harder. The estimate is only shown where it was tested: Chess.com ratings 600–2500, at least 20 moves by the player, and the default engine settings. The coefficients and valid ranges live in [`src/config/chessComEstimate.json`](src/config/chessComEstimate.json), and the fitting scripts are in `validation/` (see the report).

### Move classification

Each move is judged by how much win% the mover lost compared with the engine's best move. The **Inaccuracy / Mistake / Blunder** labels follow Lichess's rules ([`Advice.scala`](https://github.com/lichess-org/lila/blob/master/modules/tree/src/main/Advice.scala)) exactly, so Cherry's counts can be checked against Lichess:

| Label | Rule |
|---|---|
| **Book** | The position after the move is in the [Lichess opening dataset](https://github.com/lichess-org/chess-openings), and every earlier move was book too (positions are matched, so transpositions count) |
| **Best** | The engine's top move, or less than 0.5% lost |
| **Excellent** | Less than 2% lost |
| **Good** | Less than 5% lost |
| **Inaccuracy** | Winning chances drop by 0.1 or more (5 win%) |
| **Mistake** | Drop of 0.2 or more (10 win%) |
| **Blunder** | Drop of 0.3 or more (15 win%) |
| **Miss** | Would be an Inaccuracy or Mistake, but the opponent had just made a Mistake or Blunder and you had at least 60% (you didn't punish it), or you had a forced mate and lost it. A Blunder stays a Blunder |
| **Great** | The engine's top move, when the second-best move is at least 10% worse and doesn't still keep 80%: the only good move. Recaptures and mate-in-one don't count |
| **Brilliant** | Within 2% of best, gives up at least 2 pawns' worth of material, leaves you at 50% or better, and you weren't already winning with any move |

Details that matter:

- **The engine's top move is never judged.** If the eval wobbles a little between searches, the best move is still Best, as on Lichess.
- **Judgments use uncapped centipawns,** as on Lichess. Going from +30 to +7 is an inaccuracy, even though both are "winning".
- **Mates have their own rules.** Losing a forced mate is an Inaccuracy, Mistake or Blunder depending on how much advantage is left (more than 9.99, more than 7, or less). Walking into a mate is judged by how bad the position already was.
- **Sacrifices are detected with static exchange evaluation (SEE),** using legal moves only, so pins and checks count. A move is a sacrifice when the opponent can win material that wasn't already hanging before the move, after crediting what the move itself captured or promoted to. So a piece that was lost anyway (a desperado), or the second piece of a fork, doesn't count.
- Every threshold is in [`src/core/classify/thresholds.ts`](src/core/classify/thresholds.ts).

Chess.com's exact rules are private. Cherry matches Lichess's published method and uses Chess.com-style bands on top. Brilliant, Great and Miss are reasonable rules rather than copies of Chess.com's.

## Validation

Correctness matters more than looks here, so Cherry is checked against real games (full tables and explanations in [`validation/REPORT.md`](validation/REPORT.md)):

| Check | Result |
|---|---|
| Lichess's own evals through Cherry's maths (18 games, 36 players) | Accuracy matches Lichess for **35/36** players after rounding (36/36 with Lichess's stored start eval), and all **222/222** Lichess judgments are reproduced with the same severity |
| Cherry's engine vs Lichess's analysis (Lite, depth 16, one line + targeted second-best) | Accuracy differs by **2.5** points on average over the 18 games (2.2 over a larger set of 66), with little bias (+0.5). Inaccuracies/mistakes/blunders total 95/43/81 against Lichess's 100/37/85 |
| Same, with Lichess's own engine settings (Full, 1M nodes) | Titled games within **0.7** points; inaccuracy and blunder totals identical to Lichess (100 and 85). Club games read about 2.6 low because Stockfish 19 scales big advantages differently from Lichess's older engine |
| Cherry vs Chess.com accuracy (25 reviewed games) | r = 0.69 and no overall bias, but large gaps when a player made one disastrous move: Lichess's harmonic mean punishes that much harder than Chess.com does |
| Chess.com-style estimate (355 reviewed games, ratings 600–2500) | About **3 points** from Chess.com on average in every rating band, tested on players the fit never saw; 80% of results within 5 points, 90% within 7; hidden below 20 moves per player |
| Determinism | Re-running the same games gives identical numbers, whatever the number of parallel engines |
| Final search: one line + targeted second-best vs two lines everywhere | About a third faster. On the small set every measure was slightly worse (accuracy gap to Lichess 2.14 → 2.49), so it was tested properly: on 66 Lichess games and the 360-game sample, with a paired bootstrap noise margin, nothing was worse beyond noise except one rating band of the estimate, and a re-test of that band on 164 new players, with the rule fixed in advance, showed no difference (+0.02, interval −0.31 to +0.31). Adopted |

Reproduce it with:

```bash
npx tsx validation/discoverLichess.ts        # find public games Lichess has analysed
npx tsx validation/fetchChessCom.ts <name>   # download a Chess.com player's recent games
npm run validate -- --chesscom-user <name>   # analyse everything (see validation/run.ts for options)
npx tsx validation/report.ts                 # write validation/REPORT.md
```

There are also about 130 unit tests covering mate scores, checkmate and stalemate, promotion and underpromotion, castling, en passant, custom FEN starts (including Black to move first), PGNs with comments, NAGs and nested variations, multi-game files, impossible positions, the UCI protocol, and two real Lichess games whose accuracy and judgments Cherry must reproduce move by move.

## Credits and license

- [Stockfish](https://stockfishchess.org/) and the [stockfish.js](https://github.com/nmrugg/stockfish.js) WebAssembly build (GPL-3.0)
- [Lichess](https://lichess.org): the win%, accuracy and judgment formulas ([lila](https://github.com/lichess-org/lila), AGPL-3.0; the formulas are reimplemented here) and the [chess-openings](https://github.com/lichess-org/chess-openings) dataset (CC0)
- [chess.js](https://github.com/jhlywa/chess.js) for rules and PGN parsing, [react-chessboard](https://github.com/Clariity/react-chessboard) for the board
- The chess pieces are the "cburnett" set by [Colin M.L. Burnett](https://en.wikipedia.org/wiki/User:Cburnett), bundled with react-chessboard. They're offered under GFDL, CC BY-SA 3.0, BSD or GPL 2+, and Cherry uses them under **GPL 2 or later** ([source](https://commons.wikimedia.org/wiki/File:Chess_klt45.svg))
- Fonts: [Fraunces](https://github.com/undercasetype/Fraunces) by Undercase Type and [Figtree](https://github.com/erikdkennedy/figtree) by Erik Kennedy, both under the SIL Open Font License 1.1, self-hosted via [Fontsource](https://fontsource.org). The wordmark is Fraunces Italic, converted to an outline
- The Chess.com and Lichess public APIs for importing games
- Move sounds are Cherry's own, synthesised in the browser with the Web Audio API ([src/ui/sound.ts](src/ui/sound.ts)); no audio files or samples are used

Cherry is licensed under the **GNU General Public License v3.0** (see [LICENSE](LICENSE)), because it ships Stockfish.
