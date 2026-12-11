# Manju Mania

First-person horror game (work in progress) set in a hostel building, built from a Shapr3D model.

```bash
./run.sh
```

## Your name, run timer, leaderboard (src/profile.js, src/run.js)
- **Name:** asked once, before your first New game (or Title menu → **Name**), kept in this browser; it's your name on
  the leaderboard and in multiplayer rooms.
- **Run timer:** a small clock at the top in single player, from New game until you're asleep in your bed. Real time:
  the pause menu and the death screen count too (not the ending). Opening the console or using a cheat greys it out and
  marks the run unranked.
- **Leaderboard:** Title menu → **Leaderboard**: the 25 fastest finished runs, best time per name, with lives lost. A
  finished run is sent at the ending, whose last card shows your time and place. Server side: `server/scores.js`
  (locally kept in `scores.local.json`, not committed; online in a Durable Object, reads cached at the edge for 30 s).
  **The server times every run itself:** New game asks it for a run ticket (`POST /api/scores/start`), bed hands the
  ticket back, and the time on the board is the time between the two, so a browser can't send a made-up time. Each
  ticket works once. Entries taken off by hand are in `REMOVED` in server/scores.js; with the admin key,
  `DELETE /api/scores {"name": "…"}` takes one off too.

## Tips (src/tips.js)
27 one-line tips, shown like a game's loading screens: under the title's loading line, on the warden's notice at the
start, on multiplayer's "click to play", and on a black card after **Try again** (3 s; any key or click carries on,
← → flip through). Every tip comes round once before any repeats (the order is kept between visits), and a tip about
whoever just got you (or about Friends, in a Friends match) goes first.

## Chat (src/chat.js, server/chat.js)
- **Multiplayer:** a chat box bottom left, always there in the room lobby; in a match press **T**, Enter sends, Esc
  closes. Everyone in the room sees it. **Tab** switches to **to admin**: only the admin sees that one.
