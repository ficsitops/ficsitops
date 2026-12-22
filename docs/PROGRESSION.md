# From landing to the last delivery

What a player must unlock, make and calculate at each stage of Satisfactory 1.2.5.3. Costs and gates come from the [installed game files](GAME_FILES.md). Totals were computed on 2026-12-21 with the planner's own solver on dataset `cb97036985ef`.

## How to read the totals

- **Machine-hours** are hours of running time at 100% clock. Divide by the hours you want to spend to get the machines needed. Phase 5 needs 3,591, so about 180 machines for 20 hours.
- **MWh** is the energy those machines use. Divide by the same hours for average power.
- Every step uses only standard recipes that are unlocked by then. Alternate recipes would change the raw totals.
- **Included:** milestone costs, phase deliveries, and the research needed to make them.
- **Not included:** buildings, belts, power plant fuel, optional research, ammunition, mining power and unused by-products.
- Deliveries and costs use the default 1× settings.

## The path

1. **Land.** The player can craft Iron Ingots, Iron Plates and Iron Rods by hand.
2. **HUB upgrades 1–6.** The first five are cheap enough to craft by hand. They unlock the first machines, Portable Miners, Miner Mk.1 and Biomass Burners.
3. **Tiers 1 and 2**, then **Phase 1**, which opens Tiers 3 and 4.
4. **Tiers 3 and 4:** coal power and steel. **Phase 2** opens Tiers 5 and 6.
5. **Tiers 5 and 6:** oil, plastic, rubber and computers. **Phase 3** opens Tiers 7 and 8.
6. **Tiers 7 and 8:** aluminum, nitrogen, nuclear power and particle acceleration. **Phase 4** opens Tier 9.
7. **Tier 9:** SAM conversion and quantum encoding. **Phase 5** is the last delivery.

A player can deliver a phase before buying every milestone in its tiers. The table buys them all.

| Step             | Machine-hours | MWh     | Largest raw needs (fluids in m³)                                        |
| ---------------- | ------------- | ------- | ----------------------------------------------------------------------- |
| HUB upgrades 1–6 | 0.5           | 1.9     | 532 Iron Ore, 240 Limestone, 130 Copper Ore                             |
| Tier 1           | 2.0           | 7.9     | 850 Iron Ore, 600 Limestone, 300 Copper Ore                             |
| Tier 2           | 8.9           | 39.6    | 3,762 Iron Ore, 2,100 Limestone, 700 Copper Ore                         |
| Phase 1          | 3.2           | 21.7    | 1,162 Iron Ore                                                          |
| Tier 3           | 25.7          | 137     | 9,375 Iron Ore, 1,950 Copper Ore, 1,500 Limestone                       |
| Tier 4           | 47.0          | 292     | 20,750 Iron Ore, 6,300 Limestone, 4,100 Coal, 2,500 Copper Ore          |
| Phase 2          | 117           | 872     | 59,700 Iron Ore, 24,450 Coal, 2,400 Copper Ore                          |
| Tier 5           | 60.2          | 422     | 25,750 Iron Ore, 10,150 Coal, 9,000 Limestone, 5,600 Copper Ore         |
| Tier 6           | 164           | 1,383   | 67,075 Iron Ore, 29,650 Coal, 27,000 Limestone, 11,400 Crude Oil        |
| Phase 3          | 400           | 3,833   | 171,000 Iron Ore, 80,250 Coal, 26,800 Copper Ore, 23,850 Crude Oil      |
| Tier 7           | 206           | 1,905   | 75,975 Iron Ore, 28,210 Coal, 25,200 Limestone, 21,450 Crude Oil        |
| Tier 8           | 394           | 4,317   | 104,250 Iron Ore, 50,400 Crude Oil, 48,075 Coal, 42,700 Copper Ore      |
| Phase 4          | 2,300         | 28,624  | 505,312 Iron Ore, 461,533 Copper Ore, 313,913 Crude Oil, 227,900 Coal   |
| Tier 9           | 1,321         | 21,599  | 247,950 Iron Ore, 228,300 Crude Oil, 187,017 Coal, 185,683 Copper Ore   |
| Phase 5          | 3,591         | 101,053 | 1,625,663 Copper Ore, 642,253 Coal, 621,648 Iron Ore, 337,962 Crude Oil |

