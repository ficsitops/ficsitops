# Player guide

How Satisfactory 1.2.5.3 plays, why each part matters, and what that means for the planner. Rules come from [game mechanics](GAME_MECHANICS.md) and [game files](GAME_FILES.md). Comparisons were computed on 2026-12-21 with our solver at default settings. They are our results, not community advice.

## The core loop

Mine ore, turn it into parts, spend the parts on unlocks, and use the unlocks to build bigger factories. Milestones unlock machines and recipes. Space Elevator phases open the next tiers. Each phase needs far more than the last: phases 4 and 5 are 68% of all machine time. See [progression](PROGRESSION.md).

## Early game: tiers 0 to 2

- **Goal:** iron plates, rods, wire, cable, concrete and screws without hand crafting.
- **Limits:** power and hand feeding. Biomass Burners only burn what demand needs, but someone must collect the fuel.
- **Player calculates:** machines per part, and whether one miner feeds them.
- **Planner:** small targets and whole machines. Clocks cannot be changed until the Overclock Production research in the MAM, so machines run at 100% and stand idle when they have too little to do.

## Steel and coal: tiers 3 and 4

- **Goal:** steel, modular frames and automatic power.
- **Limits:** coal is shared between steel and power. Coal power also needs water: one Water Extractor's 120 m³ supplies 2.67 generators, so 3 extractors run 8.
- **Useful alternates in phase 2:** Solid Steel Ingot cuts raw use by 22%. Pure Iron Ingot cuts it by 14% but uses 22% more power.
- **Planner:** power plants as part of the plan.

## Oil: tiers 5 and 6

- **Goal:** plastic, rubber, computers and heavy modular frames.
- **Limits:** oil recipes make by-products. If heavy oil residue or fuel has nowhere to go, the refinery stops.
- **Useful alternates in phase 3:** Coke Steel Ingot cuts raw use by 19%. Recycled Plastic and Recycled Rubber feed each other and cut it by 7–8%.
- **Planner:** show every by-product with an outlet: use it, burn it, package it or sink it.

## Aluminum, nitrogen and nuclear: tiers 7 and 8

- **Goal:** aluminum, cooling, fused frames, nuclear power and particle acceleration.
- **Limits:** aluminum returns water that must be reused. Before Tier 9, nitrogen comes only from resource wells. The Particle Accelerator's power swings.
- **Phase 4 is oil-bound.** Crude oil takes the largest share of its map supply, about twice copper's.
- **Useful alternates in phase 4:** Crystal Computer, Recycled Plastic and Silicon Circuit Board each cut raw use by 14–15%.
- **Planner:** recycling loops, peak power, wells and nuclear waste.

## Quantum: tier 9

- **Goal:** SAM conversion, quantum parts and the last delivery.
- **Phase 5 is copper-bound,** because Nuclear Pasta uses so much copper. Pure Copper Ingot cuts raw use by 18% for 19% more power.
- **Power is the other limit.** On standard recipes, a 10-hour delivery needs about 9,300 MW on average before mining and transport.
- **Planner:** plans with hundreds of machines, and a choice between saving raw materials, power or machines.

## Which resources matter

Share of the whole map's supply used if a phase is made in one hour with standard recipes. Divide by the hours you plan to take.

| Phase | Most used                                                     |
| ----- | ------------------------------------------------------------- |
| 2     | Iron 1.1%, coal 1.0%                                          |
| 3     | Coal 3.2%, oil 3.2%, iron 3.1%                                |
| 4     | Oil 41.5%, copper 20.8%, iron 9.1%, coal 9.0%                 |
| 5     | Copper 73.4%, oil 44.7%, bauxite 28.7%, coal 25.3%, SAM 23.6% |

- **Iron and limestone** are plentiful. Distance matters more than supply.
- **Coal** is wanted by steel, power and diamonds.
- **Oil and copper** are the late limits, so alternates that save them are worth the most.
- **Uranium** is the scarcest ore, but nuclear power uses little of it.

## Alternate recipes

