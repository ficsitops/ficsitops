import argparse
from collections import Counter
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import re
import sys

from dataset import SCHEMA_VERSION, canonical_bytes, compute_id, validate
from inspect_docs import native_name, read_groups
from unreal_value import UnrealValueError, class_id, parse


MECHANICS_REVISION = "8"
COVERAGE = [
    "buildings.manufacturers",
    "construction",
    "extraction",
    "generators",
    "items",
    "recipes.automated",
    "schematics",
    "transport",
]
STEAM_APP = "526870"

ITEM_GROUPS = {
    "FGAmmoTypeInstantHit",
    "FGAmmoTypeProjectile",
    "FGAmmoTypeSpreadshot",
    "FGConsumableDescriptor",
    "FGEquipmentDescriptor",
    "FGItemDescriptor",
    "FGItemDescriptorBiomass",
    "FGItemDescriptorNuclearFuel",
    "FGItemDescriptorPowerBoosterFuel",
    "FGPowerShardDescriptor",
    "FGResourceDescriptor",
}
NON_ITEM_GROUPS = {"FGBuildingDescriptor", "FGVehicleDescriptor"}
FIXED_POWER_GROUP = "FGBuildableManufacturer"
VARIABLE_POWER_GROUP = "FGBuildableManufacturerVariablePower"
WELL_CONTROLLER_GROUP = "FGBuildableFrackingActivator"
PLACEMENTS = {
    "FGBuildableResourceExtractor": "node",
    "FGBuildableWaterPump": "waterBody",
    "FGBuildableFrackingExtractor": "wellSatellite",
}
FUEL_GENERATOR_GROUPS = {"FGBuildableGeneratorFuel", "FGBuildableGeneratorNuclear"}
GEOTHERMAL_GROUP = "FGBuildableGeneratorGeoThermal"
AUGMENTER_GROUP = "FGBuildablePowerBooster"
GENERATOR_GROUPS = FUEL_GENERATOR_GROUPS | {GEOTHERMAL_GROUP, AUGMENTER_GROUP}
TRANSPORT_GROUPS = {
    "FGBuildableConveyorBelt": "belt",
    "FGBuildableConveyorLift": "lift",
    "FGBuildablePipeline": "pipe",
}
SEGMENT_LENGTHS = {
    "belt": ("mMeshLength", 1),
    "lift": ("mMeshHeight", 1),
    "pipe": ("mMeshLength", 2),
}
BUILDING_ROLES = {
    **{group: "logistics" for group in TRANSPORT_GROUPS},
    FIXED_POWER_GROUP: "manufacturer",
    VARIABLE_POWER_GROUP: "manufacturer",
    WELL_CONTROLLER_GROUP: "wellController",
    **{group: "extractor" for group in PLACEMENTS},
    **{group: "generator" for group in GENERATOR_GROUPS},
}
SATELLITE_GROUP = "FGBuildableFrackingExtractor"
FORMS = {"RF_SOLID": "solid", "RF_LIQUID": "liquid", "RF_GAS": "gas"}
FLUID_SCALE = 1000
STACK_SIZES = {"SS_ONE": 1, "SS_SMALL": 50, "SS_MEDIUM": 100, "SS_BIG": 200, "SS_HUGE": 500, "SS_FLUID": 50}

MANUAL_STATIONS = {
    "BP_WorkBenchComponent_C": "hand",
    "BP_WorkshopComponent_C": "equipmentWorkshop",
    "BP_BuildGun_C": "buildGun",
    "FGBuildGun": "buildGun",
}
EVENTS = {"EV_Christmas"}
SCHEMATIC_KINDS = {
    "EST_Alternate": "hardDriveAlternate",
    "EST_Custom": "other",
    "EST_Customization": "other",
    "EST_HardDrive": "other",
    "EST_MAM": "mam",
    "EST_Milestone": "milestone",
    "EST_ResourceSink": "shop",
    "EST_Tutorial": "tutorial",
}
IMPLICIT_GATES = {"milestone": "schematic.tierGate", "mam": "schematic.researchTree"}
CAPABILITIES = {
    "BP_UnlockBuildOverclock_C": "overclock",
    "BP_UnlockBuildProductionBoost_C": "amplification",
}
RECIPE_UNLOCKS = {"BP_UnlockBlueprints_C", "BP_UnlockRecipe_C"}
SCHEMATIC_UNLOCK = "BP_UnlockSchematic_C"
OTHER_UNLOCKS = {
    "BP_UnlockArmEquipmentSlot_C",
    "BP_UnlockBuildEfficiency_C",
    "BP_UnlockCentralStorageItemLimit_C",
    "BP_UnlockCentralStorageUploadSlots_C",
    "BP_UnlockCentralStorageUploadSpeed_C",
    "BP_UnlockCheckmark_C",
    "BP_UnlockCircuitDaisyChaining_C",
    "BP_UnlockCustomizer_C",
    "BP_UnlockEmote_C",
    "BP_UnlockGiveItem_C",
    "BP_UnlockInfoOnly_C",
    "BP_UnlockInventorySlot_C",
    "BP_UnlockItemDescriptor_C",
    "BP_UnlockMap_C",
    "BP_UnlockScannableObject_C",
    "BP_UnlockScannableResource_C",
    "FGUnlockCustomization",
    "FGUnlockTape",
}
RECIPE_FIELDS = {
    "ClassName",
    "FullName",
    "mDisplayName",
    "mGameplayTags",
    "mIngredients",
    "mManualManufacturingMultiplier",
    "mManufacturingMenuPriority",
    "mManufactoringDuration",
    "mProducedIn",
    "mProduct",
    "mRelevantEvents",
    "mVariablePowerConsumptionConstant",
    "mVariablePowerConsumptionFactor",
}

