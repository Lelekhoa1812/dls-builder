"""
Builds data/enrichment/players.json: extra positions and former clubs for the people on the cards.

Inputs (not committed): a folder with players/transfers/game_lineups.csv.gz from dcaribou/transfermarkt-datasets (CC0),
and optionally wikidata.json from scripts/enrich/wikidata.py. Usage: python3 -I scripts/enrich/build.py <data-folder>
"""
import collections, csv, datetime, gzip, json, os, re, sys, unicodedata

DATA = sys.argv[1]
TODAY = datetime.date.today().isoformat()
MIN_STARTS = 5  # starts in a position before a card gains it
POSITIONS = {"Goalkeeper": "GK", "Centre-Back": "CB", "Sweeper": "CB", "Left-Back": "LB", "Right-Back": "RB", "Defensive Midfield": "DM",
             "Central Midfield": "CM", "Attacking Midfield": "AM", "Left Midfield": "LM", "Right Midfield": "RM", "Left Winger": "LW",
             "Right Winger": "RW", "Second Striker": "SS", "Centre-Forward": "CF"}


def fold(s):
    s = (s or "").translate(str.maketrans({"ø": "o", "Ø": "o", "æ": "ae", "Æ": "ae", "ß": "ss", "đ": "d", "Đ": "d", "ł": "l", "Ł": "l", "ı": "i"}))
    return "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()


def words(s):
    return [w for w in re.split(r"[^a-z0-9]+", fold(s)) if w]


def rows(name):
    return csv.DictReader(gzip.open(os.path.join(DATA, name + ".csv.gz"), "rt", encoding="utf-8"))


cards = json.load(gzip.open("data/source/players.json.gz"))
people = collections.defaultdict(list)
for c in cards:
    y = c.get("birth_year")
    if not y or y <= 1900:
        continue
    base = f"{(c.get('fname') or '').strip()} {(c.get('lname') or c['name']).strip()}".strip()
    people[(" ".join(words(base)), f"{y:04d}-{c.get('birth_month') or 0:02d}-{c.get('birth_day') or 0:02d}")].append(c)

# Many special cards record only the birth year: they are the same person as the one fully dated namesake of that year.
dated = collections.defaultdict(list)
for name, dob in people:
    if not dob.endswith("-00-00"):
        dated[(name, dob[:4])].append(dob)
for name, dob in list(people):
    full = dated.get((name, dob[:4]), [])
    if dob.endswith("-00-00") and len(full) == 1:
        people[(name, full[0])] += people.pop((name, dob))

by_dob = collections.defaultdict(list)
for p in rows("players"):
    if p["date_of_birth"]:
        by_dob[p["date_of_birth"][:10]].append((p["player_id"], words(p["name"]), p["current_club_id"], p["last_season"]))


def match(name, dob):
    """The one dataset player born that day whose name fits. None when nobody fits or two fit equally."""
    mine = name.split()
    scored = []
    for pid, theirs, club, season in by_dob.get(dob, []):
        if not mine or not theirs:
            continue
        joined_m, joined_t = "".join(mine), "".join(theirs)
        shared = len(set(mine) & set(theirs))
        surname = mine[-1] in theirs or theirs[-1] in mine
        score = 100 if joined_m == joined_t else shared * 10 + (5 if surname else 0)
        # A shared first name alone is two different people born the same day.
        if joined_m == joined_t or surname or shared >= 2:
            scored.append((score, pid, club, season))
    scored.sort(reverse=True)
    if not scored or (len(scored) > 1 and scored[0][0] == scored[1][0]):
        return None
    return scored[0]


matched = {}
for key in people:
    m = match(*key)
    if m:
        matched[key] = m
ids = {m[1] for m in matched.values()}

starts = collections.defaultdict(collections.Counter)
clubs_of = collections.defaultdict(set)
for r in rows("game_lineups"):
    pid = r["player_id"]
    if pid not in ids:
        continue
    clubs_of[pid].add(r["club_id"])
    if r["type"] == "starting_lineup" and r["position"] in POSITIONS:
        starts[pid][POSITIONS[r["position"]]] += 1
for r in rows("transfers"):
    if r["player_id"] in ids:
        # A move dated in the future has not happened: only the club being left has been played for.
        clubs_of[r["player_id"]].update((r["from_club_id"], r["to_club_id"]) if r["transfer_date"] <= TODAY else (r["from_club_id"],))

game_teams = json.load(open("data/source/embedded_teams.json"))
# A card whose club is not in the game shows a national team, which must never stand in for a club.
real_clubs = {t["name"] for t in game_teams if t["kind"] == "club"}

