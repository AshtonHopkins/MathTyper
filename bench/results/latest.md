Node v24.13.0 · win32/x64
Corpus: 131 expressions

| Stage                        |       p50 |       p95 |       p99 |       max |
| ---------------------------- | --------- | --------- | --------- | --------- |
| scan                         |      1 µs |      3 µs |      5 µs |    387 µs |
| scan + normalize             |      2 µs |      4 µs |      7 µs |    328 µs |
| … + parse                    |      2 µs |      6 µs |     11 µs |    500 µs |
| … + validate                 |      2 µs |      6 µs |      9 µs |   1.78 ms |
| full compile                 |      4 µs |     10 µs |     17 µs |   1.20 ms |
| emit only (from parsed)      |      3 µs |      7 µs |     13 µs |    365 µs |
| KaTeX render (uncached)      |     31 µs |     97 µs |    193 µs |   3.00 ms |
| worker round trip            |     35 µs |     61 µs |    172 µs |  33.12 ms |

Typing the reference expression character by character:
  3200 keystrokes in 27 ms
  per keystroke — p50 7 µs, p95 15 µs, max 436 µs

Heap retained by 2620 compile results: 3254 KB
  ≈ 1.24 KB per compiled expression

Worker decision:
  full compile p95      10 µs
  worker round trip p50 35 µs
  → Compile is 3.7× FASTER than a round trip. A worker would add latency. Staying on the main thread.