STARTING_SCHEMATIC = "Schematic_StartingRecipes_C"
STARTING_SOURCE = "Headers.zip FGGameState.h: the game gives starting recipes when the first player joins"
DEFAULT_POTENTIAL_SLOTS = 3
DEFAULT_BOOST_SLOTS = 1
PURITY_MULTIPLIERS = {"impure": 0.5, "normal": 1, "pure": 2}
PURITY_SOURCE = "Config/DefaultGame.ini: FGResourceSettings mPurityMultiplier"
DEMAND_LIMITED = {"Build_GeneratorBiomass_Automated_C"}
DISPATCH_SOURCE = "mIsFullBlast in the export"
GEOTHERMAL_SOURCE = "Resource/Curves/*GeyserPowerOutputCurve"
AUGMENTER_SOURCE = "AFGBuildablePowerBooster::GetBoostPercentage"
AUGMENTER_CLOCK_SOURCE = "AFGBuildablePowerBooster::BeginPlay: output does not use the clock"
CLOCK_SOURCE = "AFGBuildableSubsystem constructor: mDefaultPotentialShardSlots"
BOOST_SOURCE = "BP_BuildableSubsystem: mDefaultProductionShardSlotSize"
SEGMENT_SOURCE = "AFGBuildable::GetCostMultiplierForLength"
POWER_PROFILES = {
    "Build_HadronCollider_C": ("linearRamp", "HadronColliderPowerConsumptionCurve"),
    "Build_Converter_C": ("linearRamp", "Converter_PowerConsumptionCurve: a smooth wave with the same mean"),
    "Build_QuantumEncoder_C": ("stepSequence", "QuantumEncoder_PowerConsumptionCurve: ten steps, mean 0.5"),
}


COUNTED = ("items", "recipes", "buildings", "extraction", "generators", "schematics", "transport")


class Quarantine(Exception):

    def __init__(self, code, path, message):
        super().__init__(message)
        self.code, self.path = code, path


def plain(value):
    return int(value) if value == value.to_integral_value() else float(value)


def decimal(entry, field):
    try:
        value = Decimal(entry[field])
    except KeyError:
        raise Quarantine("field.missing", field, "Field is absent") from None
    except (InvalidOperation, TypeError):
        raise Quarantine("field.number", field, "Expected a decimal number") from None
    if not value.is_finite():
        raise Quarantine("field.number", field, "Expected a finite number")
    return value


def boolean(entry, field):
    return {"True": True, "False": False}.get(entry.get(field))


def unpack_list(entry, field):
    text = entry.get(field)
    if text is None:
        raise Quarantine("field.missing", field, "Field is absent")
    if text == "":
        return []
    try:
        value = parse(text)
    except UnrealValueError as error:
        raise Quarantine("field.syntax", field, str(error)) from None
    if not isinstance(value, list):
        raise Quarantine("field.syntax", field, "Expected a list")
    return value


def reference(value, field):
    try:
        return class_id(value)
    except (UnrealValueError, TypeError):
        raise Quarantine("reference.syntax", field, "Expected an object reference") from None


def completed(schematic):
    return {"kind": "completed", "schematicId": schematic}


def combine(kind, conditions):
    return conditions[0] if len(conditions) == 1 else {"kind": kind, "conditions": conditions}


