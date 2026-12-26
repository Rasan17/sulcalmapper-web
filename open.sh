#!/bin/bash
# Starts SulcalMapper Web (or shows it again if it is already open). It needs the SulcalMapper folder for its naming engine.
R="$HOME/SulcalMapperWeb"; PY="$HOME/SulcalMapper/tools/venv/bin/python"
say() { osascript -e "display dialog \"$1\" buttons {\"OK\"} default button 1 with title \"SulcalMapper Web\"" > /dev/null; exit 0; }
[ -x "$PY" ] && [ -f "$HOME/SulcalMapper/app/run_case.sh" ] || say "SulcalMapper Web needs the SulcalMapper folder in your home folder, and it could not be found."
mkdir -p "$R/logs"; cd "$R" || exit 1
nohup "$PY" -B server.py > "$R/logs/server.log" 2>&1 < /dev/null &
P=$!; for i in $(seq 40); do grep -q READY "$R/logs/server.log" && exit 0; kill -0 $P 2>/dev/null || { wait $P && exit 0; say "SulcalMapper Web could not start. Please try again."; }; sleep .5; done
say "SulcalMapper Web is taking a long time to start. Please try again."
