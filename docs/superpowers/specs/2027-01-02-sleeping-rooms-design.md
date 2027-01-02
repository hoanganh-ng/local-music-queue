# Sleeping rooms and hosts: design

**Date:** 2027-01-02
**Status:** Approved by the Product Owner on 2027-01-02, after the Architecture Council. Step 1 of section 8 is built; step 2, hosts, is not
**Issue:** #72

It changes the [room design](2026-12-28-shared-speaker-room-design.md) and the [page design](2026-12-31-page-design.md). Section 9 lists where. Those two describe what is built; for hosts, this one is ahead of them.

Items marked **(call)** were chosen by the designer and approved with the rest.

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
| **Each speaker keeps one room that sleeps** (chosen) | The link stays the same. Nothing to look through. Waking means "go on" | To get an empty room, the owner ends it first |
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
- when the person who runs it starts another speaker, after confirmation. Today that ends it too. If the other room then cannot start, this one stays asleep, and the page says both.

**While it sleeps**
- It holds none of the 20 places, and its speaker waits, as it does without a room.
- It keeps its code, and with it the link and the QR code.
- It keeps the waiting songs in their order, the song that was playing and how far it got, the activity, the people, the volume, whether auto queue is on, and what it has played.
- A running vote, searches and their results are dropped.
- Nobody can change the music. Nobody new can join: the code works, but the page says that the room is sleeping. **(call)** This holds the same way for a typed code, a link and a room that the browser remembers.
- Opening its page or asking to wake it is not use, and does not make it last longer.

**It wakes** when the owner presses **Wake** on its speaker or **Wake room** on its page, or allows a request (section 5).
- Like any start, it needs its speaker connected and a free place. If it cannot wake, it stays asleep and loses nothing.
- The song that was playing goes on from where it stopped, or from its beginning if it had not been heard yet. Then the queue follows. It is asked of the player as a new play, so the time asleep uses up none of its time to start.
- The music plays, also if someone had paused it. **(call)** A room that paused itself after 3 failures stays paused and says why, until someone taps **Resume**, because its player may still be broken.
- Waking counts as activity, so the 3 days begin again.

**It is gone** for good, with everything it kept,
- 30 days after its last use, which is the last time someone did something in it while it was open. The 3 quiet days are counted from the same moment;
- when its owner presses **End room**, open or sleeping;
- when its speaker is unpaired.

The next start on that speaker then makes an empty room with a new code. **End room** is therefore how an owner gets a new link, for example to keep out someone who has the old one.

**Kept longer than before:** the names and pictures of the people in a room, its songs and its activity stay until the room is gone: up to 30 days after its last use, instead of 3. The clock is the room's, not each person's, so a room that is woken again and again keeps those who came once. The page that asks people to sign in says so. **(call)**

## 5. Hosts

**One open room per person who runs it.** This replaces "one open room per owner". A person runs a room if they started it, or if the owner allowed them to wake it. Someone who wakes a room that is not theirs is its **host**.

So Minh can run IT while the owner runs Living room, and neither stops the other.

**Asking**
1. Minh opens the link of the sleeping room and presses **Wake room**. The page says to ask the owner, and waits.
2. Minh tells the owner in their own chat. The owner opens that room's page and sees "Minh wants to wake IT", with **Allow** and **Not now**.
3. **Allow** wakes the room with Minh as its host. Minh's page opens the room by itself.

- Only someone who was in that room before can ask, one request each. **(call)**
- **A request lasts 1 hour**, counted until the room wakes, not until **Allow** is pressed. Later, music could start in an empty office. Asking twice does not make it longer. When it has run out, they may ask again.
- They can take it back. After **Not now** their page says so, and they may ask again.
- **Allow**, **Not now** and taking back are about the one request that was shown. None of them acts on a later request, even by the same person.
- An **Allow** that cannot wake the room says why, and the music does not start later because of it.
- Nobody can ask while the speaker is not connected, and the page says why.
- Someone who already runs another open room cannot ask. The page says which one, and that they can ask once it is asleep. This is checked again at **Allow**, which never puts another room to sleep. **(call)**
- If several people ask, the first one allowed becomes the host. Any waking clears all requests, and so the owner's own waking does too.
- People see their own request. Only the owner sees all of them.

**A host** can do what an owner does with the music: skip, pause, resume, volume, reorder, remove any waiting song, and auto queue. Like an owner, a host does not vote.

**Only the owner** can name or unpair the speaker, end the room, and allow requests. The owner keeps every control in a room that someone else hosts, and entering it changes nothing about who runs it. **(call)**

**Hosting ends** at once when the room falls asleep or ends. A host who starts a speaker of their own puts the hosted room to sleep, and is asked first, like an owner. **(call)** There is no button to take hosting away: the owner can pause the music, or end the room. **(call)**

The activity says who woke the room.

## 6. Pages

Every state is drawn in the [mockup](2026-12-31-page-design/sleeping.html).

