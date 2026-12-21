import sqlite3

connection = sqlite3.connect("database/modeusaristo.db")

print("Таблицы:")
tables = connection.execute(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
).fetchall()

for table in tables:
    print(table[0])

print("\nКоличество записей:")

for table in ["professions", "vacancies", "forum_discussions", "knowledge_bases"]:
    count = connection.execute(
        f"SELECT COUNT(*) FROM {table}"
    ).fetchone()[0]
    print(f"{table}: {count}")

connection.close()