- **Single player:** **T** messages the admin.
- **Admin:** messages land in **MESSAGES TO YOU** on the game master page (tools/gm.html, admin key); click one to
  answer, and the reply shows up in that player's chat (while they're still playing). Kept on the server (the last
  300, in the game master's registry Durable Object). One message per 0.7 s per player, 160 characters.

## Multiplayer (src/mp/, server/)
Title menu → **Multiplayer**: **create a room** (Friends: the story together, up to 3; or Hide and seek, up to 12, seven
minutes) or **join** one with its 4-character code. The room screen shows the code to share, who's in (each player slot
has a signature colour), the host's mode / player-count settings, the hide and seek **seeker vote** (NPCs / Players /
Both / Infected) and ready / start. When the host starts, everyone clicks in.
- **Hide and seek** (`src/mp/hideseek.js`):
  - **Who seeks:** with player seekers everyone starts in the main courtyard (no way out) and Mutty crawls after
    people; whoever he bites first is the seeker (two with 7+ players). NPCs: Manju, Mutty and Zoya hunt, with the same
    senses as in the story. Both: a player and the NPCs. Infected: the NPCs start, and whoever gets caught seeks too.
  - **Stages:** 30 s to hide (seekers see a black "count to 30" screen and can't move), then 7:00 to seek, then the
    results (who hid till the end, who caught how many) and back to the lobby. Timer, stage, your role and how many are
    still hiding at the top.
  - **Catching:** a seeker clicks a hider within reach, or opens the almirah they're in (E). Caught players watch the
    others from behind (click / Space for the next one).
  - **Almirahs:** every bedroom's two steel almirahs. E to get in / out, one person each, the doors creak loudly (the
    NPCs come to look), 8 s before you can get in again, and after 15 s inside the seekers get a marker on it (again
    every 10 s), which the NPCs come and pull open. Inside you look out through the crack between the doors and the
    mouse peeks a little left / right / up / down.
  - **Under a bed:** E next to a bed (whichever of bed / almirah you're looking at more directly). The NPCs can't see you
    there; players can (you lie under it for everyone else).
  - **Items** lie all over the building (none in the courtyard): walk over one to take it (up to 3), 1-3 to use.
    Speed boost (6 s) and bear trap (anyone but its owner who steps on it is stuck 3 s) for everyone; invisible for 5 s
    and the map (bottom left, M for big) for hiders; highlight (every hider's name through walls for 6 s) for seekers.
  - **The host's browser runs the NPCs** and sends them to everyone; if the host leaves, the next player takes over
    where they were. A paused host keeps them running.
- **Server:** `server/room.js` is one room: the lobby, host hand-over, the vote, and for hide and seek the stages and
  timer, who's a seeker or caught, first-come item pickups and one-player almirahs. Position and actions are relayed
  between players. Locally `./run.sh` runs it in `tools/serve.mjs` (game files + rooms on one port; `HOST=0.0.0.0
  ./run.sh` lets other devices on your wifi join; `HS_FAST=1` shortens the stages for testing); online it runs in a
  Cloudflare Durable Object per room code (`server/worker.js`, `wrangler.toml`).
- **Kept small for Cloudflare's free plan** (100,000 requests a day; Durable Objects bill each incoming WebSocket
  message as 1/20 of a request, and the time a room is awake):
  - you send your position at most 10 times a second and only when it changed (once a second standing still); the host
    sends the NPCs ~7 times a second, only when they moved. A 7-minute match of 12 players is roughly 1,000-3,000
    requests, so dozens of full matches a day fit;
  - rooms use the WebSocket Hibernation API: a quiet lobby goes to sleep (no time billed) and wakes on the next message,
    rebuilt from what each player's socket keeps; the lobby keep-alive is a bare "ping" Cloudflare answers itself
    without waking the room; the clock-sync ping only runs in a match, every 25 s;
  - the game's files are static assets, served without running the Worker at all (free and unlimited); only `/ws/…`
    and `/api/scores` reach it. building.glb (20.7 MB) is under the 25 MiB per-file limit.
- **Other players** (`src/mp/peers.js`): placeholder blocky students in their colour (a faint glow so they read in the
  dark) with swinging limbs, crouch, a torch that lights the corridor (the three nearest), lying under a bed, and an
  on-screen name tag in their colour (red for a seeker), hidden past 12 m or behind walls. The real player models (12
  GLBs from the character pipeline) will replace the placeholder through the same small body interface.
- **Friends** (`src/mp/coop.js`): one story for the room. The items are scattered from the match seed (the same
  rooms for everyone); an item or light switch one player gets counts for everyone (a note says who), and the last
  switch starts everyone's finale. The host's game runs Manju, Mutty and Zoya for everyone and each goes after the
  closest player who can be hunted (room 15 and a shut cubicle still hide you; paused players and anyone in a cutscene
  aren't hunted); when one gets someone else, the host's game tells theirs. A thrown music player or food and a
  switch's clunk reach the host's NPCs too. Lives are your own; at zero you're straight back in with all three. The
  finale plays in each game on its own.
- **Live:** https://manjumania.ayan15.xyz and https://manju-mania.prakashayan35.workers.dev (the same Worker; the
  workers.dev address is for networks whose filter blocks new .xyz domains). Deploy: `npx wrangler login` once, then
  `npm run deploy` (builds dist/ and deploys). Deploy from a clean checkout of a commit, so work in progress and untracked
  models / photos never go online.
- **Game master** (only you): `tools/gm.html` lists the live multiplayer rooms, shows everyone on the map and sends
  scares (a figure, steps following, door slams, blackouts), kills a player's torch or the corridor lights, sends Manju
  after someone, puts a line in their dialogue box or a fake objective on screen, or kicks them. Nothing in the game
  links to it and it isn't on the live site: run `./run.sh` and open http://localhost:8080/tools/gm.html. It needs the
  server's admin key: set it once with `npx wrangler secret put ADMIN_KEY` (12+ characters; no key = switched off).
  On this computer the key is `local-gm-key`. **Watch single player** shows everyone playing on their own (each in
  their own game) and takes the same tricks: a single-player game keeps one quiet connection open while you play
  (server/solo.js, src/mp/solo.js) and only sends where it is while the game master is watching.

## The story (src/story.js)
**New game:** a short context card (room 15, 9:52 PM, laptop submission closed at 9:30), then the cutscene: you're
sitting on your bed, Manju bursts in furious and your laptop, tablet, music player and face mask are sucked out of the
room into him. They land in random rooms across all three floors (at least one per floor). Space skips.

**Before you play** (src/briefing.js): New game opens Cowshit's notes first, four pages of his notebook (tonight, my
stuff, them, keys). It's hints, not a walkthrough, and every line sits on the paper's ruled lines (a 27 px grid).
"Start the night" skips from any page, a tick box hides it before later games, and **How to play** on the title and
pause menus opens it again.

**Crosshair:** a small plus with a centre dot; over anything you can use (items, food, switches, doors, Komynini) it
turns 45° and opens into an amber ring.

