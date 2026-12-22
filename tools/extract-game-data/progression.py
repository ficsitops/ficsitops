def completed_closure(dataset, completed):
    result, pending = set(), list(completed)
    while pending:
        key = pending.pop()
        if key not in result:
            result.add(key)
            pending.extend(dataset["schematics"][key]["grantsSchematics"])
    return result


def is_met(dependency, completed):
    kind = dependency["kind"]
    if kind == "completed":
        return dependency["schematicId"] in completed
    if kind == "unknown":
        return None
    results = [is_met(condition, completed) for condition in dependency["conditions"]]
    decisive = kind == "any"
    if decisive in results:
        return decisive
    return None if None in results else not decisive


def schematic_states(dataset, completed):
    done = completed_closure(dataset, completed)
    names = {True: "eligible", False: "blocked", None: "unknown"}
    return {
        key: "completed" if key in done else names[is_met(schematic["prerequisites"], done)]
        for key, schematic in dataset["schematics"].items()
    }


def unlock_states(dataset, completed, family="recipes"):
    done = completed_closure(dataset, completed)
    result = {}
    for key, record in dataset[family].items():
        availability = record["availability"]
        if availability["kind"] == "unknown":
            result[key] = "unknown"
        elif availability["kind"] == "always" or done.intersection(availability["schematicIds"]):
            result[key] = "unlocked"
        else:
            result[key] = "locked"
    return result