# Which dataset club is which game club: learnt from where the matched current players play.
votes = collections.defaultdict(collections.Counter)
for key, (_, pid, club, season) in matched.items():
    for c in people[key]:
        if c["card_type"] == "normal" and c.get("team_name") in real_clubs and season >= "2025":
            votes[club][c["team_name"]] += 1
team_of = {}
for club, v in votes.items():
    team, n = v.most_common(1)[0]
    if n >= 3 and n / sum(v.values()) >= 0.6:
        team_of[club] = team

# Clubs no current player points at are matched by name instead.
DROP = {"f", "c", "fk", "sk", "nk", "fc", "cf", "afc", "sc", "ac", "as", "ssc", "rc", "rcd", "cd", "ud", "sv", "vfb", "vfl", "tsg", "fsv", "club", "football", "futbol", "calcio", "de", "the", "1", "balompie", "clube", "sad", "spa", "s", "p", "a", "d", "association"}


def plain(name):
    return " ".join(w for w in words(name) if w not in DROP and not w.isdigit())


names = collections.defaultdict(set)
for t in game_teams:
    if t["kind"] == "club":
        for n in (t["name"], t["fullName"]):
            names[plain(n)].add(t["name"])
for r in rows("clubs"):
    if r["club_id"] in team_of:
        names[plain(r["name"])].add(team_of[r["club_id"]])
names.pop("", None)
alias = {n: next(iter(t)) for n, t in names.items() if len(t) == 1}
for r in rows("transfers"):
    for side in ("from", "to"):
        club = r[side + "_club_id"]
        if club not in team_of and plain(r[side + "_club_name"]) in alias:
            team_of[club] = alias[plain(r[side + "_club_name"])]
wiki = {}
path = os.path.join(DATA, "wikidata.json")
if os.path.exists(path):
    for key, clubs in json.load(open(path)).items():
        wiki[key] = {alias[plain(c)] for c in clubs if plain(c) in alias}

out, gained, with_clubs = {}, 0, 0
for key, group in people.items():
    positions, teams = [], set()
    m = matched.get(key)
    if m:
        pid = m[1]
        own = {c["pos"] for c in group}
        positions = [p for p, n in starts[pid].most_common() if n >= MIN_STARTS and p != "GK" and "GK" not in own]
        teams = {team_of[c] for c in clubs_of[pid] if c in team_of}
    teams |= wiki.get("|".join(key), set())
    teams |= {c["team_name"] for c in group if c.get("team_name") in real_clubs}
    if positions or teams:
        out["|".join(key)] = {**({"p": positions} if positions else {}), **({"t": sorted(teams)} if teams else {})}
        gained += any(p not in (c["pos"], c.get("sec_pos")) for p in positions for c in group)
        with_clubs += bool(teams)

json.dump(["|".join(k) for k in people if k not in matched], open(os.path.join(DATA, "unmatched.json"), "w"))
# Special cards still without a club are looked up by name.
json.dump({"|".join(k): next((f"{c.get('fname') or ''} {c.get('lname') or c['name']}".strip() for c in g if c["card_type"] != "normal"), "")
           for k, g in people.items() if any(c["card_type"] != "normal" for c in g) and not out.get("|".join(k), {}).get("t")},
          open(os.path.join(DATA, "by_name.json"), "w"), ensure_ascii=False)
# How often a matched player's starts include the card's own position: a low figure means wrong matches.
seen = [(c["pos"], starts[m[1]]) for k, m in matched.items() for c in people[k] if c["card_type"] == "normal" and c["pos"] != "GK" and sum(starts[m[1]].values()) >= 20]
print(f"card position found among the player's starts: {sum(bool(s[p if p not in ('LWB', 'RWB') else p[0] + 'B']) for p, s in seen) / len(seen):.1%} of {len(seen)}")
keepers = [starts[m[1]] for k, m in matched.items() if people[k][0]["pos"] == "GK" and starts[m[1]]]
print(f"keeper cards matched to a keeper: {sum(s['GK'] > 0 for s in keepers) / len(keepers):.1%} of {len(keepers)}")
json.dump(dict(sorted(out.items())), open("data/enrichment/players.json", "w"), ensure_ascii=False, separators=(",", ":"))
print(f"people {len(people)}, matched {len(matched)}, clubs mapped {len(team_of)} -> {len(set(team_of.values()))} game teams")
print(f"people gaining a position {gained}, people with club history {with_clubs}")
