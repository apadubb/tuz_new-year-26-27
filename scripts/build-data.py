"""Собирает data/links.js и data/shows.js из CSV с короткими ссылками и таблицы сеансов.

Скрипт нужен только при обновлении данных; сайт читает уже готовые .js-файлы,
поэтому работает и без сервера, и без Node.
"""
import csv, datetime, json, pathlib

ROOT = pathlib.Path(r"C:\Users\web\Documents\deepseek-harness\default-workspace")
SITE = ROOT / "tyuz-site"
CSV = ROOT / "tyuz-vk-links.csv"
HOST = "https://xn--g1av0b.xn--80acgfbsl1azdqr.xn--p1ai"

# ---- ссылки ----

HEAD = [
    ("196", "39ec3e37da6a0325301fc2c6f3b70cf0", "https://vk.cc/d4Qvlx"),
    ("197", "1812fbce4b4dedbf9bd9a068b0121f72", "https://vk.cc/d4QvrU"),
    ("198", "51095027948317b3f35a630023201436", "https://vk.cc/d4QxhG"),
    ("199", "ff7547b8758d55419545d99b2ff37f63", "https://vk.cc/d4QwNi"),
    ("200", "dc22fc7754492a2402c8e72c83b62102", "https://vk.cc/d4QwNe"),
    ("201", "b26cc52d8aeb17b478b94dd5ad4da224", "https://vk.cc/d4QwNh"),
]


def make_link(showid, controlstr, vk=None):
    return {
        "showid": int(showid),
        "controlstr": controlstr,
        "url": f"{HOST}/sales/showhall.php?showid={showid}&userid=0&season=tuz26&controlstr={controlstr}",
        "vk": vk or "",
    }


links = [make_link(*h) for h in HEAD]
with CSV.open(encoding="utf-8-sig", newline="") as f:
    for row in csv.DictReader(f):
        links.append(make_link(row["showid"], row["controlstr"], row["short_url"]))

# ---- сеансы ----

RAW = """
F|СБ|19.12.2026|11:00
F|СБ|19.12.2026|14:30
F|СБ|19.12.2026|18:00
F|ВС|20.12.2026|11:00
F|ВС|20.12.2026|14:30
F|ВС|20.12.2026|18:00
F|ПН|21.12.2026|11:00
F|ПН|21.12.2026|14:30
F|ВТ|22.12.2026|14:30
V|СР|23.12.2026|11:00
F|СР|23.12.2026|11:00
V|СР|23.12.2026|14:00
F|СР|23.12.2026|14:30
V|ЧТ|24.12.2026|11:00
F|ЧТ|24.12.2026|11:00
V|ЧТ|24.12.2026|14:00
F|ЧТ|24.12.2026|14:30
V|ПТ|25.12.2026|11:00
F|ПТ|25.12.2026|11:00
V|ПТ|25.12.2026|14:00
F|ПТ|25.12.2026|14:30
V|ПТ|25.12.2026|17:00
F|ПТ|25.12.2026|18:00
V|СБ|26.12.2026|11:00
F|СБ|26.12.2026|11:00
V|СБ|26.12.2026|14:00
F|СБ|26.12.2026|14:30
V|СБ|26.12.2026|17:00
F|СБ|26.12.2026|18:00
V|ВС|27.12.2026|11:00
F|ВС|27.12.2026|11:00
V|ВС|27.12.2026|14:00
F|ВС|27.12.2026|14:30
V|ВС|27.12.2026|17:00
V|ПН|28.12.2026|11:00
F|ПН|28.12.2026|11:00
V|ПН|28.12.2026|14:00
F|ПН|28.12.2026|14:30
V|ВТ|29.12.2026|11:00
F|ВТ|29.12.2026|11:00
V|ВТ|29.12.2026|14:00
F|ВТ|29.12.2026|14:30
V|СР|30.12.2026|11:00
F|СР|30.12.2026|11:00
V|СР|30.12.2026|14:00
F|СР|30.12.2026|14:30
V|СР|30.12.2026|17:00
F|СР|30.12.2026|18:00
V|СБ|02.01.2027|11:00
F|СБ|02.01.2027|11:00
V|СБ|02.01.2027|14:00
F|СБ|02.01.2027|14:30
V|СБ|02.01.2027|17:00
F|СБ|02.01.2027|18:00
V|ВС|03.01.2027|11:00
F|ВС|03.01.2027|11:00
V|ВС|03.01.2027|14:00
F|ВС|03.01.2027|14:30
V|ВС|03.01.2027|17:00
F|ВС|03.01.2027|18:00
V|ПН|04.01.2027|11:00
F|ПН|04.01.2027|11:00
V|ПН|04.01.2027|14:00
F|ПН|04.01.2027|14:30
V|ПН|04.01.2027|17:00
F|ПН|04.01.2027|18:00
F|ВТ|05.01.2027|11:00
V|ВТ|05.01.2027|14:00
V|ВТ|05.01.2027|17:00
F|ВТ|05.01.2027|18:00
V|СР|06.01.2027|11:00
V|СР|06.01.2027|14:00
F|СР|06.01.2027|14:30
V|СР|06.01.2027|17:00
F|СР|06.01.2027|18:00
V|ЧТ|07.01.2027|11:00
F|ЧТ|07.01.2027|11:00
V|ЧТ|07.01.2027|14:00
V|ЧТ|07.01.2027|17:00
F|ЧТ|07.01.2027|18:00
V|ПТ|08.01.2027|14:00
F|СБ|09.01.2027|11:00
V|СБ|09.01.2027|14:00
F|СБ|09.01.2027|14:30
V|СБ|09.01.2027|17:00
V|ВС|10.01.2027|11:00
F|ВС|10.01.2027|11:00
""".strip().splitlines()

