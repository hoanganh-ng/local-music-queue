# Page design: Mueue

**Date:** 2026-12-31
**Status:** Approved by the Product Owner on 2026-12-31

How the Home, Room and Big screen pages look and work, and the order they are built in. The [room design](2026-12-28-shared-speaker-room-design.md) stays the only source of product behaviour. Items marked **(call)** were chosen by the designer and may be changed at review.

The approved mockups are in [2026-12-31-page-design](2026-12-31-page-design/): [logo](2026-12-31-page-design/logo.html), [Home](2026-12-31-page-design/home.html), [Room](2026-12-31-page-design/room.html), [sleeping rooms](2026-12-31-page-design/sleeping.html) and [Big screen](2026-12-31-page-design/big-screen.html). Open them in a browser; the dark bar at the top switches states and is not part of the page. They settle layout, sizes, colours, wording and motion. Where this text differs from a mockup, this text wins. They are pictures of the result, not code to copy: they skip escaping, use sample songs and load fonts from Google.

## 1. Intent

The app works but its pages are plain. The first real use is an office: people sit at laptops, mostly listen, open a tab to add a song and leave. Few stay to watch.

So the pages must make one short visit easy and pleasant: see what is playing, add a song, go back to work.

## 2. Goals, non-goals and anti-goals

**Goals**
- Laptop first. Phones work fully, with their own layout.
- Adding a song is always in reach, without scrolling.
- The page feels like the music: its colours come from the current song's picture.
- Everything stays readable whatever the picture, in light and dark.
- The office gets the new look early, before every feature exists.

**Non-goals**
- New product rules.
- Settings for theme or colours. Light and dark follow the device.
- A new web address, or new names for the repository, the Worker or the Google sign-in client.

**It has failed if**
- a page shows a button that does nothing yet;
- the search results mix visually with the queue behind them, which the Product Owner rejected;
- a rule moves from the room into a page.

## 3. Approaches

**Order of work**

| Approach | Trade-off |
|---|---|
| **A. New look first for what works today, then each missing feature with its finished screen (chosen by the Product Owner)** | The office sees the new look soonest, and nothing is built twice. The Room page starts emptier than its mockup and is edited several times. |
| B. All features on plain pages, then the look | The look is applied once, but every control is built twice and plain pages stay longest. |
| C. Everything in one release | Matches the mockups from the first day, but nothing is usable until the end and it is the hardest to review. |

**Styling (call).** Plain CSS and our own Preact components. A ready-made component kit would work against this look and add weight. A utility framework would add a tool for three pages.

## 4. Order of building

| Part | Contains | Before it starts |
|---|---|---|
| **1. The look** | Section 6 | This design approved |
| **2. Remaining features**, one group at a time | Section 7 | The parked usage test has been run on the real account |
| **3. Big screen** | Section 8 | A short technical design, see section 8 |

After group 4 of part 2 the player's installer comes first, and the Big screen waits until the office has a TV: see section 11 of the room design.

Each part, and each group in part 2, gets its own plan and its own pull request, and is usable when merged. The first plan covers part 1 only.

## 5. Shared look

**Name and logo.** The product is called **Mueue** on its pages. In the logo the middle "e" is a music note, drawn to the same height and stroke width as the letters. The letters use the text colour; the note uses the song's colour. Screen readers hear "Mueue". The logo leads to Home, except on the Big screen. **(call)** The browser tab icon is the note alone, in a simpler and bolder version that stays clear at 16 pixels. It is [drawn here](2026-12-31-page-design/icon.svg), white on teal; the logo mockup still shows the full note. The Product Owner sees it with the plan for part 1. **(call)**

mueue.com is an existing film and TV watchlist app. The Product Owner chose the name knowing this. It must be looked at again before any public launch.

**Letters.** Bricolage Grotesque for headings, codes and the logo; Nunito Sans for everything else. Both are open fonts, include Vietnamese, and are served from our own site. **(call)**

**Shapes and motion.** Large rounded shapes. Buttons turn squarer while pressed. Songs slide to their new place and new ones pop in. Background colours fade when the song changes. With "reduce motion" set on the device, nothing slides, pops or fades.

**Spacing.** Asked for by the Product Owner on 2027-01-01. Gaps and padding come from one scale: 4, 8, 12, 16, 24, 32 and 48 pixels. Where a mockup shows another number, the nearest step of the scale is used. **(call)**
- What belongs together is closer than what does not: inside a group the gap is smaller than the gap around it.
- One screen uses mainly three steps: 8 within a group, 16 inside a box, 24 between groups. Other steps need a reason.
- Padding follows the letters: larger text gets a larger step, and the sides get at least as much as top and bottom.
- Heights are whole multiples of 4, and things in one column start at the same edge.
- Lines, outlines and the small moves that centre a drawing by eye are not gaps, and are exempt.

