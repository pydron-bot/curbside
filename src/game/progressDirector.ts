/**
 * Progression, wired to the game: the career (cash, stats, save), banking
 * chains into cash, the bills for getting WASTED or BUSTED, Pay 'n' Spray
 * prices, the safehouse shop, the CHAOS RUN mode and the free-roam
 * activities (frenzies, packages, races, exports, taxi fares, payphone
 * missions), plus their HUD, cards, radar blips and markers.
 *
 * main.ts creates one and calls: step(dt) every sim step, update(dt) every
 * frame, simScale() on the time it feeds the sim (cards freeze the game, the
 * end of a Chaos Run slows it to a stop), holdControls (a race or run's
 * 3-2-1), blocksInput (a card is up), pinned (cars traffic upkeep must
 * keep), payRespray (HeatDeps.pay), restart() and enterTitle().
 */
import type { ColorRepresentation, Scene } from 'three';
import { createVehicleState, type VehicleArchetype } from '../entities/vehicle';
import type { GlowSprites } from '../render/glowSprites';
import { MARK, ProgressProps, beacon, chevrons, groundRing, nearView } from '../render/progressLook';
import { worldUniforms } from '../render/shaderLib';
import type { Panel } from '../ui/menu';
import { ProgressHud } from '../ui/progressHud';
import { DialogueCard, ResultsCard, ShopSheet, StatsSheet, type StatsModel } from '../ui/progressScreens';
import type { BlipOptions } from '../ui/radar';
import { RADAR_LEGEND } from '../ui/radarLegend';
import { fmt } from '../ui/scoreHud';
import { formatDuration } from './runStats';
import type { Rect } from '../world/city';
import { ChaosRunMode } from './modes/chaosRunMode';
import { CHAOS_RUN_ID } from './modes/chaosRun';
import type { Mode, ModeCtx, ProgressDeps } from './modes/context';
import { ExportMode } from './modes/exportMode';
import { ORDERS_PER_LIST, exportList } from './modes/exports';
import { ACTIVE_FRENZIES } from './modes/frenzies';
import { FrenzyMode } from './modes/frenzyMode';
import { MissionMode } from './modes/missionMode';
import { AreaMode } from './modes/areaMode';
import { GangMode } from './modes/gangMode';
import { GANGS, RESPECT_MAX } from './gangs';
import { AreaCard } from '../ui/areaCard';
import { PACKAGE_COUNT, knownPackageIndices } from './modes/packages';
import { PackageMode } from './modes/packageMode';
import { SAFEHOUSE } from './modes/places';
import { RaceMode } from './modes/raceMode';
import { RACES, formatRaceTime } from './modes/races';
import { SHOP_ITEMS, TOUGH_SKIN_HEALTH, canBuy, sprayPrice } from './modes/shop';
import { TaxiMode } from './modes/taxiMode';
import { LiftMode } from './modes/liftMode';
import { ServiceMode } from './modes/serviceMode';
import { DeliveryMode } from './modes/deliveryMode';
import { PERKS, PERK_RANKS, levelFor, pendingLevels, rankOf } from './cred';
import { CredKeeper } from './credKeeper';
import { BUST_FINE } from './heat';
import { MAX_ARMOUR, MAX_HEALTH } from './player';
import type { Vehicle } from './population';
import { Progress, bustFine, hospitalBill } from './progress';
import { ChainBank, chainLive } from './progressBank';
import { pruneSave } from './progressSave';
import { PART_NAMES, TAXI_GOAL, completion, completionBreakdown, roadParts, type CompletionTotals } from './progressStats';
import { OPENING_JOB, SIDE_MODES, pastOpening, sideModesOpen, stillToCome, titleOffer, type TitleOffer } from './opening';
import { OpeningMode } from './modes/openingMode';
import { len2 } from '../core/len';
import { settings } from '../core/settings';
import { content } from './content';
import { WORLD_ENTRY, watchLine } from '../world/mapChoice';
import { worldMap } from '../world/worldMap';

/** Stand on the safehouse door this long to open the shop, s. */
const SHOP_HOLD = 0.4;
const SHOP_REACH = 1.7;
/** The pause menu offers the shop this close to the safehouse, m. */
const SHOP_NEAR = 45;
/** The way into the safehouse (its place faces off the street). */
const HOME_FACING = content().safehouse?.heading ?? 0;