class Normalizer:
    def __init__(self, groups):
        self.diagnostics = []
        self.assumptions = []
        self.excluded = Counter()
        self.grants_out_of_scope = 0
        self.native = {}
        self.entries = {}
        for group in groups:
            native = native_name(group)
            for entry in group["Classes"]:
                key = entry["ClassName"]
                if key in self.entries:
                    raise ValueError(f"Duplicate class name {key}")
                self.native[key], self.entries[key] = native, entry

    def report(self, code, record, path, message, action):
        self.diagnostics.append({"code": code, "record": record, "path": path, "message": message, "action": action})

    def assume(self, record, path, value, source):
        self.assumptions.append({"record": record, "path": path, "value": value, "source": source})

    def collect(self, groups, build):
        result = {}
        for key, entry in self.entries.items():
            if self.native[key] in groups:
                try:
                    record = build(key, entry)
                except Quarantine as error:
                    self.report(error.code, key, error.path, str(error), "excluded")
                else:
                    if record is not None:
                        result[key] = record
        return result

    def item(self, key, entry):
        form = FORMS.get(entry.get("mForm"))
        if form is None:
            raise Quarantine("item.form", "mForm", f"Unsupported form {entry.get('mForm')}")
        scale = 1 if form == "solid" else FLUID_SCALE
        points = decimal(entry, "mResourceSinkPoints") if "mResourceSinkPoints" in entry else 0
        if form != "solid":
            sink = {"kind": "blocked"}
        elif points > 0:
            sink = {"kind": "allowed", "points": plain(points)}
        else:
            sink = {"kind": "unknown"}
            self.report("item.sinkUnknown", key, "sink", "Zero or absent sink points", "retained")
        return {
            "form": form,
            "unit": "item" if form == "solid" else "m3",
            "resource": self.native[key] == "FGResourceDescriptor",
            "fuelEnergyMjPerUnit": plain(decimal(entry, "mEnergyValue") * scale),
            "sink": sink,
            **({"stackSize": STACK_SIZES[entry["mStackSize"]]} if entry.get("mStackSize") in STACK_SIZES else {}),
        }

    def building(self, key, entry):
        role = BUILDING_ROLES[self.native[key]]
        speed = decimal(entry, "mManufacturingSpeed") if role == "manufacturer" else None
        if speed is not None and speed <= 0:
            raise Quarantine("building.speed", "mManufacturingSpeed", "Expected a positive speed")
        descriptor = "Desc_" + key.removeprefix("Build_")
        if self.native.get(descriptor) != "FGBuildingDescriptor":
            self.report("building.descriptor", key, "descriptorId", "No matching descriptor", "retained")
            descriptor = None
        if role == "logistics":
            clock, boost = {"kind": "fixed", "ratio": 1}, {"kind": "none"}
            power = {"kind": "fixed", "baseMw": 0, "clockExponent": 1}
        else:
            clock, boost = self.clock(key, entry), self.amplification(key, entry)
            power = self.power(key, entry)
        return {
            "roles": [role],
            "descriptorId": descriptor,
            "construction": [],
            "availability": {"kind": "unknown"},
            "manufacturingSpeed": None if speed is None else plain(speed),
            "clock": clock,
            "amplification": boost,
            "activePower": power,
        }

    def slots(self, key, entry, override, field, default, path, source):
        overridden = boolean(entry, override)
        if overridden is None:
            return None
        if overridden:
            return int(decimal(entry, field))
        self.assume(key, path, default, source)
        return default

    def clock(self, key, entry):
        adjustable = boolean(entry, "mCanChangePotential")
        if adjustable is False:
            return {"kind": "fixed", "ratio": 1}
        if self.native[key] == AUGMENTER_GROUP:
            self.assume(key, "clock", "fixed", AUGMENTER_CLOCK_SOURCE)
            return {"kind": "fixed", "ratio": 1}
        if self.native[key] == SATELLITE_GROUP:
            self.report("building.clock", key, "clock", "Set by the well controller, see clockOwner", "retained")
            return {"kind": "unknown"}
        increments = {
            decimal(shard, "mExtraPotential")
            for name, shard in self.entries.items()
            if self.native[name] == "FGPowerShardDescriptor" and shard.get("mPowerShardType") == "PST_Overclock"
        }
        slots = self.slots(
            key,
            entry,
            "mOverridePotentialShardSlots",
            "mPotentialShardSlots",
            DEFAULT_POTENTIAL_SLOTS,
            "clock.maxShards",
            CLOCK_SOURCE,
        )
        if adjustable is None or slots is None or len(increments) != 1:
            self.report("building.clock", key, "clock", "Clock rule cannot be determined", "retained")
            return {"kind": "unknown"}
        increment = increments.pop()
        base = decimal(entry, "mMaxPotential")
        return {
            "kind": "adjustable",
            "ratio": {"min": plain(decimal(entry, "mMinPotential")), "max": plain(base + increment * slots)},
            "withoutShardsMax": plain(base),
            "incrementPerShard": plain(increment),
            "maxShards": slots,
        }

    def amplification(self, key, entry):
        allowed = boolean(entry, "mCanChangeProductionBoost")
        if allowed is False:
            return {"kind": "none"}
        slots = self.slots(
            key,
            entry,
            "mOverrideProductionShardSlotSize",
            "mProductionShardSlotSize",
            DEFAULT_BOOST_SLOTS,
            "amplification.slots",
            BOOST_SOURCE,
        )
        if allowed is None or not slots:
            self.report("building.amplification", key, "amplification", "Slots cannot be determined", "retained")
            return {"kind": "unknown"}
        return {
            "kind": "output",
            "slots": slots,
            "incrementPerSlot": plain(decimal(entry, "mProductionShardBoostMultiplier")),
            "powerExponent": plain(decimal(entry, "mProductionBoostPowerConsumptionExponent")),
        }

    def power(self, key, entry):
        exponent = plain(decimal(entry, "mPowerConsumptionExponent"))
        if self.native[key] == VARIABLE_POWER_GROUP:
            profile, source = POWER_PROFILES.get(key, ("unknown", None))
            if source:
                self.assume(key, "activePower.profile", profile, source)
            else:
                self.report("building.powerProfile", key, "activePower", "Unreviewed power profile", "retained")
            return {"kind": "recipeVariable", "clockExponent": exponent, "profile": profile}
        base = decimal(entry, "mPowerConsumption")
        if base < 0 or (base == 0 and self.native[key] not in GENERATOR_GROUPS | {SATELLITE_GROUP}):
            self.report("building.power", key, "activePower", "No positive base power", "retained")
            return {"kind": "unknown"}
        return {"kind": "fixed", "baseMw": plain(base), "clockExponent": exponent}

    def recipe(self, key, entry):
        stations = []
        for value in unpack_list(entry, "mProducedIn"):
            station = reference(value, "mProducedIn")
            if self.native.get(station) in (FIXED_POWER_GROUP, VARIABLE_POWER_GROUP):
                stations.append({"kind": "machine", "buildingId": station})
            else:
                kind = MANUAL_STATIONS.get(station, "unsupported")
                stations.append({"kind": kind, "classId": station})
        machines = [s["buildingId"] for s in stations if s["kind"] == "machine"]
        kinds = {s["kind"] for s in stations}
        if not machines and "unsupported" not in kinds:
            self.excluded["+".join(sorted(kinds)) or "noStation"] += 1
            return None
        for station in stations:
            if station["kind"] == "unsupported":
                self.report("recipe.station", key, "stations", f"Unsupported {station['classId']}", "retained")
        if not machines:
            raise Quarantine("recipe.unsupportedStation", "mProducedIn", "No supported station")
        for machine in machines:
            if machine not in self.buildings:
                raise Quarantine("reference.building", "mProducedIn", f"{machine} was excluded")
        for field in sorted(entry.keys() - RECIPE_FIELDS):
            self.report("recipe.unknownField", key, field, "Unreviewed export field", "retained")
        duration = decimal(entry, "mManufactoringDuration")
        if duration <= 0:
            raise Quarantine("recipe.cycle", "mManufactoringDuration", "Expected a positive duration")
        outputs = self.amounts(entry, "mProduct")
        if not outputs:
            raise Quarantine("recipe.outputs", "mProduct", "Expected at least one output")
        inputs = self.amounts(entry, "mIngredients")
        if not inputs:
            self.report("recipe.noInputs", key, "inputs", "Recipe consumes no items", "retained")
        return {
            "kind": "craft",
            "variant": "unknown",
            "content": self.content(key, entry),
            "cycleSeconds": plain(duration),
            "inputs": inputs,
            "outputs": outputs,
            "stations": sorted(stations, key=lambda s: (s["kind"], s.get("buildingId") or s["classId"])),
            "availability": {"kind": "unknown"},
            "variablePower": self.variable_power(key, entry, machines),
            **({"partsCost": True} if 'TagName="Recipe.Part"' in entry.get("mGameplayTags", "") else {}),
        }

    def amounts(self, entry, field):
        result = {}
        for index, value in enumerate(unpack_list(entry, field)):
            path = f"{field}[{index}]"
            if not isinstance(value, dict) or set(value) != {"ItemClass", "Amount"}:
                raise Quarantine("recipe.amount", path, "Expected ItemClass and Amount")
            item = reference(value["ItemClass"], path)
            if item not in self.items:
                raise Quarantine("reference.item", path, f"{item} is not a supported item")
            if item in result:
                raise Quarantine("recipe.duplicateItem", path, f"{item} is repeated")
            amount = decimal(value, "Amount")
            if amount <= 0:
                raise Quarantine("recipe.amount", path, "Expected a positive amount")
            result[item] = amount if self.items[item]["form"] == "solid" else amount / FLUID_SCALE
        return [{"itemId": item, "amount": plain(result[item])} for item in sorted(result)]

    def content(self, key, entry):
        if "mRelevantEvents" not in entry:
            return "unknown"
        events = unpack_list(entry, "mRelevantEvents")
        if not events:
            return "base"
        if set(events) <= EVENTS:
            return "seasonal"
        self.report("recipe.event", key, "mRelevantEvents", "Unreviewed event", "retained")
        return "unknown"

    def variable_power(self, key, entry, machines):
        if "mVariablePowerConsumptionConstant" not in entry:
            if any(self.native[m] == VARIABLE_POWER_GROUP for m in machines):
                self.report("recipe.powerMissing", key, "variablePower", "Export has no power fields", "retained")
            return None
        constant = decimal(entry, "mVariablePowerConsumptionConstant")
        span = decimal(entry, "mVariablePowerConsumptionFactor")
        if not any(self.native[m] == VARIABLE_POWER_GROUP for m in machines):
            if constant != 0 or span not in (0, 1):
                message = "Variable power ignored on a fixed-power station"
                self.report("recipe.stalePower", key, "variablePower", message, "retained")
            return None
        return {"constantMw": plain(constant), "spanMw": plain(span)}

    def extraction(self):
        rows = []
        controllers = sorted(k for k in self.buildings if self.native[k] == WELL_CONTROLLER_GROUP)
        for key in sorted(self.buildings):
            placement = PLACEMENTS.get(self.native[key])
            if placement is None:
                continue
            entry = self.entries[key]
            try:
                forms = {
                    FORMS.get(form) if isinstance(form, str) else None
                    for form in unpack_list(entry, "mAllowedResourceForms")
                }
                allowed = [reference(v, "mAllowedResources") for v in unpack_list(entry, "mAllowedResources")]
                amount, cycle = decimal(entry, "mItemsPerCycle"), decimal(entry, "mExtractCycleTime")
                if None in forms or not forms or amount <= 0 or cycle <= 0:
                    raise Quarantine("extraction.fields", "mAllowedResourceForms", "Unusable forms, amount or cycle")
                if placement == "wellSatellite" and len(controllers) != 1:
                    raise Quarantine("extraction.controller", "clockOwner", "Expected exactly one well controller")
                if not allowed and entry.get("mOnlyAllowCertainResources") == "True":
                    raise Quarantine("extraction.resource", "mAllowedResources", "Restricted, but no resource listed")
                if not allowed:
                    allowed = [k for k, i in self.items.items() if i["resource"] and i["form"] in forms]
                for item in allowed:
                    if item not in self.items or self.items[item]["form"] not in forms:
                        raise Quarantine("extraction.resource", "mAllowedResources", f"{item} does not fit")
            except Quarantine as error:
                self.report(error.code, key, error.path, str(error), "excluded")
                continue
            purity = None
            if placement != "waterBody":
                purity = PURITY_MULTIPLIERS
                self.assume(key, "purityMultiplier", purity, PURITY_SOURCE)
            for item in sorted(set(allowed)):
                scale = 1 if self.items[item]["form"] == "solid" else FLUID_SCALE
                rows.append(
                    {
                        "buildingId": key,
                        "placement": placement,
                        "itemId": item,
                        "outputPerCycle": plain(amount / scale),
                        "cycleSeconds": plain(cycle),
                        "purityMultiplier": purity,
                        "clockOwner": controllers[0] if placement == "wellSatellite" else key,
                    }
                )
        return rows

    def transport(self):
        rows = []
        for key in sorted(self.buildings):
            if self.native[key] not in TRANSPORT_GROUPS:
                continue
            kind = TRANSPORT_GROUPS[self.native[key]]
            field = "mFlowLimit" if kind == "pipe" else "mSpeed"
            try:
                value = decimal(self.entries[key], field)
                if value <= 0:
                    raise Quarantine("transport.capacity", field, "Expected a positive capacity")
            except Quarantine as error:
                self.report(error.code, key, error.path, str(error), "excluded")
                continue
            if kind == "pipe":
                capacity = {"nominalM3PerMinute": plain(value * 60)}
            else:
                capacity = {"nominalItemsPerMinute": plain(value / 2)}
            rows.append({"buildingId": key, "kind": kind, **capacity, "segmentCosts": self.segment_costs(key, kind)})
        return rows

    def generators(self):
        rows = []
        for key in sorted(self.buildings):
            native = self.native[key]
            if native not in GENERATOR_GROUPS:
                continue
            try:
                if native in FUEL_GENERATOR_GROUPS:
                    row = self.fuel_generator(key, self.entries[key])
                elif native == AUGMENTER_GROUP:
                    row = self.augmenter(key, self.entries[key])
                else:
                    row = self.geothermal(key, self.entries[key])
            except Quarantine as error:
                self.report(error.code, key, error.path, str(error), "retained")
                row = {"kind": "unsupported", "diagnosticCode": error.code}
            rows.append({"buildingId": key, **row})
        return rows

    def known_item(self, key, path):
        if key not in self.items:
            raise Quarantine("reference.item", path, f"{key} is not a supported item")
        return self.items[key]

    def fuel_generator(self, key, entry):
        power = decimal(entry, "mPowerProduction")
        if power <= 0 or not entry.get("mFuel") or not isinstance(entry["mFuel"], list):
            raise Quarantine("generator.fields", "mFuel", "Expected fuels and positive output")
        modes = {}
        for index, value in enumerate(entry["mFuel"]):
            path = f"mFuel[{index}]"
            fuel, extra, waste = (value.get(f) for f in ("mFuelClass", "mSupplementalResourceClass", "mByproduct"))
            energy = self.known_item(fuel, path)["fuelEnergyMjPerUnit"]
            if energy <= 0 or fuel in modes:
                raise Quarantine("generator.fuel", path, "Expected one entry per fuel with positive energy")
            supplemental, outputs = [], []
            if extra:
                if self.known_item(extra, path)["form"] == "solid":
                    raise Quarantine("generator.supplemental", path, "Expected a fluid")
                rate = 60 * power * decimal(entry, "mSupplementalToPowerRatio") / FLUID_SCALE
                if rate <= 0:
                    raise Quarantine("generator.supplemental", path, "Expected a positive rate")
                supplemental.append({"itemId": extra, "amount": plain(rate)})
            if waste:
                scale = 1 if self.known_item(waste, path)["form"] == "solid" else FLUID_SCALE
                amount = decimal(value, "mByproductAmount")
                if amount <= 0:
                    raise Quarantine("generator.waste", path, "Expected a positive amount")
                outputs.append({"itemId": waste, "amount": plain(amount / scale)})
            if self.native[fuel] == "FGItemDescriptorNuclearFuel":
                stated = decimal(self.entries[fuel], "mAmountOfWaste")
                if stated != (decimal(value, "mByproductAmount") if waste else 0):
                    raise Quarantine("generator.waste", path, "Generator and fuel disagree on waste")
            modes[fuel] = {
                "fuelItemId": fuel,
                "energyMjPerUnit": energy,
                "supplementalPerMinuteAtBase": supplemental,
                "outputsPerFuelUnit": outputs,
            }
        dispatch = "demandLimited" if key in DEMAND_LIMITED else "nameplate"
        self.assume(key, "dispatch", dispatch, DISPATCH_SOURCE)
        fuels = [modes[fuel] for fuel in sorted(modes)]
        return {"kind": "fuel", "basePowerMw": plain(power), "fuelModes": fuels, "dispatch": dispatch}

    def geothermal(self, key, entry):
        average = decimal(entry, "mVariablePowerProductionFactor")
        if average <= 0 or decimal(entry, "mVariablePowerProductionConstant") != 0:
            raise Quarantine("generator.geothermalRange", "mVariablePowerProductionFactor", "Unreviewed power fields")
        ranges = {
            purity: {"min": plain(average * Decimal(str(m)) / 2), "max": plain(average * Decimal(str(m)) * 3 / 2)}
            for purity, m in PURITY_MULTIPLIERS.items()
        }
        self.assume(key, "baseRangesMw", ranges, GEOTHERMAL_SOURCE)
        return {"kind": "geothermal", "baseRangesMw": ranges}

    def augmenter(self, key, entry):
        base = decimal(entry, "mBaseBoostPercentage")
        modes = [{"consumedPerMinute": [], "gridBoostRatio": plain(base)}]
        for value in sorted(reference(v, "mDefaultFuelClasses") for v in unpack_list(entry, "mDefaultFuelClasses")):
            self.known_item(value, "mDefaultFuelClasses")
            boost = decimal(self.entries[value], "mBoostPercentage")
            duration = decimal(self.entries[value], "mBoostDuration")
            if boost <= 0 or duration <= 0:
                raise Quarantine("generator.fuel", "mDefaultFuelClasses", "Expected a positive boost and duration")
            ratio = plain(base + boost)
            self.assume(key, "modes", f"{value} adds to the base boost, giving {ratio}", AUGMENTER_SOURCE)
            consumed = [{"itemId": value, "amount": plain(60 / duration)}]
            modes.append({"consumedPerMinute": consumed, "gridBoostRatio": ratio})
        power = plain(decimal(entry, "mBasePowerProduction"))
        return {"kind": "gridAugmenter", "basePowerMw": power, "modes": modes}

    def index_unlocks(self):
        self.unlocks = {}
        self.granted_by = {}
        for key, entry in self.entries.items():
            if self.native[key] != "FGSchematic":
                continue
            recipes, schematics, capabilities = set(), set(), set()
            try:
                if not isinstance(entry.get("mUnlocks"), list):
                    raise Quarantine("field.syntax", "mUnlocks", "Expected a list")
                for index, unlock in enumerate(entry["mUnlocks"]):
                    path, kind = f"mUnlocks[{index}]", unlock.get("Class")
                    if kind in RECIPE_UNLOCKS:
                        recipes.update(reference(v, path) for v in unpack_list(unlock, "mRecipes"))
                    elif kind == SCHEMATIC_UNLOCK:
                        schematics.update(reference(v, path) for v in unpack_list(unlock, "mSchematics"))
                    elif kind in CAPABILITIES:
                        capabilities.add(CAPABILITIES[kind])
                    elif kind not in OTHER_UNLOCKS:
                        self.report("schematic.unknownUnlock", key, path, f"Unreviewed unlock {kind}", "retained")
            except Quarantine as error:
                self.unlocks[key] = error
                continue
            self.unlocks[key] = (recipes, schematics, capabilities)
            for target in recipes | schematics:
                self.granted_by.setdefault(target, set()).add(key)

    def is_conditional(self, key):
        return self.entries.get(key, {}).get("mDependenciesBlocksSchematicAccess") == "True"

    def schematic(self, key, entry):
        unlocks = self.unlocks[key]
        if isinstance(unlocks, Quarantine):
            raise unlocks
        kind = SCHEMATIC_KINDS.get(entry.get("mType"))
        if kind is None:
            raise Quarantine("schematic.kind", "mType", f"Unsupported type {entry.get('mType')}")
        recipes, schematics, capabilities = unlocks
        costs, unresolved_costs = self.costs(key, entry)
        if self.is_conditional(key) and key in self.granted_by:
            message = "Omitted from grantsSchematics: the grant also requires these prerequisites"
            self.report("schematic.conditionalGrant", key, "prerequisites", message, "retained")
        tier = int(decimal(entry, "mTechTier")) if kind in ("milestone", "tutorial") else None
        return {
            "kind": kind,
            "tier": tier,
            "prerequisites": self.prerequisites(key, entry, kind),
            "costs": costs,
            "unresolvedCosts": unresolved_costs,
            "grantsRecipes": sorted(recipes),
            "grantsSchematics": sorted(s for s in schematics if not self.is_conditional(s)),
            "capabilities": sorted(capabilities),
        }

    def costs(self, key, entry):
        resolved, unresolved = {}, {}
        for index, value in enumerate(unpack_list(entry, "mCost")):
            path = f"mCost[{index}]"
            if not isinstance(value, dict) or not {"ItemClass"} <= set(value) <= {"ItemClass", "Amount"}:
                raise Quarantine("schematic.cost", path, "Expected ItemClass and Amount")
            item = reference(value["ItemClass"], path)
            known = item in self.items
            amount = decimal(value, "Amount") if known or "Amount" in value else None
            if item in resolved or item in unresolved or (amount is not None and amount <= 0):
                raise Quarantine("schematic.cost", path, "Expected one positive amount per item")
            if known:
                resolved[item] = plain(amount if self.items[item]["form"] == "solid" else amount / FLUID_SCALE)
            else:
                unresolved[item] = None if amount is None else plain(amount)
                self.report("schematic.unresolvedCost", key, path, f"{item} is not a known item", "retained")
        return (
            [{"itemId": item, "amount": resolved[item]} for item in sorted(resolved)],
            [{"classId": item, "amount": unresolved[item]} for item in sorted(unresolved)],
        )

    def prerequisites(self, key, entry, kind):
        dependencies = entry.get("mSchematicDependencies")
        if not isinstance(dependencies, list):
            raise Quarantine("field.syntax", "mSchematicDependencies", "Expected a list")
        conditions = []
        for index, value in enumerate(dependencies):
            path, native = f"mSchematicDependencies[{index}]", value.get("Class")
            if native == "BP_SchematicPurchasedDependency_C":
                needs_all = boolean(value, "mRequireAllSchematicsToBePurchased")
                targets = sorted({reference(v, path) for v in unpack_list(value, "mSchematics")})
                if needs_all is None or not targets:
                    raise Quarantine("schematic.dependency", path, "Incomplete dependency")
                conditions.append(combine("all" if needs_all else "any", [completed(t) for t in targets]))
            else:
                phase = native == "BP_GamePhaseReachedDependency_C"
                conditions.append(self.unknown(key, "schematic.gamePhase" if phase else "schematic.dependency"))
        if kind in IMPLICIT_GATES:
            conditions.append(self.unknown(key, IMPLICIT_GATES[kind]))
        if unpack_list(entry, "mRelevantEvents"):
            conditions.append(self.unknown(key, "schematic.event"))
        if kind == "other" and key != STARTING_SCHEMATIC:
            granters = sorted(self.granted_by.get(key, ()))
            if granters:
                conditions.append(combine("any", [completed(g) for g in granters]))
            elif not conditions:
                conditions.append(self.unknown(key, "schematic.trigger"))
        return combine("all", conditions)

    def unknown(self, key, code):
        self.report(code, key, "prerequisites", "Condition is not expressible from the export", "retained")
        return {"kind": "unknown", "diagnosticCode": code}

    def link(self, schematics):

        def resolve(key, node):
            if node["kind"] == "completed" and node["schematicId"] not in schematics:
                message = f"{node['schematicId']} is not in the bundle"
                self.report("schematic.prerequisiteMissing", key, "prerequisites", message, "retained")
                return {"kind": "unknown", "diagnosticCode": "schematic.prerequisiteMissing"}
            if "conditions" in node:
                return {**node, "conditions": [resolve(key, child) for child in node["conditions"]]}
            return node

        for key, record in schematics.items():
            record["prerequisites"] = resolve(key, record["prerequisites"])
            outside = [r for r in record["grantsRecipes"] if r not in self.recipes]
            self.grants_out_of_scope += len(outside)
            for recipe in outside:
                if recipe not in self.entries:
                    self.report("schematic.grantMissing", key, "grantsRecipes", f"Missing {recipe}", "retained")
            record["grantsRecipes"] = [r for r in record["grantsRecipes"] if r in self.recipes]
            for other in record["grantsSchematics"]:
                if other not in schematics:
                    self.report("schematic.grantMissing", key, "grantsSchematics", f"Missing {other}", "retained")
            record["grantsSchematics"] = [s for s in record["grantsSchematics"] if s in schematics]
        for key, recipe in self.recipes.items():
            granters = self.granted_by.get(key, set())
            recipe["availability"] = self.availability(key, granters, schematics)
            if granters:
                alternate = all(self.needs_hard_drive(granter) for granter in granters)
                recipe["variant"] = "alternate" if alternate else "standard"
        for key, building in self.buildings.items():
            sources = [r for r, products in self.construction.items() if building["descriptorId"] in products]
            granters = {g for r in sources for g in self.granted_by.get(r, ())}
            building["availability"] = self.availability(key, granters, schematics)

    def availability(self, key, granters, schematics):
        if STARTING_SCHEMATIC in granters:
            self.assume(key, "availability", "always", STARTING_SOURCE)
            return {"kind": "always"}
        if not granters or not granters <= schematics.keys():
            message = "No complete set of unlock routes"
            self.report("availability.unknown", key, "availability", message, "retained")
            return {"kind": "unknown"}
        return {"kind": "grant", "schematicIds": sorted(granters)}

    def needs_hard_drive(self, key, seen=()):
        kind = SCHEMATIC_KINDS.get(self.entries[key].get("mType"))
        granters = self.granted_by.get(key, set())
        if kind != "other" or not granters or key in seen:
            return kind == "hardDriveAlternate"
        return all(self.needs_hard_drive(granter, (*seen, key)) for granter in granters)

    def build_gun_products(self):
        result = {}
        wanted = {building["descriptorId"] for building in self.buildings.values()}
        for key, entry in self.entries.items():
            if self.native[key] == "FGRecipe" and "BuildGun" in entry.get("mProducedIn", ""):
                try:
                    rows = unpack_list(entry, "mProduct")
                    products = {reference(row["ItemClass"], "mProduct") for row in rows}
                except (Quarantine, KeyError, TypeError):
                    self.report("recipe.construction", key, "mProduct", "Unreadable product", "excluded")
                    continue
                if products & wanted:
                    result[key] = products
        return result

    def bill(self, key):
        entry = self.entries[key]
        products = unpack_list(entry, "mProduct")
        if len(products) != 1:
            raise Quarantine("construction.product", "mProduct", "Expected exactly one building")
        count = decimal(products[0], "Amount")
        if count <= 0 or count != int(count):
            raise Quarantine("construction.product", "mProduct", "Expected a positive whole count")
        costs = self.amounts(entry, "mIngredients")
        if not costs:
            raise Quarantine("construction.costs", "mIngredients", "No cost listed")
        return int(count), costs

    def bills(self, building):
        for key in sorted(self.construction):
            if building["descriptorId"] in self.construction[key]:
                try:
                    yield key, *self.bill(key)
                except Quarantine as error:
                    self.report(error.code, key, error.path, str(error), "excluded")

    def construction_costs(self):
        for key, building in self.buildings.items():
            if "logistics" in building["roles"]:
                continue
            building["construction"] = [
                {"recipeId": recipe, "outputCount": count, "costs": costs}
                for recipe, count, costs in self.bills(building)
            ]
            if not building["construction"]:
                self.report("construction.missing", key, "construction", "No usable build cost", "retained")

    def segment_costs(self, key, kind):
        field, meshes = SEGMENT_LENGTHS[kind]
        rows = []
        try:
            meters = decimal(self.entries[key], field) * meshes / 100
            if meters <= 0:
                raise Quarantine("transport.segment", field, "Expected a positive length")
            for recipe, count, costs in self.bills(self.buildings[key]):
                if count != 1:
                    raise Quarantine("transport.segment", "mProduct", "Expected one segment per build")
                rows.append({"recipeId": recipe, "metersPerSegment": plain(meters), "costs": costs})
        except Quarantine as error:
            self.report(error.code, key, error.path, str(error), "excluded")
            rows = []
        if rows:
            self.assume(
                key, "segmentCosts", "A run bills the nearest whole number of segments, at least 1", SEGMENT_SOURCE
            )
        else:
            self.report("transport.segmentMissing", key, "segmentCosts", "No usable build cost", "retained")
        return rows

    def run(self, game):
        for key, entry in self.entries.items():
            native = self.native[key]
            if entry.get("mForm") in FORMS and native not in ITEM_GROUPS | NON_ITEM_GROUPS:
                self.report("item.unknownGroup", key, "NativeClass", f"Unreviewed group {native}", "excluded")
        self.items = self.collect(ITEM_GROUPS, self.item)
        self.buildings = self.collect(BUILDING_ROLES.keys(), self.building)
        self.recipes = self.collect({"FGRecipe"}, self.recipe)
        self.construction = self.build_gun_products()
        self.construction_costs()
        self.index_unlocks()
        schematics = self.collect({"FGSchematic"}, self.schematic)
        self.link(schematics)
        dataset = {
            "schemaVersion": SCHEMA_VERSION,
            "coverage": list(COVERAGE),
            "game": game,
            "mechanicsRevision": MECHANICS_REVISION,
            "items": self.items,
            "recipes": self.recipes,
            "buildings": self.buildings,
            "extraction": self.extraction(),
            "generators": self.generators(),
            "schematics": schematics,
            "transport": self.transport(),
        }
        dataset["datasetId"] = compute_id(dataset)
        return dataset


