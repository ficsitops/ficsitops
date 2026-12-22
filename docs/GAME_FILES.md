# Facts read from the installed game

Source: Satisfactory 1.2.5.3 (CL 588266, Unreal 5.6.1), read on 2026-12-21. Nothing here comes from the Wiki. Asset paths are relative to `FactoryGame/Content/FactoryGame/`.

**How it was read.** Packed assets were exported with CUE4Parse 1.2.2.202612 (Apache-2.0) and its OodleSharp decoder (MIT). Behavior in compiled code was read from `FactoryGameSteam-FactoryGame-Win64-Shipping.dll`, using the debug symbols that ship with the game. The tools and exported files stay in `.local/game-files` and are never committed.

**Check on the reader.** All 291 automated recipes match the documentation export on ingredients, products and duration. The tiers of all 573 schematics that have an asset under their own name also match, wherever the dataset gives a tier.

Properties equal to their class default are not stored in an asset. A missing value means "default", not zero.

## Confirmed mechanics

| Fact                                               | Value                                                                                                                                                                                                                                                               | Source                                                                                     |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Power Shard slots                                  | 3 by default                                                                                                                                                                                                                                                        | `AFGBuildableSubsystem` constructor                                                        |
| Somersloop slots                                   | 1 by default. Assembler, Foundry, Refinery and Converter 2. Manufacturer, Blender, Particle Accelerator and Quantum Encoder 4. Packager cannot be boosted.                                                                                                          | `-Shared/Blueprint/BP_BuildableSubsystem`, each `Build_*` asset                            |
| Machine power                                      | `base × clock^exponent × boost^2`                                                                                                                                                                                                                                   | `AFGBuildableFactory::GetProducingPowerConsumption`                                        |
| Clock precision                                    | Production and power use the exact clock. Only the preview functions (`Calc…ForPotential`) round to a whole percent, so a displayed figure can differ slightly.                                                                                                     | `AFGBuildableManufacturer::GetProductionCycleTime` and others                              |
| Variable power                                     | `constant + factor × curve(progress)`, at least 0.1 MW before clock and Somersloop scaling                                                                                                                                                                          | `UpdateVariablePowerConsumption`                                                           |
| Least running power                                | 0.1 MW after scaling, for every machine that uses power                                                                                                                                                                                                             | `GetProducingPowerConsumption`, `GetIdlePowerConsumption`                                  |
| Quantum Encoder curve                              | Ten equal steps: 0.5, 0.1, 0.4, 0.8, 0.6, 0.5, 0.9, 0.2, 1.0, 0.0. The mean is 0.5, so average power is `constant + factor / 2`.                                                                                                                                    | `QuantumEncoder_PowerConsumptionCurve`                                                     |
| Particle Accelerator curve                         | Linear from 0 to 1, mean 0.5                                                                                                                                                                                                                                        | `HadronColliderPowerConsumptionCurve`                                                      |
| Converter curve                                    | Smooth wave 0.5, 1, 0.5, 0, 0.5. Symmetric about 0.5, so the mean is 0.5.                                                                                                                                                                                           | `Converter_PowerConsumptionCurve`                                                          |
| Purity multipliers                                 | 0.5, 1, 2                                                                                                                                                                                                                                                           | `Config/DefaultGame.ini`, `mPurityMultiplier`                                              |
| Head lift                                          | Machines and extractors push a fluid 10 m up by themselves                                                                                                                                                                                                          | "Head Lift: 10 m" in their descriptions                                                    |
| Pipeline pumps                                     | Mk.1 lifts 20 m and draws 4 MW. Mk.2 lifts 50 m and draws 8 MW. A pump lifts from where it stands and does not add to the lift already there.                                                                                                                       | `mDesignPressure`, `mPowerConsumption` on `Build_PipelinePump` and `Build_PipelinePumpMk2` |
| Power Storage                                      | Holds 100 MWh and charges at up to 100 MW                                                                                                                                                                                                                           | `mPowerStoreCapacity`, `mPowerInputCapacity`                                               |
| Vehicle capacity                                   | Freight Car 32 slots or 2,400 m³. Drone 9 slots. Truck 48. Tractor 25. Fluid Truck 3,200 m³.                                                                                                                                                                        | `mDescription` of each `Desc_*` vehicle. The export has no inventory fields for them.      |
| Milestone and research costs outside the item list | 175 schematics cost FICSIT Coupons (`Desc_ResourceSinkCoupon_C`) and 5 cost a Hard Drive (`Desc_HardDrive_C`)                                                                                                                                                       | `mCost` of each schematic. Neither class is defined as an item in the export.              |
| Generator dispatch                                 | Coal, fuel and nuclear always burn at full rate. Biomass burns to match demand.                                                                                                                                                                                     | `mIsFullBlast`                                                                             |
| Geothermal                                         | A 60 s cycle. Impure 50–150 MW, normal 100–300, pure 200–600. The means are 100, 200 and 400.                                                                                                                                                                       | `Resource/Curves/*GeyserPowerOutputCurve`, factor 200                                      |
| Alien Power Augmenter                              | 500 MW plus 10%. With Alien Power Matrix, a further 20% for 1 item per 12 s (5 a minute). The circuit adds the percentages of all augmenters together and applies them to all production, including each augmenter's own 500 MW. The clock setting changes nothing. | `GetBoostPercentage`, `UFGPowerCircuitGroup::PreTickCircuitGroup`, `Desc_AlienPowerFuel`   |

