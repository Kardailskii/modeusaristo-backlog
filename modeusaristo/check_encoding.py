import sqlite3
import json

external_id = "5b946cc0-ddbc-11f1-8798-75bc1c1c1094"

connection = sqlite3.connect("database/modeusaristo.db")

row = connection.execute(
    "SELECT name FROM vacancies WHERE external_id = ?",
    (external_id,)
).fetchone()

print("Название в SQLite:")
print(row[0] if row else "Не найдено")

with open("data/sqlite_payload.json", encoding="utf-8") as file:
    payload = json.load(file)

print("\nНазвание в исходном JSON:")
for vacancy in payload["vacancies"]:
    if vacancy["external_id"] == external_id:
        print(vacancy["name"])
        break
else:
    print("В исходном JSON не найдено")

connection.close()