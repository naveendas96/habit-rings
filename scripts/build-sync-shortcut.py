#!/usr/bin/env python3
"""Build the "Habit Rings Sync" iPhone Shortcut: Apple Health → Scriptable (health-sync.js) → your private data repo.

  python3 scripts/build-sync-shortcut.py OUT.plist [--scale] [--food] [--cycling] [--script "Habit Rings Health"]
  shortcuts sign --mode anyone --input OUT.plist --output OUT.shortcut      (macOS; scripts/build-sync-shortcuts.sh does all variants)

Why variants: "Find Health Samples" stops the whole shortcut ("No Samples Found") when a type has no data, and
nothing in Shortcuts can catch that. So each person's shortcut asks only for what they have (a smart scale, a food
app, cycling), and it sends in stages so a missing optional type can never block the ones before it:

  0. cooldown: Scriptable answers "skip" if it synced in the last 30 min (the automation runs on every app open),
     unless the shortcut's input is "force" (the app's ⟳ Sync button)
  1. activity, last 4 days by day: steps, active + resting energy, exercise minutes, walking + running distance,
     and the latest resting heart rate                                   (needs an Apple Watch)
  2. --scale:   latest weight (with its date and source) and body fat %, last 30 days
  3. --food:    calories, protein, carbs, fat by day, last 8 days, and each sample with its time (meals)
                                                                        (MyFitnessPal etc. → Health)
  4. --cycling: cycling distance by day, last 4 days
  5. --scale:   latest lean body mass and BMI (not every scale writes them, so last)

Values go as "date=value;date=value" (weight: "date=value@source"); health-sync.js keeps whole days only.
Run silently: no Show Result, so the automation never interrupts you.
"""
import argparse, plistlib, uuid

ap = argparse.ArgumentParser()
ap.add_argument("out")
ap.add_argument("--scale", action="store_true")
ap.add_argument("--food", action="store_true")
ap.add_argument("--cycling", action="store_true")
ap.add_argument("--script", default="Habit Rings Health")
ap.add_argument("--source", help="count activity from this device only, e.g. \"Naveen’s Apple Watch\" (default: Health's own totals)")
a = ap.parse_args()

actions = []
uid = lambda: str(uuid.uuid4()).upper()

def add(ident, params, out_uuid=None):
    p = dict(params)
    if out_uuid:
        p["UUID"] = out_uuid
    actions.append({"WFWorkflowActionIdentifier": ident, "WFWorkflowActionParameters": p})

def ref(u, name):
    return {"Value": {"Type": "ActionOutput", "OutputUUID": u, "OutputName": name},
            "WFSerializationType": "WFTextTokenAttachment"}

