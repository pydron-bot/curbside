/**
 * What the player says on the talk panel (game/talk.ts, ui/talkPanel.ts):
 * each choice's words, picked per conversation to suit who they're talking
 * to (local or tourist, a job or not, the hour, how they greeted the player,
 * a hospital bed) and changed for a follow-up once the choice has been asked.
 * The choice itself (and what it does) stays the same; only the words vary.
 *
 * Fill-ins: {first} their first name, {place} where they work (worker lines
 * only), {time} the part of the day, {tip} the tip ("$20"). Keep them short:
 * a button holds about 30 characters.
 */
import type { IslanderRole } from './islanders';
import type { TalkChoice } from './talk';
import type { TalkCue } from './talkTypes';

/**
 * What's true of the conversation that a line can need:
 * - new / again: never talked before, or have (neutral).
 * - fond / grudge: they like the player, or don't (they still talked).
 * - robbed: the player mugged them before.
 * - visit: a hospital bed.
 * - news: there's a story going round they haven't told (picking it gets them telling it).
 */
/** Whose words: Low Key's, the City's or Northridge's. */
export type MapVoice = 'key' | 'city' | 'ridge';

export type PromptTag = 'new' | 'again' | 'fond' | 'grudge' | 'robbed' | 'visit' | 'news';

export interface PromptLine {
  text: string;
  role?: IslanderRole;
  /** true: only to someone with a job; false: only to someone without. */
  worker?: boolean;
  /** [from, to) in game hours; `to` past 24 runs over midnight. */
  hours?: readonly [number, number];
  when?: PromptTag;
  /** A follow-up: only once the choice has been picked this conversation, and then preferred. */
  after?: boolean;
  /** One map's only: Low Key, the City or Northridge. */
  map?: MapVoice;
  /** Answered from this cue instead of the choice's own (a grudge doesn't answer "are we good?" with the weather). */
  cue?: TalkCue;
}

export type PromptBank = Record<TalkChoice, readonly PromptLine[]>;

const MORNING = [5, 12] as const;
const AFTERNOON = [12, 17] as const;
const EVENING = [17, 21] as const;
const NIGHT = [21, 29] as const;

