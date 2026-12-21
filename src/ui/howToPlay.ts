import { BATH } from '../bathroom';
import { TREEHOUSE } from '../treehouse';
import { CAN_MAX_HP_HEAL, DISH_REFILL_TIME, RACK_CAPACITY, RACK_RESTOCK_INTERVAL } from '../kitchenItems';
import { BOUNDARY_HP_PERCENT_PER_SECOND } from '../arena';
import { DEFAULT_CONFIG, GESTURE_CONTROL_ENABLED } from '../config';
import { GameEngine } from '../engine';
import { formatButtonForKind, GamepadKind } from '../input/gamepadProfiles';
import { GestureController } from '../input/gesture';
import { formatKeyCode, InputManager } from '../input/inputManager';
import { AI_DIFFICULTY_LABELS, GamepadBindings, KeyboardBindings } from '../types';
import { PLAYER_COLORS } from './players';

const wetPct = (drops: number) => `${+(BATH.wetDamage[drops] * 100).toFixed(1)}%`;

const RULES =
  `<b>Whirlpool Park</b> · High-speed solo &amp; tandem kayak water-gun combat orbiting a huge sculpted 3D <b>Sunken Whirlpool Funnel</b>! Ride the banked turquoise vortex current to supercharge your pressurized water tank and slingshot out with <b>Dash</b>, use the <b>Orbiting Giant Inflatable Rubber Ducks</b> as bouncy moving cover (they block water jets and reverse orbit with the current!), and knock rivals into the central <b>Vortex Eye</b> with Power Hydro Blasts or Paddle Bashes — any boat dragged into the eye swirls down and erupts skyward on a giant <b>Crystal Geyser</b>, crashing back into the outer ring with a splashdown shockwave! Risk the swirling center for high-stakes <b>Mystery Blind Boxes</b>: the closer a blind box floats to the dangerous center, the bigger the payout — purple <b>2&times; Bonus</b> boxes in the mid-funnel guarantee 2 distinct team-shared buffs + Energy, while glowing golden <b>3&times; Jackpot</b> boxes right on the inner vortex lip guarantee <b>3 distinct buffs</b> + huge Energy + instant full water refill! Watch the glowing underwater turbine ring and directional flow beacons: every ~27&nbsp;s the vortex enters a brief golden-amber <b>Calm Reversal Window</b> before flipping direction (clockwise &harr; counter-clockwise)! ` +
  `<b>Water Park</b> · High-speed kayak naval combat with an elevated <b>Anti-Gravity Waterfall Loop</b> &amp; <b>Express Rapids</b> (cat skills disabled, no wetness)! Both teams start on disconnected wooden docks on opposite sides of an open lagoon ringed by floating boundary buoys (crossing the buoy line drains ${BOUNDARY_HP_PERCENT_PER_SECOND}% HP/s). Press <b>Jump</b> (or <b>Paw</b>) at a dock to board a nimble <b>Kayak</b> (hold <b>Jump</b> near a dock to disembark; empty boats can be hijacked and auto-drift home if left unmanned). <b>Seamless Solo &amp; Tandem Controls</b>: Steer smoothly in any <b>8-way direction</b> with the stick or movement keys! When <b>solo</b> aboard a kayak (1v1 or if your teammate falls), you automatically command the <b>whole boat with zero seat-switching</b> — cruise and tap <b>Spring</b> to fire quick pressurized water jets on the move, hold <b>Spring</b> to glide-aim a heavy knockback <b>Power Hydro Blast</b> (2 water), press <b>Paw</b> for a close-range <b>Paddle Bash</b> (shoving rival boats &amp; batting Sea Mines away!), and press <b>Dash</b> to hydro-drift dodge in any direction! When <b>2 teammates</b> share a kayak, the <b>Driver</b> steers, dashes &amp; paddle-bashes while the <b>Gunner</b> commands a full <b>360&deg; swivel water turret</b> (tap <b>Jump</b> anytime to swap seats; if either cat falls, the survivor instantly takes full solo control!). <b>Waterfall &amp; Rapids</b>: Ride the glowing <b>Anti-Gravity Upward Rapids</b> on either flank to climb smoothly onto the elevated <b>North Waterfall Pool</b> (for high-ground range &amp; knockback!), then plunge off the one-way <b>Waterfall Lip</b> for a massive splashdown wave, surfing speed surge, and instant full water refill! Cruise or ride the south <b>Express Rapid Lanes</b> to pump water fast (standing still refills slowly). Hold <b>Paw</b> near leaping <b>Fish Schools</b> and <b>Surface Fish</b> to eat and share <b>Energy</b> across your boat, dodge or snipe floating <b>Sea Mines</b>, and shoot or ram <b>Supply Crates</b> for team-shared Zoomies, Shield, Healing Packs (hold <b>Paw</b> away from fish to groom-heal), or explosive <b>Mega Shots</b>! ` +
  `<b>Treehouse Park</b> · A team-focused woodland arena with <b>no Auto Feeder</b>, <b>no ground Cat Grass</b>, and <b>${TREEHOUSE.startSprings} starting Toy Spring</b> (extra springs scattered around the corners &amp; up on the canopy, plus randomized glowing <b>Mega Springs</b> spawning on the neutral North &amp; South treetop decks!) — the sole food &amp; healing prize is the stash of rich <b>Cat Cans</b> high up along a smooth 360&deg; <b>Elliptical Treetop Canopy Ring</b> framing the open sunlit meadow (North Grand Treehouse, South Sunlit Terrace, twin West &amp; East Lookouts, and four round mid-arc perches stocked with randomized <b>Mystery Blind Boxes</b> &amp; <b>Toy Springs</b>)! To fly up, one cat steps onto the glowing mint <b>Launch End</b> of a <b>Giant Seesaw</b> while a teammate hops onto the adjacent single slam stump and leaps down onto the raised orange <b>Hammer End</b> to catapult them onto the canopy lookout — launching a teammate also unleashes a knockback <b>shockwave</b> around the Hammer End and grants grounded teammates a brief <b>${TREEHOUSE.slamShieldDuration}&nbsp;s Nine Lives Shield</b>! Going solo? Press <b>Jump</b> at the foot of the <b>Vine Ladder</b> under the North Grand Treehouse to climb up (about ${TREEHOUSE.ladderClimbTime}&nbsp;s) — any hit knocks you off, and <b>Dash</b> lets go. Race smoothly around the curved <b>Tree-to-Tree Sky Bridges</b> (ground cats walk freely underneath!) to chain mid-arc Mystery Boxes, high-ground springs, glowing North/South Mega Springs, and Cat Cans, then press/hold <b>Spring</b> to bonk enemies (bursts on impact so rivals can&rsquo;t eat it!) or lob a can down to teammates below, or carry it down and press <b>Paw</b> to pop it open on the ground so anyone nearby can share its rich <b>Energy + up to ${CAN_MAX_HP_HEAL} HP</b> meal! ` +
  `<b>Purr Playground</b> · Tap <b>Paw</b> near a glowing <b>Cat Can</b> to scoop it up: press <b>Paw</b> to set it down and pop it open on the ground so <i>any</i> cat (you, teammates, or rivals!) can <b>Hold Paw</b> to share its rich <b>Energy + up to ${CAN_MAX_HP_HEAL} HP</b> meal (keep holding Paw to start eating seamlessly!), or press/hold <b>Spring</b> to throw it for heavy bonk damage and big knockback (direct hits on enemies burst the can on impact so rivals can&rsquo;t eat it; misses or lobs to teammates pop open on landing!). Climb stepped cat trees, castle steps, and elevated lofts tier by tier, or dive into a striped <b>3D Express Cat Tunnel</b> to rocket from ground level straight onto the opposite side&rsquo;s 2nd-tier loft in under a second! Bounce off a <b>Bouncy Hammock</b> to reach the ultra-high <b>Sky Sniper Towers</b> (unreachable by normal jumps). Elevated lofts, cat-tree peaks, and sky towers randomly spawn <b>Toy Springs</b>, <b>Mystery Blind Boxes</b>, and knockable <b>water cups / coffee mugs</b> to reward climbing high ground! ` +
  `<b>High-Ground Throw</b> · Across <i>every</i> arena, standing on higher furniture progressively increases your Toy Spring &amp; Cat Can throw range (a little on beds and tables, up to +30% on the highest perches) and its damage (up to +20%) — conversely, throwing a Toy Spring uphill from lower ground to higher ground reduces its damage the bigger the height difference (up to &minus;50%)! ` +
  `<b>Bubble Bathroom</b> · Tiles are slippery! Use rugs or furniture to stop. Tap <b>Spring</b> for a quick <b>Water Gun</b> shot while sliding. Hold and aim for ${BATH.power.seconds}s until the chime, then release for a <b>Power Shot</b>. It costs ${BATH.power.cost} water, reaches ${BATH.power.range}× as far, hits a wider area for ${BATH.power.damage}× damage and adds ${BATH.power.wet} drops. It pushes harder and slides you backward on wet tiles. Release early or aim with one water left for a regular shot. Center the stick or dash to cancel. Shots never bounce. Stand in a blue ring by the tub or sinks to refill your five shots at two per second. Hits stack up to three drops, draining ${wetPct(1)}, ${wetPct(2)} or ${wetPct(3)} of max HP per second. Each drop dries off on its own after ${BATH.wetLayerTime}s, and every new hit restarts the clock. Stand in the warm orange circle under a <b>Hair Dryer</b> stand to shake off one drop every ${BATH.dryInterval}s. ` +
  `<b>Living Room &amp; Bedroom Pillows</b> · Tap <b>Paw</b> near a glowing sofa or bed pillow to pick it up (only 10% carry slowdown). The oversized pillows swing as fast as bare paws with long reach, slightly wider swing cooldown, zero attacker recoil, light base damage, and massive <b>3&times; knockback</b> — slam or throw rivals into a solid wall or tall furniture for a bonus <b>Wall Splat</b> (extra damage + 0.4&nbsp;s stun)! Swing with <b>Paw</b> to send foes flying, or tap/hold <b>Spring</b> to hurl the pillow across a wide impact area! Thrown pillows stay where they land so anyone can grab them right back (and return home if tossed out of bounds or left untouched). In the <b>Living Room</b>, climb the two-tier stepped cat lofts (step &rarr; top perch) for high-ground throw range, damage, and randomized high-ground loot (Mystery Blind Boxes, Toy Springs, or knockable cups/mugs/remotes)! ` +
  `<b>Kitchen</b> · Tap <b>Paw</b> near a glowing pan, bowl or plate to pick it up. Jump onto either north counter to take plates from the drying racks — and hop from the counter up onto the tall <b>Pantry</b> or <b>Fridge</b> high perches for max high-ground throw bonuses and randomized high-point loot (<b>Mystery Blind Boxes</b> or knockable cups/mugs to drop on foes below)! Each rack only restocks once all ${RACK_CAPACITY} plates on it are gone, then slowly refills one plate every ${RACK_RESTOCK_INTERVAL} seconds (table dishes come back ${DISH_REFILL_TIME} seconds after breaking). Carrying dishes slows you down; the <b>Frying Pan</b> carries a lighter slowdown and swings as fast as bare paws with extra reach and heavy damage (press <b>Paw</b> to swing or <b>Spring</b> to drop). A dish occupies both paws. Tap Spring for an assisted throw or hold to aim. Bowls and plates hit equally hard. Direct hits deal full damage. A dashed circle shows where a missed throw can scatter shards and hurt nearby enemies. ` +
  `Crossing a <b>dashed floor line</b> costs ${BOUNDARY_HP_PERCENT_PER_SECOND}% of your maximum HP per second until you return. ` +
  '<b>Sunny Backyard</b> swaps treat sticks for ready-to-nibble <b>Cat Grass</b> (Energy only) and puts a warm <b>BBQ Grill</b> on the deck. Watch out for the sweeping <b>Lawn Sprinkler</b> — its high water arcs instantly soak you to max wetness (3 droplets), even on tables or stumps! Step outside its ring, run with the sweeping arc, or hide behind tall trellises to stay dry. Swipe or shoot a sprinkler with a Toy Spring to trigger it early or reverse its spin, and huddle by the BBQ Grill to dry off fast! ' +
  '<b>Snowy Backyard</b> blankets the outdoor lawn in cold snow and swaps Toy Springs for hand-packed <b>Snowballs</b> (carry up to <b>5</b>, start with <b>0</b>, never bounce off walls, and no floor springs spawn). Standing in the snow drains <b>2.5% max HP/s</b> after a 1&nbsp;s grace buffer — warm up on the covered north cedar porch, the shoveled side terraces, dry wooden stumps/tables, or inside the warm melted-stone circle around the central outdoor <b>BBQ Grill</b> (which also grills Energy food on its platter!). To craft snowballs, stand in the snow and <b>Hold Spring</b> with the stick neutral (each snowball takes ~0.55&nbsp;s; push the stick mid-pack to transition straight into aiming, or release neutral to stop cleanly). ' +
  '<b>Tap Spring</b> for a quick assisted shot. <b>Hold Spring</b> to stand still and aim with the stick or movement keys. The guide follows your input. On release, the spring adjusts slightly toward an enemy near your aim, then flies straight. Toy springs can bounce. Water stops at the first hit. While Spring is held the stick always aims and never walks your cat. Let go of the stick a moment before the button and the throw still follows your last aim; release with the stick centered to cancel, or Dash away &mdash; push the stick again while still holding to re-aim. After a toy spring throw the stick is ignored for a beat unless you center or turn it, so a late release never walks your cat off a ledge. Outside the bathroom, each cat starts with <b>1 Toy Spring</b> (carry up to <b>3</b> total, mixing regular blue springs and explosive golden <b>Mega Springs</b> in the same 3 overhead slots — Mega Springs always fire first!): hits consume the spring, misses land on the floor for anyone to scoop up, and fresh springs periodically pop up around the arena! Jump onto big furniture like sofas, coffee tables, and beds (jumping only works toward furniture or off a ledge — not on flat floor) — tall TV consoles, bookcases, and lamp cabinets cannot be jumped onto, and cats at different heights can still hit each other! Low energy reduces speed and attack, while a cat fed to 90% Energy or more runs 10% faster. Cats start each round at 85% Energy. Energy drains over time, and spending energy on <b>Dash</b> helps charge your skill. Swipe to open a treat stick, then hold Paw to eat. With four or more cats alive, more treats appear every 30 seconds if there is room. The Auto Feeder releases kibble every 15&nbsp;s (with larger portions for larger groups) and restores both <b>Energy</b> and a small amount of <b>HP</b> across all arenas. Break mystery boxes or knock props off furniture (you must be up on the furniture to swat them) to instantly gain a power-up — and on <i>every</i> arena, any falling mug, cup, or remote that shatters on the floor also damages and briefly <b>stuns (0.5&nbsp;s)</b> ground enemies in its splash zone! Power-ups include: Zoomies Fury (+30% speed and attack), Nine Lives Shield (half damage), a Healing Pack (instantly restores up to +' + DEFAULT_CONFIG.tomeHealPackInstant + ' HP on pickup, then hold Paw away from food to groom yourself — or face an injured teammate up close to lick them back to health — for +' + DEFAULT_CONFIG.tomeHealRate + ' HP/s, up to ' + DEFAULT_CONFIG.tomeHealPackAmount + ' HP total, expires after ' + DEFAULT_CONFIG.tomeHealPackDuration + 's if unused), or a persistent <b>Mega Shot</b> (3 free oversized high-speed shots that detonate on hit or wall impact in a wide AOE shockwave — works with springs, water guns, and snowballs, and never expires until spent)! Your <b>skill meter</b> fills over time and with every box you break, prop you knock off and bite you eat: when it glows, hold Jump to unleash your cat&rsquo;s signature skill (even with 0 springs). Milky&rsquo;s <b>Hairball Storm</b> braces in place (taking 30% less damage) and rains hairballs (press Jump again to stop early); Maki&rsquo;s <b>Scaredy Pee</b> immediately drops a puddle on cast and activates a long aura where every hit scares him into another puddle that hurts opponents standing in it; Maodie&rsquo;s <b>Hissteria</b> blasts a 120&deg; cone in front of him and reverses the victims&rsquo; controls (up&harr;down, left&harr;right) for 6&nbsp;s; Mocha&rsquo;s <b>Scratcher Rampage</b> makes him huge and hard to knock back. Use Paw to swing the cardboard scratcher and Jump to leap onto or off furniture. He finishes automatically with a ground slam. Opponents can jump onto furniture to dodge the shockwave; Hana&rsquo;s <b>Laser Pointer</b> has her sit up and steer a red dot with the move stick (Paw flicks it ahead): any enemy who sees the dot nearby gets <b>hooked</b> and can only chase it &mdash; stalking, butt-wiggling and pouncing while rapidly burning their <b>Energy</b> &mdash; and sprinting face-first into a wall or solid furniture (where she parks the dot) costs HP, dazes them briefly, and snaps them out of the trance; taking a hit from another cat also snaps them out of it, and when the light clicks off, still-hooked chasers spend a moment looking for it; Coco&rsquo;s <b>Bunny Kick</b> does a quick butt-wiggle then pounces onto the closest opponent in range, latches on with her front paws, rolls onto her back to rapid-fire bunny-kick their belly, and launches them flying across the room (press Jump to launch early &mdash; or Dash to make her kick empty air!); Pico&rsquo;s <b>Zoomies Yowl</b> puffs up with airplane ears and belts out a two-beat &ldquo;Lao Wu~ Lao Wu~!&rdquo; cat-fight battle cry, shoving nearby foes back and granting <b>Zoomies Fury</b> (+30% speed &amp; attack for Pico, +20% for living teammates); Didi&rsquo;s <b>Space Heater</b> sets down a glowing red mini space heater on the floor or furniture: Didi and her teammates continuously recover <b>HP and Energy</b> inside its warm circle while enemies can push in to fight (without getting any warmth); Yolo&rsquo;s <b>Shadow Clones</b> splits him into <b>3 identical black cats</b> (real Yolo + 2 attacking AI decoys shuffled in smoke) sharing the exact same overhead status bar &mdash; shattering a fake detonates a burst of dark shadow smoke that damages and briefly slows nearby foes!; Momo&rsquo;s <b>Roomba Ride</b> summons a robot vacuum and rides atop it at a fixed <b>1.2&times; Max Speed</b> (immune to low-Energy speed &amp; attack penalties and floor puddles), vacuuming up puddles &amp; nearby Toy Springs (in the bathroom, visit a refill ring for water), smashing boxes, and bumping rivals aside (watch out &mdash; Water Balloons short-circuit it!).';

