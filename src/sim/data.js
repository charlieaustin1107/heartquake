// All rules data: cards, giants, arenas, constants.
// Distances are in "paces" (the field is 14 x 26). Times are in seconds. Speeds are paces per second.
export const TICK = 20;               // simulation steps per second
export const DT = 1 / TICK;
export const W = 14, H = 26;
export const MAX_BLOOD = 10;
export const BLOOD_EVERY = 2.7;       // seconds per blood in the opening phase
export const T_RUSH = 120, T_QUAKE = 180; // double blood, then hearts bleed out until one bursts
export const DECK_SIZE = 9, HAND_SIZE = 4;
export const ROCK = { x: 7, y: 13, r: 1.35 };
export const HAND_HP = 1650, HEART_HP = 2900;

// type: troop | building | spell.  air: can hit flyers.  tg 'struct': ignores troops, marches on hands and hearts.
export const CARDS = {
  scabs: { name: 'Scab Pack', cost: 2, type: 'troop', n: 4, hp: 110, dmg: 40, int: 0.95, range: 0.5, spd: 1.65, r: 0.32, mass: 1, role: 'Swarm',
    text: 'Four feral runts with cleavers. Wherever one dies, the ground it bleeds on becomes yours.',
    line: 'Nobody hired them. Nobody can make them leave.' },
  hound: { name: 'Cinder Hound', cost: 2, type: 'troop', hp: 370, dmg: 74, int: 1.0, range: 0.7, spd: 2.05, r: 0.42, mass: 2, role: 'Skirmisher',
    text: 'Opens with a flaming lunge that burns straight through a line of enemies.',
    line: 'Good boy. Terrible boy. On fire.' },
  corpselight: { name: 'Corpselight', cost: 2, type: 'troop', hp: 300, dmg: 46, int: 1.2, range: 4, proj: 9, air: true, spd: 1.25, r: 0.4, mass: 2, role: 'Conqueror',
    text: 'Swings a lantern with something screaming inside. Claims every tile around him as he walks.',
    line: 'The screaming means it is working.' },
  coffin: { name: 'Coffinguard', cost: 3, type: 'troop', hp: 820, dmg: 118, int: 1.25, range: 0.8, spd: 1.05, r: 0.5, mass: 5, role: 'Bruiser',
    text: 'Hides behind his own coffin lid. It eats the first 4 hits, however big they are.',
    line: 'Paid for the coffin upfront. Refuses to use it.' },
  splinter: { name: 'Splinterbow', cost: 3, type: 'troop', hp: 330, dmg: 92, int: 1.15, range: 5.4, proj: 14, air: true, spd: 1.05, r: 0.4, mass: 2, role: 'Archer',
    text: 'Fires sharpened ribs. Each one shatters and stabs two more enemies nearby.',
    line: 'Makes his own arrows. Do not ask from who.' },
  crows: { name: 'Carrion Crows', cost: 3, type: 'troop', n: 5, hp: 62, dmg: 98, int: 1, range: 0.7, spd: 2.5, r: 0.28, mass: 1, fly: true, air: true, splash: 0.9, role: 'Air swarm',
    text: 'Five crows that dive once and burst in a spray of feathers and guts.',
    line: 'They learned to fly. Never bothered learning to land.' },
  thief: { name: 'Fleshthief', cost: 3, type: 'troop', hp: 560, dmg: 78, int: 0.9, range: 0.6, spd: 1.5, r: 0.42, mass: 3, role: 'Trickster',
    text: 'Skins the first enemy fighter he cuts and wears it, becoming a copy with 80% of its strength.',
    line: 'Loves getting to know people. From the outside in.' },
  digger: { name: 'Gravedigger', cost: 4, type: 'troop', hp: 780, dmg: 96, int: 0.85, range: 0.7, spd: 1.2, r: 0.46, mass: 4, role: 'Ambusher',
    text: 'Digs 8 paces forward, erupts and stuns. His tunnel stays open 8s, and your ground troops can charge through it.',
    line: 'Six feet under is just his commute.' },
  chain: { name: 'Chainwarden', cost: 4, type: 'troop', hp: 520, dmg: 58, int: 1.25, range: 5, proj: 13, air: true, spd: 1.0, r: 0.45, mass: 3, role: 'Control',
    text: 'Hooks up to 3 enemies on one barbed chain for 4s. Hurt one and the others take half of it.',
    line: 'Believes strongly in sharing.' },
  gorewheel: { name: 'Gorewheel', cost: 4, type: 'troop', hp: 1180, dmg: 78, int: 0.9, range: 0.7, spd: 1.0, r: 0.55, mass: 6, tg: 'struct', role: 'Siege',
    text: 'Curls into a spiked wheel and rolls at the nearest hand. The further he rolls, the harder he hits.',
    line: 'Steering is for cowards.' },
  drummer: { name: 'Skindrummer', cost: 4, type: 'troop', hp: 940, dmg: 66, int: 1.2, range: 0.8, spd: 0.95, r: 0.52, mass: 5, role: 'Support',
    text: 'Every 3.5s he pounds a drum that hurls enemies back and armours your troops.',
    line: 'The drum used to be a guy who asked him to keep it down.' },
  brothers: { name: 'Blood Brothers', cost: 4, type: 'troop', hp: 680, dmg: 100, int: 1.05, range: 0.7, spd: 1.2, r: 0.44, mass: 3, role: 'Duo',
    text: 'One axe, one crossbow. Kill either and the other goes berserk.',
    line: 'Each has a plan for when the other one dies. Same plan.' },
  bloat: { name: 'Bloat Herder', cost: 4, type: 'troop', hp: 500, dmg: 48, int: 1.3, range: 4.4, proj: 10, air: true, spd: 0.95, r: 0.44, mass: 3, role: 'Summoner',
    text: 'Releases a floating, gas-filled corpse every 4.5s. They drift at the enemy and pop.',
    line: 'Every one of them has a name. Every one is Kevin.' },
  obsidian: { name: 'Black Mirror', cost: 4, type: 'troop', hp: 900, dmg: 104, int: 1.3, range: 0.9, spd: 1.0, r: 0.48, mass: 4, role: 'Counter',
    text: 'Polished armour. Shots bounce back at whoever fired them and barely scratch him.',
    line: 'The last thing you see is your own stupid face.' },
  hivemaw: { name: 'Hivemaw', cost: 5, type: 'troop', hp: 1500, dmg: 142, int: 1.35, range: 0.9, spd: 1.0, r: 0.65, mass: 8, role: 'Brawler',
    text: 'A dead bear packed with hornets. Every hit he takes lets another one out.',
    line: 'The bear died in spring. The hornets did not notice.' },
  mortar: { name: 'Mortarback', cost: 5, type: 'troop', hp: 780, dmg: 150, int: 2.8, range: 9.2, min: 2.4, proj: 7, lob: true, splash: 1.3, spd: 0.7, r: 0.6, mass: 7, role: 'Artillery',
    text: 'Very long range, useless up close. Clamps shut when hit in melee and shrugs off 70% of the damage.',
    line: 'Has not seen what he is shooting at since the war before last.' },
  voidpriest: { name: 'Void Priest', cost: 5, type: 'troop', hp: 600, dmg: 70, int: 1.4, range: 5.4, proj: 9, splash: 0.9, air: true, spd: 0.95, r: 0.44, mass: 3, role: 'Control',
    text: 'Every 5s he tears a hole in the world that drags enemies into one crunchy pile.',
    line: 'Stared into the abyss. The abyss asked him to stop.' },
  gallows: { name: 'Gallowstrider', cost: 5, type: 'troop', hp: 1050, dmg: 175, int: 1.45, range: 1.5, spd: 1.3, r: 0.5, mass: 5, role: 'Terror',
    text: 'Too tall to stab. Melee only chops his stilts: 6 chops and he topples, flattening whoever is in front.',
    line: 'They hanged him. He took the gallows with him.' },
  wyrm: { name: 'Storm Wyrm', cost: 6, type: 'troop', hp: 1080, dmg: 96, int: 1.25, range: 4.3, chain: 3, air: true, fly: true, spd: 1.0, r: 0.6, mass: 7, role: 'Flyer',
    text: 'A flying spine with a grudge. Its lightning jumps between 3 enemies.',
    line: 'Swallowed a thunderstorm on a dare.' },
  hulk: { name: 'Dreadhulk', cost: 7, type: 'troop', hp: 3300, dmg: 165, int: 1.6, range: 1.0, spd: 0.68, r: 0.85, mass: 20, tg: 'struct', role: 'Tank',
    text: 'A walking war tower with 2 maniacs shooting off the top. When he falls, they climb down and keep going.',
    line: 'He thinks they are his friends. He has never asked their names.' },
  surgeon: { name: 'Blood Surgeon', cost: 4, type: 'troop', hp: 540, dmg: 60, int: 1.35, range: 4.6, proj: 8, lob: true, splash: 1.5, air: true, spd: 1.0, r: 0.42, mass: 3, role: 'Healer',
    text: 'Throws jars of somebody else\'s blood. Heals your troops in the splash, burns theirs.',
    line: 'Lost his licence. Kept the saw.' },
  geyser: { name: 'Blood Geyser', cost: 3, type: 'building', hp: 720, life: 26, r: 0.7, int: 2.4, role: 'Launcher',
    text: 'Erupts every 2.4s and fires your ground troops 6.5 paces forward. Enemies standing on it get boiled.',
    line: 'Safety inspected by nobody, ever.' },
  bonepit: { name: 'Bone Pit', cost: 4, type: 'building', hp: 880, life: 28, r: 0.7, dmg: 40, int: 1.4, range: 4.4, proj: 8, air: true, splash: 0.7, role: 'Raiser',
    text: 'Flings skulls. Any enemy fighter who dies nearby climbs back out as one of yours.',
    line: 'Free refills.' },
  scorch: { name: 'Scorchlight', cost: 4, type: 'building', hp: 1000, life: 28, r: 0.65, dmg: 125, range: 5.8, air: true, role: 'Defence',
    text: 'A burning eye on a tower. Its beam sweeps in a circle and cooks everything it crosses.',
    line: 'Has not blinked since they nailed the lids open.' },
  fist: { name: "Giant's Fist", cost: 4, type: 'spell', rad: 1.9, dmg: 360, role: 'Spell',
    text: 'Your giant punches the ground.', self: 'On your own fighter: he becomes HUGE for good, with 60% more health and 50% more damage.',
    line: 'Problem. Fist. No problem.' },
  icetomb: { name: 'Ice Tomb', cost: 3, type: 'spell', rad: 2.4, dmg: 45, dur: 2.6, role: 'Spell',
    text: 'Freezes everything in the area for 2.6s.', self: 'On your own fighter: untouchable in ice for 3s, then it explodes.',
    line: 'Chill. Forever.' },
  hellfire: { name: 'Hellfire', cost: 3, type: 'spell', rad: 2.3, dmg: 68, dur: 5, role: 'Spell',
    text: 'Burns the ground for 5s.', self: 'On your own fighter: 10s of burning weapons and faster attacks.',
    line: 'Technically a cooking method.' },
  frenzy: { name: 'Blood Frenzy', cost: 2, type: 'spell', rad: 2.6, dur: 5, role: 'Spell',
    text: 'A pool of clotted blood. Enemies in it move and attack at half speed for 5s.', self: 'On your own fighter: 6s of drooling, sprinting rage.',
    line: 'Side effects include everything.' },
  possess: { name: 'Possession', cost: 5, type: 'spell', rad: 2.0, dur: 8, role: 'Spell',
    text: 'The toughest enemy fighter in the area fights for you for 8s.', self: 'On your own fighter: when he dies, he gets back up with half his health.',
    line: 'Under new management.' },
  wings: { name: 'Black Wings', cost: 2, type: 'spell', rad: 2.3, dmg: 70, role: 'Spell',
    text: 'A storm of ravens throws enemies 4 paces back.', self: 'On your own fighter: he sprouts wings and flies for 8s.',
    line: 'Every one of those ravens is having the best day.' },
};
export const CARD_IDS = Object.keys(CARDS);

