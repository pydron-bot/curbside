/**
 * The City's people (docs/systems/city-people.md): Low Key's roster idea on
 * the grid. About 3,000 named people from the city's seed, the same every
 * game: households in the flats over the shops, the tower blocks and Maple
 * Flats' terraces (sized by each building's floors and its district), guests
 * in the hotels, and jobs at the named shops (an awning with a trade on it),
 * Glass Heights' offices, Rustwater's yards, the hotels, the police and fire
 * stations, the hospital and the Pay 'n' Spray bays. Built on Low Key's
 * TownBuilder, so everything that reads islanders (barks, talk-to, memory,
 * the hospital) reads these too. Pure data, no three.js.
 */
import type { Building, City } from './../world/city';
import type { BuildingPlan, Shopfront } from '../world/buildingPlans';
import type { District } from '../world/districts';
import { awningSign, SHOP_WORDS, type ShopWord } from '../world/shopSigns';
import { placeFireStation, placeSprayShops, placeStation } from '../world/landmarks';
import { placeHospital } from '../world/streetSpots';
import { mulberry32 } from '../world/random';
import { SHIRTS } from './crowdLook';
import { TownBuilder, pick, type Hiring, type Islander, type Place, type Workplace } from './islanders';

/** About this many households live in the city (≈2,600 locals at the city's household sizes). */
export const CITY_HOUSEHOLDS = 1240;
/** Guests in the hotels, about. */
export const CITY_GUESTS = 350;
/** Share of the named shops that are someone's job (the rest just aren't anyone's in the roster). */
const SHOP_SHARE = 0.55;
/** Share of locals who work. */
const WORKING_SHARE = 0.62;
/** Storey height for counting flats, m. */
const STOREY = 3.2;

/** Share of each district's floor space that's homes. */
const LIVING: Record<District, number> = { residential: 1, oldtown: 0.7, arts: 0.6, downtown: 0.25, industrial: 0.06 };
/** City households are smaller than the island's: weights for 1..5. */
const FLAT_SIZES = [0.36, 0.34, 0.15, 0.11, 0.04];
const ROOM_GUESTS = [0.3, 0.6, 0.1];

