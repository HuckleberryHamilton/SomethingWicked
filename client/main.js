// @ts-check
// Client bootstrap and game loop. Picks a transport (shard server if one is
// reachable, else the in-browser valley), wires input to intent messages,
// and turns snapshots into pixels.
import { Scene } from './render/scene.js';
import { easeAngle, selfFacing, SELF_TURN_RATE } from './render/turn.js';
import { Hud } from './ui/hud.js';
import { FuryUI } from './ui/fury.js';
import { Tutorial } from './ui/tutorial.js';
import { Sheets } from './ui/sheets.js';
import { Chat } from './ui/chat.js';
import { FrameMeter } from './ui/meter.js';
import { Input } from './input.js';
import { Steer } from './steer.js';
import { Radial } from './ui/radial.js';
import { LocalTransport } from './net/local.js';
import { SocketTransport } from './net/socket.js';
import { watchForUpdate, reloadForUpdate } from './net/update.js';
import { landing } from './net/landing.js';
import { cleanPlayer, slotName, SLOTS } from '../shared/player.js';
import { buildWorld } from '../shared/world.js';
import { ZONES, RULINGS, FACTION_INFO } from '../shared/constants.js';
import { QUALITY, ITEMS, RESOURCES, DECOR, itemName, gearStats } from '../shared/data/items.js';
import { ABILITIES, ABILITY_BY_KEY, AFFINITIES, RELICS } from '../shared/data/progression.js';
import { gearScore, esc, DECOR_ICON } from './ui/hud.js';
import { deathRuling } from '../shared/zones.js';
import { store, loadSettings } from './store.js';
import { sfx, unlockAudio, setSound, setMusic, ambience } from './audio.js';
import { hinterlandAt } from '../shared/shape.js';
import { flickAction, flickChoices, DASH, OFF } from './flick.js';
import { press } from './press.js';
import { DashPredict, blinkFlight } from './dashpred.js';
import { dodgeDir, blinkDir } from '../shared/sim/combat.js';
import { F } from '../shared/protocol.js';
import { tapWalks, FightClock } from './tapwalk.js';

const $ = (id) => /** @type {HTMLElement} */ (document.getElementById(id));

/** rev18: what is heard when one of the wider library goes off nearby. */
const ART_SOUND = { kegburst: 'blast', hellburst: 'blast', blunderbuss: 'crit', bell: 'bell', absolved: 'bell', standard: 'shrine', witching: 'bell', lullaby: 'lull', white_hart: 'summon', peregrine: 'summon', spring_gun: 'summon', hellmouth: 'summon' };

class App {
  constructor() {
    this.settings = loadSettings();
    this.snap = null;
    /** the last blow on you or your target, for Tap to walk's Not in fights */
    this.fight = new FightClock();
    this.inv = null;
    this.scene = null;
    this.hud = null;
    this.faction = 'witch';
    this.you = null;
    /** update watcher (server mode only); has check() to look right away */
    this.updates = null;
    /** set when the server said it was restarting, until we are back in */
    this.restarted = false;
    this.reqId = 1;
    this.pending = new Map();
    this.steer = new Steer();
    this.pred = null;
    /** @type {number|null} the facing predicted for our own heir */
    this.face = null;
    this.lead = { x: 0, z: 0 };
    /** what is left of the last pulls toward where the server has our heir */
    this.pull = { x: 0, z: 0 };
    /** our own dash, played ahead of the server */
    this.dashP = new DashPredict();
    /** @type {number|null} */
    this.lastLevel = null;
    /** automatic render scale (Sharpness: Auto), 0.55..1 */
    this.dynRes = 1;
    /** is the founding form open for a server-side name? */
    this.founding = false;
    this.perf = { ema: 0, slowFor: 0, fastFor: 0 };
    // the frame meter: the Options switch, or ?meter=1 in the address for a playtest
    this.meter = new FrameMeter();
    this.meterFlag = new URLSearchParams(location.search).get('meter') === '1';
    this.sheets = new Sheets(this);
    this.radial = new Radial();
    this.chat = new Chat(this);
    this.tut = new Tutorial();
    this.applySettings();
  }

  async start() {
    const params = new URLSearchParams(location.search);
    let url = params.get('server');
    if (!url && !params.has('offline')) url = await probeServer();
    // static hosting (GitHub Pages): offer the live valley if a PC is hosting one right now
    if (!url && !params.has('offline')) await landing($('boot'), $('boot-msg')).catch(() => {});
    if (url) this.updates = watchForUpdate(serverBuild);
    this.wireButtons();
    registerSW();
    const boot = (show) => $('boot').classList.toggle('gone', !show);
    this.boot = boot;

    let player = cleanPlayer(store.get('player'));
    /** a password typed on the first screen, until the server has answered it */
    this.typedPass = '';
    if (!player) {
      boot(false);
      const who = await this.sheets.login(url ? 'server' : 'local');
      player = who.name;
      this.typedPass = who.pass;
      store.set('player', player);
      store.del('key');
      boot(true);
    }
    /** the name typed at login; `player` below is the save the chosen character slot files under */
    this.playerName = player;
    this.slot = Math.max(1, Math.min(SLOTS, +store.get('slot') || 1));
    player = slotName(player, this.slot);
    this.player = player;
    if (!url && this.slot === 1) LocalTransport.claim(player);

    const found = () => new Promise((done) => {
      boot(false);
      this.sheets.founding((f) => { boot(true); done(f); });
    });
    // offline we know whether this name has a House; a server tells us
    const fresh = !!url && store.get('fresh') === player;
    const founding = fresh || (!url && !LocalTransport.hasSave(player)) ? await found() : null;

    $('boot-msg').textContent = url ? 'Connecting to the shard…' : 'Raising the valley…';
    this.askFounding = found;
    this.transport = url ? new SocketTransport(url, founding, this.playerName, this.slot, fresh, this.typedPass) : new LocalTransport(founding, player);
    this.transport.onMessage((m) => this.onMsg(m));
    this.loop();
  }

  switchPlayer() {
    this.transport?.save();
    /** @type {any} */ (this.transport)?.signOut?.();
    store.del('player');
    store.del('slot');
    store.del('key');
    // give the sign-out a moment to leave before the page goes
    setTimeout(() => location.reload(), this.transport?.mode === 'server' ? 200 : 0);
  }

