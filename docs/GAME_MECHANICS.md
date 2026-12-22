# Game mechanics

Rules for Satisfactory 1.2.5.3 with the default world and game settings. Coefficients come from the documentation export that ships with the game. Behavior comes from the packed assets and the compiled game code, listed in [game files](GAME_FILES.md). The Wiki is not a source.

## Production and power

- **Clock values.** A clock set in the planner is rounded up to four decimals, so a machine set to it never falls short.
- **Rate.** A running machine completes `60 × speed × clock / cycleSeconds` cycles a minute. Inputs and outputs are per-cycle amounts, including every by-product. Fluids are exported in litres, so 5,000 is 5 m³.
- **Clock.** 1% to 100% without shards. Each of the 3 Power Shards adds 50 points, up to 250%. Active power is `base × clock^1.321929`, so spreading work over more, slower machines saves power.
- **Somersloops.** Output is multiplied by `1 + filled slots / all slots`. Inputs and cycle time do not change. Active power is multiplied by the square of the same number, so full slots double output for 4 times the power. The Packager cannot be boosted.
- **Changing power.** The Particle Accelerator, Converter and Quantum Encoder draw `constant + factor × curve`. All three curves average 0.5, so average power is `constant + factor / 2`. Plan the grid for the peak, `constant + factor`. Clock and Somersloops multiply the result as usual.

## Extraction and generation

- **Nodes.** Impure, normal and pure nodes give 0.5, 1 and 2 times the base rate. At 100% clock on a normal node, Miner Mk.1, Mk.2 and Mk.3 give 60, 120 and 240 a minute, and an Oil Extractor gives 120 m³. A Water Extractor gives 120 m³ and has no purity.
- **Resource wells.** Satellites give 30, 60 or 120 m³ a minute. The pressurizer sets the clock for all of them and is the only one that uses power.
- **Fuel plants.** Fuel a minute is `60 × MW / energy per unit`. Water scales with the clock: 45 m³ a minute for a coal generator and 240 for a nuclear plant. Coal, fuel and nuclear plants burn at full rate even when demand is low. Biomass Burners follow demand.
- **Geothermal.** Output swings over 60 s, averaging 100, 200 or 400 MW by purity.
- **Alien Power Augmenter.** Adds 500 MW and 10% of all production on the grid, including its own 500 MW. Alien Power Matrix, 5 a minute, raises that to 30%. Each one costs 10 Somersloops to build. Percentages from several augmenters add up. Its clock has no effect.

## Progression and costs

- **Gates.** Milestones open by tier, and tiers open by phase. MAM trees open when the player picks up one of their items. See [progression](PROGRESSION.md).
- **Hard drives.** One takes 10 minutes to research and offers 2 choices, with 1 reroll. An alternate must also have its prerequisites met. Some unlock several recipes.
- **Settings.** Space Elevator, recipe-part and power multipliers follow the [rounding rules](GAME_FILES.md#rounding-and-cost-multipliers). Milestones and research never scale.
- **Building by length.** Belts and lifts are billed per 2 m and pipes per 4 m, to the nearest whole segment and at least one.

## Logistics and flow

- **Capacity.** Belts and lifts carry 60, 120, 270, 480, 780 or 1,200 a minute. Pipes carry 300 or 600 m³. These are ratings, not a guarantee for a layout.
- **Head lift.** A Mk.1 pump is rated for 20 m and a Mk.2 for 50 m. They draw 4 and 8 MW.
- **By-products.** Every output needs somewhere to go, because a full output stops the machine. The AWESOME Sink takes no fluids.
- **Loops.** Recycled plastic, rubber and aluminum water balance in steady state but need a starting supply.

## Fixture acceptance cases

| Case                                                                | Expected                                                                                                                                                                   |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Iron Plate, one Constructor at 100%                                 | 30 ingots make 20 plates a minute. At 50% with one Somersloop, 15 ingots make 20 plates for about 1.6 times the power.                                                     |
| One Alumina Solution Refinery at 100% feeding Aluminum Scrap at 50% | 120 m³ of solution is used up. Returns 60 m³ of water and makes 180 scrap a minute. Needs 120 m³ of outside water, 120 bauxite and 60 coal. The 50 silica needs an outlet. |
| Dark Matter Crystal, one Particle Accelerator at 100%               | 150 m³ of residue and 30 diamonds make 30 crystals a minute at 500–1,500 MW, average 1,000.                                                                                |
| Nuclear Power Plant on uranium at 100%                              | 0.2 rods and 240 m³ of water a minute give 2,500 MW and 10 waste.                                                                                                          |

## Still open

1. **Startup, idle and blocked power.** Estimates cover running machines only.
2. **Practical throughput** of trains, drones, trucks and long pipes.
3. **Changed worlds.** Random nodes and purity settings change node counts and rates.
4. **Fluids under the recipe-part multiplier.** The rounding code is known, but not how it treats fluid amounts.

## Splitters and mergers

Read from the 1.2.5.3 game files (`Build_ConveyorAttachmentSplitter`, `Build_ConveyorAttachmentMerger`): a Conveyor Splitter has one input and three outputs (`Output1`–`Output3`), and a Conveyor Merger three inputs and one output. Smart, Programmable and Priority versions exist, and lift-mounted versions of each.

`apps/web/src/belt-split.ts` uses these for the two ways players feed a row of machines:

- **Manifold:** one belt past the machines with a splitter at each, so `machines − 1` splitters. Cheap; the last machines start late while the first fill up.
- **Balancer:** splits evenly before the machines, in levels of 2 and 3, splitting in two first (fewest splitters). A count that is not made of 2s and 3s is built for the next count that is, with the spare outputs merged back into the input. The input belt then carries `outputs ÷ machines` times the machines' use, so it may need a faster belt.

These are layouts players build, not game rules, so the counts are advice.

## Resource nodes as a cap

`apps/web/src/map-nodes.ts` caps each raw resource at what its nodes give: the default world's node counts from `docs/GAME_FILES.md`, or the player's own. Each node gives the fastest unlocked extractor's rate × purity (0.5, 1, 2) × the highest clock the player can set (250% once Power Shard research allows overclocking, else 100%), held to the fastest unlocked belt or pipe. Well satellites take their clock from the pressurizer. Water is never capped. With everything unlocked, the default world gives 92,100 iron ore a minute.

## Filling a manifold

Each item's stack size comes from the export (`mStackSize`): `SS_ONE` 1, `SS_SMALL` 50, `SS_MEDIUM` 100, `SS_BIG` 200, `SS_HUGE` 500, and `SS_FLUID` 50 m³. These are the counts the game shows. A machine's input, or a generator's fuel slot, holds one stack.

`manifoldFill` assumes that a manifold's splitter sends half of what reaches it into its machine and half on down the belt, until the machine holds a stack. After that, the machine takes only what it uses. So the first machines fill first, and the later ones get less than they use until those before them are full. The belt carries exactly what the row uses. Rates are constant between one machine filling and the next, so the model steps from event to event and is exact.

- Three smelters at 30 ore a minute each: about 6.7 minutes.
- Four nuclear plants at 0.2 rods a minute each: 12.5 hours. Ten plants: about 20 hours.

A balancer gives every machine its share from the start. The belts view suggests one when a manifold would take more than 30 minutes.