**Objectives** (top right): 1. get your stuff back (a sub-list of the four items); 2. once you have all four, turn on
the corridor lights: 6 wall switches, all on the ground floor (north corridor west and east ends, south corridor west
and east ends, west and east corridors). Each one lights a bright tube over its stretch of corridor on all three floors.
Press E once and stay close, roughly facing it, until it clicks (1.2 s, 0.4 s longer for each one already on; walking
away cancels). Aiming counts within ~0.4 m of the plate. Switching makes noise, the clunk brings whoever's near to
look, a toast counts them, and every light that comes on lets Manju, Mutty and Zoya see you from further off and move a
little faster);
Once all four are back, a banner, a toast, Komynini and the notepad all say to go **down to the ground floor**, and an
arrow at the top of the screen points the way: to the nearest stairs while you're upstairs, then to the nearest unlit
switch with its distance;
3. the finale (src/finale.js), below.

**The finale** (src/finale.js): the last light starts a **chase**. Mutty and Zoya leave, and Manju comes for you from
18-30 m down the corridors on your floor (behind you if possible), always knowing where you are and getting faster
(5.6 m/s at first with the lights on, a bit under your sprint; ~7.6 after 10 s, ~10 after 20 s, his run animation
speeding up with him). Room 15, the cubicles and the dark don't stop him, and after 38 s he gets you regardless. The
**capture** costs no life: his face, then black while he drags you outside (space skips), and you're dropped in the
**main courtyard**. Floodlights clunk on, Komynini yells "bro. catch." from the window, and a **gun** appears in slot 6
(click to shoot, holding fires repeatedly, 12 rounds, R reloads). The gun is held bottom right with your hand and
hoodie sleeve: chunky hand-shaded boxes over tiny pixel textures (src/viewgun.js), with kick, walk sway and a reload dip.
Then three **boss rounds**, each with a health bar at the top. They move the way they always do, with the animation
speed matched to their real speed, a few bones posed by hand on top of the clips, and a flinch when you hit them:
- **Mutty** crawls round you to a spot 5-9 m off, rears up with his head back and gargles (the tell), then spits **pan
  masala** in an arc at where you're going; it splats red on the ground and the splat hurts to stand in for a while.
  Three gobs at once below half health. Get within ~3 m and he coils and lunges instead.
- **Dr Zoya** walks (facing where she's going) to a new spot 7-12 m away, turns to you and **tilts her head back** while
  a whine rises and purple light gathers at her mouth, then snaps forward and a **sound wave** (three rings, wider the
  further they go) rolls across the courtyard at you. Two in a row below half health; smaller and slower if you
  masked her earlier.
- **Manju** **runs** at you; at 5.5-13 m he stops, pulls his right arm back over his shoulder (the tell) and throws a
  lit **cigar** in an arc, trailing smoke and bursting into embers where it lands (three below half health). When his
  eyes flare he charges in a straight line for 2 hearts and a shove; if he hits the edge of the courtyard he's stunned
  and shots do double damage. His eyes are dim except when he's about to charge.
You can't leave the courtyard during the fight. +2 hearts between rounds. Dying costs a life and restarts the round
you're on, with a death card that gives tips for that boss; out of lives is EXPELLED. When all three are down the
courtyard doors open and the arrow leads you **back to bed**: E next to your bed in room 15 to sleep, then 6:30 AM, a
few lines, THE END, back to menu. To add a boss, add an entry to `BOSSES` in src/finale.js (and an `ai_*` method if
it fights differently).

**Items** (1-5 to pick, click to use; each explains itself when you pick it up):
- **Laptop**: the map, shown as a tablet you're holding (bottom left: a cheap tablet in an orange rubber bumper with
  stepped pixel corners, a strip of masking tape and a scanlined screen, like its hotbar icon; FIND MY / MAP app with
  floor, clock and battery): the floor you're on, north up with N/E/S/W on the edges, stairs (ST), toilets (WC), room 15 and the switches
  during the lights objective. M or clicking it: the big map.
- **Tablet**: the people on your floor as lettered dots (MA Manju, MU Mutty, ZO Zoya) and Find My circles round your
  missing stuff on that floor; a legend along the bottom. Only the floor you're on.
- **Music player**: thrown, it plays a tune where it lands for 25 s and pulls everyone on that floor within ~48 m
  over to it (anyone who comes into earshot while it plays too); a toast says who heard it. Manju drops whatever he's
  doing, even a chase, hurries over and stands glaring at it until it stops, noticing you only within ~3 m, then
  searches round it. 90 s cooldown.
