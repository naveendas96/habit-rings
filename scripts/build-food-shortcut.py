#!/usr/bin/env python3
"""Build the unsigned "Habit Rings Food" iPhone Shortcut plist.

It reads the last 7 days of food from Apple Health (what MyFitnessPal writes there): daily totals of
Dietary Energy, Protein, Carbohydrates and Total Fat, and sends them to the Scriptable script
"Habit Ring Health" (health-sync.js) as kcal7/protein7/carbs7/fat7 = "2026-12-20=1720;2026-12-21=1650".

Usage: python3 scripts/build-food-shortcut.py OUT.plist
Then:  shortcuts sign --mode anyone --input OUT.plist --output "Habit Rings Food.shortcut"
"""
import plistlib, sys, uuid

SCRIPTABLE_SCRIPT = "Habit Ring Health"
actions = []

def uid():
    return str(uuid.uuid4()).upper()

def add(ident, params, out_uuid=None):
    p = dict(params)
    if out_uuid:
        p["UUID"] = out_uuid
    actions.append({"WFWorkflowActionIdentifier": ident, "WFWorkflowActionParameters": p})

def out_ref(u, name):
    return {"Value": {"Type": "ActionOutput", "OutputUUID": u, "OutputName": name},
            "WFSerializationType": "WFTextTokenAttachment"}

def text(s):
    return {"Value": {"string": s, "attachmentsByRange": {}}, "WFSerializationType": "WFTextTokenString"}

def var_text(name):
    return {"Value": {"string": "￼",
                      "attachmentsByRange": {"{0, 1}": {"Type": "Variable", "VariableName": name}}},
            "WFSerializationType": "WFTextTokenString"}

def type_is(type_name):
    return {"Property": "Type", "Operator": 4, "Removable": False,
            "Values": {"Enumeration": {"Value": type_name, "WFSerializationType": "WFStringSubstitutableState"}}}

def start_in_last_days(n):
    # Operator 1001 = "is in the last", Unit 16 = days
    return {"Property": "Start Date", "Operator": 1001, "Removable": True,
            "Values": {"Unit": 16, "Number": n}}

def find_daily(type_name, unit, name):
    u = uid()
    add("is.workflow.actions.filter.health.quantity", {
        "WFContentItemFilter": {
            "Value": {"WFActionParameterFilterPrefix": 1,
                      "WFContentPredicateBoundedDate": False,
                      "WFActionParameterFilterTemplates": [type_is(type_name), start_in_last_days(7)]},
            "WFSerializationType": "WFContentPredicateTableTemplate"},
        "CustomOutputName": name,
        "WFHKSampleFilteringUnit": unit,
        "WFHKSampleFilteringGroupBy": "Day",
        "WFHKSampleFilteringFillMissing": False,
    }, u)
    return u

def repeat_item(prop, date_format=None):
    agg = [{"Type": "WFPropertyVariableAggrandizement", "PropertyName": prop}]
    if date_format:
        agg.append({"Type": "WFDateFormatVariableAggrandizement",
                    "WFDateFormatStyle": "Custom", "WFDateFormat": date_format})
    return {"Type": "Variable", "VariableName": "Repeat Item", "Aggrandizements": agg}

# one "date=value;date=value" text per macro
for type_name, unit, var in [("Dietary Energy", "kcal", "kcal7"),
                             ("Protein", "g", "protein7"),
                             ("Carbohydrates", "g", "carbs7"),
                             ("Total Fat", "g", "fat7")]:
    f = find_daily(type_name, unit, f"{var} days")
    g, end = uid(), uid()
    add("is.workflow.actions.repeat.each",
        {"WFInput": out_ref(f, f"{var} days"), "GroupingIdentifier": g, "WFControlFlowMode": 0})
    add("is.workflow.actions.gettext", {"WFTextActionText": {
        "Value": {"string": "￼=￼", "attachmentsByRange": {
            "{0, 1}": repeat_item("Start Date", "yyyy-MM-dd"),
            "{2, 1}": repeat_item("Value")}},
        "WFSerializationType": "WFTextTokenString"}})
    add("is.workflow.actions.repeat.each",
        {"GroupingIdentifier": g, "WFControlFlowMode": 2}, end)
    c = uid()
    add("is.workflow.actions.text.combine",
        {"text": out_ref(end, "Repeat Results"), "WFTextSeparator": "Custom", "WFTextCustomSeparator": ";"}, c)
    add("is.workflow.actions.setvariable", {"WFVariableName": var, "WFInput": out_ref(c, "Combined Text")})

keys = ["kcal7", "protein7", "carbs7", "fat7"]
dict_uuid = uid()
add("is.workflow.actions.dictionary", {
    "WFItems": {"Value": {"WFDictionaryFieldValueItems": [
        {"WFItemType": 0, "WFKey": text(k), "WFValue": var_text(k)} for k in keys]},
        "WFSerializationType": "WFDictionaryFieldValue"}}, dict_uuid)

run_uuid = uid()
add("dk.simonbs.Scriptable.RunScriptIntent", {
    "IntentAppDefinition": {"BundleIdentifier": "dk.simonbs.Scriptable", "Name": "Scriptable"},
    "script": SCRIPTABLE_SCRIPT,
    "parameter": out_ref(dict_uuid, "Dictionary"),
    "showWhenRun": False,
}, run_uuid)

add("is.workflow.actions.showresult", {"Text": {
    "Value": {"string": "￼", "attachmentsByRange": {
        "{0, 1}": {"Type": "ActionOutput", "OutputUUID": run_uuid, "OutputName": "Result"}}},
    "WFSerializationType": "WFTextTokenString"}})

shortcut = {
    "WFWorkflowMinimumClientVersion": 900,
    "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowClientVersion": "2700.0.4",
    "WFWorkflowHasShortcutInputVariables": False,
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4292093695, "WFWorkflowIconGlyphNumber": 59446},
    "WFWorkflowImportQuestions": [],
    "WFWorkflowInputContentItemClasses": [],
    "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowTypes": [],
    "WFQuickActionSurfaces": [],
    "WFWorkflowActions": actions,
}

with open(sys.argv[1], "wb") as fh:
    plistlib.dump(shortcut, fh, fmt=plistlib.FMT_BINARY)
print(f"wrote {len(actions)} actions to {sys.argv[1]}")
