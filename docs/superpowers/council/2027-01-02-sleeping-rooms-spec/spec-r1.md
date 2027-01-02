# Sleeping rooms and hosts: design

**Date:** 2027-01-02
**Status:** Written for the Product Owner's approval
**Issue:** #72

It changes the [room design](2026-12-28-shared-speaker-room-design.md) and the [page design](2026-12-31-page-design.md). Section 9 lists where. Until it is built, those two describe what exists.

Items marked **(call)** were chosen by the designer, not requested by the Product Owner. They may be changed at review.

## 1. Intent

A room belongs to a place. When people leave the office for a week, or the owner goes home and plays music there, the office room should stand still and be there when they come back: the same link, the same songs.

And the office should not need its owner in the building to have music, while the owner's music at home goes on.

## 2. Goals, non-goals and anti-goals

**Goals**
- A speaker keeps one room, with one link and one QR code, for as long as people use it.
- Going quiet, or playing somewhere else, loses nothing.
- Someone the owner agrees to can run the office room while the owner runs the one at home.

**Non-goals**
- A list of old rooms to look through. A speaker has one room.
- Notifications. Mueue sends none, so people ask each other in their own chat.
- Proving that someone is in the building. The owner's yes takes its place.
- Lasting helpers, who may wake a room without asking.

**It has failed if**
- waking the office stops the music at home;
- music starts in an empty office because of an old request;
- a sleeping room keeps one of the 20 places.

## 3. Approaches

**How a room is kept**

| | Good | Bad |
|---|---|---|
| **Each speaker keeps one room that sleeps** (chosen) | The link stays the same. Nothing to look through. Start means "go on" | To get an empty room, the owner ends it first |
| A list of archived rooms for a month | Several old rooms at once | A list of mostly empty rooms: by the time a room has gone quiet, its queue has usually been played |
| Only longer limits | Nothing to build | Quiet rooms fill the 20 places, and switching speakers still loses the songs |

**How someone else wakes it**

| | Good | Bad |
|---|---|---|
| **The owner allows each request with a button** (chosen) | The owner decides every time. Nothing to type or to pass on | The office waits until the owner looks |
| The owner passes on a code | As safe | The owner is already on the page, so copying and typing add nothing |
| The speaker says a code aloud | Needs no owner | The player must be updated, and anyone with the link could make it talk |
| A right that lasts until it is taken back | The office never waits | The Product Owner wants to be asked each time |

The Product Owner chose both on 2027-01-02.

## 4. A room's life

A room is **open**, **sleeping**, or **gone**. Each speaker has at most one.

**It falls asleep**
- after 3 days without human activity, or 3 days without its speaker. Today it ends then;
- when the person who runs it starts another speaker, after confirmation. Today that ends it too.

**While it sleeps**
- It holds none of the 20 places, and its speaker waits, as it does without a room.
- It keeps its code, and with it the link and the QR code.
- It keeps the waiting songs in their order, the activity, the people, the volume, whether auto queue is on, and what it has played.
- The song that was playing goes back to the front and starts from its beginning. It does not count against anyone's 5 waiting songs until it plays again. **(call)** An auto pick is dropped instead; the room picks a new one. **(call)**
- A running vote, searches and their results are dropped.
- Nobody can add, remove or vote. Nobody new can join: the code works, but the page says that the room is sleeping. **(call)**

**It wakes** when the owner presses **Start** on its speaker, or allows a request (section 5).
- Like any start, it needs its speaker connected and a free place. If it cannot wake, it stays asleep and loses nothing.
- It goes on from where it stopped, and the music plays, also if it had been paused. **(call)**
- Waking counts as activity, so the 3 days begin again.

**It is gone** for good, with everything it kept,
- 30 days after it fell asleep **(call)**;
- when its owner presses **End room**, open or sleeping;
- when its speaker is unpaired.

The next start on that speaker then makes an empty room with a new code. **End room** is therefore how an owner gets a new link, for example to keep out someone who has the old one.

**Kept longer than before:** the names and pictures of the people in a room, its songs and its activity stay for up to 33 days after the last use, instead of 3. The page that asks people to sign in says so. **(call)**

## 5. Hosts

**One open room per person who runs it.** This replaces "one open room per owner". A person runs a room if they started it, or if the owner allowed them to wake it. Someone who wakes a room that is not theirs is its **host**.

So Minh can run IT while the owner runs Living room, and neither stops the other.