const FIRST = [
  'Aaron', 'Abi', 'Adele', 'Ade', 'Aisha', 'Alfie', 'Amara', 'Amir', 'Anil', 'Annie', 'Archie', 'Arlo', 'Asha', 'Bea', 'Ben', 'Bernie',
  'Bev', 'Bilal', 'Bonnie', 'Brendan', 'Bridget', 'Callum', 'Carmen', 'Chloe', 'Ciaran', 'Colin', 'Connie', 'Craig', 'Dafydd', 'Dawn', 'Deb', 'Declan',
  'Dee', 'Del', 'Desmond', 'Dev', 'Dilys', 'Dot', 'Duncan', 'Eddie', 'Effie', 'Elsie', 'Emeka', 'Enid', 'Erin', 'Fatima', 'Fergus', 'Fern',
  'Fin', 'Fiona', 'Frank', 'Freya', 'Gareth', 'Gemma', 'Geoff', 'Gina', 'Grace', 'Hamid', 'Hannah', 'Harpreet', 'Harry', 'Hazel', 'Hugh', 'Ike',
  'Imogen', 'Isla', 'Ivy', 'Jack', 'Jas', 'Jen', 'Jim', 'Joan', 'Jude', 'Kamal', 'Karen', 'Kev', 'Kezia', 'Kofi', 'Leon', 'Lily',
  'Linh', 'Lorna', 'Lucy', 'Malcolm', 'Marge', 'Maya', 'Mehmet', 'Mick', 'Moira', 'Mo', 'Nadia', 'Naz', 'Ned', 'Niamh', 'Nigel', 'Nisha',
  'Ola', 'Olly', 'Omar', 'Pat', 'Patrice', 'Pauline', 'Pete', 'Phil', 'Precious', 'Priya', 'Raj', 'Reenie', 'Rhys', 'Rob', 'Ron', 'Ruth',
  'Sade', 'Sally', 'Sam', 'Sanjay', 'Seamus', 'Shona', 'Sid', 'Siobhan', 'Stan', 'Sue', 'Tariq', 'Terry', 'Tom', 'Tomasz', 'Tony', 'Trish',
  'Una', 'Val', 'Vik', 'Viv', 'Wanda', 'Wes', 'Winston', 'Yasmin', 'Yusuf', 'Zainab', 'Zara', 'Zoe',
];
const LAST = [
  'Abbott', 'Achebe', 'Ahmed', 'Ashworth', 'Bailey', 'Banerjee', 'Barker', 'Begum', 'Bell', 'Booth', 'Bradley', 'Brennan', 'Briggs', 'Byrne', 'Campbell', 'Carter',
  'Chaudhry', 'Chen', 'Clarke', 'Collins', 'Cooper', 'Cox', 'Croft', 'Daly', 'Davies', 'Dawson', 'Doyle', 'Duffy', 'Dunn', 'Edwards', 'Ellis', 'Evans',
  'Farrell', 'Fenwick', 'Fisher', 'Fletcher', 'Flynn', 'Foster', 'Gallagher', 'Gill', 'Gordon', 'Grant', 'Griffiths', 'Hall', 'Harding', 'Hargreaves', 'Hassan', 'Hayes',
  'Hughes', 'Hussain', 'Iqbal', 'Jackson', 'James', 'Jenkins', 'Johal', 'Jones', 'Kaur', 'Kelly', 'Khan', 'Kowalski', 'Lam', 'Lawson', 'Lee', 'Lloyd',
  'Lowe', 'Lynch', 'MacLeod', 'Malik', 'Marsh', 'Mason', 'McCarthy', 'McKenzie', 'Mensah', 'Mills', 'Mitchell', 'Moore', 'Morgan', 'Morris', 'Murphy', 'Nguyen',
  'Nowak', 'Nwosu', 'Okafor', "O'Brien", 'Osei', 'Owen', 'Parker', 'Parry', 'Patel', 'Pearce', 'Perkins', 'Phillips', 'Price', 'Quinn', 'Rahman', 'Reid',
  'Riley', 'Roberts', 'Rossi', 'Russell', 'Ryan', 'Scott', 'Shah', 'Sharma', 'Shaw', 'Singh', 'Slater', 'Smith', 'Stewart', 'Sullivan', 'Taylor', 'Thomas',
  'Tran', 'Turner', 'Varga', 'Walsh', 'Ward', 'Watts', 'Webb', 'Whitaker', 'Wilson', 'Wong', 'Wright', 'Yilmaz', 'Young', 'Zielinski',
];

