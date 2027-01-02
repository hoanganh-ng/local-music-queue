# Player installer check, 2027-01-02

Build step 5: the [player installer and updates](../superpowers/specs/2027-01-01-player-installer-design.md), version 0.1.0, on the Product Owner's laptop: Ubuntu 24.04, x86_64, Brave from the snap store.

**Result:** works, and is live. Three checks by hand are open, listed at the end.

## Installing

| Check | Result |
|---|---|
| Install while a hand-started player runs | Refused, nothing changed |
| First installation over the existing pairing | 23 s, still paired, the secret file unchanged |
| The line from the live website, after going live | Finds 0.1.0, still paired |

## Without a song

| Check | Result |
|---|---|
| Update, and going back | 6 s and 7 s |
| A new version that never gets ready | The old one is back by itself after 72 s; a second update meanwhile is refused |
| The terminal closed during that update | It finishes by itself |
| A damaged download | Refused, nothing changed |
| Player killed, Brave killed | Ready after 14 s and 16 s, one Brave |

## During a song

The installed player in a test room on a local copy of the cloud, with real songs from YouTube. It played into made-up sound outputs, which were recorded. The silence below is measured in that recording. Each time the same song went on from its place, and the queue was unchanged.

| Check | Silence |
|---|---|
| Update, and going back | 5 s each |
| Sound output changed | 7.5 s and 5 s |
| Player killed | 15.5 s |
| Brave killed | 18.5 s |
| Brave frozen | 63.5 s |
| A new version that never gets ready | 70.5 s |
| Everything killed in the middle of an update, then both services started as the machine would | 78 s |
| The chosen output removed | None; the sound moves to the computer's own choice |

Player and Brave frozen for about three minutes, to imitate sleep: the player started again by itself, with sound after about 18 s.

## Open

- Restarting the machine, also in the middle of an update, and music before anyone signs in. Silence is expected there: the account is not in the `audio` group, so it may use the sound hardware only while signed in.
- Real sleep and waking.
- Listening to it in the room. Only the signal was measured.

## Noted

`mueue update` says nothing while it works, which is over a minute with a version that does not start.
