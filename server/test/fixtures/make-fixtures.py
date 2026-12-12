# Makes forms-results.xlsx and forms-results.csv.zip from forms-results.csv (made-up answers), for
# server/test/xlsx-import.test.mjs: the workbook as Google Sheets / Excel would hold it (timestamps as dates,
# numbers as numbers, a second sheet, a hidden sheet) and the ZIP that Google Forms downloads.
# Run from this folder:  python3 make-fixtures.py   (needs openpyxl)
import csv, datetime, zipfile
from openpyxl import Workbook

rows = list(csv.reader(open("forms-results.csv", encoding="utf-8-sig")))
wb = Workbook()
ws = wb.active
ws.title = "フォームの回答 1"
for r, row in enumerate(rows):
    out = []
    for c, v in enumerate(row):
        if r > 0 and c == 0 and v:
            v = datetime.datetime.strptime(v, "%Y/%m/%d %H:%M:%S")
        elif r > 0 and v.isdigit() and len(v) <= 2:
            v = int(v)
        out.append(v)
    ws.append(out)
for cell in ws["A"][1:]:
    cell.number_format = "yyyy/mm/dd h:mm:ss"
summary = wb.create_sheet("集計")
summary.append(["項目", "件数"])
summary.append(["回答数", 6])
memo = wb.create_sheet("メモ")
memo.sheet_state = "hidden"
memo.append(["非表示のメモ"])
wb.save("forms-results.xlsx")
with zipfile.ZipFile("forms-results.csv.zip", "w", zipfile.ZIP_DEFLATED) as z:
    z.write("forms-results.csv", "第3回（回答）.csv")