export interface DirectorDeps extends ProgressDeps {
  scene: Scene;
  /** Filled with the cars population upkeep must keep (main.ts passes it to maintain()). */
  pinned: Vehicle[];
}

export class ProgressDirector implements ModeCtx {
  readonly deps: ProgressDeps;
  readonly progress: Progress;
  readonly ui: ProgressHud;
  busy: string | null = null;
  holdControls = false;
  /** The world held still from outside (the crossing's mist while a map loads or the page leaves: game/crossingRuntime.ts). */
  frozen = false;
  /** Cars population upkeep must not recycle (activities' cars). */
  readonly pinned: Vehicle[];
  readonly chaos: ChaosRunMode;
  readonly frenzies: FrenzyMode;
  readonly packages: PackageMode;
  readonly races: RaceMode;
  readonly exports: ExportMode;
  readonly taxi: TaxiMode;
  /** Someone fond of the player asking for a lift home (an NPC action). */
  readonly lift: LiftMode;
  /** Borrowed Blues: duty pay for the hose and the tow side job, Vex's tow contracts. */
  readonly service: ServiceMode;
  /** The player's delivery (W3-C): the card, the clock and the door. */
  readonly delivery: DeliveryMode;
  readonly missions: MissionMode;
  /** The live cold open (V2-07). */
  readonly opening: OpeningMode;
  readonly gangs: GangMode;
  readonly area: AreaMode;
  /** CRED, LEVEL UP and the perks' effects. */
  readonly cred: CredKeeper;
  private readonly modes: Mode[];
  /** Taxi fares and the Chaos Run: on any map with roads, and then they count toward its 100% (its own save). */
  private readonly roadModes = roadParts(worldMap());
  private readonly props: ProgressProps;
  private readonly bank = new ChainBank();
  private readonly results: ResultsCard;
  private readonly dialogue: DialogueCard;
  private readonly shop: ShopSheet;
  private readonly stats: StatsSheet;
  private readonly shopButton: HTMLButtonElement;
  private readonly titleCash: HTMLElement;
  /** Panels freezing the game right now. */
  private readonly modals: Panel[] = [];
  private shopHeld = 0;
  private shopArmed = true;
  private nearShop = false;
  private sprayShown: unknown = null;
  private homeBlip = false;
  /** The side modes were open last step (a story job opening them says so). */
  private sideOpen: boolean;
  /** OBSERVE has been offered (its notice waits for a quiet moment; once, REPLAY OPENING or not). */
  private observeTold: boolean;
  private observeNotice = false;