**Phases 4 and 5 are 68% of the machine-hours and 79% of the energy.** A planner that only handles early factories misses most of the game.

**Required research.** The only MAM research the milestones force is Mycelia, Fabric and Gas Mask, for the Hazmat Suit milestone. Everything else on the path unlocks through milestones. Other research is optional but useful: Power Shards, Somersloops, the Dimensional Depot and alternate recipes.

### Raw totals for the whole path

| Resource     | Total     |
| ------------ | --------- |
| Copper Ore   | 2,379,926 |
| Iron Ore     | 1,915,093 |
| Coal         | 1,282,055 |
| Crude Oil    | 988,475   |
| Water        | 445,424   |
| Bauxite      | 411,174   |
| Raw Quartz   | 305,517   |
| SAM          | 266,800   |
| Limestone    | 239,940   |
| Caterium Ore | 217,541   |
| Nitrogen Gas | 206,250   |
| Sulfur       | 46,000    |
| Mycelia      | 265       |

## What the player calculates

| Question                                | Calculation                                                                                    | First matters   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------- |
| How many machines?                      | `target per minute ÷ (60 ÷ cycle seconds × output per cycle × clock)`                          | HUB upgrade 3   |
| How much of each input?                 | The same ratio through every step back to ore                                                  | HUB upgrade 3   |
| Is my miner enough?                     | `rate × 0.5, 1 or 2 for purity × clock`                                                        | HUB upgrade 5   |
| Does it fit one belt?                   | Compare each flow with 60, 120, 270, 480, 780 or 1,200 a minute                                | Tier 1          |
| Do I have enough power?                 | Sum machine power. Biomass Burners follow demand, other fuel plants burn at full rate.         | HUB upgrade 6   |
| How long until a milestone or phase?    | `count ÷ rate`, for the slowest item                                                           | Tier 1          |
| How much fuel and water?                | `fuel = 60 × MW ÷ energy`, and 45 m³ of water a minute per coal generator                      | Tier 3          |
| Where does the by-product go?           | Balance every output. A full output stops the machine.                                         | Tier 5          |
| Does a loop feed itself?                | Subtract recycled water, plastic or rubber from outside supply                                 | Tiers 5 and 7   |
| Is an alternate recipe better?          | Compare raw use, machines and power for the whole chain                                        | Tier 3 on       |
| Should I overclock or use a Somersloop? | Power rises with `clock^1.32`. A full set of Somersloops doubles output for 4 times the power. | Once researched |
| What about swinging power?              | Plan for the peak, and use the average for energy                                              | Tier 8          |
| How do I handle nuclear waste?          | Waste per rod × rods per minute, stored or reprocessed                                         | Tier 8          |

## The most the default map can give

Every node at once, with Miner Mk.3, Oil Extractors and pressurized wells at 250% clock.

| Resource     | Per minute | Unit  |
| ------------ | ---------- | ----- |
| Iron Ore     | 92,100     | items |
| Limestone    | 69,300     | items |
| Coal         | 42,300     | items |
| Copper Ore   | 36,900     | items |
| Caterium Ore | 15,000     | items |
| Raw Quartz   | 13,500     | items |
| Crude Oil    | 12,600     | m³    |
| Bauxite      | 12,300     | items |
| Nitrogen Gas | 12,000     | m³    |
| Sulfur       | 10,800     | items |
| SAM          | 10,200     | items |
| Uranium      | 2,100      | items |

Water from Water Extractors is not limited by nodes. Randomized worlds have different totals.

## What the planner covers

| Stage                                                                        | Today                                                    | Missing                    |
| ---------------------------------------------------------------------------- | -------------------------------------------------------- | -------------------------- |
| Machines, inputs, raw use, belts, unlocks, alternates, clock and Somersloops | Yes                                                      |                            |
| Phase deliveries                                                             | Yes                                                      |                            |
| Milestone, research and construction costs as goals                          | Yes                                                      |                            |
| Power plants with their own fuel and water                                   | Yes, for fuels that leave no waste                       | Mining and pumping power   |
| Nuclear waste                                                                |                                                          | Waste as a required outlet |
| Map limits                                                                   | Yes, for the default world                               | Randomized world presets   |
| Game mode multipliers                                                        | Yes: Space Elevator cost, recipe part cost and power use |                            |