- **Face mask**: click it on Zoya (within ~5.5 m, looking at her): she never calls Manju or shouts again, for the rest
  of the run (it stays on through retries). One use.
- **Picking things up**: your stuff counts as under the crosshair if it's within ~2.9 m and the aim is within about
  0.5 m of it, with no wall or door leaf in between.
- **Food** (the Choco Pies and Lay's from room 15, up to 3): click to throw it — on the ground floor Mutty goes and
  eats it and leaves you alone for 3 minutes (if he doesn't, you can pick it back up); right-click to eat (+1 heart).

**Rest-room cubicles**: every cubicle door opens (E) and hangs off the floor. Shut yourself in and nobody can see you,
but after 10 s Mutty comes in under the door, bites, flings it open, and (on the ground floor) keeps hunting you. The
rest rooms are filthy: shit in the bowls and up the walls, grime and urine on the floor, rust down the tiles, wet
tissue, a bloody handprint on a mirror.

**2nd floor** (grades 5-8 and the adults): Manju has already been through, and he still comes up here on his rounds
(Mutty and Zoya don't), a body in every room (kids in uniform, adults), blood pooled, dragged and sprayed, more in
the corridors, and figures that stand far down a corridor for a heartbeat and are gone.

## Look and feel of the UI (src/ui.css, src/icons.js)
Two voices. The student's own stuff: the to-do list is a torn notebook page taped top-right, in pencil, struck through
in red pen as you go, with the clues you've picked up written in blue pen. The game speaking: black boxes with a thick
white frame and pixel type typed out with voice blips and the speaker's portrait, in the spirit of Undertale (dialogue,
item pickups, Manju muttering). Character cards are the game's own bestiary in that voice: a portrait on a scanline
screen, the name, threat pips, floors, sight and hearing, a one-line description, what it does and how to survive;
the death screen comes in two pages: first whoever got you, full screen, their face dithered in blood red and creeping
closer under TV static, with the picture tearing, a drone and a hiss and one line from them (src/deathscreen.js); a
click or key turns to the second page with your lives, the compact card of whoever got you and Try again. Pixel-art hotbar icons with a radial cooldown sweep. Fonts:
Patrick Hand (handwriting), VT323 (pixel), Special Elite (the printed notice).

**Finding your stuff (clues):** CowShit Komynini (E, in room 15) saw where everything went: one clue per visit, the
tablet first (floor, wing, which side of the corridor, the room number), then the rest (floor, wing, side, a landmark
nearby). Once you've got your first item back, Komynini has more to tell (before that he only repeats the tablet), and Manju
starts muttering: creep close while he patrols without seeing you and he mutters where he dumped something (floor and
wing; never while you're in room 15, at most once a minute). Every clue is written onto the to-do page (top right)
under its item; Komynini tells you to check it, a note says so a few seconds into the game, and the page wiggles each
time it's pointed out. Once you have the tablet, Find My draws a 10 m circle
on the map round each missing item on your floor, with the item somewhere off-centre inside it.

**The intro** is the warden's printed notice ("devices by 9:30 PM, or CONFISCATED") with the stamp coming down, then a
red alarm clock reading 9:52 and two typed lines, then the cutscene behind letterbox bars. You hear him coming, the door
bursts open with a camera jolt, he walks in and turns to you, the camera leans in to his glowing eyes as he shouts. The
camera then swings to your desk as everything starts shaking, follows your things as they rip past you into his hands,
and watches him turn and walk out. The door slams, there's a fade to black and a closing line, then you play.

## Character book (src/book.js)
Manju, Mutty, Dr Zoya, CowShit Komynini and the figures each have a page: what they do and how to get past them, with
a portrait rendered from the game's own model. A page unlocks the first time you properly see that character (in
front of you, close enough, lit, not behind a wall), Manju during the intro, the figures once you've looked at one,
or when one of them gets you. Unlocks are saved in the browser. Open the book from the title or pause menu, or from
the death screen, which also shows the card of whoever caught you (Manju) or bit you to death (Mutty).

**Room 15 (src/room15.js)** is where you start and the one safe place: inside it nobody can see, hear, catch or hurt
you (Manju and Mutty's nav grids leave it out, so they stop at the door; when you go in, Manju gives up whatever he
was doing and his wandering keeps 14 m away from the room until you come out), its tube light never goes out, and there's
food: two Choco Pies and a Lay's packet (E takes them; see the items below); the food comes back on a new game. The room is a recreation of the owner's video (IMG_2567): two
almirahs, laundry baskets and a guitar case on the door wall, a floral bed and a geometric-print bed, two teak desks
with hutches under the mint window wall, grey satin curtains, a wall fan, the runner, mats, bags and slippers.

**CowShit Komynini (src/komynini.js, public/models/komynini.glb)** lies on the bed on your right as you come into room
15, curled on his side under a grey duvet facing the wall, scrolling reels on his tablet (the screen swipes between
reels) and glancing back at the door now and then. Walk in with the door open and he twists round and yells "Close the
door!", and keeps at it every few seconds until you shut it. He does no harm. His two lines (public/audio/komynini_*.m4a)
are generated with macOS `say` (voice Rishi), stand-ins until there's a recording.

The title menu starts on "New game" (Enter). WASD walk, mouse look, Shift run, E open/close doors, F flashlight, Ctrl or C crouch, R back to start, V retro look on/off, Esc pause.

## Manju (src/manju.js, src/navmesh.js)
The hostel guard (`public/models/manju.glb`, built by `tools/manju.py` from the character sheet in `tools/ref/`).
- **Roams all three floors** using a walkable grid built from the collision mesh at load (stairs connect the floors).
  Stops now and then to smoke.
- **Senses:** sees in a ~120° cone (walls and closed doors block it); spots you from ~22 m with your torch on,
  ~8 m with it off; the torch in his face alerts him at once. Hears running (~12 m), walking (~4 m) and landings;
  crouching (Ctrl or C) is silent.
- **Every light you turn on makes him worse:** he sees further (up to 1.8x), makes up his mind it's you up to twice as
  fast, hears you from further away (up to 1.7x), runs faster, searches a wider area round where he lost you (10 m up
  to 22 m, with more stops), and when he wanders he drifts toward wherever you are (up to 60% of the time).
- **Stare, then chase:** stops, turns and stares (eyes flare) for ~1.5 s, then runs at 4.6 m/s. Sprinting (6.5 m/s)
  outruns him, but stamina lasts ~6 s. He opens doors in his way and bangs on the door before bursting into a room
  you're hiding in. Loses you after ~6 s unseen, searches the spot, then goes back to roaming.
- **You can't see him in the dark:** he is drawn only when light is on him (your torch cone, a live tube light,
  moonlight outside) and stutters in and out as lights flicker. In the dark you hear his chappals, breathing and the
  joint crackling; while he stares at you, his red eyes show even in total darkness.
- **Chase atmosphere:** stare sting, pulsing bass, string cluster and drums; the screen edge closes in and red seeps
  into the shadows; a heartbeat speeds up as he gets near, even unseen.
- **Caught:** camera snaps to his face, scream and glitch, then CONFISCATED (Try again / Quit to menu) with a random warden line under the title.
- Console: `manju [status|here|away|off|on|chase|stare]`, `god`.

## Mutty (src/mutty.js)
The crawler (`public/models/crawler.glb`), **ground floor only** (stairs are his border; he never follows you up).
- Scuttles on all fours at speed, elbows and knees splayed; pounces up to face height and bites once for **one heart**.
- After a bite he runs to Manju and tells him where you were; Manju sets off from wherever he is and walks there
  briskly (2.6 m/s), without appearing near you or tracking you on the way. A toast warns you.
- **Student rooms are safe:** once you cross a room door (not a stair/lobby opening), Mutty loses you and clears out
  for a while, letting you continue.
- Body is only drawn when light is on him; his eyes catch the torch in the dark.

## Dr Zoya (src/zoya.js)
First-floor warden (`public/models/zoya.glb`); she does no damage herself.
- Patrols the first-floor corridors and stops to scan. When she sees you she freezes, snaps round, points and
  calls Manju to your position; she keeps pointing until he arrives (or loses interest after ~8 s).
- She never leaves the first floor.

## Health (src/health.js)
- **3 lives** a run (pixel skulls to the right of the hearts). Each death, caught by Manju or bitten to zero hearts,
  costs one; the death screen shows the skulls and how many are left, and Try again respawns you in room 15 with full
  hearts and everything you've collected and switched on kept. After the third death it's EXPELLED: Start over begins
  a whole new run (intro and all) with three lives again.
- **5 hearts**, 1.25 s of invulnerability after a hit, no regeneration.
- Mutty takes one heart per bite; Manju's catch is still instant confiscation; Zoya deals no damage.
- At zero hearts the same **CONFISCATED** screen appears (with a random warden line). Try Again / New Game
  restore five hearts.
- **R** sends you back to room 15 only when you're stuck: fallen out of the building, or for 4 s you've tried two
  opposite directions and moved under 0.6 m (a "stuck?  R" prompt shows). It doesn't heal.
- The tablet's Find My circles only show items CowShit has told you about (one per visit; he skips ones he's
  already told you, so every item gets its circle eventually).