  constructor(d: DirectorDeps) {
    this.deps = d;
    this.pinned = d.pinned;
    this.progress = new Progress();
    // Ids this build doesn't have can't count (missions' ids once the jobs are built, below).
    pruneSave(this.progress.data, {
      packages: knownPackageIndices(),
      frenzies: ACTIVE_FRENZIES.map((f) => f.id),
      exportOrders: exportList(this.progress.data.exports.lists).map((o) => o.id),
    });
    this.progress.track(d.bus, () => this.live, () => d.playing());
    // The free-roam best is the save's (a Chaos Run swaps in its own).
    d.hud.setBest(this.progress.best('free'));
    this.ui = new ProgressHud(document.body, d.hud.score.el, d.audio);
    this.ui.setCash(this.progress.cash);
    this.progress.onCash((c) => this.ui.setCash(c.total, c.amount));
    this.results = new ResultsCard(document.body);
    this.dialogue = new DialogueCard(document.body, d.audio);
    this.shop = new ShopSheet(document.body, d.audio, SHOP_ITEMS, d.haptics ?? null);
    this.stats = new StatsSheet(document.body, d.audio);
    this.props = new ProgressProps(d.look.props);
    for (const o of this.props.objects) d.scene.add(o);

    this.chaos = new ChaosRunMode(this, this.results);
    this.frenzies = new FrenzyMode(this);
    this.packages = new PackageMode(this);
    this.races = new RaceMode(this);
    this.exports = new ExportMode(this, d.city);
    this.taxi = new TaxiMode(this);
    this.lift = new LiftMode(this);
    this.missions = new MissionMode(this, this.exports.docks, this.dialogue);
    this.service = new ServiceMode(this, d.tools ?? null, this.dialogue);
    this.delivery = new DeliveryMode(this, d.deliveries ?? null);
    pruneSave(this.progress.data, { missions: this.missions.missions.map((m) => m.id) });
    this.opening = new OpeningMode(this, this.missions);
    this.sideOpen = sideModesOpen(this.progress.data);
    this.observeTold = pastOpening(this.progress.data) || settings.testTools;
    this.gangs = new GangMode(this);
    this.area = new AreaMode(this, new AreaCard(document.body), this.gangs);
    // Perks are off while a score or a time is being set.
    this.cred = new CredKeeper(this, () => this.chaos.active || this.races.running);
    // Card owners first: a running mode claims the activity card before a passive one.
    // The opening before the missions: it starts its job, and sees the player get in before the job does.
    // Each runs where the map's content has its part (the rest are built, as other code holds them, but never run).
    const has: Array<[Mode, boolean]> = [
      [this.chaos, true],
      [this.frenzies, ACTIVE_FRENZIES.length > 0],
      [this.races, RACES.length > 0],
      [this.opening, OPENING_JOB !== null],
      [this.missions, this.missions.missions.length > 0],
      [this.taxi, true],
      [this.lift, true],
      [this.service, true],
      [this.delivery, true],
      [this.exports, this.exports.docks !== null],
      [this.packages, PACKAGE_COUNT > 0],
      [this.gangs, GANGS.length > 0],
      [this.area, true],
    ];
    this.modes = has.filter(([, on]) => on).map(([m]) => m);

    // --- Title, pause and settings ---
    this.titleCash = document.createElement('div');
    this.titleCash.className = 'title-cash';
    this.titleCash.innerHTML = 'CASH <b></b>';
    d.frontDoor.title.addInfo(this.titleCash);
    d.frontDoor.title.gateExtras(() => this.offer.extras);
    this.refreshTitle();
    d.frontDoor.pause.addButton('PROGRESS', 'chevron', () => this.openStats());
    this.shopButton = d.frontDoor.pause.addButton('SHOP', 'plusSquare', () => this.openShop());
    this.shopButton.hidden = true;
    // In play it throws the run away: the link asks twice.
    d.frontDoor.settings.addLink('STORY', 'REPLAY OPENING', () => this.replayOpening(), () => !d.frontDoor.inTitle);

    // --- Banking, bills, perks ---
    d.bus.on('award', (e) => {
      if (this.live) this.bank.add(e.award.points, d.heat.wanted.level);
    });
    d.bus.on('playerDied', () => this.lifeLost(false));
    d.bus.on('busted', () => this.lifeLost(true));
    // Banners raised by a death or arrest (MISSION FAILED, RACE OVER) wait for the respawn.
    this.ui.holdBanners = () => d.playing() && !this.live;
    d.bus.on('respawn', () => {
      this.applyUpgrades(true);
      this.ui.releaseBanner();
    });
    d.bus.on('pause', (e) => {
      if (e.paused) this.progress.flush();
      // Resuming over a card: keep the world quiet.
      else if (this.modals.length) d.audio.setPaused(true);
    });
    document.addEventListener('visibilitychange', () => document.hidden && this.progress.flush());
    window.addEventListener('pagehide', () => this.progress.flush());

    d.look.addGlowSource((g, view) => this.glow(g, view));
    this.applyUpgrades(true);
  }

  // --- ModeCtx ---

  get live(): boolean {
    const p = this.deps.player;
    return this.deps.playing() && p.alive && !p.arrested;
  }

  get freeRoam(): boolean {
    return this.deps.playing() && !this.chaos.active;
  }

  get sideModes(): boolean {
    return this.freeRoam && sideModesOpen(this.progress.data);
  }

  /** What the title (and the pause menu's OBSERVE) offers this save: with no story to pass, the extras are open. */
  get offer(): TitleOffer {
    return titleOffer(this.progress.data, settings.testTools);
  }

  get focusRing(): boolean {
    return this.deps.input.lastDevice !== 'touch';
  }

  pay(amount: number, reason: string, label: string): number {
    const paid = this.progress.earn(amount, reason);
    if (paid > 0) this.notice(`${label} +$${fmt(paid)}`, 'cash');
    return paid;
  }

  notice(text: string, kind = 'progress'): void {
    this.deps.hud.score.notice(text, kind);
  }