- **Home, a sleeping room:** its card says "Sleeping" with a small moon, and its button is **Wake** in place of **Start**. Nothing tells how many songs wait. **(call)**
- **Home, starting another speaker:** "Start Living room? The room at IT goes to sleep. Its songs are kept."
- **Home, the way to a sleeping room's page:** **View room** among the three dots, above **Rename** and **Unpair**, also while the speaker is not connected. It starts nothing. The owner needs it to allow a request, or to end the room without playing it. **(call)** Home itself does not show requests. **(call)**
- **Home, a hosted room:** "Room open, hosted by Minh" and **Open**, which changes nothing about who runs it.
- **Every Start and Wake asks about the room that this person runs**, on Home and on the page of a sleeping room, and also when that room is on someone else's speaker. If they run none, it asks nothing. So the owner is never asked about a room that Minh hosts.
- **Unpairing** says that the room on that speaker is deleted, asleep or not.
- **The owner's warning while the speaker is offline** says when the room falls asleep, in place of when it ends.
- **The page of a sleeping room** is one panel: "IT is sleeping", how many songs are kept and until when, and one button: **Wake room**. It wakes the room for its owner, and asks the owner for the others. The owner also has **End room**, which asks first. A request takes the place of all this on the owner's page: "Minh wants to wake IT", **Allow** and **Not now**, one request after the other. This page is live: a request, an answer and the waking show at once.
- **When an open room falls asleep,** pages in it change to that page by themselves.
- **Someone who was never in it** reads "This room is sleeping. Try again when it is awake."

## 7. What changes underneath

- **The player does not change.** It is told that the room ended, stops and waits, as today.
- **Waking and falling asleep follow the two safe orders that exist.** Falling asleep goes in the order of ending a room: the room saves first, then the Registry frees the place. Waking goes in the order of starting one: the Registry saves the place first, then the room opens. A saved wake-up settles what stopped halfway. Unlike today, neither may end in deleting the room.
- **Every waking begins a new opening of the same room.** What belongs to one opening has no effect on a later one: a late step of putting it to sleep, a late report, or a confirmation.
- **A question names what will happen**, and its answer carries that: which opening goes to sleep, is ended or is deleted. If that is no longer so, nothing happens and the page shows how things are now. **Start** and **Wake** carry what their button stood beside, too: no room, or that sleeping one. If the room is open by then, it is opened, as today. An old page or a part of the cloud that only knows how to end a room refuses instead of ending it.
- **A player belongs to its speaker's pairing, a runner to an opening.** Which room a player may enter, and which speaker is renamed or unpaired, is found by the pairing. Who may start or wake is found by who runs what. Two speakers of one owner therefore reconnect without regard to each other.
- **The Registry keeps the codes of sleeping rooms**, so that a code never leads to two rooms. Their number is limited by the paired speakers.
- **The room decides who may ask**, because it knows its people. The Registry decides who may run it, because it knows all open rooms.
- **A sleeping room does no work while no page is open on it:** one saved wake-up for its end. Open pages cost what they cost in an open room, and are counted in the usage budget.
- **Rooms that are open when this goes live** go on with everything they have, and their owner runs them. They fall asleep like new ones. An ending that was already saved is carried out as an ending.

**What holds if anything stops halfway, without anyone doing something about it**

| Stopped while | In the end |
|---|---|
| falling asleep | The room sleeps with its code, songs and activity. It has no place, no runner and no player |
| waking, before the room has accepted it | The place is free again. The room sleeps on, and is gone when it would have been. The music does not start |
| waking, after the room has accepted it | The room is open once, with one place and the runner that was agreed |
| starting a speaker that has no room yet | As today: the room is open, or there is none. It never becomes a sleeping one |
| ending, unpairing, or being deleted after 30 days | The room is gone |

The room accepts a waking in one moment. In that moment it checks that the request is the one that was allowed, is less than an hour old and was not taken back.

## 8. Order of building

Two pull requests, each useful by itself.

1. **Sleeping rooms:** section 4, and the pages without requests and hosts. The owner runs every room. Others read "Ask the owner to wake it" on a sleeping room's page.
2. **Hosts:** section 5.

Each is checked like the work before it: automatic tests, a trial on a local cloud with saved data of the version before it, and then the Product Owner on the real address. For the second, that means two speakers playing at once, one run by someone else.

## 9. Changes to approved documents

Made together with the code of each step.

| Document | Change |
|---|---|
| Room design 7.1 | How long names and pictures are kept |
| Room design 7.2 | Unpairing also deletes a sleeping room |
| Room design 7.3 | A room's three states; starting another player puts the room to sleep; a room starts empty, with a new code, when its speaker has no sleeping one; one open room per person who runs it; the two 3-day limits lead to sleep |
| Room design 7.4 | A column for the host |
| Room design 7.7, 7.8 | A host is not counted as a guest; the activity records waking and who did it |
| Room design 7.9 | A host may resume too; a room that paused itself stays paused on waking |
| Room design 8 | The page of a sleeping room |
| Page design, groups 1, 5 and 6 | Home's card, its menu and its question; unpairing; the offline warning; the new mockup |
| Architecture | What `OpenRooms` does: open and sleeping rooms, one open room per person who runs it |
| Glossary | "Open", "sleeping" and "gone"; **Host** |
| Diagrams | States of a room, and those that show starting and ending |

## 10. Left to the builder

The names of messages and fields, how a room's state is saved, and the exact words where the mockup has none.