## Voices (src/voices.js, public/audio/)
Recorded lines, cut from the owner's recordings at their pauses and transcribed with Whisper (see the table in src/voices.js), played as positional sound from where each character
is (quieter and duller with distance, more muffled from another floor):
- **Zoya:** "These boys!" (`zoya_1`-`zoya_3`) when she spots you, usually followed by "What are you doing, boys? I will
  not handle this attitude!" (`zoya_5`) while she points; "Stop causing a ruckus in the boarding!" (`zoya_4`) and the
  attitude line at random while she patrols. Her spot also brings Manju to ~5 m from you, on your floor, out of view.
- **Mutty:** "Kya karega?" / "So jao, so jao" (`mutty_3`, `mutty_6`) when he starts running at you; a grunt (`mutty_2`)
  when he bites; his other lines (`mutty_1`, `4`, `5`, `7`) at random.
- **Ravi:** "MOVE!" (`ravi_1`, `ravi_2`) at random from somewhere 18-40 m away (he has no body in the game).

## Room interiors (tools/furnish.mjs), from the ground-floor walkthrough video
- **Bedrooms (double):** two metal-frame beds along the side walls, heads at the window; two separate study tables, each
  with its own bookshelf hutch and black chair, under the window; two steel cupboards by the door; white-framed mirror,
  wall fan, grey curtains, mint window wall, blue buckets. Room 18 is the fourth east-wing room south of the stairs.