const kbd = (code: string) => `<kbd>${formatKeyCode(code)}</kbd>`;

const gpCap = (btn: number, kind: GamepadKind) => {
  const fmt = formatButtonForKind(btn, kind);
  return `<span class="gp-cap ${fmt.badgeStyle}">${fmt.short}</span>`;
};

function gestureCard(gesture: GestureController): string {
  if (!GESTURE_CONTROL_ENABLED || !gesture.isActive()) return '';
  const cfg = gesture.getConfig();
  const rotate =
    cfg.rotateMode === 'steering-wheel'
      ? 'Steering Wheel Hands (FPV rate curve)'
      : 'Body Lean / Twist Left (CCW) or Right (CW)';
  return `
      <div class="cheat-player cheat-gesture">
        <h4>Full-Body Gesture Camera Active (1P Full Zone · 2P Left/Right Split)</h4>
        <div class="cheat-row"><span>Move</span><span>Walk / run in place (feet ≥${Math.round(cfg.feetRaiseThresholdCm)}cm · gain ${Math.round(cfg.moveGain)})</span></div>
        <div class="cheat-row"><span>Brake (Loaf)</span><span>Squat down (faster drop = harder brake)</span></div>
        <div class="cheat-row"><span>Rotate</span><span>${rotate}</span></div>
        <div class="cheat-row"><span>Paw Swipe / Toy Spring</span><span>2-Hand Diagonal Slash / Inward X-Slash</span></div>
      </div>`;
}

