"""
Changes the first filter box from a column dropdown to a text box with column-name suggestions.
Save this file in frontend/app/components and run once:

    python apply_filter_textbox.py

Nothing is written unless every expected line is found exactly once.
"""

from pathlib import Path
import re
import sys

path = Path(__file__).resolve().parent / "DataExplorer.tsx"

if not path.exists():
    sys.exit(f"DataExplorer.tsx was not found in {path.parent}. Save this script in the components folder.")

text = path.read_text(encoding="utf-8")

if 'list="filter-columns"' in text:
    sys.exit("This change is already applied. Nothing was written.")

# 1. The column dropdown becomes a text box with suggestions from the sheet's columns.
select_pattern = re.compile(r'<select aria-label="Filter column".*?</select>', re.DOTALL)
matches = select_pattern.findall(text)

if len(matches) != 1:
    sys.exit(f"Expected the Filter column dropdown once, found {len(matches)}. Nothing was written. Send DataExplorer.tsx to the assistant.")

new_box = (
    '<input\n'
    '            aria-label="Filter column"\n'
    '            placeholder="Column name"\n'
    '            list="filter-columns"\n'
    '            value={draft.column}\n'
    '            onChange={(event) => setDraft({ ...draft, column: event.target.value })}\n'
    '            style={{ ...inputStyle, minWidth: 160 }}\n'
    '          />\n'
    '          <datalist id="filter-columns">\n'
    '            {table.columns.map((column) => (\n'
    '              <option key={column} value={column} />\n'
    '            ))}\n'
    '          </datalist>'
)

text = select_pattern.sub(lambda _: new_box, text, count=1)

# 2. Adding a filter checks that the typed name is a column in this sheet.
old_line = '    const column = draft.column || table.columns[0] || "";\n'
new_lines = (
    '    const typed = draft.column.trim().toLowerCase();\n'
    '    const column = table.columns.find((name) => name.trim().toLowerCase() === typed) ?? "";\n'
    '\n'
    '    if (!column) {\n'
    '      setError(`"${draft.column.trim()}" is not a column in this sheet. Type a column name or pick one from the suggestions.`);\n'
    '      return;\n'
    '    }\n'
)

count = text.count(old_line)

if count != 1:
    sys.exit(f"The filter code was found {count} times (needs 1). Nothing was written. Send DataExplorer.tsx to the assistant.")

text = text.replace(old_line, new_lines)

path.write_text(text, encoding="utf-8")
print("DataExplorer.tsx updated: the first filter box is now a column-name text box with suggestions.")