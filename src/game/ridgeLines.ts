/**
 * Northridge's words: a mountain town's barks and talk. Low Key's banks
 * (game/barkLines.ts, game/talkLines.ts) minus their beach talk, in British
 * spelling, plus the valley's own lines: rain, firs, the mill, the diner,
 * deer and bears, logging trucks, Route 9 and its passes. Lines marked
 * `country` are only said out of town (game/barks.ts `Barks.country`): the
 * hikers, campers and verge walkers on the gravel roads.
 */
import { BARK_LINES } from './barkLines';
import type { BarkBank, BarkCue, BarkLine } from './barkTypes';
import { TALK_LINES } from './talkLines';
import type { TalkBank, TalkCue, TalkLine } from './talkTypes';

/** Words that belong to the seaside (or its heat): a line with one stays on Low Key. */
export const SEASIDE = /\b(island\w*|beach\w*|gulls?|seas?|seaside|surf\w*|humid\w*|palms?|hurricanes?|marina|tiki|shrimp|mainland|low key|ocean|tides?|sand\w*|pier|boats?|swim\w*|lighthouse|coconuts?|reefs?|sun\w*|tan|flip-?flops?|ferry|fish\w*|lobster|conch|dolphins?|pelicans?|waves?|bikini|mosquito\w*|heat|hot|warm|sweat\w*|shade|cocktails?|key|bay|dock\w*|harbou?r|rum|bridges?|causeway|bait|salt|gecko|sticky|water|shark|buoys?|iguanas?|rooster\w*|scooter|degrees)\b/i;

/** American words in the borrowed lines, and what the valley says instead. */
const BRITISH: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bvacation\b/g, 'holiday'],
  [/\bVacation\b/g, 'Holiday'],
  [/\bneighbor/g, 'neighbour'],
  [/\bNeighbor/g, 'Neighbour'],
  [/\bfavorite/g, 'favourite'],
  [/\bMom\b/g, 'Mum'],
  [/\bmom\b/g, 'mum'],
  [/\bbuddy\b/g, 'mate'],
  [/\bsidewalk/g, 'pavement'],
  [/\bcrosswalk/g, 'crossing'],
  [/\bon the gas\b/g, 'on the pedal'],
  [/\bfor the gas\b/g, 'for the petrol'],
];

function british<T extends BarkLine>(l: T): T {
  let text = l.text;
  for (const [from, to] of BRITISH) text = text.replace(from, to);
  return text === l.text ? l : { ...l, text };
}

function borrow<C extends string, L extends BarkLine>(bank: Record<C, readonly L[]>, own: Partial<Record<C, readonly L[]>>): Record<C, readonly L[]> {
  const out = {} as Record<C, readonly L[]>;
  for (const cue of Object.keys(bank) as C[]) out[cue] = [...(own[cue] ?? []), ...bank[cue].filter((l) => !SEASIDE.test(l.text)).map(british)];
  return out;
}

const MORNING = [5, 12] as const;
const AFTERNOON = [12, 17] as const;
const EVENING = [17, 21] as const;
const NIGHT = [21, 29] as const;