**Shadows.** Asked for by the Product Owner on 2027-01-01, and approved with pictures on 2027-01-02. One light for the whole page: every shadow falls straight down. There are three heights, and no other shadow. The blur is twice the fall, and what floats higher has a lighter shadow.

| Height | Falls and blurs | What |
|---|---|---|
| Card | 4 and 8 pixels | The song's picture, the record on the tabs, the phone's Activity tab |
| Menu | 12 and 24 pixels | The open dock, the phone's menu, the results |
| Dialog | 24 and 48 pixels | Dialogs, the phone's Activity drawer |

Rings and outlines are not shadows, and are exempt.

**Less text.** Asked for by the Product Owner after using part 1, and approved with the Room mockup, which shows it. On 2027-01-01 they asked for it again: an icon that carries the meaning is preferred to words on a button. Every screen follows it.

| Buttons | Look |
|---|---|
| Search, add, added, close the results, pause, resume, move up, move down, remove | Icon only |
| **Volume**, from group 4 on | An icon that opens to its slider, see group 4 |
| **Vote to skip**, the owner's **Skip**, **Show older** | An icon that opens to show its words under a mouse or with the keyboard's focus |
| **Invite**, **End room** | Until group 4, as the row above. From then on in the dock on laptops, which shows their words when it opens, and with words in the menu on phones |
| The **Skip** and **Keep** votes, answers in dialogs, everything on Home | Icon and words, or words |

- An icon stands alone only if it is widely known, or if pressing it opens something that explains itself. Touch screens have no hover, so nothing may depend on it.
- **Vote to skip** has the usual skip sign, as the owner's **Skip** has. Chosen by the Product Owner on 2027-01-02 in place of a thumb down, after looking at drawings of a hand and of the logo's note. Nobody sees both: a guest has only **Vote to skip**, and the owner only **Skip**.
- In the vote, the two sides say **Skip** and **Keep** in words, without icons, under the question "Skip this song?". Icons there confused the Product Owner.
- Auto queue is the sign for "endless", two joined loops, wherever it appears. **(call)**
- Every icon-only button has a spoken name, and its name as a tooltip unless it opens to show it. When one opens, nothing moves under the mouse.

**Colour from the song**
- The page reads the small YouTube picture of the current song (`https://i.ytimg.com/vi/<video ID>/mqdefault.jpg`), finds its strongest colour, and uses only the hue and a capped strength. The method is in the Room mockup, functions `theme` and `colourOf`.
- Lightness is fixed in the style sheet, never taken from the picture. That is what keeps text readable.
- With no current song, or if the picture cannot be read, the page uses its own teal: hue 195, strength 0.07. Home always does.
- A late picture of an earlier song never changes the colours.

**Readable.** Text has a contrast of at least 4.5 to 1 against what is behind it, and the edges of fields, sliders and switches, and icons that stand alone, at least 3 to 1. Buttons with a readable label need no visible edge, as in the mockups. **(call)** This holds for every hue and strength the method can give, in light and dark.

**Usable by everyone.** Everything works with a keyboard and shows where the focus is. Icon-only buttons have a spoken name. Buttons and fields are at least 44 pixels high. Changes in state are announced once, as today.

**Sizes to support.** Laptop 1366 by 768 is the reference. Also 1920 by 1080, and phones from 360 pixels wide. At 860 pixels and below the page becomes one column. Current Chrome, Edge, Firefox and Safari. **(call)**

**Pictures and the security header.** Pictures load straight from YouTube, so the pages' `Content-Security-Policy` allows images from our own site and `https://i.ytimg.com`, and nothing else new. YouTube therefore sees each visitor's internet address and, because the page reads the picture's colours, our site's address. It is not told the room or the person. **(call)** Passing pictures through our own cloud would hide both, but would use the free allowance. If a picture does not load, its space keeps a plain colour. The current song's large picture is shown in YouTube's common size first, and then in its sharp size if the video has one.

## 6. Part 1: the look

Only what works today. Controls that belong to part 2 are absent, not greyed out.

### Home

Two panels: joining on the left, the speaker on the right. On phones, joining comes first.

