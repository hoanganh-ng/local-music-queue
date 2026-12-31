# Early usage check, 2026-12-31

What one party costs of Cloudflare's daily allowance, measured on the real account with a temporary copy of the app, `music-queue-probe`. The budget is in the [room design](../superpowers/specs/2026-12-28-shared-speaker-room-design.md), section 9. The script is `apps/cloud/probe`.

**Result:** every line is within the budget. Rows written come closest, at 61%.

| Run | What happened |
|---|---|
| Party | 20 guests for 30 minutes: 20 first openings, 93 repeated ones, 5 songs looked up, added and played, 1 player reconnect |
| Crowd | 50 guests for 5 minutes, all with the page open: 50 first openings, 3 songs looked up and added |

The copy, its storage and its key were deleted afterwards. Only the real app is left on the account.

## Against the budget

Scaled from the cost of each kind of event to a party of 20 guests for 5 hours: 20 first openings, 1,180 repeated ones, 50 lookups and adds, 75 songs and 5 reconnects.

| Daily resource | Party, measured | Scaled to 5 hours | Budget | Used | If every opening were a first one |
|---|---|---|---|---|---|
| Worker requests | 259 | 2,440 | 5,000 | 49% | 3,620 (72%) |
| Durable Object requests, messages at 20 to 1 | 206 | 1,670 | 5,000 | 33% | 4,030 (81%) |
| Durable Object running time, GB-s | 0.46 | 5 | 650 | 1% | under 10 |
| Stored rows read | 949 | 10,000 | 250,000 | 4% | 11,100 (4%) |
| Stored rows written, with alarms | 295 | 3,060 | 5,000 | 61% | 4,830 (97%) |

Keep-alive messages and closed connections are counted as messages at 20 to 1. Cloudflare's count of Worker requests is the same as the script's.

## Cost of each event

| Event | Worker requests | Object requests | Rows read | Rows written |
|---|---|---|---|---|
| First opening | 3 | 3 | about 8 | 3 to 3.5 |
| Repeated opening | 2 | 1 | 7 | 2 |
| A song: looked up, added, played | 0 | under 1 | about 20 | 6 to 8 |
| Player reconnect | 1 | 1 | about 12 | about 4 |

- Openings make up most of every line. Each writes the room's record and its alarm.
- Adding a song costs the same rows with 50 pages open as with 20. Processor time was about 3 to 7 ms for each event with 20 guests and 8 ms with 50.
- The Worker used 1.6 ms of processor time for a usual request and 4.9 ms for the slowest hundredth. The limit is 10 ms.
- Both objects slept between events: in 30 minutes the Room ran for under 3 seconds.
- When a room ends, each page that closes meanwhile makes the Room tell the Registry again. It happens once for each room and costs one request for each page.

## Not covered

- Votes, searches by words, owner actions, activity pages and auto picks. From the costs above they would add roughly 650 rows written, which makes about 74% of that line. The simulated party in build step 4 measures them.
- Several rooms at the same moment, and idle players.
- Page files, which Cloudflare serves without counting them.

## Trouble during the test

This computer lost packets on the way to Cloudflare, and Node gave up on each connection after 0.25 seconds. In the party 7 of 120 openings failed for that reason, so the table is scaled from the cost of each event, not multiplied by ten. The first crowd run stopped at its start and was repeated. The script now waits 8 seconds.
