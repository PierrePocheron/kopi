#!/bin/bash
# Usage: tests/shell/run-isolated.sh [WORK_DIR]
#
# Runs tests/shell/smoke.js inside a headless GNOME Shell that cannot see or
# change the user's session: private session bus, fake system bus, fresh XDG
# directories, its own Wayland socket, no X11. The private session bus can
# start only dconf and the extension preferences app, so no FUSE daemon
# (gvfs, document portal) mounts anything. The fake system bus only hosts a
# fake GDM, which GNOME Shell needs before it allows locking.
# Every process started here carries KOPI_TEST_RUN=WORK_DIR in its
# environment, which is how the final sweep finds them. The Wayland socket
# path must stay under 108 bytes, so the runtime directory is created under
# KOPI_RUNTIME_PARENT (default: $TMPDIR or /tmp) rather than in WORK_DIR.
set -uo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
UUID=kopi@pierre.local
PROBE=rebase-probe@kopi.test
SHELL_TIMEOUT=${KOPI_SHELL_TIMEOUT:-300}

WORK=${1:-$(mktemp -d "${TMPDIR:-/tmp}/kopi-shell.XXXXXX")}
WORK=$(mkdir -p "$WORK" && cd "$WORK" && pwd)
RUNTIME=$(mktemp -d "${KOPI_RUNTIME_PARENT:-${TMPDIR:-/tmp}}/kopi-rt.XXXXXX")
ENV_DIR=$WORK/env
LOG=$WORK/shell.log
MARKER=kopi-smoke-$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
SYSTEM_BUS="unix:path=${RUNTIME// /%20}/system_bus"
BUS_PID=

sweep() {
    local pids=() f
    for f in /proc/[0-9]*/environ; do
        grep -qsxzF "KOPI_TEST_RUN=$WORK" "$f" && pids+=("$(basename "$(dirname "$f")")")
    done
    [ ${#pids[@]} -gt 0 ] || return 0
    kill -TERM "${pids[@]}" 2>/dev/null
    sleep 1
    kill -KILL "${pids[@]}" 2>/dev/null
    return 0
}

cleanup() {
    [ -n "$BUS_PID" ] && kill "$BUS_PID" 2>/dev/null
    sweep
    rm -rf "$RUNTIME" "$WORK/fixtures"
}
trap cleanup EXIT

if [ -e "$ENV_DIR" ]; then
    echo "run-isolated: $ENV_DIR already exists, use a fresh WORK_DIR" >&2
    exit 2
fi
mkdir -p "$ENV_DIR"/{home,config,data,cache,state,bin} "$WORK/fixtures" "$WORK/shots"
mkdir -p "$ENV_DIR/data/gnome-shell/extensions"
ln -s "$ROOT/extension" "$ENV_DIR/data/gnome-shell/extensions/$UUID"
ln -s "$HERE/$PROBE" "$ENV_DIR/data/gnome-shell/extensions/$PROBE"
printf '#!/bin/sh\nexit 0\n' > "$ENV_DIR/bin/ibus-daemon"
chmod +x "$ENV_DIR/bin/ibus-daemon"
mkdir -p "$ENV_DIR/dbus-services"
cp /usr/share/dbus-1/services/ca.desrt.dconf.service \
    /usr/share/dbus-1/services/org.gnome.Shell.Extensions.service "$ENV_DIR/dbus-services/"
cat > "$ENV_DIR/session-bus.conf" <<EOF
<!DOCTYPE busconfig PUBLIC "-//freedesktop//DTD D-Bus Bus Configuration 1.0//EN"
 "http://www.freedesktop.org/standards/dbus/1.0/busconfig.dtd">
<busconfig>
  <type>session</type>
  <listen>unix:tmpdir=/tmp</listen>
  <auth>EXTERNAL</auth>
  <servicedir>$ENV_DIR/dbus-services</servicedir>
  <policy context="default">
    <allow send_destination="*" eavesdrop="true"/>
    <allow eavesdrop="true"/>
    <allow own="*"/>
  </policy>
</busconfig>
EOF

ISOLATED_ENV=(env -i
    PATH="$ENV_DIR/bin:/usr/bin:/bin"
    HOME="$ENV_DIR/home" USER="$(id -un)" LANG=C.UTF-8
    XDG_RUNTIME_DIR="$RUNTIME"
    XDG_CONFIG_HOME="$ENV_DIR/config" XDG_DATA_HOME="$ENV_DIR/data"
    XDG_CACHE_HOME="$ENV_DIR/cache" XDG_STATE_HOME="$ENV_DIR/state"
    DBUS_SYSTEM_BUS_ADDRESS="$SYSTEM_BUS"
    KOPI_TEST_RUN="$WORK" KOPI_SMOKE_MARKER="$MARKER"
    KOPI_SMOKE_FIXTURES="$WORK/fixtures" KOPI_SMOKE_SHOTS="$WORK/shots")

"${ISOLATED_ENV[@]}" dbus-daemon --config-file="$HERE/fake-system-bus.conf" \
    --address="$SYSTEM_BUS" --nofork --nopidfile &
BUS_PID=$!
for _ in $(seq 50); do [ -S "$RUNTIME/system_bus" ] && break; sleep 0.1; done
"${ISOLATED_ENV[@]}" gjs -m "$HERE/fake-gdm.js" > "$WORK/fake-gdm.log" 2>&1 &
for _ in $(seq 50); do grep -q ready "$WORK/fake-gdm.log" && break; sleep 0.1; done

echo "run-isolated: work dir $WORK"
"${ISOLATED_ENV[@]}" timeout -k 10 "$SHELL_TIMEOUT" \
    dbus-run-session --config-file="$ENV_DIR/session-bus.conf" -- \
    gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x800 \
    --wayland-display=kopi-test --automation-script="$HERE/smoke.js" > "$LOG" 2>&1
SHELL_STATUS=$?

grep -E '^(PASS|FAIL|INFO) ' "$LOG"
PASSED=$(grep -c '^PASS ' "$LOG")
FAILED=$(grep -c '^FAIL ' "$LOG")
STATUS=0

if [ "$SHELL_STATUS" -ne 0 ]; then
    echo "FAIL shell exited with status $SHELL_STATUS"
    STATUS=1
fi
if [ "$FAILED" -ne 0 ] || [ "$PASSED" -eq 0 ]; then
    STATUS=1
fi
if grep -nE 'JS ERROR|Gjs-CRITICAL|Extension (kopi|rebase-probe)' "$LOG"; then
    echo "FAIL errors in the test shell log"
    STATUS=1
fi
if sed -n '/^PASS enable: Kopi reaches ACTIVE/,$p' "$LOG" | grep -nF 'Unhandled promise rejection'; then
    echo "FAIL unhandled promise rejection after Kopi was enabled"
    STATUS=1
fi
if grep -qF "$MARKER" "$LOG"; then
    echo "FAIL copied content appears in the shell log"
    STATUS=1
fi
if grep -rlF "$MARKER" "$ENV_DIR" "$RUNTIME" 2>/dev/null; then
    echo "FAIL copied content found in a file of the isolated session"
    STATUS=1
else
    echo "PASS no file of the isolated session contains copied content"
fi

echo "run-isolated: $PASSED passed, $FAILED failed; log $LOG; screenshots $WORK/shots"
exit $STATUS