def normalize(groups, game):
    normalizer = Normalizer(groups)
    dataset = normalizer.run(game)
    problems = validate(dataset)
    if problems:
        raise ValueError("Invalid dataset: " + json.dumps(problems[:20]))
    order = lambda row: (row.get("code", ""), row["record"], row["path"])
    diagnostics = sorted(normalizer.diagnostics, key=order)
    report = {
        "datasetId": dataset["datasetId"],
        "game": game,
        "coverage": list(COVERAGE),
        "counts": {name: len(dataset[name]) for name in COUNTED},
        "recipesOutOfScope": dict(normalizer.excluded),
        "recipeGrantsOutOfScope": normalizer.grants_out_of_scope,
        "diagnosticCounts": dict(Counter(f"{d['action']}:{d['code']}" for d in diagnostics)),
        "diagnostics": diagnostics,
        "assumptions": sorted(normalizer.assumptions, key=order),
    }
    return dataset, report


def display_names(groups, dataset, locale):
    wanted = {*dataset["items"], *dataset["recipes"], *dataset["buildings"], *dataset["schematics"]}
    names = {}
    for group in groups:
        for entry in group["Classes"]:
            name = entry.get("mDisplayName")
            if entry["ClassName"] in wanted and isinstance(name, str) and name.strip():
                names[entry["ClassName"]] = name.strip()
    return {"datasetId": dataset["datasetId"], "locale": locale, "names": names}