// Fighters that other cards create.
export const TOKENS = {
  bolter: { name: 'Bolt Brother', hp: 340, dmg: 74, int: 1.05, range: 5, proj: 14, air: true, spd: 1.2, r: 0.42, mass: 3 },
  kevin: { name: 'Kevin', hp: 105, dmg: 105, int: 1, range: 0.6, spd: 1.25, r: 0.4, mass: 1, fly: true, air: true, splash: 1.5 },
  hornet: { name: 'Hornet', hp: 45, dmg: 30, int: 0.8, range: 0.5, spd: 2.4, r: 0.22, mass: 1, fly: true, air: true, life: 7 },
  maniac: { name: 'Tower Maniac', hp: 260, dmg: 52, int: 0.95, range: 5, proj: 13, air: true, spd: 1.2, r: 0.36, mass: 2 },
  risen: { name: 'Risen', hp: 170, dmg: 52, int: 1.1, range: 0.55, spd: 1.25, r: 0.36, mass: 2 },
  hangman: { name: 'Hangman', hp: 460, dmg: 78, int: 1.1, range: 0.7, spd: 1.1, r: 0.45, mass: 4 },
};

// Each player is a giant. In team battles a side is one body with two heads: one hand and one half of the ground each.
export const GIANTS = {
  vulkar: { name: 'Vulkar', title: 'the Burning Mountain', color: '#ff6a1f',
    ground: 'Scorched earth', groundText: 'Enemies standing on your ground burn.',
    handText: 'Slings lava that splashes.', hd: { dmg: 74, int: 1.25, proj: 8, splash: 1.15, lob: true, range: 6.6 },
    wrath: 'Eruption', wrathText: 'Nine lava bombs hammer one area and leave it burning.',
    line: 'Has never once lowered his voice.' },
  thalgrim: { name: 'Thalgrim', title: 'the Drowned', color: '#1fb5a8',
    ground: 'Black tide', groundText: 'Your fighters move 18% faster on your ground.',
    handText: 'Fires water that shoves enemies back.', hd: { dmg: 56, int: 0.9, proj: 13, push: 0.35, range: 6.6 },
    wrath: 'Drowning Wave', wrathText: 'A wave sweeps the whole field, dragging enemies back and stealing ground.',
    line: 'Drowned four hundred years ago. Still furious about it.' },
  rotwald: { name: 'Rotwald', title: 'the Hanging Wood', color: '#86a83a',
    ground: 'Grave moss', groundText: 'Your fighters slowly heal on your ground.',
    handText: 'Whips roots that slow.', hd: { dmg: 58, int: 1.0, proj: 16, slow: 1.2, range: 6.4 },
    wrath: 'Root and Ruin', wrathText: 'Impales and pins an area, heals your troops there and grows 3 Hangmen.',
    line: 'Every tree on him was planted on someone.' },
  ironmaw: { name: 'Ironmaw', title: 'the War Engine', color: '#d09a45',
    ground: 'Forge plates', groundText: 'Your fighters attack 12% faster on your ground.',
    handText: 'Spits rivets, fast.', hd: { dmg: 31, int: 0.45, proj: 17, range: 6.8 },
    wrath: 'Dead Stop', wrathText: 'Every enemy fighter and hand locks solid for 3.5s.',
    line: 'Runs on oil, coal and whoever stands too close.' },
  noxgar: { name: 'Noxgar', title: 'the Pale Reaper', color: '#b9a7e8',
    ground: 'Grave fog', groundText: 'Your fighters take 13% less damage on your ground.',
    handText: 'Drains life to mend itself.', hd: { dmg: 54, int: 0.95, proj: 10, leech: 0.4, range: 6.5 },
    wrath: 'Last Eclipse', wrathText: 'For 6s hands cannot see your fighters, and they heal from every wound they cause.',
    line: 'Has your name written down. Spelled it wrong, too.' },
  skarn: { name: 'Skarn', title: 'the Storm Skull', color: '#58c4ff',
    ground: 'Live wire', groundText: 'Your fighters deal 10% more damage on your ground.',
    handText: 'Lightning that jumps to 3 enemies.', hd: { dmg: 44, int: 1.05, chain: 3, range: 6.3 },
    wrath: 'Thunderhead', wrathText: 'A storm crawls up the field from where you call it, killing as it goes.',
    line: 'Laughs before the punchline. There is no punchline.' },
};
export const GIANT_IDS = Object.keys(GIANTS);