- **Rest rooms** (south, west and east wings, every floor; merged rooms pushed 2.5 m out into the exterior), laid out as
  in the video: a yellow-tiled screen inside the door; a row of WC / shower cubicles down the side wall away from the
  door (beige laminate partitions, white doors, a steel rail along the top); a free-standing laminate island with a
  black granite counter, round basins and a framed mirror over each, yellow strip at its end; a bank of four urinals on
  a white half-wall capped with yellow tiles across the far end; a row of showers down the other side wall; white tiles
  with a solid yellow band low and a yellow/white checker band high; grey floor; high windows with exhaust fans; a
  notice board and switches by the door.
- **Common room** (courtyard side of the front, pushed 3.4 m out into the courtyard so it has the video's depth): open
  to the corridor. West, the library: L bookcase in the courtyard corner, bench desk with plastic chairs, TV and
  whiteboard on stands, the wooden French doors to the courtyard. East, open to it (no glass partition), the games
  room: yellow wall with a big painting and a long desk with plastic chairs, two carrom boards on X stands. Outside
  the French doors, a wide stone platform level with the floor runs the full width of the front, three steps down
  along its edge, a potted plant at each front corner.
- **Study room** (south wing, courtyard side, also pushed 3.4 m out into the courtyard): mint window wall, red curtains,
  desks down both side walls and along the windows, two rows of back-to-back tables down the middle, plastic chairs,
  a TV under a red cloth by the door.
- **Laundry room** (south-west, video 112-120 s): steel slotted racks (low under the window, tall down the side walls)
  with blue laundry sacks on the shelves, one desk tucked against the wall beside the door, brown curtains, a wall fan.
- **Entrance lobby** (across the corridor; three outer rooms merged and pushed 3 m out through the north wall): open to
  the corridor between pillars; the glazed wooden exit door (locked) between glass side panels with steps outside,
  potted plants, a mirror, curtained windows, a red accent wall with a painting and a wooden sofa set, downlights.
- **Locked:** only the H.P. residence and the exit. E on them rattles the handle; a solid slab in each locked doorway
  keeps the player and the guards' nav grid out. Every other door opens.
- **Room doors:** white flush leaves with a see-through glass vision panel (a real opening with a dark bead and a clear
  pane), lever handle.
- **Towel nooks** at all four corners: the corridor runs on past the turn to a window in the outer wall (south-east: the
  south corridor runs on east, beside room 16); a clothes stand
  with towels, a chair piled with clothes, a bucket.
- **Courtyard-side rooms** (all open, every floor): the model's courtyard facade on the north and south wings stood only
  1.7-1.8 m from the corridor, so those faces are pushed out into the courtyard (north 1.47 m, south 1.61 m; `INNER` in
  tools/interior.mjs): the main faces end up 3.3 m from the corridor like the west wing, and the facade's zigzag (the
  protruding end bays) and the entrance recesses are kept. Each run between the corner wells, recesses, common room and
  study is split evenly into rooms the size of the outer ones (~3.5 m), each with its own window above the desks. The two
  solid blocks beside the common room are rooms too. West/east rooms the model left without a window get one, and the
  model's brown window panels on those facades are swapped for the standard window. Courtyard rooms are bedrooms,
  except the two store rooms past the east entrance recess (ground floor, video 238-244 s) and the study.
