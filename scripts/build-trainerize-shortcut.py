#!/usr/bin/env python3
"""Build the unsigned "Trainerize Sync" iPhone Shortcut: one step, Scriptable runs the saved script "Trainerize Sync"
(paste trainerize-loader.js into Scriptable under that name). A nightly automation and the app's ⟳ button run it.
Usage: python3 scripts/build-trainerize-shortcut.py OUT.plist   (scripts/build-sync-shortcuts.sh signs it)
"""
import plistlib, sys, uuid

script = "Trainerize Sync"
action = {"WFWorkflowActionIdentifier": "dk.simonbs.Scriptable.UnifiedRunScriptIntent", "WFWorkflowActionParameters": {
    "UUID": str(uuid.uuid4()).upper(),
    "AppIntentDescriptor": {"TeamIdentifier": "8NQFWJHC63", "BundleIdentifier": "dk.simonbs.Scriptable",
                            "Name": "Scriptable", "AppIntentIdentifier": "UnifiedRunScriptIntent"},
    "savedScript": {"title": {"key": script}, "identifier": script, "symbol": {"systemName": "curlybraces"}},
    "allowLongRunning": True, "OpenWhenRun": False}}
shortcut = {
    "WFWorkflowMinimumClientVersion": 900, "WFWorkflowMinimumClientVersionString": "900",
    "WFWorkflowClientVersion": "5206.0.6.502", "WFWorkflowHasShortcutInputVariables": False,
    "WFWorkflowIcon": {"WFWorkflowIconStartColor": 4271458815, "WFWorkflowIconGlyphNumber": 61440},
    "WFWorkflowImportQuestions": [], "WFWorkflowInputContentItemClasses": [], "WFWorkflowOutputContentItemClasses": [],
    "WFWorkflowTypes": [], "WFQuickActionSurfaces": [], "WFWorkflowActions": [action]}
with open(sys.argv[1], "wb") as fh:
    plistlib.dump(shortcut, fh, fmt=plistlib.FMT_BINARY)