/** What a named shop is: what its staff are called, its hours, and names it might trade under. */
interface Trade {
  noun: string;
  staff: readonly [number, number];
  titles: readonly string[];
  shifts: ReadonlyArray<readonly [number, number]>;
  names: readonly string[];
}
const DAY: ReadonlyArray<readonly [number, number]> = [[9, 17], [12, 20]];
const EARLY: ReadonlyArray<readonly [number, number]> = [[6, 14], [10, 18]];
const FOOD: ReadonlyArray<readonly [number, number]> = [[11, 19], [16, 24]];
const LATE: ReadonlyArray<readonly [number, number]> = [[16, 26], [12, 20]];
const t = (noun: string, staff: readonly [number, number], titles: readonly string[], shifts: Trade['shifts'], names: readonly string[]): Trade => ({ noun, staff, titles, shifts, names });
/** Every awning trade but HOTEL (the hotels are their own places), and the station's and hospital's signs (never a shop's). */
const TRADES: Record<Exclude<ShopWord, 'HOTEL' | 'POLICE' | 'HOSPITAL'>, Trade> = {
  CAFE: t('Cafe', [2, 4], ['Owner', 'Barista', 'Barista', 'Waiter'], EARLY, ['the Copper Kettle', 'the Daily Grind', 'Bean There', 'the Steam Room', 'the Teapot']),
  PIZZA: t('Pizza', [2, 4], ['Owner', 'Pizza chef', 'Delivery rider', 'Server'], FOOD, ["Mama Rosa's", 'Slice of Life', 'Dough Bros', 'Pizza Palace']),
  BAR: t('Bar', [3, 6], ['Landlord', 'Bartender', 'Bartender', 'Bouncer', 'Glass collector'], LATE, ['the Rusty Nail', 'the Last Orders', 'the Crooked Spoke', 'the Fox and Fiddle', 'the Velvet Room', 'the Anchor', 'the Lamplighter', 'the Broken Clock']),
  PAWN: t('Pawn', [1, 3], ['Owner', 'Clerk'], [[10, 18]], ['Lucky Pawn', 'Cash for Anything', 'Second Chance Pawn']),
  DELI: t('Deli', [2, 3], ['Owner', 'Counter hand'], [[7, 15], [11, 19]], ['the Corner Deli', "Big Sal's Deli", 'Pickle & Rye']),
  BOOKS: t('Books', [1, 3], ['Owner', 'Bookseller'], DAY, ['Dog-Eared Books', 'the Last Chapter', 'Spine & Page']),
  NAILS: t('Nails', [2, 3], ['Owner', 'Nail tech'], [[10, 18], [12, 20]], ['Polished', 'Nail Envy', 'Glamour Nails']),
  LIQUOR: t('Off-Licence', [1, 3], ['Owner', 'Clerk'], [[10, 18], [16, 24]], ['the Bottle Shop', "Thirsty's", 'Night Owl Wines']),
  DINER: t('Diner', [3, 5], ['Owner', 'Short-order cook', 'Waitress', 'Waiter'], [[6, 14], [14, 22]], ['the Greasy Spoon', "Dot's Diner", 'the Bluebird Diner']),
  TACOS: t('Tacos', [2, 4], ['Owner', 'Cook', 'Server'], FOOD, ['Taco Loco', 'Tacos Tres', 'the Taco Shack']),
  NOODLES: t('Noodles', [2, 4], ['Owner', 'Chef', 'Server'], FOOD, ['Golden Noodle', 'Noodle Bar 88', 'Slurp']),
  GYM: t('Gym', [2, 4], ['Owner', 'Personal trainer', 'Receptionist'], [[6, 14], [14, 22]], ['Iron Works Gym', 'Pump Street Gym', 'Flex']),
  BARBER: t('Barbers', [2, 3], ['Owner', 'Barber'], DAY, ["Sharp's", 'the Clipper Room', 'Fade Away']),
  FLOWERS: t('Flowers', [1, 2], ['Owner', 'Florist'], [[7, 15]], ['Petal & Stem', 'the Bloom Room', "Rosy's"]),
  BAKERY: t('Bakery', [2, 4], ['Baker', 'Baker', 'Counter hand'], [[4, 12], [8, 16]], ['the Daily Loaf', 'Crumbs', 'Rise & Shine Bakery']),
  LAUNDRY: t('Laundrette', [1, 2], ['Owner', 'Attendant'], [[7, 15], [13, 21]], ['Spin City', 'Suds', 'the Wash House']),
  VIDEO: t('Video', [1, 2], ['Owner', 'Clerk'], [[11, 21]], ['Rewind Video', 'VHS Heaven', 'Late Fees']),
  SUSHI: t('Sushi', [2, 4], ['Owner', 'Sushi chef', 'Server'], FOOD, ['Sushi Wave', 'Maki Moto', 'Ocean Roll']),
  GROCERY: t('Grocers', [2, 3], ['Owner', 'Shelf stacker', 'Cashier'], [[7, 15], [14, 22]], ['the Corner Shop', 'Fresh & Fast', 'Open All Hours']),
  RECORDS: t('Records', [1, 2], ['Owner', 'Clerk'], [[11, 19]], ['Spin Cycle Records', 'B-Side', 'the Wax Museum']),
  TATTOO: t('Tattoo', [1, 3], ['Owner', 'Tattoo artist'], [[12, 22]], ['the Ink Well', 'Needle & Thread', 'Skin Deep']),
  DONUTS: t('Donuts', [2, 3], ['Owner', 'Baker', 'Counter hand'], [[5, 13], [10, 18]], ['Hole Lotta Donuts', 'Glazed', 'Sprinkles']),
  PHONES: t('Phones', [1, 3], ['Manager', 'Sales clerk', 'Repair tech'], DAY, ['Phone Doctor', 'Cracked Screens', 'Mobile Zone']),
  CASH: t('Cash', [1, 2], ['Manager', 'Clerk'], DAY, ['Quick Cash', 'Cash Point Plus', 'the Money Tree']),
  SHOES: t('Shoes', [1, 3], ['Manager', 'Sales assistant'], DAY, ['Sole Mates', 'Heel & Toe', 'Kick Box']),
  PETS: t('Pets', [1, 3], ['Owner', 'Clerk', 'Groomer'], [[9, 17]], ['Paws & Claws', 'the Pet Corner', 'Fur Real']),
  TOOLS: t('Hardware', [1, 3], ['Owner', 'Clerk'], [[7, 15], [9, 17]], ['Hammer Time', 'Nuts & Bolts', 'the Tool Shed']),
  TIRES: t('Tyres', [2, 3], ['Owner', 'Fitter'], [[8, 17]], ['Tyre Kingdom', 'Rubber Duck Tyres', 'Fast Fit']),
  ARCADE: t('Arcade', [1, 3], ['Manager', 'Attendant'], [[12, 22], [16, 26]], ['Pixel Palace', 'Insert Coin', 'High Score']),
  COFFEE: t('Coffee', [2, 4], ['Owner', 'Barista'], EARLY, ['Bean Machine', 'Roast', 'Flat White']),
  BURGERS: t('Burgers', [2, 4], ['Manager', 'Cook', 'Cashier'], FOOD, ['Big Bun', 'Patty Wagon', 'the Burger Joint']),
  THRIFT: t('Thrift', [1, 2], ['Manager', 'Volunteer'], [[10, 17]], ['Second Hand Rose', 'Hand Me Down', "Thrifty's"]),
  GALLERY: t('Gallery', [1, 2], ['Curator', 'Gallery assistant'], [[10, 18]], ['Blank Canvas', 'the Loft Gallery', 'Frame Work']),
  WINE: t('Wine Bar', [2, 4], ['Owner', 'Sommelier', 'Server'], [[16, 24], [12, 20]], ['the Cork & Cask', 'Uncorked', 'Vine & Dine']),
  BAGELS: t('Bagels', [2, 3], ['Owner', 'Baker', 'Counter hand'], [[5, 13], [9, 17]], ['Bagel Brothers', 'Hole in One', 'the Bagel Shop']),
  PHARMACY: t('Chemist', [2, 3], ['Pharmacist', 'Pharmacy assistant', 'Cashier'], [[8, 18], [12, 20]], ['Kerbside Chemist', 'Remedy', 'the Pill Box']),
  'DRY CLEAN': t('Dry Cleaners', [1, 2], ['Owner', 'Presser'], [[7, 15], [11, 19]], ['Press Here', 'Spotless', 'Starch & Co']),
  LOANS: t('Loans', [1, 2], ['Manager', 'Loan officer'], [[9, 17]], ['Payday Pals', 'Easy Money Loans', 'Fast Cash Loans']),
  PARTS: t('Motor Parts', [1, 3], ['Owner', 'Counter hand', 'Mechanic'], [[8, 17]], ['Spare Parts', "Rusty's Motor Parts", 'Bolt Bros']),
};

