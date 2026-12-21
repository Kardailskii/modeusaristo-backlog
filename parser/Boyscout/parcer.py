"""Совместимый запуск интерактивного поиска hh.ru."""
if __package__:
    from .hh_parcer import main
else:
    from hh_parcer import main


if __name__ == "__main__":
    main()