function keyboardCard(
  label: string,
  deviceTag: string,
  cls: string,
  color: string,
  kb: KeyboardBindings,
  dashEnabled: boolean,
  brakeEnabled: boolean,
  isWaterPark: boolean
): string {
  const moveLabel = isWaterPark ? 'Steer (8-way) · Hold Spring: Aim' : 'Move (8-way)';
  const moveKeys = `${kbd(kb.up)}${kbd(kb.left)}${kbd(kb.down)}${kbd(kb.right)}`;
  const jumpLabel = isWaterPark
    ? 'Jump · board · tandem swap · hold at dock: exit'
    : 'Jump: tap to jump · hold for skill';
  const pawLabel = isWaterPark
    ? 'Paw · Paddle Bash / scoop fish · Dock: board'
    : 'Paw · swipe / pick up · hold to lick or heal';
  const springLabel = isWaterPark
    ? 'Spring · Water Gun (tap quick / hold Power Blast)'
    : 'Spring · throw / drop pan · hold to aim';
  const dashLabel = isWaterPark
    ? 'Dash · directional hydro-drift surge'
    : 'Dash';
  return `
      <div class="cheat-player ${cls}" style="--pc:${color}">
        <h4><span style="color:${color}">${label}</span><span class="cheat-device-tag">${deviceTag}</span></h4>
        <div class="cheat-row"><span>${moveLabel}</span><span>${moveKeys}</span></div>
        <div class="cheat-row"><span>${jumpLabel}</span><span>${kbd(kb.jump)}</span></div>
        <div class="cheat-row"><span>${pawLabel}</span><span>${kbd(kb.melee)}</span></div>
        <div class="cheat-row"><span>${springLabel}</span><span>${kbd(kb.dart)}</span></div>
        <div class="cheat-row"><span>${dashLabel}</span><span>${dashEnabled ? kbd(kb.dash) : 'OFF'}</span></div>
        ${brakeEnabled ? `<div class="cheat-row"><span>Brake (tap)</span><span>${kbd(kb.brake)}</span></div>` : ''}
      </div>`;
}