const HOTEL: Workplace = { staff: [3, 7], titles: ['Manager', 'Receptionist', 'Housekeeper', 'Porter', 'Night porter', 'Chef'], shifts: [[7, 15], [15, 23], [23, 31]] };
const HOTEL_NAMES = ['the Grand Hotel', 'the Regency', 'the Belvedere', 'the Crown Hotel', 'Hotel Meridian', 'the Station Hotel', 'the Excelsior', 'the Albany', 'the Carlton Arms', 'the Swan Hotel', 'the Majestic', 'the Kingsway Hotel', 'the Rookery Inn', 'the Partridge Hotel', 'the Mayfair Suites', 'the Cobble Inn'];
const OFFICE: Workplace = { staff: [6, 14], titles: ['Director', 'Manager', 'Accountant', 'Analyst', 'Receptionist', 'Sales rep', 'IT support', 'Office temp', 'Clerk'], shifts: [[8, 17], [9, 18], [10, 19]] };
const OFFICE_NAMES = ['Meridian Insurance', 'Halberd & Finch', 'Glasswing Media', 'Northgate Capital', 'Apex Logistics', 'Pellucid Software', 'Barlow Shaw Legal', 'Quill Accountants', 'Summit Lettings', 'Crane Architects', 'Lantern Advertising', 'Brightwater Bank', 'Kestrel Consulting', 'Ironbridge Holdings', 'Copperleaf Pensions', 'Orbit Telecom', 'Saltire Shipping', 'Vantage Recruitment', 'Harbour Mutual', 'Greyfield Partners', 'Atlas Surveyors', 'Bluebell Marketing', 'Tallow & Wick PR', 'Paragon Estates'];
const YARD: Workplace = { staff: [4, 10], titles: ['Foreman', 'Docker', 'Forklift driver', 'Warehouse hand', 'Crane operator', 'Night watchman'], shifts: [[6, 14], [14, 22], [22, 30]] };
const YARD_NAMES = ['Rustwater Freight', 'Dockside Storage', 'Harbour Scrap', 'Pier 9 Haulage', 'Anchor Bonded Warehouse', 'Saltmarsh Timber', 'Ironside Fabrication', 'Quayside Cold Store', 'Tidewater Containers', 'Rust & Sons Recycling', 'Gantry Logistics', 'Blackwharf Bottling'];
const POLICE: Workplace = { staff: [10, 13], titles: ['Chief', 'Sergeant', 'Officer', 'Officer', 'Officer', 'Dispatcher'], shifts: [[7, 19], [19, 31]] };
const FIRE: Workplace = { staff: [9, 12], titles: ['Captain', 'Firefighter', 'Firefighter', 'Engineer'], shifts: [[7, 31]] };
const HOSPITAL: Workplace = { staff: [16, 22], titles: ['Chief of medicine', 'Nurse', 'Doctor', 'Nurse', 'Paramedic', 'Paramedic', 'Porter', 'Receptionist'], shifts: [[7, 19], [19, 31]] };
const SPRAY: Workplace = { staff: [2, 3], titles: ['Manager', 'Painter'], shifts: [[8, 18]] };

