Node v24.13.0 · win32/x64
Corpus: 149 expressions

| Stage                        |       p50 |       p95 |       p99 |       max |
| ---------------------------- | --------- | --------- | --------- | --------- |
| scan                         |      1 µs |      4 µs |      7 µs |    736 µs |
| scan + normalize             |      3 µs |      7 µs |     12 µs |    770 µs |
| … + parse                    |      4 µs |     12 µs |     27 µs |   2.28 ms |
| … + validate                 |      4 µs |     10 µs |     20 µs |   2.17 ms |
| full compile                 |      7 µs |     18 µs |     35 µs |   1.19 ms |
| emit only (from parsed)      |      5 µs |     13 µs |     24 µs |   2.42 ms |
| KaTeX render (uncached)      |     46 µs |    161 µs |    300 µs |    902 µs |
| worker round trip            |     46 µs |     87 µs |    292 µs |  96.98 ms |

Typing the reference expression character by character:
  3200 keystrokes in 61 ms
  per keystroke — p50 13 µs, p95 37 µs, max 1.09 ms

Heap retained by 2980 compile results: 3731 KB
  ≈ 1.25 KB per compiled expression

Worker decision:
  full compile p95      18 µs
  worker round trip p50 46 µs
  → Compile is 2.6× FASTER than a round trip. A worker would add latency. Staying on the main thread.