  /** Change the signed-in name's password. Resolves with the server's {ok, msg}. */
  changePassword(old, pass) {
    const id = this.reqId++;
    return new Promise((res) => {
      this.pending.set(id, res);
      this.send({ t: 'passwd', id, old, pass });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({ ok: false, msg: 'No answer from the server. Try again.' }); } }, 8000);
    });
  }

  /** Save and play another character slot under the same name. */
  switchSlot(n) {
    if (n === this.slot) return;
    this.transport?.save();
    store.set('slot', n);
    location.reload();
  }

  /** Stop the offline valley while the pause menu is up. A shard keeps running. */
  setPaused(on) {
    if (this.transport?.mode !== 'local') return;
    /** @type {any} */ (this.transport).paused = on;
    if (on) this.transport.save();
  }

  /** Take a save file's House onto this device and play it. */
  loadSave(player, save) {
    // the running valley must not write over what we are about to load
    if (this.transport) this.transport.save = () => {};
    if (!LocalTransport.writeSave(player, save)) return false;
    store.set('player', player);
    location.reload();
    return true;
  }

  applySettings() {
    const s = this.settings;
    document.body.classList.toggle('lefty', s.hand === 'left');
    setSound(s.sound);
    setMusic(s.music !== false);
    if (this.scene) { this.scene.zoom = s.zoom; this.scene.shadows = !!s.shadows; this.scene.lite = s.fx === 'lite'; this.scene.rich = s.fx === 'rich'; this.scene.shadowEvery = s.fps >= 60 ? 2 : 1; this.scene.r.wind = s.wind === false ? 0 : 1; this.scene.cutaway = s.seeThru !== false; this.scene.setVariety(s.scenery ?? 1); }
    if (s.res !== 'auto') this.dynRes = 1;
    this.meter.show(this.meterFlag || !!s.meter);
    if (this.hud) this.hud.settings = s;
    this.chat?.useKeyboard();
    this.resize();
  }

  setSetting(k, v) {
    this.settings[k] = v;
    store.set('settings', this.settings);
    if (k === 'auto') this.cmd({ c: 'auto', on: v });
    this.applySettings();
  }

  resetHouse() {
    if (this.transport?.mode === 'local') { this.transport.save = () => {}; LocalTransport.wipe(this.player); }
    else { store.set('fresh', this.player); store.del('token'); }
    location.reload();
  }

  // ── messaging ──
  send(msg) { this.transport?.send(msg); }

  cmd(cmd) {
    const id = this.reqId++;
    return new Promise((res) => {
      this.pending.set(id, res);
      this.send({ t: 'cmd', id, cmd });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({ ok: false }); } }, 4000);
    });
  }

  query(q) {
    const id = this.reqId++;
    return new Promise((res) => {
      this.pending.set(id, res);
      this.send({ t: 'q', id, q });
      setTimeout(() => { if (this.pending.has(id)) { this.pending.delete(id); res({}); } }, 4000);
    });
  }

  onMsg(m) {
    switch (m.t) {
      case 'welcome': this.onWelcome(m); break;
      case 'town': this.scene?.setTown(m.homes, this.houseId); break;
      case 'snap': this.onSnap(m); break;
      case 'reply': { const r = this.pending.get(m.id); if (r) { this.pending.delete(m.id); r(m.res); } break; }
      case 'net':
        if (m.status === 'replaced') this.sheets.replaced();
        else if (m.status === 'outdated') {
          const msg = reloadForUpdate() ? 'The game was updated. Reloading…' : 'The game was updated. Reload to keep playing.';
          if (this.hud) this.hud.toast(msg, 'warn'); else $('boot-msg').textContent = msg;
        } else if (m.status === 'restarting') { this.restarted = true; this.hud?.toast('The valley is updating. Back in a moment…', 'warn'); }
        else this.hud?.toast(m.status === 'reconnecting' ? 'Connection lost. Reconnecting… your heir lingers a few seconds.' : 'Connected', 'warn');
        break;
      case 'auth':
        this.typedPass = '';
        if (this.sheets.modalOpen === 'auth') this.sheets.closeModal();
        if (!this.scene) this.boot?.(true);
        break;
      case 'err':
        if (m.auth) this.onNeedAuth(m);
        else if (m.found) this.onNeedHouse();
        else if (this.hud) this.hud.toast(m.msg || 'Server error', 'warn');
        else $('boot-msg').textContent = m.msg || 'Server error';
        break;
    }
  }

  /** The server wants a password (or a first one for this name). */
  onNeedAuth(m) {
    this.boot?.(false);
    // a password typed on the first screen answers a plain ask at once
    if (m.auth === 'pass' && this.typedPass) { const p = this.typedPass; this.typedPass = ''; this.boot?.(true); /** @type {any} */ (this.transport).signIn(p); return; }
    if (m.auth !== 'new') this.typedPass = '';
    this.sheets.password(m, this.playerName, this.typedPass, (pass, create) => {
      this.typedPass = '';
      this.boot?.(true);
      /** @type {any} */ (this.transport).signIn(pass, create);
    });
  }

  /** A name new to this server: found its House. */
  async onNeedHouse() {
    if (this.founding) return;
    this.founding = true;
    const f = await this.askFounding();
    this.founding = false;
    /** @type {any} */ (this.transport).found(f);
  }

  onWelcome(m) {
    // back after the server restarted: if that was an update, offer the reload now
    if (this.restarted) { this.restarted = false; this.updates?.check(); }
    this.you = m.you;
    this.houseId = m.house.id;
    this.faction = m.house.faction;
    if (!this.scene) {
      const world = buildWorld(m.seed);
      this.world = world;
      this.scene = new Scene(/** @type {HTMLCanvasElement} */ ($('gl')), world);
      this.scene.zoom = this.settings.zoom;
      this.scene.shadows = !!this.settings.shadows;
      this.scene.lite = this.settings.fx === 'lite';
      this.scene.rich = this.settings.fx === 'rich';
      this.scene.shadowEvery = this.settings.fps >= 60 ? 2 : 1;
      this.scene.r.wind = this.settings.wind === false ? 0 : 1;
      this.scene.cutaway = this.settings.seeThru !== false;
      this.scene.setVariety(this.settings.scenery ?? 1);
      this.hud = new Hud(this.scene, this.settings);
      this.hud.quick = store.get('quick.' + this.player) || 'dodge';
      this.fury?.btn.remove();
      this.fury = new FuryUI(this.hud.vessel, { unleash: () => this.unleash(), toast: (m, k, i) => this.hud.toast(m, k, i) });
      this.hud.wireCard({ calling: () => this.sheets.affinity(), house: () => this.sheets.open('house'), ledger: () => this.sheets.open('ledger') });
      this.input = new Input($('gl'), $('stick'));
      this.input.onTap = (x, y) => this.onTap(x, y);
      this.input.onTouchWorld = () => { unlockAudio(); $('ctx').hidden = true; };
      this.input.onKey = (k) => this.onKey(k);
      this.flickBind = store.get('flick.' + this.player) || DASH;
      this.input.onFlick = (dir) => this.flick(dir);
      const t = world.towns[this.faction];
      this.scene.camT.x = t.x; this.scene.camT.z = t.z;
      this.scene.faction = this.faction;
      this.scene.ensureChunks(t.x, t.z);
      this.resize();
    }
    this.hud.setFaction(this.faction);
    this.fury?.setFaction(this.faction);
    this.scene.faction = this.faction;
    this.tut.faction = this.faction;
  }

  onSnap(s) {
    const first = !this.snap;
    this.snap = s;
    this.you = s.you;
    const sc = this.scene;
    if (!sc) return;
    sc.selfId = s.you;
    Object.assign(this.hud.meta, s.meta);
    sc.meta = this.hud.meta;
    if (s.inv) { this.inv = s.inv; this.sheets.refresh(); sc.knownWays = new Set(s.inv.ways || []); }
    sc.applySnapshot(s, this.transport.snapInterval, this.transport.snapAge, /** @type {any} */ (this.transport).snapDue);
    if (this.transport.mode === 'server') this.reconcile(s);
    // a living foe in your sights counts as a fight (Tap to walk: Not in fights)
    if (s.me.tgt != null) { const tv = sc.views.get(s.me.tgt); if (tv && !(tv.flags & F.DEAD)) this.fight.mark(performance.now()); }
    for (const ev of s.ev) this.onEvent(ev);
    // level-ups are read off the snapshot, so a jump of several shows once
    if (this.lastLevel != null && s.me.l > this.lastLevel && !s.me.dead) this.onLevel(s.me.l, this.lastLevel);
    this.lastLevel = s.me.l;
    if (this.inv) { this.hud.update(s, this.inv); this.tut.update(s, this.inv); }
    this.fury?.update(s.me);
    // the soundscape follows the heir: haven, frontier, contested, hinterland or below
    const nowA = performance.now();
    if (nowA - (this.ambAt || 0) > 400) {
      this.ambAt = nowA;
      ambience({ band: s.me.rel ?? 0, hinter: !!hinterlandAt(s.me.x, s.me.z), delve: !!s.me.dl, night: sc.night, raid: sc.raid, dead: !!s.me.dead });
    }
    if (s.me.dead) this.radial.close(); else this.radial.update();
    if (this.sheets.tab) this.sheets.refresh();
    // invite banner
    this.inviteBanner(s.me.inv);
    if (s.me.dead && !this.sheets.modalOpen) this.sheets.death({ heir: this.inv?.name || 'Your heir', peak: s.me.l, faction: this.faction, house: this.inv?.house.name, epitaph: 'Their story is told in the memorial.', zone: s.me.zone }, 'the next heir');
    if (first) {
      sc.camT.x = s.me.x; sc.camT.z = s.me.z;
      sc.ensureChunks(s.me.x, s.me.z);
    }
  }

  /** Client-side prediction for our own heir when playing over a network. */
  reconcile(s) {
    const v = this.scene.views.get(s.you);
    if (!v) return;
    if (!this.pred) { this.pred = { x: s.me.x, z: s.me.z }; this.lead = { x: 0, z: 0 }; this.pull = { x: 0, z: 0 }; }
    // how far off we are once the pull already under way is done
    const dx = s.me.x - this.pred.x - this.pull.x, dz = s.me.z - this.pred.z - this.pull.z;
    const e = Math.hypot(dx, dz);
    // while our dash plays ahead, the server has not dashed yet: hold, don't tug back
    const k = this.dashP.active ? (this.dashP.settle(e) ? 1 : 0) : e > 4 ? 1 : 0.25;
    if (k === 1) { this.pred.x = s.me.x; this.pred.z = s.me.z; this.pull = { x: 0, z: 0 }; }
    else { this.pull.x += dx * k; this.pull.z += dz * k; }
    // vv arrives here already interpolated between snapshots. Steering runs
    // ahead of it; a tap-walk follows it, easing off any lead the stick built.
    this.scene.predict = (dt) => {
      const vv = this.scene.views.get(this.you);
      if (!vv || !this.pred) return;
      const [mx, mz] = this.steer.vec;
      const sp = this.inv?.stats.speed ?? 6;
      const holding = this.dashP.active, dashing = this.dashP.running;
      const at = this.snap?.me;
      const trailing = this.dashP.trailing(at ? Math.hypot(at.x - vv.x, at.z - vv.z) : 0, dt);
      // the pull toward the server is spread over a few frames, so several
      // snapshots landing at once never tug the heir in one
      const p = 1 - Math.exp(-14 * dt);
      this.pred.x += this.pull.x * p; this.pred.z += this.pull.z * p;
      this.pull.x -= this.pull.x * p; this.pull.z -= this.pull.z * p;
      if (holding) {
        const [ddx, ddz] = this.dashP.step(dt);
        this.pred.x += ddx; this.pred.z += ddz;
      }
      if (Math.hypot(mx, mz) > 0.15 && !dashing) {
        this.pred.x += mx * sp * dt; this.pred.z += mz * sp * dt;
        this.lead = { x: this.pred.x - vv.x, z: this.pred.z - vv.z };
      } else if (holding || trailing) {
        // dashed ahead of the server: stay put until it, and then the path on screen, catches up
        this.lead = { x: this.pred.x - vv.x, z: this.pred.z - vv.z };
      } else {
        const keep = Math.exp(-8 * dt);
        this.lead.x *= keep; this.lead.z *= keep;
        this.pred.x = vv.x + this.lead.x; this.pred.z = vv.z + this.lead.z;
      }
      vv.x = this.pred.x; vv.z = this.pred.z;
      // facing is predicted too: toward the stick while you steer, toward the
      // server's facing when it says you are squared up to a foe (or at rest),
      // eased the short way round so a turn never steps with the snapshots
      const want = selfFacing(vv.trot, /** @type {[number, number]} */ (this.steer.vec), !!this.snap?.me?.fc);
      this.face = easeAngle(this.face ?? vv.rot, want, SELF_TURN_RATE, dt);
      vv.rot = this.face;
    };
  }

  onEvent(ev) {
    const sc = this.scene, hud = this.hud;
    const me = this.snap.me;
    const H = sc.world.heightAt;
    this.fury?.onEvent(ev, this.you, sc);
    switch (ev.e) {
      case 'tele':
        // rev23: falling rock says so: a rumble, and a word if it is over you
        if (ev.rock) {
          const d = Math.hypot(ev.x - me.x, ev.z - me.z);
          if (d < 26) sfx('rumble');
          if (d < ev.r + 0.6) hud.toast('Rocks falling! Step out of the ring', 'warn');
        }
        sc.onEvent(ev);
        break;
      case 'hit': {
        const mine = ev.id === this.you;
        const tgt = ev.id === me.tgt;
        if (mine || (tgt && me.tgt != null)) this.fight.mark(performance.now());
        if (mine || tgt || Math.hypot(ev.x - me.x, ev.z - me.z) < 14) {
          hud.number(ev.x, H(ev.x, ev.z) + 1.9, ev.z, String(ev.amt), (ev.crit ? 'crit ' : '') + (mine ? 'me' : ''));
          if (mine) sfx('hurt'); else if (tgt) sfx(ev.crit ? 'crit' : 'hit');
          if (mine && ev.sx != null) hud.hitFrom(ev.sx, ev.sz);
        }
        // your own blows: the ribbon shines on a kill and flutters a little on a hit
        if (ev.by === this.you && !mine) {
          if (ev.k) hud.vessel.shine();
          else if (!ev.dot) hud.vessel.flick();
        }
        break;
      }
      case 'miss': if (ev.id === this.you) hud.number(ev.x, H(ev.x, ev.z) + 1.9, ev.z, ev.why === 'blind' ? 'Missed' : 'Dodged', 'miss'); break;
      case 'heal': if (ev.id === this.you && ev.amt >= 5) hud.number(ev.x, H(ev.x, ev.z) + 1.9, ev.z, '+' + ev.amt, 'heal'); break;
      case 'gain': {
        const parts = [];
        if (ev.gold) parts.push(`+${ev.gold} gold`);
        for (const g of ev.got) parts.push('+' + g);
        if (parts.length) hud.number(ev.x, H(ev.x, ev.z) + 1.4, ev.z, parts.join('  '), 'gain');
        if (ev.got.length) sfx('loot');
        break;
      }
      case 'loot': {
        if (ev.item) this.tut.note('loot');
        const q = QUALITY[ev.item.q];
        const up = this.upgradeHint(ev.item);
        if (ev.trophy) this.hud.splash({ title: itemName(ev.item), sub: 'A keeper\'s trophy', icon: ITEMS[ev.item.k]?.icon, color: '#ffb46a', big: true, lines: ['Only ever taken off its keeper', `Item level ${ev.item.il}${up ? ' · ' + up : ''}`] });
        else if (ev.item.q >= 2) this.hud.splash({ title: `${q.name} ${itemName(ev.item)}`, sub: 'Found', icon: ITEMS[ev.item.k]?.icon, color: q.color, lines: [`Item level ${ev.item.il}${up ? ' · ' + up : ''}`] });
        else hud.toast(`Found ${q.name} ${itemName(ev.item)} · item level ${ev.item.il}${up ? ' · ' + up : ''}`, up ? 'good' : 'info', ITEMS[ev.item.k]?.icon);
        break;
      }
      case 'made': this.onMade(ev); break;
      case 'risen': this.onRisen(ev); break;
      case 'quest': {
        sfx('level'); this.tut.note('quest');
        hud.splash({ title: ev.title, sub: 'Errand done', icon: 'hud-errands', color: '#e8c35a', lines: [ev.prize ? `You earned ${esc(ev.prize)}` : `+${ev.xp} XP · +${ev.gold} gold${ev.item ? ' · gear' : ''}`] });
        break;
      }
      case 'chest': {
        sfx('shrine'); this.tut.note('lair');
        const res = Object.entries(ev.res || {}).map(([k, n]) => `${n} ${RESOURCES[k]?.name.toLowerCase() || k}`).join(', ');
        const page = ev.relic ? ABILITY_BY_KEY[ev.relic] : null;
        hud.splash({ title: ev.lair, sub: ev.delve ? 'Delve cleared' : 'Lair cleared', icon: 'crown', color: '#ffd36a', big: true, lines: [`+${ev.gold} gold${res ? ' · ' + esc(res) : ''}`, ev.item ? `<em style="color:${QUALITY[ev.item.q].color}">${QUALITY[ev.item.q].name} ${esc(itemName(ev.item))}</em>` : '', page ? `A relic page: <b>${esc(page.name)}</b>. Your House can use it now, in Bag › Skills.` : ''] });
        break;
      }
      case 'discover': sfx('loot'); this.tut.note('discover'); break;
      case 'delve': {
        sfx('raid'); this.pred = null; this.face = null; this.dashP.cancel();
        hud.splash({ title: ev.name, sub: 'You go below', icon: 'skull', color: ev.kind === 'glade' ? '#8fffc0' : '#c9a6ff', big: true, lines: [`Level ${ev.lvl} · it collapses in ${Math.ceil(ev.left / 60)} min`, ev.say ? `<em>${esc(ev.say)}</em>` : 'Find the keeper. The portal takes you home.'] });
        break;
      }
      case 'lair': hud.toast(ev.keeper ? `${ev.keeper} rises!` : `Wave ${ev.wave} of ${ev.of}`, 'warn'); sc.onEvent({ e: 'fx', k: 'rouse', x: ev.x, z: ev.z, r: 4 }); sfx('raid'); break;
      case 'toast': hud.toast(ev.msg, ev.kind); break;
      case 'say': if (ev.id != null) hud.speak(ev.id, ev.text, !!ev.big); else hud.say(ev.who, ev.text); break;
      case 'chat': this.chat.onChat(ev); break;
      case 'affinity': sfx('level'); hud.toast('You may choose a calling: tap the gold button', 'good', 'star'); break;
      case 'feed': hud.feed(ev.msg, ev.kind); if (ev.kind === 'witch' || ev.kind === 'hunter') sfx('shrine'); if (ev.kind === 'delve') this.chat.system(ev.msg); break;
      case 'epitaph': this.sheets.death(ev.record, ev.next); break;
      case 'newheir': this.lastLevel = null;
        hud.splash({ title: ev.name, sub: 'The line continues', icon: 'crown', color: this.faction === 'witch' ? '#b88cff' : '#ff9a52', big: true, lines: ['takes up the name'] }); this.pred = null; this.face = null; this.dashP.cancel(); break;
      case 'season_end': this.sheets.seasonEnd(ev.summary, ev.record, ev.next); break;
      case 'well': this.onWell(ev); break;
      case 'raidsoon': hud.toast(ev.m === 1 ? 'Raid Night falls in a minute. To the shrines!' : `Raid Night falls in ${ev.m} minutes.${ev.n ? ` ${ev.n} answered the rally.` : ''}`, 'warn'); break;
      case 'raid': sfx('raid'); hud.toast(ev.on ? 'Raid Night falls. Hold two shrines to breach their bastion.' : 'Dawn. The bastions are rebuilt.', 'warn'); break;
      case 'invite': hud.toast(`${ev.from} invites you to their party`, 'good'); break;
      case 'zone': {
        const z = ZONES[ev.zone];
        const r = RULINGS[ev.ruling];
        hud.toast(`${z.name}: ${r.name}`, ev.ruling === 'slain' ? 'warn' : 'info');
        break;
      }
      case 'boons': sfx('level'); hud.toast('Boon ready: tap the gold button when the fight allows', 'good', 'star'); break;
      case 'cast': if (ev.id === this.you) sfx('cast'); break;
      case 'memorial': this.sheets.cache.memAt = 0; break;
      case 'fx':
        if (ev.k === 'dodge' && ev.id === this.you) sfx('dodge');
        if (ev.k === 'death' && Math.hypot(ev.x - me.x, ev.z - me.z) < 20) sfx('death');
        if (ev.k === 'gathered' && Math.hypot(ev.x - me.x, ev.z - me.z) < 3) sfx('loot');
        // rev10: firedamp going up below
        if (ev.k === 'firedamp' && Math.hypot(ev.x - me.x, ev.z - me.z) < 30) sfx('blast');
        if ((ev.k === 'pack' || ev.k === 'bear') && ev.id === this.you) sfx('summon');
        if (ev.k === 'slam' && ev.rock && Math.hypot(ev.x - me.x, ev.z - me.z) < 26) sfx('rockfall');
        if (ev.k === 'portal') sfx('portal');
        // rev18: the loud ones are heard by whoever is near
        if (ART_SOUND[ev.k] && Math.hypot(ev.x - me.x, ev.z - me.z) < 22) sfx(ART_SOUND[ev.k]);
        sc.onEvent(ev);
        break;
      default: sc.onEvent(ev);
    }
  }

  /** "▲ better than yours" for a found item, judged against what is equipped. */
  upgradeHint(it) {
    const d = ITEMS[it.k];
    if (!d || !this.inv || (d.fac && d.fac !== this.faction)) return '';
    const cur = this.inv.equip[d.slot];
    if (!cur) return `fills your empty ${d.slot} slot`;
    const lv = this.snap?.me.l ?? null;
    const a = gearScore(it, lv), b = gearScore(cur, lv);
    return a > b * 1.02 ? `▲ better than your ${itemName(cur)}` : '';
  }

  onLevel(level, from = level - 1) {
    const pages = this.inv?.relics || [];
    const fresh = [...ABILITIES[this.faction], ...RELICS.filter((r) => !pages.includes(r.key))].filter((a) => a.lvl > from && a.lvl <= level);
    const lines = ['Choose a boon when the fight allows'];
    // the last two levels bring nothing new: they are for the long walk home and the last stand
    if (level === 24 && from < 24) lines.push('No new abilities come now. Bring your best things home, then go out in a blaze of glory.');
    // the calling's own come at 3, 8 and 16
    const own = (AFFINITIES[this.snap?.me.aff]?.abilities || []).filter((a) => a.lvl > from && a.lvl <= level && a.lvl > 3);
    if (own.length) lines.push(`Your calling teaches you <b>${own.map((a) => esc(a.name)).join(', ')}</b>`);
    if (fresh.length) lines.push(`New abilit${fresh.length > 1 ? 'ies' : 'y'}: <b>${fresh.map((a) => esc(a.name)).join(', ')}</b>. Ready ${fresh.length > 1 ? 'them' : 'it'} in Bag › Skills, or hold an ability button.`);
    this.hud.splash({ title: `Level ${level}`, kind: 'level', icon: 'star', color: '#e8c35a', big: fresh.length + own.length > 0, lines });
  }

  /** Something crafted, brewed, built or bought. */
  /** A bucket from the House Well: what it brought up, and how the rope stands. */
  onWell(ev) {
    const hud = this.hud;
    if (!hud) return;
    sfx('shrine');
    this.sheets.closeModal();
    const g = ev.gift || {};
    const bits = [];
    if (g.gold) bits.push(`${g.gold} gold`);
    for (const [k, n] of Object.entries(g.res || {})) bits.push(`${n} ${RESOURCES[k]?.name.toLowerCase() || k}`);
    if (g.draughts) bits.push(`${g.draughts} healing draughts`);
    if (g.renown) bits.push(`${g.renown} renown`);
    if (g.keep) bits.push(`a ${DECOR[g.keep]?.name.toLowerCase() || g.keep} for the home`);
    const lines = [esc(bits.join(' · ')) + (g.renown && bits.length === 1 ? '' : ' · in your stash')];
    lines.push(ev.next === 0 ? 'The rope starts over tomorrow' : `Tomorrow: bucket ${ev.next + 1} of 7`);
    if (ev.slip) lines.push(`The rope slipped back ${ev.slip} while you were away`);
    hud.splash({ title: g.step === 6 ? 'The seventh bucket' : `Bucket ${g.step + 1} of 7`, sub: 'The House Well', icon: 'well', color: '#9fe0ff', big: g.step === 6, lines });
  }

  onMade(ev) {
    const hud = this.hud;
    sfx('level');
    if (ev.kind === 'gear') {
      const it = ev.item, d = ITEMS[it.k], q = QUALITY[it.q];
      const s = gearStats(it);
      const extra = s.leech ? ', lifedrink' : s.thorns ? ', thorns' : s.swift ? ', fleet' : '';
      const stat = (s.pow ? `${s.pow.toFixed(1)} power` : s.arm ? `${s.arm.toFixed(1)} armor${s.hp ? `, ${s.hp} health` : ''}` : s.crit ? `${Math.round(s.crit * 100)}% crit${s.hp ? `, ${s.hp} health` : ''}` : `${s.hp} health`) + extra;
      const up = this.upgradeHint(it);
      hud.splash({ title: `${q.name} ${d.name}`, sub: 'Crafted', icon: d.icon, color: q.color, lines: [`Item level ${it.il} · ${stat}`, up ? `<em class="up">${esc(up)}</em>` : 'Waiting in your stash'] });
    } else if (ev.kind === 'brew') {
      hud.splash({ title: `${ev.n} ${ev.name}s`, sub: 'Brewed', icon: 'tr-healing-draught', color: '#8ff09a', lines: [`${ev.total} in your bag`] });
    } else if (ev.kind === 'decor') {
      hud.splash({ title: ev.name, sub: 'Made for your home', icon: DECOR_ICON[ev.k] || 'house', color: '#e8c35a', lines: [`Comfort +${DECOR[ev.k]?.comfort ?? 0} once placed · House › Home`] });
    } else if (ev.kind === 'home') {
      hud.splash({ title: `A ${ev.name}`, sub: 'Your home grows', icon: 'hud-house', color: '#e8c35a', big: true, lines: [`${ev.slots} decor slots`] });
    } else if (ev.kind === 'perk') {
      hud.splash({ title: `${ev.name} ${['', 'I', 'II', 'III', 'IV', 'V'][ev.rank] || ev.rank}`, sub: 'In the blood', icon: 'crown', color: '#e8c35a', lines: [esc(ev.desc)] });
    }
  }

  inviteBanner(inv) {
    let el = document.getElementById('invite');
    if (!inv) { el?.remove(); return; }
    if (el) return;
    el = document.createElement('div');
    el.id = 'invite';
    el.className = 'invite';
    el.innerHTML = `<span></span><button class="btn" data-a="accept">Join</button><button class="btn ghost" data-a="decline">No</button>`;
    /** @type {HTMLElement} */ (el.firstChild).textContent = `${inv.n} invites you`;
    el.onclick = (e) => { const b = /** @type {HTMLElement} */ (e.target).closest('button'); if (b) { this.cmd({ c: b.dataset.a }); el?.remove(); } };
    $('app').appendChild(el);
  }

  // ── input ──
  onTap(sx, sy) {
    if (!this.scene || !this.snap) return;
    if (this.sheets.tab) { this.sheets.close(); return; }
    const hit = this.scene.pick(sx, sy);
    if (hit?.type === 'monster') { this.send({ t: 'in', tgt: hit.id, act: 1 }); return; }
    if (hit?.type === 'player') {
      const v = hit.v;
      if (v.extra === this.faction) this.sheets.ctxMenu(v, this.hud.meta[v.id], sx, sy);
      else this.send({ t: 'in', tgt: hit.id, act: 1 });
      return;
    }
    if (hit?.type === 'node') {
      const k = hit.node.k;
      this.cmd({ c: 'gather', id: hit.id });
      this.hud.toast(`${RESOURCES[k]?.name || k}: gathering`, 'info', RESOURCES[k]?.icon);
      return;
    }
    if (hit?.type === 'waystone') {
      if (this.snap.me.way === hit.id) this.sheets.map();
      else { this.hud.toast(`${hit.w.name}: walk up to it to travel`, 'info'); if (this.tapWalks()) this.send({ t: 'in', to: [hit.w.x, hit.w.z + (this.faction === 'witch' ? 2 : -2)], act: 1 }); }
      return;
    }
    if (hit?.type === 'lair') {
      const L = hit.L;
      if (this.snap.me.lair === L.id) this.ctxAction();
      else { this.hud.toast(`${L.name} (level ${L.lvl}): walk in to rouse it`, 'info'); if (this.tapWalks()) this.send({ t: 'in', to: [L.x, L.z], act: 1 }); }
      return;
    }
    if (hit?.type === 'cache') {
      // a pile of loot: walk over and pick it up (gear someone dropped is only ever taken this way)
      this.cmd({ c: 'take', id: hit.id });
      return;
    }
    if (hit?.type === 'board') { this.cmd({ c: 'qboard' }); this.sheets.sub.quests = 'board'; this.sheets.open('quests'); return; }
    if (hit?.type === 'bastion') {
      const b = hit.b;
      if (b.faction !== this.faction) this.send({ t: 'in', tgt: hit.id, act: 1 });
      else this.hud.toast(`${b.name}: it guards your frontier`, 'info');
      return;
    }
    // open ground: walks only if Options › Tap to walk allows it (drag always walks)
    if (!this.tapWalks()) return;
    const g = this.scene.ground(sx, sy);
    if (g) {
      this.send({ t: 'in', to: [Math.round(g[0] * 10) / 10, Math.round(g[1] * 10) / 10], act: 1 });
      this.scene.moveMarker = { x: g[0], z: g[1], t: performance.now() };
    }
  }

  /** Options › Tap to walk: whether a tap on the ground (or a waystone or lair) walks you there now. */
  tapWalks() {
    return tapWalks(this.settings?.tapWalk, this.fight.fighting(performance.now()));
  }

  onKey(k) {
    unlockAudio();
    if (k === '1' || k === '2' || k === '3') this.castSlot(+k - 1);
    else if (k === ' ') this.dash();
    else if (k === 'x') this.unleash();
    else if (k === 'f') this.cmd({ c: 'auto', on: !this.snap?.me.auto });
    else if (k === 'q') this.cmd({ c: 'use' });
    else if (k === 'r') this.cmd({ c: 'recall' });
    else if (k === 'm') this.sheets.map();
    else if (k === 'g') this.ctxAction();
    else if (k === 'e') this.sheets.toggle('quests');
    else if (k === 'enter' || k === 't') { this.chat.toggle(true); }
    else if (k === 'escape') { this.radial.close(); this.sheets.close(); if (!['death', 'founding', 'login', 'replaced', 'auth'].includes(this.sheets.modalOpen)) this.sheets.closeModal(); }
    else {
      const tabs = { b: 'bag', c: 'craft', h: 'house', p: 'party', l: 'ledger', e: 'quests' };
      if (tabs[k]) this.sheets.toggle(tabs[k]);
    }
  }

  /** Unleash the heir's Wrath or Zeal; the sim ignores it unless the ribbon is full. */
  unleash() {
    unlockAudio();
    this.send({ t: 'in', fury: 1, act: 1 });
  }

  wireButtons() {
    const tap = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); fn(); });
    // the ones you need on the run also take a second finger while a thumb holds the stick
    const quick = (id, fn) => press($(id), () => { unlockAudio(); fn(); });
    document.querySelectorAll('.ab[data-ab]').forEach((b) => {
      const slot = +(/** @type {string} */ (/** @type {HTMLElement} */ (b).dataset.ab));
      /** @type {any} */ let hold = 0;
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault(); unlockAudio();
        this.castSlot(slot);
        // hold an ability to swap it for another
        clearTimeout(hold);
        hold = setTimeout(() => { this.sheets.skillSlot = slot; this.sheets.sub.bag = 'skills'; this.sheets.open('bag'); }, 550);
      });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(hold));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    this.wireQuick($('btn-dodge'));
    quick('btn-auto', () => { const on = !this.snap?.me.auto; this.cmd({ c: 'auto', on }); this.hud?.toast(on ? 'Auto attack on: you engage monsters in sight and answer attackers' : 'Auto attack off: tap foes to fight', 'info'); });
    quick('btn-gather', () => { const on = !this.snap?.me.ag; this.cmd({ c: 'autogather', on }); this.hud?.toast(on ? 'Auto gather on: you gather resources and pick up loot nearby' : 'Auto gather off', 'info'); });
    quick('btn-draught', () => this.cmd({ c: 'use' }));
    quick('btn-boon', () => this.sheets.boons(this.snap?.me.bo));
    quick('btn-aff', () => this.sheets.affinity());
    quick('btn-ctx', () => this.ctxAction());
    // rev10: the lantern below
    quick('btn-lamp', () => this.cmd({ c: 'area', k: 'lamp', on: $('btn-lamp').dataset.on !== '1' }));
    tap('btn-menu', () => this.sheets.settings());
    tap('btn-full', () => this.fullscreen());
    tap('minimap', () => this.sheets.map());
    tap('tracker', () => { sfx('ui'); this.hud?.toggleTracker(); });
    tap('btn-flip', () => this.hud?.flipMap());
    // the two banners unroll on a tap (Enter or Space with a keyboard)
    for (const id of ['evb', 'locb']) {
      const b = $(id);
      b.addEventListener('click', (e) => { e.stopPropagation(); unlockAudio(); sfx('ui'); this.hud?.toggleRoll(id); });
      b.addEventListener('keydown', (e) => { if (e.target === b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.hud?.toggleRoll(id); } });
    }
    // reading the unrolled lines should not roll the banner back up
    for (const el of document.querySelectorAll('.scroll .more')) el.addEventListener('click', (e) => { if (!(/** @type {HTMLElement} */ (e.target)).closest('button')) e.stopPropagation(); });
    // a tap on the unrolled standing banner opens today's events and their rankings, the way the map opens from its banner
    $('evb').querySelector('.more')?.addEventListener('click', (e) => {
      if (!$('evb').classList.contains('open')) return;
      e.stopPropagation(); unlockAudio(); sfx('ui');
      this.sheets.daily();
    });
    tap('btn-well', () => this.sheets.well(this.inv?.house?.well));
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
  }

  /**
   * The quick button. A tap does its action (the dash, until you change it).
   * Held while ready it fans out everything not on your bar; held while it is
   * cooling down it lets you choose what the tap does.
   */
  wireQuick(b) {
    /** @type {any} */ let timer = 0;
    let armed = false;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault(); unlockAudio();
      armed = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        armed = false;
        if (!this.snap || this.snap.me.dead) return;
        if (this.quickCooling()) this.chooseQuick(b);
        else if (!this.spareChoices().length) this.hud?.toast('Nothing else to use yet', 'info');
        else this.radial.open(b, 'Use', () => this.spareChoices(), (k) => this.useQuick(k));
      }, 350);
    });
    // on release, so a hold never spends the action first
    b.addEventListener('pointerup', (e) => {
      clearTimeout(timer);
      if (!armed) return;
      armed = false;
      const r = b.getBoundingClientRect();
      if (Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < r.width) this.useQuick(this.quickKey());
    });
    b.addEventListener('pointercancel', () => { clearTimeout(timer); armed = false; });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** The tap action as it stands: a slotted or lost ability falls back to the dash. */
  quickKey() {
    const q = this.hud?.quick;
    return this.snap?.me.sp?.some((x) => x[0] === q) ? q : 'dodge';
  }

  quickCooling() {
    const me = this.snap.me, k = this.quickKey();
    return k === 'dodge' ? me.dg > 0 : me.sp.find((x) => x[0] === k)[1] > 0;
  }

  useQuick(k) {
    if (k === 'dodge') this.dash();
    else if (k === 'home') this.cmd({ c: 'recall' });
    else this.castKey(k);
  }

  /** The dash and every unslotted ability, with timers and costs. */
  quickChoices() {
    const me = this.snap?.me;
    if (!me) return [];
    const mine = AFFINITIES[me.aff];
    return [
      { key: 'dodge', name: 'Dash', icon: 'hud-dash', cd: Math.max(0, me.dg) },
      ...me.sp.map(([key, cd, , ap]) => ({ key, name: ABILITY_BY_KEY[key].name, icon: ABILITY_BY_KEY[key].icon, own: mine?.abilities.some((a) => a.key === key) ? mine.color : '', cd, ap, poor: me.ap < ap })),
    ];
  }

  /** The radial: everything the tap does not already do, and the way home. */
  spareChoices() {
    const cur = this.quickKey();
    const list = this.quickChoices().filter((c) => c.key !== cur);
    if (this.snap?.me.rel > 0) list.push({ key: 'home', name: 'Home', icon: 'hud-home' });
    // when there are rows of them, the dash, the way home and the calling's own sit nearest the thumb
    const near = (c) => (c.key === 'dodge' ? 0 : c.key === 'home' ? 1 : c.own ? 2 : 3);
    return list.length > 11 ? list.sort((a, b) => near(a) - near(b)) : list;
  }

  chooseQuick(b) {
    if (this.quickChoices().length < 2) { this.hud?.toast('No spare abilities to put here yet', 'info'); return; }
    // timers are dropped here: choosing is not using
    this.radial.open(b, 'Set the quick button', () => this.quickChoices().map((c) => ({ ...c, cd: 0, poor: false, on: c.key === this.quickKey() })), (k) => {
      this.hud.quick = k;
      store.set('quick.' + this.player, k);
      this.hud.toast(`Quick button: ${k === 'dodge' ? 'Dash' : ABILITY_BY_KEY[k].name}`, 'good');
    });
  }

  /**
   * A flick on the world: dash the way it was thrown, or do what the flick
   * is set to (any ability, even one already on the bar).
   * @param {number[]} dir screen direction, unit
   */
  flick(dir) {
    const me = this.snap?.me;
    if (!me || me.dead) return;
    unlockAudio();
    const k = flickAction(this.flickBind, me);
    if (k === OFF) return;
    if (k === DASH) this.dash(this.scene.stickToWorld(dir[0], dir[1]));
    else this.castKey(k);
  }

  /** Use the ability in a bar slot. @param {number} slot */
  castSlot(slot) {
    const me = this.snap?.me;
    this.send({ t: 'in', cast: slot, act: 1 });
    if (me?.ab?.[slot]) this.predictBlink(me.ab[slot], me.cds[slot], me.apc[slot]);
  }

  /** Use an ability by name, on the bar or not. @param {string} key */
  castKey(key) {
    const me = this.snap?.me, slot = me?.ab ? me.ab.indexOf(key) : -1;
    if (slot >= 0) { this.castSlot(slot); return; }
    this.send({ t: 'in', key, act: 1 });
    const sp = me?.sp?.find((x) => x[0] === key);
    if (sp) this.predictBlink(key, sp[1], sp[3]);
  }

  /**
   * Crow Step and Smoke Step carry you further than the dash, so like the dash
   * they start on your own screen now. Waiting for the server left the heir
   * standing there after the press (Ham, Jan 1). Only when the server is sure
   * to allow it: being pulled back eight metres is worse than a short wait.
   * @param {string} key @param {number} cd @param {number} cost
   */
  predictBlink(key, cd, cost) {
    const ab = ABILITY_BY_KEY[key];
    if (ab?.kind !== 'blink' || this.transport.mode !== 'server' || !this.pred || this.dashP.active) return;
    const me = this.snap.me, v = this.scene.views.get(this.you);
    if (!v || me.dead || cd > 0 || me.ap < cost || me.bg > 0 || me.aim > 0 || me.rec > 0 || (v.flags & (F.ROOTED | F.BROOM))) return;
    const foe = me.tgt != null ? this.scene.views.get(me.tgt) : null;
    const [mx, mz] = this.steer.vec;
    const [dx, dz] = blinkDir(ab, mx, mz, v.trot, this.pred, foe || null);
    this.pull = { x: 0, z: 0 };
    const flight = blinkFlight(ab);
    this.dashP.start(dx, dz, flight);
    this.scene.selfFlight = { at: performance.now(), dur: flight.dur * 1000 };
  }

  /**
   * Ask for a dash. A world direction (a flick) goes as it is; without one the
   * held stick's way goes with the ask, so the server never has to guess it.
   * With no thumb at all the server picks (a step back from your foe, or ahead).
   * @param {number[]|null} [world]
   */
  dash(world = null) {
    const me = this.snap?.me;
    if (!me || me.dead) return;
    const [wx, wz] = world || this.steer.vec;
    const m = Math.hypot(wx, wz);
    const dir = m > 0.15 ? [wx / m, wz / m] : null;
    this.send({ t: 'in', dodge: dir ? [Math.round(dir[0] * 100) / 100, Math.round(dir[1] * 100) / 100] : true, act: 1 });
    this.predictDash(dir);
  }

  /** Over the network, start our own dash on screen now instead of a round trip later. @param {number[]|null} dir */
  predictDash(dir) {
    if (this.transport.mode !== 'server' || !this.pred || this.dashP.active) return;
    const me = this.snap.me, v = this.scene.views.get(this.you);
    // the snapshot's cooldown is a little old: let a nearly ready dash through
    if (!v || me.dg > 0.15 || (v.flags & F.ROOTED)) return;
    const foe = me.tgt != null ? this.scene.views.get(me.tgt) : null;
    const [dx, dz] = dodgeDir(dir ? dir[0] : 0, dir ? dir[1] : 0, this.face ?? v.rot, this.pred, foe && !(foe.flags & F.DEAD) ? foe : null);
    this.pull = { x: 0, z: 0 };
    this.dashP.start(dx, dz);
  }

  /**
   * rev16: a fallen heir has risen. Your own House's, or one near you, gets a
   * banner and a sound; the rest of the valley hears it as a line.
   */
  onRisen(ev) {
    const me = this.snap?.me;
    if (!me) return;
    const mine = ev.hid != null && ev.hid === this.inv?.house?.id;
    const near = Math.hypot(ev.x - me.x, ev.z - me.z) < 150;
    const kin = ev.f === this.faction;
    if (mine || near) {
      sfx('risen');
      this.hud.splash({ title: `${ev.n}, risen`, sub: mine ? 'Your own will not lie still' : `Risen in ${ev.where}`, icon: 'ws-grave-rise', color: '#9fe0c8',
        lines: [mine ? `In ${esc(ev.where)}. Lay them to rest for your House` : kin ? 'Lay them to rest for renown' : 'Hunt them down for renown'] });
    } else this.hud.toast(`${ev.n} of House ${ev.h} has risen in ${ev.where}`, 'info', 'ws-grave-rise');
  }

  /** The name of a flick binding, for the menu and toasts. */
  flickName(k) {
    return k === DASH ? 'Dash' : k === OFF ? 'Off' : ABILITY_BY_KEY[k]?.name || k;
  }

  /** What the flick could be set to, with the one it does now marked. */
  flickMenu() {
    const me = this.snap?.me;
    const cur = flickAction(this.flickBind, me);
    return flickChoices(me).map((k) => ({ key: k, name: this.flickName(k), on: k === cur, bar: !!me?.ab?.includes(k) }));
  }

  setFlick(k) {
    if (!flickChoices(this.snap?.me).includes(k)) return;
    this.flickBind = k;
    store.set('flick.' + this.player, k);
    this.hud?.toast(k === OFF ? 'Flick off: a quick swipe just walks' : `Flick: ${this.flickName(k)}`, 'good');
  }

  /** The contextual button: rouse the lair you stand in, or travel from a waystone. */
  ctxAction() {
    const act = $('btn-ctx').dataset.act || '';
    if (act.startsWith('rouse:')) this.cmd({ c: 'rouse', id: +act.slice(6) });
    else if (act.startsWith('delve:')) this.cmd({ c: 'delve', id: +act.slice(6) });
    else if (act === 'dexit') this.cmd({ c: 'delve_exit' });
    else if (act.startsWith('cave:')) this.cmd({ c: 'area', k: 'cave', id: act.slice(5) });
    else if (act === 'cexit') this.cmd({ c: 'area', k: 'cave_exit' });
    else if (act.startsWith('cfire:')) this.cmd({ c: 'fire', id: +act.slice(6) });
    else if (act === 'cnames') this.cmd({ c: 'area', k: 'names' });
    else if (act === 'cpack') this.cmd({ c: 'area', k: 'pack' });
    else if (act.startsWith('fire:')) this.cmd({ c: 'fire', id: +act.slice(5) });
    else if (act.startsWith('area:')) { const [, k, id] = act.split(':'); this.cmd({ c: 'area', k, id: +id }); }
    else if (act === 'travel') this.sheets.map();
  }

  async fullscreen() {
    const de = /** @type {any} */ (document.documentElement);
    const req = de.requestFullscreen || de.webkitRequestFullscreen;
    if (document.fullscreenElement) { document.exitFullscreen?.(); return; }
    if (!req) { this.sheets.installHelp(); return; }
    try {
      await req.call(de, { navigationUI: 'hide' });
      try { await /** @type {any} */ (screen.orientation)?.lock?.('portrait'); } catch { /* not all browsers */ }
    } catch { this.sheets.installHelp(); }
  }

  resize() {
    if (!this.scene) return;
    const res = this.settings.res === 'auto' ? this.dynRes : +this.settings.res || 1;
    const dpr = Math.min(2, window.devicePixelRatio || 1) * res;
    this.scene.setView(window.innerWidth, window.innerHeight, dpr);
  }

  // ── frame loop ──
  loop() {
    let last = performance.now();
    let lastDraw = 0;
    const tick = (now) => {
      requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.transport.update(dt);
      if (!this.scene || !this.snap) return;
      this.sendMovement(now);
      const minGap = 1000 / this.settings.fps - 3;
      if (now - lastDraw < minGap) return;
      const gap = now - lastDraw;
      const fdt = Math.min(0.1, gap / 1000);
      lastDraw = now;
      this.autoRes(gap, minGap + 3, fdt);
      const t0 = performance.now();
      const sc = this.scene;
      sc.interpolate(fdt);
      const self = sc.views.get(this.you);
      if (self) sc.updateCamera(fdt, self, this.faction);
      else sc.updateCamera(fdt, { x: this.snap.me.x, z: this.snap.me.z }, this.faction);
      if (sc.r.lost) return;
      sc.frame(fdt);
      this.hud.frame(this.snap, this.you);
      this.fury?.frame(fdt, sc);
      if (this.meter.on) {
        const res = this.settings.res === 'auto' ? this.dynRes : +this.settings.res || 1;
        this.meter.frame(now, gap, performance.now() - t0, { cap: this.settings.fps, res, calls: sc.r.drawCalls, verts: sc.r.verts, pts: sc.r.dots });
      }
      if (sc.chunks.size >= 4 && !$('boot').classList.contains('gone')) $('boot').classList.add('gone');
    };
    requestAnimationFrame(tick);
  }

  /**
   * Sharpness: Auto. Frames that keep arriving late lower the render scale a
   * step at a time; a long run of on-time frames raises it again.
   */
  autoRes(gap, target, dt) {
    if (this.settings.res !== 'auto' || gap > 250 || document.hidden) return;
    const P = this.perf;
    P.ema = P.ema ? P.ema * 0.92 + gap * 0.08 : gap;
    if (P.ema > target * 1.3) { P.slowFor += dt; P.fastFor = 0; }
    else if (P.ema < target * 1.08) { P.fastFor += dt; P.slowFor = 0; }
    else { P.slowFor = 0; P.fastFor = 0; }
    let next = this.dynRes;
    // rev27, Rich: the contact shade is the first thing let go, and the last taken back
    const sc = this.scene;
    if (sc?.rich && P.slowFor > 2 && !sc.aoOff) { sc.aoOff = true; P.slowFor = 0; return; }
    if (sc?.rich && sc.aoOff && next >= 1 && P.fastFor > 20) { sc.aoOff = false; P.fastFor = 0; return; }
    if (P.slowFor > 2 && next > 0.55) next = Math.max(0.55, next - 0.1);
    else if (P.fastFor > 8 && next < 1) next = Math.min(1, next + 0.1);
    if (next !== this.dynRes) { this.dynRes = Math.round(next * 100) / 100; P.slowFor = 0; P.fastFor = 0; this.resize(); }
  }

  /**
   * Tell the sim where the stick is. Our own heir follows it at once
   * (steer.vec); the server is told as often as it can use it.
   */
  sendMovement(now) {
    const [sx, sy] = this.input.get();
    const [mx, mz] = Math.hypot(sx, sy) > 0.05 ? this.scene.stickToWorld(sx, sy) : [0, 0];
    const say = this.steer.frame(now, mx, mz);
    if (say) this.move(say[0], say[1]);
    else if (now - this.steer.sent > 20000 && now - this.input.lastAct < 20000) {
      // still here, just not walking: keeps the heir from going idle
      this.steer.sent = now;
      this.move(0, 0, 1);
    }
  }

  move(mx, mz, act = mx || mz ? 1 : 0) {
    this.send({ t: 'in', mx: Math.round(mx * 100) / 100, mz: Math.round(mz * 100) / 100, act });
  }
}

/** Build id the shard reported when we probed it (null on static hosting). */
let serverBuild = null;

/** Is there a shard server on this origin? (Absent on static hosting.) */
async function probeServer() {
  if (location.protocol === 'file:') return null;
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 1200);
    const r = await fetch('./api/info', { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(to);
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return null;
    const info = await r.json();
    if (info?.mode !== 'server') return null;
    serverBuild = typeof info.build === 'string' ? info.build : null;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}${info.ws || '/ws'}`;
  } catch {
    return null;
  }
}

function registerSW() {
  try {
    if (!('serviceWorker' in navigator) || window.top !== window) return;
    if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  } catch { /* sandboxed frames refuse service workers */ }
}

const app = new App();
/** @type {any} */ (window).__wh = app;
app.start().catch((e) => {
  $('boot').classList.remove('gone');
  $('boot-msg').textContent = 'Could not start: ' + (e?.message || e);
  console.error(e);
});
void FACTION_INFO; void deathRuling;