- **Wings stretched to the video's length:** the walkthrough shows the wings ~2 rooms longer south of each stairwell than
  the Shapr3D model, so everything south of a cut just past the stairwells is moved 7.4 m south (`STRETCH` in
  tools/interior.mjs, applied to the model's vertices in tools/convert.mjs); the wings, slabs and courtyard stretch to
  fill the band. East wing from the stairs south: office, three bedrooms, room 18, the towel nook.
- **Ground floor also:** H.P. residence, stores, and the house parent's office opposite the east
  stairs.

## Cheat console (src/console.js)
Only when you run the game yourself (`./run.sh`). The live site has no console, so nobody can cheat there.
Press <kbd>`</kbd> (the key left of 1) to open it, Esc or ` to close. Up/Down recalls commands, Tab completes.

| Command | What it does |
|---|---|
| `help [cmd]` | list commands |
| `freeze` / `unfreeze` | stop the world (lights, scares, doors, mist); you can still move |
| `timescale 0.3` | slow motion (1 normal, up to 5) |
| `tp <place> [floor]` / `tp x y z` | teleport; `places` lists spots (start, courtyard, lobby, north/south/east/west corridors, stairs, stairs2, wells, outside, roof) |
| `pos` | your position |
| `fly [on/off]`, `speed 2`, `respawn` | movement |
| `scare <name>` | figure, follower, blackout, lightDies, doorCreak, doorSlam, knock, whisper |
| `scares off/on`, `tension 0.8` | random scares, how soon the next one comes |
| `summon [dist]`, `banish` | put the figure in front of you / make it vanish |
| `torch on/off/3`, `lights on/off/flicker`, `bright on` | lighting |
| `fog 0.02` / `fog off` / `fog auto` | fog override |
| `retro`, `fov 75`, `sound off`, `volume 0.5`, `hud off` | display and sound |
| `doors open/close` | every room door at once |
| `mutty [status\|here\|off\|on\|chase]` | Mutty's state / bring him near / enable / disable / chase |
| `zoya [status\|here\|off\|on\|spot]` | Dr Zoya's state / bring her near / enable / disable / spot |
| `hurt [n]`, `heal [n]`, `hearts` | health testing |
| `pause`, `menu` | pause menu / back to the title |

## Title menu (src/menu.js)
Glitched wordmark and menu (new game / how to play / controls / settings / character book); Esc opens it as a pause menu. Settings: retro filter,
sound, and a saturation slider (0-200 %, a CSS `saturate()` on the canvas so it works with or without the retro
filter; remembered in localStorage). Behind it the live
scene plays slow camera shots cut with glitch tears, with the torch cutting in and out.

## Night, fog & horror (src/main.js, src/atmosphere.js, src/director.js, src/audio.js)
- Fog is done in the shaders: a dark distance haze plus a pale, moonlit ground mist that is thick at knee height,
  thins with height and rolls slowly in patches (outdoors only). The sky fades from near-black overhead into the
  fog colour at the horizon, with a faint moon glow, so distant buildings melt into it. Indoors the haze goes to
  near-black, so the far end of a corridor is just gone. The weak, yellowed torch (F) shows as a beam in the haze.
- The longer the torch is off, the darker it gets: over ~7 s the fill light, sky and moon sink to a quarter and the
  post pass crushes the shadows and tightens the vignette, until only lit places are left. It comes back within a
  second of switching the torch on.
- Walking motion: the head dips as each foot lands and rises mid-stride, sways and rolls slightly with each step
  (bigger and quicker when running), footsteps land on the dips, a knee-bend on landing from a fall,
  slow breathing when standing still, and the torch beam lags behind quick turns.
- A scare director paces small, ambiguous events rather than constant jump scares. Tension builds indoors and in
  the dark, and it fires more often as tension rises: footsteps behind you that stop a beat after you do; a tall
  pale figure at the edge of the torchlight, there for a glimpse (2-3 s at most) and gone the moment you're within 4 m,
  light it up or look away; the torch
  dying and coming back with the figure closer; tube lights popping out; doors creaking open or slamming
  behind you; knocking from a room; whispers.
- Procedural audio (drone, fluorescent hum, footsteps, creaks, knocks, whispers, heartbeat). No shadows.

## Look (src/retro.js)
Low-res analog look: ~240-line render upscaled with hard pixels, procedural pixel textures (grey tiles, tired
grey paint with damp patches and grime, acoustic ceiling, pavers, grass), colour drained to ~30%, cold
shadows, ordered dithering, VHS grain, scanlines, colour fringe and a heavy vignette.

## How it's built
- `tools/convert.mjs` turns the Shapr3D OBJ into `public/building.glb`:
  export units ÷ 2.54 → metres (the model was typed in metres in an inch document), Z-up → Y-up, simplifies over-detailed parts (door handles were 30k tris each),
  renders faces single-sided with fixed winding (the courtyard slab is 1 mm thick; drawing its grey
  underside caused the floor glitch), merges 1,534 bodies into primitives grouped by
  colour/material (45 materials, 53 primitives across 3 meshes). No position compression (it flattens the 1 mm slabs).
  17.7 MB / 150k tris → ~6.75 MB / 164k tris (uncompressed: meshopt/quantize flatten the 1 mm slabs).
  Rebuild: `./run.sh convert ~/Downloads/<export>.obj`
  `public/building.glb` is rebuilt from the original export whenever the generator changes (the OBJ is not in the repo).
- `src/main.js` is three.js + three-mesh-bvh: capsule collision against the whole building
  (walls, steps, landings), gravity, fly mode, floor indicator.

## What's generated (tools/interior.mjs)
The Shapr3D export only modelled the outside. The converter completes it from the owner's two reference
videos and corrections:
- **Every floor is the same continuous ring** (G+2 all round): thin outer walls (same outer faces as the
  model), a central corridor with **rooms on both sides**: outer rooms along the outside walls,
  courtyard rooms behind the model's courtyard facades (outline kept exactly, real openings at its windows;
  the south wing gets matching second-floor windows). 64 rooms.