function gamepadCard(
  label: string,
  deviceTag: string,
  cls: string,
  color: string,
  gp: GamepadBindings,
  kind: GamepadKind,
  dashEnabled: boolean,
  brakeEnabled: boolean,
  isWaterPark: boolean
): string {
  const isSingleJoyCon = kind === 'joycon-l' || kind === 'joycon-r';
  const moveText = kind === 'phone' ? 'Virtual Stick' : isSingleJoyCon ? 'Analog Stick' : 'L-Stick / D-Pad';
  const pauseBtn = kind === 'phone' ? '+' : kind === 'joycon-l' ? '−' : kind === 'xbox' ? 'Menu' : kind === 'playstation' ? 'Opt' : '+';
  const moveLabel = isWaterPark ? 'Steer (8-way) · Hold Spring: Aim' : 'Move (8-way)';
  const jumpLabel = isWaterPark
    ? 'Jump · board · tandem swap · hold at dock: exit'
    : 'Jump: tap to jump · hold for skill';
  const pawLabel = isWaterPark
    ? 'Paw · Paddle Bash / scoop fish · Dock: board'
    : 'Paw · swipe / pick up · hold to lick or heal';
  const springLabel = isWaterPark
    ? 'Spring · Water Gun (tap quick / hold Power Blast)'
    : 'Spring · throw / drop pan · hold to aim';
  const dashLabel = isWaterPark
    ? 'Dash · directional hydro-drift surge'
    : 'Dash';
  return `
      <div class="cheat-player ${cls}" style="--pc:${color}">
        <h4><span style="color:${color}">${label}</span><span class="cheat-device-tag pad">${deviceTag}</span></h4>
        <div class="cheat-row"><span>${moveLabel}</span><span>${moveText}</span></div>
        <div class="cheat-row"><span>${jumpLabel}</span><span>${gpCap(gp.jump, kind)}</span></div>
        <div class="cheat-row"><span>${pawLabel}</span><span>${gpCap(gp.melee, kind)}</span></div>
        <div class="cheat-row"><span>${springLabel}</span><span>${gpCap(gp.dart, kind)}</span></div>
        <div class="cheat-row"><span>${dashLabel}</span><span>${dashEnabled ? gpCap(gp.dash, kind) : 'OFF'}</span></div>
        ${brakeEnabled ? `<div class="cheat-row"><span>Brake (tap)</span><span>${gpCap(gp.brake, kind)}</span></div>` : ''}
        <div class="cheat-row"><span>Pause Menu</span><span><span class="gp-cap system">${pauseBtn}</span></span></div>
      </div>`;
}

