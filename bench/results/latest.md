Node v24.13.0 · win32/x64
Corpus: 131 expressions

| Stage                        |       p50 |       p95 |       p99 |       max |
| ---------------------------- | --------- | --------- | --------- | --------- |
| scan                         |      1 µs |      2 µs |      4 µs |   1.00 ms |
| scan + normalize             |      2 µs |      3 µs |      7 µs |    824 µs |
| … + parse                    |      2 µs |      7 µs |     15 µs |    449 µs |
| … + validate                 |      3 µs |      7 µs |     13 µs |    748 µs |
| full compile                 |      4 µs |      9 µs |     17 µs |    667 µs |
| emit only (from parsed)      |      3 µs |      7 µs |     14 µs |   1.18 ms |
| KaTeX render (uncached)      |     29 µs |     94 µs |    185 µs |   1.08 ms |
| worker round trip            |     35 µs |     80 µs |    180 µs |  40.58 ms |

Typing the reference expression character by character:
  3200 keystrokes in 30 ms
  per keystroke — p50 7 µs, p95 19 µs, max 417 µs

Heap for 131 retained compile results: 901 KB
  ≈ 6.9 KB per expression

Worker decision:
  full compile p95      9 µs
  worker round trip p50 35 µs
  → Compile is 4.0× FASTER than a round trip. A worker would add latency. Staying on the main thread.