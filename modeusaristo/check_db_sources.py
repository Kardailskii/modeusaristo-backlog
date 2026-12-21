import sqlite3

connection = sqlite3.connect("database/modeusaristo.db")

print("Источники вакансий:")
for row in connection.execute("""
    SELECT source, COUNT(*)
    FROM vacancies
    GROUP BY source
"""):
    print(row)

print("\nИсточники обсуждений:")
for row in connection.execute("""
    SELECT source, COUNT(*)
    FROM forum_discussions
    GROUP BY source
"""):
    print(row)

connection.close()