  spawnCar(archetype: VehicleArchetype, paint: ColorRepresentation, x: number, z: number, heading: number): Vehicle {
    const v = this.deps.population.takeVehicle(archetype, paint);
    // Lent by the police pool's helper, but it's an ordinary parked car.
    v.police = false;
    v.ai = null;
    Object.assign(v.sim, createVehicleState(x, z, heading));
    Object.assign(v.prev, v.sim);
    this.pinned.push(v);
    return v;
  }

  /** Bank the open chain now, live or not (a timed run is over: nothing can lose it any more). */
  bankChain(): void {
    if (!this.bank.open) return;
    const links = this.bank.links;
    const cash = this.bank.close(this.packages.bankBonus * this.cred.fx.bank);
    if (cash <= 0) return;
    this.progress.earn(cash, 'chain');
    const s = this.progress.stats;
    s.bestChain = Math.max(s.bestChain, cash);
    this.notice(links > 1 ? `BANKED $${fmt(cash)}` : `+$${fmt(cash)}`, 'cash');
  }

  pin(v: Vehicle): void {
    if (!this.pinned.includes(v)) this.pinned.push(v);
  }

  unpin(v: Vehicle): void {
    const i = this.pinned.indexOf(v);
    if (i >= 0) this.pinned.splice(i, 1);
  }

  board(v: Vehicle): void {
    const { player, rig } = this.deps;
    if (player.driving) player.exit();
    player.ped.x = v.sim.x;
    player.ped.z = v.sim.z;
    player.enter(v);
    rig.snapTo(v.sim.x, v.sim.z);
  }

  openModal(panel: Panel): void {
    if (this.modals.includes(panel)) return;
    this.modals.push(panel);
    this.deps.frontDoor.openPanel(panel);
    this.deps.input.resetActions();
    this.deps.audio.setPaused(true);
  }

  closeModal(panel: Panel): void {
    const i = this.modals.indexOf(panel);
    if (i < 0) return;
    this.modals.splice(i, 1);
    this.deps.frontDoor.closePanel(panel);
    this.deps.input.resetActions();
    if (this.modals.length === 0) this.deps.audio.setPaused(false);
  }

  blip(id: string, opts: BlipOptions): void {
    this.deps.radar.setBlip(id, opts);
  }

  unblip(id: string): void {
    this.deps.radar.removeBlip(id);
  }

  // --- Hooks for main.ts ---

  /** A card is up: gameplay input is ignored (menus get it). */
  get blocksInput(): boolean {
    return this.modals.length > 0;
  }

  /** Multiplier on the time fed to the sim: 0 under a card, easing to 0 as a Chaos Run ends. */
  simScale(): number {
    if (this.modals.length || this.frozen) return 0;
    return this.chaos.simScale();
  }

  /** One sim step. */
  step(dt: number): void {
    if (!this.deps.playing()) return;
    this.progress.step(dt);
    this.cred.step(dt);
    this.applyUpgrades(false);
    for (const m of this.modes) m.step(dt);
    // Bank the chain once the combo runs out.
    if (this.bank.open && !chainLive(this.deps.score)) this.bankChain();
    if (SAFEHOUSE) this.stepShop(dt, SAFEHOUSE);
    const open = sideModesOpen(this.progress.data);
    if (open !== this.sideOpen) {
      this.sideOpen = open;
      if (open) {
        this.notice('SIDE JOBS OPEN · CHAOS RUN ON THE TITLE', 'progress');
        this.notice(`${SIDE_MODES.slice(1).join(', ').toUpperCase()} IN THE STREETS`, 'progress');
      }
    }
    this.stepObserveNotice();
    // Free roam's best as it's beaten (the Chaos Run records its own at the end).
    const total = this.deps.score.total;
    if (!this.chaos.active && !this.deps.player.tainted && total > this.progress.best('free')) this.progress.recordBest('free', total);
  }

  /** Per frame (real time, not while paused). */
  update(dt: number): void {
    const ui = this.ui;
    ui.update(dt);
    if (!this.deps.playing()) return;
    this.cred.update(dt);
    let claimed = false;
    for (const m of this.modes) if (!claimed && m.hud(dt)) claimed = true;
    if (!claimed) ui.activity(null);
    let prompt: string | null = null;
    if (!this.blocksInput) {
      if (this.nearShop && this.freeRoam && !this.busy) prompt = 'SAFEHOUSE SHOP · STEP ON THE DOOR';
      for (let i = 0; i < this.modes.length && prompt === null; i++) prompt = this.modes[i].prompt();
    }
    ui.prompt(prompt);
    this.sprayNotice();
  }