const OWN_BARKS: Partial<Record<BarkCue, readonly BarkLine[]>> = {
  hello: [
    { text: 'Morning. Mist\'ll burn off by nine. Usually.', hours: MORNING },
    { text: 'Morning! Mill whistle\'s my alarm clock now.', hours: MORNING, role: 'local' },
    { text: 'Morning! Is it always this misty? It\'s gorgeous.', hours: MORNING, role: 'tourist' },
    { text: 'Too early. The diner\'s not even open.', hours: MORNING, temper: 'grumpy' },
    { text: 'Afternoon. Lovely day, if it holds.', hours: AFTERNOON },
    { text: 'Afternoon! Have you tried the pie at the diner?', hours: AFTERNOON, temper: 'chatty' },
    { text: 'Afternoon. We\'re hiking to the falls. Probably.', hours: AFTERNOON, role: 'tourist' },
    { text: 'Evening. Bins in, the bears are about.', hours: EVENING, role: 'local' },
    { text: 'Evening! The burner glows like a lantern at dusk.', hours: EVENING, temper: 'friendly' },
    { text: 'Late {time}. Only owls and truckers up now.', hours: NIGHT },
    { text: 'Night. Mind the deer on the way home.', hours: NIGHT, temper: 'friendly' },
    { text: 'Welcome to Northridge. We\'ve got trees.', role: 'local', temper: 'laidback' },
    { text: 'All right? Name\'s {first}.', temper: 'friendly' },
    // Out of town
    { text: 'Hello! Bit far from town, aren\'t you?', country: true },
    { text: 'Afternoon. Lost? Everyone\'s lost out here.', hours: AFTERNOON, country: true },
    { text: 'Morning! Seen any elk? I was promised elk.', hours: MORNING, role: 'tourist', country: true },
    { text: 'Oh! You made me jump. Thought you were a bear.', temper: 'nervous', country: true },
    { text: 'Hi. Don\'t mind me, just walking off a pie.', country: true },
    { text: 'Evening. Walking back before the light goes.', hours: EVENING, country: true },
    { text: 'Out here at this hour? Brave.', hours: NIGHT, country: true },
  ],
  smalltalk: [
    // The roads
    { text: 'The road to Low Key\'s open again. Sand in everything now.', role: 'local' },
    { text: 'Drove up from Low Key. Swapped my flip-flops for wellies.', role: 'tourist' },
    { text: 'North road\'s still shut past the gorge. Always will be.', role: 'local', temper: 'grumpy' },
    { text: 'Mile 12\'s where the phone signal goes to die.' },
    { text: 'Route 9\'s the only road. Everyone knows your car.', role: 'local' },
    { text: 'Logging trucks have right of way. Officially or not.', role: 'local' },
    // Weather
    { text: 'It\'s not raining, it\'s just being damp at you.', role: 'local' },
    { text: 'Rain\'s the valley\'s way of saying hello.', temper: 'laidback' },
    { text: 'Bring a coat. Then bring another coat.', temper: 'friendly' },
    { text: 'I packed shorts. Why did I pack shorts?', role: 'tourist' },
    { text: 'Fog in the morning, drizzle by lunch. Lovely.', temper: 'grumpy' },
    // Wildlife
    { text: 'Bear in the bins again last night. Third time.', role: 'local' },
    { text: 'Moose on Route 9 this morning. Traffic waited. Moose didn\'t.' },
    { text: 'Deer ate my roses. And my neighbour\'s. And the vicar\'s.', role: 'local', temper: 'grumpy' },
    { text: 'Are the bears friendly? Nobody will give me a straight answer.', role: 'tourist', temper: 'nervous' },
    { text: 'Crows nicked a sandwich out of my hand. Cheeky lot.' },
    { text: 'Elk Meadow at dawn. Worth getting up for. Just.', temper: 'friendly' },
    // Town life
    { text: 'Best pie in the valley\'s at the TIMBER DINER. Don\'t argue.', temper: 'friendly' },
    { text: 'The mill pays on Friday and the STUMP BAR knows it.', role: 'local' },
    { text: 'Chainsaw bears! Who carves those? I need four.', role: 'tourist', temper: 'chatty' },
    { text: 'The burner glows all night. Like a big orange cuppa.', temper: 'laidback' },
    { text: 'Half the town\'s cars are in the junkyard. The other half soon.', temper: 'grumpy' },
    { text: 'The church bell\'s two minutes slow. Since 1974.', role: 'local', temper: 'chatty' },
    { text: 'Water tower says NORTHRIDGE. In case we forget.', temper: 'laidback' },
    { text: 'I came for a weekend. Three years ago. Still here.', temper: 'laidback' },
    { text: 'It\'s so quiet. Apart from the chainsaws.', role: 'tourist' },
    // Out of town
    { text: 'Six miles to the lake. Four if you don\'t get lost.', country: true },
    { text: 'Nothing but trees out here. Glorious, isn\'t it?', country: true },
    { text: 'Mind the gravel. It throws stones at you.', country: true },
    { text: 'Smell the firs? That\'s free, that is.', country: true, temper: 'laidback' },
    { text: 'Followed a deer trail. Now I\'m following my own footprints.', role: 'tourist', country: true },
    { text: 'Campground\'s full of townies with new boots.', role: 'local', country: true },
    { text: 'My blisters have blisters. Worth it.', role: 'tourist', country: true },
    { text: 'Heard an owl last night. Or a ghost. Owl, probably.', temper: 'nervous', country: true },
  ],
  speeding: [
    { text: 'It\'s a gravel road, not a rally!' },
    { text: 'Slow down! There\'s deer about!' },
    { text: 'You\'ll end up in the junkyard driving like that!' },
    { text: 'Oi! Mind the dust!', country: true },
    { text: 'Thanks for the gravel shower!', country: true, temper: 'grumpy' },
    { text: 'Rally driver, are we?', country: true },
  ],
  nearMiss: [
    { text: 'I nearly joined the deer on the bonnet!' },
    { text: 'Ditch! Ditch! I\'m in the ditch!', country: true },
    { text: 'Out here, of all places!', country: true },
  ],
  rain: [
    { text: 'Rain. Who\'d have thought.', temper: 'grumpy' },
    { text: 'The roads\'ll be mud in an hour.', role: 'local' },
    { text: 'Nice drop for the firs.', temper: 'laidback' },
    { text: 'Proper mountain rain, this. Sideways.', role: 'local' },
    { text: 'I didn\'t bring a coat! Who told me not to bring a coat?', role: 'tourist' },
    { text: 'Under the porch, quick!', temper: 'friendly' },
    { text: 'My boots are full. Both of them.', country: true },
    { text: 'Nowhere to shelter but a tree. Come on, then.', country: true },
  ],
  admire: [
    { text: 'Shiny! Won\'t stay that way on these roads.' },
    { text: 'Nice motor. Bit posh for the gravel.', role: 'local' },
    { text: 'That won\'t pull a log trailer, mind.', role: 'local', temper: 'grumpy' },
  ],
  wanted: [
    { text: 'Hide in the woods. They never find anyone in the woods.' },
    { text: 'Police have got the whole valley out for you!' },
  ],
  warnCops: [
    { text: 'Police up at Mile 12. Take the logging road.' },
  ],
  fleeing: [
    { text: 'Into the trees!' },
    { text: 'Back to the lodge!' },
  ],
  liftAsk: [
    { text: 'Ride back to town? My legs have resigned.', country: true },
  ],
};

