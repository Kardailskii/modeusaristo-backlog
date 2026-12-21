import sqlite3

db = sqlite3.connect("database/modeusaristo.db")

tables = ["professions", "vacancies", "forum_discussions", "knowledge_bases"]

for table in tables:
    count = db.execute(
        f"SELECT COUNT(*) FROM {table}"
    ).fetchone()[0]

    print(f"{table}: {count}")

db.close()
