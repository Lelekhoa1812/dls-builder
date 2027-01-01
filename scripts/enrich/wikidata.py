"""
Club histories from Wikidata (CC0) for the people build.py could not find in the dataset.
Usage: python3 -I scripts/enrich/wikidata.py <data-folder>   (reads unmatched.json, writes wikidata.json)
"""
import collections, json, os, sys, time, unicodedata, re, urllib.parse, urllib.request

DATA = sys.argv[1]


def words(s):
    s = (s or "").translate(str.maketrans({"ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "ß": "ss", "đ": "d", "Đ": "d", "ł": "l", "Ł": "l", "ı": "i"}))
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()
    return [w for w in re.split(r"[^a-z0-9]+", s) if w]


def run(query):
    req = urllib.request.Request("https://query.wikidata.org/sparql", data=urllib.parse.urlencode({"query": query, "format": "json"}).encode(),
                                 headers={"User-Agent": "dls-data-research/1.0", "Accept": "application/sparql-results+json"})
    return json.load(urllib.request.urlopen(req, timeout=90))["results"]["bindings"]


def by_name(out):
    """Legends whose card has no full birth date: exact English name, born that year, one such footballer."""
    path = os.path.join(DATA, "by_name.json")
    for key, name in (json.load(open(path)) if os.path.exists(path) else {}).items():
        rows = run(f"""SELECT ?p ?clubLabel WHERE {{
          ?p rdfs:label|skos:altLabel {json.dumps(name, ensure_ascii=False)}@en ; wdt:P106 wd:Q937857 ; wdt:P569 ?dob ; p:P54/ps:P54 ?club .
          FILTER(YEAR(?dob) = {int(key.split("|")[1][:4])}) ?club rdfs:label ?clubLabel . FILTER(LANG(?clubLabel) = "en") }}""")
        if len({r["p"]["value"] for r in rows}) == 1:
            out[key] = sorted({r["clubLabel"]["value"] for r in rows})
        print(name, len(out.get(key, [])), flush=True)
        time.sleep(0.5)


def ask(dates):
    values = " ".join(f'"{d}T00:00:00Z"^^xsd:dateTime' for d in dates)
    query = f"""SELECT ?p ?dob ?name ?clubLabel WHERE {{
      VALUES ?dob {{ {values} }}
      ?p wdt:P569 ?dob ; wdt:P106 wd:Q937857 ; p:P54/ps:P54 ?club .
      ?p rdfs:label|skos:altLabel ?name . FILTER(LANG(?name) = "en")
      ?club rdfs:label ?clubLabel . FILTER(LANG(?clubLabel) = "en")
    }}"""
    return run(query)


want = collections.defaultdict(list)
for key in json.load(open(os.path.join(DATA, "unmatched.json"))):
    name, dob = key.split("|")
    if not dob.endswith("-00") and "-00-" not in dob:
        want[dob].append(name)
out_path = os.path.join(DATA, "wikidata.json")
out = json.load(open(out_path)) if os.path.exists(out_path) else {}
dates = [d for d in sorted(want) if any(f"{n}|{d}" not in out for n in want[d])]
failed = 0
for i in range(0, len(dates), 20):
    batch = dates[i:i + 20]
    for attempt in range(4):
        try:
            found = ask(batch)
            break
        except Exception as e:  # the public service answers 429/5xx under load
            print(f"retry {attempt + 1}: {e}", file=sys.stderr, flush=True)
            time.sleep(15 * (attempt + 1))
    else:
        failed += len(batch)
        continue
    people = collections.defaultdict(lambda: (set(), set()))  # (dob, id) -> names, clubs
    for row in found:
        names, clubs = people[(row["dob"]["value"][:10], row["p"]["value"])]
        names.add(" ".join(words(row["name"]["value"])))
        clubs.add(row["clubLabel"]["value"])
    for dob in batch:
        for name in want[dob]:
            mine = name.split()
            hits = [clubs for (d, _), (names, clubs) in people.items() if d == dob
                    and any("".join(n.split()) == "".join(mine) or (n and mine and (mine[-1] in n.split() or n.split()[-1] in mine)) for n in names)]
            out[f"{name}|{dob}"] = sorted(hits[0]) if len(hits) == 1 else []
    json.dump(out, open(out_path, "w"), ensure_ascii=False)
    print(f"{min(i + 20, len(dates))}/{len(dates)} dates, found {sum(1 for v in out.values() if v)}", flush=True)
    time.sleep(1)
by_name(out)
json.dump(out, open(out_path, "w"), ensure_ascii=False)
print(f"done; {failed} dates failed (run again to retry)")
