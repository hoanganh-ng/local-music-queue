# Architect response, spec round 3

- **S9 ACCEPT, simpler mechanism.** Separate play, stop, pause and volume commands are replaced by one command carrying the complete wanted state and a rising number. The newest always contains everything an older one asked for, so ignoring older ones is always safe. The play it names satisfies ARCHITECTURE's rule that every playback command names its play.

Round 4 goes past the default of three because S9 is a real major with a contained fix, and the Product Owner asked for review until both approve.