| Situation | Joining panel | Speaker panel |
|---|---|---|
| Signed out | Room code field | "Have a speaker?" and **Continue with Google** |
| This browser remembers a room | Adds **Back to your last room** with its name, or its code if it has none; the field says "Another room's code" | |
| Signed in, no speaker | | Three steps and the pairing code field |
| One speaker or more | | A card for each, see group 6 in section 7 |
| Own room open | Leaves out "Back" if it is the same room | **Open** on its card |
| Own room sleeping | The same | **Wake** on its card |
| Service full | | A note under the cards |

- A room code can be typed before signing in. The person then signs in and lands in the room.
- **A refused code brings the person back to Home**, with the code still in the field and the reason under it. This also covers an invite link to a room that has ended, and too many wrong codes. Today it opens a separate page. **(call)** A connection problem is not a refused code: it keeps its own message and **Try again**.
- "Last room" is the one this browser opened most recently. It is forgotten when it turns out to have ended, and all are forgotten on signing out, as today.
- Opening an invite link while signed out shows one panel: "Join room K7PX4M", **Continue with Google**, and one line saying that name and picture are kept and email is not.
- In a chat app's built-in browser, that panel instead asks the person to open the link in their normal browser, with **Copy link**. The room design already asks for this (7.1). It is in part 1 because links are shared in chat and it needs only the page. Home does the same in place of its Google button. The page looks for the general signs of a built-in browser as well as the names of common chat apps. If it cannot tell, it shows the normal sign-in. **(call)**

**Home needs more from the cloud.** The answer about the person's speaker must also say whether a player that is waiting is connected, and the code of the open room. Home says nothing about the speaker of an open room being online; the Room page does.

Home asks again when the person returns to the tab and when they press **Check again**. It does not keep asking on a timer, which would use up the free allowance all day. **(call)** The mockup was changed to match.

### Room

Laptop: a bar at the top with the logo, room code, adding field and **Invite**. Below it, the current song on the left, which stays in place, and the queue on the right.

| Element | In part 1 |
|---|---|
| Current song | Picture, title, channel, who added it, progress bar and times |
| Starting | The same, with "Starting" in place of the elapsed time, and the bar at rest |
| Adding | Label "Add a song", hint "Paste a YouTube link", button **Find**. Part 2 changes the hint and the name, see section 7 |
| Result | The song with **Add**, then "Added, 3rd in line" |
| Queue | "Up next", with the next song larger. Who added each. "You have 1 of 5 waiting" |
| Invite | A dialog with the room code and **Copy link**, without a QR code |
| Owner | **End room** at the bottom, with a confirmation |

- **Results panel:** opens under the field at exactly the field's width, on a raised surface with a border. The queue behind it fades and cannot be used. It closes with **Close**, Escape or a click anywhere outside.
- A link that cannot be used, or no answer from the speaker, is explained in the same panel.
- **Progress** is worked out in the page from the position and time the room already sends, between zero and the song's length. It stands still while starting or paused. Without a known length, only the elapsed time shows. So that a computer with a wrong clock shows the right time, the cloud sends its own time once, in the first message of each connection. It is not part of the room's view, because a changing view would be sent to everyone at every event. **(call)**
- **The number waiting and the limit come from the room**, as a small addition to its view. The page does not know the number 5. At the limit, **Add** is switched off and the page says why. The room still refuses by itself.
- **Phone:** the current song becomes a compact card, and the queue follows it.

States: playing, starting, nothing playing, speaker offline, connection lost, and stopped after 3 failures. In the last one the owner is told to check the player, end the room and start a new one, because **Resume** comes in part 2. Warnings are a strip across the full width, above both halves.

**Nothing playing** is one screen, whether no song has played yet or the songs have run out. It says "Pick a song" and "The speaker is ready. Whatever you add plays right away", instead of the mockup's "Pick the first song". Without auto queue, running out will be common in part 1. **(call)** With the speaker offline and songs waiting, it says "Waiting for the speaker" instead.

Not drawn, so built in the same one-panel layout as the invite page **(call)**: connecting, "The room has ended", "You are not in this room", and connection problems before the room is shown. Each has a way back to Home.

Left out until part 2: search by words, remove, reorder, skip and votes, pause, volume, auto queue and its line under the queue, and activity.

### Part 1 is done when

- the Product Owner has used it on the real address: signed in, started a room, joined from another laptop and a phone, added a song and watched the colours follow it;
- the checks in section 9 pass;
- diagrams that show what pages load are updated.

## 7. Part 2: remaining features