  /** Pay 'n' Spray (HeatDeps.pay): the respray costs cash; broke means no respray. */
  payRespray(baseCost: number): boolean {
    const price = this.progress.has('spraycard') ? sprayPrice(true) : baseCost;
    if (this.progress.spend(price, 'respray')) {
      this.notice(`SPRAY −$${fmt(price)}`, 'police');
      return true;
    }
    this.ui.banner('NO CASH, NO SPRAY', 'fail', `A RESPRAY COSTS $${fmt(price)}`);
    this.deps.audio.ui('fail');
    return false;
  }

  /** The pause menu's RESTART: a Chaos Run starts over; true if handled here. */
  restart(): boolean {
    if (this.chaos.active) {
      this.chaos.retry();
      return true;
    }
    this.resetAll();
    return false;
  }

  /** Quit to the title: everything stops, the title shows the career. */
  enterTitle(): void {
    this.resetAll();
    this.refreshTitle();
  }

  /** A fresh run from the title (PLAY or a mode): free roam starts clean. */
  startRun(): void {
    this.resetAll();
  }

  // --- Internals ---

  private resetAll(): void {
    for (const m of this.modes) m.reset();
    this.cred.reset();
    for (const p of [...this.modals]) {
      p.hide?.();
      this.closeModal(p);
    }
    this.bank.clear();
    this.busy = null;
    this.holdControls = false;
    this.pinned.length = 0;
    this.deps.radar.clearWaypoint();
    this.ui.activity(null);
    this.ui.prompt(null);
    this.ui.clearBanner();
    this.progress.flush();
  }

  /**
   * The share of the score a bust takes. A Chaos Run's bust takes none: being
   * cut short is the cost (as WASTED), and its results card and recorded best
   * must add up to the breakdown.
   */
  bustShare(): number {
    return this.chaos.active ? 0 : BUST_FINE;
  }

  /** WASTED or BUSTED: the open chain is lost, and the bill comes. */
  private lifeLost(busted: boolean): void {
    if (!this.deps.playing()) return;
    const lost = this.bank.lose();
    if (lost > 0) this.notice(`CHAIN LOST · ${fmt(lost)}`, 'lost');
    const cash = this.progress.cash;
    // HUSTLER takes a share off.
    const due = Math.round((busted ? bustFine(cash) : hospitalBill(cash)) * this.cred.fx.bills);
    const taken = this.progress.charge(due, busted ? 'fine' : 'hospital');
    if (taken > 0) this.notice(busted ? `FINE −$${fmt(taken)}` : `HOSPITAL −$${fmt(taken)}`, 'lost');
    // On the card too, beside the points: two different "fines" need their units.
    this.deps.hud.wastedBill(busted ? 'CASH FINE' : 'HOSPITAL', taken);
    this.progress.flush();
  }

  /**
   * Max health: TOUGH SKIN's and the TOUGH perk's (off in a scored mode).
   * A new life (`fresh`) starts full; mid-life a lower cap only trims.
   */
  private applyUpgrades(fresh: boolean): void {
    const p = this.deps.player;
    const max = MAX_HEALTH + (this.progress.has('armour') ? TOUGH_SKIN_HEALTH : 0) + this.cred.fx.maxHealth;
    if (p.maxHealth === max) return;
    p.maxHealth = max;
    if (p.alive) p.health = fresh ? Math.max(p.health, max) : Math.min(p.health, max);
  }

  /** The safehouse door: stand on it to shop; the pause menu offers it nearby. */
  private stepShop(dt: number, home: { x: number; z: number }): void {
    if (this.freeRoam !== this.homeBlip) {
      this.homeBlip = this.freeRoam;
      if (this.homeBlip) this.blip('safehouse', { x: home.x, z: home.z, kind: 'friend', icon: 'H', size: 6 });
      else this.unblip('safehouse');
    }
    const p = this.deps.player;
    const at = p.position;
    const d = len2(at.x - home.x, at.z - home.z);
    this.nearShop = d < 8 && !p.driving;
    const offer = this.shopOffered();
    if (offer === this.shopButton.hidden) this.shopButton.hidden = !offer;
    if (d > 4) this.shopArmed = true;
    if (!this.live || !this.freeRoam || this.busy || p.driving || d > SHOP_REACH || !this.shopArmed || len2(p.ped.vx, p.ped.vz) > 1.5) {
      this.shopHeld = 0;
      return;
    }
    if ((this.shopHeld += dt) < SHOP_HOLD) return;
    this.shopHeld = 0;
    this.shopArmed = false;
    this.openShop(true);
  }