SHOWS = {
    "F": {"key": "finist", "title": "Финист — Ясный сокол и Горыныч Змей (6+)",
          "short": "Финист\u00a0— Ясный сокол и\u00a0Горыныч Змей", "match": "Финист"},
    "V": {"key": "posoh", "title": "Волшебный посох (4+)",
          "short": "Волшебный посох", "match": "Волшебный посох"},
}

WD = ["ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ", "ВС"]
rows, problems = [], []

for i, line in enumerate(RAW, start=1):
    code, day, date, time = [x.strip() for x in line.split("|")]
    d, m, y = (int(x) for x in date.split("."))
    actual = WD[datetime.date(y, m, d).weekday()]
    if actual != day:
        problems.append(f"строка {i}: {date} — указано {day}, на самом деле {actual}")
    rows.append({"show": code, "showKey": SHOWS[code]["key"], "day": day,
                 "date": date, "iso": f"{y:04d}-{m:02d}-{d:02d}", "time": time})

keys = [(r["showKey"], r["iso"], r["time"]) for r in rows]
assert len(keys) == len(set(keys)), "дубли спектакль+дата+время"
assert len(rows) == len(links), f"строк {len(rows)}, ссылок {len(links)}"
assert all(len(l["controlstr"]) == 32 for l in links), "битый controlstr"

out = SITE / "data"
out.mkdir(parents=True, exist_ok=True)

(out / "links.js").write_text(
    "/* Сгенерировано scripts/build-data.py — не править руками. */\n"
    "window.__LINKS__ = " + json.dumps(
        {"season": "tuz26", "count": len(links), "links": links}, ensure_ascii=False, indent=1
    ) + ";\n",
    encoding="utf-8",
)

shows_meta = {v["key"]: {"title": v["title"], "short": v["short"], "match": v["match"]} for v in SHOWS.values()}
(out / "shows.js").write_text(
    "/* Сгенерировано scripts/build-data.py — не править руками. */\n"
    "window.__SHOWS__ = " + json.dumps({"shows": shows_meta, "rows": rows}, ensure_ascii=False, indent=1) + ";\n",
    encoding="utf-8",
)

print(f"ссылок: {len(links)}, строк: {len(rows)}, расхождений дня недели: {len(problems)}")
for p in problems:
    print("  !", p)
