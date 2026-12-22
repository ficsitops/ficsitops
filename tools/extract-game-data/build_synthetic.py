import json
from pathlib import Path

from dataset import canonical_bytes
from normalize import normalize
from progression import completed_closure, schematic_states, unlock_states


TARGET = Path(__file__).resolve().parents[2] / "tests/fixtures/synthetic"
GAME = {"version": "0.0.0-synthetic", "changelist": 1, "storefrontBuild": None}
WORKBENCH = "/Game/Synth/BP_WorkBenchComponent.BP_WorkBenchComponent_C"
BUILD_GUN = "/Game/Synth/BP_BuildGun.BP_BuildGun_C"


def current(name):
    return f"\"/Script/Engine.BlueprintGeneratedClass'/Game/Synth/{name}.{name}_C'\""


def legacy(name):
    return f"BlueprintGeneratedClass'\"/Game/Synth/{name}.{name}_C\"'"


def amounts(ref, **values):
    rows = (f"(ItemClass={ref(k)})" if v is None else f"(ItemClass={ref(k)},Amount={v})" for k, v in values.items())
    return "(" + ",".join(rows) + ")" if values else ""


def machine(name):
    return f"/Game/Synth/{name}.{name}_C"


def group(native, classes, wrapped=True):
    path = f"/Script/FactoryGame.{native}"
    return {"NativeClass": f"/Script/CoreUObject.Class'{path}'" if wrapped else path, "Classes": classes}


def item(name, form="RF_SOLID", energy="0.000000", points="7"):
    entry = {"ClassName": f"{name}_C", "mForm": form, "mEnergyValue": energy, "mResourceSinkPoints": points}
    if points is None:
        del entry["mResourceSinkPoints"]
    return entry


def building(name, power, **extra):
    return {
        "ClassName": f"{name}_C",
        "mManufacturingSpeed": "1.000000",
        "mPowerConsumption": power,
        "mPowerConsumptionExponent": "1.250000",
        "mProductionBoostPowerConsumptionExponent": "2.000000",
        "mCanChangePotential": "True",
        "mCanChangeProductionBoost": "True",
        "mMinPotential": "0.010000",
        "mMaxPotential": "1.000000",
        "mPotentialShardSlots": "0",
        "mProductionShardSlotSize": "0",
        "mProductionShardBoostMultiplier": "1.000000",
        "mOverridePotentialShardSlots": "False",
        "mOverrideProductionShardSlotSize": "False",
        **extra,
    }


def extractor(name, power, forms, amount, seconds, resources=()):
    return building(
        name,
        power,
        mCanChangeProductionBoost="False",
        mAllowedResourceForms=forms,
        mAllowedResources="(" + ",".join(resources) + ")" if resources else "",
        mItemsPerCycle=amount,
        mExtractCycleTime=seconds,
    )


def generator(name, output, ratio="0.000000", fuels=()):
    fields = ("mFuelClass", "mSupplementalResourceClass", "mByproduct", "mByproductAmount")
    return building(
        name,
        "0.000000",
        mCanChangeProductionBoost="False",
        mPowerProduction=output,
        mSupplementalToPowerRatio=ratio,
        mFuel=[dict(zip(fields, fuel, strict=True)) for fuel in fuels],
    )