const OWN_TALK: Partial<Record<TalkCue, readonly TalkLine[]>> = {
  greet: [
    { text: 'All right? Not many new faces up here. Hello.' },
    { text: 'Hello! You look like you drove up from the coast.', role: 'local' },
    { text: 'Hiya! I\'m {first}. I\'m here for the trees, mainly.', role: 'tourist' },
  ],
  chat: [
    { text: 'Damp, but cheerful. Like the valley.' },
    { text: 'Good, ta. Had pie. Everything\'s better after pie.', temper: 'friendly' },
    { text: 'Fine. Bear knocked my bins over again. Fine.', temper: 'grumpy' },
    { text: 'Lovely! I saw a deer! Up close! It stared at me.', role: 'tourist', temper: 'chatty' },
    { text: 'Getting by. Rain\'s in, kettle\'s on.', role: 'local' },
  ],
  island: [
    { text: 'Route 9 runs up from the coast and stops at the gorge. Nothing past it yet.' },
    { text: 'The road to Low Key\'s open again. Take a jumper anyway. And a towel.' },
    { text: 'North bridge is shut. Mill says next year. Mill always says next year.', role: 'local' },
    { text: 'The mill\'s the heart of the place. Noisy heart, mind.' },
    { text: 'Bears at the bins after dark. Don\'t feed them, don\'t race them.' },
    { text: 'Moose don\'t move for cars. You move for moose.' },
    { text: 'Deer cross at the signs. And everywhere else. Mostly everywhere else.' },
    { text: 'Elk Meadow\'s best at dawn. Bring a flask, it\'s nippy.' },
    { text: 'The junkyard\'s got half the valley\'s cars stacked up. Fancy a door?' },
    { text: 'Campground\'s past Mile 12. Quiet, apart from the bears.' },
    { text: 'The burner by the mill glows all night. Lovely in the fog.' },
    { text: 'Gravel roads up the valley. Grip\'s a rumour on them in the rain.' },
    { text: 'Everyone\'s got a pickup and a dog. Some have two dogs.', role: 'local' },
    { text: 'Came for the hiking. Stayed for the pie, honestly.', role: 'tourist' },
    { text: 'Try {spot}. Proper food, no fuss.' },
    { text: 'Get a coffee at {spot}. You\'ll need it up here.' },
    { text: '{spot}\'s where the town ends up of an evening.' },
    { text: 'Heard {spot}\'s worth a look. Go and see.', temper: 'friendly' },
    { text: 'Avoid {spot} on a Friday. The whole mill\'s in.', temper: 'grumpy' },
    { text: 'Don\'t go in the woods at night. Just... don\'t.', temper: 'nervous' },
    { text: 'Take the long way to {spot}. Past the lake. No rush.', temper: 'laidback' },
    { text: 'Oh, the valley! Where to start! Have you been to {spot}?', temper: 'chatty' },
  ],
  work: [
    { text: 'Mill work. Loud, sawdusty, pays the bills.', worker: true, role: 'local' },
    { text: '{place}. We feed loggers. Loggers eat a lot.', worker: true },
  ],
  idle: [
    { text: 'On holiday! I hike, I eat pie, I sleep. Perfect.', role: 'tourist' },
    { text: 'Retired. I watch the deer and the deer watch me.', role: 'local' },
  ],
  bye: [
    { text: 'Mind the deer on the way.' },
    { text: 'Keep dry, if you can.' },
  ],
};

export const RIDGE_BARK_LINES: BarkBank = borrow(BARK_LINES, OWN_BARKS);
export const RIDGE_TALK_LINES: TalkBank = borrow(TALK_LINES, OWN_TALK);
