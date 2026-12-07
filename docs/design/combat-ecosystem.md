# Combat Ecosystem

## Core Philosophy

Combat is not about creating one unstoppable build.

Combat is about adapting to changing situations.

The strongest player should still occasionally need to change tactics.

---

## Damage Types

Damage should be modular and easily expandable.

Possible examples:

- Physical
- Fire
- Ice
- Electricity
- Poison
- Corrosion
- Radiation
- Laser
- Plasma
- Explosive

Additional damage types should be easy to introduce through data rather than code changes.

---

## Enemy Resistances

Every enemy may define:

- resistances
- weaknesses
- immunities
- vulnerabilities

Examples:

Robot

- immune to poison
- vulnerable to corrosion

Crystal Creature

- reflects lasers
- weak against kinetic damage

Organic Beast

- resistant to corrosion
- vulnerable to radiation

The purpose is to encourage varied builds rather than one universal solution.

---

## Build Counterplay

Every powerful build should eventually encounter enemies that require adaptation.

Examples:

- laser-resistant enemies
- explosive-resistant enemies
- highly mobile enemies
- shielded enemies
- enemies using cover
- enemies that dodge slow projectiles

Players should always have reasons to diversify their arsenal.

---

## Status Effects

Status effects should interact with enemy types.

Examples:

Fire

- burn
- panic

Corrosion

- armor reduction
- structural damage

Radiation

- mutation
- health degeneration
- biological disruption

Electricity

- stun
- chain damage

Future interactions between effects are encouraged.

---

## Melee System

The player always has access to a basic melee attack.

Initial implementation:

- simple kick
- knockback
- long cooldown
- low damage

Future upgrades may transform the melee attack into entirely different abilities.

Examples:

- cybernetic punch
- holy strike
- energy blade
- beast claws

---

## Throwables

Throwables are not only combat tools.

They should also serve exploration.

Possible uses:

- opening hidden passages
- destroying statues
- activating ancient mechanisms
- solving environmental puzzles

Examples:

- grenades
- EMP devices
- acid flasks
- holy relics
- dimensional charges

---

## Boss Philosophy

Bosses should challenge the player's understanding of mechanics rather than simply their DPS.

Bosses should reward preparation, observation, and adaptation.

Every boss should ideally test different aspects of the player's build.
### Initial Status Interactions

The first reusable interactions are target-state combinations:

- **Thermal Decomposition:** Burn ticks are stronger while Corrosion is active.
- **Ionized Conduction:** Shock chains extend farther and deal more chain damage
  while Radiation is active.

Interactions are active only while all required effects coexist on the same
target. They are resolved centrally rather than implemented in individual
weapon classes.

## Implemented Counterplay Profiles (H.14.4.10)

Enemy counterplay is configured through reusable profiles rather than
weapon-specific special cases. Current mappings include Armored Brutes,
Construct Guardians, Organic Summoners and Agile Skirmishers. Profiles combine
damage resistances/vulnerabilities with status-effect resistance/immunity.
Blue, Ranged and Charger enemies remain on the standard profile. Summoned
minions default to standard unless explicitly configured otherwise.

Reusable Crystalline and Shock Resistant profiles are registered for future
archetypes but are not assigned to current spawns. Boss rooms can optionally
select a counterplay profile; existing boss rooms remain neutral by default.

## Poise and Stagger (H.14.4.11)

Bosses and selected elite enemies may use a separate Poise resource. Poise is
not health or armor: direct weapon impacts can reduce it independently from HP
defense resolution. At zero, the target interrupts its current committed
attack and enters a timed break. Afterward it returns with partial Poise,
regenerates after a delay, and temporarily resists immediate repeat breaks.

Ordinary enemies remain outside this system by default. Current default
opt-ins are bosses, Brutes, Guardians and Chargers. Bosses display a distinct
Poise bar under HP; opted-in elites display a compact world-space bar.
Damage-over-time and secondary status-effect packets do not consume Poise.
Weapon-specific Poise impact scales with actual hit strength, so charged
attacks, multi-pellet hits and weapon damage upgrades can produce stronger
stagger pressure.