def power_buildings(ref):
    brine = [ref("Desc_SynthBrine")]
    waste = ("Desc_SynthRod_C", "Desc_SynthBrine_C", "Desc_SynthSlag_C", "4")
    booster = building("Build_SynthBooster", "0.000000", mCanChangeProductionBoost="False")
    booster |= {
        "mBasePowerProduction": "50.000000",
        "mBaseBoostPercentage": "0.100000",
        "mDefaultFuelClasses": "(" + ref("Desc_SynthBoostFuel") + ")",
    }
    return [
        ("FGBuildableResourceExtractor", [extractor("Build_SynthMiner", "6.000000", "(RF_SOLID)", "2", "3.000000")]),
        (
            "FGBuildableWaterPump",
            [extractor("Build_SynthPump", "9.000000", "(RF_LIQUID)", "1500", "1.000000", brine)],
        ),
        (
            "FGBuildableFrackingActivator",
            [building("Build_SynthPressurizer", "70.000000", mCanChangeProductionBoost="False")],
        ),
        (
            "FGBuildableFrackingExtractor",
            [extractor("Build_SynthSatellite", "0.000000", "(RF_LIQUID,RF_GAS)", "500", "1.000000", brine)],
        ),
        (
            "FGBuildableGeneratorFuel",
            [generator("Build_SynthBurner", "40.000000", fuels=[("Desc_SynthMash_C", "", "", "")])],
        ),
        ("FGBuildableGeneratorNuclear", [generator("Build_SynthReactor", "120.000000", "5.000000", [waste])]),
        (
            "FGBuildableGeneratorGeoThermal",
            [
                building(
                    "Build_SynthVent",
                    "0.000000",
                    mCanChangePotential="False",
                    mCanChangeProductionBoost="False",
                    mVariablePowerProductionConstant="0.000000",
                    mVariablePowerProductionFactor="80.000000",
                )
            ],
        ),
        ("FGBuildablePowerBooster", [booster]),
        (
            "FGBuildableConveyorBelt",
            [{"ClassName": "Build_SynthBelt_C", "mSpeed": "70.000000", "mMeshLength": "300.000000"}],
        ),
        (
            "FGBuildableConveyorLift",
            [{"ClassName": "Build_SynthLift_C", "mSpeed": "70.000000", "mMeshHeight": "150.000000"}],
        ),
        (
            "FGBuildablePipeline",
            [{"ClassName": "Build_SynthPipe_C", "mFlowLimit": "1.500000", "mMeshLength": "300.000000"}],
        ),
        (
            "FGItemDescriptorNuclearFuel",
            [{**item("Desc_SynthRod", energy="800.000000"), "mAmountOfWaste": "4"}],
        ),
        (
            "FGItemDescriptorPowerBoosterFuel",
            [{**item("Desc_SynthBoostFuel"), "mBoostPercentage": "0.300000", "mBoostDuration": "15.000000"}],
        ),
    ]


def recipe(name, inputs, outputs, seconds, stations, ref=current, constant="0.000000", span="1.000000", **extra):
    quote = '"{}"' if ref is current else "{}"
    return {
        "ClassName": f"Recipe_{name}_C",
        "mDisplayName": f"Synthetic {name}",
        "mIngredients": amounts(ref, **inputs),
        "mProduct": amounts(ref, **outputs),
        "mManufactoringDuration": seconds,
        "mProducedIn": "(" + ",".join(quote.format(s) for s in stations) + ")" if stations else "",
        "mRelevantEvents": "",
        "mVariablePowerConsumptionConstant": constant,
        "mVariablePowerConsumptionFactor": span,
        **extra,
    }


def schematic(ref, name, kind, tier="0", needs=(), match="True", cost=None, recipes=(), schematics=(), **extra):
    def references(names):
        return "(" + ",".join(ref(n) for n in names) + ")"

    unlocks = []
    if recipes:
        unlocks.append({"Class": "BP_UnlockRecipe_C", "mRecipes": references(f"Recipe_{r}" for r in recipes)})
    if schematics:
        granted = references(f"Schematic_{s}" for s in schematics)
        unlocks.append({"Class": "BP_UnlockSchematic_C", "mSchematics": granted})
    dependency = {
        "Class": "BP_SchematicPurchasedDependency_C",
        "mSchematics": references(f"Schematic_{n}" for n in needs),
        "mRequireAllSchematicsToBePurchased": match,
    }
    return {
        "ClassName": f"Schematic_{name}_C",
        "mType": f"EST_{kind}",
        "mTechTier": tier,
        "mCost": amounts(ref, **(cost or {})),
        "mUnlocks": unlocks + extra.pop("unlocks", []),
        "mSchematicDependencies": [dependency] if needs else [],
        "mDependenciesBlocksSchematicAccess": "False",
        "mRelevantEvents": "",
        **extra,
    }