  /** The pause menu's SHOP: free roam, nothing on, near the safehouse. */
  private shopOffered(): boolean {
    const at = this.deps.player.position;
    return SAFEHOUSE !== null && this.live && this.freeRoam && !this.busy && len2(at.x - SAFEHOUSE.x, at.z - SAFEHOUSE.z) < SHOP_NEAR;
  }

  private openShop(fromStreet = false): void {
    // The button is the gate, but keyboard / pad navigation mustn't get round it.
    if (!fromStreet && !this.shopOffered()) return;
    const progress = this.progress;
    const player = this.deps.player;
    const owned = (id: string) => (item(id).kind === 'armour' ? player.armour >= MAX_ARMOUR : progress.has(id));
    const item = (id: string) => SHOP_ITEMS.find((i) => i.id === id)!;
    const passed = (job: string) => progress.data.missions.includes(job);
    if (fromStreet) this.openModal(this.shop);
    else this.deps.frontDoor.openPanel(this.shop);
    this.deps.audio.ui('confirm');
    this.shop.open(
      {
        state: (id) => canBuy(item(id), progress.cash, owned, passed),
        cash: () => progress.cash,
        buy: (id) => {
          const it = item(id);
          if (canBuy(it, progress.cash, owned, passed) !== 'ok' || !progress.spend(it.price, 'shop')) return false;
          if (it.kind === 'upgrade') {
            progress.unlock(it.id);
            this.applyUpgrades(true);
          } else if (it.kind === 'armour') {
            player.addArmour(MAX_ARMOUR);
          } else if (it.weapon) {
            const a = this.deps.player.arsenal;
            a.pickUp(it.weapon);
            a.current = it.weapon;
          }
          progress.flush();
          return true;
        },
      },
      () => (fromStreet ? this.closeModal(this.shop) : this.deps.frontDoor.closePanel(this.shop)),
      this.focusRing,
    );
  }

  /** PROGRESS: the CRED level, how far into the next, and every perk's rank. */
  private credSection(): StatsModel['sections'][number] {
    const c = this.progress.data.cred;
    const lv = levelFor(c.total);
    const waiting = pendingLevels(c);
    const title = (name: string) => name[0] + name.slice(1).toLowerCase();
    return {
      title: 'CRED & PERKS',
      rows: [
        { label: `Level ${lv.level}`, value: `${fmt(lv.into)} / ${fmt(lv.need)} CRED`, bar: lv.into / lv.need },
        ...(waiting > 0 ? [{ label: 'Perks waiting to pick', value: `${waiting}` }] : []),
        ...PERKS.map((perk) => ({ label: `${title(perk.name)} · ${perk.says(Math.max(1, rankOf(c, perk.id))).toLowerCase()}`, value: `${rankOf(c, perk.id)}/${PERK_RANKS}`, bar: rankOf(c, perk.id) / PERK_RANKS })),
      ],
    };
  }

  private openStats(): void {
    this.deps.frontDoor.openPanel(this.stats);
    this.deps.audio.ui('click');
    this.stats.open(this.statsModel(), () => this.deps.frontDoor.closePanel(this.stats), this.focusRing);
  }

