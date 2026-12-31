# Song length check, 2026-12-31

**Machine:** Ubuntu, x86_64, home connection. Brave (snap package) and Google Chrome, new profiles, signed out, silent.

**Result:** YouTube stops a song within a minute when the browser is headless or has a debugging pipe. In an ordinary window without the pipe, songs play to the end.

**Decision:** the Product Owner chose an ordinary window everywhere, on a screen in memory (`Xvfb`) where there is no monitor.

## What stops a song

| Browser | Result |
|---|---|
| Brave, headless, with the pipe | Fails after about 45 seconds |
| Brave, headless, without the pipe | Fails after 50 to 60 seconds |
| Brave, window, with the pipe | Fails after about 45 to 55 seconds, on a real monitor too |
| Chrome, headless, with the pipe: our page, an embedded player on another site, and youtube.com itself | Fails after about 45 to 50 seconds |
| Brave, window, without the pipe | Still playing at 150 seconds, when the test ended |

Muting, a new profile and Brave's ad blocker made no difference. In the failing setups YouTube also ignored start positions late in a song.

## The finished player, on a screen in memory

| Step | Result |
|---|---|
| Two songs in a row, 278 and 360 seconds | Both played to the end, no failure and no position report |
| A second copy starts during a song | The first stops, the second plays after 1.9 seconds, one browser remains |
| Ctrl+C | Browser and screen gone in 0.1 seconds |
| The player is killed | Browser and screen gone after 10 seconds |
| The owner's own Brave | Not touched |

## Not checked

- Real sound through this setup.
- The final player on a real monitor, and a window that is covered or minimised there.
- How long YouTube goes on allowing this.
