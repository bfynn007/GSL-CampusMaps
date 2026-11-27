"""Summarise the questions the campus map could not answer.

Usage (on the server):
    docker compose exec site cat /var/log/gsl/search-misses.log > misses.log
    python tools/read-search-misses.py misses.log

Prints each question once with how often it was asked, most asked first, so
the busiest gaps can be added to the `ask` table in assets/data/<campus>.js.
The log holds no IP addresses or device details (see nginx/default.conf).
"""
import json
import sys
from collections import Counter
from urllib.parse import unquote_plus


def main(path):
    counts = Counter()
    with open(path, encoding='utf8') as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            question = unquote_plus(row.get('q', '')).strip().lower()
            if question:
                counts[(row.get('campus', '?'), row.get('source', '?'), question)] += 1

    if not counts:
        print('No unanswered questions logged yet.')
        return
    print(f'{"times":>5}  {"campus":<8} {"from":<7} question')
    for (campus, source, question), n in counts.most_common():
        print(f'{n:>5}  {campus:<8} {source:<7} {question}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