The Room mockup shows the layout of group 4. Groups 1 to 3 use the layout of section 6.

The room rules for all of these exist. What is missing is their messages, their screens and, for auto queue, the player's search for similar songs.

| Group | Contains |
|---|---|
| 1. Finding and arranging | Search by words, remove, reorder |
| 2. Playback and votes | Skip vote, direct skip, pause, resume, volume |
| 3. Music without people | Auto queue and its switch |
| 4. New layout and activity | The Room page arranged again, and the activity chat |
| 5. Owner and invite | QR code in **Invite**, unpair |
| 6. Names and several speakers | A name for each speaker, and choosing which one plays |

**1. Finding and arranging**
- The adding field takes words or a link, with the hint "Search or paste a link" and the button **Search**. Up to 10 results. After **Add** the plus turns into a check, and a moment later the results close by themselves. They stay open while another song is being added, or to say why one was refused.
- Someone without a free slot cannot search: the field is off and says "You have 5 songs waiting". It is on again as soon as one of their songs plays or is removed.
- The cloud decides whether the text is a link: one piece of text with `://` in it, or beginning with a YouTube address. Everything else is words. A link that names no song is refused as today, never searched for. **(call)**
- Remove shows only on songs the room says this person may remove. It acts at once, without a question. **(call)**
- The owner reorders with up and down arrows. Remove stands apart from them, so it is not pressed by mistake.
- After a move the focus stays on the same arrow. After a removal it goes to the next song's remove button, or to the heading when none is left. Both changes are announced. **(call)**
- If the room refuses, because the song has just started for example, one line above the queue says why. **(call)**

**2. Playback and votes**
- While a vote runs, the current song shrinks and the vote takes its place: 30 seconds counting down, and two blocks, **Skip** and **Keep**, that grow with their votes. The person's own choice is marked with a tick and a border, and can be changed.
- Casting a vote does not close the results panel. On phones the vote stays at the bottom of the screen.
- The owner sees the vote without voting, and has **Skip now**.
- After a vote that kept the song, the page says so with the totals. With too few guests, **Vote to skip** is off. A note says to ask the owner, but only to someone who reaches for the button: with the mouse over it, with the keyboard's focus on it, or by pressing it. Its place is kept, so nothing moves when it shows.
- A vote can also be started while the music is paused, as the room's rules already allow. **(call)**
- The volume is sent when the slider is let go, not while it moves. **(call)**
- A skip while the music is paused leaves it paused, as the room's rules say: the next song waits. The page then says "The music is paused" and offers the owner **Resume**. In the mockup, a skip also resumes; this text wins. **(call)**
- After 3 failures the owner has **Resume** on the page, and no longer needs to end the room.
- If the room refuses, one line on the music side says why, until the next action, the next song, or the end of the vote it is about. **(call)**
- When the room closes if the speaker stays away is shown from group 5 on. **(call)**

**3. Music without people**
- A line at the end of the queue says what comes after it, in a few words beside an icon. The owner's switch is on that line. The mockup shows each case: similar songs, no song to go by yet, none found, resting, and the music stops. **(call)**
- An auto pick in the queue says "picked automatically". The owner can remove it, and the room picks another.
- The 3-hour rest from the room design (7.6) stays. In an office it could stop the music on a quiet afternoon, and opening the page starts it again. Look at it again after the first weeks of real use. **(call)**

**4. New layout and activity**

Asked for and approved by the Product Owner on 2027-01-01. It replaces the arrangement of the Room page in section 6. What the parts do stays the same.

*Laptop*
- **A dock on the left edge** holds the logo, which leads to Home, **Invite**, and at the bottom, apart from it, the owner's **End room**. Closed, it shows the note and the icons. It opens under the mouse or with the keyboard's focus, and then shows the whole logo and the words. It opens over the page, so nothing moves. Without a mouse it stays closed: pressing an icon opens a dialog that explains itself.
- **The song's side has most of the window,** asked for and approved by the Product Owner on 2027-01-02. The right side is 40% of the page, but at least 560 and at most 720 pixels wide; in windows too narrow for that it has 57%. The song's picture grows with the window's height. While a vote runs, the song and the vote keep their width.
- **The room** stands at the top of the song's side, in the middle, whether or not a song plays: its name, such as "IT". Without a name it says "Room K7PX4M".
- **The adding field** is at the top of the right side, above the tabs, because adding is possible from both. It is exactly as wide as what is below it, and the results open under it.
- **Two tabs, Queue and Activity.** A record with the song's picture lies on the open tab and rolls to the other one when it is chosen. It turns while music plays and rests when it does not. Activity has a dot when someone else did something new. **(call)**
- The page fills the window and does not scroll as a whole. Only the open tab scrolls.