def discover(install):
    versions = sorted((install / "Engine/Binaries/Win64").glob("*-Shipping.version"))
    if len(versions) != 1:
        raise ValueError("Expected exactly one shipping .version file")
    version = json.loads(versions[0].read_text(encoding="utf-8-sig"))
    build = None
    manifest = install.parent.parent / f"appmanifest_{STEAM_APP}.acf"
    if manifest.is_file():
        fields = dict(re.findall(r'^\t"(\w+)"\t+"([^"]*)"', manifest.read_text(encoding="utf-8"), re.MULTILINE))
        if fields.get("StateFlags") != "4":
            raise ValueError("Steam reports the install is incomplete or updating")
        build = fields["buildid"]
    game = {"version": version["GameVersion"], "changelist": version["Changelist"], "storefrontBuild": build}
    return install / "CommunityResources/Docs/en-US.json", game


def write_atomic(path, content):
    staged = path.with_name(path.name + ".tmp")
    staged.write_bytes(content)
    staged.replace(path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--install", type=Path, help="Steam install root; identity is read from it")
    source.add_argument("--docs", type=Path, help="Export path; requires --game-version, --changelist and --locale")
    parser.add_argument("--game-version")
    parser.add_argument("--changelist", type=int)
    parser.add_argument("--storefront-build")
    parser.add_argument("--locale", help="Language of the --docs export, such as en-US")
    parser.add_argument("--output", type=Path, default=Path(".local/game-data"))
    args = parser.parse_args()
    if args.install:
        if args.game_version or args.changelist or args.storefront_build or args.locale:
            parser.error("--install reads the build identity itself")
        docs, game = discover(args.install)
        locale = docs.stem
    else:
        if not args.game_version or args.changelist is None or not args.locale:
            parser.error("--docs requires --game-version, --changelist and --locale")
        docs = args.docs
        locale = args.locale
        game = {
            "version": args.game_version,
            "changelist": args.changelist,
            "storefrontBuild": args.storefront_build,
        }
    groups, encoding = read_groups(docs)
    dataset, report = normalize(groups, game)
    report["source"] = {
        "file": docs.name,
        "encoding": encoding,
        "sha256": hashlib.sha256(docs.read_bytes()).hexdigest(),
    }
    named = display_names(groups, dataset, locale)
    args.output.mkdir(parents=True, exist_ok=True)
    write_atomic(args.output / "dataset.json", canonical_bytes(dataset) + b"\n")
    write_atomic(args.output / "names.json", canonical_bytes(named) + b"\n")
    text = json.dumps(report, indent=2, sort_keys=True) + "\n"
    write_atomic(args.output / "report.json", text.encode("utf-8"))
    summary = {key: value for key, value in report.items() if key not in ("diagnostics", "assumptions")}
    summary["assumptionCount"] = len(report["assumptions"])
    json.dump(summary, sys.stdout, indent=2, sort_keys=True)
    print()


if __name__ == "__main__":
    main()
