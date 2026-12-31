"""Count the catalog's packages by category and print them as the film's parameters.

usage: counts.py <catalog dir>        count the json files in a checkout
       counts.py --git <ref>          count apps/openctrl/catalog at a git ref, e.g. origin/main
"""
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

CATALOG = 'apps/openctrl/catalog'
# The film's parameter for each catalog category. The site calls the tools category CLIs.
PARAMS = {'auditors': 'AUDITORS', 'tools': 'CLIS', 'skills': 'SKILLS', 'apps': 'APPS', 'demos': 'DEMOS'}


def from_dir(path):
    return [json.loads(f.read_text()) for f in sorted(Path(path).glob('*.json'))]


def from_git(ref):
    def git(*args):
        return subprocess.run(['git', *args], check=True, capture_output=True, text=True).stdout
    # Run from the top of the repo: in a subfolder ls-tree lists the names relative to it.
    top = git('rev-parse', '--show-toplevel').strip()
    def git(*args):
        return subprocess.run(['git', '-C', top, *args], check=True, capture_output=True, text=True).stdout
    names = [n for n in git('ls-tree', '--name-only', f'{ref}:{CATALOG}').split() if n.endswith('.json')]
    return [json.loads(git('show', f'{ref}:{CATALOG}/{n}')) for n in names]


if len(sys.argv) == 3 and sys.argv[1] == '--git':
    entries = from_git(sys.argv[2])
elif len(sys.argv) == 2:
    entries = from_dir(sys.argv[1])
else:
    sys.exit(__doc__)

if not entries:
    sys.exit('counts.py: no catalog entries found')
found = Counter(entry['category'] for entry in entries)
unknown = sorted(set(found) - set(PARAMS))
if unknown:
    # A category the film has no cell for would otherwise vanish from the total.
    sys.exit(f"counts.py: the film has no place for the categories {unknown}; add them to the tally first")
print(json.dumps({param: found[category] for category, param in PARAMS.items()}))