*Phone*
- **Header:** the logo on the left, the room's name or code in the middle, and a button with three dots on the right. It opens a menu with **Invite people** and, for the owner, **End room**.
- **The adding field stays at the bottom**, above the phone's own bar. Results open upwards from it. A running vote stands just above it.
- **The song:** large picture, title, progress, controls.
- The queue follows the song. Activity waits behind the right edge.

*Both*
- **Controls:** pause in the middle and largest, sound on its left, skip on its right, under the progress bar. Known players put play in the middle, and people complained when one moved it to the side. A guest has **Vote to skip** in the middle.
- **Sound is a round icon like skip.** On a laptop it opens to its slider under the mouse or with the keyboard's focus, away from pause, so nothing else moves. In windows of 1180 pixels and narrower there is no room for that: a press opens a wide slider over the controls, and a press elsewhere closes it.

*Activity*
- **Activity looks like a chat,** asked for by the Product Owner on 2027-01-01. What a person did is a message from them, in words, with the song's picture: other people on the left with the first letter of their name in a circle, the reader's own on the right. What the room did is a plain line in the middle. The newest is at the bottom. There is no field to write in.
- On a laptop it has its own tab beside the queue. It shows the latest 50 lines, with older ones on request.
- On phones it waits behind the right edge. A small tab on that edge opens it, by a tap or by pulling it out, and has a dot when someone else did something new. It closes with a swipe to the right, **Close** or a tap beside it. A swipe from the bare edge is not used, because phones use it to go back or forward. The tab is away while a vote runs or results are open. **(call)**
- The time of day stands above the first line, and wherever 10 minutes passed between two lines. **(call)**
- Activity is never read out by itself. It would interrupt at every song. **(call)**

**5. Owner and invite**
- Unpairing asks first, and says that the room on that speaker, open or sleeping, is gone for good, with its songs and its link.
- The QR code holds the invite link.
- It stands in the **Invite** window, for the owner and for guests, above the room code. The window says "Scan this, or share the link. Nothing to install."
- **It looks like Mueue.** Asked for and chosen by the Product Owner on 2027-01-02 from four drawings: neighbouring squares flow together into rounded shapes, the three corner marks are rounded, and a disc with the note stands in the middle. All of it is in a dark version of the song's colour, on a white field in the light and the dark look, because some phones do not read a light code on a dark field. It carries enough spare information to be read although the disc covers its middle.
- It is 328 pixels wide at most, larger than in the mockup. People hold their phone close to scan it, so reading from far away is not needed. In a low or narrow window it shrinks so that the window fits without scrolling. On a phone held sideways it stands beside the rest. **(call)**
- It is drawn on the page itself. The link is not sent to any other service to make a picture of it.
- Screen readers hear "QR code with the invite link". The code and **Copy link** stay for everyone who cannot scan.
- With the speaker offline, the owner's warning says when the room falls asleep: "Check that its computer is on and connected. The room falls asleep on Tuesday at 18:40 if it stays away." On the last day it leaves the day out. This replaces "if it stays away too long". Guests do not see the time, because they can do nothing about it. **(call)**

**6. Names and several speakers**

Asked for by the Product Owner on 2027-01-02. The Home mockup shows every state.