- **Courtyard facades are just windows**, as in the model: no walkway, no balconies. Window openings are
  lined to the depth of the model's panes so its frames sit in proper recesses; the entrance block's 0.5 m
  portal round the door is rebuilt.
- **Corners are exactly the original model** (light-well halls entered from the courtyard corners, with the
  model's walls, steps, ledges, pillars and curved gallery fronts). The generator leaves those squares
  untouched (`QUADS`); corridors wrap round their outer sides (`CORNER_CORR`) with railings upstairs, as in
  the model. NE/SW/SE lacked the NW hall's steps up to the corridor, so matching steps are added there.
- **Stairs** (owner's markup + video 3): two switchback stairwells halfway along the west and east wings on
  the courtyard side of the corridor, behind a beige wood-framed glass partition with a glass door;
  ground→first→second; marble steps, black balusters, wooden rail.
- **Doors**: 197 doorways with door leaves (`public/doors.json`, built by `src/doors.js`). E opens/closes;
  room doors swing into the room so corridors stay clear; closed doors are solid.
- **Props from the videos**: shoe racks full of shoes beside most doors, door mats, room number plates,
  fire extinguishers along the corridors, red hose reels by the stair doors, tube lights on every corridor
  ceiling, CCTV cameras at the corridor corners, water dispensers and dustbins in the corridor corners.
- Main entrance (north) with steps into the lobby; outer walls solid, no street entrances.
- Floors: ground 0.76 m (plinth; courtyard at 0), first 4.03 m, second 7.17 m.

## Checking walkability
`tools/navcheck.js` builds a 0.5 m nav grid over the collision mesh and flood-fills from the spawn.
In the game page's console: `(await import('/tools/navcheck.js')).run()`. Other debug tools:
`debug.html?f=building.glb` (orbit view, `dbg.section(h)` cuts the roof off at height h),
`tools/section_svg.py` (true cut-plan of the OBJ), `DEBUG_PLAN=1 node tools/convert.mjs …` (ASCII room map).
Every door was also checked by walking through it with the game's physics.

## Not done yet
- Rooms are empty (waiting for the interior photos).
- Graphics pass (materials, lighting, night) and NPCs come next.