def schematics(ref):
    plates = {"Desc_SynthPlate": 25}

    def make(name, kind, **values):
        return schematic(ref, name, kind, **values)

    return [
        make("StartingRecipes", "Custom", recipes=["SynthPlate"]),
        make(
            "SynthMilestone",
            "Milestone",
            tier="1",
            cost=plates,
            recipes=["SynthMash", "SynthMixer"],
            schematics=["SynthBonus", "SynthCosmetic"],
        ),
        make(
            "SynthCosmetic",
            "Custom",
            needs=["SynthMilestone", "SynthResearch"],
            mDependenciesBlocksSchematicAccess="True",
        ),
        make("SynthBonus", "Custom", recipes=["SynthReclaim"]),
        make("SynthResearch", "MAM", cost=plates, recipes=["SynthVapor"]),
        make("SynthOverclock", "MAM", cost=plates, unlocks=[{"Class": "BP_UnlockBuildOverclock_C"}]),
        make("SynthAltTwin", "Alternate", needs=["SynthMilestone"], recipes=["SynthAltCast", "SynthAltRoll"]),
        make("SynthAltSolo", "Alternate", needs=["SynthMilestone"], recipes=["SynthAltPress"]),
        make("SynthAltBoth", "Alternate", needs=["SynthMilestone", "SynthResearch"], recipes=["SynthAltVapor"]),
        make(
            "SynthAltEither",
            "Alternate",
            needs=["SynthMilestone", "SynthResearch"],
            match="False",
            recipes=["SynthAltSlag"],
            schematics=["SynthAltFollow"],
        ),
        make("SynthAltFollow", "Custom", recipes=["SynthAltFollow"]),
        make("SynthLostCost", "MAM", cost={**plates, "Desc_SynthAbsent": 1}, recipes=["SynthSource"]),
        make("SynthShop", "ResourceSink", cost={"Desc_SynthAbsent": None}),
        make("SynthNovel", "Unheard", recipes=["SynthStalePower"]),
    ]


def groups(ref=current, wrapped=True):
    press, mixer = machine("Build_SynthPress"), machine("Build_SynthMixer")
    collider = machine("Build_SynthCollider")

    def make(name, inputs, outputs, seconds, stations, **extra):
        return recipe(name, inputs, outputs, seconds, stations, ref=ref, **extra)

    data = [
        ("FGResourceDescriptor", [item("Desc_SynthOre"), item("Desc_SynthBrine", "RF_LIQUID", points="3")]),
        (
            "FGItemDescriptor",
            [
                item("Desc_SynthPlate"),
                item("Desc_SynthSlag", points="0"),
                item("Desc_SynthToken", points=None),
                item("Desc_SynthMash", "RF_LIQUID", "0.500000"),
                item("Desc_SynthVapor", "RF_GAS", "2.000000"),
                item("Desc_SynthBroken", "RF_INVALID"),
            ],
        ),
        ("FGMysteryDescriptor", [item("Desc_SynthMystery")]),
        (
            "FGBuildingDescriptor",
            [item(f"Desc_Synth{n}", "RF_INVALID") for n in ("Press", "Mixer", "Miner", "Belt", "Lift", "Pipe")],
        ),
        (
            "FGPowerShardDescriptor",
            [{**item("Desc_SynthShard"), "mPowerShardType": "PST_Overclock", "mExtraPotential": "0.500000"}],
        ),
        (
            "FGBuildableManufacturer",
            [
                building("Build_SynthPress", "5.000000"),
                building(
                    "Build_SynthMixer",
                    "20.000000",
                    mOverrideProductionShardSlotSize="True",
                    mProductionShardSlotSize="2",
                    mProductionShardBoostMultiplier="0.500000",
                ),
                building("Build_SynthPacker", "8.000000", mCanChangeProductionBoost="False"),
            ],
        ),
        ("FGBuildableManufacturerVariablePower", [building("Build_SynthCollider", "0.000000")]),
        (
            "FGRecipe",
            [
                make("SynthPlate", {"Desc_SynthOre": 3}, {"Desc_SynthPlate": 2}, "6.000000", [press, WORKBENCH]),
                make(
                    "SynthMash",
                    {"Desc_SynthOre": 4, "Desc_SynthBrine": 6000},
                    {"Desc_SynthMash": 5000, "Desc_SynthSlag": 1},
                    "4.000000",
                    [mixer],
                ),
                make(
                    "SynthReclaim",
                    {"Desc_SynthMash": 2500},
                    {"Desc_SynthPlate": 3, "Desc_SynthBrine": 1500},
                    "2.000000",
                    [mixer],
                ),
                make(
                    "SynthVapor",
                    {"Desc_SynthPlate": 1},
                    {"Desc_SynthVapor": 1500},
                    "2.500000",
                    [collider],
                    constant="100.000000",
                    span="300.000000",
                ),
                make("SynthSource", {}, {"Desc_SynthVapor": 500}, "1.000000", [collider]),
                make(
                    "SynthSeasonal",
                    {"Desc_SynthOre": 1},
                    {"Desc_SynthToken": 1},
                    "12.000000",
                    [press],
                    mRelevantEvents="(EV_Christmas)",
                ),
                make(
                    "SynthStalePower",
                    {"Desc_SynthOre": 1},
                    {"Desc_SynthSlag": 1},
                    "3.000000",
                    [press],
                    constant="50.000000",
                ),
                make(
                    "SynthUnknownStation",
                    {"Desc_SynthOre": 1},
                    {"Desc_SynthPlate": 1},
                    "3.000000",
                    [machine("Build_SynthUnreleased")],
                ),
                make("SynthMissingItem", {"Desc_SynthAbsent": 1}, {"Desc_SynthPlate": 1}, "3.000000", [press]),
                make("SynthNoDuration", {"Desc_SynthOre": 1}, {"Desc_SynthPlate": 1}, "0.000000", [press]),
                *(
                    make(name, {"Desc_SynthOre": 2}, {output: amount}, "4.000000", [press])
                    for name, output, amount in (
                        ("SynthAltCast", "Desc_SynthPlate", 3),
                        ("SynthAltRoll", "Desc_SynthPlate", 4),
                        ("SynthAltPress", "Desc_SynthPlate", 5),
                        ("SynthAltVapor", "Desc_SynthVapor", 1000),
                        ("SynthAltSlag", "Desc_SynthSlag", 2),
                        ("SynthAltFollow", "Desc_SynthSlag", 3),
                    )
                ),
                make("SynthMixer", {"Desc_SynthPlate": 9}, {"Desc_SynthMixer": 1}, "1.000000", [BUILD_GUN]),
                make("SynthPress", {"Desc_SynthPlate": 9}, {"Desc_SynthPress": 1}, "1.000000", [BUILD_GUN]),
                make(
                    "SynthPressSpare",
                    {"Desc_SynthPlate": 4, "Desc_SynthMash": 2500},
                    {"Desc_SynthPress": 2},
                    "1.000000",
                    [BUILD_GUN],
                ),
                make("SynthMiner", {"Desc_SynthAbsent": 1}, {"Desc_SynthMiner": 1}, "1.000000", [BUILD_GUN]),
                make("SynthBelt", {"Desc_SynthPlate": 1}, {"Desc_SynthBelt": 1}, "1.000000", [BUILD_GUN]),
                make("SynthBeltSpare", {"Desc_SynthSlag": 5}, {"Desc_SynthBelt": 1}, "1.000000", [BUILD_GUN]),
                make("SynthLift", {"Desc_SynthPlate": 2}, {"Desc_SynthLift": 1}, "1.000000", [BUILD_GUN]),
                make("SynthPipe", {"Desc_SynthPlate": 3}, {"Desc_SynthPipe": 1}, "1.000000", [BUILD_GUN]),
                make("SynthRetired", {"Desc_SynthPlate": 9}, {"Desc_SynthPress": 1}, "1.000000", []),
            ],
        ),
    ]
    data[-1:-1] = [("FGSchematic", schematics(ref)), *power_buildings(ref)]
    return [group(native, classes, wrapped) for native, classes in data]


