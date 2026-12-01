#!/bin/sh
# Double-click in Finder to start MathLab Studio (from source) and open it in the browser.
exec sh "$(cd "$(dirname "$0")" && pwd)/packages/mathlab/scripts/start.sh"