/** Pause menu "How to Play" page: per-player device-aware cheatsheet plus the rules. */
export function renderHowToPlay(
  host: HTMLElement,
  engine: GameEngine,
  input: InputManager,
  gesture: GestureController
): void {
  const bindings = input.getBindings();
  const { dashEnabled, brakeEnabled } = engine.config;
  const isWaterPark = Boolean(engine.arena.waterpark);
  host.innerHTML =
    gestureCard(gesture) +
    engine.players
      .map((p) => {
        const id = p.id;
        const diff = p.aiDifficulty;
        const label = diff
          ? `Player ${id + 1} (🤖 ${AI_DIFFICULTY_LABELS[diff]} AI)`
          : `Player ${id + 1}`;
        const color = PLAYER_COLORS[id];
        const summary = input.getPlayerDeviceSummary(id);
        if (summary.kind === 'gamepad') {
          return gamepadCard(
            label,
            summary.label,
            `p${id + 1}`,
            color,
            bindings[id].gamepad,
            summary.gamepadKind ?? 'switch-pro',
            dashEnabled,
            brakeEnabled,
            isWaterPark
          );
        }
        return keyboardCard(
          label,
          summary.label,
          `p${id + 1}`,
          color,
          input.getEffectiveKeyboardBindings(id),
          dashEnabled,
          brakeEnabled,
          isWaterPark
        );
      })
      .join('') +
    `<div class="cheat-rule">${RULES}</div>`;
}
