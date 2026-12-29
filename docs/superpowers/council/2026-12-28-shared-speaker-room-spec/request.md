# Request and evidence packet

Stage: spec. Inspected revision: dev at be9627c. The repository has no application code on dev; main and v1.2.0 are a deliberately discarded predecessor, reference only.

## Product Owner decisions (stated or explicitly approved)

- Start fresh. The old app was many small parts, hard to deploy, update or handle. Build foundation, main feature, good architecture for later.
- People in the same physical room; one owns a speaker; others join and queue songs; all listen together. Anyone with a speaker can start a room.
- YouTube is the only source. Google sign-in for everyone. One shared QR/code per room; identity comes from sign-in.
- Guests add songs, vote to skip. Max 5 waiting songs per person, sixth refused, order added. Auto queue on by default, based on YouTube mixes of played songs.
- Timed Skip/Keep vote exactly as in section 7.7 steps 1-6 and the 5-minute opener limit.
- Activity log visible to everyone in the room.
- Room logic and pages on Cloudflare; guests use web only; owner runs a player with yt-dlp that serves search for the room.
- Player approach A: background Linux player, mpv + yt-dlp, headless supported, audio only. Linux first.
- Must fit Cloudflare's free plan first. Audience: people the PO knows. 20 open rooms cap and usage budget approved.

Items marked (call) in the spec are designer choices not yet approved by the PO; challenge them freely.

## Accepted residuals (closed)

- R1: playing YouTube audio outside its own player breaches YouTube's terms; breakage expected.
- R2: all rooms share one free allowance; exhaustion stops every room until 00:00 UTC.
- R3: someone holding the code may join from elsewhere.
- R4: search and auto queue depend on the owner's player being online.

## Evidence

- Cloudflare docs (developers.cloudflare.com/durable-objects/platform/pricing, read 2026-12-28): Free plan 100k requests/day, 13,000 GB-s/day, 5M rows read/day, 100k rows written/day; incoming WebSocket messages billed 20:1; outgoing free; hibernating objects not billed duration; setAlarm is one row written. Workers free: 100k requests/day, 10 ms CPU per request; static assets free.
- yt-dlp README: full YouTube support requires a JavaScript runtime (deno recommended) and yt-dlp-ejs; nightly channel is recommended; standalone Linux x86_64 and aarch64 binaries self-update.
- Not tested: yt-dlp + mpv on a real machine; the usage estimates are a model, not a measurement.

## Correction after round 1 (coordinator omission)

The PO explicitly approved, in a playback message ("things that I did not mention is approved"): the owner can skip, pause, reorder and remove anything; guests can remove their own songs; songs play in order added; auto songs give way to people's songs; if the owner's app closes the room stays a few hours and then disappears; an unplayable song is skipped and the room told why. A guest directly skipping their own *playing* song is a designer (call), not PO-approved.