**Asking**
1. Minh opens the link of the sleeping room and presses **Wake room**. The page says to ask the owner, and waits.
2. The owner sees "Minh wants to wake this room" on that room's page and on its card on Home, with **Not now** and **Allow**.
3. **Allow** wakes the room with Minh as its host. Minh's page opens the room by itself.

- Only someone who was in that room before can ask, one request each. **(call)**
- **A request lasts 1 hour.** Later, music could start in an empty office. Then they may ask again.
- They can take it back. After **Not now** their page says so, and they may ask again.
- Nobody can ask while the speaker is not connected, and the page says why.
- Someone who already runs another open room is told to let that one go first. This is checked again at **Allow**. **(call)**
- If several people ask, the first one allowed becomes the host and the other requests are gone.
- If the owner presses **Start** instead, the owner runs it, and the requests are gone.

**A host** can do what an owner does with the music: skip, pause, resume, volume, reorder, remove any waiting song, and auto queue. Like an owner, a host does not vote.

**Only the owner** can name or unpair the speaker, end the room, and allow requests. The owner keeps every control in a room that someone else hosts, and entering it changes nothing about who runs it. **(call)**

**Hosting ends** when the room falls asleep or ends. A host who starts a speaker of their own puts the hosted room to sleep, and is asked first, like an owner. **(call)** There is no button to take hosting away: the owner can pause the music, or end the room. **(call)**

The activity says who woke the room.

## 6. Pages

Every state is drawn in the [mockup](2026-12-31-page-design/sleeping.html).

- **Home, a sleeping room:** its card says "Sleeping" with a small moon, and has **Start**. Nothing tells how many songs wait. **(call)**
- **Home, starting another speaker:** "Start Living room? The room at IT goes to sleep. Its songs are kept."
- **Home, a request:** a line on the card with the name, **Not now** and **Allow**. Home looks again when its owner comes back to the tab or presses **Check again**, as today, not by itself.
- **Home, a hosted room:** "Room open, hosted by Minh" and **Open**. Starting another speaker then asks nothing, because nothing stops.
- **The page of a sleeping room** is one panel: "IT is sleeping", how many songs are kept and until when, and one button: **Start the room** for the owner, **Wake room** for the others. The owner also has **End room**, which asks first. This page is live: a request, an answer and the waking show at once.
- **When an open room falls asleep,** pages in it change to that page by themselves.
- **Someone who was never in it** reads "This room is sleeping. Try again when it is awake."

## 7. What changes underneath

- **The player does not change.** It is told that the room ended, stops and waits, as today.
- **Waking and falling asleep use the two safe paths that exist.** Falling asleep goes the way of ending a room: the room saves first, then the Registry frees the place, and a saved wake-up repeats it until both are done. Waking goes the way of starting one: the Registry saves the place first, then the room opens, and a saved wake-up settles a start that stopped halfway.
- **The Registry keeps the codes of sleeping rooms**, so that a code never leads to two rooms. Their number is limited by the paired speakers.
- **The room decides who may ask**, because it knows its people. The Registry decides who may run it, because it knows all open rooms.
- **A sleeping room costs nothing while nobody looks at it:** no timers, one saved wake-up for its end.
- **Rooms that are open when this goes live** go on, and may fall asleep like new ones.

## 8. Order of building

Two pull requests, each useful by itself.

1. **Sleeping rooms:** section 4, and the pages without requests. Others read "Ask the owner to start it" on a sleeping room's page.
2. **Hosts:** section 5.

Each is checked like the work before it: automatic tests, a trial on a local cloud with saved data of the version before it, and then the Product Owner on the real address. For the second, that means two speakers playing at once, one run by someone else.

## 9. Changes to approved documents

Made together with the code of each step.

| Document | Change |
|---|---|
| Room design 7.2 | Unpairing also deletes a sleeping room |
| Room design 7.3 | A room's three states; starting another player puts the room to sleep; "every room starts empty" holds only after **End room**; one open room per person who runs it; the two 3-day limits lead to sleep |
| Room design 7.4 | A column for the host |
| Room design 7.7, 7.8 | A host is not counted as a guest; the activity records waking and who did it |
| Room design 8 | The page of a sleeping room |
| Page design, groups 1 and 6 | Home's card and question; the new mockup |
| Glossary | "Open", "sleeping" and "gone"; **Host** |
| Diagrams | States of a room, and those that show starting and ending |

## 10. Left to the builder

The names of messages and fields, how a room's state is saved, and the exact words where the mockup has none.