  /** The PROGRESS page's content. */
  statsModel(): StatsModel {
    const p = this.progress;
    const s = p.data;
    const st = s.stats;
    const n = (v: number) => fmt(Math.round(v));
    const story = this.hasStory();
    const totals = this.completionTotals();
    const done = story ? completion(s, totals) : null;
    // Locked side modes aren't listed as things to do yet: STILL TO COME says when they open.
    const side = sideModesOpen(s);
    const sideOnly = <T>(rows: T[]): T[] => (side ? rows : []);
    const toCome = stillToCome(s, WORLD_ENTRY.place);
    return {
      completion: done,
      cash: p.cash,
      sections: [
        ...(toCome ? [{ title: 'STILL TO COME', ...toCome }] : []),
        ...(story ? [this.storySection(side), this.completionSection(totals)] : []),
        this.credSection(),
        {
          title: 'BEST',
          rows: [
            ...sideOnly(this.roadModes.chaosRun ? [{ label: 'Chaos Run', value: n(p.best(CHAOS_RUN_ID)), medal: p.medal(CHAOS_RUN_ID) }] : []),
            { label: 'Free roam run', value: n(p.best('free')) },
            ...sideOnly(RACES.map((r) => ({ label: r.name, value: s.raceTimes[r.id] !== undefined ? formatRaceTime(s.raceTimes[r.id]) : '—', medal: p.medal(r.id) }))),
            ...sideOnly(this.roadModes.taxi ? [{ label: 'Best taxi streak', value: `${s.taxi.bestStreak}` }] : []),
          ],
        },
        {
          title: 'CAREER',
          rows: [
            { label: 'Time played', value: formatDuration(st.playTime) },
            { label: 'Chaos points', value: n(st.chaosPoints) },
            { label: 'Cash earned', value: `$${n(st.cashEarned)}` },
            { label: 'Cash spent', value: `$${n(st.cashSpent)}` },
            { label: 'Biggest banked chain', value: `$${n(st.bestChain)}` },
            { label: 'Best combo', value: `×${st.bestCombo}` },
            { label: 'Knockouts', value: n(st.knockouts) },
            { label: 'Cars wrecked', value: n(st.carsWrecked) },
            { label: 'Carjacks', value: n(st.carjacks) },
            { label: 'Most wanted', value: `${st.maxStars}★` },
            { label: 'Wasted', value: n(st.wasted) },
            { label: 'Busted', value: n(st.busted) },
          ],
        },
        {
          title: 'RADAR',
          rows: RADAR_LEGEND.map(([icon, meaning]) => ({ label: meaning, value: icon })),
        },
      ],
    };
  }

  /** What this map has to complete (its content, and taxi fares and the Chaos Run where it has roads). */
  private completionTotals(): CompletionTotals {
    return {
      missions: this.missions.jobsIn('main').map((m) => m.id),
      frenzies: ACTIVE_FRENZIES.length,
      packages: PACKAGE_COUNT,
      races: RACES.map((r) => r.id),
      exportOrders: this.exports.docks ? ORDERS_PER_LIST : 0,
      taxi: this.roadModes.taxi,
      chaosRun: this.roadModes.chaosRun,
    };
  }

  /** PROGRESS: what counts toward this map's 100%, each part's share and how far it is. */
  private completionSection(t: CompletionTotals): StatsModel['sections'][number] {
    return {
      title: `${WORLD_ENTRY.name}: TOWARD 100%`,
      rows: completionBreakdown(this.progress.data, t).map((r) => ({ label: `${PART_NAMES[r.part]} · ${Math.round(r.share * 100)}%`, value: `${Math.floor(r.done * 100)}%`, bar: r.done })),
    };
  }

  /** Has the map content PROGRESS counts (a story, activities, collectibles)? */
  private hasStory(): boolean {
    return this.roadModes.taxi || this.roadModes.chaosRun || this.missions.missions.length > 0 || ACTIVE_FRENZIES.length > 0 || PACKAGE_COUNT > 0 || RACES.length > 0 || this.exports.docks !== null;
  }

