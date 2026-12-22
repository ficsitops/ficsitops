# Game data investigation

## Installed baseline

Steam app 526870 is installed at `C:\Program Files (x86)\Steam\steamapps\common\Satisfactory`. The loose shipping `.version` file reports game **1.2.5.3**, changelist **588266**, and Unreal Engine **5.6.1**. The Steam app manifest reports storefront build **27395895** separately. Record both build identifiers. The first investigation used 1.2.5.0 (CL 517554, build 26281294). Steam replaced it on 2026-12-20, so the 1.2.5.0 export is no longer available locally and the two builds were not compared directly. [Steam build history](https://steamdb.cx/app/526870/builds)

`CommunityResources/Docs` contains 55 localized JSON files. The installed directory has localized exports only. Prefer `en-US.json` for normalization and accept legacy `Docs.json` via a format adapter. The English file is 10,646,550 bytes with SHA-256 `9c651f6840a11743df0aaa2f47f1005487abe8f3a93fa299c5092882bb4a76e3`. English, German and Ido each contain 114 native groups and 2,868 unique short class names, with identical ID sets. English and German have UTF-16 BOMs. Ido is UTF-8. All 872 recipe records matched across those locales for ingredients, products, producers, duration and the two variable-power fields. All 55 locales normalize to the same `datasetId`. Record families outside the normalizer still need mechanical comparison.

Other shipped resources include `Headers.zip`, `FactoryGame.usmap`, and `CustomVersions.json`. The Docs export is the primary source for blueprint defaults. Shipped headers can help resolve property meanings when the export is ambiguous. Use game UI or controlled runtime measurements for behavior absent from defaults. Map placement and save-specific settings are separate inputs. [Modding asset lookup](https://docs.ficsit.app/contentlib/latest/Tutorials/FindAssetPath.html) · [Modding extraction documentation](https://docs.ficsit.app/satisfactory-modding/latest/Development/ExtractGameFiles.html)

## Observed structures

The export groups `Classes` under a `NativeClass` tag. Some references use blueprint-generated object paths, some use quoted asset paths, and some use short IDs or native script paths. Strings like `((ItemClass=…,Amount=…))` encode nested Unreal property values inside JSON. Schematics and generator fuel records also contain actual JSON lists. Keep a source location for each reference and check the expected target type. Preserve empty, missing, `None` and invalid-enum cases until field-specific interpretation. Never normalize identifiers from display labels.

| Area | Observed export evidence and extraction intent |
| --- | --- |
| Items and resources | Index `FGItemDescriptor`, `FGResourceDescriptor`, fuel, biomass, equipment, consumable, ammo and other descriptor families referenced by planner records. `mForm` drives transport units, `mEnergyValue` drives burn rates, and `mResourceSinkPoints` is a data point for sink eligibility. Distinguish building descriptors and special items from routable inventory. Resource descriptors alone do not express extractability. |
| Recipes | 872 `FGRecipe` records and 106 `FGCustomizationRecipe` records. Parse every entry in `mIngredients`, `mProduct` and `mProducedIn`, and keep exact `mManufactoringDuration` and both variable power fields. Resolve each station to an automated machine, manual station, Build Gun or quarantined class. [Modding recipes](https://docs.ficsit.app/contentlib/latest/Features/Recipes.html) |
| Buildings and construction | 547 `FGBuildingDescriptor` records. Index the descriptor/buildable relationship through explicit references where available and validate any fallback per build. A Build Gun recipe's product is a building descriptor. Preserve multiple construction recipes and lengths for linear buildables where applicable. Manufacturing groups include eight regular and three variable-power entries. Capture capability flags, speed, power, potential and production boost fields. |
| Extraction | Four `FGBuildableResourceExtractor` entries plus `FGBuildableWaterPump`, `FGBuildableFrackingActivator` and `FGBuildableFrackingExtractor`. Use `mAllowedResourceForms`, `mAllowedResources`, `mOnlyAllowCertainResources`, `mItemsPerCycle` and `mExtractCycleTime` when present. Validate missing/default values and the literal `(INVALID)` form observed on the well pressurizer. |
| Generation | Three `FGBuildableGeneratorFuel` entries and one each for nuclear, geothermal and power booster. `mFuel` exposes fuel, supplemental resource and by-product tuple data where present. Join equipment stats and nuclear fuel descriptors including `mSpentFuelClass` and `mAmountOfWaste`. Preserve generator variants and check duplicate sources of waste data for equality. |
| Progression | 574 `FGSchematic` entries, including 109 `EST_Alternate`, 120 `EST_MAM`, 42 milestones and 6 tutorial entries. Parse `mType`, `mTechTier`, cost, typed `mSchematicDependencies` and typed `mUnlocks`. One alternate schematic can grant several recipes, as in the Compacted Coal case. Track overclock and production boost capability unlocks, seasonal content and unsupported dependency types. |
| Logistics | Six belt and six lift classes, four pipe variants. DocsParser converts the Mk.6 belt's exported `mSpeed=2400` to 1,200 items/min. Mk.2 pipe exports `mFlowLimit=10`, which corresponds to 600 m³/min. Pipe physics and route capacity require a physical model. |

## Community implementation comparison

Reviewed files and licenses at the commits below. GitHub license detection was insufficient for two of the repositories. External snapshots were used for local comparison.

| Project and license evidence | Approach and implications |
| --- | --- |
| [AssetsExtractor](https://github.com/SatisfactoryTools/AssetsExtractor/tree/b2cacf7444e9ab12401a3f519affda357feae603) · [MIT](https://github.com/SatisfactoryTools/AssetsExtractor/blob/b2cacf7444e9ab12401a3f519affda357feae603/LICENSE.md) | Steam build polling and branch-aware installs, loose version-file lookup, Docs hashing and a DocsParser stage. Uses CUE4Parse for icons/world work, content-addressed icon output, atomic file handoff, semantic version assignment in the receiving API, scheduled locking and state in MariaDB. Mod adapters record class guesses and manual corrections. Borrow build discovery and diff concepts. |
| [DocsParser](https://github.com/SatisfactoryTools/DocsParser/tree/937a2c99534e193986ae7dbbbd193e8b956d18e8) · [MIT](https://github.com/SatisfactoryTools/DocsParser/blob/937a2c99534e193986ae7dbbbd193e8b956d18e8/LICENSE) | PHP 8.5+/Docker CLI with encoding detection, an Unreal property unpacker, typed class handlers and schema/export adapters. Divides fluid amounts by 1,000 and belt speed by two. Post-processing covers alternate inference, missing entries, simple-producer unlocks, fuel, compatibility, seasonal filtering and orphans. Snapshot and unpacker tests plus CI/publish workflows. Recipe power fields and manufacturer speed use integer getters, and manufacturer speed defaults to one when falsy. Audit these transformations and numeric semantics before adoption. Strongest candidate for a pinned comparator and a focused reusable unpacker. |
| [greeny/SatisfactoryTools](https://github.com/greeny/SatisfactoryTools/tree/fb43f813c03eb306b0e8d0047a8c53ae010044e0) · [MIT software with explicit asset exclusions](https://github.com/greeny/SatisfactoryTools/blob/fb43f813c03eb306b0e8d0047a8c53ae010044e0/LICENSE) | Deprecated TypeScript predecessor. Copies an installed Docs export into its local input, builds class-keyed items, recipes, schematics, generators, resources, miners and buildings with an update command and human-readable diff. Legacy parser divides fluid amounts by 1,000 and its planner contains manual resource defaults. Use for historical regression comparison. |
| [Kirk McDonald calculator](https://github.com/KirkMcDonald/satisfactory-calculator/tree/c5664fc8fba4ff7dcb3f29f84f74278f497e9bb6) · [Apache-2.0](https://github.com/KirkMcDonald/satisfactory-calculator/blob/c5664fc8fba4ff7dcb3f29f84f74278f497e9bb6/LICENSE) | Bundled slug-keyed 2024 dataset with per-cycle tuples, separate fluids and resource/transport tables, producer categories and slot counts. Uses rational arithmetic, simplex and explicit cycle analysis. The building type carries scalar power at the reviewed revision. Extraction steps and automatic refresh were absent from the reviewed tree. |
| [SatisfactoryLP](https://github.com/0xjc/SatisfactoryLP/tree/2a4e3e134308a7d1cb0f3ff6b6968a0acf82281d) · [MIT](https://github.com/0xjc/SatisfactoryLP/blob/2a4e3e134308a7d1cb0f3ff6b6968a0acf82281d/LICENSE) | Python/SciPy MILP with discrete clocks, resource caps, output amplification and waste. Reads a manually versioned 1.2.3.1 Docs snapshot and separate map snapshot. Applies extracted exponents, assumes midpoint variable draw for all variable machines and hardcodes a geothermal constant where the export reads zero. Its map snapshot came from Satisfactory-Calculator.com. Exclude those map inputs and treat inferred power as an independent hypothesis. |
| [Satisfactory Flow Calculator](https://github.com/ThomasJohnson-Botanyze/satisfactory-flow-calculator/tree/33832a86036a529b78492d016ef000dbed524c9e) · no license found at reviewed revision | Electron app with a local export transform and an older community-data transform. Normalizes fluids and reverses the scale for fuel energy, selects one automated producer, skips Build Gun recipes and approximates variable draw from machine-level estimated ranges in the local transform. Uses LP and regression scripts and a manual `npm run data` refresh. Review behavior only. |

### Spot-check results

Compared local per-cycle tuples after unit conversion with both Kirk's bundled dataset and SatisfactoryTools' 1.0 snapshot. All four sampled rows agreed on cycle time, normalized inputs and every output. The Flow Calculator's older community snapshot also agreed on the first three rows. These checks use independently implemented calculators with potentially shared upstream game data. [Game files](GAME_FILES.md) supply separate evidence for mechanics.

| Recipe | 100% clock check |
| --- | --- |
| Iron Plate | 30 ingots/min → 20 plates/min. |
| Alumina Solution | 120 bauxite and 180 m³ water/min → 120 m³ alumina solution and 50 silica/min. |
| Aluminum Scrap | 240 m³ alumina solution and 120 coal/min → 360 scrap and 120 m³ water/min. |
| Dark Matter Crystal | 30 diamonds and 150 m³ residue/min → 30 crystals/min. Local variable coefficients 500 and 1,000 give a 500–1,500 MW ramp. Machine-wide estimated bounds are too coarse for this fixture. |

Discrepancies to carry forward include `1.321929` consumer exponent in the installed export versus `1.321928` in the Wiki, `mPowerConsumption=0` on variable machines versus historical defaults noted by SatisfactoryLP, and Ido's different encoding despite matching record IDs. Store the observed exponent with the build. Treat recipe variable power separately from machine default draw. Extend locale checks to other mechanical fields before allowing a noncanonical export to produce the same dataset.

### DocsParser unpacker evaluation

Decision: use an independent strict grammar in [unreal_value.py](../tools/extract-game-data/unreal_value.py). Keep the pinned [DocsParser](https://github.com/SatisfactoryTools/DocsParser/tree/937a2c99534e193986ae7dbbbd193e8b956d18e8) as a comparator.

No PHP runtime was available, so the unpacker was evaluated through a line-by-line Python port of its tokenizer patterns and parser. The PHP code itself was not executed.

- **Coverage.** The port read every `mIngredients`, `mProduct`, `mProducedIn` and `mRelevantEvents` value in the English and Ido exports, and a synthetic legacy reference. It failed on 33 of 14,741 packed values, all material or audio maps with keys that contain spaces or brackets.
- **Silent errors.** Duplicate struct keys keep the last value, and quotes are stripped only from the first element of a list. Its item reader defaults a missing amount to 1.
- **Dependencies.** It needs PHP 8.5 and the Nette tokenizer. The rest of this toolchain is standard-library Python.

DocsParser's repository includes the output its own code produced from an earlier 1.2 export. No DocsParser code or data is included in this repository.

## Proposed extraction and regression architecture

1. **Discover.** Accept a local install root or explicit Docs path and explicit metadata for legacy input. Resolve the storefront manifest and read the loose version file. Keep local path and source hash in the run report. The investigation CLI already produces aggregate native-class counts and optional field coverage.
2. **Decode and index.** Decode BOM-aware JSON using the standard library. Index both native group and exact generated class. Evaluate the pinned MIT DocsParser unpacker on synthetic and local fixtures, starting with opaque nested Unreal values. Prefer isolated reuse with license notices if the grammar, numeric handling and deployment dependencies fit. Use an independently implemented minimal grammar if that evaluation fails. A full upstream transform can serve as a comparator while capability boundaries and upstream defaults are audited.
3. **Normalize.** Map typed class families in passes, resolve links, derive unit-aware coefficients and compile capability/progression rules. Apply small, version-ranged corrections with source, reason, expected original value and regression case. Unknown types, field shapes and unexpected original values produce structured diagnostics.
4. **Validate.** Run the runtime schema and reference validator, check excluded and orphaned records, compare canonical mechanics across locale samples, and run [mathematical fixtures](GAME_MECHANICS.md). Use an order-independent mechanics comparison of entities and a deterministic byte comparison of repeat runs. Reject unreviewed unit, recipe, generator, progression or topology drift. Stage and atomically replace the candidate only after verification. Preserve prior dataset IDs.
5. **Update.** Re-run against a new local install after a Steam update. Compare raw and canonical content, emit added/removed/changed entities and field paths, report moved aliases or unknown classes, and require a reviewed baseline update. CI runs on synthetic fixtures with no game installation. A private licensed game-installed machine may run full-bundle checks locally and share aggregate diagnostics. Build discovery and candidate validation can run unattended. Distribution has a separate approval gate.

## How the site gets its data

The public site ships the `dataset.json` and `names.json` the normalizer makes. They are kept outside this repository, and the deploy workflow reads them from a private one. Without them, the planner uses the synthetic sample. The game data and names belong to Coffee Stain Studios.

## Normalizer

```powershell
python tools/extract-game-data/normalize.py --install '<install>'
python tools/extract-game-data/dataset.py .local/game-data/dataset.json
```

The first command writes `dataset.json`, `names.json` and `report.json` to `.local/game-data`, which Git ignores. It reads the version, changelist and Steam build from the install and stops if Steam is still updating. For a loose or legacy export use `--docs`, `--game-version`, `--changelist` and `--locale` (such as `en-US`). The second command validates a bundle and exits non-zero on problems.

The bundle covers items, automated recipes, manufacturing buildings, extraction, generators, schematics, construction costs and transport capacity. The report lists every excluded record, every retained record that needs attention, and every assumption with its source. `tests/fixtures/synthetic` holds an invented export with its expected bundle, report and player progression states. Regenerate them with `python tools/extract-game-data/build_synthetic.py`.

## Export conventions

- **Fluids:** amounts are in litres and pipe flow in cubic metres a second. The normalizer converts both to m³ and m³ a minute.
- **Belts:** speed is exported as twice the item rate.
- **Fluid sink points:** fluids carry point values, but no fluid can reach the conveyor-fed sink, so the normalizer marks them `blocked`.
- **Length costs:** belts, lifts and pipes take their price per segment from `GetBaseCostMultiplier` on each hologram. A pipe segment spans two meshes.
- **Slot overrides:** when `mOverride*Slots` is `False`, the exported slot count is unused, and the default in `FGBuildableSubsystem` applies (`Headers.zip`, `FGBuildableSubsystem.h`). That class is not exported.
- **Wells:** a satellite and a generator draw no power. For a manufacturer or extractor, zero power means missing data. The export marks a satellite's clock as adjustable, but the pressurizer sets it.
- **Hidden gates:** the export does not list a milestone's tier or the MAM research tree as dependencies.

## Local verification commands

```powershell
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:FICSITOPS_DOCS = '<install>\CommunityResources\Docs\en-US.json'
python tools/extract-game-data/inspect_docs.py $env:FICSITOPS_DOCS --fields FGRecipe --fields FGSchematic
python -m unittest discover -s tools/extract-game-data -v
python -m unittest discover -s tests/fixtures -v
```

The last command checks build 588266. `test_installed_baseline.py` probes the export directly and is independent of the normalizer. `test_installed_normalized.py` checks the normalized result and fails after a game update until the new build is reviewed. Leaving the environment variable unset skips those checks.