export const PLAYER_LINES: PromptBank = {
  chat: [
    { text: 'How\'s it going?' },
    { text: 'How are you doing?' },
    { text: 'How\'s your day been?' },
    { text: 'How\'s life?' },
    { text: 'You doing alright?' },
    { text: 'How are things?' },
    { text: 'What\'s new with you?' },
    { text: 'Keeping busy?' },
    { text: 'Good morning! How are you?', hours: MORNING },
    { text: 'Up early, huh?', hours: [5, 9] },
    { text: 'How\'s the afternoon going?', hours: AFTERNOON },
    { text: 'Evening. How was your day?', hours: EVENING },
    { text: 'Out late, huh?', hours: NIGHT },
    { text: 'Can\'t sleep either?', hours: [0, 5] },
    { text: 'Enjoying your stay?', role: 'tourist' },
    { text: 'Having fun out here?', role: 'tourist' },
    { text: 'Busy at {place}?', worker: true },
    { text: 'How\'s work treating you?', worker: true },
    { text: 'Nice to meet you. How are you?', when: 'new' },
    { text: 'Hi, I\'m new around here.', when: 'new' },
    { text: 'Good to see you again.', when: 'again' },
    { text: 'Hey again. How\'s it going?', when: 'again' },
    { text: '{first}! How\'s things?', when: 'again' },
    { text: '{first}! How\'ve you been?', when: 'fond' },
    { text: 'Always good to see you.', when: 'fond' },
    { text: 'Still mad at me?', when: 'grudge', cue: 'greetGrudge' },
    { text: 'Are we good?', when: 'grudge', cue: 'greetGrudge' },
    { text: 'Look, about before...', when: 'grudge', cue: 'greetGrudge' },
    { text: 'No hard feelings?', when: 'grudge', cue: 'greetGrudge' },
    { text: 'How are you feeling?', when: 'visit' },
    { text: 'They treating you okay?', when: 'visit' },
    { text: 'Heard any news?', when: 'news' },
    { text: 'What\'s everyone talking about?', when: 'news' },
    { text: 'Anything happen lately?', when: 'news' },
    { text: 'What\'s the gossip?', when: 'news' },
    { text: 'And otherwise?', after: true },
    { text: 'Anything else new?', after: true },
    { text: 'What else is going on?', after: true },
    { text: 'Go on, what else?', after: true },
    { text: 'And apart from that?', after: true },
  ],
  island: [
    { text: 'What\'s good here?' },
    { text: 'Where\'s good around here?' },
    { text: 'Any tips for a newcomer?' },
    { text: 'What\'s worth seeing?' },
    { text: 'What should I know about here?' },
    { text: 'Tell me about this place.' },
    { text: 'What\'s the local secret?' },
    { text: 'Know anywhere fun?' },
    { text: 'What\'s island life like?', map: 'key' },
    { text: 'Tell me about the island.', map: 'key' },
    { text: 'What\'s there to do on Low Key?', map: 'key' },
    { text: 'What\'s this city like?', map: 'city' },
    { text: 'Tell me about the city.', map: 'city' },
    { text: 'What\'s the city got going on?', map: 'city' },
    { text: 'What\'s mountain life like?', map: 'ridge' },
    { text: 'Tell me about the valley.', map: 'ridge' },
    { text: 'What\'s on in Northridge?', map: 'ridge' },
    { text: 'Found anywhere good yet?', role: 'tourist' },
    { text: 'Seen the sights yet?', role: 'tourist' },
    { text: 'You know this place well?', role: 'local' },
    { text: 'What do the locals know?', role: 'local' },
    { text: 'What\'s it like out there?', when: 'visit' },
    { text: 'Anything going on around town?', when: 'news' },
    { text: 'What\'s the word on the street?', when: 'news' },
    { text: 'Anywhere else?', after: true },
    { text: 'What else?', after: true },
    { text: 'Anything else I should know?', after: true },
    { text: 'Got any more tips?', after: true },
    { text: 'Go on, tell me more.', after: true },
  ],
  about: [
    { text: 'Who do you know?' },
    { text: 'Who should I meet?' },
    { text: 'Know anyone interesting?' },
    { text: 'Who\'s who around here?' },
    { text: 'Who do you hang out with?' },
    { text: 'Tell me about your people.' },
    { text: 'Who\'s worth knowing?' },
    { text: 'Who\'s your crowd, {first}?', when: 'fond' },
    { text: 'Who\'s been visiting you?', when: 'visit' },
    { text: 'Anyone else?', after: true },
    { text: 'Who else?', after: true },
    { text: 'Know anyone else?', after: true },
    { text: 'And who else is around?', after: true },
  ],
  work: [
    { text: 'What do you do?' },
    { text: 'What do you do all day?' },
    { text: 'What keeps you busy?' },
    { text: 'What\'s the job?', worker: true },
    { text: 'What do you do for work?', worker: true },
    { text: 'How\'s work?', worker: true },
    { text: '{place}, right?', worker: true },
    { text: 'What\'s the work like?', worker: true },
    { text: 'Off to work?', worker: true, hours: [5, 10] },
    { text: 'Working at the moment?', worker: false, role: 'local' },
    { text: 'How do you spend your days?', worker: false, role: 'local' },
    { text: 'What brings you here?', role: 'tourist' },
    { text: 'Here for a break?', role: 'tourist' },
    { text: 'What do you do outside here?', when: 'visit' },
    { text: 'Do you like it?', worker: true, after: true },
    { text: 'Best part of the job?', worker: true, after: true },
    { text: 'Is it hard work?', worker: true, after: true },
    { text: 'And how\'s that going?', worker: false, after: true },
    { text: 'Must be nice. What else?', worker: false, after: true },
  ],
  tip: [
    { text: 'Here, have {tip}' },
    { text: 'Have {tip} on me' },
    { text: 'Treat yourself: {tip}' },
    { text: 'Get yourself a coffee: {tip}' },
    { text: 'A little something: {tip}' },
    { text: 'Take this, go on: {tip}' },
    { text: 'Breakfast\'s on me: {tip}', hours: MORNING },
    { text: 'Lunch is on me: {tip}', hours: [11, 15] },
    { text: 'Get a drink on me: {tip}', hours: [17, 26] },
    { text: 'For your trouble: {tip}', worker: true },
    { text: 'Enjoy your stay: {tip}', role: 'tourist' },
    { text: 'For a friend: {tip}', when: 'fond' },
    { text: 'To make up for it: {tip}', when: 'grudge' },
    { text: 'Get well soon: {tip}', when: 'visit' },
    { text: 'For the vending machine: {tip}', when: 'visit' },
    { text: 'Have another {tip}', after: true },
    { text: 'Here\'s {tip} more', after: true },
  ],
  threaten: [
    { text: 'Hand over your cash' },
    { text: 'Wallet. Now.' },
    { text: 'Empty your pockets' },
    { text: 'Give me your money' },
    { text: 'Pay up, or else' },
    { text: 'Cash. Don\'t make me ask.' },
    { text: 'Dark out, huh? Hand it over.', hours: NIGHT },
    { text: 'Tourist tax. Pay up.', role: 'tourist' },
    { text: 'Payday? Hand it over.', worker: true },
    { text: 'Same as last time. Pay up.', when: 'robbed' },
    { text: 'You know how this goes.', when: 'robbed' },
    { text: 'Sorry, {first}. Wallet.', when: 'fond' },
  ],
  bye: [
    { text: 'See you' },
    { text: 'Take it easy' },
    { text: 'Catch you later' },
    { text: 'Gotta go' },
    { text: 'See you around' },
    { text: 'Have a good one' },
    { text: 'Have a good day', hours: [5, 16] },
    { text: 'Enjoy your evening', hours: EVENING },
    { text: 'Night!', hours: NIGHT },
    { text: 'Get home safe', hours: NIGHT },
    { text: 'Don\'t work too hard', worker: true },
    { text: 'Enjoy the trip', role: 'tourist' },
    { text: 'Always a pleasure, {first}', when: 'fond' },
    { text: 'I\'ll leave you be', when: 'grudge' },
    { text: 'Get well soon', when: 'visit' },
    { text: 'Feel better', when: 'visit' },
    { text: 'Cheers, see you', map: 'city' },
    { text: 'Stay cool', map: 'key' },
    { text: 'Keep warm', map: 'ridge' },
  ],
};

/** The bank for one map: its own lines and the shared ones. */
export function promptsFor(map: MapVoice): PromptBank {
  const out = {} as Record<TalkChoice, readonly PromptLine[]>;
  for (const [choice, lines] of Object.entries(PLAYER_LINES) as Array<[TalkChoice, readonly PromptLine[]]>) out[choice] = lines.filter((l) => !l.map || l.map === map);
  return out;
}

export const KEY_PROMPTS = promptsFor('key');
export const CITY_PROMPTS = promptsFor('city');
export const RIDGE_PROMPTS = promptsFor('ridge');
