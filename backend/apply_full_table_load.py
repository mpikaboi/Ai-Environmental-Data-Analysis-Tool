
from pathlib import Path
import re
import shutil
import sys

# --------------------------------------------------
# CONFIGURATION
# --------------------------------------------------

PROJECT_ROOT = Path.cwd()
TARGET_NAME = "WelcomeScene.tsx"

# --------------------------------------------------
# FIND THE TARGET FILE
# --------------------------------------------------

matches = [
    path
    for path in PROJECT_ROOT.rglob(TARGET_NAME)
    if "node_modules" not in path.parts
    and ".next" not in path.parts
    and ".git" not in path.parts
]

if len(matches) == 0:
    print("ERROR: WelcomeScene.tsx was not found.")
    print("Run this script from your InsightAI project root.")
    sys.exit(1)

if len(matches) > 1:
    print("ERROR: Multiple WelcomeScene.tsx files found:")
    for path in matches:
        print(f" - {path}")
    print("Please run the script after selecting the correct project copy.")
    sys.exit(1)

target = matches[0]

print(f"Target: {target}")

# --------------------------------------------------
# READ SOURCE
# --------------------------------------------------

source = target.read_text(encoding="utf-8")

# --------------------------------------------------
# CHECK EXISTING DECLARATION
# --------------------------------------------------

old_declaration = """    const container = containerRef.current;
    if (!container) return;
"""

new_declaration = """    const sceneContainer = containerRef.current;
    if (!sceneContainer) return;
"""

if old_declaration not in source:
    if new_declaration in source:
        print("The container nullability fix is already applied.")
        sys.exit(0)

    print("ERROR: Expected container declaration was not found.")
    print("No files have been changed.")
    sys.exit(1)

# --------------------------------------------------
# REPLACE CONTAINER REFERENCES
# --------------------------------------------------

updated = source.replace(
    old_declaration,
    new_declaration,
    1
)

# Replace standalone identifier only.
# containerRef remains unchanged.
updated = re.sub(
    r"\bcontainer\b",
    "sceneContainer",
    updated
)

# --------------------------------------------------
# VERIFY CHANGES
# --------------------------------------------------

if "const sceneContainer = containerRef.current;" not in updated:
    print("ERROR: Could not verify the updated declaration.")
    sys.exit(1)

if re.search(r"\bcontainer\b", updated):
    print("ERROR: Some old container references remain.")
    sys.exit(1)

# --------------------------------------------------
# CREATE BACKUP
# --------------------------------------------------

backup = target.with_suffix(".tsx.bak")

if backup.exists():
    print(f"ERROR: Backup already exists: {backup}")
    print("No files have been changed. Rename the backup first.")
    sys.exit(1)

shutil.copy2(target, backup)

# --------------------------------------------------
# SAVE UPDATED FILE
# --------------------------------------------------

target.write_text(updated, encoding="utf-8")

print("\nSUCCESS")
print("--------------------------------------------------")
print(f"Updated: {target}")
print(f"Backup:  {backup}")
print("All standalone container references were renamed.")
print("No other project files were modified.")