def text(s):
    return {"Value": {"string": s, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}

def var_text(name):
    return {"Value": {"string": "￼", "attachmentsByRange": {"{0, 1}": {"Type": "Variable", "VariableName": name}}},
            "WFSerializationType": "WFTextTokenString"}

def item(prop, fmt=None):
    agg = [{"Type": "WFPropertyVariableAggrandizement", "PropertyName": prop}]
    if fmt:
        agg.append({"Type": "WFDateFormatVariableAggrandizement", "WFDateFormatStyle": "Custom", "WFDateFormat": fmt})
    return {"Type": "Variable", "VariableName": "Repeat Item", "Aggrandizements": agg}

def find(type_name, unit, days, by_day=True, latest=False, source=None, limit=1):
    u = uid()
    templates = [{"Property": "Type", "Operator": 4, "Removable": False,
                  "Values": {"Enumeration": {"Value": type_name, "WFSerializationType": "WFStringSubstitutableState"}}},
                 {"Property": "Start Date", "Operator": 1001, "Removable": True, "Values": {"Unit": 16, "Number": days}}]
    if source:
        templates.append({"Property": "Source", "Operator": 4, "Removable": True,
                          "Values": {"Unit": 4, "Enumeration": {"Value": source, "WFSerializationType": "WFStringSubstitutableState"}}})
    p = {"WFContentItemFilter": {"Value": {"WFActionParameterFilterPrefix": 1, "WFContentPredicateBoundedDate": False,
            "WFActionParameterFilterTemplates": templates},
            "WFSerializationType": "WFContentPredicateTableTemplate"},
         "CustomOutputName": type_name, "WFHKSampleFilteringUnit": unit}
    if by_day:
        p["WFHKSampleFilteringGroupBy"] = "Day"
        p["WFHKSampleFilteringFillMissing"] = False
    if latest:
        p["WFContentItemSortProperty"] = "Start Date"
        p["WFContentItemSortOrder"] = "Latest First"
        p["WFContentItemLimitEnabled"] = True
        p["WFContentItemLimitNumber"] = float(limit)
    add("is.workflow.actions.filter.health.quantity", p, u)
    return u

def dated(var, type_name, unit, days, by_day=True, latest=False, with_source=False, source=None, limit=1, fmt="yyyy-MM-dd"):
    """samples → "yyyy-MM-dd=value[@source];…" in variable var (fmt "yyyy-MM-dd HH:mm" adds the time)"""
    f = find(type_name, unit, days, by_day, latest, source, limit)
    g, end, c = uid(), uid(), uid()
    add("is.workflow.actions.repeat.each", {"WFInput": ref(f, type_name), "GroupingIdentifier": g, "WFControlFlowMode": 0})
    s, att = "￼=￼", {"{0, 1}": item("Start Date", fmt), "{2, 1}": item("Value")}
    if with_source:
        s += "@￼"; att["{4, 1}"] = item("Source")
    add("is.workflow.actions.gettext", {"WFTextActionText": {"Value": {"string": s, "attachmentsByRange": att},
                                                             "WFSerializationType": "WFTextTokenString"}})
    add("is.workflow.actions.repeat.each", {"GroupingIdentifier": g, "WFControlFlowMode": 2}, end)
    add("is.workflow.actions.text.combine",
        {"text": ref(end, "Repeat Results"), "WFTextSeparator": "Custom", "WFTextCustomSeparator": ";"}, c)
    add("is.workflow.actions.setvariable", {"WFVariableName": var, "WFInput": ref(c, "Combined Text")})

def dictionary(items):
    """items: [(key, variable name or None for a literal "1")]"""
    u = uid()
    add("is.workflow.actions.dictionary", {"WFItems": {"Value": {"WFDictionaryFieldValueItems": [
        {"WFItemType": 0, "WFKey": text(k), "WFValue": var_text(v) if v else text("1")} for k, v in items]},
        "WFSerializationType": "WFDictionaryFieldValue"}}, u)
    return u

def run_script(dict_uuid):
    """Scriptable's "Run Script" (App Intent): the saved script by name, the Dictionary as JSON input"""
    u = uid()
    add("dk.simonbs.Scriptable.UnifiedRunScriptIntent", {
        "AppIntentDescriptor": {"TeamIdentifier": "8NQFWJHC63", "BundleIdentifier": "dk.simonbs.Scriptable",
                                "Name": "Scriptable", "AppIntentIdentifier": "UnifiedRunScriptIntent"},
        "savedScript": {"title": {"key": a.script}, "identifier": a.script, "symbol": {"systemName": "curlybraces"}},
        "inputType": "json",
        "text": ref(dict_uuid, "Dictionary"),
        "json": {"Value": {"string": "\ufffc", "attachmentsByRange": {"{0, 1}": {
            "OutputUUID": dict_uuid, "Type": "ActionOutput", "OutputName": "Dictionary"}}},
            "WFSerializationType": "WFTextTokenString"},
        "allowLongRunning": True, "OpenWhenRun": False}, u)
    return u

def stage(fields):
    run_script(dictionary([(k, k) for k in fields]))

# 0. cooldown
# the shortcut's input: the app's ⟳ Sync button runs it with the text "force" to skip the cooldown
add("is.workflow.actions.dictionary", {"WFItems": {"Value": {"WFDictionaryFieldValueItems": [
    {"WFItemType": 0, "WFKey": text("check"), "WFValue": text("1")},
    {"WFItemType": 0, "WFKey": text("input"), "WFValue": {"Value": {"string": "\ufffc", "attachmentsByRange": {"{0, 1}": {"Type": "ExtensionInput"}}},
                                                          "WFSerializationType": "WFTextTokenString"}}]},
    "WFSerializationType": "WFDictionaryFieldValue"}}, cu := uid())
r = run_script(cu)
g = uid()
# a Scriptable result has no known type, so the only test Shortcuts offers is "has any value" (100):
# the script answers "skip" during the cooldown and nothing otherwise
add("is.workflow.actions.conditional", {"GroupingIdentifier": g, "WFControlFlowMode": 0, "WFCondition": 100,
    "WFInput": {"Type": "Variable", "Variable": ref(r, "Script Result")}})
add("is.workflow.actions.exit", {})
add("is.workflow.actions.conditional", {"GroupingIdentifier": g, "WFControlFlowMode": 2})

# 1. activity
for var, t, unit in [("steps", "Steps", "count"), ("activeKcal", "Active Energy", "kcal"),
                     ("restingKcal", "Resting Energy", "kcal"), ("exerciseMin", "Exercise Minutes", "min"),
                     ("distanceKm", "Walking + Running Distance", "km")]:
    dated(var, t, unit, 4, source=a.source)
dated("restingHR", "Resting Heart Rate", "count/min", 7, by_day=False, latest=True)
stage(["steps", "activeKcal", "restingKcal", "exerciseMin", "distanceKm", "restingHR"])

# 2. scale: weight + body fat
if a.scale:
    dated("weight", "Weight", "kg", 30, by_day=False, latest=True, with_source=True, limit=5)   # several, so an app's echo can't hide the scale's
    dated("bodyFat", "Body Fat Percentage", "%", 30, by_day=False, latest=True)
    stage(["weight", "bodyFat"])

# 3. food
if a.food:
    for var, t, unit in [("kcal", "Dietary Energy", "kcal"), ("protein", "Protein", "g"),
                         ("carbs", "Carbohydrates", "g"), ("fat", "Total Fat", "g")]:
        dated(var, t, unit, 8)
    # and each sample with its time: MyFitnessPal writes one per meal, so the app can show the day meal by meal
    for var, t, unit in [("mealKcal", "Dietary Energy", "kcal"), ("mealProtein", "Protein", "g"),
                         ("mealCarbs", "Carbohydrates", "g"), ("mealFat", "Total Fat", "g")]:
        dated(var, t, unit, 8, by_day=False, fmt="yyyy-MM-dd HH:mm")
    stage(["kcal", "protein", "carbs", "fat", "mealKcal", "mealProtein", "mealCarbs", "mealFat"])

# 4. cycling
if a.cycling:
    dated("cyclingKm", "Cycling Distance", "km", 4)
    stage(["cyclingKm"])

# 5. scale: lean mass + BMI
if a.scale:
    dated("leanKg", "Lean Body Mass", "kg", 30, by_day=False, latest=True)
    dated("bmi", "Body Mass Index", "count", 30, by_day=False, latest=True)
    stage(["leanKg", "bmi"])

shortcut = {
    "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowClientVersion": "5206.0.6.502", "WFWorkflowHasShortcutInputVariables": True,
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4282601983, "WFWorkflowIconGlyphNumber": 59511},
    "WFWorkflowImportQuestions": [], "WFWorkflowInputContentItemClasses": ["WFStringContentItem"], "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowTypes": [], "WFQuickActionSurfaces": [], "WFWorkflowActions": actions,
}
with open(a.out, "wb") as fh:
    plistlib.dump(shortcut, fh, fmt=plistlib.FMT_BINARY)
print(f"wrote {len(actions)} actions to {a.out}")
