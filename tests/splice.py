import pathlib

site = pathlib.Path(r"C:\Users\web\Documents\deepseek-harness\default-workspace\tyuz-site")
app = site / "app.js"
src = app.read_text(encoding="utf-8")

start_marker = "  /* ---------------- ссылки для соцсетей ---------------- */"
end_marker = "  /* ---------------- календарь ---------------- */"

start = src.index(start_marker)
end = src.index(end_marker)

new_section = (site / "tests" / "social-section.js").read_text(encoding="utf-8")
out = src[:start] + new_section + src[end:]
app.write_text(out, encoding="utf-8")
print("вставлено, длина файла:", len(out))
print("проверка: socialText есть ->", "function socialText" in out)
print("проверка: copyRich есть ->", "function copyRich" in out)