  /** PROGRESS's story and activities: the parts the map has. */
  private storySection(side: boolean): StatsModel['sections'][number] {
    const p = this.progress;
    const s = p.data;
    const st = s.stats;
    const n = (v: number) => fmt(Math.round(v));
    const sideOnly = <T>(rows: T[]): T[] => (side ? rows : []);
    const medalRaces = RACES.filter((r) => p.medal(r.id)).length;
    return {
      title: 'STORY & ACTIVITIES',
      rows: [
        ...content()
          .arcs.filter((a) => this.missions.jobsIn(a.id).length > 0)
          .map((a) => {
            const passed = this.missions.passedIn(a.id);
            const of = this.missions.jobsIn(a.id).length;
            return { label: a.name, value: `${passed}/${of}`, bar: passed / of };
          }),
        ...(st.jobsReplayed > 0 ? [{ label: 'Repeat jobs', value: n(st.jobsReplayed) }] : []),
        ...GANGS.map((g) => {
          const r = this.gangs.respect(g.id);
          return { label: `${g.name[0]}${g.name.slice(1).toLowerCase()} respect`, value: `${r > 0 ? '+' : ''}${r}`, bar: (r + RESPECT_MAX) / (2 * RESPECT_MAX) };
        }),
        ...sideOnly(ACTIVE_FRENZIES.length ? [{ label: 'Frenzies beaten', value: `${s.frenzies.length}/${ACTIVE_FRENZIES.length}`, bar: s.frenzies.length / ACTIVE_FRENZIES.length }] : []),
        ...(PACKAGE_COUNT ? [{ label: 'Hidden packages', value: `${s.packages.length}/${PACKAGE_COUNT}`, bar: s.packages.length / PACKAGE_COUNT }] : []),
        ...sideOnly([
          ...(RACES.length ? [{ label: 'Races with a medal', value: `${medalRaces}/${RACES.length}`, bar: medalRaces / RACES.length }] : []),
          ...(this.roadModes.taxi ? [{ label: 'Taxi fares', value: `${st.fares}`, bar: st.fares / TAXI_GOAL }] : []),
          ...(this.exports.docks ? [{ label: 'Cars exported', value: `${st.exportsDelivered}`, bar: s.exports.lists > 0 ? 1 : s.exports.done.length / ORDERS_PER_LIST }] : []),
        ]),
      ],
      chips: side && this.exports.docks ? { label: 'EXPORT ORDERS', items: this.exports.orders.map((o) => ({ text: o.label, done: o.done })) } : undefined,
    };
  }

  private chaosTitleMode() {
    const m = this.chaos.titleMode;
    m.sub = this.chaos.titleSub();
    return m;
  }

  /** Settings → REPLAY OPENING: a fresh run straight into the cold open. */
  private replayOpening(): void {
    const fd = this.deps.frontDoor;
    this.opening.forget();
    fd.settings.back();
    fd.play();
  }

  /** The title shows the career: cash, and the Chaos Run's best and medal (once the side modes are open). */
  private refreshTitle(): void {
    const title = this.deps.frontDoor.title;
    if (this.offer.sideModes && this.roadModes.chaosRun) title.addMode(this.chaosTitleMode());
    else title.removeMode(this.chaos.titleMode.id);
    const cash = this.progress.cash;
    this.titleCash.hidden = cash <= 0;
    this.titleCash.querySelector('b')!.textContent = `$${fmt(cash)}`;
  }

  /** OBSERVE opened with the cold open: say so once the getaway's heat is lost and nothing's running. */
  private stepObserveNotice(): void {
    if (!this.observeTold && pastOpening(this.progress.data)) {
      this.observeTold = true;
      this.observeNotice = true;
    }
    if (!this.observeNotice || this.busy || !this.live || this.deps.heat.wanted.level > 0) return;
    this.observeNotice = false;
    this.notice(`OBSERVE OPEN · ${watchLine(WORLD_ENTRY).toUpperCase()} FROM THE TITLE`, 'progress');
  }

  /** Feed line on driving into a Pay 'n' Spray: what it'll cost. */
  private sprayNotice(): void {
    const shop = this.deps.heat.shop;
    if (shop === this.sprayShown) return;
    this.sprayShown = shop;
    if (!shop) return;
    const price = sprayPrice(this.progress.has('spraycard'));
    this.notice(this.progress.cash >= price ? `RESPRAY $${fmt(price)}` : `RESPRAY $${fmt(price)} · NO CASH`, 'police');
  }

  private glow(g: GlowSprites, view: Rect): void {
    const props = this.props;
    props.begin();
    if (this.deps.playing()) {
      const t = worldUniforms.uTime.value;
      const night = worldUniforms.uNight.value;
      for (const m of this.modes) m.glow(g, props, view, t, night);
      if (SAFEHOUSE && this.freeRoam && nearView(SAFEHOUSE.x, SAFEHOUSE.z, view)) {
        const k = 0.65 + 0.3 * Math.sin(t * 2.4);
        groundRing(g, SAFEHOUSE.x, SAFEHOUSE.z, 2.6, MARK.safehouse, k, t * 0.4);
        beacon(g, SAFEHOUSE.x, SAFEHOUSE.z, 0.9, 4.5, MARK.safehouse, 0.4 * k);
        // Chevrons pointing in off the street (the place faces off it).
        chevrons(g, SAFEHOUSE.x, SAFEHOUSE.z, HOME_FACING, MARK.safehouse, k * 0.8, t, 3.5);
      }
    }
    props.end();
  }
}
