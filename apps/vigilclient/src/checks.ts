/**
 * Vigil's checks, in the words of its own Checks page (rust/crates/vigil-detection/src/checks in the Vigil
 * repository), and which of them are in beta in Minecraft 1.8.9 (rules.rs there).
 */
export interface Check {
  name: string;
  what: string;
  /** In beta in 1.8.9 as well. From 1.21.11 on every check is. */
  beta?: true;
  /** Only from Minecraft 1.21.11 on. */
  modern?: true;
}

export const CHECKS: Check[] = [
  { name: "KillAura", what: "Automated aiming and target selection: hits outside the view, two targets in an instant, snaps that stop dead on the hitbox, aim locked to a moving target." },
  { name: "Reach", what: "Melee hits from beyond vanilla range, measured from the closest that the two were." },
  { name: "AutoClicker", what: "Machine-regular click timing. How evenly somebody clicks counts, not how fast. Rests where attacks have a cooldown." },
  { name: "Velocity", what: "Reduced or cancelled knockback, compared with vanilla physics once the player's connection has had its time." },
  { name: "AutoBlock", what: "Attacking while the sword or the shield is up, or raising it just in time for every hit." },
  { name: "FakeLag", beta: true, what: "Stands still and jumps ahead, but only in fights. A bad connection does so at any time, so each fight is compared with the time around it." },
  { name: "Speed", what: "Movement faster than vanilla allows, with Speed effects, ice, knockback and lag taken into account." },
  { name: "BHop", what: "Jumps that vanilla physics cannot produce: too short, too fast in a row, or turning in mid-air." },
  { name: "NoSlow", what: "No slowdown while eating, drinking, blocking or drawing a bow." },
  { name: "Scaffold (Keep-Y)", what: "Bridging at a sprint while jumping, without ever gaining height." },
  { name: "Scaffold (Flat)", what: "Fast bridging without sneaking or jumping, at a speed that only running forward reaches." },
  { name: "LegitScaff", beta: true, what: "Sneaks at every block's edge for a moment, as regularly as a metronome." },
  { name: "SafeWalk", beta: true, what: "Stops at edges without sneaking, always where the game would hold a sneaking player." },
  { name: "Nuker", beta: true, what: "Breaks beds and other blocks that they do not look at, or that whole blocks cover on every side." },
  { name: "Throwpot", beta: true, what: "Throws many healing potions in a row that nobody ever saw in the hand." },
  { name: "Fly", modern: true, what: "Moves where nothing carries anybody: hovering, walking on water, or climbing a bare wall." },
  { name: "AutoTotem", modern: true, what: "The next totem is in the hand at once, or after the same time to the tick, every time." },
  { name: "AutoMace", modern: true, what: "The view snaps onto whoever the mace hits, or the mace is in the hand for exactly as long at every blow." },
  { name: "LungeSwap", modern: true, what: "Takes a spear, lunges and has the former item back after exactly the same time, every time." },
  { name: "AutoPearlCatch", modern: true, what: "Catches ender pearls with a wind charge faster than a hand can, every time." },
  { name: "TriggerBot", modern: true, what: "The pause between two hits is the same to the tick, again and again." },
  { name: "HitBoxes", modern: true, what: "Hits land although the crosshair is beside the opponent, much more often than in honest fights." },
  { name: "BreachSwap", modern: true, what: "Swaps to the mace for a hit and back as evenly as a machine." },
  { name: "ShieldBreaker", modern: true, what: "Takes the axe for a shield and has the former weapon back after exactly the same moments, every time." },
  { name: "CrystalAura", modern: true, what: "Blows up crystals that they do not look at, or cannot have seen yet." },
  { name: "AutoAnchor", modern: true, what: "Sets down and charges respawn anchors faster than hands can." },
  { name: "Criticals", modern: true, what: "Critical hits without jumping or falling." },
];
