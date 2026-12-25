#!/usr/bin/env python3
"""Drives the installed app on an emulator through its main screens.

Taps by visible text (via uiautomator), saves a screenshot per step to
OUT_DIR, and fails if the app dies or logs a JavaScript error. Run after the
APK is installed:  python3 walkthrough.py OUT_DIR
"""
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = "com.privalicious.cardscanner"
OUT = sys.argv[1] if len(sys.argv) > 1 else "/tmp/screens"
os.makedirs(OUT, exist_ok=True)
step_no = 0
failures = []


slow_dumps = 0


def adb(*args, check=False, binary=False, timeout=45):
    """Runs adb; a call that hangs (uiautomator waits for the screen to go idle) gives up after `timeout` seconds."""
    global slow_dumps
    try:
        r = subprocess.run(["adb", *args], capture_output=True, check=check, timeout=timeout)
    except subprocess.TimeoutExpired:
        slow_dumps += 1
        print(f"!! adb {' '.join(args[:3])} timed out after {timeout}s", flush=True)
        return b"" if binary else ""
    return r.stdout if binary else r.stdout.decode(errors="replace")


def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    xml = adb("shell", "cat", "/sdcard/ui.xml")
    try:
        root = ET.fromstring(xml[xml.index("<?xml"):] if "<?xml" in xml else xml)
    except Exception:
        return []
    out = []
    for n in root.iter("node"):
        b = re.findall(r"\d+", n.get("bounds", ""))
        if len(b) == 4:
            x1, y1, x2, y2 = map(int, b)
            out.append((n.get("text") or "", n.get("content-desc") or "", (x1 + x2) // 2, (y1 + y2) // 2))
    return out


def find(pattern):
    rx = re.compile(pattern, re.I)
    for text, desc, x, y in nodes():
        if (text and rx.search(text)) or (desc and rx.search(desc)):
            return x, y
    return None


def tap(pattern, wait=8.0, required=True):
    end = time.time() + wait
    while time.time() < end:
        pos = find(pattern)
        if pos:
            adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
            time.sleep(1.5)
            return True
        time.sleep(1)
    if required:
        failures.append(f"could not find '{pattern}'")
        print(f"!! could not find '{pattern}'")
    return False


def tab(name):
    """Taps a bottom tab (its accessibility label reads "Name, tab, 2 of 5")."""
    if not tap(rf"^{name}, tab", wait=4, required=False):
        tap(rf"^{name}$")


def screen():
    m = re.search(r"(\d+)x(\d+)", adb("shell", "wm", "size"))
    return (int(m.group(1)), int(m.group(2))) if m else (320, 640)


def swipe_up():
    w, h = screen()
    adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.75)), str(w // 2), str(int(h * 0.3)), "300")
    time.sleep(1.5)


def swipe_down():
    w, h = screen()
    adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.3)), str(w // 2), str(int(h * 0.8)), "300")
    time.sleep(1.5)


def swipe_left():
    w, h = screen()
    adb("shell", "input", "swipe", str(int(w * 0.88)), str(h // 2), str(int(w * 0.1)), str(h // 2), "250")
    time.sleep(2.5)


def wait_for(pattern, timeout):
    end = time.time() + timeout
    while time.time() < end:
        if find(pattern):
            return True
        time.sleep(3)
    failures.append(f"timed out waiting for '{pattern}'")
    print(f"!! timed out waiting for '{pattern}'")
    return False


def shot(name):
    global step_no
    step_no += 1
    path = os.path.join(OUT, f"{step_no:02d}-{name}.png")
    with open(path, "wb") as f:
        f.write(adb("exec-out", "screencap", "-p", binary=True))
    alive = adb("shell", "pidof", PKG).strip()
    print(f"[{step_no:02d}] {name}{'' if alive else '  (APP NOT RUNNING)'}", flush=True)
    if not alive:
        failures.append(f"app not running at step {name}")


adb("logcat", "-c")
adb("shell", "pm", "grant", PKG, "android.permission.CAMERA")
adb("shell", "monkey", "-p", PKG, "-c", "android.intent.category.LAUNCHER", "1")
time.sleep(20)
shot("first-open")

# Download Riftbound and Pokémon card data
tab("Settings")
time.sleep(2)
# Diagnostics: is the phone busy, and what has the app logged so far?
print(adb("shell", "top", "-b", "-n", "1", "-m", "8", timeout=30), flush=True)
print(adb("logcat", "-d", "-t", "200", "ReactNativeJS:V", "AndroidRuntime:E", "*:S", timeout=30), flush=True)
swipe_up()  # the look picker sits above the games
tap(r"^Riftbound$")
tap(r"^Pok")
shot("card-data")
tap(r"Download card data|Update card data")
wait_for(r"Up to date", 420)
shot("synced")

# Browse a set, filter, grid, card detail
tab("Browse")
time.sleep(3)
shot("browse-sets")
tap(r"^Pok")
time.sleep(3)
tap(r"^Riftbound$")
time.sleep(3)
tap(r"^Radiance$")
time.sleep(4)
shot("set-list")
tap(r"^Filters")
time.sleep(2)
shot("filter-sheet")
tap(r"^Price: high to low")
tap(r"^Rare \d+", required=False)
tap(r"^Show \d")
time.sleep(2)
shot("filtered")
tap(r"^Grid$")
time.sleep(4)
shot("grid")
tap(r"^Binder$")
time.sleep(4)
shot("binder-pages")
tap(r"^List$")
time.sleep(2)
pos = find(r"^\$\d")  # a row's price (the header's total doesn't start with $)
if pos:
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    time.sleep(3)
    shot("card-detail")
    swipe_up()
    if find(r"^Printings \(\d+\)"):
        shot("card-printings")
    for _ in range(3):  # the printings strip can push the buttons further down
        if tap(r"^Add to want list", wait=3, required=False):
            break
        swipe_up()
    else:
        tap(r"^Add to want list")
    tap(r"^Add .* to collection")
    shot("card-added")
    swipe_up()
    shot("card-text")
    swipe_left()
    shot("card-swiped")
    tap(r"^Close$")
tap(r"All sets")
time.sleep(2)
shot("back-to-sets")

# Search
tap(r"Search all")
adb("shell", "input", "text", "jinx")
time.sleep(4)
adb("shell", "input", "keyevent", "111")  # hide the keyboard (Escape)
time.sleep(1)
shot("search")

# Collection and want list
tab("Collection")
time.sleep(3)
shot("collection")
tap(r"^New binder")
time.sleep(2)
tap(r"New binder name")
adb("shell", "input", "text", "Trades")
tap(r"^Create$")
time.sleep(2)
shot("binder-created")
tap(r"^All")
time.sleep(1)
tap(r"^Binder$")
time.sleep(2)
shot("move-to-binder")
tap(r"^Trades")
time.sleep(2)
shot("moved")
tap(r"^Want list")
time.sleep(2)
shot("want-list")

# Trade calculator
tab("Trade")
time.sleep(3)
tap(r"Add a card you give")
time.sleep(3)
pos = find(r"have \d")
if pos:
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    time.sleep(1)
tap(r"^Done$", required=False)  # picking a card can already close the keyboard and sheet focus
tap(r"Add a card you get")
time.sleep(2)
adb("shell", "input", "text", "jinx")
time.sleep(4)
pos = find(r"Riftbound ·")
if pos:
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    time.sleep(1)
adb("shell", "input", "keyevent", "111")
tap(r"^Done$", required=False)
time.sleep(2)
shot("trade")
tab("Settings")
time.sleep(2)
swipe_up()
shot("settings")

# Scanner, binder mode and history
tab("Scan")
time.sleep(6)
shot("scanner")
tap(r"^Binder page")
time.sleep(4)
shot("binder-mode")
tap(r"^Binder page")
# On a narrow screen the last tools are past the edge of their row: slide it along
pos = find(r"^Binder page")
if pos and not find(r"^History"):
    adb("shell", "input", "swipe", str(int(screen()[0] * 0.8)), str(pos[1]), str(int(screen()[0] * 0.1)), str(pos[1]), "300")
    time.sleep(1)
# Pack opening: set a cost, see the bar under the total, then end it
tap(r"^Open packs")
time.sleep(2)
tap(r"^Amount paid")
adb("shell", "input", "text", "120")
time.sleep(1)
shot("pack-opening")
tap(r"^Done$")
time.sleep(1)
if not find(r"of \$120\.00"):
    failures.append("pack opening bar does not show the cost")
shot("pack-opening-bar")
tap(r"^Pack opening details")
tap(r"^End opening")
time.sleep(1)
tap(r"^History")
time.sleep(2)
shot("history")
tap(r"^Done$")
time.sleep(2)
shot("end")

# Looks: switch to each one and capture Settings, Collection and the scanner
for key, label in (("holo", "Holo"), ("brass", "Brass"), ("prism", "Prism Glass"), ("grimoire", "Grimoire"), ("neon", "Neon Arcade")):
    tab("Settings")
    time.sleep(2)
    swipe_down()
    swipe_down()
    tap(rf"^{label} look$", required=key != "holo")
    time.sleep(3)
    shot(f"look-{key}-settings")
    tab("Collection")
    time.sleep(2)
    shot(f"look-{key}-collection")
    tab("Scan")
    time.sleep(4)
    shot(f"look-{key}-scan")

log = adb("logcat", "-d")
with open(os.path.join(OUT, "logcat.txt"), "w") as f:
    f.write(log)
# The camera reports a cancelled focus/zoom when its screen is left; that is expected
ignore = re.compile(r"OperationCanceledException|Camera is not active|FATAL EXCEPTION: UiAutomation")
js_errors = [l for l in log.splitlines()
             if re.search(r"ReactNativeJS.*(Error|TypeError|Unhandled|Warning: Each child)|FATAL EXCEPTION", l) and not ignore.search(l)]
for l in js_errors[:40]:
    print("JS:", l)
if js_errors:
    failures.append(f"{len(js_errors)} error lines in the log")
print("\n".join(["FAILURES:"] + failures) if failures else "walkthrough passed")
sys.exit(1 if failures else 0)