export const ARENAS = {
  moor: { name: 'Gallows Moor', event: 'War horn', eventText: 'The horn sounds: everyone charges for 8s.' },
  marsh: { name: 'Blood Marsh', event: 'Red tide', eventText: 'The middle floods: ground is lost and everyone wades.' },
  ossuary: { name: 'The Ossuary', event: 'Fresh kill', eventText: 'A bleeding heart drops mid-field. First fighter to it earns 2 blood.' },
  ashfall: { name: 'Ashfall', event: 'Falling star', eventText: 'Burning rock hits both sides of the field.' },
};
export const ARENA_IDS = Object.keys(ARENAS);

// Six ready-made warbands, one per giant.
export const WARBANDS = {
  vulkar: { name: 'Burn it down', cards: ['hulk', 'surgeon', 'scabs', 'splinter', 'hound', 'hellfire', 'fist', 'scorch', 'coffin'] },
  thalgrim: { name: 'Undertow', cards: ['gorewheel', 'digger', 'corpselight', 'crows', 'drummer', 'splinter', 'wings', 'frenzy', 'geyser'] },
  rotwald: { name: 'Grave robbers', cards: ['hivemaw', 'bonepit', 'thief', 'scabs', 'bloat', 'chain', 'possess', 'corpselight', 'icetomb'] },
  ironmaw: { name: 'Long war', cards: ['mortar', 'coffin', 'obsidian', 'brothers', 'scorch', 'crows', 'fist', 'icetomb', 'hound'] },
  noxgar: { name: 'Bad company', cards: ['gallows', 'voidpriest', 'brothers', 'thief', 'splinter', 'scabs', 'frenzy', 'fist', 'surgeon'] },
  skarn: { name: 'Sky funeral', cards: ['wyrm', 'crows', 'bloat', 'gorewheel', 'obsidian', 'hound', 'wings', 'hellfire', 'chain'] },
};
