import re, pathlib

src = pathlib.Path(r"C:\Users\web\AppData\Local\Temp\dsh-spill-ErL9rn\session-03117b7e2486\852b354454aa-web_fetch.txt")
dst = pathlib.Path(r"C:\Users\web\Documents\deepseek-harness\default-workspace\tyuz-site\tests")

raw = src.read_bytes()
print("bytes:", len(raw), "BOM:", raw[:3])

text = None
for enc in ("utf-8-sig", "utf-8", "cp1251"):
    try:
        text = raw.decode(enc)
        print("decoded as:", enc)
        break
    except UnicodeDecodeError as e:
        print("fail", enc, e)

cyr = sum(1 for ch in text if "а" <= ch.lower() <= "я")
print("cyrillic chars:", cyr)
print("has 'ряд:':", "ряд:" in text)

(dst / "fixture-active.html").write_text(text, encoding="utf-8")

sold = re.sub(r'<td class="DSeat"[^>]*>(\d+)</td>', '<td class="LSeat"></td>', text)
sold = sold.replace('class="DSeat"', 'class="LSeat"')
(dst / "fixture-soldout.html").write_text(sold, encoding="utf-8")
print("soldout DSeat left:", sold.count('class="DSeat"'))