- **Every speaker has a card:** its name, what it is doing, one button, and three dots with **Rename** and **Unpair**. With one speaker it is the same card. **(call)**
- A card says "Ready", "Room open", "Not connected" or "Looking for it…". Its button is **Start**, or **Open** while its room is open. A speaker that is not connected has **Start** switched off, and the line above the cards says what to check, with **Check again**.
- While one room is open, its **Open** is the strong button and the other cards have a quieter **Start**. That one asks first: "Start Living room? The room at IT goes to sleep. Its songs are kept." If the new room then cannot start, a line under the cards says "The room at IT is asleep, but Living room could not start. Try again."
- **A speaker with a sleeping room** says "Sleeping", with a small moon, or "Sleeping, not connected". Its button is **Wake** in place of **Start**, and asks in the same way. Its three dots begin with **View room**, which opens the page of the sleeping room and starts nothing. Nothing tells how many songs wait. **(call)**
- **Right after pairing, one window asks for the name.** **Not now** leaves it out. The card of a speaker without a name says "Speaker", and "Room K7PX4M" in place of "Room open". With two or more of them they are "Speaker 1", "Speaker 2" and so on, in the order they were paired, on Home and in its questions only. **(call)**
- **Add a speaker** shows the three steps and the pairing code field. **Cancel** goes back to the cards. Nothing ends.
- In the room, the owner has a small pencil beside the name on a laptop, and **Rename** in the phone's menu. Everyone sees a new name at once.
- **Back to your last room** on Home says the name that the room had when this browser last showed it. Asked for by the Product Owner on 2027-01-02.
- **Invite** says "Invite people to IT", and keeps the code, the QR code and the link.
- **The page of a sleeping room** is one panel: "IT is sleeping", how many songs are kept and until when, and for its owner **Wake room** and **End room**, which asks first. Others read whom to ask. Someone who was never in it reads "This room is sleeping", and is not asked for another code. The [sleeping rooms mockup](2026-12-31-page-design/sleeping.html) shows every state; what it shows about hosts and requests is not built yet.
- When an open room falls asleep or wakes, pages in it change by themselves.
- A name too long for its place ends in "…" in the room, and takes more lines on a card. **(call)**

**The room must also tell pages** how many skip votes are needed, the result and totals of the last vote on this play, when the room falls asleep if the speaker stays away, and whether auto queue is resting. Pages never work these out.

Work on the player without a screen, such as resuming mid-song and restarting a crashed browser, stays in the build order of the room design and is not part of this document.

## 8. Part 3: Big screen

For a TV or a spare monitor, read from across the room. Read-only.

- Dark by default, whatever the device is set to. A light version exists; how it is chosen is left to part 3.
- **Left:** the picture in 16:9, title, channel, who added it, progress bar.
- **Right:** the next 3 songs and how many more are waiting. Below them, the joining card: QR code, room code, address.
- A running vote takes the place of the queue. The joining card stays and says "Scan to vote".
- Paused, speaker offline and connection lost are one clear line under the song.
- With nothing playing, the QR code becomes the main thing.
- Text grows with the screen, so 1366 by 768 and 1920 by 1080 show the same picture.

**Decided in part 3, before building.** The room design wants YouTube's own player visible on this page when the player shows it, without the music depending on that window. How to do that is a technical question with its own risks, so part 3 starts with a short design for it. That design also covers the view-only link. When the page is opened from the owner's own browser, the left side shows the song's still picture.

**The room must also tell the Big screen** how many songs are waiting in total and whether auto queue is resting.

The QR code must scan from the seats furthest from the screen, on the real screen.

## 9. Checks

**Automated**
- The colour method: known pictures give the expected hue; a grey one does not fail.
- Contrast: every hue, with strength from zero to the cap, in light and dark, meets section 5.
- Page journeys: the existing ones, adjusted, plus coming back to the last room, a refused code returning to Home, an invite link opened in a chat app's browser, closing the results panel in each way, progress standing still while starting, and progress on a computer whose clock is wrong.
- Cloud: what Home is told when the speaker is connected, not connected and in a room; the number waiting and the limit in the room's view.
- Tests never load anything from YouTube.

**By hand, for each part**
- Every state at the sizes in section 5, in light and dark, compared with the mockup.
- The whole visit with only a keyboard, once with a screen reader, and once with "reduce motion".
- Colours with at least 10 real songs, including a black and white picture.
- In group 4, on a real iPhone: the adding field at the bottom while the keyboard opens and closes, and while the page scrolls. iOS has known faults there.
- In part 1, an invite link opened from Telegram, which the office uses, on a laptop and on a phone.
- No errors about blocked content in the browser's console on the real address.

Record the results in `docs/checks/`.

## 10. Changes to approved documents

Approved together with this document and made in the same branch.

1. **Room design, section 8:** the Room page is laptop first instead of phone first, and the visual style is settled here.
2. **Room design, section 11:** the look comes right after the first song, features arrive with their finished screens, and the usage test runs before those features.

Added on 2026-12-31, with the plan for the first group of part 2:

3. **Room design, section 7.5:** a search leaves out what cannot be added, and has a longest text.

Added on 2027-01-02, with the plan for group 6 of part 2:

4. **Room design, sections 7.2 to 7.4:** several paired players for one account, and a name for each.

## 11. Left to the builder

File layout, component names, how style sheets are split, message shapes, how the QR code is made, and small wording changes that keep the meaning, within `docs/CONVENTIONS.md` and `docs/ARCHITECTURE.md`. A new runtime dependency needs a reason in its pull request.