PLAYERS = {
    "new game": [],
    "milestone done, no alternate selected": ["SynthMilestone"],
    "milestone done, twin alternate selected": ["SynthMilestone", "SynthAltTwin"],
    "milestone and research done": ["SynthMilestone", "SynthResearch"],
    "research done, chained alternate selected": ["SynthResearch", "SynthAltEither"],
}


def progression(dataset):
    cases = []
    for name, selected in PLAYERS.items():
        done = [f"Schematic_{key}_C" for key in ("StartingRecipes", *selected)]
        cases.append(
            {
                "name": name,
                "completed": done,
                "completedWithGrants": sorted(completed_closure(dataset, done)),
                "schematics": schematic_states(dataset, done),
                "recipes": unlock_states(dataset, done),
                "buildings": unlock_states(dataset, done, "buildings"),
            }
        )
    return cases


def render():
    export = groups()
    dataset, report = normalize(export, GAME)
    pretty = {
        name: json.dumps(value, indent=2, sort_keys=name != "docs.json") + "\n"
        for name, value in (("docs.json", export), ("report.json", report), ("progression.json", progression(dataset)))
    }
    return {
        "docs.json": pretty["docs.json"].encode("utf-8"),
        "report.json": pretty["report.json"].encode("utf-8"),
        "progression.json": pretty["progression.json"].encode("utf-8"),
        "dataset.json": canonical_bytes(dataset) + b"\n",
    }


if __name__ == "__main__":
    TARGET.mkdir(parents=True, exist_ok=True)
    for file_name, content in render().items():
        (TARGET / file_name).write_bytes(content)