Hard drives from crash sites offer 2 alternates each, with 1 reroll. The map has 118 crash sites. There are 107 alternate recipes, plus 2 inventory upgrades, and 4 fuel research steps each take a Hard Drive. After Tier 8 the AWESOME Shop sells more for 100 coupons each.

Using every alternate cuts raw use by 59–72% and machines by 43–56% in phases 2 to 5. Power changes by −6% to +13%. No recipe is best at everything: "Pure" recipes save ore but cost power and need water.

**Planner:** compare plans with and without an alternate, and rank which one to pick for the player's current goal.

## Power

Net power leaves out what it takes to refine the fuel, but not mining or pumping. All alternates are allowed.

| Fuel             | Net of plant output | Main raw use per net 1,000 MW, a minute                                                |
| ---------------- | ------------------- | -------------------------------------------------------------------------------------- |
| Coal             | 100%                | 200 coal                                                                               |
| Compacted Coal   | 95%                 | 101 coal, 101 sulfur                                                                   |
| Petroleum Coke   | 80%                 | 103 m³ oil                                                                             |
| Fuel             | 90%                 | 33 m³ oil                                                                              |
| Turbofuel        | 91%                 | 25 m³ oil, 17 sulfur                                                                   |
| Rocket Fuel      | 95%                 | 7 m³ oil, 7 m³ nitrogen, 4 sulfur                                                      |
| Ionized Fuel     | 62%                 | 61 coal, 19 quartz, 10 m³ oil                                                          |
| Uranium Fuel Rod | 96%                 | 8 uranium on standard recipes, about 3 with Infused Uranium Cell and Uranium Fuel Unit |

- **Rocket Fuel** gives the most power per unit of oil. **Ionized Fuel** loses over a third of its output to making the fuel.
- **Nuclear** needs the least material but leaves waste that cannot be sunk or trashed. Uranium rods leave 10 waste a minute per plant, plutonium rods 1, and Ficsonium rods none. The waste must be stored or turned into the next fuel. The planner's power notice has a button for each kind of waste. It opens a new plan that takes the waste as a supply and makes as much of the next fuel as it allows: Plutonium Fuel Rods from Uranium Waste, Ficsonium Fuel Rods from Plutonium Waste. A fuel counts only if it cannot be made without the waste.
- **Mixing.** The planner can build a set number of some generators, such as four nuclear plants, with another covering the rest. Generators on one grid share the load: each runs at the same share of what it can make, so generators that burn only for the power used burn the same share of their fuel.
- **Mining power.** A self-powered plan counts the miners and extractors its raw resources need, at the miner tier, node purity and clock you set: the best miner unlocked on normal nodes at 100% unless you change them. Nitrogen Gas comes only from wells, whose satellites draw nothing: the plan counts one 150 MW Resource Well Pressurizer for each 800 m³ a minute, the default world's average well.
- **Overclocking generators.** Output, fuel and water all follow the clock, so a generator at 250% does the work of 2.5 for the same fuel, with 3 Power Shards. The planner lets each generator type in the mix have its own clock, and counts the shards in the plan's total.
- A grid that runs short trips its fuse and stops everything on it, so plan for the peak. Each Power Storage holds 100 MWh and charges at up to 100 MW, so a full charge takes at least an hour. Biomass Burners cannot charge it, because they only make what the grid uses. When a plan has Particle Accelerators, Converters or Quantum Encoders, whose draw swings through each cycle, the planner says how many fewer generators would do for the average with Power Storage covering the swings. It counts enough storage to take in the swing at 100 MW each. Their cycles last seconds, so the energy is small.

## Overclocking and Power Shards

| Clock | Power | Energy per item |
| ----- | ----- | --------------- |
| 25%   | 0.16× | 0.64×           |
| 50%   | 0.40× | 0.80×           |
| 100%  | 1×    | 1×              |
| 150%  | 1.71× | 1.14×           |
| 200%  | 2.50× | 1.25×           |
| 250%  | 3.36× | 1.34×           |

