import json, glob, sys
for f in sorted(glob.glob("replays/*.json")) if len(sys.argv) < 2 else sys.argv[1:]:
    j = json.load(open(f))
    print("===", f, "| repaired" if j.get("repaired") else "")
    print("".join(c["d"] for c in j["chunks"]))
    for fu in j.get("followups", []):
        print("--- followup:", fu["question"])
        print("".join(c["d"] for c in fu["chunks"]))