## Rounding and cost multipliers

- **Belts, lifts and pipes** cost `max(1, round(length / segment))` times the recipe, with halves rounded up (`AFGBuildable::GetCostMultiplierForLength`). A lift segment is 2 m. A pipe segment is 4 m, twice its 2 m mesh length. A belt segment is 2 m. The Mk.2 to Mk.6 belts inherit it from Mk.1.
- **Space Elevator deliveries** are multiplied, rounded to the nearest whole item with halves up, and are at least 1 (`AFGGamePhaseManager::GetGamePhaseCosts`). Options: 0.25, 0.5, 0.75, 1, 2, 5, 10, 25, 50, 100.
- **Recipe parts** scale ingredients the same way, only for recipes tagged as a recipe part (`Recipe.Part` in `mGameplayTags`; 266 of 291 recipes, not packaging or unpackaging; Space Elevator parts carry it too). Products do not change (`UFGRecipe::GetIngredientsWithPartsCostMultiplier`). Options: 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2.
- **Power** multiplies base consumption. Options: 0.25, 0.5, 0.75, 1, 2, 5.
- **Milestones and research** ignore all three multipliers (`UFGSchematic::GetCost`).

## Resource nodes in the default world

Counts of `BP_ResourceNode` and related actors in `Map/GameLevel01`. A purity that is not stored was read as normal, since impure and pure are both stored explicitly. Randomized worlds differ.

| Resource                      | Impure | Normal | Pure |
| ----------------------------- | ------ | ------ | ---- |
| Iron                          | 39     | 42     | 46   |
| Copper                        | 13     | 29     | 13   |
| Limestone                     | 15     | 50     | 29   |
| Coal                          | 15     | 31     | 16   |
| Caterium                      | 0      | 9      | 8    |
| Raw Quartz                    | 3      | 7      | 7    |
| Sulfur                        | 6      | 5      | 5    |
| Bauxite                       | 5      | 6      | 6    |
| Uranium                       | 3      | 2      | 0    |
| SAM                           | 10     | 6      | 3    |
| Crude Oil nodes               | 10     | 12     | 8    |
| Oil well satellites (3 wells) | 8      | 6      | 4    |
| Nitrogen satellites (6 wells) | 2      | 7      | 36   |
| Water satellites (8 wells)    | 7      | 12     | 36   |
| Geysers                       | 9      | 13     | 9    |

There are also 118 crash sites (`BP_DropPod`). 67 need items to open, 23 need power, and 28 store no cost type.

## Progression

- **Start:** a new game purchases `Schematic_StartingRecipes`: Iron Ingot, Iron Plate, Iron Rod, the HUB, the Xeno-Zapper, the Craft Bench, and iron ore on the scanner.
- **Phases:** costs and last tiers come from `GamePhases/GP_Project_Assembly_Phase_*`. The code reads these assets. `Schematics/Progression/BP_GamePhaseManager` holds an older, different table that the headers mark deprecated. Do not use it.
- **HUB upgrades 1–6** come before Tier 1. Milestone tiers come from `mTechTier`. File names do not match tiers: `Schematic_3-2` is Tier 2.
- **MAM trees** open when one of their items is picked up. Each research step takes 3 s.
- **Hard drives** take 600 s, offer 2 alternates and allow 1 reroll (`UFGResearchSettings` constructor).
- **DNA track:** the AWESOME Sink counts Alien DNA Capsules apart from the main points, at 1,000 each (`DT_ExplorationSinkPoints`; the Docs export gives them no points). `DT_ExplorationSinkRewardLevels` has 1,000 levels. Level n needs (n + 1) × 1,000 points per Coupon and repeats 3 times.

| Phase | Delivery                                                                                                     | Tiers opened         |
| ----- | ------------------------------------------------------------------------------------------------------------ | -------------------- |
| 1     | 50 Smart Plating                                                                                             | 3–4                  |
| 2     | 1,000 Smart Plating, 1,000 Versatile Framework, 100 Automated Wiring                                         | 5–6                  |
| 3     | 2,500 Versatile Framework, 500 Modular Engine, 100 Adaptive Control Unit                                     | 7–8                  |
| 4     | 500 Assembly Director System, 500 Magnetic Field Generator, 250 Thermal Propulsion Rocket, 100 Nuclear Pasta | 9                    |
| 5     | 1,000 Nuclear Pasta, 1,000 Biochemical Sculptor, 256 AI Expansion Server, 200 Ballistic Warp Drive           | none, final delivery |

## Still open

- Whether the 28 crash sites without a stored cost type open for free.
- How the recipe-part multiplier rounds fluids. Patch 1.2.3.0 fixed fluid costs falling to 0 at 1.75×, so fluids are scaled too.
- Extraction rates under randomized nodes and purity settings.