- **Best use:** miners and extractors, because nodes are limited and machines are not. Overclocking elsewhere saves space, not material.
- **Generators** gain output in step with fuel, so overclocking them only saves buildings.
- **Supply:** the map has 596 blue, 389 yellow and 257 purple slugs, worth 1, 2 and 5 shards: 2,659 in all. Research takes one slug of each colour, and then 211 shards (overclocking, Synthetic Power Shards, Ionized Fuel and Alien Power Matrix), leaving about 2,440. At 3 a building, that is about 810 buildings at 250%. Tier 9 can make more.

## Somersloops

The map has 106. Research takes 3, and each Alien Power Augmenter takes 10, so at most 103 fill slots. Full slots double a machine's output for the same input at 4 times the power. They cannot be made, so where they go matters.

- **Best use:** machines whose inputs cost the most, because everything before them is halved too. In phase 5 the best per slot are AI Expansion Server, Ballistic Warp Drive, Neural-Quantum Processor, Assembly Director System and Singularity Cell.
- **Poor use:** smelting and other early steps.
- Slots differ: 1 on Constructors and Smelters; 2 on Assemblers, Foundries, Refineries and Converters; 4 on Manufacturers, Blenders, Particle Accelerators and Quantum Encoders. Packagers, miners and extractors take none.
- **Underslooping:** full slots at 50% clock give the same output from half the input, for 1.6 times the power. The planner's speed table shows it for every recipe with slots, beside more machines, overclocking and full Somersloops.
- The Alien Power Augmenter also uses them, trading parts for power.

**Planner:** suggest where a player's Somersloops save the most. Under Advice, a player enters how many Power Shards and Somersloops they have. The totals then read "N of M" and turn red when the plan needs more. Each suggestion says how many more than you have it needs. Share links leave these counts out, because they belong to one player's save.

## Mercer Spheres and the Dimensional Depot

The map has 298 Mercer Spheres. They unlock and build Dimensional Depot uploaders, which put parts in the player's inventory anywhere. This helps building, not production rates.

## Moving things

- **Belts:** a flow above one belt's rating needs a second belt or a split. Early belts limit fast miners. In a manifold, a splitter sends at most half of what reaches it into the side belt to a machine, so a side belt of the main belt's tier never limits the row.
- **Pipes:** 300 or 600 m³ a minute. Extractors and fluid machines push about 10 m up by themselves. Higher needs pumps: a Mk.1 lifts about 22 m and a Mk.2 about 55 m from where it stands. A pump does not add to the lift already there, and it does not raise the flow. Gases need no pumps. In the Belts view, each row with a pipe has "Pumps for a climb": enter how high the fluid has to rise, and it counts the Mk.1 or Mk.2 pumps and their power, at the rated 20 and 50 m (`mDesignPressure`), so the count is on the safe side.
- **Trains, trucks and drones** move items far. Their real rate depends on the route, so the planner asks for the round trip. Select a raw resource, supply or target, open "Bring it by train, drone or truck" and enter the round trip that the Drone Port or station shows. It counts the vehicles from what each carries a trip, according to the game's own descriptions: a Freight Car holds 32 slots or 2,400 m³, a Drone 9 slots, a Truck 48, a Tractor 25 and a Fluid Truck 3,200 m³. Drones take fluids only when packaged.

## Spare parts and the AWESOME Sink

The sink turns solid parts into points for coupons. It takes no fluids. Its main planning value is keeping a line running when a by-product has no other use. Alien DNA Capsules go on a separate DNA track at 1,000 points each. That track pays its first three Coupons at 1,000 points each, the next three at 2,000, and so on. The spare-parts panel counts the Coupons for the first hour.

## What this means for the planner

Ordered by how much a player gains.

1. **Goals from the game:** milestones, phases, research and building lists as counts and a time.
2. **Power in the plan,** with fuel, water, peak demand and nuclear waste.
3. **Alternate advice:** which alternate helps this goal most.
4. **Somersloop and shard advice** with a limited number in stock.
5. **Map limits** and which resource runs out first.
6. **Choose what to save:** raw materials, power or machines.