/** The hospital's scrubs, as on Low Key; the yards' hi-vis. */
const SCRUBS = '#5fb8b0';
const HI_VIS = '#f08c2e';
const IDLE = ['Retired', 'Retired', 'Between jobs', 'Works from home', 'Student', 'Student', 'Stay-at-home parent'];

export interface CityTown {
  people: Islander[];
  /** Homes, hotel rooms and workplaces, by index (`Islander.home`, `.job`). */
  places: Place[];
}

const centre = (b: Building): { x: number; z: number } => ({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 });
/** The middle of a shopfront, on its face. */
function frontOf(b: Building, s: Shopfront): { x: number; z: number } {
  const mid = (s.from + s.to) / 2;
  if (s.side === 0) return { x: mid, z: b.minZ };
  if (s.side === 2) return { x: mid, z: b.maxZ };
  return { x: s.side === 1 ? b.maxX : b.minX, z: mid };
}
const floors = (b: Building): number => Math.max(1, Math.round(b.height / STOREY));
const area = (b: Building): number => (b.maxX - b.minX) * (b.maxZ - b.minZ);

/** Build the city's people (the same people for the same city and seed). `plans` from planBuildings(city), in its building order. */
export function buildCitizens(city: City, plans: readonly BuildingPlan[], seed = city.seed): CityTown {
  const rand = mulberry32((seed ^ 0x3c17e5) >>> 0);
  const town = new TownBuilder(rand, FIRST, LAST, ['Visiting', 'Retired']);
  const places: Place[] = [];
  const place = (x: number, z: number, spot: string | null = null): number => places.push({ x, z, spot }) - 1;
  const named = new Set<string>();
  /** A name from `list` nobody's using yet, else "{surname}'s {noun}". */
  const nameFrom = (list: readonly string[], noun: string): string => {
    for (let k = 0; k < 4; k++) {
      const n = pick(list, rand);
      if (!named.has(n)) return named.add(n), n;
    }
    for (let k = 0; k < 20; k++) {
      const n = `${pick(LAST, rand)}'s ${noun}`;
      if (!named.has(n)) return named.add(n), n;
    }
    return noun;
  };

  // What each building holds: homes by floor space, a hotel, named shops.
  const hotels: Array<{ b: Building; name: string; size: number }> = [];
  const shops: Array<{ b: Building; s: Shopfront; trade: Trade }> = [];
  let living = 0;
  const homeSpace = city.buildings.map((b, i) => {
    const plan = plans[i];
    let hotel = false;
    for (const s of plan.shopfronts) {
      if (!s.awning) continue;
      const word = awningSign(s, b, city.seed).word;
      if (word < 0) continue;
      const w = SHOP_WORDS[word];
      if (w === 'HOTEL') hotel = true;
      else if (w !== 'POLICE' && w !== 'HOSPITAL') shops.push({ b, s, trade: TRADES[w] });
    }
    // Ground floors with shops aren't homes; a hotel's floors are its rooms.
    const up = floors(b) - (plan.shopfronts.length > 0 ? 1 : 0);
    if (hotel) {
      hotels.push({ b, name: '', size: area(b) * floors(b) });
      return 0;
    }
    const space = area(b) * Math.max(0, up) * LIVING[b.district];
    living += space;
    return space;
  });

  // Households, spread over the buildings by their floor space (each flat its own place, at the building).
  city.buildings.forEach((b, i) => {
    const want = (homeSpace[i] / (living || 1)) * CITY_HOUSEHOLDS;
    const n = Math.floor(want) + (rand() < want - Math.floor(want) ? 1 : 0);
    const c = centre(b);
    for (let k = 0; k < n; k++) town.household('local', place(c.x, c.z), FLAT_SIZES);
  });
  // Guests, over the hotels by size.
  const hotelSpace = hotels.reduce((sum, h) => sum + h.size, 0) || 1;
  for (const h of hotels) {
    h.name = nameFrom(HOTEL_NAMES, 'Hotel');
    const rooms = Math.round((h.size / hotelSpace) * (CITY_GUESTS / 1.8));
    const c = centre(h.b);
    for (let r = 0; r < rooms; r++) town.household('tourist', place(c.x, c.z), ROOM_GUESTS);
  }

  // Workplaces.
  const workers = town.workers(WORKING_SHARE);
  const hiring: Hiring[] = [];
  const job = (x: number, z: number, w: Workplace, name: string, uniform: string | null, spot = true): void => {
    const want = w.staff[0] + Math.floor(rand() * (w.staff[1] - w.staff[0] + 1));
    hiring.push({ i: place(x, z, spot ? name : null), w, name, uniform, want, hired: 0 });
  };
  const station = placeStation(city);
  job(station.x, station.z, POLICE, 'the police station', null, false);
  const fire = placeFireStation(city);
  if (fire) job(fire.x, fire.z, FIRE, 'the fire station', null, false);
  const hospital = placeHospital(city);
  job(hospital.x, hospital.z, HOSPITAL, 'the hospital', SCRUBS);
  for (const s of placeSprayShops(city)) job(s.x, s.z, SPRAY, "the Pay 'n' Spray", pick(SHIRTS, rand), false);
  for (const h of hotels) {
    const c = centre(h.b);
    job(c.x, c.z, HOTEL, h.name, pick(SHIRTS, rand));
  }
  // Offices: Glass Heights' tallest blocks without a shop; yards: Rustwater's biggest sheds.
  const biggest = (d: District, n: number, by: (b: Building) => number, ok: (i: number) => boolean): Building[] =>
    city.buildings
      .map((b, i) => ({ b, i }))
      .filter(({ b, i }) => b.district === d && ok(i))
      .sort((p, q) => by(q.b) - by(p.b))
      .slice(0, n)
      .map(({ b }) => b);
  for (const b of biggest('downtown', OFFICE_NAMES.length, (b) => area(b) * floors(b), (i) => plans[i].shopfronts.length === 0 && homeSpace[i] >= 0)) {
    const c = centre(b);
    job(c.x, c.z, OFFICE, nameFrom(OFFICE_NAMES, 'Offices'), null);
  }
  for (const b of biggest('industrial', YARD_NAMES.length, area, () => true)) {
    const c = centre(b);
    job(c.x, c.z, YARD, nameFrom(YARD_NAMES, 'Yard'), HI_VIS);
  }
  // A share of the named shops, each under a name of its own.
  for (const { b, s, trade } of shops) {
    if (rand() >= SHOP_SHARE) continue;
    const at = frontOf(b, s);
    const w: Workplace = { staff: trade.staff, titles: trade.titles, shifts: trade.shifts };
    job(at.x, at.z, w, nameFrom(trade.names, trade.noun), pick(SHIRTS, rand));
  }
  // The round-robin's order is the workplaces' own: shuffle it so the shops at the end aren't the ones left short.
  for (let i = hiring.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [hiring[i], hiring[j]] = [hiring[j], hiring[i]];
  }
  // The stations and the hospital are never short-staffed: they hire first.
  hiring.sort((a, b) => (essential(b) ? 1 : 0) - (essential(a) ? 1 : 0));
  town.staff(workers, hiring);
  // Jobs left over go to people who live out of town (not in the roster).
  town.idleTitles(IDLE);
  return { people: town.people, places };
}

const essential = (h: Hiring): boolean => h.w === POLICE || h.w === FIRE || h.w === HOSPITAL;
